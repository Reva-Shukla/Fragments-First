def test_owner_can_export_pdf_and_markup_is_rendered_as_text(client, victim_headers, investigator_headers):
    case_id = client.post("/api/cases", json={"title": "<img src='synthetic-missing-file'/>"}, headers=victim_headers).json()["id"]
    generated = client.post("/api/reports/generate", json={"case_id": case_id}, headers=victim_headers)
    assert generated.status_code == 201
    assert "file_path" not in generated.json()
    url = generated.json()["download_url"]
    assert client.get(url).status_code == 401
    assert client.get(url, headers=investigator_headers).status_code == 403
    pdf = client.get(url, headers=victim_headers)
    assert pdf.status_code == 200
    assert pdf.content.startswith(b"%PDF-")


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
