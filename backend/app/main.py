from __future__ import annotations

import csv
import io
import json
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.app import store
from backend.app.config import ROOT, get_settings
from backend.app.schemas import Comparison, PaginatedRecords, RecordDetail, StatsResponse


settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    with store.connection() as con:
        store.snapshot(con)
    yield


app = FastAPI(
    title=settings.app_name,
    description="Versioned RNA structural-transition records. The current snapshot is provisional and is not a public release.",
    version="0.2.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)


def filters(q: str | None, sequence: str | None, rna_type: str | None, trigger_type: str | None,
            organism: str | None, source_type: str | None, change_class: str | None) -> dict[str, str | None]:
    return dict(q=q, sequence=sequence, rna_type=rna_type, trigger_type=trigger_type,
                organism=organism, source_type=source_type, change_class=change_class)


@app.get("/api/health")
def health() -> dict:
    with store.connection() as con:
        meta = store.snapshot(con)
    return {"status": "ok", "snapshot_id": meta["snapshot_id"], "dataset_status": meta["status"]}


@app.get("/api/v1/stats", response_model=StatsResponse)
def get_stats() -> dict:
    with store.connection() as con:
        return store.stats(con)


@app.get("/api/v1/records", response_model=PaginatedRecords)
def get_records(
    q: str | None = None,
    sequence: str | None = None,
    rna_type: str | None = None,
    trigger_type: str | None = None,
    organism: str | None = None,
    source_type: str | None = None,
    change_class: str | None = Query(default=None, pattern="^(formal|extended|none)$"),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    sort: str = Query(default="record_id", pattern="^(record_id|rna_name|rna_type|organism|trigger_type|formal_delta|extended_delta|sequence_length)$"),
    order: str = Query(default="asc", pattern="^(asc|desc)$"),
) -> dict:
    with store.connection() as con:
        items, total = store.list_records(con, filters(q, sequence, rna_type, trigger_type, organism, source_type, change_class), limit, offset, sort, order)
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@app.get("/api/v1/records/{record_id}/raw")
def get_raw_record(record_id: str) -> Response:
    with store.connection() as con:
        raw = store.raw_record(con, record_id)
    if raw is None:
        raise HTTPException(404, "Record not found")
    return Response(raw[0], media_type="application/json", headers={"X-Content-SHA256": raw[1]})


@app.get("/api/v1/records/{record_id}/compare", response_model=Comparison)
def compare_record(record_id: str, tier: str = Query(default="formal", pattern="^(formal|extended)$")) -> dict:
    with store.connection() as con:
        result = store.compare(con, record_id, tier)
    if result is None:
        raise HTTPException(404, "Record not found")
    return result


@app.get("/api/v1/records/{record_id}", response_model=RecordDetail)
def get_record(record_id: str) -> dict:
    with store.connection() as con:
        result = store.detail(con, record_id)
    if result is None:
        raise HTTPException(404, "Record not found")
    return result


@app.get("/api/v1/download")
def download(
    format: str = Query(default="csv", pattern="^(csv|json)$"),
    q: str | None = None,
    sequence: str | None = None,
    rna_type: str | None = None,
    trigger_type: str | None = None,
    organism: str | None = None,
    source_type: str | None = None,
    change_class: str | None = Query(default=None, pattern="^(formal|extended|none)$"),
    sort: str = Query(default="record_id", pattern="^(record_id|rna_name|rna_type|organism|trigger_type|formal_delta|extended_delta|sequence_length)$"),
    order: str = Query(default="asc", pattern="^(asc|desc)$"),
) -> Response:
    with store.connection() as con:
        meta = store.snapshot(con)
        items, _ = store.list_records(con, filters(q, sequence, rna_type, trigger_type, organism, source_type, change_class), limit=None, sort=sort, order=order)
        if format == "json":
            records = [json.loads(store.raw_record(con, item["record_id"])[0]) for item in items]
            content = json.dumps({"snapshot_id": meta["snapshot_id"], "status": meta["status"], "records": records}, ensure_ascii=False).encode("utf-8")
            return Response(content, media_type="application/json", headers={"Content-Disposition": 'attachment; filename="rna_transitions_candidate.json"'})
    output = io.StringIO()
    columns = ["record_id", "rna_name", "rna_type", "organism", "trigger_type", "trigger_detail",
               "state_count", "pdb_ids", "formal_delta", "extended_delta", "review_status", "provisional", "snapshot_id"]
    writer = csv.DictWriter(output, fieldnames=columns)
    writer.writeheader()
    for item in items:
        writer.writerow({key: ";".join(item[key]) if isinstance(item.get(key), list) else item.get(key) for key in columns})
    return Response(output.getvalue().encode("utf-8-sig"), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="rna_transitions_candidate.csv"'})


@app.get("/api/v1/publications")
def get_publications(q: str = "") -> dict:
    with store.connection() as con:
        meta = store.snapshot(con)
        items = store.publications(con, q)
    return {"snapshot_id": meta["snapshot_id"], "status": meta["status"], "total": len(items), "items": items}


@app.get("/api/v1/stats/download")
def download_stats() -> Response:
    with store.connection() as con:
        payload = store.stats(con)
    return Response(json.dumps(payload, ensure_ascii=False).encode("utf-8"), media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="rna_transitions_candidate_statistics.json"'})


@app.get("/api/v1/schema")
def download_schema() -> Response:
    path = ROOT / "data_release" / "snapshot" / "schema.v0.5.0.json"
    return Response(path.read_bytes(), media_type="application/schema+json",
                    headers={"Content-Disposition": 'attachment; filename="schema.v0.5.0.json"'})


# The production container includes the built React site. Local development can
# continue to use Vite without requiring a frontend build for API-only runs.
if (ROOT / "dist").is_dir():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="site")
