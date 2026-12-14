# API contract

Local base URL: `http://127.0.0.1:8000`. `/docs` serves generated OpenAPI documentation. All data endpoints are read-only under `/api/v1`. The present `snapshot_id` is `audit-snapshot-2026-12-10`, with `status=candidate`; it is not a public release.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Service and snapshot status |
| `GET /api/v1/stats` | Snapshot counts, categories, exact metric/length distributions, evidence/annotation counts, valid and missing denominators |
| `GET /api/v1/stats/download` | Exact statistics JSON for figures and audit |
| `GET /api/v1/publications?q=...` | DOI/PMID grouped citations with record links and metadata-conflict flag |
| `GET /api/v1/schema` | Supplied v0.5.0 JSON Schema bytes |
| `GET /api/v1/records` | Search and server-paginated record summaries |
| `GET /api/v1/records/{record_id}` | RNA, ordered states, display sequences/DBNs, metrics, evidence, citations and provenance |
| `GET /api/v1/records/{record_id}/compare?tier=formal` | First/last pair gains, losses and shared pairs for `formal` or `extended` |
| `GET /api/v1/records/{record_id}/raw` | Original JSON bytes and `X-Content-SHA256` header |
| `GET /api/v1/download?format=csv` | Full-query summary CSV or raw-record JSON bundle |

`/records` accepts `q`, `sequence`, `rna_type`, `trigger_type`, `organism`, `source_type`, `change_class`, `sort`, `order`, `limit` (1–100) and `offset`. `q` searches record/RNA IDs, name/aliases, gene, Rfam, organism, trigger detail, citation DOI/title/PMID and PDB ID. `%`, `_` and backslash are literal characters. `sequence` is a case-insensitive literal substring of the supplied RNA reference sequence; it does not convert T/U or perform similarity matching. Filters combine with AND. `change_class` is `formal` (>0 formal), `extended` (0 formal and >0 extended), or `none` (0 in both). Missing metrics are excluded from these three classes.

`sort` is restricted to record ID, RNA name/type, organism, trigger, sequence length and formal/extended delta; `order=asc|desc`. Record ID is the stable tie-breaker. `/download` accepts the same filters and ordering without pagination and includes **all** matches.

```bash
curl 'http://127.0.0.1:8000/api/v1/records?rna_type=ribozyme&limit=5'
curl 'http://127.0.0.1:8000/api/v1/records?q=6VUH'
curl 'http://127.0.0.1:8000/api/v1/records?sequence=GGGAG&sort=formal_delta&order=desc&limit=20&offset=20'
curl 'http://127.0.0.1:8000/api/v1/records/TRS000001/compare?tier=extended'
curl 'http://127.0.0.1:8000/api/v1/publications?q=preQ1'
curl -OJ 'http://127.0.0.1:8000/api/v1/download?format=csv&trigger_type=ligand'
```

Comparison counts use the first and last ordered states. Pair endpoints are `(chain_role, ref_pos)`. Only positions mapped in both states enter the calculation. From sets A and B: gained=`|B−A|`, lost=`|A−B|`, shared=`|A∩B|`, delta=gained+lost. Formal and extended are separate tiers. Metric version is `audit-shared-mapped-v1`. A missing adopted pair annotation, uncurated agent extraction or no shared mapped positions gives null counts and `unavailable_reason`; it does not imply zero. The display DBN and its pair count do not define the comparison metric.

Detail `states[]` preserves source order. If a valid display DBN exists, `sequence` and `dbn` insert `&` at actual chain boundaries for Forna. Otherwise `dbn=null` and no diagram is drawn. `reference_sequence` is RNA-level and can differ from either construct. Current citation links are record-level; state-specific attribution is not inferred. Raw JSON retains source formatting, `_v3` metadata and its SHA-256.

Unknown record IDs return 404. Invalid tier, format, class, sort, order or pagination returns 422.
