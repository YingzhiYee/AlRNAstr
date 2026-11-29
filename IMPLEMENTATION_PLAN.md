# RNA Switch Database Implementation Plan

## 1. Project Structure and Dependencies

Implementation:
- Replace the Flask-only prototype with a FastAPI backend and Vite React frontend.
- Add backend dependencies for FastAPI, SQLAlchemy, pandas/openpyxl, and test tooling.
- Add frontend dependencies for React, Vite, TypeScript, and build tooling.

Modified files:
- `requirements.txt`
- `package.json`
- `frontend/*`
- `backend/*`
- `README.md`

Expected result:
- Local backend and frontend have clear install/run commands.

Verification:
- `python -m pip install -r requirements.txt`
- `npm install`
- `npm run build`

## 2. Database Model and Runtime Configuration

Implementation:
- Add `rna_switch` SQLAlchemy model with all requested fields and timestamps.
- Use `DATABASE_URL` for PostgreSQL in production.
- Use local SQLite fallback at `sqlite:///./rna_switches.db` when `DATABASE_URL` is not set.

Modified files:
- `backend/app/config.py`
- `backend/app/database.py`
- `backend/app/models.py`

Expected result:
- Database tables can be created in SQLite locally and PostgreSQL when configured.

Verification:
- `python -m backend.scripts.import_excel --reset --database-url sqlite:///./rna_switches.db`

## 3. Excel Import and Validation

Implementation:
- Import `data/structure switch.xlsx`.
- Drop empty rows and rows missing core fields: `name`, `species`, `sequence`, `on_state`, `off_state`.
- Normalize whitespace and sequence characters.
- Map old `name` to both `switch_name` and `inducer`.
- Leave missing metadata fields as `NULL`.

Modified files:
- `backend/app/services/importer.py`
- `backend/scripts/import_excel.py`

Expected result:
- 28 complete records import from the current workbook.

Verification:
- `python -m backend.scripts.import_excel --reset`
- Confirm output reports `imported=28`.

## 4. Backend API

Implementation:
- Implement `/api/switches`, `/api/search`, `/api/filter`, `/api/switch/{id}`, `/api/download`, and `/api/compare/{id}`.
- Add pagination, search, filter options, homepage stats, detail responses, and file exports.
- Enforce strict ViennaRNA behavior for compare: missing dependency returns `503`.

Modified files:
- `backend/app/main.py`
- `backend/app/schemas.py`
- `backend/app/services/downloads.py`
- `backend/app/services/vienna.py`

Expected result:
- All required API endpoints return documented JSON or downloadable files.

Verification:
- `pytest`
- `uvicorn backend.app.main:app --reload`
- Manual smoke requests against `http://127.0.0.1:8000/api/filter`

## 5. Frontend UI

Implementation:
- Add homepage with stats and quick case cards.
- Add search/filter list page.
- Add detail page with RNA metadata, two structure states, dot-bracket visual blocks, compare result/error handling, and download controls.
- Use `VITE_API_BASE_URL`, defaulting to local FastAPI.

Modified files:
- `frontend/src/*`

Expected result:
- Users can browse, search, inspect details, and download data locally.

Verification:
- `npm run build`
- Run backend and `npm run dev`, then open the Vite local URL.

## 6. Tests and Documentation

Implementation:
- Add tests for import, required endpoints, downloads, not-found handling, and strict ViennaRNA dependency behavior.
- Update README with local setup, import, run, and validation commands.

Modified files:
- `tests/*`
- `README.md`

Expected result:
- The app is locally reproducible from a clean checkout plus the Excel data file.

Verification:
- `pytest`
- `npm run build`

