from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from app.database.base import Base


class ConsentReceipt(Base):
    __tablename__ = "consent_receipts"
    __table_args__ = (
        UniqueConstraint("case_id", "version", "action", name="uq_consent_receipt_version_action"),
    )

    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(Integer, ForeignKey("cases.id"), nullable=False, index=True)
    patient_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    actor_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    version = Column(Integer, nullable=False)
    action = Column(String(32), nullable=False)
    consent_granted = Column(Boolean, nullable=False)
    consent_revoked = Column(Boolean, nullable=False)
    scope = Column(String(32), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)

    case = relationship("Case", back_populates="consent_receipts")
