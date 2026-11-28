from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String

from app.database.base import Base


class PublicDemoSession(Base):
    __tablename__ = "public_demo_sessions"

    id = Column(String(32), primary_key=True)
    patient_id = Column(Integer, ForeignKey("users.id"), nullable=False, unique=True)
    professional_id = Column(Integer, ForeignKey("users.id"), nullable=False, unique=True)
    expires_at = Column(DateTime(timezone=True), nullable=False, index=True)
    closed = Column(Boolean, nullable=False, default=False)
    writes = Column(Integer, nullable=False, default=0)
    simulations = Column(Integer, nullable=False, default=0)
