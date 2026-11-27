from datetime import datetime, timezone, timedelta


def _approved_case(client, victim_headers, investigator_id):
    case = client.post(
        "/api/cases",
        json={"title": "Synthetic Timeline Test"},
        headers=victim_headers,
    ).json()
    case_id = case["id"]
    assert client.put(
        f"/api/cases/{case_id}/assign",
        json={"investigator_id": investigator_id},
        headers=victim_headers,
    ).status_code == 200
    assert client.put(
        f"/api/cases/{case_id}/consent",
        json={
            "patient_consent_granted": True,
            "patient_consent_scope": "approved_only",
            "patient_consent_expires_at": (datetime.now(timezone.utc) + timedelta(days=14)).isoformat(),
        },
        headers=victim_headers,
    ).status_code == 200
    statement = client.post(
        "/api/statements",
        json={
            "case_id": case_id,
            "original_text": "I noticed the concern around 8:30 PM, then again around 9:00 PM.",
            "is_draft": False,
        },
        headers=victim_headers,
    ).json()
    reconstruction = client.post(
        "/api/reconstruction/submit",
        json={"statement_id": statement["id"]},
        headers=victim_headers,
    ).json()
    assert client.post(
        f"/api/reconstruction/{reconstruction['id']}/approve",
        json={"is_approved": True},
        headers=victim_headers,
    ).status_code == 200
    claims = client.post(
        "/api/claims/extract",
        json={"statement_id": statement["id"], "reconstruction_id": reconstruction["id"]},
        headers=victim_headers,
    )
    assert claims.status_code == 201
    return case_id


def test_timeline_generation_uses_approved_patient_history(
    client, investigator_headers, victim_headers, investigator_id
):
    case_id = _approved_case(client, victim_headers, investigator_id)

    response = client.post(f"/api/timeline/generate/{case_id}", headers=investigator_headers)
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["case_id"] == case_id
    assert all(event["source_type"] == "claim" for event in data["events"])

    visible = client.get(f"/api/timeline/case/{case_id}", headers=investigator_headers)
    assert visible.status_code == 200
    assert all(event["source_type"] == "claim" for event in visible.json()["events"])


def test_professional_cannot_add_unprovenanced_timeline_observation(
    client, investigator_headers, victim_headers, investigator_id
):
    case_id = _approved_case(client, victim_headers, investigator_id)
    response = client.post(
        "/api/timeline/event",
        json={
            "case_id": case_id,
            "description": "Unattributed observation",
            "date_time_str": "21:04",
            "time_precision": "exact",
            "source_type": "evidence",
            "is_uncertain": False,
        },
        headers=investigator_headers,
    )
    assert response.status_code == 403
