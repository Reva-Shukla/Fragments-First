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
    - Admins can query all logs across the platform.
    - Investigators can query logs associated with their assigned, patient-authorized cases or general activity.
    """
    query = db.query(AuditLog)

    if current_user.role == "investigator":
        # Find cases assigned to investigator with valid consent
        assigned = db.query(Case).filter(Case.investigator_id == current_user.id).all()
        accessible_case_ids = [c.id for c in assigned if is_case_accessible(c, current_user)]

        if case_id is not None:
            if case_id not in accessible_case_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied: Cannot query audit logs for an unassigned or unauthorized case."
                )
            query = query.filter(AuditLog.target_type == "Case", AuditLog.target_id == case_id)
        else:
            # Return logs where target is an assigned case OR action was by investigator
            query = query.filter(
                (AuditLog.user_id == current_user.id) |
                ((AuditLog.target_type == "Case") & (AuditLog.target_id.in_(accessible_case_ids)))
            )
    else:
        if case_id is not None:
            query = query.filter(AuditLog.target_type == "Case", AuditLog.target_id == case_id)

    logs = query.order_by(AuditLog.timestamp.desc()).limit(limit).all()

    result = []
    for log in logs:
        item = AuditLogResponse(
            id=log.id,
            user_id=log.user_id,
            action=log.action,
            target_type=log.target_type,
            target_id=log.target_id,
            details=log.details,
            ip_address=log.ip_address,
            timestamp=log.timestamp,
            user_email=log.user.email if log.user else "system@fragmentsfirst.org",
            user_role=log.user.role if log.user else "system"
        )
        result.append(item)

    return result
