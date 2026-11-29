from datetime import datetime, timezone, timedelta
import re
from typing import Any, List, Optional
import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.core.config import settings
from app.database.session import get_db
from app.models.user import User
from app.services.public_demo import authenticate_demo, charge_demo_write, is_public_demo_email

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_STR}/auth/token")


def hash_password(password: str) -> str:
    """Hashes a plain text password using bcrypt."""
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verifies a plain text password against a hashed password."""
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return False


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Creates a JWT access token with an expiration time."""
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt


def decode_access_token(token: str) -> Optional[dict]:
    """Decodes and validates a JWT access token."""
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM],
            options={"require": ["exp", "sub", "id"]},
        )
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has expired",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.PyJWTError:
        return None


def is_demo_identity(email: str) -> bool:
    return email.casefold() in (settings.DEMO_VICTIM_EMAIL.casefold(), settings.DEMO_INVESTIGATOR_EMAIL.casefold())


def demo_identity_disabled(email: str) -> bool:
    return is_demo_identity(email) and (settings.is_production or not settings.LOCAL_DEMO_MODE)


PUBLIC_DEMO_WRITE = re.compile(
    r"/(?:cases(?:/\d+(?:/(?:assign|consent))?)?|statements(?:/\d+)?|reconstruction/(?:submit|\d+/(?:approve|correct)))"
)


def get_current_user(
    request: Request,
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Decode a bearer token and return its active database user."""
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    payload = decode_access_token(token)
    if payload is None:
        raise credentials_exception
    
    email = payload.get("sub")
    if not isinstance(email, str) or not email:
        raise credentials_exception
    public_demo_identity = is_public_demo_email(email)
    if public_demo_identity != ("public_demo" in payload) or (public_demo_identity and not settings.PUBLIC_DEMO_MODE):
        raise credentials_exception

    user = db.query(User).filter(User.email == email).first()
    if user is None or not user.is_active or demo_identity_disabled(email) or type(payload["id"]) is not int or payload["id"] != user.id:
        raise credentials_exception
    if public_demo_identity:
        from app.core.rate_limit import public_demo_request_limit

        session = authenticate_demo(db, user, payload)
        public_demo_request_limit.check(session.id)
        relative_path = request.url.path.removeprefix(settings.API_V1_STR)
        if relative_path.startswith("/contradictions/"):
            raise HTTPException(403, "This feature is unavailable in the public demo.")
        if request.method not in {"GET", "HEAD", "OPTIONS"} and relative_path not in {"/auth/demo-switch", "/auth/logout"}:
            if not PUBLIC_DEMO_WRITE.fullmatch(relative_path):
                raise HTTPException(403, "This feature is unavailable in the public demo.")
            simulation = relative_path == "/reconstruction/submit" or relative_path.endswith("/correct")
            charge_demo_write(db, session, simulation=simulation)
    return user


def require_roles(allowed_roles: List[str]):
    """Role-based authorization dependency factory."""
    def role_checker(current_user: Any = Depends(get_current_user)):
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access forbidden: User role '{current_user.role}' not permitted for this action. Allowed: {allowed_roles}"
            )
        return current_user
    return role_checker
