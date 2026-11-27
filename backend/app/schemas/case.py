from datetime import datetime
from typing import Optional, List, Literal, Dict, Any
from pydantic import BaseModel, Field, ConfigDict
from app.schemas.user import UserResponse


class CaseBase(BaseModel):
    title: str = Field(..., min_length=3, max_length=255)
    description: Optional[str] = None


class CaseCreate(CaseBase):
    model_config = ConfigDict(extra="forbid")


class CaseUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None

    model_config = ConfigDict(extra="forbid")


class CaseAssignInvestigator(BaseModel):
    investigator_id: int


class CaseConsentUpdate(BaseModel):
    patient_consent_granted: Optional[bool] = None
    patient_consent_revoked: Optional[bool] = None
    patient_consent_scope: Optional[Literal["approved_only", "none"]] = None
    patient_consent_expires_at: Optional[datetime] = None


class ConsentReceiptResponse(BaseModel):
    id: int
    case_id: int
    patient_id: int
    actor_id: Optional[int] = None
    version: int
    action: str
    consent_granted: bool
    consent_revoked: bool
    scope: str
    expires_at: Optional[datetime] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class CaseConsentResponse(BaseModel):
    case_id: int
    patient_consent_granted: bool
    patient_consent_revoked: bool
    patient_consent_scope: str
    patient_consent_expires_at: Optional[datetime] = None
    consent_version: int
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class CaseResponse(CaseBase):
    id: int
    status: str
    victim_id: int
    investigator_id: Optional[int] = None
    patient_consent_granted: bool = False
    patient_consent_revoked: bool = False
    patient_consent_scope: str = "none"
    patient_consent_expires_at: Optional[datetime] = None
    consent_version: int = 0
    created_at: datetime
    updated_at: datetime
    victim: Optional[UserResponse] = None
    investigator: Optional[UserResponse] = None

    model_config = ConfigDict(from_attributes=True)


class CaseActivityItem(BaseModel):
    id: int
    action: str
    target_type: str
    target_id: Optional[int] = None
    details: Optional[str] = None
    timestamp: datetime


class CaseDetailResponse(CaseResponse):
    statement_count: int = 0
    evidence_count: Optional[int] = None
    claim_count: int = 0
    recent_activity: List[CaseActivityItem] = []


class DashboardStatsResponse(BaseModel):
    assigned_cases_count: int = 0
    active_cases_count: int = 0
    pending_reviews_count: Optional[int] = None
    approved_reconstructions_count: int = 0
    supporting_records_count: Optional[int] = None
    evidence_by_type: List[Dict[str, Any]] = []
    claims_by_status: Dict[str, int] = {}
    verification_throughput: List[Dict[str, Any]] = []
