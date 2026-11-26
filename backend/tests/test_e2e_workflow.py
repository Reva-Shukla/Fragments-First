"""
End-to-End Integration Test for Fragments First
Validates the complete 17-step user journey from Phase A using fictional medico-legal data.
"""

import uuid
from datetime import datetime, timezone, timedelta
import pytest
from app.models.user import User
from app.models.case import Case
from app.models.statement import Statement
from app.models.reconstruction import Reconstruction
from app.database.session import SessionLocal


def test_complete_patient_to_professional_e2e_journey(client, investigator_token):
    unique_suffix = uuid.uuid4().hex[:8]

    # -------------------------------------------------------------------------
    # STEP 1: Patient registration and authentication
    # -------------------------------------------------------------------------
    patient_email = f"patient_{unique_suffix}@example.com"
    patient_username = f"patient_{unique_suffix}"
    reg_payload = {
        "email": patient_email,
        "username": patient_username,
        "full_name": "Jordan Doe (Fictional Patient)",
        "password": "SecurePassword123!",
        "role": "victim"
    }
    reg_resp = client.post("/api/auth/register", json=reg_payload)
    assert reg_resp.status_code == 201, f"Patient registration failed: {reg_resp.text}"
    patient_token = reg_resp.json()["access_token"]
    patient_headers = {"Authorization": f"Bearer {patient_token}"}

    # Verify patient identity and role
    me_resp = client.get("/api/auth/me", headers=patient_headers)
    assert me_resp.status_code == 200
    patient_user = me_resp.json()
    assert patient_user["role"] == "victim"
    patient_id = patient_user["id"]

    # -------------------------------------------------------------------------
    # STEP 2: Patient creates a new case docket
    # -------------------------------------------------------------------------
    case_payload = {
        "title": "Adverse Clinical Reaction & Emergency Transfer Chronology",
        "description": "Patient account documenting acute allergic reaction following clinic visit.",
        "patient_consent_granted": False,
        "patient_consent_revoked": False,
        "patient_consent_scope": "none"
    }
    case_resp = client.post("/api/cases", json=case_payload, headers=patient_headers)
    assert case_resp.status_code == 201, f"Case creation failed: {case_resp.text}"
    case_data = case_resp.json()
    case_id = case_data["id"]
    assert case_data["victim_id"] == patient_id
    assert case_data["investigator_id"] is None
    assert case_data["patient_consent_granted"] is False

    # -------------------------------------------------------------------------
    # STEP 3 & 4: Voice recording & transcription flow check
    # -------------------------------------------------------------------------
    status_resp = client.get("/api/transcription/status", headers=patient_headers)
    assert status_resp.status_code == 200
    assert "available" in status_resp.json()

    # -------------------------------------------------------------------------
    # STEP 5 & 6: Confirmed narrative saved verbatim
    # -------------------------------------------------------------------------
    fictional_narrative = (
        "On Thursday at approximately 14:15, I experienced sudden acute dizziness and shortness of breath "
        "shortly after receiving medication at the community outreach room. Dr. Chen arrived maybe 14:40 or so. "
        "He administered an injection, I think it was epinephrine or maybe an antihistamine, but I was not sure. "
        "Around 16:30 I was transferred by emergency ambulance to West General. "
        "I cannot recall the name of the paramedic who rode in the back."
    )
    stmt_payload = {
        "case_id": case_id,
        "original_text": fictional_narrative,
        "is_draft": False
    }
    stmt_resp = client.post("/api/statements", json=stmt_payload, headers=patient_headers)
    assert stmt_resp.status_code == 201, f"Statement submission failed: {stmt_resp.text}"
    stmt_data = stmt_resp.json()
    stmt_id = stmt_data["id"]
    assert stmt_data["original_text"] == fictional_narrative
    assert stmt_data["is_draft"] is False
    assert stmt_data["version"] == 1

    # -------------------------------------------------------------------------
    # STEP 7 & 8: Gemini generates structured reconstruction & comparison
    # -------------------------------------------------------------------------
    recon_resp = client.post("/api/reconstruction/submit", json={"statement_id": stmt_id}, headers=patient_headers)
    assert recon_resp.status_code in (200, 201), f"Reconstruction generation failed: {recon_resp.text}"
    recon_v1 = recon_resp.json()
    assert recon_v1["statement_id"] == stmt_id
    assert "reconstructed_statement" in recon_v1
    assert recon_v1["is_approved"] is False
    assert recon_v1["requires_victim_review"] is True
    recon_v1_id = recon_v1["id"]

    # Verify statement original text remains verbatim
    stmt_check = client.get(f"/api/statements/{stmt_id}", headers=patient_headers)
    assert stmt_check.status_code == 200
    assert stmt_check.json()["original_text"] == fictional_narrative

    # -------------------------------------------------------------------------
    # STEP 9 & 10: Patient requests correction -> Gemini creates new revision without overwriting
    # -------------------------------------------------------------------------
    correction_note = "Dr. Chen arrived at 14:25, not 14:40, and the ambulance arrived at 16:15."
    correct_resp = client.post(
        f"/api/reconstruction/{recon_v1_id}/correct",
        json={"correction_notes": correction_note},
        headers=patient_headers
    )
    assert correct_resp.status_code == 200, f"Correction failed: {correct_resp.text}"
    recon_v2 = correct_resp.json()
    recon_v2_id = recon_v2["id"]
    assert recon_v2_id != recon_v1_id, "New revision must have a unique ID"

    # Verify both revisions exist in statement history without overwriting
    history_resp = client.get(f"/api/reconstruction/statement/{stmt_id}", headers=patient_headers)
    assert history_resp.status_code == 200
    recons = history_resp.json()
    assert len(recons) == 2, f"Expected 2 revisions, found {len(recons)}"
    recon_ids = {r["id"] for r in recons}
    assert recon_v1_id in recon_ids
    assert recon_v2_id in recon_ids

    # -------------------------------------------------------------------------
    # STEP 11: Patient approves the final reconstruction
    # -------------------------------------------------------------------------
    approve_resp = client.post(
        f"/api/reconstruction/{recon_v2_id}/approve",
        json={"is_approved": True, "feedback": "Approved by patient as accurate."},
        headers=patient_headers
    )
    assert approve_resp.status_code == 200, f"Approval failed: {approve_resp.text}"
    approved_recon = approve_resp.json()
    assert approved_recon["is_approved"] is True

    # -------------------------------------------------------------------------
    # STEP 12: Patient grants explicit sharing consent with defined scope & expiry
    # -------------------------------------------------------------------------
    expiry_30_days = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    consent_payload = {
        "patient_consent_granted": True,
        "patient_consent_revoked": False,
        "patient_consent_scope": "approved_only",
        "patient_consent_expires_at": expiry_30_days
    }
    consent_resp = client.put(f"/api/cases/{case_id}/consent", json=consent_payload, headers=patient_headers)
    assert consent_resp.status_code == 200, f"Consent update failed: {consent_resp.text}"
    consent_data = consent_resp.json()
    assert consent_data["patient_consent_granted"] is True
    assert consent_data["patient_consent_revoked"] is False
    assert consent_data["patient_consent_scope"] == "approved_only"

    # -------------------------------------------------------------------------
    # STEP 13: Case explicitly assigned to an authorized professional
    # -------------------------------------------------------------------------
    # Query available investigators
    inv_list_resp = client.get("/api/users/investigators", headers=patient_headers)
    assert inv_list_resp.status_code == 200, f"List investigators failed: {inv_list_resp.text}"
    inv_list = inv_list_resp.json()
    assert len(inv_list) > 0, "At least one investigator must be available"
    assigned_inv_id = inv_list[0]["id"]

    # Patient assigns professional
    assign_resp = client.put(
        f"/api/cases/{case_id}/assign",
        json={"investigator_id": assigned_inv_id},
        headers=patient_headers
    )
    assert assign_resp.status_code == 200, f"Assignment failed: {assign_resp.text}"
    assert assign_resp.json()["investigator_id"] == assigned_inv_id

    # -------------------------------------------------------------------------
    # STEP 14: Professional logs in and accesses the assigned, consented case
    # -------------------------------------------------------------------------
    # Obtain investigator token
    from app.core.security import create_access_token
    db = SessionLocal()
    try:
        inv_user = db.query(User).filter(User.id == assigned_inv_id).first()
        assert inv_user is not None
        prof_token = create_access_token(data={"sub": inv_user.email, "role": inv_user.role, "id": inv_user.id})
    finally:
        db.close()
    prof_headers = {"Authorization": f"Bearer {prof_token}"}

    # Professional retrieves cases
    prof_cases_resp = client.get("/api/cases", headers=prof_headers)
    assert prof_cases_resp.status_code == 200
    prof_cases = prof_cases_resp.json()
    accessible_ids = [c["id"] for c in prof_cases]
    assert case_id in accessible_ids, "Assigned case docket must be visible in professional case list"

    # Professional accesses case detail
    case_detail_resp = client.get(f"/api/cases/{case_id}", headers=prof_headers)
    assert case_detail_resp.status_code == 200
    detail_data = case_detail_resp.json()
    # PII Sanitization check: real email must not leak
    assert detail_data["victim"]["email"] != patient_email
    assert detail_data["victim"]["email"] == f"patient-{patient_id}@fragmentsfirst.org"

    # -------------------------------------------------------------------------
    # STEP 15: Professional reviews approved narrative under approved_only scope
    # -------------------------------------------------------------------------
    prof_stmts_resp = client.get(f"/api/statements/case/{case_id}", headers=prof_headers)
    assert prof_stmts_resp.status_code == 200
    prof_stmts = prof_stmts_resp.json()
    assert len(prof_stmts) > 0

    # Professional checks reconstructions: should only see the approved v2 reconstruction
    prof_recons_resp = client.get(f"/api/reconstruction/case/{case_id}", headers=prof_headers)
    assert prof_recons_resp.status_code == 200
    visible_recons = prof_recons_resp.json()
    for r in visible_recons:
        assert r["is_approved"] is True, "Under approved_only scope, unapproved reconstructions must be hidden"

    # -------------------------------------------------------------------------
    # STEP 16: Patient revokes consent
    # -------------------------------------------------------------------------
    revoke_payload = {
        "patient_consent_granted": False,
        "patient_consent_revoked": True,
    }
    revoke_resp = client.put(f"/api/cases/{case_id}/consent", json=revoke_payload, headers=patient_headers)
    assert revoke_resp.status_code == 200
    assert revoke_resp.json()["patient_consent_revoked"] is True
    assert revoke_resp.json()["patient_consent_granted"] is False

    # -------------------------------------------------------------------------
    # STEP 17: Professional loses access immediately
    # -------------------------------------------------------------------------
    # Case detail request must return 403 Forbidden
    blocked_detail_resp = client.get(f"/api/cases/{case_id}", headers=prof_headers)
    assert blocked_detail_resp.status_code == 403, (
        f"Expected 403 after consent revocation, got {blocked_detail_resp.status_code}: {blocked_detail_resp.text}"
    )

    # Statements request must return 403 Forbidden
    blocked_stmts_resp = client.get(f"/api/statements/case/{case_id}", headers=prof_headers)
    assert blocked_stmts_resp.status_code == 403

    # Case list must omit the revoked case
    prof_cases_after_revoke = client.get("/api/cases", headers=prof_headers).json()
    case_ids_after = [c["id"] for c in prof_cases_after_revoke]
    assert case_id not in case_ids_after, "Revoked case must immediately disappear from professional case list"
