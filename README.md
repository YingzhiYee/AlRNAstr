# AlRNAstr

RNA Switch Database Web Platform: a local-first FastAPI + React database for curated RNA switch records, seeded from `data/structure switch.xlsx`.

## What Is Included

- FastAPI backend with SQLite fallback and PostgreSQL support through `DATABASE_URL`.
- Excel importer for the current `structure switch.xlsx` source.
- Search, filter, detail, compare, and download APIs.
- React/Vite frontend for homepage stats, quick cases, browsing, detail views, and downloads.
- Strict ViennaRNA behavior for structure distance: `/api/compare/{id}` returns `503` until the `RNA` Python package is installed.

## Backend Setup

Create a local virtual environment:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements.txt
```

If local certificate configuration blocks PyPI, use your normal Python certificate fix. As a temporary local workaround:

```bash
.venv/bin/python -m pip install --trusted-host pypi.org --trusted-host files.pythonhosted.org -r requirements.txt
```

Import the workbook into the default local SQLite database:

```bash
.venv/bin/python -m backend.scripts.import_excel --reset
```

Run the API:

```bash
.venv/bin/uvicorn backend.app.main:app --reload
```

Open API docs at `http://127.0.0.1:8000/docs`.

## PostgreSQL

For production or server-backed local testing, set `DATABASE_URL` before running the importer/API:

```bash
export DATABASE_URL="postgresql+psycopg://user:password@localhost:5432/rna_switches"
.venv/bin/python -m backend.scripts.import_excel --reset
.venv/bin/uvicorn backend.app.main:app --reload
```

Install a PostgreSQL driver such as `psycopg` if your deployment uses PostgreSQL.

## Frontend Setup

Install dependencies:

```bash
npm install
```

Run the frontend:

```bash
npm run dev
```

The frontend defaults to `http://127.0.0.1:8000`. Override the API base URL if needed:

```bash
VITE_API_BASE_URL=http://127.0.0.1:8000 npm run dev
```

## Validation

Backend tests:

```bash
.venv/bin/pytest
```

Frontend production build:

```bash
npm run build
```

Expected current import result:

- `imported=28`
- `skipped=2`

The skipped rows are incomplete rows in the old workbook.

## API Documentation

See `API_DESIGN.md` for request/response details and `IMPLEMENTATION_PLAN.md` for the implementation checklist.
