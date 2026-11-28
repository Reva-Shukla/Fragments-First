from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_user, require_roles
from app.database.session import get_db
from app.models.user import User
from app.models.case import Case
from app.schemas.user import UserResponse
from app.routes.deps import check_case_access
from app.core.audit import create_audit_log
from app.services.public_demo import PUBLIC_DEMO_DOMAIN, demo_scope, is_public_demo_email

router = APIRouter(prefix="/users", tags=["Users"])


def _is_demo_email(email: str) -> bool:
    return email in (settings.DEMO_VICTIM_EMAIL, settings.DEMO_INVESTIGATOR_EMAIL)


@router.get("/investigators", response_model=List[UserResponse])
def get_available_investigators(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Lists registered investigators available for assignment.
    Isolates the demo investigator account from real users so real patient cases
    cannot be inadvertently assigned to the fictional demo investigator.
    """
    query = db.query(User).filter(User.role == "investigator", User.is_active == True)
    scope = demo_scope(current_user)
    if scope:
        return query.filter(User.id == scope.professional_id).all()
    query = query.filter(~User.email.endswith(PUBLIC_DEMO_DOMAIN))
    if current_user.email == settings.DEMO_VICTIM_EMAIL:
        query = query.filter(User.email == settings.DEMO_INVESTIGATOR_EMAIL)
    elif current_user.role != "admin":
        query = query.filter(User.email != settings.DEMO_INVESTIGATOR_EMAIL)
    return query.all()


@router.get("", response_model=List[UserResponse])
def list_users(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["investigator", "admin"]))
):
    """Lists registered users (Investigator and Admin only), keeping demo accounts isolated."""
    query = db.query(User).filter(User.role != "victim")
    scope = demo_scope(current_user)
    if scope:
        return query.filter(User.id == scope.professional_id).all()
    query = query.filter(~User.email.endswith(PUBLIC_DEMO_DOMAIN))
    if current_user.role != "admin" and not _is_demo_email(current_user.email):
        query = query.filter(~User.email.in_([settings.DEMO_VICTIM_EMAIL, settings.DEMO_INVESTIGATOR_EMAIL]))
    elif _is_demo_email(current_user.email):
        query = query.filter(User.email.in_([settings.DEMO_VICTIM_EMAIL, settings.DEMO_INVESTIGATOR_EMAIL]))
    return query.all()


@router.get("/{user_id}", response_model=UserResponse)
def get_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Gets user profile by ID with RBAC check."""
    user = db.query(User).filter(User.id == user_id).first()
    scope = demo_scope(current_user)
    if not user or (scope and user.id not in (scope.patient_id, scope.professional_id)) or (
        not scope and is_public_demo_email(user.email)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if user.role == "victim" and user.id != current_user.id:
        if current_user.role != "investigator":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Patient profiles are owner-only.")
        cases = db.query(Case).filter(
            Case.victim_id == user.id,
            Case.investigator_id == current_user.id,
        ).all()
        accessible = False
        for case in cases:
            try:
                check_case_access(case, current_user, resource_type="User", resource_id=user.id)
                accessible = True
                break
            except HTTPException as exc:
                if exc.status_code == status.HTTP_403_FORBIDDEN:
                    continue
                raise
        if not accessible:
            create_audit_log(
                db=db,
                action="PATIENT_PROFILE_ACCESS_DENIED",
                target_type="User",
                target_id=user.id,
                user_id=current_user.id,
                details="Patient profile access denied; no currently accessible assigned history.",
            )
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Patient profile access is not authorized.")
        alias = user.username or f"Patient-{user.id}"
        return UserResponse(
            id=user.id,
            email=f"patient-{user.id}@fragmentsfirst.org",
            full_name=alias,
            username=user.username,
            role="victim",
            is_active=user.is_active,
            created_at=user.created_at,
            updated_at=user.updated_at,
        )
    return user
