# RNA Switch Database API Design

Base URL for local development: `http://127.0.0.1:8000`

The frontend reads `VITE_API_BASE_URL`; if it is not set, it uses the local FastAPI URL above.

## Shared Data Shape

`RnaSwitchSummary`

```json
{
  "switch_id": 1,
  "switch_name": "FMN(RFN element)",
  "species": "B. subtilis",
  "sequence": "UGUAU...",
  "length": 194,
  "category": null,
  "inducer": "FMN(RFN element)",
  "inducer_type": null,
  "doi": "10.1073/pnas.212628899"
}
```

`RnaSwitchDetail` includes all summary fields plus:

```json
{
  "state_1_name": "on_state",
  "state_1_dot_bracket": "..((((...))))",
  "state_2_name": "off_state",
  "state_2_dot_bracket": "....(((...)))",
  "function": null,
  "publication_year": null,
  "journal": null,
  "remarks": "Source notes",
  "created_at": "2026-06-17T12:00:00Z",
  "updated_at": "2026-06-17T12:00:00Z"
}
```

Old Excel mapping:

| Excel field | Backend field |
| --- | --- |
| `name` | `switch_name`, `inducer` |
| `species` | `species` |
| `sequence` | `sequence`; `length` is computed |
| `on_state` | `state_1_dot_bracket`; `state_1_name = "on_state"` |
| `off_state` | `state_2_dot_bracket`; `state_2_name = "off_state"` |
| `doi` | normalized `doi` |
| `remarks` | `remarks` |

Fields missing from the current workbook stay `null`: `category`, `inducer_type`, `function`, `publication_year`, and `journal`.

## `GET /api/switches`

Returns a paginated list for the list page.

Query parameters:

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `q` | string | no | Searches `switch_name`, `inducer`, `species`, `sequence`, and `doi`. |
| `species` | string | no | Exact species filter. |
| `inducer_type` | string | no | Exact inducer type filter. |
| `category` | string | no | Exact category filter. |
| `limit` | integer | no | Page size, default `25`, max `100`. |
| `offset` | integer | no | Row offset, default `0`. |

Response:

```json
{
  "items": [],
  "total": 28,
  "limit": 25,
  "offset": 0
}
```

Frontend fields: `items`, `total`, `limit`, `offset`, plus each summary item.

Errors:

| Status | Meaning |
| --- | --- |
| `422` | Invalid query parameter. |

## `GET /api/search`

Dedicated search endpoint for sequence, RNA switch name, inducer, species, and DOI search.

Query parameters:

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `q` | string | yes | Search term. |
| `limit` | integer | no | Max results, default `25`, max `100`. |

Response:

```json
{
  "query": "FMN",
  "items": []
}
```

Errors:

| Status | Meaning |
| --- | --- |
| `400` | Empty search query. |
| `422` | Invalid limit. |

## `GET /api/filter`

Returns homepage stats and filter values.

Response:

```json
{
  "stats": {
    "total_switches": 28,
    "species_count": 22,
    "inducer_count": 25,
    "category_count": 0
  },
  "species": ["B. subtilis"],
  "inducer_types": [],
  "categories": [],
  "case_switches": []
}
```

Frontend fields: homepage KPI cards, quick case cards, and list filter dropdown values.

## `GET /api/switch/{id}`

Returns one full RNA switch detail record.

Path parameters:

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | `switch_id` |

Response: `RnaSwitchDetail`

Errors:

| Status | Meaning |
| --- | --- |
| `404` | Switch does not exist. |

## `GET /api/compare/{id}`

Computes structure transition metrics for the detail page.

Path parameters:

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | `switch_id` |

Response:

```json
{
  "switch_id": 1,
  "state_1_name": "on_state",
  "state_2_name": "off_state",
  "secondary_structure_distance": 20,
  "base_pair_distance": 20,
  "method": "ViennaRNA.RNA.bp_distance"
}
```

Errors:

| Status | Meaning |
| --- | --- |
| `404` | Switch does not exist. |
| `503` | ViennaRNA Python package is not installed or unavailable. |
| `422` | Stored dot-bracket structures cannot be compared by ViennaRNA. |

Strict dependency behavior: this endpoint must not silently fall back to a pure-Python distance calculation.

## `GET /api/download`

Exports the dataset in a requested format.

Query parameters:

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `format` | enum | no | `csv`, `xlsx`, `fasta`, or `dotbracket`; default `csv`. |
| `q` | string | no | Same search behavior as `/api/switches`. |
| `species` | string | no | Exact species filter. |
| `inducer_type` | string | no | Exact inducer type filter. |
| `category` | string | no | Exact category filter. |

Response:

| Format | Content-Type | Filename |
| --- | --- | --- |
| CSV | `text/csv` | `rna_switches.csv` |
| XLSX | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` | `rna_switches.xlsx` |
| FASTA | `text/plain` | `rna_switches.fasta` |
| dot-bracket | `text/plain` | `rna_switches.dotbracket.txt` |

Errors:

| Status | Meaning |
| --- | --- |
| `400` | Unsupported format. |

