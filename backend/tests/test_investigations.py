def test_legacy_investigation_routes_do_not_expose_patient_records(
    client, investigator_headers, victim_headers
):
    case_response = client.post(
        "/api/cases",
        json={"title": "Private Medical History"},
        headers=victim_headers,
    )
    case_id = case_response.json()["id"]

    assert client.post(
        "/api/investigations/hypotheses",
        json={"case_id": case_id, "focus_topic": "synthetic"},
        headers=investigator_headers,
    ).status_code == 403
    assert client.post(
        "/api/investigations/counterfactual",
        json={"case_id": case_id, "counterfactual_premise": "synthetic"},
        headers=investigator_headers,
    ).status_code == 403
    assert client.get(
        f"/api/investigations/case/{case_id}",
        headers=investigator_headers,
    ).status_code == 403
