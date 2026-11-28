from app.services.llm_service import llm_service
from app.services.reconstruction_service import reconstruction_service


def test_intake_persistence_and_version_linkage(client, victim_headers):
    headers = victim_headers
    case = client.post("/api/cases", json={"title": "Fictional intake test"}, headers=headers).json()
    text = "Maybe last spring."
    answer = "Around last spring, I think."
    history = {
        "onset": [{"prompt": "When did it begin?", "answer": answer, "temporal_precision": "approximate"}],
        "source_excerpt": "last spring",
        "source_span": {"start": 6, "end": 17},
    }
    payload = {"case_id": case["id"], "original_text": text, "is_draft": True, "patient_history": history}
    saved = client.post("/api/statements", json=payload, headers=headers)
    assert saved.status_code == 201
    statement = saved.json()
    path = f"/api/statements/{statement['id']}"

    bad = client.put(path, json={"original_text": "Different wording.", "is_draft": False}, headers=headers)
    assert bad.status_code == 422
    forbidden = client.get(path)
    assert forbidden.status_code in (401, 403)
    restored = client.get(path, headers=headers).json()
    assert restored["is_draft"] and restored["original_text"] == text
    assert restored["patient_history"]["onset"][0]["answer"] == answer
    assert client.post("/api/reconstruction/submit", json={"statement_id": statement["id"]}, headers=headers).status_code == 409

    submitted = client.put(path, json={"is_draft": False}, headers=headers)
    assert submitted.status_code == 200
    generated = client.post("/api/reconstruction/submit", json={"statement_id": statement["id"]}, headers=headers)
    assert generated.status_code == 201
    reconstruction = generated.json()
    snapshot = reconstruction["patient_history"]
    assert snapshot["statement_id"] == statement["id"]
    assert snapshot["reconstruction_id"] == reconstruction["id"]
    assert snapshot["version"] == statement["version"]
    assert snapshot["onset"][0]["temporal_precision"] == "approximate"
    assert reconstruction["narrative_sources"][0]["excerpt"] == text

    revised = client.put(path, json={"patient_history": None}, headers=headers)
    assert revised.status_code == 200
    assert revised.json()["id"] != statement["id"]
    assert revised.json()["patient_history"] is None
    assert client.get(f"/api/reconstruction/{reconstruction['id']}", headers=headers).json()["patient_history"] == snapshot


def test_live_quotes_receive_exact_server_calculated_spans(monkeypatch):
    monkeypatch.setattr(llm_service, "generate_json", lambda **kwargs: {
        "_meta": {"source": "live"},
        "reconstructed_statement": "Maybe last spring.",
        "narrative_sources": ["last spring"],
    })
    result = reconstruction_service.reconstruct("Maybe last spring.")
    assert result["narrative_sources"] == [
        {"excerpt": "last spring", "span": {"start": 6, "end": 17}}
    ]


def test_fabricated_source_reference_rejects_reconstruction(client, victim_headers, monkeypatch):
    def fabricated(**kwargs):
        return {
            "_meta": {"source": "live"},
            "reconstructed_statement": "Patient reported uncertain timing.",
            "narrative_sources": [{"excerpt": "Fake", "span": {"start": 0, "end": 4}}],
        }

    monkeypatch.setattr(llm_service, "generate_json", fabricated)
    headers = victim_headers
    case = client.post("/api/cases", json={"title": "Fictional provenance test"}, headers=headers).json()
    statement = client.post(
        "/api/statements", json={"case_id": case["id"], "original_text": "Maybe last spring."}, headers=headers,
    ).json()
    generated = client.post("/api/reconstruction/submit", json={"statement_id": statement["id"]}, headers=headers)
    assert generated.status_code == 502
    assert client.get(f"/api/reconstruction/statement/{statement['id']}", headers=headers).json() == []
