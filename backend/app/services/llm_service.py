"""
LLM Service — Fragment First

Supports:
1. Direct Google Gemini SDK (provider="gemini_direct" / "gemini", default) via the installed google-genai SDK
   using GEMINI_API_KEY and RECONSTRUCTION_MODEL (default: "gemini-3.5-flash-lite").
2. Optional Prune -> Gemini adapter (provider="prune") via prune-sdk
   using PRUNE_API_KEY and GEMINI_MODEL (default: "gemini-3.8-flash").

Modes:
  DEMO_MODE=true   — Returns clearly labelled simulated responses (source="demo").
                     No external API calls are made.
  DEMO_MODE=false  — Makes real calls to the selected provider.
                     NEVER silently falls back to mock output on missing key or error;
                     raises a structured LLMServiceError so callers fail safely and
                     preserve all original victim statements.

Privacy & Security Guarantees:
  - Never logs private statements, prompt contents, raw AI response text,
    user identities, JWTs, or API credentials.
  - Redacts credential patterns from any upstream diagnostic text before logging.
"""

import json
import logging
import re
import time
import uuid
from typing import Any, Dict, List, Optional

import httpx

from app.core.config import settings

logger = logging.getLogger("fragment_first.llm")

# Default model constants
DEFAULT_DIRECT_MODEL = "gemini-3.5-flash-lite"
DEFAULT_PRUNE_MODEL = "gemini-3.8-flash"

# Token budgets
GEMINI_MAX_TOKENS = 4096          # content generation calls
GEMINI_CONNECTIVITY_TOKENS = 512  # connectivity probe call

# Regex patterns for redacting any sensitive token material from error diagnostics
_SECRET_PATTERNS = [
    re.compile(r"prune_[A-Za-z0-9_\-]{6,}", re.IGNORECASE),
    re.compile(r"AIza[A-Za-z0-9_\-]{10,}"),
    re.compile(r"Bearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE),
    re.compile(r"sk-[A-Za-z0-9_\-]{10,}"),
]


def _sanitize_diagnostic(text: str, max_len: int = 200) -> str:
    """Redacts credential-like substrings and truncates diagnostic text safely."""
    sanitized = str(text or "")
    for pattern in _SECRET_PATTERNS:
        sanitized = pattern.sub("[REDACTED]", sanitized)
    sanitized = " ".join(sanitized.split())
    if len(sanitized) > max_len:
        sanitized = sanitized[:max_len] + "..."
    return sanitized


# ── Structured LLM Exception Hierarchy ─────────────────────────────────────────

class LLMServiceError(Exception):
    """Base structured error for live AI failures. Safe for HTTP error responses."""

    status_code: int = 502
    error_code: str = "LLM_ERROR"

    def __init__(
        self,
        safe_message: str,
        *,
        status_code: Optional[int] = None,
        error_code: Optional[str] = None,
    ) -> None:
        super().__init__(safe_message)
        self.safe_message = safe_message
        if status_code is not None:
            self.status_code = status_code
        if error_code is not None:
            self.error_code = error_code


class LLMConfigurationError(LLMServiceError):
    """Raised when live AI mode is enabled without required server credentials."""

    status_code = 503
    error_code = "LLM_MISSING_API_KEY"


class LLMAuthenticationError(LLMServiceError):
    """Raised when the upstream AI provider rejects authentication credentials."""

    status_code = 502
    error_code = "LLM_AUTHENTICATION_FAILED"


class LLMRateLimitError(LLMServiceError):
    """Raised when the upstream AI provider rate-limits or exhausts quota."""

    status_code = 429
    error_code = "LLM_RATE_LIMITED"


class LLMTimeoutError(LLMServiceError):
    """Raised when the upstream AI provider does not respond within timeout."""

    status_code = 504
    error_code = "LLM_TIMEOUT"


class LLMProviderError(LLMServiceError):
    """Raised on upstream network failure, model-not-found, or provider 5xx errors."""

    status_code = 502
    error_code = "LLM_PROVIDER_ERROR"


class LLMResponseFormatError(LLMServiceError):
    """Raised when the AI provider returns malformed, empty, or schema-invalid output."""

    status_code = 502
    error_code = "LLM_INVALID_RESPONSE"


# ── Prune Native Gemini Response Parsing ───────────────────────────────────────

def _extract_text_from_gemini_response(data: Any) -> str:
    """
    Extracts generated text from the native Gemini response format returned by Prune.
    Filters out thinking-only parts (which contain 'thoughtSignature' without 'text').
    Raises LLMResponseFormatError on missing candidates, empty parts, or MAX_TOKENS
    exhaustion prior to producing text.
    """
    if not isinstance(data, dict):
        raise LLMResponseFormatError(
            "AI provider returned an unexpected non-object response payload."
        )

    usage = data.get("usageMetadata") or {}
    candidates = data.get("candidates")

    if not candidates or not isinstance(candidates, list):
        raise LLMResponseFormatError(
            "AI provider response did not include any generation candidates."
        )

    candidate = candidates[0] if isinstance(candidates[0], dict) else {}
    finish_reason = candidate.get("finishReason", "UNKNOWN")

    logger.debug(
        "Gemini candidate metadata: finishReason=%s prompt=%s output=%s thoughts=%s total=%s",
        finish_reason,
        usage.get("promptTokenCount", "?"),
        usage.get("candidatesTokenCount", "?"),
        usage.get("thoughtsTokenCount", "?"),
        usage.get("totalTokenCount", "?"),
    )

    content = candidate.get("content") or {}
    parts = content.get("parts") or []
    if not isinstance(parts, list):
        raise LLMResponseFormatError(
            "AI provider returned malformed content parts."
        )

    # Filter to parts carrying text output (ignore thought-only parts)
    text_parts = [
        p["text"]
        for p in parts
        if isinstance(p, dict) and isinstance(p.get("text"), str) and p["text"].strip()
    ]

    if not text_parts:
        if finish_reason == "MAX_TOKENS":
            raise LLMResponseFormatError(
                "AI response exhausted its token budget before producing text output. "
                "Please retry or shorten the input."
            )
        raise LLMResponseFormatError(
            f"AI provider returned no usable text output (finishReason={finish_reason})."
        )

    if finish_reason == "MAX_TOKENS":
        logger.warning(
            "Gemini response reached MAX_TOKENS=%d (output=%s, thoughts=%s tokens).",
            GEMINI_MAX_TOKENS,
            usage.get("candidatesTokenCount", "?"),
            usage.get("thoughtsTokenCount", "?"),
        )

    return "".join(text_parts).strip()


# ── Direct Google Gemini Client (google-genai SDK) ─────────────────────────────

class _DirectGeminiClient:
    """
    Direct Gemini generation client using Google's installed google-genai SDK.
    Uses GEMINI_API_KEY directly without external proxies or third-party dependencies.
    """

    def __init__(
        self,
        api_key: str,
        *,
        model: Optional[str] = None,
        timeout: Optional[float] = None,
    ) -> None:
        from google import genai
        from google.genai import types

        self._model = (
            model or settings.RECONSTRUCTION_MODEL or DEFAULT_DIRECT_MODEL
        ).strip()
        self._timeout = float(timeout or settings.LLM_REQUEST_TIMEOUT_SECONDS)
        self._api_key = api_key

        timeout_ms = int(self._timeout * 1000)
        self._client = genai.Client(
            api_key=self._api_key,
            http_options=types.HttpOptions(
                timeout=timeout_ms,
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )

    def generate(
        self,
        prompt: str,
        max_tokens: int = GEMINI_MAX_TOKENS,
        timeout: Optional[float] = None,
    ) -> str:
        """Executes a direct generation request via Google GenAI SDK."""
        from google.genai import types

        config = types.GenerateContentConfig(
            response_mime_type="application/json",
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
            max_output_tokens=max_tokens,
        )

        response = self._client.models.generate_content(
            model=self._model,
            contents=prompt,
            config=config,
        )

        text = getattr(response, "text", None)
        if not text or not str(text).strip():
            # Inspect candidate finish reason for diagnostics
            if hasattr(response, "candidates") and response.candidates:
                cand = response.candidates[0]
                finish_reason = getattr(cand, "finish_reason", "UNKNOWN")
                if finish_reason == "MAX_TOKENS":
                    raise LLMResponseFormatError(
                        "AI response exhausted its token budget before producing text output. "
                        "Please retry or shorten the input."
                    )
            raise LLMResponseFormatError(
                "AI provider returned no usable text output."
            )

        return str(text).strip()

    def connectivity_probe(self) -> str:
        """Lightweight non-cached probe to verify upstream direct connectivity."""
        nonce = uuid.uuid4().hex[:12]
        probe_prompt = (
            f"Connectivity check [{nonce}]. Reply with JSON: {{\"status\": \"CONNECTED\"}}"
        )
        return self.generate(
            probe_prompt,
            max_tokens=GEMINI_CONNECTIVITY_TOKENS,
            timeout=settings.LLM_CONNECTIVITY_TIMEOUT_SECONDS,
        )


# ── Prune Gemini Client Adapter (Optional / Legacy) ───────────────────────────

class _PruneGeminiClient:
    """
    Wrapper around prune-sdk's Gemini proxy client with explicit request timeout
    configuration and zero credential logging.
    """

    def __init__(
        self,
        prune_api_key: str,
        *,
        model: Optional[str] = None,
        timeout: Optional[float] = None,
    ) -> None:
        import prune
        from prune import Gemini, PruneConfigError

        self._model = (model or settings.GEMINI_MODEL or DEFAULT_PRUNE_MODEL).strip()
        self._timeout = float(timeout or settings.LLM_REQUEST_TIMEOUT_SECONDS)

        try:
            prune.configure(request_timeout=self._timeout)
            self._client = Gemini(prune_api_key=prune_api_key)
        except PruneConfigError as exc:
            raise LLMConfigurationError(
                "AI provider client could not be configured. Check PRUNE_API_KEY in backend/.env."
            ) from exc

    def generate(
        self,
        prompt: str,
        max_tokens: int = GEMINI_MAX_TOKENS,
        timeout: Optional[float] = None,
    ) -> str:
        """Executes a generation request via Prune -> Gemini proxy."""
        import prune

        effective_timeout = float(timeout or self._timeout)
        prune.configure(request_timeout=effective_timeout)
        data = self._client.generate_content(
            model=self._model,
            max_tokens=max_tokens,
            messages=[{"role": "user", "content": prompt}],
        )
        return _extract_text_from_gemini_response(data)

    def connectivity_probe(self) -> str:
        """Lightweight probe verifying upstream Prune proxy connectivity."""
        nonce = uuid.uuid4().hex[:12]
        probe_prompt = (
            f"Connectivity check [{nonce}]. Reply with one word: CONNECTED"
        )
        return self.generate(
            probe_prompt,
            max_tokens=GEMINI_CONNECTIVITY_TOKENS,
            timeout=settings.LLM_CONNECTIVITY_TIMEOUT_SECONDS,
        )


# ── Central LLM Service ────────────────────────────────────────────────────────

class LLMService:
    """
    Central LLM service for Fragment First.

    Supports:
      - LLM_PROVIDER="gemini_direct" (default): Direct Google Gemini SDK via GEMINI_API_KEY.
      - LLM_PROVIDER="prune": Legacy Prune proxy adapter via PRUNE_API_KEY.

    Modes:
      DEMO_MODE=true   — Simulated responses only (source="demo"). No external calls.
      DEMO_MODE=false  — Real AI calls (source="live").
                         Fails explicitly with structured LLMServiceError on missing key,
                         invalid key, rate limits, timeouts, network errors, or invalid JSON.
                         Never silently returns mock output when DEMO_MODE=false.
    """

    def __init__(self) -> None:
        self._client: Optional[Any] = None
        self._client_key_signature: Optional[int] = None
        self._client_model: Optional[str] = None
        self._log_startup_state()

    # ── Configuration Helpers ──────────────────────────────────────────────────

    def get_provider_name(self) -> str:
        """Returns the normalized active provider: 'gemini_direct' or 'prune'."""
        prov = (settings.LLM_PROVIDER or "gemini_direct").strip().lower()
        if prov in ("gemini", "gemini_direct", "google", "direct"):
            return "gemini_direct"
        if prov in ("prune", "prune_gemini"):
            return "prune"
        return "gemini_direct"

    def get_model_name(self) -> str:
        """Returns the active model for the configured provider."""
        if self.get_provider_name() == "prune":
            return (settings.GEMINI_MODEL or DEFAULT_PRUNE_MODEL).strip()
        return (settings.RECONSTRUCTION_MODEL or DEFAULT_DIRECT_MODEL).strip()

    def _get_api_key(self) -> Optional[str]:
        if self.get_provider_name() == "prune":
            key = settings.PRUNE_API_KEY
        else:
            key = settings.GEMINI_API_KEY
        if key and key.strip():
            return key.strip()
        return None

    def is_demo_mode(self) -> bool:
        return bool(settings.DEMO_MODE)

    def is_configured(self) -> bool:
        return self._get_api_key() is not None

    def _log_startup_state(self) -> None:
        provider = self.get_provider_name()
        if self.is_demo_mode():
            logger.info(
                "LLMService initialized in DEMO MODE (DEMO_MODE=true). "
                "Responses are simulated; no external AI requests will be made."
            )
        elif not self.is_configured():
            key_name = "PRUNE_API_KEY" if provider == "prune" else "GEMINI_API_KEY"
            logger.warning(
                "LLMService initialized in LIVE MODE (DEMO_MODE=false, provider=%s), "
                "but %s is not configured. Live AI requests will fail "
                "explicitly until %s is added to backend/.env.",
                provider,
                key_name,
                key_name,
            )
        else:
            logger.info(
                "LLMService initialized in LIVE MODE (provider=%s, model=%s, timeout=%.1fs).",
                provider,
                self.get_model_name(),
                settings.LLM_REQUEST_TIMEOUT_SECONDS,
            )

    def _get_live_client(self) -> Any:
        """
        Returns a ready client instance for live mode.
        Raises LLMConfigurationError if required API key is missing.
        """
        provider = self.get_provider_name()
        api_key = self._get_api_key()
        if not api_key:
            key_name = "PRUNE_API_KEY" if provider == "prune" else "GEMINI_API_KEY"
            raise LLMConfigurationError(
                f"Live AI mode is enabled (DEMO_MODE=false), but {key_name} is missing. "
                f"Add {key_name} to backend/.env or set DEMO_MODE=true for simulated demo mode."
            )

        model = self.get_model_name()
        key_sig = hash((provider, api_key, model))
        if (
            self._client is None
            or self._client_key_signature != key_sig
        ):
            if provider == "prune":
                self._client = _PruneGeminiClient(
                    prune_api_key=api_key,
                    model=model,
                    timeout=settings.LLM_REQUEST_TIMEOUT_SECONDS,
                )
            else:
                self._client = _DirectGeminiClient(
                    api_key=api_key,
                    model=model,
                    timeout=settings.LLM_REQUEST_TIMEOUT_SECONDS,
                )
            self._client_key_signature = key_sig
            self._client_model = model

        return self._client

    def _classify_provider_exception(self, exc: Exception) -> tuple[LLMServiceError, bool]:
        """
        Maps low-level SDK/HTTP exceptions to safe structured LLMServiceError instances.
        Returns (error, is_retryable).
        """
        if isinstance(exc, LLMServiceError):
            retryable = isinstance(
                exc, (LLMRateLimitError, LLMTimeoutError, LLMResponseFormatError, LLMProviderError)
            ) and exc.error_code != "LLM_MODEL_NOT_FOUND"
            return exc, retryable

        # Determine HTTP status code from Google GenAI, Prune, or httpx exceptions
        http_code: Optional[int] = getattr(exc, "code", None)
        if not isinstance(http_code, int):
            http_code = getattr(exc, "status_code", None)
        if not isinstance(http_code, int) and hasattr(exc, "response"):
            resp = getattr(exc, "response", None)
            http_code = getattr(resp, "status_code", None)
        if not isinstance(http_code, int):
            http_code = None

        provider_status = str(getattr(exc, "status", "") or "").upper()
        raw_msg = _sanitize_diagnostic(str(exc))
        lower_msg = raw_msg.lower()

        # Timeout errors
        if (
            isinstance(exc, (httpx.TimeoutException, TimeoutError))
            or http_code == 504
            or provider_status == "DEADLINE_EXCEEDED"
            or "timed out" in lower_msg
            or "timeout" in lower_msg
        ):
            return (
                LLMTimeoutError(
                    "The AI provider did not respond in time. Your original statement is safely preserved; please try again."
                ),
                True,
            )

        # Auth errors — fail fast, do NOT retry
        if (
            http_code in (401, 403)
            or provider_status in ("UNAUTHENTICATED", "PERMISSION_DENIED")
            or "authentication" in lower_msg
            or "invalid or inactive api key" in lower_msg
            or "unauthorized" in lower_msg
            or "forbidden" in lower_msg
        ):
            key_name = "PRUNE_API_KEY" if self.get_provider_name() == "prune" else "GEMINI_API_KEY"
            return (
                LLMAuthenticationError(
                    f"AI provider authentication failed. Please verify {key_name} in backend/.env."
                ),
                False,
            )

        # Billing / Free trial ended (Prune or Google Cloud Billing) — fail fast, do NOT retry
        if (
            http_code == 402
            or "billing_error" in lower_msg
            or "free trial" in lower_msg
            or "trial ended" in lower_msg
        ):
            return (
                LLMProviderError(
                    "AI provider billing limit reached or trial expired (HTTP 402). "
                    "Check provider billing status or enable DEMO_MODE=true in backend/.env for simulated AI.",
                    status_code=502,
                    error_code="LLM_BILLING_ERROR",
                ),
                False,
            )

        # Model or endpoint not found — fail fast, do NOT retry
        if (
            http_code == 404
            or provider_status == "NOT_FOUND"
            or "not found" in lower_msg
        ):
            return (
                LLMProviderError(
                    f"Configured AI model '{self.get_model_name()}' was not found by the provider.",
                    status_code=502,
                    error_code="LLM_MODEL_NOT_FOUND",
                ),
                False,
            )

        # Rate limit / quota errors — retryable
        if (
            http_code == 429
            or provider_status == "RESOURCE_EXHAUSTED"
            or "rate limit" in lower_msg
            or "quota" in lower_msg
            or "too many requests" in lower_msg
        ):
            return (
                LLMRateLimitError(
                    "AI provider rate limit or quota exceeded. Your statement is safely preserved; please retry shortly."
                ),
                True,
            )

        # High demand / 503 unavailability — retryable
        if (
            http_code == 503
            or provider_status == "UNAVAILABLE"
            or "high demand" in lower_msg
        ):
            return (
                LLMProviderError(
                    f"AI model '{self.get_model_name()}' is temporarily unavailable due to high demand (HTTP 503). "
                    "Your statement is safely preserved; please retry shortly.",
                    status_code=503,
                    error_code="LLM_SERVICE_UNAVAILABLE",
                ),
                True,
            )

        # Network / connection errors — retryable
        if isinstance(exc, (httpx.NetworkError, httpx.ConnectError, ConnectionError)) or "connect" in lower_msg:
            return (
                LLMProviderError(
                    "Could not reach the AI provider due to a network error. Your statement is safely preserved; please retry."
                ),
                True,
            )

        # Upstream 4xx errors — fail fast
        if http_code is not None and 400 <= http_code < 500:
            return (
                LLMProviderError(
                    f"AI provider rejected the request (HTTP {http_code}). Your statement is safely preserved."
                ),
                False,
            )

        return (
            LLMProviderError(
                "The AI provider encountered an upstream error. Your statement is safely preserved; please retry."
            ),
            True,
        )

    @staticmethod
    def _clean_json_response(text: str) -> str:
        """Strips optional markdown code fences surrounding JSON output."""
        text = text.strip()
        match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text)
        if match:
            return match.group(1).strip()
        return text

    # ── Public Generation API ──────────────────────────────────────────────────

    def generate_text(self, prompt: str, system_instruction: str = "") -> str:
        """
        Generates raw text.

        Demo mode  -> clearly labelled simulated response (no prompt echo, no API call).
        Live mode  -> real API call with retry/timeout handling.
                      Raises structured LLMServiceError on failure.
        """
        if self.is_demo_mode():
            return "[DEMO MODE] Simulated AI text response — no external model was called."

        client = self._get_live_client()
        full_prompt = f"{system_instruction}\n\n{prompt}" if system_instruction else prompt
        max_attempts = max(1, int(settings.LLM_MAX_RETRIES) + 1)
        last_error: Optional[LLMServiceError] = None

        for attempt in range(1, max_attempts + 1):
            try:
                text = client.generate(full_prompt, max_tokens=GEMINI_MAX_TOKENS)
                logger.info(
                    "[OK] Live AI generate_text succeeded (provider=%s, attempt=%d, output_chars=%d, model=%s).",
                    self.get_provider_name(),
                    attempt,
                    len(text),
                    self.get_model_name(),
                )
                return text
            except Exception as exc:
                classified, retryable = self._classify_provider_exception(exc)
                last_error = classified
                logger.warning(
                    "Live AI generate_text failed (provider=%s, attempt=%d/%d, code=%s, retryable=%s).",
                    self.get_provider_name(),
                    attempt,
                    max_attempts,
                    classified.error_code,
                    retryable,
                )
                if not retryable or attempt >= max_attempts:
                    raise classified from exc
                time.sleep(min(attempt, 2))

        raise last_error or LLMProviderError("AI text generation failed.")

    def generate_json(
        self,
        prompt: str,
        system_instruction: str = "",
        demo_fallback: Optional[Dict[str, Any]] = None,
        required_keys: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """
        Generates a structured JSON response.

        Demo mode  -> returns demo_fallback with _meta.source = "demo".
        Live mode  -> real AI call with JSON parsing & validation.
                      On success: _meta.source = "live".
                      On failure: raises structured LLMServiceError (NEVER returns mock data).
        """
        if self.is_demo_mode():
            payload = dict(demo_fallback) if demo_fallback is not None else {}
            payload["_meta"] = {
                "source": "demo",
                "mode": "simulated",
                "provider": "simulated_demo",
            }
            return payload

        client = self._get_live_client()

        json_suffix = (
            "\n\nIMPORTANT: Respond with pure, valid JSON ONLY. "
            "Do not wrap in markdown code fences. "
            "Do not add any text outside the JSON object."
        )
        full_prompt = (
            f"{system_instruction}\n\n{prompt}{json_suffix}"
            if system_instruction
            else f"{prompt}{json_suffix}"
        )

        max_attempts = max(1, int(settings.LLM_MAX_RETRIES) + 1)
        last_error: Optional[LLMServiceError] = None

        for attempt in range(1, max_attempts + 1):
            try:
                raw = client.generate(full_prompt, max_tokens=GEMINI_MAX_TOKENS)
                clean = self._clean_json_response(raw)
                parsed = json.loads(clean)

                if not isinstance(parsed, dict):
                    raise LLMResponseFormatError(
                        "AI provider returned a JSON value that was not an object."
                    )

                if required_keys:
                    missing = [k for k in required_keys if k not in parsed]
                    if missing:
                        raise LLMResponseFormatError(
                            f"AI provider response was missing required fields: {', '.join(missing)}."
                        )

                parsed["_meta"] = {
                    "source": "live",
                    "mode": "live",
                    "provider": self.get_provider_name(),
                    "model": self.get_model_name(),
                }
                logger.info(
                    "[OK] Live AI generate_json succeeded (provider=%s, attempt=%d, output_chars=%d, model=%s).",
                    self.get_provider_name(),
                    attempt,
                    len(raw),
                    self.get_model_name(),
                )
                return parsed
            except json.JSONDecodeError as jde:
                classified = LLMResponseFormatError(
                    "AI provider returned malformed JSON output. Your original statement is preserved; please retry."
                )
                last_error = classified
                logger.warning(
                    "Live AI JSON parse failed (provider=%s, attempt=%d/%d, error_type=%s).",
                    self.get_provider_name(),
                    attempt,
                    max_attempts,
                    jde.__class__.__name__,
                )
                if attempt >= max_attempts:
                    raise classified from jde
                time.sleep(min(attempt, 2))
            except Exception as exc:
                classified, retryable = self._classify_provider_exception(exc)
                last_error = classified
                logger.warning(
                    "Live AI generate_json failed (provider=%s, attempt=%d/%d, code=%s, retryable=%s).",
                    self.get_provider_name(),
                    attempt,
                    max_attempts,
                    classified.error_code,
                    retryable,
                )
                if not retryable or attempt >= max_attempts:
                    raise classified from exc
                time.sleep(min(attempt, 2))

        raise last_error or LLMProviderError("AI JSON generation failed.")


# ── Global singleton — initialized once at server startup ──────────────────────
llm_service = LLMService()
