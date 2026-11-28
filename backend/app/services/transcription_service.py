"""
Modular Speech-to-Text Transcription Service — Fragment First

Reusable across statement intake and future medico-legal documentation workflows.

Design & Safety Rules:
  - Does NOT assume Prune's text-generation proxy endpoint can transcribe raw audio.
  - Never fabricates or mocks transcripts when no transcription provider is configured.
  - Processes audio in memory only; never writes permanent audio recordings to disk.
  - Never logs or returns raw audio bytes, transcripts, API keys, or authorization headers.
  - Supports opt-in transcription via the installed `google-genai` SDK when
    TRANSCRIPTION_PROVIDER=gemini and GEMINI_API_KEY are explicitly configured in backend/.env.
"""

import logging
import time
from typing import Dict, Any, Optional, Tuple

import httpx

from app.core.config import settings

logger = logging.getLogger("fragment_first.transcription")

# Supported browser MediaRecorder & standard audio MIME types (base type -> canonical Gemini MIME)
CANONICAL_AUDIO_MIME_TYPES = {
    "audio/webm": "audio/webm",
    "audio/ogg": "audio/ogg",
    "audio/mp4": "audio/mp4",
    "audio/x-m4a": "audio/m4a",
    "audio/m4a": "audio/m4a",
    "audio/mpeg": "audio/mpeg",
    "audio/mp3": "audio/mp3",
    "audio/wav": "audio/wav",
    "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav",
    "audio/aac": "audio/aac",
}

ALLOWED_AUDIO_EXTENSIONS = {
    ".webm": "audio/webm",
    ".ogg": "audio/ogg",
    ".mp4": "audio/mp4",
    ".m4a": "audio/m4a",
    ".mp3": "audio/mp3",
    ".wav": "audio/wav",
    ".aac": "audio/aac",
}

VERBATIM_TRANSCRIPTION_PROMPT = (
    "Transcribe this spoken audio recording verbatim into plain text.\n"
    "MANDATORY RULES:\n"
    "1. Preserve the speaker's exact wording, hesitations, and expressions of uncertainty "
    "(such as 'maybe', 'I think', 'around', 'I'm not sure').\n"
    "2. Do NOT add, invent, or infer missing words, names, times, diagnoses, or facts.\n"
    "3. If a word or phrase is genuinely unintelligible, write [inaudible].\n"
    "4. Do NOT summarize, interpret, diagnose, or evaluate credibility or liability.\n"
    "5. Transcribe from the first spoken word to the last. Include spoken introductions, "
    "disclaimers, asides, and closing remarks, even if they are unrelated to the topic. "
    "Never omit sentences that sound like setup or commentary.\n"
    "6. Output only the spoken words as plain text. Do not add your own introduction, "
    "markdown, or commentary."
)


# ── Structured Transcription Errors ────────────────────────────────────────────

class TranscriptionError(Exception):
    """Base structured error for transcription pipeline failures (never includes secrets or audio)."""

    status_code: int = 502
    error_code: str = "TRANSCRIPTION_ERROR"

    def __init__(
        self,
        safe_message: str,
        *,
        status_code: Optional[int] = None,
        error_code: Optional[str] = None,
        provider_error_category: Optional[str] = None,
        provider_http_status: Optional[int] = None,
        model: Optional[str] = None,
    ) -> None:
        super().__init__(safe_message)
        self.safe_message = safe_message
        if status_code is not None:
            self.status_code = status_code
        if error_code is not None:
            self.error_code = error_code
        self.provider_error_category = provider_error_category
        self.provider_http_status = provider_http_status
        self.model = model


class TranscriptionNotConfiguredError(TranscriptionError):
    status_code = 503
    error_code = "TRANSCRIPTION_NOT_CONFIGURED"


class TranscriptionValidationError(TranscriptionError):
    status_code = 400
    error_code = "TRANSCRIPTION_VALIDATION_ERROR"


class TranscriptionPayloadTooLargeError(TranscriptionError):
    status_code = 413
    error_code = "TRANSCRIPTION_FILE_TOO_LARGE"


class TranscriptionProviderError(TranscriptionError):
    status_code = 502
    error_code = "TRANSCRIPTION_PROVIDER_ERROR"


# ── Validation Helpers ─────────────────────────────────────────────────────────

def normalize_audio_mime(content_type: Optional[str]) -> str:
    """Normalizes MIME types such as 'audio/webm;codecs=opus' -> 'audio/webm'."""
    if not content_type:
        return ""
    return content_type.split(";", 1)[0].strip().lower()


def validate_audio_input(
    *,
    content_type: Optional[str],
    filename: Optional[str],
    size_bytes: int,
    duration_seconds: Optional[float] = None,
) -> Tuple[str, Optional[float]]:
    """
    Validates audio MIME type, extension, size, and duration.
    Returns (canonical_mime, validated_duration).
    Raises TranscriptionValidationError or TranscriptionPayloadTooLargeError on violation.
    """
    raw_mime = normalize_audio_mime(content_type)
    ext = ""
    if filename and "." in filename:
        ext = "." + filename.rsplit(".", 1)[-1].lower()

    canonical_mime = CANONICAL_AUDIO_MIME_TYPES.get(raw_mime, "")
    if not canonical_mime:
        # Allow application/octet-stream only if a valid audio extension is explicitly present
        if raw_mime == "application/octet-stream" and ext in ALLOWED_AUDIO_EXTENSIONS:
            canonical_mime = ALLOWED_AUDIO_EXTENSIONS[ext]
        if not canonical_mime:
            raise TranscriptionValidationError(
                "Unsupported audio format. Please record or upload WebM, OGG, MP4/M4A, MP3, or WAV audio."
            )

    if size_bytes <= 0:
        raise TranscriptionValidationError("Audio recording is empty. Please record your voice and try again.")

    max_bytes = int(settings.MAX_AUDIO_UPLOAD_SIZE_MB) * 1024 * 1024
    if size_bytes > max_bytes:
        raise TranscriptionPayloadTooLargeError(
            f"Audio recording exceeds the maximum allowed size of {settings.MAX_AUDIO_UPLOAD_SIZE_MB} MB."
        )

    if duration_seconds is not None:
        if duration_seconds < 0:
            raise TranscriptionValidationError("Recording duration cannot be negative.")
        if duration_seconds > float(settings.MAX_AUDIO_DURATION_SECONDS):
            raise TranscriptionValidationError(
                f"Recording exceeds the maximum allowed duration of {settings.MAX_AUDIO_DURATION_SECONDS} seconds."
            )

    return canonical_mime, duration_seconds


# ── Modular Transcription Service ──────────────────────────────────────────────

class TranscriptionService:
    """
    Modular speech-to-text facade.
    Currently supports opt-in 'gemini' provider (via google-genai + GEMINI_API_KEY)
    and defaults to 'none' (explicitly unavailable without faking transcripts).
    """

    def get_provider_name(self) -> str:
        return (settings.TRANSCRIPTION_PROVIDER or "none").strip().lower()

    def get_model_name(self) -> str:
        return (settings.TRANSCRIPTION_MODEL or "gemini-3.8-flash").strip()

    def is_configured(self) -> bool:
        provider = self.get_provider_name()
        if provider == "gemini":
            key = settings.GEMINI_API_KEY
            return bool(key and key.strip())
        return False

    def get_status(self) -> Dict[str, Any]:
        configured = self.is_configured()
        provider = self.get_provider_name() if configured else "none"
        return {
            "available": configured,
            "provider": provider,
            "model": self.get_model_name() if configured else None,
            "max_duration_seconds": int(settings.MAX_AUDIO_DURATION_SECONDS),
            "max_file_size_mb": int(settings.MAX_AUDIO_UPLOAD_SIZE_MB),
            "supported_mime_types": sorted(
                {"audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"}
            ),
            "message": (
                "Speech-to-text transcription is available with your explicit consent."
                if configured
                else "Transcription not configured"
            ),
        }

    @staticmethod
    def _classify_gemini_exception(exc: Exception, model: str) -> Tuple[TranscriptionProviderError, bool]:
        """
        Maps google-genai and transport exceptions to safe, structured diagnostics
        without exposing API keys, headers, raw payloads, audio, or transcripts.
        Returns (TranscriptionProviderError, is_retryable).
        """
        http_code: Optional[int] = getattr(exc, "code", None)
        if not isinstance(http_code, int):
            http_code = getattr(exc, "status_code", None)
        if not isinstance(http_code, int):
            http_code = None

        provider_status = str(getattr(exc, "status", "") or "").upper()

        # Timeout errors
        if (
            isinstance(exc, (httpx.TimeoutException, TimeoutError))
            or http_code == 504
            or provider_status == "DEADLINE_EXCEEDED"
        ):
            return (
                TranscriptionProviderError(
                    f"Transcription timed out while contacting model '{model}'. "
                    "Your recording remains available for playback; please retry or type manually.",
                    status_code=504,
                    error_code="TRANSCRIPTION_TIMEOUT",
                    provider_error_category="TIMEOUT",
                    provider_http_status=http_code or 504,
                    model=model,
                ),
                True,
            )

        # Network errors
        if isinstance(exc, (httpx.NetworkError, httpx.ConnectError, ConnectionError)):
            return (
                TranscriptionProviderError(
                    f"Could not reach the Gemini transcription service for model '{model}' due to a network error.",
                    status_code=502,
                    error_code="TRANSCRIPTION_NETWORK_ERROR",
                    provider_error_category="NETWORK_ERROR",
                    provider_http_status=http_code,
                    model=model,
                ),
                True,
            )

        # 401 Unauthenticated
        if http_code == 401 or provider_status == "UNAUTHENTICATED":
            return (
                TranscriptionProviderError(
                    f"Gemini authentication failed for transcription model '{model}' (HTTP 401). "
                    "Check GEMINI_API_KEY in backend/.env.",
                    status_code=502,
                    error_code="TRANSCRIPTION_AUTH_FAILED",
                    provider_error_category="AUTHENTICATION_ERROR",
                    provider_http_status=401,
                    model=model,
                ),
                False,
            )

        # 403 Permission / Billing / API disabled
        if http_code == 403 or provider_status == "PERMISSION_DENIED":
            return (
                TranscriptionProviderError(
                    f"Gemini denied access to transcription model '{model}' (HTTP 403). "
                    "Check API permissions or tier eligibility.",
                    status_code=502,
                    error_code="TRANSCRIPTION_PERMISSION_DENIED",
                    provider_error_category="PERMISSION_DENIED",
                    provider_http_status=403,
                    model=model,
                ),
                False,
            )

        # 404 Model not found or deprecated for current API tier
        if http_code == 404 or provider_status == "NOT_FOUND":
            return (
                TranscriptionProviderError(
                    f"Configured transcription model '{model}' was not found or is no longer available on this API tier (HTTP 404). "
                    "Update TRANSCRIPTION_MODEL in backend/.env (for example, to gemini-3.8-flash).",
                    status_code=502,
                    error_code="TRANSCRIPTION_MODEL_NOT_FOUND",
                    provider_error_category="MODEL_NOT_FOUND",
                    provider_http_status=404,
                    model=model,
                ),
                False,
            )

        # 429 Rate limit / Quota exhausted
        if http_code == 429 or provider_status == "RESOURCE_EXHAUSTED":
            return (
                TranscriptionProviderError(
                    f"Gemini transcription rate limit or quota exceeded for model '{model}' (HTTP 429). "
                    "Your recording remains available for playback; please retry shortly.",
                    status_code=429,
                    error_code="TRANSCRIPTION_RATE_LIMITED",
                    provider_error_category="RATE_LIMIT_OR_QUOTA",
                    provider_http_status=429,
                    model=model,
                ),
                True,
            )

        # 503 Temporary service / high demand unavailability
        if http_code == 503 or provider_status == "UNAVAILABLE":
            return (
                TranscriptionProviderError(
                    f"Gemini model '{model}' is temporarily unavailable due to high demand (HTTP 503). "
                    "Your recording remains available for playback; please try again shortly.",
                    status_code=503,
                    error_code="TRANSCRIPTION_SERVICE_UNAVAILABLE",
                    provider_error_category="SERVICE_UNAVAILABLE",
                    provider_http_status=503,
                    model=model,
                ),
                True,
            )

        # 400 Invalid argument / unsupported audio encoding
        if http_code == 400 or provider_status == "INVALID_ARGUMENT":
            return (
                TranscriptionProviderError(
                    f"Gemini rejected the audio request for model '{model}' (HTTP 400). "
                    "The audio container or encoding may be unreadable; try re-recording or typing manually.",
                    status_code=400,
                    error_code="TRANSCRIPTION_INVALID_AUDIO",
                    provider_error_category="INVALID_AUDIO_OR_REQUEST",
                    provider_http_status=400,
                    model=model,
                ),
                False,
            )

        retryable = http_code is not None and http_code >= 500
        return (
            TranscriptionProviderError(
                f"Gemini transcription failed for model '{model}'"
                f"{f' (HTTP {http_code})' if http_code else ''}. "
                "Your recording remains available for playback, and you may type your statement manually.",
                status_code=502,
                error_code="TRANSCRIPTION_PROVIDER_ERROR",
                provider_error_category="PROVIDER_ERROR",
                provider_http_status=http_code,
                model=model,
            ),
            retryable,
        )

    @staticmethod
    def _extract_transcript_text(response: Any) -> str:
        """
        Extracts transcribed text from a Gemini GenerateContentResponse.
        Supports both standard text models (part.text / response.text)
        and dedicated speech-to-text models like gemini-3.5-transcribe
        which output a structured types.Transcription object in part.audio_transcription.text.
        """
        if response is None:
            return ""

        # 1. First attempt: standard response.text accessor (for general multimodal models)
        try:
            direct_text = getattr(response, "text", None)
            if isinstance(direct_text, str) and direct_text.strip():
                return direct_text.strip()
        except Exception:
            pass

        # 2. Inspect candidates and their content parts (for gemini-3.5-transcribe & structured parts)
        candidates = getattr(response, "candidates", None)
        if not candidates and isinstance(response, dict):
            candidates = response.get("candidates")

        if candidates:
            for cand in candidates:
                content = getattr(cand, "content", None)
                if not content and isinstance(cand, dict):
                    content = cand.get("content")

                parts = getattr(content, "parts", None) if content else None
                if not parts and isinstance(content, dict):
                    parts = content.get("parts")

                if not parts:
                    continue

                extracted_chunks = []
                for part in parts:
                    # Dedicated audio_transcription field (types.Transcription)
                    audio_transcription = getattr(part, "audio_transcription", None)
                    if not audio_transcription and isinstance(part, dict):
                        audio_transcription = part.get("audio_transcription")

                    if audio_transcription is not None:
                        at_text = getattr(audio_transcription, "text", None)
                        if at_text is None and isinstance(audio_transcription, dict):
                            at_text = audio_transcription.get("text")
                        if isinstance(at_text, str) and at_text.strip():
                            extracted_chunks.append(at_text.strip())
                            continue

                    # Fallback to standard part.text
                    part_text = getattr(part, "text", None)
                    if part_text is None and isinstance(part, dict):
                        part_text = part.get("text")
                    if isinstance(part_text, str) and part_text.strip():
                        extracted_chunks.append(part_text.strip())

                if extracted_chunks:
                    return " ".join(extracted_chunks).strip()

        return ""

    def _transcribe_with_gemini(self, audio_bytes: bytes, mime_type: str) -> str:
        """
        Calls Google's multimodal Gemini API via the installed google-genai SDK.
        Only invoked when TRANSCRIPTION_PROVIDER=gemini and GEMINI_API_KEY is configured.
        Retries once on transient 503/429/timeout/network failures; fails fast on 400/401/403/404.
        """
        from google import genai
        from google.genai import types

        api_key = (settings.GEMINI_API_KEY or "").strip()
        if not api_key:
            raise TranscriptionNotConfiguredError("Transcription not configured")

        model = self.get_model_name()
        timeout_ms = int(float(settings.TRANSCRIPTION_TIMEOUT_SECONDS) * 1000)
        max_attempts = 2
        last_err: Optional[TranscriptionProviderError] = None

        for attempt in range(1, max_attempts + 1):
            try:
                client = genai.Client(
                    api_key=api_key,
                    http_options=types.HttpOptions(
                        timeout=timeout_ms,
                        retry_options=types.HttpRetryOptions(attempts=1),
                    ),
                )
                response = client.models.generate_content(
                    model=model,
                    contents=[
                        types.Part.from_bytes(data=audio_bytes, mime_type=mime_type),
                        VERBATIM_TRANSCRIPTION_PROMPT,
                    ],
                    config=types.GenerateContentConfig(
                        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                    ),
                )
                transcript = self._extract_transcript_text(response)
                if not transcript:
                    raise TranscriptionProviderError(
                        f"Gemini model '{model}' returned an empty transcript. "
                        "Please check your recording volume or type your statement manually.",
                        status_code=502,
                        error_code="TRANSCRIPTION_EMPTY_OUTPUT",
                        provider_error_category="EMPTY_TRANSCRIPT",
                        provider_http_status=200,
                        model=model,
                    )
                return transcript
            except TranscriptionError:
                raise
            except Exception as exc:
                classified, retryable = self._classify_gemini_exception(exc, model)
                last_err = classified
                logger.warning(
                    "Transcription provider failure (provider=gemini, model=%s, category=%s, "
                    "provider_http_status=%s, attempt=%d/%d, retryable=%s).",
                    model,
                    classified.provider_error_category,
                    classified.provider_http_status,
                    attempt,
                    max_attempts,
                    retryable,
                )
                if not retryable or attempt >= max_attempts:
                    raise classified from exc
                time.sleep(1.5)

        raise last_err or TranscriptionProviderError(
            f"Gemini transcription failed for model '{model}'.",
            provider_error_category="PROVIDER_ERROR",
            model=model,
        )

    def transcribe(
        self,
        *,
        audio_bytes: bytes,
        content_type: Optional[str],
        filename: Optional[str] = None,
        duration_seconds: Optional[float] = None,
    ) -> Dict[str, Any]:
        """
        Validates audio and delegates to the configured transcription provider.
        Raises TranscriptionNotConfiguredError if no provider is configured.
        """
        if not self.is_configured():
            raise TranscriptionNotConfiguredError("Transcription not configured")

        mime, validated_duration = validate_audio_input(
            content_type=content_type,
            filename=filename,
            size_bytes=len(audio_bytes),
            duration_seconds=duration_seconds,
        )

        provider = self.get_provider_name()
        if provider == "gemini":
            transcript = self._transcribe_with_gemini(audio_bytes=audio_bytes, mime_type=mime)
        else:
            raise TranscriptionNotConfiguredError("Transcription not configured")

        logger.info(
            "[OK] Audio transcription completed (provider=%s, model=%s, mime=%s, size_bytes=%d, output_chars=%d).",
            provider,
            self.get_model_name(),
            mime,
            len(audio_bytes),
            len(transcript),
        )

        return {
            "transcript": transcript,
            "provider": provider,
            "duration_seconds": validated_duration,
            "requires_user_review": True,
        }


transcription_service = TranscriptionService()
