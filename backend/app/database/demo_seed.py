"""Seed fictional, patient-reported examples for explicitly enabled local demos."""

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, Optional

from sqlalchemy.orm import Session

backend_dir = Path(__file__).resolve().parent.parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.core.config import settings
from app.core.security import hash_password
from app.database.session import SessionLocal, init_db
from app.models.case import Case
from app.models.consent_receipt import ConsentReceipt
from app.models.audit_log import AuditLog
from app.models.reconstruction import Reconstruction
from app.models.statement import Statement
from app.models.timeline import Event
from app.models.user import User


def _get_or_create_user(
    db: Session,
    *,
    email: str,
    username: str,
    full_name: str,
    password: str,
    role: str,
    created_at: datetime,
) -> User:
    user = db.query(User).filter(User.email == email).first()
    if user is None:
        user = User(
            email=email,
            username=username,
            full_name=full_name,
            hashed_password=hash_password(password),
            role=role,
            is_active=True,
            created_at=created_at,
        )
        db.add(user)
        db.flush()
    elif (
        user.username != username
        or user.full_name != full_name
        or user.role != role
        or not user.is_active
    ):
        raise RuntimeError(
            "Configured local demo identity conflicts with an existing account; "
            "use a fresh isolated database."
        )
    return user


def _get_or_create_case(
    db: Session,
    *,
    victim: User,
    investigator: Optional[User],
    title: str,
    description: str,
    status: str,
    consent_granted: bool,
    consent_revoked: bool,
    consent_scope: str,
    consent_expires_at: Optional[datetime],
    created_at: datetime,
) -> Case:
    case = (
        db.query(Case)
        .filter(Case.victim_id == victim.id, Case.title == title)
        .first()
    )
    if case is None:
        case = Case(
            title=title,
            description=description,
            status=status,
            victim_id=victim.id,
            investigator_id=investigator.id if investigator else None,
            patient_consent_granted=consent_granted,
            patient_consent_revoked=consent_revoked,
            patient_consent_scope=consent_scope,
            patient_consent_expires_at=consent_expires_at,
            consent_version=1 if consent_granted or consent_revoked else 0,
            created_at=created_at,
            updated_at=created_at,
        )
        db.add(case)
        db.flush()
    return case


def _get_or_create_statement(
    db: Session,
    *,
    case: Case,
    victim: User,
    original_text: str,
    is_draft: bool,
    status: str,
    created_at: datetime,
) -> Statement:
    statement = (
        db.query(Statement)
        .filter(
            Statement.case_id == case.id,
            Statement.is_draft == is_draft,
            Statement.version == 1,
        )
        .first()
    )
    if statement is None:
        statement = Statement(
            case_id=case.id,
            victim_id=victim.id,
            original_text=original_text,
            is_draft=is_draft,
            version=1,
            status=status,
            created_at=created_at,
            updated_at=created_at,
        )
        db.add(statement)
        db.flush()
    return statement


def _get_or_create_event(
    db: Session,
    *,
    case: Case,
    statement: Statement,
    description: str,
    patient_time_phrase: str,
    created_at: datetime,
) -> Event:
    event = (
        db.query(Event)
        .filter(Event.case_id == case.id, Event.source_id == statement.id)
        .first()
    )
    if event is None:
        event = Event(
            case_id=case.id,
            description=description,
            date_time_str=patient_time_phrase,
            time_precision="approximate",
            source_type="statement",
            source_id=statement.id,
            related_claim_ids=[],
            is_uncertain=True,
            created_at=created_at,
        )
        db.add(event)
        db.flush()
    return event


def seed_demo_data(db: Session) -> Dict[str, int]:
    """Idempotently add synthetic medical-history examples to a local demo database."""
    if not settings.LOCAL_DEMO_MODE:
        raise RuntimeError("Demo seeding is disabled; set LOCAL_DEMO_MODE=true for an isolated local demo.")
    if not settings.DEMO_VICTIM_PASSWORD or not settings.DEMO_INVESTIGATOR_PASSWORD:
        raise RuntimeError(
            "Set unique local-only passwords for both synthetic demo accounts before seeding."
        )

    now = datetime.now(timezone.utc)
    victim = _get_or_create_user(
        db,
        email=settings.DEMO_VICTIM_EMAIL,
        username=settings.DEMO_VICTIM_USERNAME,
        full_name=settings.DEMO_VICTIM_NAME,
        password=settings.DEMO_VICTIM_PASSWORD,
        role="victim",
        created_at=now - timedelta(days=14),
    )
    investigator = _get_or_create_user(
        db,
        email=settings.DEMO_INVESTIGATOR_EMAIL,
        username=settings.DEMO_INVESTIGATOR_USERNAME,
        full_name=settings.DEMO_INVESTIGATOR_NAME,
        password=settings.DEMO_INVESTIGATOR_PASSWORD,
        role="investigator",
        created_at=now - timedelta(days=30),
    )

    case_1 = _get_or_create_case(
        db,
        victim=victim,
        investigator=investigator,
        title="[Synthetic] Recurring headaches",
        description="Synthetic patient-reported history. Not a diagnosis or clinical record.",
        status="in_progress",
        consent_granted=True,
        consent_revoked=False,
        consent_scope="approved_only",
        consent_expires_at=now + timedelta(days=30),
        created_at=now - timedelta(days=12),
    )
    existing_consent_receipt = (
        db.query(ConsentReceipt.id)
        .filter(
            ConsentReceipt.case_id == case_1.id,
            ConsentReceipt.version == case_1.consent_version,
        )
        .first()
    )
    if (
        case_1.patient_consent_granted
        and not case_1.patient_consent_revoked
        and case_1.patient_consent_scope == "approved_only"
        and case_1.consent_version > 0
        and not existing_consent_receipt
    ):
        db.add(
            ConsentReceipt(
                case_id=case_1.id,
                patient_id=victim.id,
                actor_id=victim.id,
                version=case_1.consent_version,
                action="granted",
                consent_granted=True,
                consent_revoked=False,
                scope="approved_only",
                expires_at=case_1.patient_consent_expires_at,
            )
        )
        db.add(
            AuditLog(
                user_id=victim.id,
                action="CONSENT_GRANTED",
                target_type="Case",
                target_id=case_1.id,
                details=f"Synthetic demo consent version {case_1.consent_version}; scope=approved_only.",
            )
        )
    statement_1 = _get_or_create_statement(
        db,
        case=case_1,
        victim=victim,
        original_text=(
            "Some headaches come and go. I think they started around the beginning of last winter, "
            "but I'm not sure if it was before or after the cold I had. I took a pill a family member "
            "gave me once; I don't know its name or strength. I haven't talked to a clinician about "
            "the headaches."
        ),
        is_draft=False,
        status="approved",
        created_at=now - timedelta(days=11),
    )
    reconstruction = (
        db.query(Reconstruction)
        .filter(Reconstruction.statement_id == statement_1.id)
        .first()
    )
    if reconstruction is None:
        reconstruction = Reconstruction(
            statement_id=statement_1.id,
            case_id=case_1.id,
            reconstructed_statement=(
                "The patient reports recurring headaches that may have started around the beginning "
                "of last winter. They are unsure whether this was before or after a cold. They report "
                "taking a pill given by a family member once; its name and strength are unknown. They "
                "have not talked to a clinician about the headaches."
            ),
            unclear_portions=[
                "The onset is approximate and its timing relative to the cold is uncertain.",
                "The patient does not know the pill's name or strength.",
            ],
            missing_information=[
                "No precise onset date was provided.",
                "The medication name and strength are unknown to the patient.",
            ],
            preserved_uncertainties=[
                "The patient said the headaches started 'around the beginning of last winter'.",
                "The patient is unsure whether onset was before or after a cold.",
            ],
            ai_source="demo",
            requires_victim_review=False,
            is_approved=True,
            victim_feedback=(
                "Synthetic patient reviewed this demo reconstruction. Approval is not clinical verification."
            ),
            approved_at=now - timedelta(days=9),
            created_at=now - timedelta(days=10),
            updated_at=now - timedelta(days=9),
        )
        db.add(reconstruction)
        db.flush()
    _get_or_create_event(
        db,
        case=case_1,
        statement=statement_1,
        description=(
            "Patient reports recurring headaches with an uncertain onset and an unknown "
            "over-the-counter pill name."
        ),
        patient_time_phrase="around the beginning of last winter; before or after a cold is uncertain",
        created_at=now - timedelta(days=11),
    )

    case_2 = _get_or_create_case(
        db,
        victim=victim,
        investigator=None,
        title="[Synthetic] Intermittent skin irritation — private draft",
        description="Synthetic private draft history. Sharing is disabled.",
        status="in_progress",
        consent_granted=False,
        consent_revoked=False,
        consent_scope="none",
        consent_expires_at=None,
        created_at=now - timedelta(days=6),
    )
    statement_2 = _get_or_create_statement(
        db,
        case=case_2,
        victim=victim,
        original_text=(
            "A patch of irritated skin comes and goes. I think it began near the end of summer, "
            "though I might be mixing it up with last year. I put some cream or ointment on it, "
            "but I don't remember which one or when. I haven't been to a clinician for it."
        ),
        is_draft=True,
        status="draft",
        created_at=now - timedelta(days=5),
    )
    _get_or_create_event(
        db,
        case=case_2,
        statement=statement_2,
        description="Private draft: patient reports intermittent skin irritation and uncertain timing.",
        patient_time_phrase="possibly near the end of summer; year is uncertain",
        created_at=now - timedelta(days=5),
    )

    case_3 = _get_or_create_case(
        db,
        victim=victim,
        investigator=investigator,
        title="[Synthetic] Fatigue and an unknown tablet",
        description="Synthetic submitted patient-reported history. Sharing consent is revoked.",
        status="review",
        consent_granted=False,
        consent_revoked=True,
        consent_scope="none",
        consent_expires_at=None,
        created_at=now - timedelta(days=3),
    )
    revoked_receipt = (
        db.query(ConsentReceipt.id)
        .filter(
            ConsentReceipt.case_id == case_3.id,
            ConsentReceipt.version == case_3.consent_version,
        )
        .first()
    )
    if case_3.patient_consent_revoked and case_3.consent_version > 0 and not revoked_receipt:
        db.add(
            ConsentReceipt(
                case_id=case_3.id,
                patient_id=victim.id,
                actor_id=victim.id,
                version=case_3.consent_version,
                action="revoked",
                consent_granted=False,
                consent_revoked=True,
                scope="none",
                expires_at=None,
            )
        )
        db.add(
            AuditLog(
                user_id=victim.id,
                action="CONSENT_REVOKED",
                target_type="Case",
                target_id=case_3.id,
                details=f"Synthetic demo consent version {case_3.consent_version} revoked.",
            )
        )
    statement_3 = _get_or_create_statement(
        db,
        case=case_3,
        victim=victim,
        original_text=(
            "I've felt more tired than usual for maybe two or three weeks. I can't remember whether "
            "it started before or after my sleep schedule changed. I took one of my tablets again, "
            "but I can't remember its name or dose. I haven't spoken to a clinician about it."
        ),
        is_draft=False,
        status="submitted",
        created_at=now - timedelta(days=2),
    )
    _get_or_create_event(
        db,
        case=case_3,
        statement=statement_3,
        description=(
            "Patient reports feeling more tired than usual; onset relative to a sleep-schedule "
            "change is uncertain."
        ),
        patient_time_phrase="maybe two or three weeks ago",
        created_at=now - timedelta(days=2),
    )

    db.commit()
    return {
        "victim_id": victim.id,
        "investigator_id": investigator.id,
        "case_1_id": case_1.id,
        "case_2_id": case_2.id,
        "case_3_id": case_3.id,
        "statement_submitted_id": statement_1.id,
        "statement_draft_id": statement_2.id,
        "statement_unreviewed_id": statement_3.id,
        "reconstruction_id": reconstruction.id,
    }


def main() -> None:
    """CLI runner: python -m app.database.demo_seed (local demo mode only)."""
    import argparse

    parser = argparse.ArgumentParser(description="Seed fictional medical histories in isolated local SQLite storage.")
    parser.add_argument("--confirm-isolated", action="store_true", required=True)
    parser.parse_args()
    if settings.is_production or not settings.LOCAL_DEMO_MODE:
        raise SystemExit("Enable local demo mode only for an isolated SQLite database.")

    init_db()
    db = SessionLocal()
    try:
        results = seed_demo_data(db)
        print("Synthetic local medical demo seeded.")
        print(f"  Patient account: {settings.DEMO_VICTIM_EMAIL} ({settings.DEMO_VICTIM_USERNAME})")
        print(f"  Professional account: {settings.DEMO_INVESTIGATOR_EMAIL}")
        print(
            "  Patient histories: "
            f"{results['case_1_id']}, {results['case_2_id']}, {results['case_3_id']}"
        )
        print("  Login using the Patient/Professional Portal demo buttons; no password is printed.")
        print("  Synthetic narratives are examples only and are not clinical records.")
    except Exception as exc:
        db.rollback()
        print(f"Demo seeding failed ({type(exc).__name__}).", file=sys.stderr)
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
