export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") ??
  (import.meta.env.DEV ? "http://127.0.0.1:8000" : "");

export interface RecordSummary {
  snapshot_id: string;
  record_id: string;
  rna_id: string;
  rna_name: string;
  rna_type: string | null;
  organism: string | null;
  trigger_type: string;
  trigger_detail: string | null;
  review_status: string;
  provisional: boolean;
  state_count: number;
  sequence_length: number | null;
  formal_delta: number | null;
  extended_delta: number | null;
  source_types: string[];
  pdb_ids: string[];
  evidence_count: number;
  raw_sha256: string;
}

export interface StatsResponse {
  snapshot_id: string;
  status: "candidate" | "public";
  record_count: number;
  state_count: number;
  rna_count: number;
  publication_count: number;
  metric_unavailable_count: number;
  metric_version: string;
  metric_distribution: Record<string, { valid_n: number; missing_n: number; zero_n: number; values: Record<string, number> }>;
  length_distribution: { valid_n: number; missing_n: number; values: Record<string, number> };
  evidence_types: Record<string, number>;
  evidence_levels: Record<string, number>;
  annotation_levels: Record<string, number>;
  rna_types: Record<string, number>;
  trigger_types: Record<string, number>;
  source_types: Record<string, number>;
  change_classes: Record<string, number>;
  organisms: string[];
  featured: RecordSummary[];
}

export interface PaginatedRecords {
  items: RecordSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface DisplayResidue {
  chain_id: string;
  chain_role: string | null;
  ref_pos: number | null;
}

export interface StateDisplay {
  residues: DisplayResidue[];
  ordinal: number;
  state_id: string;
  state_class: string | null;
  source_type: string;
  structure_basis: string;
  pdb_id: string | null;
  pdb_role: string | null;
  method: string | null;
  resolution: number | null;
  construct_note: string | null;
  review_status: string | null;
  sequence: string;
  dbn: string | null;
  n_nts: number;
  chain_count: number;
  chain_breaks: number[];
  display_tool: string | null;
  display_extraction_method: string | null;
  display_pair_count: number | null;
}

export interface Metric {
  metric_version: string;
  tier: "formal" | "extended";
  scope: string;
  comparable_residue_count: number;
  gained: number | null;
  lost: number | null;
  delta: number | null;
  unavailable_reason: string | null;
}

export interface Citation {
  cite_id: string;
  title?: string | null;
  doi?: string | null;
  pmid?: number | null;
  journal?: string | null;
  year?: number | null;
  authors?: string | null;
}

export interface Evidence {
  ev_id: string;
  ev_type: string;
  source_class: string;
  level: string | null;
  strength: string | null;
  function_strength: string | null;
  locator: string | null;
  figures: string[] | null;
  page_ref: string | null;
  description: string;
  cite_id: string | null;
}

export interface RecordDetail {
  snapshot_id: string;
  record_id: string;
  schema_version: string;
  provisional: boolean;
  review_status: string;
  raw_sha256: string;
  rna: { rna_id: string; name: string; rna_type: string | null; organism: string | null; rfam_acc: string | null; description: string | null; gene: string | null; aliases: string[] | null; construct_class: string | null };
  reference_sequence: string | null;
  seq_kind: string | null;
  transition: { pair_type: string; trigger_type: string; trigger_detail: string | null; causal_link: string | null; mechanism_class: string | null; is_negative_control: boolean | null; direction: string | null; functional_effect: string | null };
  states: StateDisplay[];
  metrics: { formal: Metric; extended: Metric };
  evidence: Evidence[];
  citations: Citation[];
  provenance: Array<{ prov_id: string; revision: number; generated_at: string; generated_by: string; reason: string | null }>;
}

export interface Pair {
  a: { chain_role: string; ref_pos: number };
  b: { chain_role: string; ref_pos: number };
}

export interface Comparison {
  record_id: string;
  tier: "formal" | "extended";
  metric_version: string;
  scope: string;
  state_from: string;
  state_to: string;
  comparable_residue_count: number;
  gained: number | null;
  lost: number | null;
  shared: number | null;
  delta: number | null;
  unavailable_reason: string | null;
  gained_pairs: Pair[];
  lost_pairs: Pair[];
}

export interface QueryFilters {
  q?: string;
  sequence?: string;
  rna_type?: string;
  trigger_type?: string;
  organism?: string;
  source_type?: string;
  change_class?: string;
  limit?: number;
  offset?: number;
  sort?: string;
  order?: string;
}

export interface Publication {
  id: string; doi: string | null; pmid: number | null; title: string | null;
  journal: string | null; year: number | null; authors: string | null;
  record_count: number; record_ids: string[]; metadata_conflict: boolean;
  source_citations: Array<{ record_id: string; cite_id: string }>;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function queryString(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).trim()) search.set(key, String(value));
  }
  return search.size ? `?${search}` : "";
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`);
  if (!response.ok) {
    let message = response.statusText;
    try { message = (await response.json()).detail || message; } catch { /* status text is enough */ }
    throw new ApiError(response.status, message);
  }
  return response.json() as Promise<T>;
}

export const fetchStats = () => getJson<StatsResponse>("/api/v1/stats");
export const fetchPublications = (q = "") => getJson<{ total: number; items: Publication[] }>(`/api/v1/publications${queryString({ q })}`);
export const fetchRecords = (params: QueryFilters = {}) =>
  getJson<PaginatedRecords>(`/api/v1/records${queryString(params as Record<string, string | number | undefined>)}`);
export const fetchRecord = (id: string) => getJson<RecordDetail>(`/api/v1/records/${encodeURIComponent(id)}`);
export const fetchComparison = (id: string, tier: "formal" | "extended") =>
  getJson<Comparison>(`/api/v1/records/${encodeURIComponent(id)}/compare?tier=${tier}`);
export const downloadUrl = (format: "csv" | "json", params: QueryFilters = {}) =>
  `${API_BASE_URL}/api/v1/download${queryString({ format, ...params })}`;
export const rawUrl = (id: string) => `${API_BASE_URL}/api/v1/records/${encodeURIComponent(id)}/raw`;
