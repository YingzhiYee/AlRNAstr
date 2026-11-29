from datetime import datetime

from pydantic import BaseModel, ConfigDict


class RnaSwitchSummary(BaseModel):
    switch_id: int
    switch_name: str
    species: str
    sequence: str
    length: int
    category: str | None = None
    inducer: str | None = None
    inducer_type: str | None = None
    doi: str | None = None

    model_config = ConfigDict(from_attributes=True)


class RnaSwitchDetail(RnaSwitchSummary):
    state_1_name: str
    state_1_dot_bracket: str
    state_2_name: str
    state_2_dot_bracket: str
    function: str | None = None
    publication_year: int | None = None
    journal: str | None = None
    remarks: str | None = None
    created_at: datetime
    updated_at: datetime


class PaginatedSwitches(BaseModel):
    items: list[RnaSwitchSummary]
    total: int
    limit: int
    offset: int


class SearchResponse(BaseModel):
    query: str
    items: list[RnaSwitchSummary]


class FilterStats(BaseModel):
    total_switches: int
    species_count: int
    inducer_count: int
    category_count: int


class FilterResponse(BaseModel):
    stats: FilterStats
    species: list[str]
    inducer_types: list[str]
    categories: list[str]
    case_switches: list[RnaSwitchSummary]


class CompareResponse(BaseModel):
    switch_id: int
    state_1_name: str
    state_2_name: str
    secondary_structure_distance: int
    base_pair_distance: int
    method: str


class ImportReport(BaseModel):
    source: str
    imported: int
    skipped: int
    warnings: list[str]

