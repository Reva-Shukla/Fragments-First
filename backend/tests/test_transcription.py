import io
import logging
import os

from app.core.config import settings
from app.services.transcription_service import transcription_service


def test_transcription_endpoints_require_authentication(client):
    """Both transcription status and transcribe endpoints require a valid JWT token."""
    assert client.get("/api/transcription/status").status_code == 401
    resp = client.post(
        "/api/transcription/transcribe",
        files={"audio": ("sample.webm", b"fake-audio-bytes", "audio/webm")},
        data={"consent_granted": "true"},
    )
    assert resp.status_code == 401


def test_transcription_status_reports_not_configured_by_default(client, victim_headers, monkeypatch):
    """When TRANSCRIPTION_PROVIDER=none (default), status clearly reports Transcription not configured."""
    monkeypatch.setattr(settings, "TRANSCRIPTION_PROVIDER", "none")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)

    resp = client.get("/api/transcription/status", headers=victim_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["available"] is False
    assert data["provider"] == "none"
    assert data["message"] == "Transcription not configured"
    assert data["max_duration_seconds"] == settings.MAX_AUDIO_DURATION_SECONDS
    assert data["max_file_size_mb"] == settings.MAX_AUDIO_UPLOAD_SIZE_MB


def test_transcribe_requires_explicit_consent(client, victim_headers, monkeypatch):
    """Requests without consent_granted=true must be rejected with HTTP 400."""
    monkeypatch.setattr(settings, "TRANSCRIPTION_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "placeholder_test_key")

    resp = client.post(
        "/api/transcription/transcribe",
        headers=victim_headers,
        files={"audio": ("sample.webm", b"RIFF....WAVE", "audio/webm")},
        data={"consent_granted": "false", "duration_seconds": "10"},
    )
    assert resp.status_code == 400
    assert "consent" in resp.json()["detail"].lower()


def test_transcribe_fails_explicitly_when_not_configured_no_fake_transcript(client, victim_headers, monkeypatch):
    """When no transcription provider is configured, return HTTP 503 and never invent a fake transcript."""
    monkeypatch.setattr(settings, "TRANSCRIPTION_PROVIDER", "none")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)

    resp = client.post(
        "/api/transcription/transcribe",
        headers=victim_headers,
        files={"audio": ("sample.webm", b"fake-audio-bytes", "audio/webm")},
        data={"consent_granted": "true", "duration_seconds": "12"},
    )
    assert resp.status_code == 503
    body = resp.json()
    assert body["error_code"] == "TRANSCRIPTION_NOT_CONFIGURED"
    assert body["detail"] == "Transcription not configured"
    assert "transcript" not in body


def test_transcribe_validates_format_empty_size_and_duration(client, victim_headers, monkeypatch):
    """Validates unsupported MIME types, empty files, oversized files, and invalid durations."""
    monkeypatch.setattr(settings, "TRANSCRIPTION_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "placeholder_test_key")
    monkeypatch.setattr(settings, "MAX_AUDIO_UPLOAD_SIZE_MB", 1)
    monkeypatch.setattr(settings, "MAX_AUDIO_DURATION_SECONDS", 300)

    # 1. Unsupported MIME type
    bad_type = client.post(
        "/api/transcription/transcribe",
        headers=victim_headers,
        files={"audio": ("doc.pdf", b"%PDF-1.4...", "application/pdf")},
        data={"consent_granted": "true", "duration_seconds": "5"},
    )
    assert bad_type.status_code == 400
    assert "unsupported audio format" in bad_type.json()["detail"].lower()

    # 2. Empty audio file
    empty_resp = client.post(
        "/api/transcription/transcribe",
        headers=victim_headers,
        files={"audio": ("empty.webm", b"", "audio/webm")},
        data={"consent_granted": "true", "duration_seconds": "1"},
    )
    assert empty_resp.status_code == 400
    assert "empty" in empty_resp.json()["detail"].lower()

    # 3. Oversized audio file (> 1MB test cap)
    oversized = b"\x00" * (1024 * 1024 + 128)
    big_resp = client.post(
        "/api/transcription/transcribe",
        headers=victim_headers,
        files={"audio": ("large.webm", oversized, "audio/webm")},
        data={"consent_granted": "true", "duration_seconds": "60"},
    )
    assert big_resp.status_code == 413
    assert big_resp.json()["error_code"] == "TRANSCRIPTION_FILE_TOO_LARGE"

    # 4. Excessive duration (> 300s)
    long_resp = client.post(
        "/api/transcription/transcribe",
        headers=victim_headers,
        files={"audio": ("long.webm", b"audio-data", "audio/webm")},
        data={"consent_granted": "true", "duration_seconds": "301"},
    )
    assert long_resp.status_code == 400
    assert "duration" in long_resp.json()["detail"].lower()

    # 5. Negative duration
    neg_resp = client.post(
        "/api/transcription/transcribe",
        headers=victim_headers,
        files={"audio": ("neg.webm", b"audio-data", "audio/webm")},
        data={"consent_granted": "true", "duration_seconds": "-5"},
    )
    assert neg_resp.status_code == 400


def test_transcribe_success_no_permanent_file_no_transcript_logging_and_statement_flow(
    client, victim_headers, monkeypatch, caplog
):
    """
    With a mocked Gemini transcription provider:
    - Accepts audio/webm;codecs=opus with explicit consent.
    - Returns transcript with requires_user_review=True.
    - Does not write permanent audio files to uploads/.
    - Does not log raw transcript text or API key.
    - Confirmed transcript feeds cleanly into existing statement + reconstruction + approval flow.
    """
    secret_key = "AIzaMockSecretKeyShouldNeverBeLogged999"
    sample_transcript = "I heard a loud bang near the south entrance around 9pm, maybe two people ran away."

    monkeypatch.setattr(settings, "TRANSCRIPTION_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", secret_key)
    monkeypatch.setattr(
        transcription_service,
        "_transcribe_with_gemini",
        lambda audio_bytes, mime_type: sample_transcript,
    )

    uploads_before = set(os.listdir(settings.UPLOAD_DIR)) if os.path.exists(settings.UPLOAD_DIR) else set()

    with caplog.at_level(logging.DEBUG, logger="fragment_first.transcription"):
        resp = client.post(
            "/api/transcription/transcribe",
            headers=victim_headers,
            files={"audio": ("voice-statement.webm", io.BytesIO(b"OggS-mock-webm-bytes"), "audio/webm;codecs=opus")},
            data={"consent_granted": "true", "duration_seconds": "14.5"},
        )

    assert resp.status_code == 200
    data = resp.json()
    assert data["transcript"] == sample_transcript
    assert data["provider"] == "gemini"
    assert data["duration_seconds"] == 14.5
    assert data["requires_user_review"] is True

    # Confirm zero permanent audio files were created in UPLOAD_DIR
    uploads_after = set(os.listdir(settings.UPLOAD_DIR)) if os.path.exists(settings.UPLOAD_DIR) else set()
    assert uploads_after == uploads_before

    # Confirm neither secret key nor transcript content was logged
    joined_logs = "\n".join(rec.getMessage() for rec in caplog.records)
    assert secret_key not in joined_logs
    assert sample_transcript not in joined_logs

    # Confirm edited & confirmed transcript flows cleanly into existing statement + reconstruction + approval
    edited_transcript = sample_transcript + " I think one jacket was dark navy."
    case_resp = client.post("/api/cases", json={"title": "Voice Transcript Workflow Case"}, headers=victim_headers)
    assert case_resp.status_code == 201
    case_id = case_resp.json()["id"]

    stmt_resp = client.post(
        "/api/statements",
        json={"case_id": case_id, "original_text": edited_transcript, "is_draft": False},
        headers=victim_headers,
    )
    assert stmt_resp.status_code == 201
    stmt = stmt_resp.json()
    assert stmt["original_text"] == edited_transcript

    recon_resp = client.post(
        "/api/reconstruction/submit",
        json={"statement_id": stmt["id"]},
        headers=victim_headers,
    )
    assert recon_resp.status_code == 201
    recon = recon_resp.json()
    assert recon["requires_victim_review"] is True
    assert recon["ai_source"] in ("demo", "live")


def test_transcribe_provider_failure_returns_safe_502(client, victim_headers, monkeypatch):
    """Unexpected upstream provider error returns HTTP 502 without leaking secrets."""
    secret_key = "AIzaMockSecretNeverExpose777"
    monkeypatch.setattr(settings, "TRANSCRIPTION_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", secret_key)

    def _boom(audio_bytes, mime_type):
        from app.services.transcription_service import TranscriptionProviderError
        raise TranscriptionProviderError("Speech-to-text transcription could not be completed due to a provider error.")

    monkeypatch.setattr(transcription_service, "_transcribe_with_gemini", _boom)

    resp = client.post(
        "/api/transcription/transcribe",
        headers=victim_headers,
        files={"audio": ("voice.webm", b"audio-bytes", "audio/webm")},
        data={"consent_granted": "true", "duration_seconds": "8"},
    )
    assert resp.status_code == 502
    assert resp.json()["error_code"] == "TRANSCRIPTION_PROVIDER_ERROR"
    assert secret_key not in resp.text


def test_transcribe_structured_provider_diagnostics_without_secret_leak(client, victim_headers, monkeypatch):
    """
    Verifies structured provider error categories, HTTP statuses, and model names
    are returned safely for 404/401/403/429/503/400/timeout without leaking keys or audio.
    """
    import httpx
    import pytest
    from app.services.transcription_service import validate_audio_input

    # Verify MIME canonicalization
    canonical_wav, _ = validate_audio_input(
        content_type="audio/x-wav", filename="clip.wav", size_bytes=128, duration_seconds=2.0
    )
    assert canonical_wav == "audio/wav"

    secret_key = "AIzaMockSecretNeverInDiagnostics999"
    monkeypatch.setattr(settings, "TRANSCRIPTION_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", secret_key)
    monkeypatch.setattr(settings, "TRANSCRIPTION_MODEL", "gemini-2.5-flash")
    monkeypatch.setattr("app.services.transcription_service.time.sleep", lambda *_: None)

    class _FakeApiError(Exception):
        def __init__(self, code, status, message):
            super().__init__(message)
            self.code = code
            self.status = status
            self.message = message

    cases = [
        (_FakeApiError(404, "NOT_FOUND", f"deprecated with {secret_key}"), 502, "TRANSCRIPTION_MODEL_NOT_FOUND", "MODEL_NOT_FOUND", 404, 1),
        (_FakeApiError(401, "UNAUTHENTICATED", f"bad key {secret_key}"), 502, "TRANSCRIPTION_AUTH_FAILED", "AUTHENTICATION_ERROR", 401, 1),
        (_FakeApiError(403, "PERMISSION_DENIED", "billing required"), 502, "TRANSCRIPTION_PERMISSION_DENIED", "PERMISSION_DENIED", 403, 1),
        (_FakeApiError(429, "RESOURCE_EXHAUSTED", "quota"), 429, "TRANSCRIPTION_RATE_LIMITED", "RATE_LIMIT_OR_QUOTA", 429, 2),
        (_FakeApiError(503, "UNAVAILABLE", "high demand"), 503, "TRANSCRIPTION_SERVICE_UNAVAILABLE", "SERVICE_UNAVAILABLE", 503, 2),
        (_FakeApiError(400, "INVALID_ARGUMENT", "bad audio"), 400, "TRANSCRIPTION_INVALID_AUDIO", "INVALID_AUDIO_OR_REQUEST", 400, 1),
        (httpx.ReadTimeout("timed out"), 504, "TRANSCRIPTION_TIMEOUT", "TIMEOUT", 504, 2),
    ]

    for fake_exc, exp_http, exp_code, exp_cat, exp_provider_http, exp_attempts in cases:
        attempts = {"count": 0}

        class _FakeModels:
            def generate_content(self, **kwargs):
                attempts["count"] += 1
                raise fake_exc

        class _FakeClient:
            def __init__(self, **kwargs):
                self.models = _FakeModels()

        import google.genai as google_genai
        monkeypatch.setattr(google_genai, "Client", _FakeClient)

        resp = client.post(
            "/api/transcription/transcribe",
            headers=victim_headers,
            files={"audio": ("voice.webm", b"BINARY_AUDIO_CONTENT_DO_NOT_ECHO", "audio/webm")},
            data={"consent_granted": "true", "duration_seconds": "5"},
        )
        assert resp.status_code == exp_http, (exp_cat, resp.status_code, resp.text)
        body = resp.json()
        assert body["error_code"] == exp_code
        assert body["provider_error_category"] == exp_cat
        assert body["provider_http_status"] == exp_provider_http
        assert body["model"] == "gemini-2.5-flash"
        assert secret_key not in resp.text
        assert "BINARY_AUDIO_CONTENT_DO_NOT_ECHO" not in resp.text
        assert attempts["count"] == exp_attempts


def test_extract_transcript_text_handles_audio_transcription_and_standard_parts():
    """
    Verifies that _extract_transcript_text correctly parses:
    1. Standard response.text (for general multimodal models)
    2. types.Transcription in part.audio_transcription (for gemini-3.5-transcribe)
    3. Dict representations
    4. None / empty cases without crashing
    """
    # 1. Standard text property
    class StandardResp:
        text = "  Direct transcribed text.  "
    assert transcription_service._extract_transcript_text(StandardResp()) == "Direct transcribed text."

    # 2. Dedicated gemini-3.5-transcribe style: response.text is None, text is in audio_transcription
    class FakeTranscription:
        text = "I heard footsteps outside the door around midnight."

    class FakePart:
        audio_transcription = FakeTranscription()
        text = None

    class FakeContent:
        parts = [FakePart()]

    class FakeCandidate:
        content = FakeContent()

    class DedicatedResp:
        text = None
        candidates = [FakeCandidate()]

    extracted = transcription_service._extract_transcript_text(DedicatedResp())
    assert extracted == "I heard footsteps outside the door around midnight."

    # 3. Dict representations (e.g., serialized payloads)
    dict_resp = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {"audio_transcription": {"text": "Dict structured transcript."}}
                    ]
                }
            }
        ]
    }
    assert transcription_service._extract_transcript_text(dict_resp) == "Dict structured transcript."

    # 4. Empty / None cases
    assert transcription_service._extract_transcript_text(None) == ""
    assert transcription_service._extract_transcript_text({}) == ""

    class EmptyCandidateResp:
        text = None
        candidates = []
    assert transcription_service._extract_transcript_text(EmptyCandidateResp()) == ""

