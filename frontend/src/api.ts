export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

export interface RnaSwitchSummary {
  switch_id: number;
  switch_name: string;
  species: string;
  sequence: string;
  length: number;
  category: string | null;
  inducer: string | null;
  inducer_type: string | null;
  doi: string | null;
}

export interface RnaSwitchDetail extends RnaSwitchSummary {
  state_1_name: string;
  state_1_dot_bracket: string;
  state_2_name: string;
  state_2_dot_bracket: string;
  function: string | null;
  publication_year: number | null;
  journal: string | null;
  remarks: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaginatedSwitches {
  items: RnaSwitchSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface FilterResponse {
  stats: {
    total_switches: number;
    species_count: number;
    inducer_count: number;
    category_count: number;
  };
  species: string[];
  inducer_types: string[];
  categories: string[];
  case_switches: RnaSwitchSummary[];
}

export interface CompareResponse {
  switch_id: number;
  state_1_name: string;
  state_2_name: string;
  secondary_structure_distance: number;
  base_pair_distance: number;
  method: string;
}

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`);
  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = await response.json();
      message = body.detail || message;
    } catch {
      // Keep the HTTP status text when the body is not JSON.
    }
    throw new ApiError(response.status, message);
  }
  return response.json() as Promise<T>;
}

export function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && `${value}`.trim() !== "") {
      search.set(key, `${value}`);
    }
  });
  const query = search.toString();
  return query ? `?${query}` : "";
}

export function fetchFilters(): Promise<FilterResponse> {
  return requestJson<FilterResponse>("/api/filter");
}

export function fetchSwitches(params: {
  q?: string;
  species?: string;
  inducer_type?: string;
  category?: string;
  limit?: number;
  offset?: number;
}): Promise<PaginatedSwitches> {
  return requestJson<PaginatedSwitches>(`/api/switches${buildQuery(params)}`);
}

export function fetchSwitch(id: number): Promise<RnaSwitchDetail> {
  return requestJson<RnaSwitchDetail>(`/api/switch/${id}`);
}

export function fetchCompare(id: number): Promise<CompareResponse> {
  return requestJson<CompareResponse>(`/api/compare/${id}`);
}

export function downloadUrl(format: string, params: Record<string, string | undefined>) {
  return `${API_BASE_URL}/api/download${buildQuery({ format, ...params })}`;
}

