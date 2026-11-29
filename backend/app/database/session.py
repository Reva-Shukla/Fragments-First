from fastapi import HTTPException, Request
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker

from app.core.config import BACKEND_DIR, settings
from app.database.connection import make_engine

engine = make_engine(settings.DATABASE_URL)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
demo_engine = (
    make_engine(settings.PUBLIC_DEMO_DATABASE_URL)
    if settings.PUBLIC_DEMO_MODE and settings.PUBLIC_DEMO_DATABASE_URL else None
)


def get_primary_db():
    with SessionLocal() as db:
        yield db


def get_demo_start_db():
    if settings.PUBLIC_DEMO_MODE and demo_engine is not None:
        with SessionLocal(bind=demo_engine) as db:
            yield db
    else:
        yield from get_primary_db()


def get_db(request: Request):
    """Route authenticated demo requests using only verified token claims."""
    if demo_engine is not None:
        from app.core.security import decode_access_token

        scheme, _, token = request.headers.get("Authorization", "").partition(" ")
        if scheme.lower() == "bearer" and token:
            claims = decode_access_token(token)
            if claims and "public_demo" in claims:
                if not settings.PUBLIC_DEMO_MODE:
                    raise HTTPException(401, "Public demo session unavailable.")
                with SessionLocal(bind=demo_engine) as db:
                    yield db
                return
    yield from get_primary_db()


def database_ready():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        if demo_engine is not None:
            with demo_engine.connect() as connection:
                if connection.scalar(text("SELECT current_database()")) != demo_engine.url.database:
                    return False
        return True
    except SQLAlchemyError:
        return False


def init_db():
    """Require explicit migrations on PostgreSQL and preserve legacy SQLite startup."""
    if engine.dialect.name == "postgresql" or demo_engine is not None:
        from alembic.config import Config
        from alembic.migration import MigrationContext
        from alembic.script import ScriptDirectory

        config = Config(str(BACKEND_DIR / "alembic.ini"))
        heads = ScriptDirectory.from_config(config).get_heads()
        for label, db_engine in (("Primary", engine), ("Public demo", demo_engine)):
            if db_engine is None or db_engine.dialect.name != "postgresql":
                continue
            with db_engine.connect() as connection:
                if connection.scalar(text("SELECT current_database()")) != db_engine.url.database:
                    raise RuntimeError(f"{label} database connection targets an unexpected database.")
                current = MigrationContext.configure(connection).get_current_heads()
            if set(current) != set(heads):
                raise RuntimeError(f"{label} database schema is not current. Run Alembic upgrade head before starting.")
        if engine.dialect.name == "postgresql":
            return

    from datetime import datetime, timezone
    from sqlalchemy import inspect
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
