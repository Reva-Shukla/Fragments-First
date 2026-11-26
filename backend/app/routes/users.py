from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_user, require_roles
from app.database.session import get_db
from app.models.user import User
from app.schemas.user import UserResponse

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
    query = db.query(User)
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
    if current_user.role == "victim" and current_user.id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to view this user's profile."
        )
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return user
