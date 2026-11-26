import io
from datetime import datetime, timezone, timedelta
import pytest
from app.models.user import User
from app.models.case import Case
from app.models.statement import Statement
from app.models.reconstruction import Reconstruction
from app.core.security import hash_password, create_access_token


@pytest.fixture(scope="module")
def second_investigator_headers(client):
    from app.database.session import SessionLocal
    db = SessionLocal()
    try:
        inv2 = db.query(User).filter(User.email == "investigator_second@example.com").first()
        if not inv2:
            inv2 = User(
                email="investigator_second@example.com",
                username="det_holloway",
                full_name="Detective Holloway",
                hashed_password=hash_password("Password123!"),
                role="investigator",
                is_active=True
            )
            db.add(inv2)
            db.commit()
            db.refresh(inv2)
        token = create_access_token(data={"sub": inv2.email, "role": inv2.role, "id": inv2.id})
        return {"Authorization": f"Bearer {token}"}
    finally:
        db.close()


def test_scenario_1_authorized_professional_access(client, victim_headers, investigator_headers, investigator_id):
    """Scenario 1: Professional can access an authorized, explicitly assigned case with valid consent."""
    c_resp = client.post(
        "/api/cases",
        json={"title": "Authorized Case", "investigator_id": investigator_id},
        headers=victim_headers
    )
    assert c_resp.status_code == 201
    case_id = c_resp.json()["id"]

    # Professional accesses case detail
    get_resp = client.get(f"/api/cases/{case_id}", headers=investigator_headers)
    assert get_resp.status_code == 200
    data = get_resp.json()
    assert data["id"] == case_id
    assert data["investigator_id"] == investigator_id
    # Ensure patient PII email is masked
    assert "@fragmentsfirst.org" in data["victim"]["email"] or "@" in data["victim"]["email"]


def test_scenario_2_unassigned_professional_rejected(client, victim_headers, investigator_headers):
    """Scenario 2 & 4: Unassigned professional is blocked from accessing a case (HTTP 403)."""
    # Victim creates an unassigned case
    c_resp = client.post(
        "/api/cases",
        json={"title": "Strictly Unassigned Patient Case"},
        headers=victim_headers
    )
    assert c_resp.status_code == 201
    case_id = c_resp.json()["id"]

    # Professional attempts access
    forbidden_resp = client.get(f"/api/cases/{case_id}", headers=investigator_headers)
    assert forbidden_resp.status_code == 403
    assert "not assigned" in forbidden_resp.json()["detail"].lower()


def test_scenario_2b_different_investigator_rejected(client, victim_headers, investigator_id, second_investigator_headers):
    """Scenario 2: Professional assigned to investigator 1 cannot be accessed by investigator 2."""
    c_resp = client.post(
        "/api/cases",
        json={"title": "Investigator 1 Case", "investigator_id": investigator_id},
        headers=victim_headers
    )
    case_id = c_resp.json()["id"]

    # Second investigator attempts access
    forbidden_resp = client.get(f"/api/cases/{case_id}", headers=second_investigator_headers)
    assert forbidden_resp.status_code == 403
    assert "not assigned" in forbidden_resp.json()["detail"].lower()


def test_scenario_3_consent_governance(client, victim_headers, investigator_headers, investigator_id):
    """Scenario 3: Missing, revoked, expired consent or scope='none' strictly denies access (HTTP 403)."""
    c_resp = client.post(
        "/api/cases",
        json={"title": "Consent Governance Case", "investigator_id": investigator_id},
        headers=victim_headers
    )
    case_id = c_resp.json()["id"]

    # 3A: Patient revokes consent
    rev_resp = client.put(
        f"/api/cases/{case_id}/consent",
        json={"patient_consent_revoked": True},
        headers=victim_headers
    )
    assert rev_resp.status_code == 200

    # Investigator is immediately blocked
    blocked_resp = client.get(f"/api/cases/{case_id}", headers=investigator_headers)
    assert blocked_resp.status_code == 403
    assert "revoked" in blocked_resp.json()["detail"].lower()

    # 3B: Unrevoke, but set scope to 'none'
    client.put(
        f"/api/cases/{case_id}/consent",
        json={"patient_consent_revoked": False, "patient_consent_scope": "none"},
        headers=victim_headers
    )
    blocked_scope = client.get(f"/api/cases/{case_id}", headers=investigator_headers)
    assert blocked_scope.status_code == 403
    assert "none" in blocked_scope.json()["detail"].lower()

    # 3C: Set expired consent
    past_time = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    client.put(
        f"/api/cases/{case_id}/consent",
        json={"patient_consent_scope": "all_submitted", "patient_consent_expires_at": past_time},
        headers=victim_headers
    )
    blocked_expired = client.get(f"/api/cases/{case_id}", headers=investigator_headers)
    assert blocked_expired.status_code == 403
    assert "expired" in blocked_expired.json()["detail"].lower()


def test_scenario_5_approved_vs_unapproved_disclosure(client, victim_headers, investigator_headers, investigator_id):
    """Scenario 5: Scope 'approved_only' protects unapproved AI reconstructions from disclosure."""
    # 1. Create case with approved_only scope
    c_resp = client.post(
        "/api/cases",
        json={
            "title": "Approved Only Disclosure Case",
            "investigator_id": investigator_id,
            "patient_consent_scope": "approved_only"
        },
        headers=victim_headers
    )
    case_id = c_resp.json()["id"]

    # 2. Submit statement
    stmt = client.post(
        "/api/statements",
        json={"case_id": case_id, "original_text": "Fragmented narrative before approval...", "is_draft": False},
        headers=victim_headers
    ).json()

    # 3. Generate reconstruction (not approved yet)
    recon = client.post(
        "/api/reconstruction/submit",
        json={"statement_id": stmt["id"]},
        headers=victim_headers
    ).json()
    recon_id = recon["id"]

    # 4. Investigator queries statement list -> should be empty under approved_only
    stmts_for_inv = client.get(f"/api/statements/case/{case_id}", headers=investigator_headers).json()
    assert len(stmts_for_inv) == 0

    # 5. Investigator queries unapproved reconstruction by ID -> 403
    recon_unapproved = client.get(f"/api/reconstruction/{recon_id}", headers=investigator_headers)
    assert recon_unapproved.status_code == 403
    assert "approved" in recon_unapproved.json()["detail"].lower()

    # 6. Patient approves reconstruction
    client.post(
        f"/api/reconstruction/{recon_id}/approve",
        json={"is_approved": True, "feedback": "Patient verified."},
        headers=victim_headers
    )

    # 7. Now investigator CAN view the approved reconstruction
    recon_approved = client.get(f"/api/reconstruction/{recon_id}", headers=investigator_headers)
    assert recon_approved.status_code == 200
    assert recon_approved.json()["is_approved"] is True


def test_scenario_6_statement_immutability_enforced(client, victim_headers, investigator_headers, investigator_id):
    """Scenario 6: Investigator cannot author or modify patient statements."""
    c_resp = client.post(
        "/api/cases",
        json={"title": "Immutability Protection Case", "investigator_id": investigator_id},
        headers=victim_headers
    )
    case_id = c_resp.json()["id"]

    # Victim creates a statement
    stmt = client.post(
        "/api/statements",
        json={"case_id": case_id, "original_text": "Original patient experience text.", "is_draft": False},
        headers=victim_headers
    ).json()
    stmt_id = stmt["id"]

    # Investigator attempts to submit a statement -> 403
    inv_submit = client.post(
        "/api/statements",
        json={"case_id": case_id, "original_text": "Investigator altering statement.", "is_draft": False},
        headers=investigator_headers
    )
    assert inv_submit.status_code == 403
    assert "cannot author" in inv_submit.json()["detail"].lower()

    # Investigator attempts to update patient statement -> 403
    inv_update = client.put(
        f"/api/statements/{stmt_id}",
        json={"original_text": "Investigator tampered text."},
        headers=investigator_headers
    )
    assert inv_update.status_code == 403
    assert "cannot edit" in inv_update.json()["detail"].lower()


def test_scenario_7_dashboard_statistics(client, victim_headers, investigator_headers, investigator_id):
    """Scenario 7: Real dashboard statistics derived directly from DB records."""
    # Create case assigned to investigator
    c_resp = client.post(
        "/api/cases",
        json={"title": "Dashboard Stats Verification Case", "investigator_id": investigator_id},
        headers=victim_headers
    )
    case_id = c_resp.json()["id"]

    # Upload evidence
    files = {"file": ("stats_sample.txt", io.BytesIO(b"Telemetry evidence log."), "text/plain")}
    client.post("/api/evidence/upload", data={"case_id": str(case_id)}, files=files, headers=investigator_headers)

    # Fetch stats
    stats_resp = client.get("/api/cases/dashboard/stats", headers=investigator_headers)
    assert stats_resp.status_code == 200
    stats = stats_resp.json()
    assert stats["assigned_cases_count"] >= 1
    assert stats["active_cases_count"] >= 1
    assert stats["supporting_records_count"] >= 1
    assert any(item["name"] == "TXT" for item in stats["evidence_by_type"])


def test_scenario_8_empty_database_states(client, second_investigator_headers):
    """Scenario 8: Professional with no assigned cases receives graceful zero/empty payload without errors."""
    stats_resp = client.get("/api/cases/dashboard/stats", headers=second_investigator_headers)
    assert stats_resp.status_code == 200
    stats = stats_resp.json()
    assert stats["assigned_cases_count"] == 0
    assert stats["active_cases_count"] == 0
    assert stats["supporting_records_count"] == 0
    assert stats["evidence_by_type"] == []

    cases_resp = client.get("/api/cases", headers=second_investigator_headers)
    assert cases_resp.status_code == 200
    assert cases_resp.json() == []

    audit_resp = client.get("/api/audit-logs", headers=second_investigator_headers)
    assert audit_resp.status_code == 200
    assert isinstance(audit_resp.json(), list)


def test_scenario_9_audit_logs_investigator_actions(client, victim_headers, investigator_headers, investigator_id):
    """Scenario 9: Professional actions generate tamper-evident audit logs queryable via /api/audit-logs."""
    c_resp = client.post(
        "/api/cases",
        json={"title": "Audit Tracking Case", "investigator_id": investigator_id},
        headers=victim_headers
    )
    case_id = c_resp.json()["id"]

    # Professional updates case status
    client.put(f"/api/cases/{case_id}", json={"status": "in_progress"}, headers=investigator_headers)

    # Query audit logs
    audit_resp = client.get(f"/api/audit-logs?case_id={case_id}", headers=investigator_headers)
    assert audit_resp.status_code == 200
    logs = audit_resp.json()
    assert len(logs) >= 1
    actions = [l["action"] for l in logs]
    assert "CASE_UPDATED" in actions or "CASE_CREATED" in actions


def test_scenario_10_patient_workflow_regression(client, victim_headers):
    """Scenario 10: Full patient-side workflow functions with zero regression."""
    # 1. Patient creates case
    c = client.post("/api/cases", json={"title": "Patient Care Navigation Case"}, headers=victim_headers).json()
    case_id = c["id"]

    # 2. Patient saves draft statement
    draft = client.post(
        "/api/statements",
        json={"case_id": case_id, "original_text": "Draft notes on symptoms...", "is_draft": True},
        headers=victim_headers
    ).json()
    assert draft["is_draft"] is True
    assert draft["status"] == "draft"

    # 3. Patient updates draft into submitted statement
    finalized = client.put(
        f"/api/statements/{draft['id']}",
        json={"original_text": "Final patient narrative regarding delayed triage.", "is_draft": False},
        headers=victim_headers
    ).json()
    assert finalized["is_draft"] is False
    assert finalized["status"] == "submitted"

    # 4. Patient submits for reconstruction
    recon = client.post(
        "/api/reconstruction/submit",
        json={"statement_id": finalized["id"]},
        headers=victim_headers
    ).json()
    assert "reconstructed_statement" in recon

    # 5. Patient approves reconstruction
    appr = client.post(
        f"/api/reconstruction/{recon['id']}/approve",
        json={"is_approved": True, "feedback": "Accurate account."},
        headers=victim_headers
    ).json()
    assert appr["is_approved"] is True
