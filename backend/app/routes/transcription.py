from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from sqlalchemy.orm import Session

from app.core.audit import create_audit_log
from app.core.config import settings
from app.core.security import get_current_user
from app.services.public_demo import demo_scope
from app.database.session import get_db
from app.models.user import User
from app.schemas.transcription import TranscriptionResponse, TranscriptionStatusResponse
from app.services.transcription_service import (
    TranscriptionError,
    TranscriptionNotConfiguredError,
    TranscriptionPayloadTooLargeError,
    transcription_service,
)

from app.core.rate_limit import limit_processing

router = APIRouter(prefix="/transcription", tags=["Voice Transcription"])


@router.get("/status", response_model=TranscriptionStatusResponse)
def get_transcription_status(current_user: User = Depends(get_current_user)):
    """
    Returns whether speech-to-text transcription is configured on this server,
    along with safe limits (max duration, max size, supported audio MIME types).
    """
    result = transcription_service.get_status()
    if demo_scope(current_user):
        result.update(available=False, message="Voice transcription is disabled in the public demo.")
    return TranscriptionStatusResponse(**result)


@router.post("/transcribe", dependencies=[Depends(limit_processing)], response_model=TranscriptionResponse)
async def transcribe_audio(
    request: Request,
    audio: UploadFile = File(...),
    consent_granted: bool = Form(False),
    duration_seconds: Optional[float] = Form(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Authenticated speech-to-text transcription endpoint.

    Privacy & Security Guarantees:
    - Requires authenticated user (JWT Bearer token).
    - Requires explicit user consent (`consent_granted=true`) before sending audio externally.
    - Audio is processed strictly in transient memory and discarded immediately after transcription.
    - Audio recordings are never written to public storage or logged.
    - Raw transcripts are never logged or stored automatically as submitted statements;
      the user must review, edit, and explicitly confirm the transcript before submission.
    """
    if not consent_granted:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit user consent is required before sending audio for transcription.",
        )

    if not transcription_service.is_configured():
        raise TranscriptionNotConfiguredError("Transcription not configured")

    max_bytes = int(settings.MAX_AUDIO_UPLOAD_SIZE_MB) * 1024 * 1024
    chunks = []
    total_read = 0

    try:
        while True:
            chunk = await audio.read(64 * 1024)
            if not chunk:
                break
            total_read += len(chunk)
            if total_read > max_bytes:
                raise TranscriptionPayloadTooLargeError(
                    f"Audio recording exceeds the maximum allowed size of {settings.MAX_AUDIO_UPLOAD_SIZE_MB} MB."
                )
            chunks.append(chunk)

        audio_bytes = b"".join(chunks)
        chunks.clear()

        result = transcription_service.transcribe(
            audio_bytes=audio_bytes,
            content_type=audio.content_type,
            filename=audio.filename,
            duration_seconds=duration_seconds,
        )
    except TranscriptionError:
        raise
    finally:
        # Ensure upload handle and transient audio buffers are released promptly
        chunks.clear()
        await audio.close()

    create_audit_log(
        db=db,
        action="AUDIO_TRANSCRIPTION_COMPLETED",
        target_type="User",
        target_id=current_user.id,
        user_id=current_user.id,
        details=f"Transcribed transient user audio ({total_read} bytes, provider={result['provider']})",
        ip_address=request.client.host if request.client else None,
    )

    return TranscriptionResponse(**result)
