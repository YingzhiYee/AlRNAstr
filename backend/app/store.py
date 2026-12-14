"""Queries over the frozen dataset. The original JSON bytes remain authoritative."""

from __future__ import annotations

import json
import sqlite3
from collections import Counter
from collections.abc import Iterator
from contextlib import contextmanager

from backend.app.config import get_settings


@contextmanager
def connection() -> Iterator[sqlite3.Connection]:
    path = get_settings().dataset_db_path
    if not path.is_file():
        raise RuntimeError(f"Missing dataset database: {path}. Run data_release/builder/build_db.py")
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    try:
        yield con
    finally:
        con.close()


def snapshot(con: sqlite3.Connection) -> dict:
    rows = con.execute("SELECT * FROM dataset_snapshot").fetchall()
    if len(rows) != 1:
        raise RuntimeError("Expected exactly one dataset snapshot")
    return dict(rows[0])


SUMMARY_SQL = """
SELECT v.*, r.rna_id, q.sequence_length, t.trigger_detail, t.raw_sha256,
       (SELECT GROUP_CONCAT(DISTINCT st.source_type)
          FROM transition_state ts JOIN state st
            ON st.snapshot_id=ts.snapshot_id AND st.state_id=ts.state_id
         WHERE ts.snapshot_id=v.snapshot_id AND ts.record_id=v.record_id) AS source_types,
       (SELECT GROUP_CONCAT(DISTINCT st.pdb_id)
          FROM transition_state ts JOIN state st
            ON st.snapshot_id=ts.snapshot_id AND st.state_id=ts.state_id
         WHERE ts.snapshot_id=v.snapshot_id AND ts.record_id=v.record_id
           AND st.pdb_id IS NOT NULL) AS pdb_ids,
       (SELECT COUNT(*) FROM evidence e WHERE e.snapshot_id=v.snapshot_id
          AND e.record_id=v.record_id) AS evidence_count
FROM v_record_summary v
JOIN transition_record t ON t.snapshot_id=v.snapshot_id AND t.record_id=v.record_id
JOIN rna r ON r.snapshot_id=t.snapshot_id AND r.rna_id=t.rna_id
LEFT JOIN rna_sequence q ON q.snapshot_id=r.snapshot_id AND q.rna_id=r.rna_id
"""


def _where(filters: dict[str, str | None]) -> tuple[str, list[str]]:
    clauses: list[str] = []
    params: list[str] = []
    for key, column in (("rna_type", "v.rna_type"), ("trigger_type", "v.trigger_type"), ("organism", "v.organism")):
        if filters.get(key):
            clauses.append(f"{column} = ?")
            params.append(filters[key])
    if filters.get("source_type"):
        clauses.append("""EXISTS (SELECT 1 FROM transition_state ts JOIN state st
            ON st.snapshot_id=ts.snapshot_id AND st.state_id=ts.state_id
            WHERE ts.snapshot_id=v.snapshot_id AND ts.record_id=v.record_id
              AND st.source_type=?)""")
        params.append(filters["source_type"])
    change = filters.get("change_class")
    if change == "formal":
        clauses.append("v.formal_delta > 0")
    elif change == "extended":
        clauses.append("v.formal_delta = 0 AND v.extended_delta > 0")
    elif change == "none":
        clauses.append("v.formal_delta = 0 AND v.extended_delta = 0")
    q = (filters.get("q") or "").strip()
    if q:
        pattern = f"%{q}%"
        clauses.append("""(v.record_id LIKE ? OR v.rna_name LIKE ? OR v.organism LIKE ?
            OR t.trigger_detail LIKE ? OR q.sequence LIKE ?
            OR EXISTS (SELECT 1 FROM citation c WHERE c.snapshot_id=v.snapshot_id
              AND c.record_id=v.record_id AND (c.doi LIKE ? OR c.title LIKE ?))
            OR EXISTS (SELECT 1 FROM transition_state ts JOIN state st
              ON st.snapshot_id=ts.snapshot_id AND st.state_id=ts.state_id
              WHERE ts.snapshot_id=v.snapshot_id AND ts.record_id=v.record_id
                AND st.pdb_id LIKE ?))""")
        params.extend([pattern] * 8)
    return ("WHERE " + " AND ".join(clauses)) if clauses else "", params


def list_records(con: sqlite3.Connection, filters: dict[str, str | None], limit: int | None = 25, offset: int = 0) -> tuple[list[dict], int]:
    where, params = _where(filters)
    base = SUMMARY_SQL + where
    total = con.execute(f"SELECT COUNT(*) FROM ({base})", params).fetchone()[0]
    order = " ORDER BY v.record_id"
    rows = con.execute(base + order + (" LIMIT ? OFFSET ?" if limit is not None else ""),
                       [*params, limit, offset] if limit is not None else params).fetchall()
    items = []
    for row in rows:
        item = dict(row)
        item["provisional"] = bool(item["provisional"])
        item["source_types"] = item["source_types"].split(",") if item["source_types"] else []
        item["pdb_ids"] = item["pdb_ids"].split(",") if item["pdb_ids"] else []
        items.append(item)
    return items, total


def stats(con: sqlite3.Connection) -> dict:
    meta = snapshot(con)
    items, total = list_records(con, {}, limit=None)
    return {
        "snapshot_id": meta["snapshot_id"], "status": meta["status"],
        "record_count": total, "state_count": sum(item["state_count"] for item in items),
        "rna_types": dict(sorted(Counter(item["rna_type"] or "Unknown" for item in items).items())),
        "trigger_types": dict(sorted(Counter(item["trigger_type"] or "Unknown" for item in items).items())),
        "source_types": dict(sorted(Counter(source for item in items for source in item["source_types"]).items())),
        "change_classes": {
            "formal": sum(item["formal_delta"] > 0 for item in items),
            "extended": sum(item["formal_delta"] == 0 and item["extended_delta"] > 0 for item in items),
            "none": sum(item["formal_delta"] == 0 and item["extended_delta"] == 0 for item in items),
        },
        "organisms": sorted({item["organism"] for item in items if item["organism"]}),
        "featured": items[:4],
    }


def raw_record(con: sqlite3.Connection, record_id: str) -> tuple[bytes, str] | None:
    row = con.execute("SELECT raw_json_blob,raw_sha256 FROM transition_record WHERE record_id=?", (record_id,)).fetchone()
    return (bytes(row[0]), row[1]) if row else None


def _display_strings(state: dict) -> tuple[str, str, list[int]]:
    residues = state.get("residues", [])
    dbn = (state.get("secondary_structure") or {}).get("dbn") or ""
    symbols = dbn.replace("&", "")
    if len(symbols) != len(residues):
        raise ValueError(f"{state['state_id']}: DBN/residue length mismatch")
    sequence: list[str] = []
    structure: list[str] = []
    breaks: list[int] = []
    previous = None
    for index, residue in enumerate(residues):
        chain = residue["chain_id"]
        if previous is not None and chain != previous:
            sequence.append("&")
            structure.append("&")
            breaks.append(index)
        sequence.append(residue.get("parent_base") or "N")
        structure.append(symbols[index])
        previous = chain
    return "".join(sequence), "".join(structure), breaks


def detail(con: sqlite3.Connection, record_id: str) -> dict | None:
    raw = raw_record(con, record_id)
    if raw is None:
        return None
    data = json.loads(raw[0])
    metrics = {row["tier"]: dict(row) for row in con.execute(
        "SELECT metric_version,tier,scope,comparable_residue_count,gained,lost,delta FROM record_metric WHERE record_id=?", (record_id,))}
    states = []
    for ordinal, state in enumerate(data["states"]):
        sequence, dbn, breaks = _display_strings(state)
        display = state.get("secondary_structure") or {}
        states.append({
            "ordinal": ordinal, "state_id": state["state_id"], "state_class": state.get("state_class"),
            "source_type": state["source_type"], "structure_basis": state["structure_basis"],
            "pdb_id": state.get("pdb_id"), "pdb_role": state.get("pdb_role"),
            "method": state.get("method"), "resolution": state.get("resolution"),
            "construct_note": state.get("construct_note"), "review_status": state.get("status"),
            "sequence": sequence, "dbn": dbn, "n_nts": len(state.get("residues", [])),
            "chain_count": len(state.get("chains", [])), "chain_breaks": breaks,
            "display_tool": display.get("tool"), "display_extraction_method": display.get("extraction_method"),
            "display_pair_count": display.get("n_pairs_formal"),
        })
    citations = {}
    for ev in data["evidence"]:
        c = ev.get("citation")
        if c and c.get("cite_id"):
            citations[c["cite_id"]] = c
    return {
        "snapshot_id": snapshot(con)["snapshot_id"], "record_id": record_id,
        "schema_version": data["schema_version"], "provisional": data["provisional"],
        "review_status": data["transition"]["status"], "raw_sha256": raw[1],
        "rna": {key: data["rna"].get(key) for key in ("rna_id", "name", "rna_type", "organism", "rfam_acc", "description")},
        "reference_sequence": (data["rna"].get("sequence") or {}).get("seq"),
        "transition": {key: data["transition"].get(key) for key in ("pair_type", "trigger_type", "trigger_detail", "causal_link", "mechanism_class", "is_negative_control", "direction", "functional_effect")},
        "states": states, "metrics": metrics,
        "evidence": [{key: ev.get(key) for key in ("ev_id", "ev_type", "source_class", "strength", "function_strength", "locator", "description", "cite_id")} for ev in data["evidence"]],
        "citations": list(citations.values()),
        "provenance": [{key: rev.get(key) for key in ("prov_id", "revision", "generated_at", "generated_by", "reason")} for rev in data["provenance"]],
    }


def compare(con: sqlite3.Connection, record_id: str, tier: str) -> dict | None:
    states = con.execute("SELECT state_id FROM transition_state WHERE record_id=? ORDER BY ordinal", (record_id,)).fetchall()
    if not states:
        return None
    first, last = states[0][0], states[-1][0]
    def positions(state_id: str) -> set[tuple[str, int]]:
        return {(row[0], row[1]) for row in con.execute(
            "SELECT chain_role,ref_pos FROM state_residue WHERE state_id=? AND ref_pos IS NOT NULL", (state_id,))}
    shared = positions(first) & positions(last)
    def pairs(state_id: str) -> set[tuple[tuple[str, int], tuple[str, int]]]:
        rows = con.execute("""SELECT p.chain_role_a,p.ref_pos_a,p.chain_role_b,p.ref_pos_b
            FROM annotation_pair p JOIN structure_annotation a
              ON a.snapshot_id=p.snapshot_id AND a.state_id=p.state_id AND a.ss_id=p.ss_id
            WHERE p.state_id=? AND p.tier=? AND a.role='adopted' AND a.representation_level='pair'""", (state_id, tier))
        return {((r[0], r[1]), (r[2], r[3])) for r in rows
                if (r[0], r[1]) in shared and (r[2], r[3]) in shared}
    before, after = pairs(first), pairs(last)
    metric = con.execute("SELECT * FROM record_metric WHERE record_id=? AND tier=?", (record_id, tier)).fetchone()
    if metric is None or (len(shared), len(after-before), len(before-after)) != (metric["comparable_residue_count"], metric["gained"], metric["lost"]):
        raise RuntimeError(f"Stored and recomputed metrics disagree for {record_id}/{tier}")
    def serialize(values: set) -> list[dict]:
        return [{"a": {"chain_role": a[0], "ref_pos": a[1]}, "b": {"chain_role": b[0], "ref_pos": b[1]}}
                for a, b in sorted(values)]
    return {"record_id": record_id, "tier": tier, "metric_version": metric["metric_version"],
            "scope": metric["scope"], "state_from": first, "state_to": last,
            "comparable_residue_count": len(shared), "gained": len(after-before),
            "lost": len(before-after), "delta": len(after-before)+len(before-after),
            "gained_pairs": serialize(after-before), "lost_pairs": serialize(before-after)}
