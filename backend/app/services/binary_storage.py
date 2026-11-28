from fastapi import HTTPException
from fastapi.responses import Response
from sqlalchemy import func, select

from app.models.binary_file import BinaryFile

DATABASE_PREFIX = "database:"
FILE_LIMIT = 2 * 1024 * 1024
ACCOUNT_BYTES = 8 * 1024 * 1024
TOTAL_BYTES = 64 * 1024 * 1024
ACCOUNT_FILES = 32
TOTAL_FILES = 512


def check_file_size(size):
    if not 0 < size <= FILE_LIMIT:
        raise HTTPException(413, "Database files must be between 1 byte and 2 MiB.")


def add_binary_file(db, *, owner_id, content, evidence_id=None, report_id=None):
    """Use the caller's transaction for both quota allocation and binary persistence."""
    check_file_size(len(content))
    if db.get_bind().dialect.name != "postgresql":
        raise RuntimeError("Database binary storage requires PostgreSQL.")
    db.connection().exec_driver_sql("SELECT pg_advisory_xact_lock(417308392)")
    totals = select(func.count(), func.coalesce(func.sum(BinaryFile.size_bytes), 0))
    count, size = db.execute(totals).one()
    owner_count, owner_size = db.execute(totals.where(BinaryFile.owner_id == owner_id)).one()
    if count >= TOTAL_FILES or size + len(content) > TOTAL_BYTES:
        raise HTTPException(507, "Shared document storage is full.")
    if owner_count >= ACCOUNT_FILES or owner_size + len(content) > ACCOUNT_BYTES:
        raise HTTPException(409, "Your document storage quota has been reached.")
    db.add(BinaryFile(
        owner_id=owner_id, evidence_id=evidence_id, report_id=report_id,
        size_bytes=len(content), content=content,
    ))


def read_binary_file(db, *, owner_id, evidence_id=None, report_id=None):
    link = BinaryFile.evidence_id == evidence_id if evidence_id is not None else BinaryFile.report_id == report_id
    content = db.scalar(select(BinaryFile.content).where(link, BinaryFile.owner_id == owner_id))
    if content is None:
        raise HTTPException(404, "File is unavailable.")
    return content


def binary_download(content, filename, media_type):
    return Response(
        content=content, media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"', "X-Content-Type-Options": "nosniff"},
    )
