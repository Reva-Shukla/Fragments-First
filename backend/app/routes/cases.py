from typing import List, Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.services.public_demo import demo_scope, is_public_demo_email, validate_demo_payload
from app.core.security import get_current_user, require_roles
from app.core.audit import create_audit_log
from app.database.session import get_db
from app.models.case import Case
from app.models.user import User
from app.models.statement import Statement
from app.models.reconstruction import Reconstruction
from app.models.claim import Claim
from app.models.audit_log import AuditLog
from app.models.consent_receipt import ConsentReceipt
from app.schemas.user import UserResponse
from app.schemas.case import (
    CaseCreate,
    CaseUpdate,
    CaseResponse,
    CaseDetailResponse,
    CaseAssignInvestigator,
    CaseActivityItem,
    CaseConsentUpdate,
    CaseConsentResponse,
    ConsentReceiptResponse,
    DashboardStatsResponse,
)
from app.routes.deps import check_case_access, enforce_demo_case_boundary, is_case_accessible, require_patient_owner

router = APIRouter(prefix="/cases", tags=["Cases"])


def _sanitize_victim_pii(victim: Optional[User], requesting_user: User) -> Optional[UserResponse]:
    """Protects patient identity by masking PII when accessed by professionals."""
    if not victim:
        return None
    if requesting_user.role == "investigator":
        alias = victim.username or f"Patient-{victim.id}"
        return UserResponse(
            id=victim.id,
            email=f"patient-{victim.id}@fragmentsfirst.org",
            full_name=alias,
            username=victim.username,
            role="victim",
            is_active=victim.is_active,
            created_at=victim.created_at,
            updated_at=victim.updated_at
        )
    return UserResponse.model_validate(victim)


@router.post("", response_model=CaseResponse, status_code=status.HTTP_201_CREATED)
def create_case(
    case_in: CaseCreate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Create a private patient-owned health history."""
    if current_user.role != "victim":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only patients can create their own health histories.",
        )
    validate_demo_payload(current_user, case_in)
    case = Case(
        title=case_in.title,
        description=case_in.description,
        status="open",
        victim_id=current_user.id,
        investigator_id=None,
        patient_consent_granted=False,
        patient_consent_revoked=False,
        patient_consent_scope="none",
        patient_consent_expires_at=None,
        consent_version=0,
    )
    db.add(case)
    db.commit()
    db.refresh(case)

    create_audit_log(
        db=db,
        action="CASE_CREATED",
        target_type="Case",
        target_id=case.id,
        user_id=current_user.id,
        details=f"Created private case record #{case.id}.",
        ip_address=request.client.host if request.client else None
    )

    resp = CaseResponse.model_validate(case)
    resp.victim = _sanitize_victim_pii(case.victim, current_user)
    return resp


@router.get("", response_model=List[CaseResponse])
def list_cases(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retrieves all authorized cases for current user.
    - Victims only retrieve cases where they are the victim.
    - Investigators strictly retrieve assigned cases with valid consent.
    - Administrators do not receive patient-record access through this endpoint.
    """
    if current_user.role == "victim":
        cases = db.query(Case).filter(Case.victim_id == current_user.id).order_by(Case.created_at.desc()).all()
        for case in cases:
            check_case_access(case, current_user)
    elif current_user.role == "investigator":
        assigned = db.query(Case).filter(Case.investigator_id == current_user.id).order_by(Case.created_at.desc()).all()
        cases = [c for c in assigned if is_case_accessible(c, current_user)]
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrators cannot access patient records.")

    result = []
    for c in cases:
        item = CaseResponse.model_validate(c)
        if current_user.role == "investigator":
            item.title = f"Patient record #{c.id}"
            item.description = None
        item.victim = _sanitize_victim_pii(c.victim, current_user)
        result.append(item)
    return result


@router.get("/dashboard/stats", response_model=DashboardStatsResponse)
def get_dashboard_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["investigator", "admin"]))
):
    """
    Computes real-time dashboard analytics directly from genuine database records.
    Filters exclusively to cases accessible to the authenticated professional under current consent governance.
    """
    if current_user.role != "investigator":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Patient-record dashboard access is restricted.")
    assigned = db.query(Case).filter(Case.investigator_id == current_user.id).all()
    accessible_cases = [c for c in assigned if is_case_accessible(c, current_user)]

    assigned_cases_count = len(accessible_cases)
    active_cases_count = sum(1 for c in accessible_cases if c.status in ("open", "in_progress", "Active Investigation"))

    case_ids = [c.id for c in accessible_cases]
    if not case_ids:
        return DashboardStatsResponse(
            assigned_cases_count=0,
            active_cases_count=0,
            pending_reviews_count=None,
            approved_reconstructions_count=0,
            supporting_records_count=None,
            evidence_by_type=[],
            claims_by_status={},
            verification_throughput=[]
        )

    approved_reconstructions_count = (
        db.query(Reconstruction.id)
        .join(Statement, Reconstruction.statement_id == Statement.id)
        .join(Case, Statement.case_id == Case.id)
        .filter(
            Case.id.in_(case_ids),
            Reconstruction.case_id == Case.id,
            Statement.victim_id == Case.victim_id,
            Reconstruction.is_approved.is_(True),
            Statement.is_draft.is_(False),
            Statement.status == "approved",
        )
        .count()
    )

    return DashboardStatsResponse(
        assigned_cases_count=assigned_cases_count,
        active_cases_count=active_cases_count,
        pending_reviews_count=None,
        approved_reconstructions_count=approved_reconstructions_count,
        supporting_records_count=None,
        evidence_by_type=[],
        claims_by_status={},
        verification_throughput=[]
    )


@router.get("/{case_id}", response_model=CaseDetailResponse)
def get_case(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Retrieves full case details, entity counts, and recent activity logs."""
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    check_case_access(case, current_user)

    activity_logs = []
    if current_user.role == "victim":
        activity_logs = db.query(AuditLog).filter(
            AuditLog.target_type == "Case",
            AuditLog.target_id == case.id
        ).order_by(AuditLog.timestamp.desc()).limit(15).all()

    activity_items = [
        CaseActivityItem(
            id=log.id,
            action=log.action,
            target_type=log.target_type,
            target_id=log.target_id,
            details=log.details,
            timestamp=log.timestamp
        )
        for log in activity_logs
    ]

    return CaseDetailResponse(
        id=case.id,
        title=case.title if current_user.role == "victim" else f"Patient record #{case.id}",
        description=case.description if current_user.role == "victim" else None,
        status=case.status,
        victim_id=case.victim_id,
        investigator_id=case.investigator_id,
        patient_consent_granted=case.patient_consent_granted,
        patient_consent_revoked=case.patient_consent_revoked,
        patient_consent_scope=case.patient_consent_scope,
        patient_consent_expires_at=case.patient_consent_expires_at,
        consent_version=case.consent_version,
        created_at=case.created_at,
        updated_at=case.updated_at,
        victim=_sanitize_victim_pii(case.victim, current_user),
        investigator=UserResponse.model_validate(case.investigator) if case.investigator else None,
        statement_count=(
            db.query(Statement.id).filter(Statement.case_id == case.id).count()
            if current_user.role == "victim"
            else db.query(Statement.id)
            .join(Reconstruction, Reconstruction.statement_id == Statement.id)
            .filter(
                Statement.case_id == case.id,
                Statement.victim_id == case.victim_id,
                Statement.is_draft.is_(False),
                Statement.status == "approved",
                Reconstruction.case_id == case.id,
                Reconstruction.statement_id == Statement.id,
                Reconstruction.is_approved.is_(True),
            ).distinct().count()
        ),
        evidence_count=len(case.evidence) if current_user.role == "victim" else None,
        claim_count=(
            len(case.claims)
            if current_user.role == "victim"
            else db.query(Claim.id)
            .join(Reconstruction, Claim.reconstruction_id == Reconstruction.id)
            .join(Statement, Claim.statement_id == Statement.id)
            .filter(
                Claim.case_id == case.id,
                Claim.statement_id == Statement.id,
                Reconstruction.case_id == case.id,
                Reconstruction.statement_id == Statement.id,
                Statement.victim_id == case.victim_id,
                Statement.case_id == case.id,
                Reconstruction.is_approved.is_(True),
                Statement.is_draft.is_(False),
                Statement.status == "approved",
            )
            .count()
        ),
        recent_activity=activity_items
    )


@router.put("/{case_id}", response_model=CaseResponse)
def update_case(
    case_id: int,
    case_in: CaseUpdate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Updates patient-editable case metadata only."""
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    require_patient_owner(case, current_user, "Case")

    validate_demo_payload(current_user, case_in)
    if case_in.title is not None:
        case.title = case_in.title
    if case_in.description is not None:
        case.description = case_in.description

    db.commit()
    db.refresh(case)

    create_audit_log(
        db=db,
        action="CASE_UPDATED",
        target_type="Case",
        target_id=case.id,
        user_id=current_user.id,
        details=f"Updated patient-editable metadata for case #{case.id}.",
        ip_address=request.client.host if request.client else None
    )

    resp = CaseResponse.model_validate(case)
    resp.victim = _sanitize_victim_pii(case.victim, current_user)
    return resp


@router.put("/{case_id}/assign", response_model=CaseResponse)
def assign_investigator(
    case_id: int,
    assign_in: CaseAssignInvestigator,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Assigns an investigator to a case."""
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    require_patient_owner(case, current_user, "Case")

    investigator = db.query(User).filter(
        User.id == assign_in.investigator_id,
        User.role == "investigator",
        User.is_active.is_(True),
    ).first()
    if not investigator:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Investigator user not found")
    scope = demo_scope(current_user)
    if (scope and investigator.id != scope.professional_id) or (
        not scope and is_public_demo_email(investigator.email)
    ):
        raise HTTPException(404, "Investigator user not found")
    patient_is_demo = current_user.email == settings.DEMO_VICTIM_EMAIL
    professional_is_demo = investigator.email == settings.DEMO_INVESTIGATOR_EMAIL
    if patient_is_demo != professional_is_demo:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Investigator user not found",
        )

    case.investigator_id = investigator.id
    db.commit()
    db.refresh(case)

    create_audit_log(
        db=db,
        action="CASE_INVESTIGATOR_ASSIGNED",
        target_type="Case",
        target_id=case.id,
        user_id=current_user.id,
        details=f"Assigned investigator ID {investigator.id} to case #{case.id}",
        ip_address=request.client.host if request.client else None
    )

    resp = CaseResponse.model_validate(case)
    resp.victim = _sanitize_victim_pii(case.victim, current_user)
    return resp


@router.put("/{case_id}/consent", response_model=CaseConsentResponse)
def update_case_consent(
    case_id: int,
    consent_in: CaseConsentUpdate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Patient-directed consent governance endpoint. Only the patient owner can grant or revoke access.
    """
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    enforce_demo_case_boundary(case, current_user)
    if current_user.role != "victim" or case.victim_id != current_user.id:
        create_audit_log(
            db=db,
            action="CONSENT_CHANGE_DENIED",
            target_type="Case",
            target_id=case.id,
            user_id=current_user.id,
            details="Consent change denied; actor is not the patient owner.",
            ip_address=request.client.host if request.client else None,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Only the patient author can configure consent settings for this case."
        )

    requested_scope = consent_in.patient_consent_scope
    requested_grant = consent_in.patient_consent_granted
    requested_revoke = consent_in.patient_consent_revoked is True
    now = datetime.now(timezone.utc)

    if requested_grant is True and requested_scope == "none":
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="A grant requires approved-only sharing.")
    if requested_grant is True and requested_revoke:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Consent cannot be granted and revoked in the same request.")

    if requested_revoke or requested_grant is False:
        case.patient_consent_granted = False
        case.patient_consent_revoked = True
        case.patient_consent_scope = "none"
        case.patient_consent_expires_at = None
        receipt_action = "revoked"
    elif requested_grant is True:
        expires_at = consent_in.patient_consent_expires_at
        if expires_at is not None:
            normalized_expiry = expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=timezone.utc)
            if normalized_expiry <= now:
                raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Consent expiration must be in the future.")
        case.patient_consent_granted = True
        case.patient_consent_revoked = False
        case.patient_consent_scope = "approved_only"
        case.patient_consent_expires_at = expires_at
        receipt_action = "granted" if not case.consent_version else "updated"
    else:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Explicit grant or revoke action is required.")

    case.consent_version += 1
    receipt = ConsentReceipt(
        case_id=case.id,
        patient_id=case.victim_id,
        actor_id=current_user.id,
        version=case.consent_version,
        action=receipt_action,
        consent_granted=case.patient_consent_granted,
        consent_revoked=case.patient_consent_revoked,
        scope=case.patient_consent_scope,
        expires_at=case.patient_consent_expires_at,
    )
    db.add(receipt)
    db.add(
        AuditLog(
            user_id=current_user.id,
            action=f"CONSENT_{receipt_action.upper()}",
            target_type="Case",
            target_id=case.id,
            details=f"Consent version {case.consent_version}; scope={case.patient_consent_scope}; granted={case.patient_consent_granted}.",
            ip_address=request.client.host if request.client else None,
        )
    )
    db.commit()
    db.refresh(case)

    return CaseConsentResponse(
        case_id=case.id,
        patient_consent_granted=case.patient_consent_granted,
        patient_consent_revoked=case.patient_consent_revoked,
        patient_consent_scope=case.patient_consent_scope,
        patient_consent_expires_at=case.patient_consent_expires_at,
        consent_version=case.consent_version,
        updated_at=case.updated_at
    )


@router.get("/{case_id}/consent", response_model=CaseConsentResponse)
def get_case_consent(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Retrieves current patient consent settings for a case."""
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    check_case_access(case, current_user)

    return CaseConsentResponse(
        case_id=case.id,
        patient_consent_granted=case.patient_consent_granted,
        patient_consent_revoked=case.patient_consent_revoked,
        patient_consent_scope=case.patient_consent_scope,
        patient_consent_expires_at=case.patient_consent_expires_at,
        consent_version=case.consent_version,
        updated_at=case.updated_at
    )


@router.get("/{case_id}/consent/receipts", response_model=List[ConsentReceiptResponse])
def get_consent_receipts(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")
    enforce_demo_case_boundary(case, current_user)
    if current_user.role != "victim" or case.victim_id != current_user.id:
        create_audit_log(
            db=db,
            action="CONSENT_RECEIPTS_ACCESS_DENIED",
            target_type="Case",
            target_id=case.id,
            user_id=current_user.id,
            details="Consent receipt history is patient-owner only.",
        )
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the patient owner can view consent receipts.")
    return (
        db.query(ConsentReceipt)
        .filter(ConsentReceipt.case_id == case.id, ConsentReceipt.patient_id == case.victim_id)
        .order_by(ConsentReceipt.created_at.desc(), ConsentReceipt.id.desc())
        .all()
    )


@router.get("/{case_id}/activity", response_model=List[CaseActivityItem])
def get_case_activity(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Retrieves full chronological audit activity history for a case."""
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    enforce_demo_case_boundary(case, current_user)
    if current_user.role != "victim" or case.victim_id != current_user.id:
        create_audit_log(
            db=db,
            action="CASE_ACTIVITY_ACCESS_DENIED",
            target_type="Case",
            target_id=case.id,
            user_id=current_user.id,
            details="Case activity history is patient-owner only.",
        )
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the patient owner can view case activity.")

    logs = db.query(AuditLog).filter(
        AuditLog.target_type == "Case",
        AuditLog.target_id == case.id
    ).order_by(AuditLog.timestamp.desc()).all()

    return [
        CaseActivityItem(
            id=l.id,
            action=l.action,
            target_type=l.target_type,
            target_id=l.target_id,
            details=l.details,
            timestamp=l.timestamp
        )
        for l in logs
    ]
