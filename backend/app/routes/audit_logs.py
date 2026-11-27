from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel, ConfigDict

from app.core.security import require_roles
from app.database.session import get_db
from app.models.audit_log import AuditLog
from app.models.case import Case
from app.models.user import User
from app.routes.deps import is_case_accessible
from app.core.audit import create_audit_log

router = APIRouter(prefix="/audit-logs", tags=["Audit Logs"])


class AuditLogResponse(BaseModel):
    id: int
    user_id: Optional[int] = None
    action: str
    target_type: str
    target_id: Optional[int] = None
    details: Optional[str] = None
    ip_address: Optional[str] = None
    timestamp: datetime
    user_email: Optional[str] = None
    user_role: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


@router.get("", response_model=List[AuditLogResponse])
def list_audit_logs(
    case_id: Optional[int] = Query(None, description="Optional filter by case ID"),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["investigator", "admin"]))
):
    """
    Retrieves chronological, tamper-evident audit logs.
    Professionals can view only their own access-decision events for currently accessible cases.
    """
    if current_user.role != "investigator":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrators do not receive patient audit-log access.",
        )
    query = db.query(AuditLog).filter(
        AuditLog.action.in_(("DATA_ACCESS_ALLOWED", "DATA_ACCESS_DENIED", "CONSENT_EXPIRED")),
        AuditLog.target_type == "Case",
        AuditLog.user_id == current_user.id,
    )

    assigned = db.query(Case).filter(Case.investigator_id == current_user.id).all()
    accessible_case_ids = [c.id for c in assigned if is_case_accessible(c, current_user)]

    if case_id is not None:
        if case_id not in accessible_case_ids:
            create_audit_log(
                db=db,
                action="AUDIT_LOG_ACCESS_DENIED",
                target_type="Case",
                target_id=case_id,
                user_id=current_user.id,
                details="Audit-log access denied for an inaccessible case.",
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: this case is not currently accessible.",
            )
        query = query.filter(AuditLog.target_id == case_id)
    else:
        query = query.filter(AuditLog.target_id.in_(accessible_case_ids))

    logs = query.order_by(AuditLog.timestamp.desc()).limit(limit).all()

    result = []
    for log in logs:
        item = AuditLogResponse(
            id=log.id,
            user_id=log.user_id,
            action=log.action,
            target_type=log.target_type,
            target_id=log.target_id,
            details=log.details if log.action.startswith("DATA_ACCESS_") else "Consent expired.",
            ip_address=None,
            timestamp=log.timestamp,
            user_email=None,
            user_role=log.user.role if log.user and log.user.role == "investigator" else "system"
        )
        result.append(item)

    return result
