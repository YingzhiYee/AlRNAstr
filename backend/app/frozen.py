"""Review-only API. Only catalogued records can reach any response."""

import base64
import csv
import io
import os
import secrets
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from .config import ROOT
from .release import RELEASE, VERSION, require
from .release_source import load_catalog


@asynccontextmanager
async def lifespan(app):
    access = os.getenv("RNA_ACCESS", "local")
    require(access in {"local", "private", "public"}, "access mode")
    password = os.getenv("RNA_REVIEW_PASSWORD", "")
    require(access != "private" or len(password) >= 16, "private password")
    app.state.access = access
    app.state.auth = b"Basic " + base64.b64encode(("review:" + password).encode())
    app.state.catalog = load_catalog()
    yield


app = FastAPI(title=f"RNA transitions · {RELEASE}", lifespan=lifespan)


@app.middleware("http")
async def protect(request: Request, call_next):
    access = app.state.access
    if request.url.path != "/api/health":
        if access == "local" and (
            not request.client
            or request.client.host not in ("127.0.0.1", "::1", "testclient")
            or request.url.hostname
            not in ("localhost", "127.0.0.1", "::1", "testserver")
        ):
            return Response(status_code=403)
        if access == "private" and not secrets.compare_digest(
            request.headers.get("Authorization", "").encode(), app.state.auth
        ):
            return Response(
                status_code=401,
                headers={"WWW-Authenticate": 'Basic realm="RNA review"'},
            )
    response = await call_next(request)
    if access != "public":
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["X-Robots-Tag"] = "noindex"
    return response


Scope = Literal[
    "website",
    "multiple",
    "partial",
    "noncanonical",
    "tested",
    "inferred_only",
    "not_tested",
]


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    q: str = ""
    sequence: str = ""
    system_class: str = ""
    scope: Scope = "website"
    organism: str = ""
    rna_type: str = ""
    trigger_type: str = ""
    evidence_basis: str = ""
    source: str = ""
    sort: Literal["record_id", "name", "delta_bp", "delta_ext", "sequence_length"] = (
        "record_id"
    )
    order: Literal["asc", "desc"] = "asc"


class Browse(Filters):
    limit: int = Field(20, ge=1, le=100)
    offset: int = Field(0, ge=0)


class Download(Filters):
    format: Literal["csv", "json"] = "csv"


def selected(f):
    items = app.state.catalog.filter(
        **f.model_dump(exclude={"limit", "offset", "format", "sort", "order"})
    )

    def order(row):
        value = row[f.sort]
        return value.casefold() if isinstance(value, str) else value

    return sorted(items, key=order, reverse=f.order == "desc")


@app.get("/api/health")
def health():
    return dict(
        status="ok", snapshot_id=VERSION, dataset_status="frozen", release=RELEASE
    )


@app.get("/api/v1/records")
def browse(f: Annotated[Browse, Query()]):
    items = selected(f)
    return dict(
        snapshot_id=VERSION,
        total=len(items),
        items=items[f.offset : f.offset + f.limit],
    )


def view(tid, segment):
    item = app.state.catalog.views.get((tid, segment))
    if item is None:
        raise HTTPException(404, "Record or segment unavailable.")
    return item


@app.get("/api/v1/records/{tid}")
def detail(tid: str, segment: int = Query(0, ge=0)):
    return dict(
        **view(tid, segment), **app.state.catalog.details[tid], segment_index=segment
    )


@app.get("/api/v1/records/{tid}/download")
def download_record(tid: str, segment: int = Query(0, ge=0)):
    item = detail(tid, segment)
    return JSONResponse(
        item,
        headers={
            "Content-Disposition": f'attachment; filename="{RELEASE}-{tid}-{segment}.json"'
        },
    )


@app.get("/api/v1/records/{tid}/compare")
def comparison(
    tid: str, segment: int = Query(0, ge=0), mode: Literal["normal", "all"] = "normal"
):
    return dict(
        **view(tid, segment)["comparisons"][mode],
        record_id=tid,
        segment_index=segment,
        snapshot_id=VERSION,
        release=RELEASE,
    )


@app.get("/api/v1/publications")
def publications(q: str = "", scope: Scope = "website"):
    catalog = app.state.catalog
    allowed = {r["record_id"] for r in catalog.filter(scope=scope)}
    items = []
    for p in catalog.papers.values():
        records = [tid for tid in p["records"] if tid in allowed]
        item = dict(p, records=records)
        if (
            records
            and q.strip().casefold() in " ".join(map(str, item.values())).casefold()
        ):
            items.append(item)
    return dict(snapshot_id=VERSION, items=items, total=len(items))


@app.get("/api/v1/stats")
def stats(scope: Scope = "website"):
    return app.state.catalog.stats(scope)


@app.get("/api/v1/stats/download")
def download_stats(scope: Scope = "website"):
    return JSONResponse(
        stats(scope),
        headers={
            "Content-Disposition": f'attachment; filename="stats-{VERSION}-{scope}.json"'
        },
    )


def csv_value(v):
    if isinstance(v, list):
        v = " | ".join(v)
    if isinstance(v, str) and v.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + v
    return v


@app.get("/api/v1/download")
def download(f: Annotated[Download, Query()]):
    rows = selected(f)
    headers = {
        "Content-Disposition": f'attachment; filename="rna-{RELEASE}-{f.scope}.{f.format}"'
    }
    if f.format == "json":
        return JSONResponse(
            dict(snapshot_id=VERSION, scope=f.scope, items=rows), headers=headers
        )
    out = io.StringIO()
    writer = csv.writer(out)
    keys = list(next(iter(app.state.catalog.summaries.values())))
    writer.writerow(keys)
    writer.writerows([csv_value(r[k]) for k in keys] for r in rows)
    return Response(
        out.getvalue().encode("utf-8-sig"), headers=headers, media_type="text/csv"
    )


if (ROOT / "dist-frozen").is_dir():
    app.mount("/", StaticFiles(directory=ROOT / "dist-frozen", html=True))
