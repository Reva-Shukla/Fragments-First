from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from app.core.config import settings

# Handle SQLite vs PostgreSQL/other databases
connect_args = {}
if settings.DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=True
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    """FastAPI dependency that yields a SQLAlchemy database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    """Initializes all database tables registered in models."""
    from sqlalchemy import inspect, text
    from app.database.base import Base
    # Import all models to ensure they are registered with Base.metadata
    import app.models  # noqa: F401
    Base.metadata.create_all(bind=engine)

    # Safe, idempotent migration for existing SQLite databases created prior to ai_source
    inspector = inspect(engine)
    if "reconstructions" in inspector.get_table_names():
        existing_cols = {col["name"] for col in inspector.get_columns("reconstructions")}
        if "ai_source" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(
                    text("ALTER TABLE reconstructions ADD COLUMN ai_source VARCHAR(32) NOT NULL DEFAULT 'demo'")
                )

    # Safe, idempotent migration for cases patient consent governance columns
    if "cases" in inspector.get_table_names():
        case_cols = {col["name"] for col in inspector.get_columns("cases")}
        with engine.begin() as conn:
            if "patient_consent_granted" not in case_cols:
                conn.execute(
                    text("ALTER TABLE cases ADD COLUMN patient_consent_granted BOOLEAN NOT NULL DEFAULT 1")
                )
            if "patient_consent_revoked" not in case_cols:
                conn.execute(
                    text("ALTER TABLE cases ADD COLUMN patient_consent_revoked BOOLEAN NOT NULL DEFAULT 0")
                )
            if "patient_consent_scope" not in case_cols:
                conn.execute(
                    text("ALTER TABLE cases ADD COLUMN patient_consent_scope VARCHAR(50) NOT NULL DEFAULT 'all_submitted'")
                )
            if "patient_consent_expires_at" not in case_cols:
                conn.execute(
                    text("ALTER TABLE cases ADD COLUMN patient_consent_expires_at DATETIME")
                )
