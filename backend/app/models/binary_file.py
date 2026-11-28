from sqlalchemy import CheckConstraint, Column, ForeignKey, Integer, LargeBinary
from sqlalchemy.orm import deferred

from app.database.base import Base


class BinaryFile(Base):
    __tablename__ = "binary_files"
    __table_args__ = (
        CheckConstraint(
            "(evidence_id IS NOT NULL AND report_id IS NULL) OR (evidence_id IS NULL AND report_id IS NOT NULL)",
            name="ck_binary_files_single_parent",
        ),
        CheckConstraint(
            "size_bytes BETWEEN 1 AND 2097152 AND length(content) = size_bytes",
            name="ck_binary_files_size",
        ),
    )

    id = Column(Integer, primary_key=True)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    evidence_id = Column(Integer, ForeignKey("evidence.id", ondelete="CASCADE"), unique=True)
    report_id = Column(Integer, ForeignKey("reports.id", ondelete="CASCADE"), unique=True)
    size_bytes = Column(Integer, nullable=False)
    content = deferred(Column(LargeBinary, nullable=False))
