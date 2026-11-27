def test_legacy_reports_are_patient_owner_only(client, investigator_headers, victim_headers):
    case = client.post(
        "/api/cases",
        json={"title": "Private Report Test"},
        headers=victim_headers,
    ).json()
    case_id = case["id"]

    generated = client.post(
        "/api/reports/generate",
        json={"case_id": case_id, "report_type": "full_investigation"},
        headers=investigator_headers,
    )
    assert generated.status_code == 403
    assert client.get(
        f"/api/reports/case/{case_id}",
        headers=investigator_headers,
    ).status_code == 403
