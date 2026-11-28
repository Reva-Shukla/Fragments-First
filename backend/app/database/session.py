from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker

from app.core.config import BACKEND_DIR, settings
from app.database.connection import make_engine

engine = make_engine(settings.DATABASE_URL)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    """FastAPI dependency that yields a SQLAlchemy database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def database_ready():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return True
    except SQLAlchemyError:
        return False


def init_db():
    """Require explicit migrations on PostgreSQL and preserve legacy SQLite startup."""
    if engine.dialect.name == "postgresql":
        from alembic.config import Config
        from alembic.migration import MigrationContext
        from alembic.script import ScriptDirectory

        config = Config(str(BACKEND_DIR / "alembic.ini"))
        heads = ScriptDirectory.from_config(config).get_heads()
        with engine.connect() as connection:
            current = MigrationContext.configure(connection).get_current_heads()
        if set(current) != set(heads):
            raise RuntimeError("Database schema is not current. Run Alembic upgrade head before starting.")
        return

    from datetime import datetime, timezone
    from sqlalchemy import inspect, text
    from sqlalchemy.orm import sessionmaker as make_sessionmaker
    from app.database.base import Base
    # Import all models to ensure they are registered with Base.metadata
    import app.models  # noqa: F401
    Base.metadata.create_all(bind=engine)

    # Safe, additive migrations for existing databases created before these fields existed.
    inspector = inspect(engine)
    if "reconstructions" in inspector.get_table_names():
        existing_cols = {col["name"] for col in inspector.get_columns("reconstructions")}
        if "narrative_sources" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE reconstructions ADD COLUMN narrative_sources JSON"))
        if "ai_source" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(
                    text("ALTER TABLE reconstructions ADD COLUMN ai_source VARCHAR(32) NOT NULL DEFAULT 'demo'")
                )

    case_cols = {col["name"] for col in inspector.get_columns("cases")}
    with engine.begin() as conn:
        if "patient_consent_granted" not in case_cols:
            conn.execute(text("ALTER TABLE cases ADD COLUMN patient_consent_granted BOOLEAN NOT NULL DEFAULT FALSE"))
        if "patient_consent_revoked" not in case_cols:
            conn.execute(text("ALTER TABLE cases ADD COLUMN patient_consent_revoked BOOLEAN NOT NULL DEFAULT FALSE"))
        if "patient_consent_scope" not in case_cols:
            conn.execute(text("ALTER TABLE cases ADD COLUMN patient_consent_scope VARCHAR(50) NOT NULL DEFAULT 'none'"))
        if "patient_consent_expires_at" not in case_cols:
            conn.execute(text("ALTER TABLE cases ADD COLUMN patient_consent_expires_at TIMESTAMP"))
        if "consent_version" not in case_cols:
            conn.execute(text("ALTER TABLE cases ADD COLUMN consent_version INTEGER NOT NULL DEFAULT 0"))

    from app.models import AuditLog, Case, ConsentReceipt

    MigrationSession = make_sessionmaker(bind=engine, autocommit=False, autoflush=False)
    with MigrationSession() as db:
        legacy_candidates = (
            db.query(Case)
            .filter(
                (Case.patient_consent_scope == "all_submitted")
                | (Case.patient_consent_granted.is_(True))
            )
            .all()
        )
        for case in legacy_candidates:
            has_current_receipt = (
                db.query(ConsentReceipt.id)
                .filter(
                    ConsentReceipt.case_id == case.id,
                    ConsentReceipt.version == case.consent_version,
                    ConsentReceipt.action.in_(("granted", "updated")),
                    ConsentReceipt.consent_granted.is_(True),
                )
                .first()
            )
            if case.patient_consent_scope != "all_submitted" and (
                not case.patient_consent_granted or has_current_receipt
            ):
                continue
            case.patient_consent_granted = False
            case.patient_consent_revoked = False
            case.patient_consent_scope = "none"
            case.consent_version = (case.consent_version or 0) + 1
            db.add(
                ConsentReceipt(
                    case_id=case.id,
                    patient_id=case.victim_id,
                    actor_id=None,
                    version=case.consent_version,
                    action="legacy_restricted",
                    consent_granted=False,
                    consent_revoked=False,
                    scope="none",
                    expires_at=None,
                )
            )
            db.add(
                AuditLog(
                    user_id=None,
                    action="CONSENT_LEGACY_RESTRICTED",
                    target_type="Case",
                    target_id=case.id,
                    details="Legacy broad sharing disabled; patient confirmation required.",
                )
            )

        now = datetime.now(timezone.utc)
        active_cases = (
            db.query(Case)
            .filter(
                Case.patient_consent_granted.is_(True),
                Case.patient_consent_revoked.is_(False),
                Case.patient_consent_scope == "approved_only",
                Case.patient_consent_expires_at.is_not(None),
            )
            .all()
        )
        for case in active_cases:
            expires_at = case.patient_consent_expires_at
            if expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=timezone.utc)
            already_recorded = (
                db.query(ConsentReceipt.id)
                .filter(
                    ConsentReceipt.case_id == case.id,
                    ConsentReceipt.version == case.consent_version,
                    ConsentReceipt.action == "expired",
                )
                .first()
            )
            if expires_at <= now and not already_recorded:
                db.add(
                    ConsentReceipt(
                        case_id=case.id,
                        patient_id=case.victim_id,
                        actor_id=None,
                        version=case.consent_version,
                        action="expired",
                        consent_granted=case.patient_consent_granted,
                        consent_revoked=case.patient_consent_revoked,
                        scope=case.patient_consent_scope,
                        expires_at=case.patient_consent_expires_at,
                    )
                )
                db.add(
                    AuditLog(
                        user_id=None,
                        action="CONSENT_EXPIRED",
                        target_type="Case",
                        target_id=case.id,
                        details=f"Consent version {case.consent_version} expired.",
                    )
                )
        db.commit()
