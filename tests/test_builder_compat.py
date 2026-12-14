import copy
from contextlib import contextmanager
import json
import shutil
import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app import store
from backend.app.main import app
from data_release.builder import build_db


ROOT = Path(__file__).resolve().parents[1]


def snapshot_with_modified_first_record(tmp_path, modify):
    snapshot = tmp_path / "snapshot"
    shutil.copytree(ROOT / "data_release" / "snapshot", snapshot)
    record_path = snapshot / "records" / "TRS000001.json"
    record = json.loads(record_path.read_bytes())
    modify(record)
    raw = json.dumps(record, ensure_ascii=False, indent=2).encode()
    record_path.write_bytes(raw)
    manifest_path = snapshot / "manifest.json"
    manifest = json.loads(manifest_path.read_bytes())
    entry = next(item for item in manifest["record_files"] if item["filename"] == record_path.name)
    entry.update(sha256=build_db.sha256(raw), bytes=len(raw))
    manifest_path.write_text(json.dumps(manifest))
    return snapshot


def test_three_states_keep_order_and_compare_endpoints(tmp_path, monkeypatch):
    def add_middle(record):
        middle = copy.deepcopy(record["states"][0])
        middle["state_id"] = "STATE999999"
        record["states"].insert(1, middle)

    snapshot = snapshot_with_modified_first_record(tmp_path, add_middle)
    monkeypatch.setattr(build_db, "SNAPSHOT", snapshot)
    database = tmp_path / "three.sqlite"
    build_db.build(database)
    con = sqlite3.connect(database)
    con.row_factory = sqlite3.Row
    try:
        detail = store.detail(con, "TRS000001")
        comparison = store.compare(con, "TRS000001", "formal")
        assert len(detail["states"]) == 3
        assert detail["states"][1]["state_id"] == "STATE999999"
        assert comparison["state_from"] == detail["states"][0]["state_id"]
        assert comparison["state_to"] == detail["states"][-1]["state_id"]
        assert con.execute("PRAGMA foreign_key_check").fetchall() == []
    finally:
        con.close()


def test_uncurated_agent_annotation_has_null_metric(tmp_path, monkeypatch):
    def mark_agent(record):
        record["states"][0]["annotations"][0]["claim_origin"] = "agent_extracted"

    snapshot = snapshot_with_modified_first_record(tmp_path, mark_agent)
    monkeypatch.setattr(build_db, "SNAPSHOT", snapshot)
    database = tmp_path / "uncurated.sqlite"
    build_db.build(database)
    con = sqlite3.connect(database)
    con.row_factory = sqlite3.Row
    try:
        comparison = store.compare(con, "TRS000001", "formal")
        assert comparison["delta"] is None
        assert comparison["unavailable_reason"] == "adopted_curated_pair_annotation_unavailable"
        assert store.stats(con)["metric_unavailable_count"] == 1
    finally:
        con.close()

    @contextmanager
    def synthetic_connection():
        opened = sqlite3.connect(database)
        opened.row_factory = sqlite3.Row
        try:
            yield opened
        finally:
            opened.close()

    monkeypatch.setattr(store, "connection", synthetic_connection)
    with TestClient(app) as client:
        result = client.get("/api/v1/records/TRS000001/compare", params={"tier": "formal"})
        assert result.status_code == 200
        assert result.json()["delta"] is None
        assert result.json()["unavailable_reason"] == "adopted_curated_pair_annotation_unavailable"


def test_helix_region_and_missing_dbn_are_not_invented():
    state = {"state_id": "STATE999998", "chains": [], "annotations": [{"role": "adopted", "representation_level": "helix", "elements": []}],
             "residues": [{"chain_id": "A", "parent_base": "A", "ref_pos": 1}], "secondary_structure": {"source_text": "."}}
    assert build_db.normalized_pairs(state, "formal", {("rna", 1)}) is None
    sequence, dbn, _ = store._display_strings(state)
    assert sequence == "A" and dbn is None


def test_pagination_beyond_one_hundred_uses_stable_ids():
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    con.executescript((ROOT / "data_release/builder/schema.sqlite.sql").read_text())
    con.execute("INSERT INTO dataset_snapshot VALUES ('synthetic','candidate','x','y',105)")
    for i in range(105):
        rid = f"TRS{i + 1:06d}"
        rna = f"RNA{i + 1:06d}"
        con.execute("INSERT INTO rna(snapshot_id,rna_id,name) VALUES (?,?,?)", ("synthetic", rna, f"RNA {i+1}"))
        con.execute("""INSERT INTO transition_record(snapshot_id,record_id,rna_id,schema_version,provisional,review_status,
            pair_type,trigger_type,change_metric,raw_sha256,raw_json_blob) VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
            ("synthetic", rid, rna, "0.5.0", 1, "draft", "test", "other", "test", "test", b"{}"))
        for j in range(2):
            state = f"STATE{i*2+j+1:06d}"
            con.execute("INSERT INTO state(snapshot_id,state_id,source_type,structure_basis) VALUES (?,?,?,?)",
                        ("synthetic", state, "literature", "none"))
            con.execute("INSERT INTO transition_state VALUES (?,?,?,?)", ("synthetic", rid, j, state))
        for tier in ("formal", "extended"):
            con.execute("INSERT INTO record_metric VALUES (?,?,?,?,?,?,?,?,?,?)",
                        ("synthetic", rid, "test", tier, "shared_mapped_residues", 0, None, None, None, "no_shared_mapped_residues"))
    try:
        first, total = store.list_records(con, {}, 20, 0)
        last, _ = store.list_records(con, {}, 20, 100)
        all_rows, _ = store.list_records(con, {}, None)
        assert total == len(all_rows) == 105
        assert len(first) == 20 and len(last) == 5
        assert last[0]["record_id"] == "TRS000101"
        assert con.execute("PRAGMA foreign_key_check").fetchall() == []
    finally:
        con.close()


def test_publication_doi_and_pmid_bridge_preserves_sources():
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    con.execute("""CREATE TABLE citation (record_id TEXT, cite_id TEXT, doi TEXT, pmid INTEGER,
        title TEXT, journal TEXT, publication_year INTEGER, authors TEXT)""")
    rows = [
        ("TRS000001", "CITE000001", "https://doi.org/10.1234/X", 123, "Title A", "Journal", 2020, None),
        ("TRS000002", "CITE000002", "10.1234/x", None, "Title A", "Journal", 2020, None),
        ("TRS000003", "CITE000003", None, 123, "Title A", "Journal", 2020, None),
    ]
    con.executemany("INSERT INTO citation VALUES (?,?,?,?,?,?,?,?)", rows)
    try:
        pubs = store.publications(con)
        assert len(pubs) == 1
        assert pubs[0]["record_count"] == 3
        assert len(pubs[0]["source_citations"]) == 3
        assert pubs[0]["metadata_conflict"] is False
        con.execute("UPDATE citation SET title='Conflicting title' WHERE record_id='TRS000003'")
        assert store.publications(con)[0]["metadata_conflict"] is True
    finally:
        con.close()
