import pytest
from app.core.config import settings
from app.database.demo_seed import seed_demo_data
from app.database.session import SessionLocal
from app.models.user import User


def test_public_registration_enforces_victim_role(client):
    """Verifies that requesting role='investigator' or role='admin' in public register is ignored and locked to 'victim'."""
    payload = {
        "email": "malicious_investigator_attempt@example.com",
        "full_name": "Wannabe Detective",
        "password": "Password123!",
        "role": "investigator"
    }
    resp = client.post("/api/auth/register", json=payload)
    assert resp.status_code == 201
    data = resp.json()
    assert data["user"]["role"] == "victim"


def test_public_registration_fallback_username_sanitization(client):
    """Verifies that registering with full_name containing spaces without a username succeeds with a sanitized username."""
    payload = {
        "email": "spaces_user@example.com",
        "full_name": "First Middle Last",
        "password": "Password123!"
    }
    resp = client.post("/api/auth/register", json=payload)
    assert resp.status_code == 201
    data = resp.json()
    assert data["user"]["username"] == "First_Middle_Last"
    assert data["user"]["role"] == "victim"


def test_demo_status_when_disabled(client, monkeypatch):
    """Verifies that GET /api/auth/demo-status returns enabled=False by default."""
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", False)
    resp = client.get("/api/auth/demo-status")
    assert resp.status_code == 200
    data = resp.json()
    assert data["enabled"] is False
    assert len(data["allowed_roles"]) == 0


def test_demo_seed_requires_explicit_passwords(monkeypatch):
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)
    monkeypatch.setattr(settings, "DEMO_VICTIM_PASSWORD", "")
    monkeypatch.setattr(settings, "DEMO_INVESTIGATOR_PASSWORD", "")
    db = SessionLocal()
    try:
        with pytest.raises(RuntimeError, match="passwords"):
            seed_demo_data(db)
    finally:
        db.close()


def test_demo_endpoints_report_missing_local_passwords(client, monkeypatch):
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)
    monkeypatch.setattr(settings, "DEMO_VICTIM_PASSWORD", "")
    monkeypatch.setattr(settings, "DEMO_INVESTIGATOR_PASSWORD", "")

    status_response = client.get("/api/auth/demo-status")
    assert status_response.status_code == 200
    assert status_response.json()["enabled"] is False
    session_response = client.post("/api/auth/demo-session", json={"role": "victim"})
    assert session_response.status_code == 503


def test_demo_session_rejected_when_demo_mode_disabled(client, monkeypatch):
    """Verifies that POST /api/auth/demo-session returns 403 Forbidden when LOCAL_DEMO_MODE is False."""
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", False)
    resp = client.post("/api/auth/demo-session", json={"role": "victim"})
    assert resp.status_code == 403
    assert "disabled" in resp.json()["detail"].lower()


def test_demo_session_success_when_demo_mode_enabled(client, monkeypatch):
    """Verifies that POST /api/auth/demo-session succeeds when LOCAL_DEMO_MODE is True for both victim and investigator."""
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)

    # 1. Victim Demo Session
    v_resp = client.post("/api/auth/demo-session", json={"role": "victim"})
    assert v_resp.status_code == 200
    v_data = v_resp.json()
    assert "access_token" in v_data
    assert v_data["user"]["role"] == "victim"
    assert v_data["user"]["email"] == settings.DEMO_VICTIM_EMAIL

    # Verify access to /api/auth/me with the issued demo token
    v_token = v_data["access_token"]
    assert v_data["user"]["is_demo"] is True
    me_resp = client.get("/api/auth/me", headers={"Authorization": f"Bearer {v_token}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == settings.DEMO_VICTIM_EMAIL
    assert me_resp.json()["is_demo"] is True

    # 2. Investigator Demo Session
    i_resp = client.post("/api/auth/demo-session", json={"role": "investigator"})
    assert i_resp.status_code == 200
    i_data = i_resp.json()
    assert "access_token" in i_data
    assert i_data["user"]["role"] == "investigator"
    assert i_data["user"]["email"] == settings.DEMO_INVESTIGATOR_EMAIL
    assert i_data["user"]["is_demo"] is True


def test_demo_invalid_role_rejected(client, monkeypatch):
    """Verifies that requesting an invalid role fails validation."""
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)
    resp = client.post("/api/auth/demo-session", json={"role": "admin"})
    assert resp.status_code == 422


def test_investigator_cannot_view_victim_private_drafts(client, monkeypatch):
    """
    CRITICAL PRIVACY TEST:
    Verifies that an investigator cannot see a victim's private draft statements.
    """
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)

    # Log in as demo victim and investigator
    v_token = client.post("/api/auth/demo-session", json={"role": "victim"}).json()["access_token"]
    i_token = client.post("/api/auth/demo-session", json={"role": "investigator"}).json()["access_token"]

    v_headers = {"Authorization": f"Bearer {v_token}"}
    i_headers = {"Authorization": f"Bearer {i_token}"}

    # Use the synthetic demo history with a patient-approved statement/reconstruction.
    case_list = client.get("/api/cases", headers=v_headers).json()
    case_item = next(c for c in case_list if c["title"] == "[Synthetic] Recurring headaches")
    case_id = case_item["id"]
    submitted_stmt = client.get(f"/api/statements/case/{case_id}", headers=v_headers).json()[0]
    draft_stmt = client.post(
        "/api/statements",
        json={"case_id": case_id, "original_text": "Strictly confidential victim draft.", "is_draft": True},
        headers=v_headers
    ).json()

    # Patient sees both versions; the professional sees only the approved version.
    v_stmts = client.get(f"/api/statements/case/{case_id}", headers=v_headers).json()
    assert any(s["id"] == draft_stmt["id"] for s in v_stmts)

    i_stmts = client.get(f"/api/statements/case/{case_id}", headers=i_headers).json()
    assert isinstance(i_stmts, list)
    assert i_stmts[0]["id"] == submitted_stmt["id"]
    assert all(s["id"] != draft_stmt["id"] for s in i_stmts)

    # If investigator attempts to fetch the draft statement directly by ID, it must return 403 Forbidden
    direct_resp = client.get(f"/api/statements/{draft_stmt['id']}", headers=i_headers)
    assert direct_resp.status_code == 403
    assert "approved" in direct_resp.json()["detail"].lower()


def test_victim_cannot_access_investigator_hypotheses_generation(client, monkeypatch):
    """Verifies that a victim account cannot call investigator-only analysis routes."""
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)

    v_token = client.post("/api/auth/demo-session", json={"role": "victim"}).json()["access_token"]
    v_headers = {"Authorization": f"Bearer {v_token}"}

    c_resp = client.post("/api/cases", json={"title": "Victim Role Boundary Test"}, headers=v_headers)
    case_id = c_resp.json()["id"]

    resp = client.post(
        "/api/investigations/hypotheses",
        json={"case_id": case_id},
        headers=v_headers
    )
    assert resp.status_code == 403


def test_demo_seeder_idempotency(monkeypatch):
    """Verifies that seed_demo_data can be executed repeatedly without failing or duplicating accounts."""
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)
    db = SessionLocal()
    try:
        res1 = seed_demo_data(db)
        res2 = seed_demo_data(db)
        assert res1["victim_id"] == res2["victim_id"]
        assert res1["investigator_id"] == res2["investigator_id"]
        assert res1["case_1_id"] == res2["case_1_id"]
        assert res1["case_2_id"] == res2["case_2_id"]
        assert res1["case_3_id"] == res2["case_3_id"]
    finally:
        db.close()


def test_demo_seeder_requires_local_demo_mode(monkeypatch):
    """Seeding is refused unless the caller explicitly enables a local demo."""
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", False)
    db = SessionLocal()
    try:
        with pytest.raises(RuntimeError, match="LOCAL_DEMO_MODE=true"):
            seed_demo_data(db)
    finally:
        db.close()


def test_demo_seeder_does_not_repurpose_existing_account(monkeypatch):
    """A matching email owned by a different account is never modified by demo seeding."""
    email = "collision.demo@example.com"
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)
    monkeypatch.setattr(settings, "DEMO_VICTIM_EMAIL", email)
    db = SessionLocal()
    existing_user = User(
        email=email,
        username="ExistingAccount",
        full_name="Existing Account",
        hashed_password="existing-hash",
        role="victim",
        is_active=True,
    )
    try:
        db.add(existing_user)
        db.commit()
        with pytest.raises(RuntimeError, match="fresh isolated database"):
            seed_demo_data(db)
        db.refresh(existing_user)
        assert existing_user.username == "ExistingAccount"
        assert existing_user.full_name == "Existing Account"
        assert existing_user.is_active is True
        assert existing_user.hashed_password == "existing-hash"
    finally:
        db.query(User).filter(User.email == email).delete()
        db.commit()
        db.close()


def test_medical_demo_seed_is_synthetic_and_consent_scoped(client, monkeypatch):
    """The local demo contains fictional histories and exposes only the active approved-only case."""
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)

    patient_login = client.post("/api/auth/demo-session", json={"role": "victim"})
    assert patient_login.status_code == 200
    patient_headers = {"Authorization": f"Bearer {patient_login.json()['access_token']}"}

    professional_login = client.post("/api/auth/demo-session", json={"role": "investigator"})
    assert professional_login.status_code == 200
    professional_headers = {"Authorization": f"Bearer {professional_login.json()['access_token']}"}

    patient_cases = client.get("/api/cases", headers=patient_headers)
    assert patient_cases.status_code == 200
    synthetic_cases = [case for case in patient_cases.json() if case["title"].startswith("[Synthetic]")]
    assert len(synthetic_cases) == 3
    assert all("SCADA" not in case["title"] and "Transit" not in case["title"] for case in synthetic_cases)

    headache_case = next(case for case in synthetic_cases if "Recurring headaches" in case["title"])
    draft_case = next(case for case in synthetic_cases if "private draft" in case["title"])
    revoked_case = next(case for case in synthetic_cases if "unknown tablet" in case["title"])

    assert headache_case["patient_consent_granted"] is True
    assert headache_case["patient_consent_revoked"] is False
    assert headache_case["patient_consent_scope"] == "approved_only"
    assert headache_case["patient_consent_expires_at"] is not None
    assert draft_case["patient_consent_granted"] is False
    assert draft_case["patient_consent_scope"] == "none"
    assert revoked_case["patient_consent_granted"] is False
    assert revoked_case["patient_consent_revoked"] is True
    assert revoked_case["patient_consent_scope"] == "none"

    headache_statements = client.get(
        f"/api/statements/case/{headache_case['id']}",
        headers=patient_headers,
    )
    assert headache_statements.status_code == 200
    approved_statement = headache_statements.json()[0]
    assert approved_statement["status"] == "approved"
    assert "beginning of last winter" in approved_statement["original_text"]
    assert "don't know its name or strength" in approved_statement["original_text"]

    timeline = client.get(
        f"/api/timeline/case/{headache_case['id']}",
        headers=patient_headers,
    )
    assert timeline.status_code == 200
    assert timeline.json()["total_events"] == 1
    timeline_event = timeline.json()["events"][0]
    assert timeline_event["time_precision"] == "approximate"
    assert timeline_event["is_uncertain"] is True
    assert "beginning of last winter" in timeline_event["date_time_str"]

    reconstructions = client.get(
        f"/api/reconstruction/statement/{approved_statement['id']}",
        headers=patient_headers,
    )
    assert reconstructions.status_code == 200
    assert len(reconstructions.json()) == 1
    reconstruction = reconstructions.json()[0]
    assert reconstruction["ai_source"] == "demo"
    assert reconstruction["is_approved"] is True
    assert "before or after a cold" in reconstruction["preserved_uncertainties"][1]

    draft_statements = client.get(
        f"/api/statements/case/{draft_case['id']}",
        headers=patient_headers,
    )
    assert draft_statements.status_code == 200
    assert len(draft_statements.json()) == 1
    assert draft_statements.json()[0]["is_draft"] is True
    assert draft_statements.json()[0]["status"] == "draft"

    professional_cases = client.get("/api/cases", headers=professional_headers)
    assert professional_cases.status_code == 200
    professional_case_ids = {case["id"] for case in professional_cases.json()}
    assert headache_case["id"] in professional_case_ids
    assert draft_case["id"] not in professional_case_ids
    assert revoked_case["id"] not in professional_case_ids
    assert client.get(
        f"/api/cases/{revoked_case['id']}",
        headers=professional_headers,
    ).status_code == 403


def test_demo_login_accepts_seeded_account_credentials(client, monkeypatch):
    """The existing JSON login works for both seeded roles without exposing credentials."""
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)

    seeded = client.post("/api/auth/demo-session", json={"role": "victim"})
    assert seeded.status_code == 200

    for email, password, expected_role in (
        (settings.DEMO_VICTIM_EMAIL, settings.DEMO_VICTIM_PASSWORD, "victim"),
        (
            settings.DEMO_INVESTIGATOR_EMAIL,
            settings.DEMO_INVESTIGATOR_PASSWORD,
            "investigator",
        ),
    ):
        login = client.post(
            "/api/auth/login",
            json={"email": email, "password": password},
        )
        assert login.status_code == 200
        assert login.json()["user"]["role"] == expected_role
        assert login.json()["user"]["is_demo"] is True


def test_demo_data_isolation_and_consent_enforcement(client, victim_headers, monkeypatch):
    """Verifies real user data is isolated from demo accounts and demo consent enforcement works."""
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", True)

    # Real user creates a case
    real_case = client.post("/api/cases", json={"title": "Real User Private Case"}, headers=victim_headers).json()

    # Real user should not see demo investigator in /api/users/investigators
    real_inv_list = client.get("/api/users/investigators", headers=victim_headers).json()
    assert all(u["email"] != settings.DEMO_INVESTIGATOR_EMAIL for u in real_inv_list)

    # Start demo sessions
    v_token = client.post("/api/auth/demo-session", json={"role": "victim"}).json()["access_token"]
    i_token = client.post("/api/auth/demo-session", json={"role": "investigator"}).json()["access_token"]
    dv_headers = {"Authorization": f"Bearer {v_token}"}
    di_headers = {"Authorization": f"Bearer {i_token}"}

    # Demo victim and demo investigator share the seeded fictional cases
    dv_cases = client.get("/api/cases", headers=dv_headers).json()
    di_cases = client.get("/api/cases", headers=di_headers).json()
    dv_ids = {c["id"] for c in dv_cases}
    di_ids = {c["id"] for c in di_cases}
    seeded_ids = {c["id"] for c in dv_cases if c["title"].startswith("[Synthetic]")}
    assert len(seeded_ids) == 3
    assert seeded_ids.issubset(dv_ids)
    shared_ids = {
        case["id"]
        for case in dv_cases
        if case["id"] in seeded_ids and case["id"] in di_ids
    }
    assert len(shared_ids) == 1

    # Demo investigator CANNOT access the real user's case
    assert real_case["id"] not in di_ids
    assert client.get(f"/api/cases/{real_case['id']}", headers=di_headers).status_code == 403

    # The approved synthetic history is readable by the assigned professional until consent is revoked.
    case_1 = next(c for c in dv_cases if "Recurring headaches" in c["title"])
    patient_statements = client.get(f"/api/statements/case/{case_1['id']}", headers=dv_headers)
    professional_statements = client.get(f"/api/statements/case/{case_1['id']}", headers=di_headers)
    assert patient_statements.status_code == 200
    assert professional_statements.status_code == 200
    assert len(professional_statements.json()) == 1
    assert all(not statement["is_draft"] for statement in professional_statements.json())

    revoke_resp = client.put(
        f"/api/cases/{case_1['id']}/consent",
        json={"patient_consent_granted": False, "patient_consent_revoked": True},
        headers=dv_headers,
    )
    assert revoke_resp.status_code == 200
    assert client.get(f"/api/cases/{case_1['id']}", headers=di_headers).status_code == 403

    # Restore the seed's narrow scope for subsequent tests.
    restore_resp = client.put(
        f"/api/cases/{case_1['id']}/consent",
        json={
            "patient_consent_granted": True,
            "patient_consent_revoked": False,
            "patient_consent_scope": "approved_only",
        },
        headers=dv_headers,
    )
    assert restore_resp.status_code == 200
