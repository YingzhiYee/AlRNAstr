# API contract

Base URL in local development: `http://127.0.0.1:8000`. Open `/docs` for generated OpenAPI documentation. All data endpoints are read-only and versioned under `/api/v1`.

The current `snapshot_id` is `audit-snapshot-2026-12-10`, with `status=candidate`. This is a provisional dataset and should not be described as the public release.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Service and snapshot status |
| `GET /api/v1/stats` | Snapshot counts, RNA types, triggers, structure sources, pair-change classes, filter options |
| `GET /api/v1/records` | Search and paginated record summaries |
| `GET /api/v1/records/{record_id}` | RNA, ordered states, state-specific display sequences/DBNs, metrics, record-level evidence/citations, provenance |
| `GET /api/v1/records/{record_id}/compare?tier=formal` | Mapped pair gains/losses for `formal` or `extended` annotations |
| `GET /api/v1/records/{record_id}/raw` | Original JSON bytes, with `X-Content-SHA256` response header |
| `GET /api/v1/download?format=csv` | Filtered summary CSV or filtered raw-record JSON bundle |

`/api/v1/records` accepts `q`, `rna_type`, `trigger_type`, `organism`, `source_type`, `change_class`, `limit` (1–100), and `offset`. `q` searches record ID, RNA name, organism, reference sequence, trigger detail, citation DOI/title, and PDB ID. `change_class` is one of `formal` (>0 formal changes), `extended` (0 formal and >0 extended changes), or `none` (0 in both tiers). The download endpoint accepts the same filters except pagination.

Example calls:

```bash
curl 'http://127.0.0.1:8000/api/v1/records?rna_type=ribozyme&limit=5'
curl 'http://127.0.0.1:8000/api/v1/records?q=6VUH'
curl 'http://127.0.0.1:8000/api/v1/records/TRS000001'
curl 'http://127.0.0.1:8000/api/v1/records/TRS000001/compare?tier=extended'
curl -OJ 'http://127.0.0.1:8000/api/v1/download?format=csv&trigger_type=ligand'
```

Comparison counts use the first and last ordered states. Pair endpoints are `(chain_role, ref_pos)` identifiers. Only residue positions mapped in **both** states enter the comparison; the result includes `comparable_residue_count`, the gained/lost pair arrays, and `metric_version`. This comparison is calculated from the adopted pair annotations, not from the display DBN or ViennaRNA's DBN distance.

The detail response keeps `states[]` in source order. Its `sequence` and `dbn` fields insert `&` at true chain boundaries for Forna display and have matching lengths after removing `&`. `reference_sequence` is a separate RNA-level sequence and may differ in length from either state construct. The original JSON remains available from `/raw` with its source formatting and SHA-256 intact.

Unrecognized record IDs return 404; invalid tier, format, filter class, or pagination returns 422. The API never returns placeholder paper-to-state links: current citations are record-level until reviewed.
