from datetime import datetime, timedelta, timezone

from app.core.config import settings
from app.models.public_demo import PublicDemoSession
from app.models.user import User
from app.services.llm_service import llm_service
from app.services import public_demo


def _start(client, role):
    result = client.post("/api/auth/demo-session", json={"role": role})
    assert result.status_code == 200, result.text
    data = result.json()
    assert data["user"]["is_public_demo"]
    return {"Authorization": "Bearer " + data["access_token"]}, data["user"]


def test_public_demo_isolates_sessions_and_runs_synthetic_workflow(client, monkeypatch, victim_headers):
    monkeypatch.setattr(settings, "PUBLIC_DEMO_MODE", True)
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", False)
    monkeypatch.setattr(llm_service, "generate_json", lambda **kwargs: (_ for _ in ()).throw(AssertionError("External provider attempted")))
    assert client.get("/api/auth/demo-status").json()["enabled"]
    real_case = client.post("/api/cases", headers=victim_headers, json={"title": "Synthetic non-demo owner fixture"}).json()
    patient, patient_user = _start(client, "victim")
    other, other_user = _start(client, "investigator")
    assert patient_user["id"] != other_user["id"]
    history = client.get("/api/cases", headers=patient).json()[0]
    case_path = f"/api/cases/{history['id']}"
    assert client.get(case_path, headers=other).status_code == 404
    assert client.get(f"/api/cases/{real_case['id']}", headers=patient).status_code == 404
    assert client.get(f"/api/users/{other_user['id']}", headers=patient).status_code == 404
    assert client.get(f"/api/users/{patient_user['id']}", headers=victim_headers).status_code == 404
    assert client.put(case_path + "/assign", headers=patient, json={"investigator_id": other_user["id"]}).status_code == 404
    assert client.get(f"/api/contradictions/case/{history['id']}", headers=patient).status_code == 403
    assert client.post("/api/reports/generate", headers=patient, json={"case_id": history["id"]}).status_code == 403
    assert client.post("/api/evidence/upload", headers=patient, data={"case_id": history["id"]},
                       files={"file": ("synthetic.txt", b"fictional")}).status_code == 403
    reviewer = client.post("/api/auth/demo-switch", headers=patient, json={"role": "investigator"}).json()
    professional = {"Authorization": "Bearer " + reviewer["access_token"]}
    assert reviewer["user"]["id"] != other_user["id"]
    statement = client.post("/api/statements", headers=patient, json={
        "case_id": history["id"], "original_text": "Maybe around Monday.",
        "patient_history": {"onset": [{"prompt": "When?", "answer": "Maybe Monday."}]},
    }).json()
    monkeypatch.setattr(public_demo, "DEMO_SIMULATIONS", 2)
    initial = client.post("/api/reconstruction/submit", headers=patient, json={"statement_id": statement["id"]}).json()
    assert initial["ai_source"] == "demo"
    revised = client.post(f"/api/reconstruction/{initial['id']}/correct", headers=patient,
                          json={"correction_notes": "It may have started on Tuesday."}).json()
    assert revised["ai_source"] == "demo" and "Tuesday" in revised["reconstructed_statement"]
    assert client.post("/api/reconstruction/submit", headers=patient, json={"statement_id": statement["id"]}).status_code == 429
    path = f"/api/reconstruction/{revised['id']}"
    assert client.get(path, headers=professional).status_code == 403
    assert client.post(path + "/approve", headers=patient, json={"is_approved": True}).status_code == 200
    assert client.get(path, headers=professional).status_code == 200
    assert client.put(case_path + "/consent", headers=patient,
                      json={"patient_consent_granted": False, "patient_consent_revoked": True}).status_code == 200
    assert client.get(path, headers=professional).status_code == 403
    assert client.post("/api/auth/logout", headers=patient).status_code == 200
    assert client.get("/api/auth/me", headers=professional).status_code == 401


def test_public_demo_disabled_and_expired_tokens(client, monkeypatch):
    from app.database.session import SessionLocal

    monkeypatch.setattr(settings, "PUBLIC_DEMO_MODE", True)
    monkeypatch.setattr(settings, "LOCAL_DEMO_MODE", False)
    headers, user = _start(client, "victim")
    with SessionLocal() as db:
        session = db.query(PublicDemoSession).filter_by(patient_id=user["id"]).one()
        session.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    with SessionLocal() as db:
        assert db.get(User, user["id"]).is_active is False
    monkeypatch.setattr(settings, "PUBLIC_DEMO_MODE", False)
    assert not client.get("/api/auth/demo-status").json()["enabled"]
    assert client.post("/api/auth/demo-session", json={"role": "victim"}).status_code == 403
