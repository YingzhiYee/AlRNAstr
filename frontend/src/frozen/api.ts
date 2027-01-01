export type Site = { chain_role: string; ref_pos: number };
export type Tier = "normal" | "noncanonical";
export type Mode = "normal" | "all";
export type Pair = { a: Site; b: Site; tier: Tier };
export const tierName = (t: Tier) =>
  t === "normal" ? "Normal" : "Noncanonical";
export type Comparison = {
  mode: Mode;
  unordered: boolean;
  lost_pairs: Pair[];
  gained_pairs: Pair[];
  shared: number;
  display_change_count: number;
  comparable_residue_count: number;
  regions: { role: string; start: number; end: number; fates: string[] }[];
};
export type Annotation = {
  chain_a: string;
  chain_b: string;
  ref_pos_a: number;
  ref_pos_b: number;
  tier: Tier;
  i: number;
  j: number;
  is_cross_chain: boolean;
  is_pseudoknot: boolean;
  in_main_dbn: boolean;
  is_normal: boolean;
};
export type StateDisplay = {
  state_id: string;
  structure_basis: string;
  structure_source: string;
  state_class: string | null;
  source_type: string;
  pdb_id: string | null;
  method: string | null;
  resolution: number | null;
  chain_count: number;
  blocks: number;
  n_nts: number;
  sequence: string;
  dbn: string;
  n_normal_pairs: number;
  n_dbn_dropped_pairs: number;
  n_dbn_pairs: number;
  pairs: Annotation[];
  residues: (Site & {
    chain_id: string;
    parent_base: string;
    comparison_excluded: boolean;
  })[];
};
export type Summary = {
  record_id: string;
  rna_id: string;
  sources: string[];
  evidence_count: number;
  sequence_length: number;
  name: string;
  organism: string | null;
  rna_type: string;
  trigger_type: string;
  evidence_basis: string;
  pdb_ids: string[];
  fc_status: string;
  fc_change: string | null;
  partial: boolean;
  segment_total: number;
  membership_mode: string;
  delta_bp: number;
  delta_ext: number;
  delta_bp_norm: number;
  n_comparable: number;
  n_gained: number;
  n_lost: number;
  n_shared: number;
  metric_version: string;
  change_metric: string;
  mechanism_class: string | null;
};
export type Paper = {
  cite_id: string;
  authors: string | null;
  title: string;
  journal: string;
  year: number;
  doi: string;
  pmid: number;
  records?: string[];
};

export type Detail = Summary & {
  comparisons: Record<Mode, Comparison>;
  states: StateDisplay[];
  segment_index: number;
  segments: {
    segment_id: string;
    segment_index: number;
    split_intervals: { chain_role: string; ref_lo: number; ref_hi: number }[];
  }[];
  boundary: {
    scope: string;
    ref_role_a: string;
    ref_role_b: string;
    ref_pos_a: number;
    ref_pos_b: number;
    present_in: string;
    is_normal: boolean;
    partner_segment_ids: string[];
  }[];
  citations: Paper[];
  aliases: string[];
  rfam_acc: string | null;
  gene: string | null;
  state_sources: string[];
  comparable_range: string;
  profile: {
    summary?: string;
    biological_role?: string;
    functional_context?: string;
    discovery_background?: string;
  };
  function_change: {
    summary: string | null;
    state_a: string | null;
    state_b: string | null;
    value: string | null;
    evidence_ids: string[];
  };
  evidence: {
    ev_id: string;
    ev_type: string;
    source_class: string;
    state_id: string | null;
    level: string;
    strength: string;
    function_strength: string;
    description: string | null;
    figures: string | null;
    page_ref: string | null;
    locator: string | null;
    cite_id: string | null;
  }[];
};
export type Stats = {
  snapshot_id: string;
  release: string;
  records: number;
  states: number;
  segments: number;
  citations: number;
  evidence: number;
  partial: number;
  multiple: number;
} & Record<
  | "fc_status"
  | "trigger_type"
  | "rna_type"
  | "organism"
  | "evidence_basis"
  | "sources"
  | "system_class",
  Record<string, number>
>;
export const api =
  (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "") + "/api/v1/";
/**
 * The release stores descriptive text in Chinese. translations/en.json, when present, replaces those strings
 * for display; the build ships it as an asset. Without the file the original text is shown.
 */
const [table] = Object.values(
  import.meta.glob<string>("./translations/en.json", { query: "?url", import: "default", eager: true }),
);
let english: Promise<Record<string, string>> | undefined;
const loadEnglish = () =>
  (english ??= table
    ? fetch(table)
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}))
    : Promise.resolve({}));
function translate(value: unknown, table: Record<string, string>): unknown {
  if (typeof value === "string") return Object.prototype.hasOwnProperty.call(table, value) ? table[value] : value;
  if (Array.isArray(value)) return value.map((v) => translate(v, table));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, translate(v, table)]));
  return value;
}
export async function get<T>(path: string): Promise<T> {
  const response = await fetch(api + path);
  if (!response.ok)
    throw Error(
      response.status === 404
        ? "Record not included in this snapshot."
        : "Unable to load this view. Check filters and dataset version.",
    );
  return translate(await response.json(), await loadEnglish()) as T;
}

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(
  /\/$/,
  "",
);
export type QueryFilters = Record<string, string | number>;
function queryString(params: QueryFilters) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (String(value).trim()) search.set(key, String(value));
  return search.size ? "?" + search : "";
}
export const fetchStats = (scope = "website") =>
  get<Stats>("stats" + queryString({ scope }));
export const fetchPublications = (q = "", scope = "website") =>
  get<{ items: Paper[] }>("publications" + queryString({ q, scope }));
export const fetchRecords = (params: QueryFilters = {}) =>
  get<{ items: Summary[]; total: number }>("records" + queryString(params));
export const fetchRecord = (id: string, segment: number) =>
  get<Detail>("records/" + encodeURIComponent(id) + "?segment=" + segment);
export const downloadUrl = (
  format: "csv" | "json",
  params: QueryFilters = {},
) => api + "download" + queryString({ format, ...params });
