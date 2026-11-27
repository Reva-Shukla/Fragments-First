def test_evidence_based_verification_is_not_shared_with_professionals(
    client, investigator_headers, victim_headers
):
    case = client.post(
        "/api/cases",
        json={"title": "Synthetic Verification Privacy"},
        headers=victim_headers,
    ).json()
    assert client.post(
        "/api/verification/run",
        json={"case_id": case["id"]},
        headers=investigator_headers,
    ).status_code == 403
    assert client.get(
        f"/api/verification/case/{case['id']}",
        headers=investigator_headers,
    ).status_code == 403
    assert client.post(
        f"/api/contradictions/detect/{case['id']}",
        headers=investigator_headers,
    ).status_code == 403
    assert client.get(
        f"/api/contradictions/case/{case['id']}",
        headers=investigator_headers,
    ).status_code == 403
