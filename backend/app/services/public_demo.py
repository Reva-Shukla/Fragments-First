from datetime import datetime, timedelta, timezone
from hmac import digest
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select, update

from app.core.config import settings
from app.models.audit_log import AuditLog
from app.models.case import Case
from app.models.consent_receipt import ConsentReceipt
from app.models.public_demo import PublicDemoSession
from app.models.reconstruction import Reconstruction
from app.models.statement import Statement
from app.models.user import User

PUBLIC_DEMO_DOMAIN = "@public-demo.example.com"
DEMO_LIFETIME = timedelta(minutes=45)
DEMO_WRITES = 80
DEMO_SIMULATIONS = 8


def is_public_demo_email(email: str) -> bool:
    return email.casefold().endswith(PUBLIC_DEMO_DOMAIN)


def demo_scope(user):
    return getattr(user, "_public_demo_scope", None)


def utc(value):
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def close_demo_sessions(db, condition):
    ids = db.execute(
        update(PublicDemoSession)
        .where(PublicDemoSession.closed.is_(False), condition)
        .values(closed=True)
        .returning(PublicDemoSession.patient_id, PublicDemoSession.professional_id)
        .execution_options(synchronize_session=False)
    ).all()
    if ids:
        db.execute(update(User).where(User.id.in_([identity for pair in ids for identity in pair])).values(is_active=False))


def create_public_demo(db, role, idempotency_key):
    if not settings.PUBLIC_DEMO_MODE:
        raise HTTPException(403, "Public demo mode is disabled.")
    if db.get_bind().dialect.name == "postgresql":
        db.connection().exec_driver_sql("SELECT pg_advisory_xact_lock(417308391)")
    elif db.get_bind().dialect.name == "sqlite":
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    now = datetime.now(timezone.utc)
    close_demo_sessions(db, PublicDemoSession.expires_at <= now)
    # Derive the lookup ID so session IDs in JWTs and records cannot replay a start.
    identifier = uuid4().hex
    if idempotency_key is not None:
        if idempotency_key.version != 4:
            raise HTTPException(422, "Idempotency-Key must be a random UUIDv4.")
        message = b"public-demo-start:" + role.encode() + b":" + idempotency_key.bytes
        identifier = digest(settings.SECRET_KEY.encode(), message, "sha256")[:16].hex()
        existing = db.get(PublicDemoSession, identifier)
        if existing:
            if existing.closed or utc(existing.expires_at) <= now:
                db.commit()
                raise HTTPException(409, "Demo session ended. Start a new demo.")
            identity = db.get(User, existing.patient_id if role == "victim" else existing.professional_id)
            db.commit()
            return existing, identity
    total = db.scalar(select(func.count()).select_from(PublicDemoSession))
    active = db.scalar(select(func.count()).select_from(PublicDemoSession).where(PublicDemoSession.closed.is_(False)))
    if total >= 1000 or active >= 80:
        db.commit()
        raise HTTPException(429, "Public demo capacity is currently full.", headers={"Retry-After": "60"})
    patient = User(email=f"{identifier}-patient{PUBLIC_DEMO_DOMAIN}", username=f"DemoPatient-{identifier[:12]}",
                   full_name="Fictional Patient", role="victim", hashed_password="!", is_active=True)
    professional = User(email=f"{identifier}-professional{PUBLIC_DEMO_DOMAIN}", username=f"DemoReviewer-{identifier[:12]}",
                        full_name="Fictional Reviewer", role="investigator", hashed_password="!", is_active=True)
    db.add_all([patient, professional])
    db.flush()
    session = PublicDemoSession(id=identifier, patient_id=patient.id, professional_id=professional.id,
                                expires_at=now + DEMO_LIFETIME)
    case = Case(title="Synthetic follow-up history", description="Fictional training example", victim_id=patient.id,
                investigator_id=professional.id, patient_consent_granted=True, patient_consent_revoked=False,
                patient_consent_scope="approved_only", patient_consent_expires_at=session.expires_at, consent_version=1)
    db.add_all([session, case])
    db.flush()
    text = "I felt dizzy on Monday, I think. It eased by Wednesday."
    statement = Statement(case_id=case.id, victim_id=patient.id, original_text=text, version=1,
                          is_draft=False, status="approved")
    db.add(statement)
    db.flush()
    db.add_all([
        Reconstruction(case_id=case.id, statement_id=statement.id, reconstructed_statement=text,
                       preserved_uncertainties=["I think"], ai_source="demo", is_approved=True, approved_at=now),
        ConsentReceipt(case_id=case.id, patient_id=patient.id, actor_id=patient.id, version=1,
                       action="granted", consent_granted=True, consent_revoked=False,
                       scope="approved_only", expires_at=session.expires_at),
    ])
    identity = patient if role == "victim" else professional
    db.add(AuditLog(action="PUBLIC_DEMO_STARTED", target_type="User",
                    target_id=identity.id, user_id=identity.id))
    db.commit()
    return session, identity


def authenticate_demo(db, user, claims):
    session = db.get(PublicDemoSession, claims.get("public_demo")) if isinstance(claims.get("public_demo"), str) else None
    now = datetime.now(timezone.utc)
    if not settings.PUBLIC_DEMO_MODE or not session or session.closed or (user.role, user.id) not in (
        ("victim", session.patient_id), ("investigator", session.professional_id),
    ) or claims.get("role") != user.role:
        raise HTTPException(401, "Public demo session unavailable.")
    if utc(session.expires_at) <= now:
        close_demo_sessions(db, PublicDemoSession.id == session.id)
        db.commit()
        raise HTTPException(401, "Public demo session expired.")
    user._public_demo_scope = session
    return session


def charge_demo_write(db, session, simulation=False):
    clauses = [PublicDemoSession.id == session.id, PublicDemoSession.closed.is_(False),
               PublicDemoSession.expires_at > datetime.now(timezone.utc), PublicDemoSession.writes < DEMO_WRITES]
    values = {"writes": PublicDemoSession.writes + 1}
    if simulation:
        clauses.append(PublicDemoSession.simulations < DEMO_SIMULATIONS)
        values["simulations"] = PublicDemoSession.simulations + 1
    changed = db.execute(
        update(PublicDemoSession).where(*clauses).values(**values).execution_options(synchronize_session=False)
    ).rowcount
    db.commit()
    if changed != 1:
        raise HTTPException(429, "Public demo usage limit reached.")


def validate_demo_payload(user, payload):
    if demo_scope(user) and len(payload.model_dump_json().encode("utf-8")) > 16_384:
        raise HTTPException(413, "Public demo records are limited to 16 KiB.")
