from datetime import datetime, timezone
from fastapi import HTTPException, status
from app.models.user import User
from app.models.case import Case


def check_case_access(case: Case, user: User, write_access: bool = False) -> None:
    """
    Enforces case-level permissions and patient consent governance:
    - Admin: full access
    - Victim (Patient): can access if case.victim_id == user.id
    - Investigator (Professional):
        * MUST be explicitly assigned to this case (case.investigator_id == user.id)
        * Patient consent must be granted (case.patient_consent_granted == True)
        * Patient consent must not be revoked (case.patient_consent_revoked == False)
        * Patient consent must not be expired (patient_consent_expires_at >= now)
        * Patient consent scope cannot be 'none'
    """
    if user.role == "admin":
        return

    if user.role == "victim":
        if case.victim_id != user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You do not have permission to view or modify this case."
            )
        return

    if user.role == "investigator":
        # 1. Assignment check: Professional must be explicitly assigned
        if case.investigator_id != user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Professional is not assigned to this case."
            )

        # 2. Consent granted check
        if not getattr(case, "patient_consent_granted", True):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Patient consent has not been granted for this case."
            )

        # 3. Consent revoked check
        if getattr(case, "patient_consent_revoked", False):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Patient consent for this case has been revoked."
            )

        # 4. Consent expiration check
        expires_at = getattr(case, "patient_consent_expires_at", None)
        if expires_at:
            if expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=timezone.utc)
            if expires_at < datetime.now(timezone.utc):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied: Patient consent for this case has expired."
                )

        # 5. Sharing scope check
        scope = getattr(case, "patient_consent_scope", "all_submitted")
        if scope == "none":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Patient consent sharing scope is set to 'none'."
            )

        return

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Unauthorized role for case access."
    )


def is_case_accessible(case: Case, user: User) -> bool:
    """Helper to check if a case is accessible to a user without raising HTTPException."""
    try:
        check_case_access(case, user)
        return True
    except HTTPException:
        return False
