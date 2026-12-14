#!/usr/bin/env python3
"""Build a read-only query prototype from the frozen candidate snapshot."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import sqlite3
from pathlib import Path

from jsonschema import Draft202012Validator


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SNAPSHOT = ROOT / "snapshot"
METRIC_VERSION = "audit-shared-mapped-v1"


def sha256(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def as_bool(value: bool | None) -> int | None:
    return None if value is None else int(value)


def mapped_positions(state: dict) -> set[tuple[str, int]]:
    return {(residue.get("chain_role"), residue["ref_pos"]) for residue in state.get("residues", []) if residue.get("ref_pos") is not None}


def normalized_pairs(state: dict, tier: str, shared: set[tuple[str, int]]) -> set[tuple] | None:
    annotations = [a for a in state.get("annotations", []) if a.get("role") == "adopted" and a.get("representation_level") == "pair"]
    # An uncurated agent extraction, or a helix/region annotation, cannot
    # supply the exact reference-position pairs required by this metric.
    annotations = [a for a in annotations if a.get("claim_origin") != "agent_extracted" or a.get("review_status") == "curated"]
    if len(annotations) != 1:
        return None
    aliases = {chain["chain_id"]: chain["role"] for chain in state["chains"]}
    pairs = set()
    for pair in annotations[0].get(f"{tier}_pairs", []):
        endpoints = tuple(sorted(((aliases.get(pair["chain_a"], pair["chain_a"]), pair["ref_pos_a"]), (aliases.get(pair["chain_b"], pair["chain_b"]), pair["ref_pos_b"]))))
        if all(endpoint in shared for endpoint in endpoints):
            pairs.add(endpoints)
    return pairs


def build(database_path: Path) -> None:
    if database_path.exists():
        raise SystemExit(f"Refusing to overwrite existing database: {database_path}")
    manifest = json.loads((SNAPSHOT / "manifest.json").read_text(encoding="utf-8"))
    schema = json.loads((SNAPSHOT / "schema.v0.5.0.json").read_text(encoding="utf-8"))
    validator = Draft202012Validator(schema)
    if sha256((SNAPSHOT / "schema.v0.5.0.json").read_bytes()) != manifest["schema_sha256"]:
        raise ValueError("Snapshot schema hash mismatch")
    if sha256((SNAPSHOT / "SUMMARY.csv").read_bytes()) != manifest["summary_sha256"]:
        raise ValueError("Snapshot summary hash mismatch")
    if manifest.get("external_metadata_sha256") and sha256((SNAPSHOT / "external_metadata.json").read_bytes()) != manifest["external_metadata_sha256"]:
        raise ValueError("Snapshot external metadata hash mismatch")
    with (SNAPSHOT / "SUMMARY.csv").open(encoding="utf-8-sig", newline="") as source:
        summary = {row["record_id"]: row for row in csv.DictReader(source)}
    filenames = {entry["filename"] for entry in manifest["record_files"]}
    if filenames != {path.name for path in (SNAPSHOT / "records").glob("*.json")}:
        raise ValueError("Snapshot record list differs from manifest")
    database_path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(database_path)
    con.execute("PRAGMA foreign_keys=ON")
    try:
        con.executescript((HERE / "schema.sqlite.sql").read_text(encoding="utf-8"))
        sid = manifest["snapshot_id"]
        con.execute("INSERT INTO dataset_snapshot VALUES (?,?,?,?,?)", (sid, "candidate", manifest["schema_sha256"], manifest["summary_sha256"], manifest["record_count"]))
        seen_rna: dict[str, dict] = {}
        seen_sequence: dict[str, dict] = {}
        seen_state: dict[str, dict] = {}
        for entry in manifest["record_files"]:
            path = SNAPSHOT / "records" / entry["filename"]
            raw = path.read_bytes()
            if sha256(raw) != entry["sha256"]:
                raise ValueError(f"{path.name}: manifest SHA-256 mismatch")
            data = json.loads(raw)
            record_id = data["record_id"]
            if path.stem != record_id or record_id not in summary:
                raise ValueError(f"{path.name}: ID mismatch")
            payload = {key: value for key, value in data.items() if key != "_v3"}
            validator.validate(payload)
            if data["transition"]["trans_id"] != record_id:
                raise ValueError(f"{record_id}: transition ID mismatch")

            rna = data["rna"]
            rna_id = rna["rna_id"]
            if rna_id not in seen_rna:
                seen_rna[rna_id] = rna
                con.execute("INSERT INTO rna VALUES (?,?,?,?,?,?,?,?)", (sid, rna_id, rna["name"], rna.get("rna_type"), rna.get("organism"), rna.get("taxid"), rna.get("rfam_acc"), rna.get("identity_scope")))
            elif seen_rna[rna_id] != rna:
                raise ValueError(f"{rna_id}: conflicting RNA objects")
            sequence = rna.get("sequence")
            if sequence:
                seq_id = sequence["seq_id"]
                if seq_id not in seen_sequence:
                    seen_sequence[seq_id] = sequence
                    con.execute("INSERT INTO rna_sequence VALUES (?,?,?,?,?,?)", (sid, seq_id, rna_id, sequence["seq"], sequence["seq_kind"], len(sequence["seq"])))
                elif seen_sequence[seq_id] != sequence:
                    raise ValueError(f"{seq_id}: conflicting sequence objects")

            transition = data["transition"]
            con.execute(
                "INSERT INTO transition_record VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (sid, record_id, rna_id, data["schema_version"], as_bool(data["provisional"]), transition["status"], transition["pair_type"], transition["trigger_type"], transition.get("trigger_detail"), transition["change_metric"], transition.get("causal_link"), transition.get("mechanism_class"), as_bool(transition.get("is_negative_control")), entry["sha256"], raw, json.dumps(data.get("_v3"), ensure_ascii=False) if "_v3" in data else None),
            )

            for ordinal, state in enumerate(data["states"]):
                state_id = state["state_id"]
                if state_id not in seen_state:
                    seen_state[state_id] = state
                    con.execute("INSERT INTO state VALUES (?,?,?,?,?,?,?,?,?,?)", (sid, state_id, state["source_type"], state["structure_basis"], state.get("state_class"), state.get("pdb_id"), state.get("pdb_role"), state.get("method"), state.get("resolution"), state.get("construct_note")))
                    aliases = {chain["chain_id"]: chain["role"] for chain in state["chains"]}
                    for chain in state["chains"]:
                        con.execute("INSERT INTO state_chain VALUES (?,?,?,?,?,?,?)", (sid, state_id, chain["chain_id"], chain["role"], chain.get("label_asym_id"), chain.get("copy_index"), chain.get("seq_id")))
                    for residue in state.get("residues", []):
                        con.execute(
                            "INSERT INTO state_residue VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                            (sid, state_id, residue["chain_id"], residue["auth_seq_id"], residue.get("ins_code", ""), residue.get("chain_role") or aliases.get(residue["chain_id"]), residue.get("ref_seq_id"), residue.get("ref_pos"), residue.get("mapping_method"), residue.get("mapping_confidence"), as_bool(residue.get("is_observed")), as_bool(residue.get("is_polymer", True))),
                        )
                    for ligand in state.get("ligands", []):
                        con.execute("INSERT INTO state_ligand VALUES (?,?,?,?,?,?)", (sid, state_id, ligand["lig_id"], ligand.get("name"), ligand.get("class"), ligand.get("lig_role")))
                    display = state.get("secondary_structure")
                    if display:
                        con.execute("INSERT INTO display_secondary_structure VALUES (?,?,?,?,?,?,?,?)", (sid, state_id, display["ss_id"], display.get("dbn"), display.get("n_nts"), display.get("n_pairs_formal"), display.get("extraction_method"), display.get("claim_origin")))
                    for annotation in state.get("annotations", []):
                        annotation_id = annotation["ss_id"]
                        con.execute("INSERT INTO structure_annotation VALUES (?,?,?,?,?,?,?,?,?)", (sid, state_id, annotation_id, annotation.get("role"), annotation["tool"], annotation["extraction_method"], annotation["claim_origin"], annotation["representation_level"], annotation.get("review_status")))
                        for tier in ("formal", "extended"):
                            for pair in annotation.get(f"{tier}_pairs", []):
                                endpoints = tuple(sorted(((aliases.get(pair["chain_a"], pair["chain_a"]), pair["ref_pos_a"]), (aliases.get(pair["chain_b"], pair["chain_b"]), pair["ref_pos_b"]))))
                                (role_a, pos_a), (role_b, pos_b) = endpoints
                                con.execute("INSERT INTO annotation_pair VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (sid, state_id, annotation_id, tier, role_a, pos_a, role_b, pos_b, pair["chain_a"], pair["chain_b"], pair.get("bp_family"), pair.get("lw_class"), as_bool(pair.get("is_pseudoknot")), as_bool(pair.get("is_cross_chain"))))
                elif seen_state[state_id] != state:
                    raise ValueError(f"{state_id}: conflicting state objects")
                con.execute("INSERT INTO transition_state VALUES (?,?,?,?)", (sid, record_id, ordinal, state_id))

            citations = {}
            for evidence in data["evidence"]:
                citation = evidence.get("citation")
                if citation and citation.get("cite_id"):
                    cite_id = citation["cite_id"]
                    if cite_id in citations and citations[cite_id] != citation:
                        raise ValueError(f"{record_id}: conflicting citation {cite_id}")
                    citations[cite_id] = citation
            for cite_id, citation in citations.items():
                con.execute("INSERT INTO citation VALUES (?,?,?,?,?,?,?,?,?)", (sid, record_id, cite_id, citation.get("doi"), citation.get("pmid"), citation.get("title"), citation.get("journal"), citation.get("year"), citation.get("authors")))
            for evidence in data["evidence"]:
                con.execute("INSERT INTO evidence VALUES (?,?,?,?,?,?,?,?,?,?)", (sid, record_id, evidence["ev_id"], evidence.get("cite_id"), evidence["ev_type"], evidence["source_class"], evidence.get("strength"), evidence.get("function_strength"), evidence.get("locator"), evidence["description"]))
            for provenance in data["provenance"]:
                con.execute("INSERT INTO provenance_revision VALUES (?,?,?,?,?,?,?,?)", (sid, record_id, provenance["prov_id"], provenance["revision"], provenance["generated_at"], provenance["generated_by"], provenance.get("reason"), json.dumps(provenance, ensure_ascii=False)))
            for ordinal, source in enumerate(data.get("structure_sources", [])):
                con.execute("INSERT INTO structure_source VALUES (?,?,?,?,?,?,?)", (sid, record_id, ordinal, source["role"], source["path"], source.get("sha256"), as_bool(source.get("recoverable"))))

            start, end = data["states"][0], data["states"][-1]
            shared = mapped_positions(start) & mapped_positions(end)
            for tier in ("formal", "extended"):
                a, b = normalized_pairs(start, tier, shared), normalized_pairs(end, tier, shared)
                reason = None if a is not None and b is not None and shared else (
                    "no_shared_mapped_residues" if not shared else "adopted_curated_pair_annotation_unavailable")
                gained, lost = (len(b - a), len(a - b)) if reason is None else (None, None)
                con.execute("INSERT INTO record_metric VALUES (?,?,?,?,?,?,?,?,?,?)", (sid, record_id, METRIC_VERSION, tier, "shared_mapped_residues", len(shared), gained, lost, gained + lost if reason is None else None, reason))
                if tier == "formal" and reason is None:
                    row = summary[record_id]
                    if (gained, lost, gained + lost) != (int(row["新增配对"]), int(row["丢失配对"]), int(row["delta_bp(formal)"])):
                        raise ValueError(f"{record_id}: computed metric differs from SUMMARY.csv")

        if len(summary) != manifest["record_count"]:
            raise ValueError("Summary row count differs from snapshot record count")
        foreign_key_errors = con.execute("PRAGMA foreign_key_check").fetchall()
        if foreign_key_errors:
            raise ValueError(f"Foreign key violations: {foreign_key_errors[:5]}")
        overview = con.execute("SELECT COUNT(*), MIN(state_count), MAX(state_count) FROM v_record_summary").fetchone()
        if overview[0] != manifest["record_count"] or overview[1] < 2:
            raise ValueError(f"Unexpected summary view result: {overview}")
        con.commit()
        counts = {table: con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in ["rna", "rna_sequence", "transition_record", "state", "transition_state", "state_chain", "state_residue", "state_ligand", "display_secondary_structure", "structure_annotation", "annotation_pair", "citation", "evidence", "provenance_revision", "structure_source", "record_metric"]}
        print(json.dumps({"database": str(database_path), "snapshot_id": sid, "metric_version": METRIC_VERSION, "counts": counts, "foreign_key_errors": 0}, ensure_ascii=False, indent=2))
    except Exception:
        con.close()
        database_path.unlink(missing_ok=True)
        raise
    finally:
        try:
            con.close()
        except Exception:
            pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", type=Path, default=HERE / "candidate_dataset.sqlite")
    build(parser.parse_args().db)
