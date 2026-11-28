from pathlib import Path

import pytest
from pydantic import ValidationError

from app.core.config import Settings


def _production_settings(**overrides):
    values = {
        "APP_ENV": "production",
        "SECRET_KEY": "a-unique-production-secret-key-with-at-least-32-characters",
        "LOCAL_DEMO_MODE": False,
        "DEMO_MODE": False,
        "FRONTEND_ORIGINS": ["https://patient.example.org"],
        "DATABASE_URL": "postgresql://example.org/health?sslmode=require",
        "DATABASE_MIGRATION_URL": None,
        "STORAGE_BACKEND": "persistent_disk",
        "STORAGE_ROOT": Path.cwd(),
        "_env_file": None,
    }
    values.update(overrides)
    return Settings(**values)


def test_production_rejects_empty_and_known_fallback_jwt_secrets():
    with pytest.raises(ValidationError):
        _production_settings(SECRET_KEY="")
    with pytest.raises(ValidationError):
        _production_settings(SECRET_KEY="fragment_first_super_secret_jwt_key_2025_prod_dev_hash")


@pytest.mark.parametrize("flag", ["LOCAL_DEMO_MODE", "DEMO_MODE"])
def test_production_rejects_demo_modes(flag):
    with pytest.raises(ValidationError):
        _production_settings(**{flag: True})


@pytest.mark.parametrize(
    "origins",
    [
        ["*"],
        ["http://patient.example.org"],
        ["https://patient.example.org/path"],
        ["https://patient.example.org:invalid"],
    ],
)
def test_production_rejects_unsafe_cors_origins(origins):
    with pytest.raises(ValidationError):
        _production_settings(FRONTEND_ORIGINS=origins)


def test_production_accepts_database_storage_without_a_mount():
    settings = _production_settings(STORAGE_BACKEND="database", STORAGE_ROOT=None)
    assert settings.is_production and settings.STORAGE_BACKEND == "database"


def test_production_accepts_secure_configuration():
    settings = _production_settings()
    assert settings.is_production is True
    assert settings.FRONTEND_ORIGINS == ["https://patient.example.org"]
