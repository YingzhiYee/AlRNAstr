from __future__ import annotations

from contextlib import asynccontextmanager
from collections.abc import Iterable

from fastapi import Depends, FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from backend.app.config import get_settings
from backend.app.database import get_db, init_db
from backend.app.models import RnaSwitch
from backend.app.schemas import (
    CompareResponse,
    FilterResponse,
    FilterStats,
    PaginatedSwitches,
    RnaSwitchDetail,
    RnaSwitchSummary,
    SearchResponse,
)
from backend.app.services.downloads import (
    export_csv,
    export_dotbracket,
    export_fasta,
    export_xlsx,
)
from backend.app.services.vienna import (
    StructureComparisonError,
    ViennaUnavailableError,
    compare_structures,
)

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _apply_filters(
    statement: Select[tuple[RnaSwitch]],
    q: str | None = None,
    species: str | None = None,
    inducer_type: str | None = None,
    category: str | None = None,
) -> Select[tuple[RnaSwitch]]:
    if q:
        pattern = f"%{q.strip()}%"
        statement = statement.where(
            or_(
                RnaSwitch.switch_name.ilike(pattern),
                RnaSwitch.inducer.ilike(pattern),
                RnaSwitch.species.ilike(pattern),
                RnaSwitch.sequence.ilike(pattern),
                RnaSwitch.doi.ilike(pattern),
            )
        )
    if species:
        statement = statement.where(RnaSwitch.species == species)
    if inducer_type:
        statement = statement.where(RnaSwitch.inducer_type == inducer_type)
    if category:
        statement = statement.where(RnaSwitch.category == category)
    return statement


def _list_records(
    db: Session,
    q: str | None = None,
    species: str | None = None,
    inducer_type: str | None = None,
    category: str | None = None,
) -> list[RnaSwitch]:
    statement = _apply_filters(
        select(RnaSwitch).order_by(RnaSwitch.switch_id),
        q=q,
        species=species,
        inducer_type=inducer_type,
        category=category,
    )
    return list(db.scalars(statement).all())


def _distinct_values(db: Session, column) -> list[str]:
    values = db.scalars(
        select(column)
        .where(column.is_not(None))
        .where(column != "")
        .distinct()
        .order_by(column)
    ).all()
    return [value for value in values if value]


def _serialize_summaries(records: Iterable[RnaSwitch]) -> list[RnaSwitchSummary]:
    return [RnaSwitchSummary.model_validate(record) for record in records]


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/switches", response_model=PaginatedSwitches)
def get_switches(
    q: str | None = None,
    species: str | None = None,
    inducer_type: str | None = None,
    category: str | None = None,
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> PaginatedSwitches:
    filtered = _apply_filters(
        select(RnaSwitch),
        q=q,
        species=species,
        inducer_type=inducer_type,
        category=category,
    ).subquery()
    total = db.scalar(select(func.count()).select_from(filtered)) or 0
    records = db.scalars(
        _apply_filters(
            select(RnaSwitch).order_by(RnaSwitch.switch_id),
            q=q,
            species=species,
            inducer_type=inducer_type,
            category=category,
        )
        .limit(limit)
        .offset(offset)
    ).all()
    return PaginatedSwitches(
        items=_serialize_summaries(records),
        total=total,
        limit=limit,
        offset=offset,
    )


@app.get("/api/search", response_model=SearchResponse)
def search_switches(
    q: str,
    limit: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
) -> SearchResponse:
    query = q.strip()
    if not query:
        raise HTTPException(status_code=400, detail="Search query cannot be empty.")
    records = db.scalars(
        _apply_filters(select(RnaSwitch).order_by(RnaSwitch.switch_id), q=query).limit(limit)
    ).all()
    return SearchResponse(query=query, items=_serialize_summaries(records))


@app.get("/api/filter", response_model=FilterResponse)
def get_filters(db: Session = Depends(get_db)) -> FilterResponse:
    total = db.scalar(select(func.count(RnaSwitch.switch_id))) or 0
    species = _distinct_values(db, RnaSwitch.species)
    inducer_types = _distinct_values(db, RnaSwitch.inducer_type)
    categories = _distinct_values(db, RnaSwitch.category)
    inducer_count = db.scalar(
        select(func.count(func.distinct(RnaSwitch.inducer))).where(RnaSwitch.inducer.is_not(None))
    ) or 0
    case_records = db.scalars(select(RnaSwitch).order_by(RnaSwitch.switch_id).limit(6)).all()
    return FilterResponse(
        stats=FilterStats(
            total_switches=total,
            species_count=len(species),
            inducer_count=inducer_count,
            category_count=len(categories),
        ),
        species=species,
        inducer_types=inducer_types,
        categories=categories,
        case_switches=_serialize_summaries(case_records),
    )


@app.get("/api/switch/{switch_id}", response_model=RnaSwitchDetail)
def get_switch(switch_id: int, db: Session = Depends(get_db)) -> RnaSwitchDetail:
    record = db.get(RnaSwitch, switch_id)
    if not record:
        raise HTTPException(status_code=404, detail="RNA switch not found.")
    return RnaSwitchDetail.model_validate(record)


@app.get("/api/compare/{switch_id}", response_model=CompareResponse)
def compare_switch(switch_id: int, db: Session = Depends(get_db)) -> CompareResponse:
    record = db.get(RnaSwitch, switch_id)
    if not record:
        raise HTTPException(status_code=404, detail="RNA switch not found.")
    try:
        comparison = compare_structures(record.state_1_dot_bracket, record.state_2_dot_bracket)
    except ViennaUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except StructureComparisonError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return CompareResponse(
        switch_id=record.switch_id,
        state_1_name=record.state_1_name,
        state_2_name=record.state_2_name,
        secondary_structure_distance=comparison.secondary_structure_distance,
        base_pair_distance=comparison.base_pair_distance,
        method=comparison.method,
    )


@app.get("/api/download")
def download_switches(
    format: str = "csv",
    q: str | None = None,
    species: str | None = None,
    inducer_type: str | None = None,
    category: str | None = None,
    db: Session = Depends(get_db),
) -> Response:
    records = _list_records(
        db,
        q=q,
        species=species,
        inducer_type=inducer_type,
        category=category,
    )
    exporters = {
        "csv": (
            export_csv,
            "text/csv; charset=utf-8",
            "rna_switches.csv",
        ),
        "xlsx": (
            export_xlsx,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "rna_switches.xlsx",
        ),
        "fasta": (
            export_fasta,
            "text/plain; charset=utf-8",
            "rna_switches.fasta",
        ),
        "dotbracket": (
            export_dotbracket,
            "text/plain; charset=utf-8",
            "rna_switches.dotbracket.txt",
        ),
    }
    if format not in exporters:
        raise HTTPException(
            status_code=400,
            detail="Unsupported format. Use one of: csv, xlsx, fasta, dotbracket.",
        )
    exporter, media_type, filename = exporters[format]
    content = exporter(records)
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
