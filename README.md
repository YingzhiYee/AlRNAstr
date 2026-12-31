# RNA Structural Transitions

A React website and FastAPI API for evidence-linked RNA structural-transition records. The default public dataset is a **21-record candidate snapshot** with 42 structure states. It remains provisional pending source review; the interface labels it accordingly.

The website provides Home, Browse, Publications, Statistics, Download, Help, and stable record detail links. It presents ordered states, PDB or literature sources, supplied secondary-structure diagrams, formal and extended base-pair changes on shared mapped residues, record-level evidence, citations, and original JSON. [API_DESIGN.md](API_DESIGN.md) documents the read-only contract. The former Excel source is retained only at `data/legacy/structure switch.xlsx` for historical comparison.

## Frozen release support

The [frozen release guide](FROZEN_RELEASE.md) covers the separate v1.2.1 viewer, verified data loading, private deployment and reader API. The frozen dataset is distributed separately. The setup below runs the original public candidate.

## Public candidate preview

- [Website](https://alrnastr-transitions.onrender.com/)
- [API documentation](https://alrnastr-transitions.onrender.com/docs)
- [Example record](https://alrnastr-transitions.onrender.com/?record=TRS000001)
- [Download summary CSV](https://alrnastr-transitions.onrender.com/api/v1/download?format=csv)

This is a public preview of the provisional `audit-snapshot-2026-12-10` dataset, not the reviewed research release. The free Render instance can spin down after inactivity, so the first request may take longer.

## Local setup

Backend (Python 3.12 or newer):

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python data_release/builder/build_db.py
.venv/bin/uvicorn backend.app.main:app --reload
```

Open `http://127.0.0.1:8000/docs` for the interactive API documentation. The builder reads the checked-in snapshot, verifies file hashes and schema, and writes `data_release/builder/candidate_dataset.sqlite`. The database is generated and ignored by Git. To rebuild into a different path, pass `--db /path/to/new.sqlite` and set `DATASET_DB_PATH` to that path for the API.

For a supervisor review on one local origin after `npm run build`, open `http://127.0.0.1:8000/`. Use `--port 8001` if port 8000 is occupied.

Frontend (Node.js 22 or newer):

```bash
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. The default API origin is `http://127.0.0.1:8000`; set `VITE_API_BASE_URL` before `npm run dev` or `npm run build` to use another backend.

## Verification

```bash
.venv/bin/pytest -q
npm run test:render
npm run build
.venv/bin/python scripts/export_candidate_statistics.py
```

The renderer check feeds all 42 state-specific sequences and extended DBNs into Forna and compares its parsed pairs with the source DBNs. This catches omitted pseudoknot bracket types and chain-break shifts. API/builder tests cover all raw-byte hashes, escaped search, pagination beyond 100 synthetic records, three states, null metrics, publications, statistics, downloads and foreign keys.

## Deployment

`Dockerfile` builds the read-only SQLite query database and the React site into one image. The same origin serves the site at `/`, the API at `/api/v1/`, and interactive API documentation at `/docs`. The production frontend uses relative API URLs by default, so it needs no separate API origin. `render.yaml` configures a single Render web service with a free compute plan and automatic deploys disabled. Its SQLite file is rebuilt into the image on every deployment; the service never writes research data at runtime. Free Render services can sleep after inactivity, so this plan is for preview rather than a paper's stable public endpoint. See [Render's current free-service limits](https://render.com/docs/free) before choosing a publication plan.

The manual [GitHub Pages workflow](.github/workflows/pages.yml) remains available if the frontend should be served separately. It requires a repository variable named `VITE_API_BASE_URL` pointing to the published backend. `VITE_BASE_PATH` sets its path prefix. GitHub Pages cannot serve Python, so it cannot host the FastAPI endpoints itself. Final research release still needs a reviewed dataset snapshot and a code/data license decision.

## Data interpretation

The diagram uses each state's own `residues[].parent_base` sequence and display DBN. The pair-change metrics come from the adopted pair annotations after restricting both states to shared mapped residues. Display DBN pair counts and adopted annotation counts are not assumed to match. The candidate citation list supports the record as a whole; state-specific paper attribution will be added only after curation.

The earlier Excel importer and ViennaRNA DBN-distance endpoint were removed from the active API because the new records require mapped pair comparison, including pseudoknots and differing constructs. Raw records and hashes remain available through the API.
