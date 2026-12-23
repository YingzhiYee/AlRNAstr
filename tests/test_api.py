import csv
import hashlib
import io
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_snapshot_and_filters(client):
    stats = client.get("/api/v1/stats").json()
    assert (stats["status"], stats["record_count"], stats["state_count"]) == ("candidate", 21, 42)
    assert stats["rna_types"]["ribozyme"] == 12
    assert stats["change_classes"] == {"formal": 12, "extended": 7, "none": 2}
    page = client.get("/api/v1/records", params={"rna_type": "ribozyme", "limit": 5}).json()
    assert page["total"] == 12 and len(page["items"]) == 5
    assert all(item["rna_type"] == "ribozyme" for item in page["items"])
    assert client.get("/api/v1/records", params={"change_class": "none"}).json()["total"] == 2


def test_search_reaches_pdb_and_doi(client):
    by_pdb = client.get("/api/v1/records", params={"q": "6VUH"}).json()["items"]
    assert any(item["record_id"] == "TRS000001" for item in by_pdb)
    by_doi = client.get("/api/v1/records", params={"q": "10.1093/nar/gkaa546"}).json()["items"]
    assert any(item["record_id"] == "TRS000001" for item in by_doi)


def test_every_state_uses_its_own_residue_sequence(client):
    ids = [item["record_id"] for item in client.get("/api/v1/records", params={"limit": 100}).json()["items"]]
    assert len(ids) == 21
    for record_id in ids:
        response = client.get(f"/api/v1/records/{record_id}")
        assert response.status_code == 200
        detail = response.json()
        assert detail["provisional"] is True
        source = client.get(f"/api/v1/records/{record_id}/raw").json()
        for state, raw in zip(detail["states"], source["states"], strict=True):
            assert len(state["residues"]) == state["n_nts"]
            for point, residue in zip(state["residues"], raw["residues"], strict=True):
                assert point["chain_id"] == residue["chain_id"]
                assert point["ref_pos"] == residue.get("ref_pos")
                assert point["chain_role"] == residue.get("chain_role")
            assert len(state["sequence"].replace("&", "")) == state["n_nts"]
            assert len(state["dbn"].replace("&", "")) == state["n_nts"]
            assert state["sequence"].count("&") == state["chain_count"] - 1
            assert state["dbn"].count("&") == state["chain_count"] - 1
        for tier in ("formal", "extended"):
            comparison = client.get(f"/api/v1/records/{record_id}/compare", params={"tier": tier}).json()
            for state in (detail["states"][0], detail["states"][-1]):
                keys = [(r["chain_role"], r["ref_pos"]) for r in state["residues"]]
                for pair in comparison["gained_pairs"] + comparison["lost_pairs"]:
                    for end in pair.values():
                        assert keys.count((end["chain_role"], end["ref_pos"])) == 1
            assert comparison["delta"] == comparison["gained"] + comparison["lost"]
            assert comparison["gained"] == len(comparison["gained_pairs"])
            assert comparison["lost"] == len(comparison["lost_pairs"])
            assert comparison["delta"] == detail["metrics"][tier]["delta"]


def test_raw_bytes_match_snapshot_and_digest(client):
    response = client.get("/api/v1/records/TRS000001/raw")
    source = (ROOT / "data_release/snapshot/records/TRS000001.json").read_bytes()
    assert response.content == source
    assert response.headers["x-content-sha256"] == hashlib.sha256(source).hexdigest()
    manifest = json.loads((ROOT / "data_release/snapshot/manifest.json").read_bytes())
    for entry in manifest["record_files"]:
        record_id = Path(entry["filename"]).stem
        raw = (ROOT / "data_release/snapshot/records" / entry["filename"]).read_bytes()
        reply = client.get(f"/api/v1/records/{record_id}/raw")
        assert reply.content == raw
        assert reply.headers["x-content-sha256"] == entry["sha256"] == hashlib.sha256(raw).hexdigest()


def test_download_and_invalid_requests(client):
    response = client.get("/api/v1/download", params={"format": "csv", "rna_type": "tRNA"})
    rows = list(csv.DictReader(io.StringIO(response.content.decode("utf-8-sig"))))
    assert response.status_code == 200 and len(rows) == 1 and rows[0]["rna_type"] == "tRNA"
    json_response = client.get("/api/v1/download", params={"format": "json", "rna_type": "tRNA"})
    assert len(json_response.json()["records"]) == 1
    assert client.get("/api/v1/records/TRS999999").status_code == 404
    assert client.get("/api/v1/records/TRS000001/compare", params={"tier": "bad"}).status_code == 422


def test_literal_search_sequence_sort_and_complete_export(client):
    for literal in ("%", "_", "\\"):
        page = client.get("/api/v1/records", params={"q": literal}).json()
        assert page["total"] < 21
    first = client.get("/api/v1/records/TRS000001").json()["reference_sequence"]
    page = client.get("/api/v1/records", params={"sequence": first[:6].lower(), "sort": "rna_name", "order": "desc", "limit": 2}).json()
    assert any(item["record_id"] == "TRS000001" for item in client.get("/api/v1/records", params={"sequence": first[:6]}).json()["items"])
    exported = client.get("/api/v1/download", params={"format": "csv", "sequence": first[:6].lower(), "sort": "rna_name", "order": "desc"})
    rows = list(csv.DictReader(io.StringIO(exported.content.decode("utf-8-sig"))))
    assert len(rows) == page["total"]
    assert [row["record_id"] for row in rows[:2]] == [item["record_id"] for item in page["items"]]
    assert client.get("/api/v1/records", params={"sort": "raw_json_blob"}).status_code == 422


def test_publications_statistics_and_schema(client):
    stats = client.get("/api/v1/stats").json()
    pubs = client.get("/api/v1/publications").json()
    assert pubs["total"] == stats["publication_count"]
    assert any(pub["record_count"] > 1 for pub in pubs["items"])
    assert stats["rna_count"] == 21
    assert stats["metric_distribution"]["formal"]["valid_n"] == 21
    assert client.get("/api/v1/stats/download").json()["snapshot_id"] == stats["snapshot_id"]
    assert client.get("/api/v1/schema").json()["$schema"].startswith("https://json-schema.org")
    assert client.get("/api/v1/publications", params={"q": "impossible-publication"}).json()["total"] == 0
