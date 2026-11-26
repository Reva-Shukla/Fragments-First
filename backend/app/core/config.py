import os
from pathlib import Path
from typing import List, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]
BACKEND_ENV_FILE = BACKEND_DIR / ".env"


class Settings(BaseSettings):
    PROJECT_NAME: str = "Fragment First API"
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api"
    
    # Security
    SECRET_KEY: str = "fragment_first_super_secret_jwt_key_2025_prod_dev_hash"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440  # 24 hours
    
    # Database
    DATABASE_URL: str = "sqlite:///./fragment_first.db"
    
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
    TRANSCRIPTION_MODEL: str = "gemini-3.8-flash"
    MAX_AUDIO_UPLOAD_SIZE_MB: int = 10
    MAX_AUDIO_DURATION_SECONDS: int = 300
    TRANSCRIPTION_TIMEOUT_SECONDS: float = 60.0

    # Local Demo Mode & Credentials Configuration
    # Disabled by default; unavailable in production unless explicitly enabled via LOCAL_DEMO_MODE=true
    LOCAL_DEMO_MODE: bool = False
    DEMO_VICTIM_EMAIL: str = "demo.victim@fragmentsfirst.org"
    DEMO_VICTIM_PASSWORD: str = "DemoVictim2026!"
    DEMO_VICTIM_USERNAME: str = "SafeHarbor_42"
    DEMO_VICTIM_NAME: str = "Demo Participant (SafeHarbor)"

    DEMO_INVESTIGATOR_EMAIL: str = "demo.investigator@fragmentsfirst.org"
    DEMO_INVESTIGATOR_PASSWORD: str = "DemoInvestigator2026!"
    DEMO_INVESTIGATOR_USERNAME: str = "det_vance"
    DEMO_INVESTIGATOR_NAME: str = "Senior Det. Marcus Vance"
    
    # CORS
    FRONTEND_ORIGINS: Union[List[str], str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://localhost:8000"
    ]
    
    # File storage limits
    MAX_UPLOAD_SIZE_MB: int = 10
    UPLOAD_DIR: str = "uploads"
    REPORTS_DIR: str = "generated_reports"

    @field_validator("FRONTEND_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str) and not v.startswith("["):
            return [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, list):
            return v
        return ["http://localhost:5173", "http://127.0.0.1:5173"]

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore"
    )


settings = Settings()

# Ensure critical storage directories exist
os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
os.makedirs(settings.REPORTS_DIR, exist_ok=True)
