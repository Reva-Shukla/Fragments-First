from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, JSON
from sqlalchemy.orm import relationship
from app.database.base import Base

class PatientHistory(Base):
    __tablename__ = "patient_histories"

    id = Column(Integer, primary_key=True, index=True)
    # Link to the statement this history belongs to (the original patient statement)
    statement_id = Column(Integer, ForeignKey("statements.id"), nullable=False, index=True)
    # Optionally link to the reconstruction version this history was recorded against
    reconstruction_id = Column(Integer, ForeignKey("reconstructions.id"), nullable=True, unique=True)
    version = Column(Integer, default=1, nullable=False)
    # Structured fields (JSON for flexibility, accepting unknown/approximate values)
    chief_concerns = Column(JSON, default=list)
    onset = Column(JSON, default=list)
    existing_conditions = Column(JSON, default=list)
    medications = Column(JSON, default=list)
    allergies = Column(JSON, default=list)
    previous_treatments = Column(JSON, default=list)
    relevant_events = Column(JSON, default=list)
    missing_information = Column(JSON, default=list)
    clarification_questions = Column(JSON, default=list)
    # Optional reference to an exact excerpt in the original narrative
    source_excerpt = Column(Text, nullable=True)
    source_span = Column(JSON, nullable=True)
    temporal_precision = Column(String(32), nullable=True)

    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    # Relationships
    statement = relationship("Statement", back_populates="patient_histories")
    reconstruction = relationship("Reconstruction", back_populates="patient_histories")
