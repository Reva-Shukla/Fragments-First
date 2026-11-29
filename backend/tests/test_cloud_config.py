from pathlib import Path

import pytest
from pydantic import ValidationError
from sqlalchemy.pool import NullPool

from app.core.config import Settings
from app.database.connection import make_engine
from app.utils import file_storage


def test_neon_pooled_runtime_and_explicit_direct_migrations():
    pooled = "postgresql://example-pooler.neon.tech/records?sslmode=require"
    direct = "postgresql://example.neon.tech/records?sslmode=require"
    config = Settings(_env_file=None, DATABASE_URL=pooled, DATABASE_MIGRATION_URL=direct)
    engine = make_engine(config.DATABASE_URL)
    assert engine.url.drivername == "postgresql+psycopg"
    assert isinstance(engine.pool, NullPool)
    with pytest.raises(ValueError, match="direct"):
        make_engine(pooled, migrating=True)


def test_postgresql_refuses_wrong_branch_and_demo_modes():
    url = "postgresql://example.neon.tech/records?sslmode=require"
    with pytest.raises(ValidationError, match="same PostgreSQL"):
        Settings(_env_file=None, DATABASE_URL=url, DATABASE_MIGRATION_URL=url.replace("example", "other"))
    with pytest.raises(ValidationError, match="isolated SQLite"):
        Settings(_env_file=None, DATABASE_URL=url, DATABASE_MIGRATION_URL=None, LOCAL_DEMO_MODE=True)


def test_production_public_demo_requires_its_own_tls_postgresql_database():
    primary = "postgresql://primary.neon.tech/records?sslmode=require"
    config = dict(_env_file=None, APP_ENV="production", DATABASE_URL=primary, STORAGE_BACKEND="database",
                  FRONTEND_ORIGINS=["https://portal.example.com"], PUBLIC_DEMO_MODE=True,
                  SECRET_KEY="prod_config_test_key_with_sufficient_entropy_39304")
    for bad_url in (None, primary, primary.replace("primary.", "primary-pooler."),
                    "postgresql://demo.neon.tech/fictional", "sqlite:///fictional.db"):
        with pytest.raises(ValidationError, match="PUBLIC_DEMO_DATABASE_URL|separate named PostgreSQL"):
            Settings(**config, PUBLIC_DEMO_DATABASE_URL=bad_url)
    assert Settings(**config, PUBLIC_DEMO_DATABASE_URL=primary.replace("/records?", "/fictional?")).PUBLIC_DEMO_MODE


def test_private_storage_requires_mount(tmp_path, monkeypatch):
    config = Settings(
        _env_file=None, STORAGE_BACKEND="persistent_disk", STORAGE_ROOT=tmp_path,
    )
    monkeypatch.setattr(file_storage, "settings", config)
    monkeypatch.setattr(file_storage, "is_storage_mount", lambda path: False)
    with pytest.raises(RuntimeError, match="unavailable"):
        file_storage.initialize_storage()
    assert not Path(config.UPLOAD_DIR).exists()
    monkeypatch.setattr(file_storage, "is_storage_mount", lambda path: True)
    file_storage.initialize_storage()
    assert Path(config.UPLOAD_DIR).is_dir()
    assert Path(config.REPORTS_DIR).is_dir()


def test_readiness_returns_503_without_exposing_database(client, monkeypatch):
    assert client.get("/ready").status_code == 200
    monkeypatch.setattr("main.database_ready", lambda: False)
    response = client.get("/ready")
    assert response.status_code == 503
    assert response.json() == {"status": "unready", "database": "unavailable"}
    assert client.get("/health").status_code == 200
