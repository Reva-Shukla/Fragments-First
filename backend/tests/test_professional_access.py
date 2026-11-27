from datetime import datetime, timezone, timedelta
import uuid

import pytest

from app.core.security import create_access_token, hash_password
from app.database.session import SessionLocal, init_db
from app.models.case import Case
from app.models.claim import Claim
from app.models.consent_receipt import ConsentReceipt
from app.models.evidence import Evidence
from app.models.report import Report
from app.models.reconstruction import Reconstruction
from app.models.timeline import Event
from app.models.user import User


@pytest.fixture(scope="module")
def second_investigator_headers():
    db = SessionLocal()
    try:
        inv2 = db.query(User).filter(User.email == "investigator_second@example.com").first()
        if not inv2:
            inv2 = User(
                email="investigator_second@example.com",
                username="reviewer_second",
                full_name="Second Synthetic Reviewer",
                hashed_password=hash_password("Password123!"),
                role="investigator",
                is_active=True,
            )
            db.add(inv2)
            db.commit()
            db.refresh(inv2)
        token = create_access_token(data={"sub": inv2.email, "role": inv2.role, "id": inv2.id})
        return {"Authorization": f"Bearer {token}"}
    finally:
        db.close()


@pytest.fixture(scope="module")
def admin_headers():
    db = SessionLocal()
    try:
        admin = db.query(User).filter(User.email == "privacy_admin@example.com").first()
        if not admin:
            admin = User(
                email="privacy_admin@example.com",
                username="privacy_admin",
                full_name="Synthetic Administrator",
                hashed_password=hash_password("Password123!"),
                role="admin",
                is_active=True,
            )
            db.add(admin)
            db.commit()
            db.refresh(admin)
        token = create_access_token(data={"sub": admin.email, "role": admin.role, "id": admin.id})
        return {"Authorization": f"Bearer {token}"}
    finally:
        db.close()


def _create_history(client, patient_headers, professional_id, *, approved=True, title=None):
    response = client.post(
        "/api/cases",
        json={"title": title or f"Privacy Test {uuid.uuid4().hex[:8]}"},
        headers=patient_headers,
    )
    assert response.status_code == 201, response.text
    case = response.json()
    case_id = case["id"]

    assigned = client.put(
        f"/api/cases/{case_id}/assign",
        json={"investigator_id": professional_id},
        headers=patient_headers,
    )
    assert assigned.status_code == 200, assigned.text

    consent = client.put(
        f"/api/cases/{case_id}/consent",
        json={
            "patient_consent_granted": True,
            "patient_consent_revoked": False,
            "patient_consent_scope": "approved_only",
        },
        headers=patient_headers,
    )
    assert consent.status_code == 200, consent.text

    statement_response = client.post(
        "/api/statements",
        json={
            "case_id": case_id,
            "original_text": f"Synthetic patient narrative {uuid.uuid4().hex}",
            "is_draft": False,
        },
        headers=patient_headers,
    )
    assert statement_response.status_code == 201, statement_response.text
    statement = statement_response.json()

    reconstruction_response = client.post(
        "/api/reconstruction/submit",
        json={"statement_id": statement["id"]},
        headers=patient_headers,
    )
    assert reconstruction_response.status_code == 201, reconstruction_response.text
    reconstruction = reconstruction_response.json()

    if approved:
        approval = client.post(
            f"/api/reconstruction/{reconstruction['id']}/approve",
            json={"is_approved": True, "feedback": "Reviewed by synthetic patient."},
            headers=patient_headers,
        )
        assert approval.status_code == 200, approval.text

    return case_id, statement["id"], reconstruction["id"]


def test_professional_requires_assignment_consent_and_approved_versions(
    client, victim_headers, investigator_headers, investigator_id, second_investigator_headers
):
    case_id, statement_id, reconstruction_id = _create_history(
        client, victim_headers, investigator_id, approved=False
    )

    assert client.get(f"/api/cases/{case_id}", headers=second_investigator_headers).status_code == 403
    assert client.get(f"/api/cases/{case_id}", headers=investigator_headers).status_code == 403

    # An unapproved reconstruction cannot be fetched directly or through nested statement output.
    direct_reconstruction = client.get(
        f"/api/reconstruction/{reconstruction_id}", headers=investigator_headers
    )
    assert direct_reconstruction.status_code == 403

    approval = client.post(
        f"/api/reconstruction/{reconstruction_id}/approve",
        json={"is_approved": True, "feedback": "Patient reviewed."},
        headers=victim_headers,
    )
    assert approval.status_code == 200
    assert client.get(f"/api/cases/{case_id}", headers=investigator_headers).status_code == 200

    unapproved_revision = client.post(
        "/api/reconstruction/submit",
        json={"statement_id": statement_id},
        headers=victim_headers,
    )
    assert unapproved_revision.status_code == 201
    revision_id = unapproved_revision.json()["id"]
    assert unapproved_revision.json()["is_approved"] is False
    assert client.get(f"/api/reconstruction/{revision_id}", headers=investigator_headers).status_code == 403

    statement = client.get(f"/api/statements/{statement_id}", headers=investigator_headers)
    assert statement.status_code == 200
    assert all(item["is_approved"] for item in statement.json()["reconstructions"])
    visible = client.get(f"/api/reconstruction/case/{case_id}", headers=investigator_headers)
    assert visible.status_code == 200
    assert all(item["is_approved"] for item in visible.json())


def test_patient_only_consent_approval_and_revision_actions(
    client, victim_headers, investigator_headers, investigator_id, admin_headers
):
    case_id, _, reconstruction_id = _create_history(
        client, victim_headers, investigator_id, approved=True
    )

    for headers in (investigator_headers, admin_headers):
        assert client.put(
            f"/api/cases/{case_id}/consent",
            json={"patient_consent_granted": True, "patient_consent_scope": "approved_only"},
            headers=headers,
        ).status_code == 403
        assert client.post(
            f"/api/reconstruction/{reconstruction_id}/approve",
            json={"is_approved": True},
            headers=headers,
        ).status_code == 403
        assert client.post(
            f"/api/reconstruction/{reconstruction_id}/correct",
            json={"correction_notes": "Change the synthetic narrative."},
            headers=headers,
        ).status_code == 403

    corrected = client.post(
        f"/api/reconstruction/{reconstruction_id}/correct",
        json={"correction_notes": "Clarify the approximate timing."},
        headers=victim_headers,
    )
    assert corrected.status_code == 200
    corrected_id = corrected.json()["id"]
    assert corrected.json()["is_approved"] is False
    assert client.get(f"/api/reconstruction/{corrected_id}", headers=investigator_headers).status_code == 403
    assert client.get(f"/api/reconstruction/{reconstruction_id}", headers=investigator_headers).status_code == 200

    receipts = client.get(f"/api/cases/{case_id}/consent/receipts", headers=victim_headers)
    assert receipts.status_code == 200
    assert receipts.json()[0]["version"] == 1
    assert receipts.json()[0]["action"] == "granted"

    revoked = client.put(
        f"/api/cases/{case_id}/consent",
        json={"patient_consent_granted": False, "patient_consent_revoked": True},
        headers=victim_headers,
    )
    assert revoked.status_code == 200
    assert revoked.json()["consent_version"] == 2
    assert client.get(f"/api/cases/{case_id}", headers=investigator_headers).status_code == 403
    receipts = client.get(f"/api/cases/{case_id}/consent/receipts", headers=victim_headers)
    assert [item["action"] for item in receipts.json()][:2] == ["revoked", "granted"]


def test_expired_consent_is_denied_and_recorded(client, victim_headers, investigator_headers, investigator_id):
    case_id, _, _ = _create_history(client, victim_headers, investigator_id, approved=True)
    db = SessionLocal()
    try:
        case = db.query(Case).filter(Case.id == case_id).first()
        case.patient_consent_expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
    finally:
        db.close()

    response = client.get(f"/api/cases/{case_id}", headers=investigator_headers)
    assert response.status_code == 403
    db = SessionLocal()
    try:
        receipt = db.query(ConsentReceipt).filter(
            ConsentReceipt.case_id == case_id,
            ConsentReceipt.action == "expired",
        ).first()
        assert receipt is not None
        assert receipt.version == 1
    finally:
        db.close()


def test_admin_cross_patient_and_privilege_escalation_denied(
    client, victim_headers, investigator_headers, investigator_id, admin_headers
):
    case_id, _, reconstruction_id = _create_history(
        client, victim_headers, investigator_id, approved=True
    )

    assert client.get(f"/api/cases/{case_id}", headers=admin_headers).status_code == 403
    assert client.get(f"/api/statements/case/{case_id}", headers=admin_headers).status_code == 403
    assert client.get(f"/api/cases/{case_id}/consent/receipts", headers=admin_headers).status_code == 403

    # Admin and professionals cannot set patient-controlled fields through case updates.
    for headers in (investigator_headers, admin_headers):
        assert client.put(
            f"/api/cases/{case_id}",
            json={"status": "closed", "investigator_id": investigator_id},
            headers=headers,
        ).status_code == 422
        assert client.put(
            f"/api/cases/{case_id}/assign",
            json={"investigator_id": investigator_id},
            headers=headers,
        ).status_code == 403

    assert client.post(
        "/api/cases",
        json={"title": "Arbitrary Patient Record", "victim_id": 1, "investigator_id": investigator_id},
        headers=investigator_headers,
    ).status_code == 422

    registered = client.post(
        "/api/auth/register",
        json={
            "email": f"attempted_admin_{uuid.uuid4().hex[:8]}@example.com",
            "full_name": "Registration Role Test",
            "password": "SecurePassword123!",
            "role": "admin",
        },
    )
    assert registered.status_code == 201
    assert registered.json()["user"]["role"] == "victim"

    other_patient = client.post(
        "/api/auth/register",
        json={
            "email": f"other_patient_{uuid.uuid4().hex[:8]}@example.com",
            "full_name": "Other Synthetic Patient",
            "password": "SecurePassword123!",
        },
    )
    other_headers = {"Authorization": f"Bearer {other_patient.json()['access_token']}"}
    assert client.get(f"/api/cases/{case_id}", headers=other_headers).status_code == 403
    assert client.get(f"/api/reconstruction/{reconstruction_id}", headers=other_headers).status_code == 403


def test_unprovenanced_derived_records_are_not_shared(client, victim_headers, investigator_headers, investigator_id):
    case_id, statement_id, reconstruction_id = _create_history(
        client, victim_headers, investigator_id, approved=True
    )
    db = SessionLocal()
    try:
        patient = db.query(User).filter(User.email == "victim_test@example.com").first()
        unapproved_reconstruction = Reconstruction(
            statement_id=statement_id,
            case_id=case_id,
            reconstructed_statement="private synthetic revision",
            is_approved=False,
            requires_victim_review=True,
            ai_source="demo",
        )
        db.add(unapproved_reconstruction)
        db.flush()
        private_claim = Claim(
            statement_id=statement_id,
            case_id=case_id,
            reconstruction_id=unapproved_reconstruction.id,
            claim_text="private claim",
            original_excerpt="private excerpt",
        )
        approved_claim = Claim(
            statement_id=statement_id,
            case_id=case_id,
            reconstruction_id=reconstruction_id,
            claim_text="approved claim",
            original_excerpt="approved excerpt",
        )
        evidence = Evidence(
            case_id=case_id,
            uploaded_by=patient.id,
            title="private supporting document",
            filename="private.txt",
            original_filename="private.txt",
            file_type="txt",
            file_path="private.txt",
            file_size=10,
            extracted_text="private evidence text",
        )
        report = Report(
            case_id=case_id,
            generated_by=patient.id,
            report_type="synthetic",
            title="private report",
            file_path="missing-report.pdf",
        )
        db.add_all([private_claim, approved_claim, evidence, report])
        db.flush()
        hidden_event = Event(
            case_id=case_id,
            description="private timeline event",
            source_type="claim",
            source_id=private_claim.id,
            related_claim_ids=[private_claim.id],
            is_uncertain=True,
        )
        db.add(hidden_event)
        db.commit()
        private_claim_id = private_claim.id
        evidence_id = evidence.id
        report_id = report.id
    finally:
        db.close()

    claims = client.get(f"/api/claims/case/{case_id}", headers=investigator_headers)
    assert claims.status_code == 200
    assert all(claim["reconstruction_id"] == reconstruction_id for claim in claims.json()["claims"])
    assert client.get(f"/api/claims/{private_claim_id}", headers=investigator_headers).status_code == 403
    assert client.get(f"/api/evidence/{evidence_id}", headers=investigator_headers).status_code == 403
    assert client.get(f"/api/evidence/{evidence_id}/download", headers=investigator_headers).status_code == 403
    assert client.get(f"/api/reports/case/{case_id}", headers=investigator_headers).status_code == 403
    assert client.get(f"/api/reports/{report_id}/download", headers=investigator_headers).status_code == 403

    timeline = client.get(f"/api/timeline/case/{case_id}", headers=investigator_headers)
    assert timeline.status_code == 200
    assert all(event["description"] != "private timeline event" for event in timeline.json()["events"])

    stats = client.get("/api/cases/dashboard/stats", headers=investigator_headers)
    assert stats.status_code == 200
    assert stats.json()["supporting_records_count"] is None
    assert stats.json()["evidence_by_type"] == []

    access_logs = client.get(f"/api/audit-logs?case_id={case_id}", headers=investigator_headers)
    assert access_logs.status_code == 200
    assert any(log["action"] == "DATA_ACCESS_ALLOWED" for log in access_logs.json())
    assert all(
        "synthetic patient narrative" not in (log["details"] or "").lower()
        for log in access_logs.json()
    )


def test_public_consent_and_registration_inputs_cannot_grant_privileges(
    client, victim_headers, investigator_headers, investigator_id
):
    bad_create = client.post(
        "/api/cases",
        json={
            "title": "Cannot Pregrant",
            "patient_consent_granted": True,
            "patient_consent_scope": "approved_only",
            "investigator_id": investigator_id,
        },
        headers=victim_headers,
    )
    assert bad_create.status_code == 422

    case_response = client.post(
        "/api/cases",
        json={"title": "Explicit Consent Required"},
        headers=victim_headers,
    )
    case_id = case_response.json()["id"]
    assert case_response.json()["patient_consent_granted"] is False
    assert case_response.json()["patient_consent_scope"] == "none"

    invalid_scope = client.put(
        f"/api/cases/{case_id}/consent",
        json={"patient_consent_granted": True, "patient_consent_scope": "all_submitted"},
        headers=victim_headers,
    )
    assert invalid_scope.status_code == 422
    assert client.get(f"/api/cases/{case_id}", headers=investigator_headers).status_code == 403


def test_demo_accounts_cannot_be_cross_assigned(
    client, victim_headers, investigator_id, monkeypatch
):
    from app.core.config import settings

    demo_patient_email = "isolated-demo-patient@example.com"
    demo_professional_email = "isolated-demo-professional@example.com"
    monkeypatch.setattr(settings, "DEMO_VICTIM_EMAIL", demo_patient_email)
    monkeypatch.setattr(settings, "DEMO_INVESTIGATOR_EMAIL", demo_professional_email)

    db = SessionLocal()
    try:
        demo_patient = User(
            email=demo_patient_email,
            username="isolated_demo_patient",
            full_name="Synthetic Demo Patient",
            hashed_password=hash_password("Password123!"),
            role="victim",
            is_active=True,
        )
        demo_professional = User(
            email=demo_professional_email,
            username="isolated_demo_professional",
            full_name="Synthetic Demo Professional",
            hashed_password=hash_password("Password123!"),
            role="investigator",
            is_active=True,
        )
        db.add_all([demo_patient, demo_professional])
        db.commit()
        db.refresh(demo_patient)
        db.refresh(demo_professional)
        demo_patient_headers = {
            "Authorization": "Bearer " + create_access_token(
                data={"sub": demo_patient.email, "role": demo_patient.role, "id": demo_patient.id}
            )
        }
    finally:
        db.close()

    real_case = client.post(
        "/api/cases",
        json={"title": "Synthetic real-account history"},
        headers=victim_headers,
    )
    assert real_case.status_code == 201
    cross_assignment = client.put(
        f"/api/cases/{real_case.json()['id']}/assign",
        json={"investigator_id": demo_professional.id},
        headers=victim_headers,
    )
    assert cross_assignment.status_code == 404

    demo_case = client.post(
        "/api/cases",
        json={"title": "Synthetic demo history"},
        headers=demo_patient_headers,
    )
    assert demo_case.status_code == 201
    cross_assignment = client.put(
        f"/api/cases/{demo_case.json()['id']}/assign",
        json={"investigator_id": investigator_id},
        headers=demo_patient_headers,
    )
    assert cross_assignment.status_code == 404
    demo_assignment = client.put(
        f"/api/cases/{demo_case.json()['id']}/assign",
        json={"investigator_id": demo_professional.id},
        headers=demo_patient_headers,
    )
    assert demo_assignment.status_code == 200


def test_reconstruction_with_mismatched_case_provenance_is_denied(
    client, victim_headers, investigator_headers, investigator_id
):
    case_id, _, reconstruction_id = _create_history(
        client, victim_headers, investigator_id, approved=True
    )
    other_case = client.post(
        "/api/cases",
        json={"title": "Separate synthetic history"},
        headers=victim_headers,
    )
    assert other_case.status_code == 201

    db = SessionLocal()
    try:
        reconstruction = db.query(Reconstruction).filter(
            Reconstruction.id == reconstruction_id
        ).first()
        reconstruction.case_id = other_case.json()["id"]
        db.commit()
    finally:
        db.close()

    for headers in (victim_headers, investigator_headers):
        response = client.get(
            f"/api/reconstruction/{reconstruction_id}",
            headers=headers,
        )
        assert response.status_code == 403
    assert client.get(f"/api/reconstruction/case/{case_id}", headers=investigator_headers).status_code == 403


def test_legacy_broad_sharing_migrates_to_private(client, victim_headers, investigator_headers, investigator_id):
    case_id, _, _ = _create_history(client, victim_headers, investigator_id, approved=True)
    db = SessionLocal()
    try:
        case = db.query(Case).filter(Case.id == case_id).first()
        case.patient_consent_scope = "all_submitted"
        db.commit()
    finally:
        db.close()

    init_db()
    db = SessionLocal()
    try:
        case = db.query(Case).filter(Case.id == case_id).first()
        assert case.patient_consent_granted is False
        assert case.patient_consent_scope == "none"
        assert db.query(ConsentReceipt).filter(
            ConsentReceipt.case_id == case_id,
            ConsentReceipt.action == "legacy_restricted",
        ).count() == 1
    finally:
        db.close()
    assert client.get(f"/api/cases/{case_id}", headers=investigator_headers).status_code == 403
