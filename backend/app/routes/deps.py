from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy.orm import object_session

from app.core.audit import create_audit_log
from app.models.case import Case
from app.models.consent_receipt import ConsentReceipt
from app.models.reconstruction import Reconstruction
from app.models.statement import Statement
from app.models.user import User
from app.services.public_demo import demo_scope, is_public_demo_email


def enforce_demo_case_boundary(case: Case, user: User) -> None:
    scope = demo_scope(user)
    if scope:
        if case.victim_id != scope.patient_id:
            raise HTTPException(404, "Case not found.")
    elif case.victim and is_public_demo_email(case.victim.email):
        raise HTTPException(404, "Case not found.")


def _record_decision(
    case: Case,
    user: User,
    allowed: bool,
    reason: str,
    resource_type: str = "Case",
    resource_id: Optional[int] = None,
) -> None:
    db = object_session(case)
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Access auditing is unavailable; the requested record was not returned.",
        )
    create_audit_log(
        db=db,
        action="DATA_ACCESS_ALLOWED" if allowed else "DATA_ACCESS_DENIED",
        target_type=resource_type,
        target_id=resource_id if resource_id is not None else case.id,
        user_id=user.id,
        details=f"case_id={case.id}; outcome={'allowed' if allowed else 'denied'}; reason={reason}",
    )


def _expire_consent_if_needed(case: Case) -> bool:
    if (
        not case.patient_consent_granted
        or case.patient_consent_revoked
        or case.patient_consent_scope != "approved_only"
    ):
        return False
    expires_at = case.patient_consent_expires_at
    if expires_at is None:
        return False
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at > datetime.now(timezone.utc):
        return False

    db = object_session(case)
    if db is None:
        return True
    existing = (
        db.query(ConsentReceipt.id)
        .filter(
            ConsentReceipt.case_id == case.id,
            ConsentReceipt.version == case.consent_version,
            ConsentReceipt.action == "expired",
        )
        .first()
    )
    if not existing:
        db.add(
            ConsentReceipt(
                case_id=case.id,
                patient_id=case.victim_id,
                actor_id=None,
                version=case.consent_version,
                action="expired",
                consent_granted=case.patient_consent_granted,
                consent_revoked=case.patient_consent_revoked,
                scope=case.patient_consent_scope,
                expires_at=case.patient_consent_expires_at,
            )
        )
        db.flush()
        create_audit_log(
            db=db,
            action="CONSENT_EXPIRED",
            target_type="Case",
            target_id=case.id,
            user_id=None,
            details=f"Consent version {case.consent_version} expired.",
        )
    return True


def check_case_access(
    case: Case,
    user: User,
    write_access: bool = False,
    resource_type: str = "Case",
    resource_id: Optional[int] = None,
) -> None:
    """Enforce patient ownership or receipt-backed, approved-only professional access."""
    enforce_demo_case_boundary(case, user)
    consent_expired = _expire_consent_if_needed(case)
    if user.role == "victim" and case.victim_id == user.id:
        _record_decision(case, user, True, "patient_owner", resource_type, resource_id)
        return

    if user.role != "investigator":
        _record_decision(case, user, False, "role_not_authorized", resource_type, resource_id)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: this role cannot access patient records.",
        )

    reason = "allowed"
    if case.investigator_id != user.id:
        reason = "professional_not_assigned"
    elif not case.patient_consent_granted:
        reason = "consent_not_granted"
    elif case.patient_consent_revoked:
        reason = "consent_revoked"
    elif case.patient_consent_scope != "approved_only":
        reason = "scope_not_approved_only"
    elif consent_expired:
        reason = "consent_expired"
    else:
        db = object_session(case)
        if db is None:
            reason = "access_audit_unavailable"
        else:
            receipt = (
                db.query(ConsentReceipt.id)
                .filter(
                    ConsentReceipt.case_id == case.id,
                    ConsentReceipt.patient_id == case.victim_id,
                    ConsentReceipt.version == case.consent_version,
                    ConsentReceipt.action.in_(("granted", "updated")),
                    ConsentReceipt.consent_granted.is_(True),
                    ConsentReceipt.consent_revoked.is_(False),
                    ConsentReceipt.scope == "approved_only",
                )
                .first()
            )
            if not receipt:
                reason = "current_consent_receipt_missing"
            else:
                has_approved = (
                    db.query(Reconstruction.id)
                    .join(Statement, Reconstruction.statement_id == Statement.id)
                    .filter(
                        Reconstruction.case_id == case.id,
                        Reconstruction.is_approved.is_(True),
                        Statement.case_id == case.id,
                        Statement.is_draft.is_(False),
                        Statement.status == "approved",
                    )
                    .first()
                )
                if not has_approved:
                    reason = "no_patient_approved_narrative"

    if reason != "allowed":
        _record_decision(case, user, False, reason, resource_type, resource_id)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: assigned-professional access requires active, versioned patient consent and a patient-approved narrative.",
        )

    _record_decision(case, user, True, "assigned_approved_only_consent", resource_type, resource_id)


def check_statement_access(statement: Statement, user: User) -> None:
    case = statement.case
    check_case_access(case, user, resource_type="Statement", resource_id=statement.id)
    if statement.case_id != case.id or statement.victim_id != case.victim_id:
        _record_decision(case, user, False, "statement_owner_mismatch", "Statement", statement.id)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: the narrative is not associated with its recorded patient history.",
        )
    if user.role != "investigator":
        return
    db = object_session(statement)
    approved_reconstruction = (
        db.query(Reconstruction.id)
        .filter(
            Reconstruction.statement_id == statement.id,
            Reconstruction.case_id == statement.case_id,
            Reconstruction.is_approved.is_(True),
        )
        .first()
    ) if db is not None else None
    if statement.is_draft or statement.status != "approved" or not approved_reconstruction:
        _record_decision(statement.case, user, False, "statement_version_not_approved", "Statement", statement.id)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: only patient-approved narrative versions may be shared.",
        )


def check_reconstruction_access(reconstruction: Reconstruction, user: User) -> None:
    statement = reconstruction.statement
    check_statement_access(statement, user)
    if reconstruction.statement_id != statement.id or reconstruction.case_id != statement.case_id:
        _record_decision(
            statement.case,
            user,
            False,
            "reconstruction_provenance_mismatch",
            "Reconstruction",
            reconstruction.id,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: reconstruction provenance does not match the patient narrative.",
        )
    if user.role == "investigator" and (
        not reconstruction.is_approved
    ):
        _record_decision(
            statement.case,
            user,
            False,
            "reconstruction_version_not_approved",
            "Reconstruction",
            reconstruction.id,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: only patient-approved reconstruction versions may be shared.",
        )


def require_patient_owner(case: Case, user: User, resource_type: str, resource_id: Optional[int] = None) -> None:
    enforce_demo_case_boundary(case, user)
    if user.role == "victim" and case.victim_id == user.id:
        _record_decision(case, user, True, "patient_owner", resource_type, resource_id)
        return
    _record_decision(case, user, False, "patient_owner_only_resource", resource_type, resource_id)
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Access denied: this resource is available only to the patient who owns the health history.",
    )


def is_case_accessible(case: Case, user: User) -> bool:
    """Return whether a case is accessible, while recording the access decision."""
    try:
        check_case_access(case, user)
        return True
    except HTTPException as exc:
        if exc.status_code == status.HTTP_403_FORBIDDEN:
            return False
        raise
