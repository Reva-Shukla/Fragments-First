from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, Boolean
from sqlalchemy.orm import relationship
from app.database.base import Base


class Case(Base):
    __tablename__ = "cases"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    status = Column(String(50), nullable=False, default="open")  # open, in_progress, review, closed
    victim_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    investigator_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    # Patient-controlled sharing consent.
    patient_consent_granted = Column(Boolean, default=False, nullable=False)
    patient_consent_revoked = Column(Boolean, default=False, nullable=False)
    patient_consent_scope = Column(String(50), default="none", nullable=False)
    patient_consent_expires_at = Column(DateTime(timezone=True), nullable=True)
    consent_version = Column(Integer, default=0, nullable=False)

    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    # Relationships
    victim = relationship("User", foreign_keys=[victim_id], back_populates="victim_cases")
    investigator = relationship("User", foreign_keys=[investigator_id], back_populates="investigator_cases")
    statements = relationship("Statement", back_populates="case", cascade="all, delete-orphan")
    evidence = relationship("Evidence", back_populates="case", cascade="all, delete-orphan")
    claims = relationship("Claim", back_populates="case", cascade="all, delete-orphan")
    events = relationship("Event", back_populates="case", cascade="all, delete-orphan")
    investigations = relationship("Investigation", back_populates="case", cascade="all, delete-orphan")
    reports = relationship("Report", back_populates="case", cascade="all, delete-orphan")
    consent_receipts = relationship("ConsentReceipt", back_populates="case", cascade="all, delete-orphan")
