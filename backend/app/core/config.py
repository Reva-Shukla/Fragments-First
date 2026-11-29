import os
import json
from pathlib import Path
from typing import Annotated, List, Union
from pydantic import field_validator, model_validator
from sqlalchemy.exc import ArgumentError
from app.database.connection import database_url
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]
BACKEND_ENV_FILE = BACKEND_DIR / ".env"


class Settings(BaseSettings):
    APP_ENV: str = "development"
    PROJECT_NAME: str = "Fragment First API"
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api"
    
    # Security
    SECRET_KEY: str = ""
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    
    # Database
    DATABASE_URL: str = "sqlite:///./fragment_first.db"
    DATABASE_MIGRATION_URL: str | None = None
    PUBLIC_DEMO_DATABASE_URL: str | None = None
    
    # LLM Settings (Direct Gemini or Prune adapter)
    GEMINI_API_KEY: Union[str, None] = None
    PRUNE_API_KEY: Union[str, None] = None
    LLM_PROVIDER: str = "gemini_direct"  # "gemini_direct" (default direct SDK), "gemini", or "prune"
    RECONSTRUCTION_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_MODEL: str = "gemini-3.8-flash"  # Kept for Prune adapter backwards compatibility
    DEMO_MODE: bool = False
    LLM_REQUEST_TIMEOUT_SECONDS: float = 45.0
    LLM_CONNECTIVITY_TIMEOUT_SECONDS: float = 15.0
    LLM_MAX_RETRIES: int = 2

    # Speech-to-Text Transcription Settings (modular, opt-in)
    # Set TRANSCRIPTION_PROVIDER=gemini and provide GEMINI_API_KEY in backend/.env to enable.
    TRANSCRIPTION_PROVIDER: str = "none"
    TRANSCRIPTION_MODEL: str = "gemini-3.5-flash-lite"
    MAX_AUDIO_UPLOAD_SIZE_MB: int = 10
    MAX_AUDIO_DURATION_SECONDS: int = 300
    TRANSCRIPTION_TIMEOUT_SECONDS: float = 60.0

    # Local Demo Mode & Credentials Configuration
    # Disabled by default; unavailable in production unless explicitly enabled via LOCAL_DEMO_MODE=true
    LOCAL_DEMO_MODE: bool = False
    PUBLIC_DEMO_MODE: bool = False
    DEMO_VICTIM_EMAIL: str = "patient.demo@example.com"
    DEMO_VICTIM_PASSWORD: str = ""
    DEMO_VICTIM_USERNAME: str = "SafeHarbor_42"
    DEMO_VICTIM_NAME: str = "Synthetic Patient Demo"

    DEMO_INVESTIGATOR_EMAIL: str = "professional.demo@example.com"
    DEMO_INVESTIGATOR_PASSWORD: str = ""
    DEMO_INVESTIGATOR_USERNAME: str = "ClinicalReviewerDemo"
    DEMO_INVESTIGATOR_NAME: str = "Clinical Reviewer Demo"
    
    # CORS
    FRONTEND_ORIGINS: Annotated[Union[List[str], str], NoDecode] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://localhost:8000"
    ]
    
    # File storage limits
    MAX_UPLOAD_SIZE_MB: int = 10
    STORAGE_BACKEND: str = "filesystem"
    STORAGE_ROOT: Path | None = None
    UPLOAD_DIR: str = "uploads"
    REPORTS_DIR: str = "generated_reports"

    @field_validator("FRONTEND_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str):
            if v.startswith("["):
                try:
                    v = json.loads(v)
                except json.JSONDecodeError as exc:
                    raise ValueError("FRONTEND_ORIGINS must be a comma-separated list or JSON array.") from exc
            else:
                v = [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, list):
            pass
        else:
            raise ValueError("FRONTEND_ORIGINS must be a list of HTTP(S) origins.")

        if not v or not all(isinstance(origin, str) and origin.strip() for origin in v):
            raise ValueError("FRONTEND_ORIGINS must contain at least one non-empty origin.")
        return [origin.strip().rstrip("/") for origin in v]

    @model_validator(mode="after")
    def validate_security_configuration(self):
        production = self.APP_ENV.strip().lower() in {"prod", "production"}
        if self.APP_ENV.strip().lower() not in {"dev", "development", "test", "prod", "production"}:
            raise ValueError("APP_ENV must be development, test, or production.")
        try:
            runtime_db = database_url(self.DATABASE_URL)
            migration_db = database_url(self.DATABASE_MIGRATION_URL) if self.DATABASE_MIGRATION_URL else runtime_db
        except (ArgumentError, ValueError):
            raise ValueError("Invalid database configuration.") from None
        if runtime_db.get_backend_name() != migration_db.get_backend_name():
            raise ValueError("Runtime and migration database engines must match.")
        if runtime_db.get_backend_name() == "postgresql":
            if self.DATABASE_MIGRATION_URL:
                direct_host = (runtime_db.host or "").replace("-pooler.", ".")
                if (direct_host, runtime_db.port or 5432, runtime_db.database) != (
                    migration_db.host, migration_db.port or 5432, migration_db.database,
                ):
                    raise ValueError("Runtime and migration endpoints must target the same PostgreSQL database and branch.")
            if self.LOCAL_DEMO_MODE or self.DEMO_MODE:
                raise ValueError("Synthetic demo modes require an isolated SQLite database.")
        if self.PUBLIC_DEMO_MODE:
            if self.LOCAL_DEMO_MODE or self.DEMO_MODE:
                raise ValueError("Public demo mode cannot be combined with local demo or global AI simulation.")
            if len(self.SECRET_KEY.strip()) < 32 or len(set(self.SECRET_KEY)) < 12:
                raise ValueError("Public demo mode requires a strong JWT secret.")
            if production or runtime_db.get_backend_name() == "postgresql" or self.PUBLIC_DEMO_DATABASE_URL:
                try:
                    demo_db = database_url(self.PUBLIC_DEMO_DATABASE_URL or "")
                except (ArgumentError, ValueError):
                    raise ValueError("Public demo mode requires PUBLIC_DEMO_DATABASE_URL.") from None
                if (
                    demo_db.get_backend_name() != "postgresql"
                    or not demo_db.database
                    or demo_db.database == runtime_db.database
                    or demo_db.query.get("sslmode") not in {"require", "verify-ca", "verify-full"}
                ):
                    raise ValueError("Public demos require a separate named PostgreSQL database with TLS.")
        if self.STORAGE_BACKEND not in {"filesystem", "persistent_disk", "database"}:
            raise ValueError("Invalid storage backend.")
        if self.STORAGE_BACKEND == "database" and runtime_db.get_backend_name() != "postgresql":
            raise ValueError("Database binary storage requires PostgreSQL.")
        if self.STORAGE_BACKEND == "persistent_disk":
            if self.STORAGE_ROOT is None or not self.STORAGE_ROOT.is_absolute():
                raise ValueError("Persistent storage requires an absolute STORAGE_ROOT.")
            self.UPLOAD_DIR = str(self.STORAGE_ROOT / "uploads")
            self.REPORTS_DIR = str(self.STORAGE_ROOT / "reports")
        if production:
            if runtime_db.get_backend_name() != "postgresql":
                raise ValueError("Production requires PostgreSQL.")
            for url in (runtime_db, migration_db):
                if url.query.get("sslmode") not in {"require", "verify-ca", "verify-full"}:
                    raise ValueError("Production database connections require TLS.")
            if self.STORAGE_BACKEND not in {"persistent_disk", "database"}:
                raise ValueError("Production requires private database storage or a persistent disk.")
            insecure_keys = {
                "",
                "changeme",
                "secret",
                "development",
                "fragment_first_super_secret_jwt_key_2025_prod_dev_hash",
            }
            secret = self.SECRET_KEY.strip()
            if len(secret) < 32 or secret.lower() in insecure_keys or len(set(secret)) < 12:
                raise ValueError("Production requires a unique random SECRET_KEY with at least 32 characters.")
            if self.LOCAL_DEMO_MODE or self.DEMO_MODE:
                raise ValueError("Demo authentication and demo AI mode must be disabled in production.")

        for origin in self.FRONTEND_ORIGINS:
            if origin == "*":
                if production:
                    raise ValueError("Wildcard CORS origins are not allowed in production.")
                continue
            from urllib.parse import urlparse
            parsed = urlparse(origin)
            if (
                parsed.scheme not in {"http", "https"}
                or not parsed.netloc
                or parsed.path
                or parsed.params
                or parsed.query
                or parsed.fragment
                or "@" in parsed.netloc
            ):
                raise ValueError(f"Invalid CORS origin: {origin!r}")
            try:
                _ = parsed.port
            except ValueError as exc:
                raise ValueError(f"Invalid CORS origin port: {origin!r}") from exc
            if production and parsed.scheme != "https":
                raise ValueError("Production CORS origins must use HTTPS.")
        return self

    @property
    def is_production(self) -> bool:
        return self.APP_ENV.strip().lower() in {"prod", "production"}

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ENV_FILE),
        env_file_encoding="utf-8",
        hide_input_in_errors=True,
        extra="ignore"
    )


settings = Settings()

# Ensure critical storage directories exist
os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
os.makedirs(settings.REPORTS_DIR, exist_ok=True)
