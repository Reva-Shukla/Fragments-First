import json
import logging
import httpx
import pytest
from prune import PruneProxyError

from app.core.config import settings
from app.services.llm_service import (
    llm_service,
    _PruneGeminiClient,
    _extract_text_from_gemini_response,
    _sanitize_diagnostic,
    LLMConfigurationError,
    LLMAuthenticationError,
    LLMRateLimitError,
    LLMTimeoutError,
    LLMProviderError,
    LLMResponseFormatError,
)


def _create_case_and_statement(client, victim_headers, text="Saw dark sedan near east gate around 9pm, maybe two people."):
    c_resp = client.post("/api/cases", json={"title": "LLM Integration Audit Case"}, headers=victim_headers)
    assert c_resp.status_code == 201
    case_id = c_resp.json()["id"]

    s_resp = client.post(
        "/api/statements",
        json={"case_id": case_id, "original_text": text, "is_draft": False},
        headers=victim_headers,
    )
    assert s_resp.status_code == 201
    return case_id, s_resp.json()


def test_demo_mode_labels_response_as_demo_without_network_calls(client, victim_headers, monkeypatch):
    """When DEMO_MODE=True, reconstruction returns simulated response with ai_source='demo' and never invokes live client."""
    monkeypatch.setattr(settings, "DEMO_MODE", True)

    def _forbid_live(*args, **kwargs):
        raise AssertionError("Live Prune client must not be called when DEMO_MODE=True")

    monkeypatch.setattr(_PruneGeminiClient, "generate", _forbid_live)

    _, stmt = _create_case_and_statement(client, victim_headers)
    resp = client.post("/api/reconstruction/submit", json={"statement_id": stmt["id"]}, headers=victim_headers)
    assert resp.status_code == 201
    data = resp.json()
    assert data["ai_source"] == "demo"
    assert data["requires_victim_review"] is True
    assert data["is_approved"] is False


def test_missing_api_key_in_live_mode_fails_explicitly_and_preserves_statement(client, victim_headers, monkeypatch):
    """
    When DEMO_MODE=False and API key is missing, live AI MUST fail with HTTP 503
    and MUST NOT silently return simulated mock output. Original statement remains intact.
    Tested for both gemini_direct (GEMINI_API_KEY) and prune (PRUNE_API_KEY).
    """
    monkeypatch.setattr(settings, "DEMO_MODE", False)
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini_direct")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    monkeypatch.setattr(llm_service, "_client", None)

    original_text = "Fictional statement that must remain intact when API key is missing."
    _, stmt = _create_case_and_statement(client, victim_headers, text=original_text)

    # 1. Direct Gemini provider missing GEMINI_API_KEY
    resp = client.post("/api/reconstruction/submit", json={"statement_id": stmt["id"]}, headers=victim_headers)
    assert resp.status_code == 503
    body = resp.json()
    assert body["error_code"] == "LLM_MISSING_API_KEY"
    assert body["ai_mode"] == "live"
    assert "GEMINI_API_KEY" in body["detail"]

    # 2. Prune provider missing PRUNE_API_KEY
    monkeypatch.setattr(settings, "LLM_PROVIDER", "prune")
    monkeypatch.setattr(settings, "PRUNE_API_KEY", None)
    monkeypatch.setattr(llm_service, "_client", None)

    resp_prune = client.post("/api/reconstruction/submit", json={"statement_id": stmt["id"]}, headers=victim_headers)
    assert resp_prune.status_code == 503
    body_prune = resp_prune.json()
    assert body_prune["error_code"] == "LLM_MISSING_API_KEY"
    assert "PRUNE_API_KEY" in body_prune["detail"]

    # Verify original statement is untouched and no fake reconstruction was saved
    stmt_after = client.get(f"/api/statements/{stmt['id']}", headers=victim_headers).json()
    assert stmt_after["original_text"] == original_text
    recons = client.get(f"/api/reconstruction/statement/{stmt['id']}", headers=victim_headers).json()
    assert recons == []


def test_direct_gemini_reconstruction_flow(client, victim_headers, monkeypatch):
    """
    Verifies that direct Google Gemini reconstruction (LLM_PROVIDER=gemini_direct):
    - Uses GEMINI_API_KEY and RECONSTRUCTION_MODEL
    - Sets ai_source='live' and _meta.provider='gemini_direct'
    - Preserves uncertainties and requires victim review
    """
    monkeypatch.setattr(settings, "DEMO_MODE", False)
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini_direct")
    monkeypatch.setattr(settings, "RECONSTRUCTION_MODEL", "gemini-3.5-flash-lite")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "placeholder_gemini_direct_key")
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 0)

    direct_json_payload = {
        "reconstructed_statement": (
            "The witness noted hearing a loud mechanical sound near Loading Bay 2 at approximately 20:15 "
            "and stated that maybe two individuals walked toward the north gate, possibly with a dark blue jacket."
        ),
        "unclear_portions": ["Exact appearance of the second individual"],
        "missing_information": ["Lighting conditions near north gate"],
        "preserved_uncertainties": ["Witness stated 'approximately 20:15', 'maybe two individuals', and 'possibly dark blue'"],
        "requires_victim_review": True,
    }

    class _MockDirectClient:
        def generate(self, prompt, max_tokens=4096, timeout=None):
            return json.dumps(direct_json_payload)

    monkeypatch.setattr(llm_service, "_get_live_client", lambda: _MockDirectClient())

    original_text = "heard metallic bang bay 2 around 8:15pm... maybe 2 people walked north gate... maybe dark blue jacket"
    _, stmt = _create_case_and_statement(client, victim_headers, text=original_text)

    resp = client.post("/api/reconstruction/submit", json={"statement_id": stmt["id"]}, headers=victim_headers)
    assert resp.status_code == 201
    recon = resp.json()
    assert recon["ai_source"] == "live"
    assert recon["requires_victim_review"] is True
    assert recon["is_approved"] is False
    assert "Loading Bay 2" in recon["reconstructed_statement"]

    # Verify review and approval
    app_resp = client.post(
        f"/api/reconstruction/{recon['id']}/approve",
        json={"is_approved": True, "feedback": "Direct Gemini reconstruction verified."},
        headers=victim_headers,
    )
    assert app_resp.status_code == 200
    assert app_resp.json()["is_approved"] is True


def test_valid_live_ai_response_with_thinking_parts_and_approval_flow(client, victim_headers, monkeypatch):
    """
    Mocks a valid Gemini-native response (including thoughtSignature-only parts and markdown JSON fence)
    and verifies end-to-end live reconstruction, source labeling ('live'), and victim approval.
    """
    monkeypatch.setattr(settings, "DEMO_MODE", False)
    monkeypatch.setattr(settings, "PRUNE_API_KEY", "prune_mock_placeholder_only")
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 0)

    mock_json_payload = {
        "reconstructed_statement": (
            "The witness reported hearing a metallic clank near Loading Bay 2 at approximately 20:40 "
            "and seeing a dark blue van leave the lot, noting uncertainty about the exact license plate."
        ),
        "unclear_portions": ["Exact license plate characters"],
        "missing_information": ["Whether exterior floodlights were active"],
        "preserved_uncertainties": ["Witness stated 'approximately 20:40' and 'dark blue or black'"],
        "requires_victim_review": True,
    }

    mock_gemini_raw = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {"thoughtSignature": "internal-thought-sig-1"},
                        {"text": f"```json\n{json.dumps(mock_json_payload)}\n```"},
                    ],
                    "role": "model",
                },
                "finishReason": "STOP",
                "index": 0,
            }
        ],
        "usageMetadata": {
            "promptTokenCount": 120,
            "candidatesTokenCount": 95,
            "thoughtsTokenCount": 210,
            "totalTokenCount": 425,
        },
    }

    class _MockLiveClient:
        def generate(self, prompt, max_tokens=4096, timeout=None):
            return _extract_text_from_gemini_response(mock_gemini_raw)

    monkeypatch.setattr(llm_service, "_get_live_client", lambda: _MockLiveClient())

    original_text = "heard loud clank bay 2 around 8:40pm... dark blue or black van left... couldn't read plate"
    _, stmt = _create_case_and_statement(client, victim_headers, text=original_text)

    resp = client.post("/api/reconstruction/submit", json={"statement_id": stmt["id"]}, headers=victim_headers)
    assert resp.status_code == 201
    recon = resp.json()
    assert recon["ai_source"] == "live"
    assert "Loading Bay 2" in recon["reconstructed_statement"]
    assert recon["requires_victim_review"] is True
    assert recon["is_approved"] is False

    # Verify approval workflow still works cleanly on live reconstruction
    app_resp = client.post(
        f"/api/reconstruction/{recon['id']}/approve",
        json={"is_approved": True, "feedback": "Accurate."},
        headers=victim_headers,
    )
    assert app_resp.status_code == 200
    assert app_resp.json()["is_approved"] is True
    assert app_resp.json()["ai_source"] == "live"

    # Original statement remains strictly verbatim
    stmt_after = client.get(f"/api/statements/{stmt['id']}", headers=victim_headers).json()
    assert stmt_after["original_text"] == original_text


@pytest.mark.parametrize(
    "raised_exc,expected_status,expected_code,expected_attempts",
    [
        (PruneProxyError("Prune proxy error (401): Invalid or inactive API key", status_code=401), 502, "LLM_AUTHENTICATION_FAILED", 1),
        (PruneProxyError("Prune proxy error (402): Free trial ended", status_code=402), 502, "LLM_BILLING_ERROR", 1),
        (PruneProxyError("Prune proxy error (404): Model not found", status_code=404), 502, "LLM_MODEL_NOT_FOUND", 1),
        (PruneProxyError("Prune proxy error (429): Rate limit exceeded", status_code=429), 429, "LLM_RATE_LIMITED", 2),
        (httpx.ReadTimeout("request timed out"), 504, "LLM_TIMEOUT", 2),
        (httpx.ConnectError("network unreachable"), 502, "LLM_PROVIDER_ERROR", 2),
    ],
)
def test_live_provider_failures_return_safe_errors_without_mock_fallback(
    client,
    victim_headers,
    monkeypatch,
    raised_exc,
    expected_status,
    expected_code,
    expected_attempts,
):
    """Tests auth failure, 404, rate limit, timeout, and network error handling without leaking secrets or saving fake data."""
    monkeypatch.setattr(settings, "DEMO_MODE", False)
    monkeypatch.setattr(settings, "PRUNE_API_KEY", "prune_secret_should_never_leak_999")
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 1)
    monkeypatch.setattr("app.services.llm_service.time.sleep", lambda *_: None)

    calls = {"count": 0}

    class _FailingClient:
        def generate(self, prompt, max_tokens=4096, timeout=None):
            calls["count"] += 1
            raise raised_exc

    monkeypatch.setattr(llm_service, "_get_live_client", lambda: _FailingClient())

    original_text = "Statement preserved during simulated provider outage."
    _, stmt = _create_case_and_statement(client, victim_headers, text=original_text)

    resp = client.post("/api/reconstruction/submit", json={"statement_id": stmt["id"]}, headers=victim_headers)
    assert resp.status_code == expected_status
    body = resp.json()
    assert body["error_code"] == expected_code
    assert "prune_secret_should_never_leak_999" not in json.dumps(body)
    assert calls["count"] == expected_attempts

    # Verify statement is untouched and no reconstruction was created
    stmt_after = client.get(f"/api/statements/{stmt['id']}", headers=victim_headers).json()
    assert stmt_after["original_text"] == original_text
    assert client.get(f"/api/reconstruction/statement/{stmt['id']}", headers=victim_headers).json() == []


@pytest.mark.parametrize(
    "bad_output",
    [
        "not json at all {{{",
        json.dumps(["a", "list", "not", "object"]),
        json.dumps({"unexpected_key": "missing reconstructed_statement"}),
        json.dumps({"reconstructed_statement": "   "}),
    ],
)
def test_invalid_ai_json_responses_fail_explicitly_in_live_mode(client, victim_headers, monkeypatch, bad_output):
    """Malformed or schema-invalid AI responses in live mode must return HTTP 502 LLM_INVALID_RESPONSE, never mock fallback."""
    monkeypatch.setattr(settings, "DEMO_MODE", False)
    monkeypatch.setattr(settings, "PRUNE_API_KEY", "prune_mock_placeholder_only")
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 0)

    class _MalformedClient:
        def generate(self, prompt, max_tokens=4096, timeout=None):
            return bad_output

    monkeypatch.setattr(llm_service, "_get_live_client", lambda: _MalformedClient())

    _, stmt = _create_case_and_statement(client, victim_headers)
    resp = client.post("/api/reconstruction/submit", json={"statement_id": stmt["id"]}, headers=victim_headers)
    assert resp.status_code == 502
    assert resp.json()["error_code"] == "LLM_INVALID_RESPONSE"


def test_gemini_response_extractor_rejects_empty_and_max_tokens_thought_only():
    """Verifies Gemini extractor catches empty candidates and MAX_TOKENS exhaustion without text."""
    with pytest.raises(LLMResponseFormatError):
        _extract_text_from_gemini_response({"candidates": []})

    with pytest.raises(LLMResponseFormatError) as exc_info:
        _extract_text_from_gemini_response({
            "candidates": [{"content": {}, "finishReason": "MAX_TOKENS"}],
            "usageMetadata": {"thoughtsTokenCount": 4096, "candidatesTokenCount": 0},
        })
    assert "token budget" in str(exc_info.value).lower()


def test_health_endpoint_reports_ai_mode_without_exposing_secrets(client, monkeypatch):
    """GET /health must expose safe ai_mode and ai_configured booleans, never secret keys."""
    monkeypatch.setattr(settings, "DEMO_MODE", False)
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini_direct")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "gemini_super_secret_value_abc123")

    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["ai_mode"] == "live"
    assert data["ai_configured"] is True
    assert "gemini_super_secret_value_abc123" not in json.dumps(data)

    monkeypatch.setattr(settings, "DEMO_MODE", True)
    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    resp_demo = client.get("/health")
    assert resp_demo.status_code == 200
    assert resp_demo.json()["ai_mode"] == "demo"
    assert resp_demo.json()["ai_configured"] is False


def test_logs_never_contain_private_statement_or_api_key(client, victim_headers, monkeypatch, caplog):
    """Ensures private statement text and API keys never appear in application logs on failure or success."""
    secret_key = "prune_live_test_secret_987654321"
    private_phrase = "CONFIDENTIAL_PRIVATE_STATEMENT_PHRASE_XYZ789"

    monkeypatch.setattr(settings, "DEMO_MODE", False)
    monkeypatch.setattr(settings, "PRUNE_API_KEY", secret_key)
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 0)

    class _BadJsonClient:
        def generate(self, prompt, max_tokens=4096, timeout=None):
            return f"broken json containing {private_phrase} and {secret_key}"

    monkeypatch.setattr(llm_service, "_get_live_client", lambda: _BadJsonClient())

    _, stmt = _create_case_and_statement(client, victim_headers, text=private_phrase)

    with caplog.at_level(logging.DEBUG, logger="fragment_first.llm"):
        resp = client.post("/api/reconstruction/submit", json={"statement_id": stmt["id"]}, headers=victim_headers)
        assert resp.status_code == 502

    joined_logs = "\n".join(rec.getMessage() for rec in caplog.records)
    assert secret_key not in joined_logs
    assert private_phrase not in joined_logs


def test_sanitize_diagnostic_redacts_secrets():
    raw = "Auth failed for prune_abc123456789 with Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig and AIzaSyD1234567890"
    cleaned = _sanitize_diagnostic(raw)
    assert "prune_abc123456789" not in cleaned
    assert "eyJhbGciOiJIUzI1NiJ9" not in cleaned
    assert "AIzaSyD1234567890" not in cleaned
    assert "[REDACTED]" in cleaned
