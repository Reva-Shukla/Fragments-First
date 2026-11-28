from datetime import datetime, timedelta, timezone

import jwt
import pytest
from fastapi import HTTPException

from app.core.config import settings
from app.core.rate_limit import WindowLimit
from app.utils.file_storage import stored_file


def test_signed_tokens_require_expiration_and_bind_account(client, victim_headers):
    user = client.get("/api/auth/me", headers=victim_headers).json()
    expires = datetime.now(timezone.utc) + timedelta(minutes=10)
    for claims in (
        {"sub": user["email"], "id": user["id"]},
        {"sub": user["email"], "id": user["id"] + 1, "exp": expires},
    ):
        token = jwt.encode(claims, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_file_upload_rejects_wrong_signature(client, victim_headers):
    case = client.post("/api/cases", json={"title": "Synthetic upload verification"}, headers=victim_headers).json()
    result = client.post(
        "/api/evidence/upload", headers=victim_headers,
        data={"case_id": case["id"]},
        files={"file": ("example.pdf", b"plain text", "application/pdf")},
    )
    assert result.status_code == 415


def test_production_validation_does_not_echo_configuration():
    from pydantic import ValidationError
    from app.core.config import Settings

    marker = "synthetic-private-marker"
    with pytest.raises(ValidationError) as error:
        Settings(
            _env_file=None, APP_ENV="production", SECRET_KEY=marker,
            FRONTEND_ORIGINS=["https://example.org"],
        )
    assert marker not in str(error.value)


def test_storage_denies_outside_file(tmp_path):
    root = tmp_path / "case"
    root.mkdir()
    outside = tmp_path / "other.txt"
    outside.write_text("synthetic")
    with pytest.raises(HTTPException) as error:
        stored_file(str(root / ".." / outside.name), root)
    assert error.value.status_code == 404


def test_auth_limit_is_enforced_on_login(client, monkeypatch):
    import app.core.rate_limit as rate_limit

    monkeypatch.setattr(rate_limit, "auth_limit", WindowLimit(1))
    form = {"email": "fictional@example.com", "password": "wrong"}
    assert client.post("/api/auth/login", json=form).status_code == 401
    limited = client.post("/api/auth/login", json=form)
    assert limited.status_code == 429
    assert int(limited.headers["Retry-After"]) > 0


def test_errors_and_private_api_responses_are_safe_to_return(client):
    marker = "synthetic invalid password field"
    response = client.post("/api/auth/login", json={"email": "fictional@example.com", "password": [marker]})
    assert response.status_code == 422
    assert marker not in response.text
    assert response.headers["Cache-Control"] == "no-store"
