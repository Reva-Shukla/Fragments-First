from datetime import datetime
from typing import Optional, List, Literal, Dict, Any
from pydantic import BaseModel, Field, ConfigDict
from app.schemas.user import UserResponse


class CaseBase(BaseModel):
    title: str = Field(..., min_length=3, max_length=255)
    description: Optional[str] = None


class CaseCreate(CaseBase):
    victim_id: Optional[int] = Field(None, description="Victim ID. Defaults to the requesting user if they are a victim.")
    investigator_id: Optional[int] = None
    patient_consent_granted: Optional[bool] = True
    patient_consent_revoked: Optional[bool] = False
    patient_consent_scope: Optional[Literal["all_submitted", "approved_only", "none"]] = "all_submitted"
    patient_consent_expires_at: Optional[datetime] = None


class CaseUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    status: Optional[Literal["open", "in_progress", "review", "closed"]] = None
    investigator_id: Optional[int] = None


class CaseAssignInvestigator(BaseModel):
    investigator_id: int


class CaseConsentUpdate(BaseModel):
    patient_consent_granted: Optional[bool] = None
    patient_consent_revoked: Optional[bool] = None
    patient_consent_scope: Optional[Literal["all_submitted", "approved_only", "none"]] = None
    patient_consent_expires_at: Optional[datetime] = None


class CaseConsentResponse(BaseModel):
    case_id: int
    patient_consent_granted: bool
    patient_consent_revoked: bool
    patient_consent_scope: str
    patient_consent_expires_at: Optional[datetime] = None
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class CaseResponse(CaseBase):
    id: int
    status: str
    victim_id: int
    investigator_id: Optional[int] = None
    patient_consent_granted: bool = True
    patient_consent_revoked: bool = False
    patient_consent_scope: str = "all_submitted"
    patient_consent_expires_at: Optional[datetime] = None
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
    evidence_count: int = 0
    claim_count: int = 0
    recent_activity: List[CaseActivityItem] = []


class DashboardStatsResponse(BaseModel):
    assigned_cases_count: int = 0
    active_cases_count: int = 0
    pending_reviews_count: int = 0
    approved_reconstructions_count: int = 0
    supporting_records_count: int = 0
    evidence_by_type: List[Dict[str, Any]] = []
    claims_by_status: Dict[str, int] = {}
    verification_throughput: List[Dict[str, Any]] = []
