import re
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status, Request
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    hash_password,
    verify_password,
    create_access_token,
    get_current_user,
    demo_identity_disabled,
    is_demo_identity,
)
from app.core.audit import create_audit_log
from app.core import rate_limit
from app.core.rate_limit import limit_auth
from app.models.public_demo import PublicDemoSession
from app.services.public_demo import close_demo_sessions, create_public_demo, demo_scope, is_public_demo_email, utc
from app.database.session import get_db, get_demo_start_db, get_primary_db
from app.models.user import User
from app.schemas.user import (
    UserCreate, UserLogin, UserResponse, TokenResponse, UsernameAvailability,
    DemoSessionRequest, DemoStatusResponse
)
from app.database.demo_seed import seed_demo_data

router = APIRouter(prefix="/auth", tags=["Authentication"])

# Use the same password-verification work for unknown accounts.
_DUMMY_PASSWORD_HASH = hash_password("unused-login-timing-fallback")


def _serialize_user(user: User) -> UserResponse:
    """Serializes User ORM model and marks preset demo identities without exposing credentials."""
    resp = UserResponse.model_validate(user)
    resp.is_public_demo = is_public_demo_email(user.email)
    resp.is_demo = resp.is_public_demo or user.email in (settings.DEMO_VICTIM_EMAIL, settings.DEMO_INVESTIGATOR_EMAIL)
    return resp

# Allowed characters in usernames: letters, numbers, underscores, hyphens, dots
_USERNAME_RE = re.compile(r"^[A-Za-z0-9_.\-]{2,50}$")


def _validate_username_format(username: str) -> str:
    """Normalise and validate username format. Returns normalised value or raises."""
    username = username.strip()
    if not _USERNAME_RE.match(username):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "Username must be 2–50 characters and may only contain letters, "
                "numbers, underscores ( _ ), hyphens ( - ) and dots ( . )."
            ),
        )
    return username


@router.get("/check-username", dependencies=[Depends(limit_auth)], response_model=UsernameAvailability, summary="Check username availability")
def check_username(
    username: str = Query(..., min_length=2, max_length=50),
    db: Session = Depends(get_primary_db),
):
    """
    Checks whether a chosen username is available for registration.
    Returns availability status and an explanatory message.
    Does not require authentication — called during registration flow.
    """
    try:
        normalised = _validate_username_format(username)
    except HTTPException:
        return UsernameAvailability(
            username=username,
            available=False,
            message="Username contains invalid characters. Use letters, numbers, _ - . only."
        )

    existing = db.query(User).filter(User.username == normalised).first()
    if existing:
        return UsernameAvailability(
            username=normalised,
            available=False,
            message="This username is already taken. Please choose a different one."
        )
    return UsernameAvailability(
        username=normalised,
        available=True,
        message="Username is available."
    )


@router.post("/register", dependencies=[Depends(limit_auth)], response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(user_in: UserCreate, request: Request, db: Session = Depends(get_primary_db)):
    """
    Registers a new user account.

    SECURITY ENFORCEMENT:
    Public registration strictly provisions accounts with role="victim".
    Any client-submitted elevated role (investigator, admin) is explicitly ignored and overridden.
    Investigator and administrator accounts must be provisioned through separate,
    trusted local administrative procedures or official dispatch integration.
    """
    if settings.is_production and len(user_in.password) < 12:
        raise HTTPException(422, "Use at least 12 characters for the password.")

    if is_demo_identity(user_in.email) or is_public_demo_email(user_in.email):
        raise HTTPException(400, "This email address cannot be used for registration.")

    # Check email uniqueness
    existing_email = db.query(User).filter(User.email == user_in.email).first()
    if existing_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A user with this email address already exists."
        )

    # Determine and validate username
    if user_in.username:
        raw_username = user_in.username
    else:
        # Sanitize fallback username from full_name or email so spaces/symbols don't fail regex
        source = user_in.full_name or user_in.email.split("@")[0]
        cleaned = re.sub(r"[^A-Za-z0-9_.\-]", "_", source).strip("_")
        raw_username = cleaned[:50] if len(cleaned) >= 2 else f"user_{cleaned[:40]}"

    normalised_username = _validate_username_format(raw_username)

    # Check username uniqueness
    existing_username = db.query(User).filter(User.username == normalised_username).first()
    if existing_username:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This username is already taken. Please choose a different one."
        )

    hashed_pw = hash_password(user_in.password)
    user = User(
        email=user_in.email,
        hashed_password=hashed_pw,
        username=normalised_username,
        full_name=user_in.full_name,
        role="victim",  # Strictly locked to victim role
        is_active=True
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    create_audit_log(
        db=db,
        action="USER_REGISTERED",
        target_type="User",
        target_id=user.id,
        user_id=user.id,
        details=f"Registered user with role '{user.role}' and username '{user.username}'",
        ip_address=request.client.host if request.client else None
    )

    access_token = create_access_token(
        data={"sub": user.email, "role": user.role, "id": user.id}
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=_serialize_user(user)
    )


@router.get("/demo-status", response_model=DemoStatusResponse, summary="Check demo login mode status")
def get_demo_status():
    """Advertise the demo roles available in this deployment."""
    if settings.PUBLIC_DEMO_MODE:
        return DemoStatusResponse(enabled=True, allowed_roles=["victim", "investigator"], message="Temporary synthetic demo; AI is simulated.")
    if settings.is_production or not settings.LOCAL_DEMO_MODE:
        return DemoStatusResponse(
            enabled=False,
            allowed_roles=[],
            message="Local demo mode is disabled in this environment."
        )
    if not settings.DEMO_VICTIM_PASSWORD or not settings.DEMO_INVESTIGATOR_PASSWORD:
        return DemoStatusResponse(
            enabled=False,
            allowed_roles=[],
            message="Local demo account passwords are not configured."
        )
    return DemoStatusResponse(
        enabled=True,
        allowed_roles=["victim", "investigator"],
        message="Local demo mode is enabled for demonstration and hackathon evaluation."
    )


@router.post("/demo-session", dependencies=[Depends(limit_auth)], response_model=TokenResponse, summary="Start authenticated demo session")
def create_demo_session(
    payload: DemoSessionRequest,
    request: Request,
    db: Session = Depends(get_demo_start_db),
    idempotency_key: UUID | None = Header(default=None),
):
    """Issue a token for an enabled public or local demo role."""
    if settings.PUBLIC_DEMO_MODE:
        rate_limit.public_demo_start_limit.check(request.client.host if request.client else "unknown")
        session, identity = create_public_demo(db, payload.role, idempotency_key)
        return public_demo_token(session, identity)
    if settings.is_production or not settings.LOCAL_DEMO_MODE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Local demo mode is disabled in this environment."
        )
    if not settings.DEMO_VICTIM_PASSWORD or not settings.DEMO_INVESTIGATOR_PASSWORD:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Local demo account passwords are not configured.",
        )

    if payload.role == "victim":
        target_email = settings.DEMO_VICTIM_EMAIL
        target_role = "victim"
    elif payload.role == "investigator":
        target_email = settings.DEMO_INVESTIGATOR_EMAIL
        target_role = "investigator"
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid demo role requested."
        )

    # Ensure demo dataset exists in the database
    seed_demo_data(db)

    # Retrieve target demo user
    user = db.query(User).filter(User.email == target_email).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Demo account could not be initialized."
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Demo account is currently inactive."
        )

    create_audit_log(
        db=db,
        action="DEMO_LOGIN",
        target_type="User",
        target_id=user.id,
        user_id=user.id,
        details=f"Demo session started for role '{target_role}' ({user.email})",
        ip_address=request.client.host if request.client else None
    )

    access_token = create_access_token(
        data={"sub": user.email, "role": user.role, "id": user.id}
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=_serialize_user(user)
    )


def public_demo_token(session, user):
    remaining = utc(session.expires_at) - datetime.now(timezone.utc)
    if remaining.total_seconds() <= 0:
        raise HTTPException(401, "Public demo session expired.")
    token = create_access_token(
        {"sub": user.email, "id": user.id, "role": user.role, "public_demo": session.id},
        expires_delta=remaining,
    )
    return TokenResponse(access_token=token, token_type="bearer", user=_serialize_user(user))


@router.post("/demo-switch", response_model=TokenResponse)
def switch_demo_role(
    payload: DemoSessionRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
):
    session = demo_scope(current_user)
    if not session:
        raise HTTPException(403, "An active public demo session is required.")
    identity = db.get(User, session.patient_id if payload.role == "victim" else session.professional_id)
    if not identity or not identity.is_active:
        raise HTTPException(401, "Public demo session unavailable.")
    create_audit_log(db=db, action="PUBLIC_DEMO_ROLE_SWITCH", target_type="User",
                     target_id=identity.id, user_id=current_user.id)
    return public_demo_token(session, identity)


@router.post("/login", dependencies=[Depends(limit_auth)], response_model=TokenResponse)
def login(
    login_data: UserLogin,
    request: Request,
    db: Session = Depends(get_primary_db)
):
    """JSON-based login endpoint returning JWT access token."""
    user = db.query(User).filter(User.email == login_data.email).first()
    if not verify_password(login_data.password, user.hashed_password if user else _DUMMY_PASSWORD_HASH) or not user or not user.is_active or demo_identity_disabled(user.email) or is_public_demo_email(user.email):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"}
        )

    create_audit_log(
        db=db,
        action="USER_LOGIN",
        target_type="User",
        target_id=user.id,
        user_id=user.id,
        ip_address=request.client.host if request.client else None
    )

    access_token = create_access_token(
        data={"sub": user.email, "role": user.role, "id": user.id}
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=_serialize_user(user)
    )


@router.post("/token", dependencies=[Depends(limit_auth)], response_model=TokenResponse, summary="OAuth2 Token Login")
def login_form(
    request: Request,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_primary_db)
):
    """
    OAuth2 compatible token login endpoint (application/x-www-form-urlencoded).
    Used by Swagger UI Authorize button and standard OAuth2 password flow clients.
    """
    username = form_data.username.strip()
    user = db.query(User).filter(User.email == username).first()
    if not user:
        user = db.query(User).filter(User.email == username.lower()).first()

    if not verify_password(form_data.password, user.hashed_password if user else _DUMMY_PASSWORD_HASH) or not user or not user.is_active or demo_identity_disabled(user.email) or is_public_demo_email(user.email):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"}
        )

    create_audit_log(
        db=db,
        action="USER_LOGIN_OAUTH2",
        target_type="User",
        target_id=user.id,
        user_id=user.id,
        ip_address=request.client.host if request.client else None
    )

    access_token = create_access_token(
        data={"sub": user.email, "role": user.role, "id": user.id}
    )
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=_serialize_user(user)
    )


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    """Returns profile of currently authenticated user."""
    return _serialize_user(current_user)


@router.post("/logout")
def logout(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    session = demo_scope(current_user)
    if session:
        close_demo_sessions(db, PublicDemoSession.id == session.id)
        create_audit_log(db=db, action="PUBLIC_DEMO_LOGOUT", target_type="User",
                         target_id=current_user.id, user_id=current_user.id)
    return {"message": "Successfully logged out. Client should discard the access token."}
