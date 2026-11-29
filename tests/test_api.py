from backend.app.models import RnaSwitch
from backend.app.services.importer import import_excel


def test_import_excel_loads_complete_rows(db_session):
    count = db_session.query(RnaSwitch).count()
    assert count == 28

    first = db_session.query(RnaSwitch).order_by(RnaSwitch.switch_id).first()
    assert first.switch_name == "FMN(RFN element)"
    assert first.inducer == "FMN(RFN element)"
    assert first.length == len(first.sequence)
    assert set(first.sequence) <= {"A", "C", "G", "U"}


def test_import_report_records_skipped_rows(db_session):
    report = import_excel("data/structure switch.xlsx", db_session, reset=True)
    assert report.imported == 28
    assert report.skipped == 2
    assert any("core field" in warning for warning in report.warnings)


def test_switches_endpoint_returns_paginated_items(client):
    response = client.get("/api/switches?limit=5")
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 28
    assert body["limit"] == 5
    assert len(body["items"]) == 5
    assert body["items"][0]["switch_name"] == "FMN(RFN element)"


def test_search_endpoint_finds_name_and_species(client):
    response = client.get("/api/search", params={"q": "FMN"})
    assert response.status_code == 200
    assert response.json()["items"][0]["inducer"] == "FMN(RFN element)"

    species_response = client.get("/api/switches", params={"species": "B. subtilis"})
    assert species_response.status_code == 200
    assert species_response.json()["total"] >= 1


def test_empty_search_is_rejected(client):
    response = client.get("/api/search", params={"q": "   "})
    assert response.status_code == 400


def test_filter_endpoint_returns_stats_and_cases(client):
    response = client.get("/api/filter")
    assert response.status_code == 200
    body = response.json()
    assert body["stats"]["total_switches"] == 28
    assert "B. subtilis" in body["species"]
    assert len(body["case_switches"]) > 0


def test_detail_endpoint_returns_structure_states(client):
    response = client.get("/api/switch/1")
    assert response.status_code == 200
    body = response.json()
    assert body["state_1_name"] == "on_state"
    assert body["state_2_name"] == "off_state"
    assert body["state_1_dot_bracket"]
    assert body["state_2_dot_bracket"]


def test_missing_detail_returns_404(client):
    response = client.get("/api/switch/9999")
    assert response.status_code == 404


def test_download_formats(client):
    for fmt in ["csv", "xlsx", "fasta", "dotbracket"]:
        response = client.get("/api/download", params={"format": fmt})
        assert response.status_code == 200
        assert response.content
        assert "attachment" in response.headers["content-disposition"]


def test_download_rejects_unsupported_format(client):
    response = client.get("/api/download", params={"format": "json"})
    assert response.status_code == 400


def test_compare_requires_viennarna_when_missing(client):
    response = client.get("/api/compare/1")
    if response.status_code == 200:
        body = response.json()
        assert body["method"] == "ViennaRNA.RNA.bp_distance"
    else:
        assert response.status_code == 503
        assert "ViennaRNA" in response.json()["detail"]
