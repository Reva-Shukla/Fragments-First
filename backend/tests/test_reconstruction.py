def test_submit_for_reconstruction(client, victim_headers):
    c_resp = client.post("/api/cases", json={"title": "Reconstruction Test Case"}, headers=victim_headers)
    case_id = c_resp.json()["id"]

    stmt = client.post(
        "/api/statements",
        json={
            "case_id": case_id,
            "original_text": "tall guy maybe wearing black... parked near alley... don't remember car color... maybe 9pm...",
            "is_draft": False
        },
        headers=victim_headers
    ).json()

    recon_resp = client.post(
        "/api/reconstruction/submit",
        json={"statement_id": stmt["id"]},
        headers=victim_headers
    )
    assert recon_resp.status_code == 201
    recon_data = recon_resp.json()
    assert "reconstructed_statement" in recon_data
    assert "unclear_portions" in recon_data
    assert "missing_information" in recon_data
    assert "preserved_uncertainties" in recon_data
    assert recon_data["requires_victim_review"] is True
    assert recon_data["is_approved"] is False


def test_approve_reconstruction(client, victim_headers):
    c_resp = client.post("/api/cases", json={"title": "Approval Test Case"}, headers=victim_headers)
    case_id = c_resp.json()["id"]

    stmt = client.post(
        "/api/statements",
        json={"case_id": case_id, "original_text": "fragmented narrative to approve...", "is_draft": False},
        headers=victim_headers
    ).json()

    recon = client.post(
        "/api/reconstruction/submit",
        json={"statement_id": stmt["id"]},
        headers=victim_headers
    ).json()

    approve_resp = client.post(
        f"/api/reconstruction/{recon['id']}/approve",
        json={"is_approved": True, "feedback": "Accurate reconstruction of what I remember."},
        headers=victim_headers
    )
    assert approve_resp.status_code == 200
    app_data = approve_resp.json()
    assert app_data["is_approved"] is True
    assert app_data["victim_feedback"] == "Accurate reconstruction of what I remember."
    assert app_data["approved_at"] is not None


def test_request_reconstruction_correction(client, victim_headers):
    c_resp = client.post("/api/cases", json={"title": "Correction Test Case"}, headers=victim_headers)
    case_id = c_resp.json()["id"]

    stmt = client.post(
        "/api/statements",
        json={"case_id": case_id, "original_text": "saw car leaving quickly... south avenue...", "is_draft": False},
        headers=victim_headers
    ).json()

    recon = client.post(
        "/api/reconstruction/submit",
        json={"statement_id": stmt["id"]},
        headers=victim_headers
    ).json()

    correct_resp = client.post(
        f"/api/reconstruction/{recon['id']}/correct",
        json={"correction_notes": "Please note that the car had a broken left tail light."},
        headers=victim_headers
    )
    assert correct_resp.status_code == 200
    revised = correct_resp.json()
    assert revised["id"] != recon["id"]  # Brand new revision record
    assert revised["requires_victim_review"] is True
    assert revised["is_approved"] is False
    assert "broken left tail light" in revised["victim_feedback"]


def test_voice_transcription_to_statement_to_reconstruction_flow(client, victim_headers, monkeypatch):
    """
    Complete end-to-end workflow verification:
    Voice Audio -> Transcribe -> Confirm -> Statement Submit -> Reconstruction -> Correction -> Approval.
    Ensures:
    1. Exact user-confirmed transcript is submitted to statements API.
    2. Original statement is never modified or overwritten by reconstruction.
    3. Uncertainties ('maybe', 'around') are preserved.
    4. User can request corrections and approve final reconstruction.
    """
    from app.core.config import settings
    from app.services.transcription_service import transcription_service

    fictional_voice_transcript = (
        "I heard a loud metallic noise near loading bay two around 8:15 p.m. "
        "Maybe two people walked toward the north gate."
    )

    # 1. Mock transcription service response
    monkeypatch.setattr(settings, "TRANSCRIPTION_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "placeholder_test_key")
    monkeypatch.setattr(
        transcription_service,
        "_transcribe_with_gemini",
        lambda audio_bytes, mime_type: fictional_voice_transcript,
    )

    tr_resp = client.post(
        "/api/transcription/transcribe",
        headers=victim_headers,
        files={"audio": ("voice.webm", b"mock-audio-bytes-wav", "audio/webm")},
        data={"consent_granted": "true", "duration_seconds": "5.2"},
    )
    assert tr_resp.status_code == 200
    tr_data = tr_resp.json()
    assert tr_data["transcript"] == fictional_voice_transcript
    assert tr_data["requires_user_review"] is True

    # 2. User confirms & optionally edits the transcript before submission
    user_confirmed_text = tr_data["transcript"] + " I think one jacket was dark blue."

    # 3. Create case and submit confirmed statement
    c_resp = client.post("/api/cases", json={"title": "Voice to Reconstruction Case"}, headers=victim_headers)
    assert c_resp.status_code == 201
    case_id = c_resp.json()["id"]

    stmt_resp = client.post(
        "/api/statements",
        json={"case_id": case_id, "original_text": user_confirmed_text, "is_draft": False},
        headers=victim_headers,
    )
    assert stmt_resp.status_code == 201
    stmt = stmt_resp.json()
    assert stmt["original_text"] == user_confirmed_text
    assert stmt["status"] == "submitted"

    # 4. Request reconstruction
    recon_resp = client.post(
        "/api/reconstruction/submit",
        json={"statement_id": stmt["id"]},
        headers=victim_headers,
    )
    assert recon_resp.status_code == 201
    recon = recon_resp.json()
    assert recon["statement_id"] == stmt["id"]
    assert recon["requires_victim_review"] is True
    assert recon["is_approved"] is False

    # Check preserved uncertainties detected from original text ('maybe', 'think', 'around')
    uncertainty_str = " ".join(recon["preserved_uncertainties"]).lower()
    assert "maybe" in uncertainty_str or "around" in uncertainty_str or "think" in uncertainty_str

    # 5. User requests a correction
    corr_resp = client.post(
        f"/api/reconstruction/{recon['id']}/correct",
        json={"correction_notes": "The jacket was dark navy, not general blue."},
        headers=victim_headers,
    )
    assert corr_resp.status_code == 200
    revised_recon = corr_resp.json()
    assert revised_recon["id"] != recon["id"]
    assert "dark navy" in revised_recon["victim_feedback"]

    # 6. User approves the revised reconstruction
    app_resp = client.post(
        f"/api/reconstruction/{revised_recon['id']}/approve",
        json={"is_approved": True, "feedback": "Approved by user."},
        headers=victim_headers,
    )
    assert app_resp.status_code == 200
    approved_recon = app_resp.json()
    assert approved_recon["is_approved"] is True
    assert approved_recon["approved_at"] is not None

    # 7. Verify original statement remains 100% intact and unchanged
    stmt_final = client.get(f"/api/statements/{stmt['id']}", headers=victim_headers).json()
    assert stmt_final["original_text"] == user_confirmed_text
    assert stmt_final["status"] == "approved"

