from typing import Any

from pydantic import BaseModel


class RecordSummary(BaseModel):
    snapshot_id: str
    record_id: str
    rna_id: str
    rna_name: str
    rna_type: str | None
    organism: str | None
    trigger_type: str
    trigger_detail: str | None
    review_status: str
    provisional: bool
    state_count: int
    sequence_length: int | None
    formal_delta: int | None
    extended_delta: int | None
    source_types: list[str]
    pdb_ids: list[str]
    evidence_count: int
    raw_sha256: str


class PaginatedRecords(BaseModel):
    items: list[RecordSummary]
    total: int
    limit: int
    offset: int


class StatsResponse(BaseModel):
    snapshot_id: str
    status: str
    record_count: int
    state_count: int
    rna_count: int
    publication_count: int
    metric_unavailable_count: int
    metric_version: str
    metric_distribution: dict[str, Any]
    length_distribution: dict[str, Any]
    evidence_types: dict[str, int]
    evidence_levels: dict[str, int]
    annotation_levels: dict[str, int]
    rna_types: dict[str, int]
    trigger_types: dict[str, int]
    source_types: dict[str, int]
    change_classes: dict[str, int]
    organisms: list[str]
    featured: list[RecordSummary]


class DisplayResidue(BaseModel):
    chain_id: str
    chain_role: str | None
    ref_pos: int | None


class StateDisplay(BaseModel):
    residues: list[DisplayResidue]
    ordinal: int
    state_id: str
    state_class: str | None
    source_type: str
    structure_basis: str
    pdb_id: str | None
    pdb_role: str | None
    method: str | None
    resolution: float | None
    construct_note: str | None
    review_status: str | None
    sequence: str
    dbn: str | None
    n_nts: int
    chain_count: int
    chain_breaks: list[int]
    display_tool: str | None
    display_extraction_method: str | None
    display_pair_count: int | None


class Metric(BaseModel):
    metric_version: str
    tier: str
    scope: str
    comparable_residue_count: int
    gained: int | None
    lost: int | None
    delta: int | None
    unavailable_reason: str | None = None


class RecordDetail(BaseModel):
    snapshot_id: str
    record_id: str
    schema_version: str
    provisional: bool
    review_status: str
    raw_sha256: str
    rna: dict[str, Any]
    reference_sequence: str | None
    seq_kind: str | None
    transition: dict[str, Any]
    states: list[StateDisplay]
    metrics: dict[str, Metric]
    evidence: list[dict[str, Any]]
    citations: list[dict[str, Any]]
    provenance: list[dict[str, Any]]


class PairEndpoint(BaseModel):
    chain_role: str
    ref_pos: int


class Pair(BaseModel):
    a: PairEndpoint
    b: PairEndpoint


class Comparison(BaseModel):
    record_id: str
    tier: str
    metric_version: str
    scope: str
    state_from: str
    state_to: str
    comparable_residue_count: int
    gained: int | None
    lost: int | None
    shared: int | None
    delta: int | None
    unavailable_reason: str | None
    gained_pairs: list[Pair]
    lost_pairs: list[Pair]
