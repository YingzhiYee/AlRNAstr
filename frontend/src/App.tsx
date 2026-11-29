import { FormEvent, useEffect, useState } from "react";
import {
  API_BASE_URL,
  ApiError,
  CompareResponse,
  FilterResponse,
  RnaSwitchDetail,
  RnaSwitchSummary,
  downloadUrl,
  fetchCompare,
  fetchFilters,
  fetchSwitch,
  fetchSwitches
} from "./api";
import { SecondaryStructureViewer } from "./SecondaryStructureViewer";
import "./styles.css";

type View = "home" | "list" | "detail";

interface QueryState {
  q: string;
  species: string;
  inducer_type: string;
  category: string;
}

const emptyQuery: QueryState = {
  q: "",
  species: "",
  inducer_type: "",
  category: ""
};

function compactSequence(sequence: string) {
  if (sequence.length <= 72) {
    return sequence;
  }
  return `${sequence.slice(0, 44)}...${sequence.slice(-18)}`;
}

function App() {
  const [view, setView] = useState<View>("home");
  const [filters, setFilters] = useState<FilterResponse | null>(null);
  const [query, setQuery] = useState<QueryState>(emptyQuery);
  const [records, setRecords] = useState<RnaSwitchSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<RnaSwitchDetail | null>(null);
  const [compare, setCompare] = useState<CompareResponse | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchFilters()
      .then(setFilters)
      .catch((err: Error) => setError(err.message));
    fetchSwitches({ limit: 50 })
      .then((data) => {
        setRecords(data.items);
        setTotal(data.total);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    if (selectedId === null) {
      return;
    }
    setLoading(true);
    setError(null);
    setCompare(null);
    setCompareError(null);
    fetchSwitch(selectedId)
      .then((data) => {
        setDetail(data);
        setView("detail");
        return fetchCompare(data.switch_id);
      })
      .then(setCompare)
      .catch((err: Error) => {
        if (err instanceof ApiError && (err.status === 503 || err.status === 422)) {
          setCompareError(err.message);
          return;
        }
        setError(err.message);
      })
      .finally(() => setLoading(false));
  }, [selectedId]);

  function runSearch(event?: FormEvent) {
    event?.preventDefault();
    setLoading(true);
    setError(null);
    fetchSwitches({ ...query, limit: 100 })
      .then((data) => {
        setRecords(data.items);
        setTotal(data.total);
        setView("list");
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }

  const activeDownloadParams = {
    q: query.q,
    species: query.species,
    inducer_type: query.inducer_type,
    category: query.category
  };

  return (
    <main>
      <header className="hero">
        <nav>
          <button className={view === "home" ? "active" : ""} onClick={() => setView("home")}>
            Overview
          </button>
          <button
            className={view === "list" ? "active" : ""}
            onClick={() => {
              setView("list");
              runSearch();
            }}
          >
            Browse
          </button>
          <a href={`${API_BASE_URL}/docs`} target="_blank" rel="noreferrer">
            API docs
          </a>
        </nav>
        <div className="hero-grid">
          <section>
            <p className="eyebrow">RNA Switch Database</p>
            <h1>Explore RNA switch sequences, states, and structure transitions.</h1>
            <p>
              A local-first bioinformatics database for curated RNA switch records from the
              current spreadsheet source.
            </p>
          </section>
          <form className="search-panel" onSubmit={runSearch}>
            <label>
              Search sequence, switch name, species, or DOI
              <input
                value={query.q}
                onChange={(event) => setQuery({ ...query, q: event.target.value })}
                placeholder="Try FMN, B. subtilis, or GGG..."
              />
            </label>
            <div className="filters">
              <label>
                Species
                <select
                  value={query.species}
                  onChange={(event) => setQuery({ ...query, species: event.target.value })}
                >
                  <option value="">All species</option>
                  {filters?.species.map((species) => (
                    <option key={species} value={species}>
                      {species}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Inducer type
                <select
                  value={query.inducer_type}
                  onChange={(event) => setQuery({ ...query, inducer_type: event.target.value })}
                >
                  <option value="">All types</option>
                  {filters?.inducer_types.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button className="primary" type="submit">
              Search database
            </button>
          </form>
        </div>
      </header>

      {error && <div className="notice error">{error}</div>}
      {loading && <div className="notice">Loading database view...</div>}

      {view === "home" && (
        <section className="section">
          <div className="stats">
            <div>
              <span>{filters?.stats.total_switches ?? 0}</span>
              RNA switches
            </div>
            <div>
              <span>{filters?.stats.species_count ?? 0}</span>
              species
            </div>
            <div>
              <span>{filters?.stats.inducer_count ?? 0}</span>
              inducers
            </div>
            <div>
              <span>{filters?.stats.category_count ?? 0}</span>
              categories
            </div>
          </div>
          <div className="section-heading">
            <p className="eyebrow">Quick cases</p>
            <h2>Jump into curated examples</h2>
          </div>
          <div className="card-grid">
            {filters?.case_switches.map((record) => (
              <button className="case-card" key={record.switch_id} onClick={() => setSelectedId(record.switch_id)}>
                <strong>{record.switch_name}</strong>
                <span>{record.species}</span>
                <small>{record.length} nt</small>
              </button>
            ))}
          </div>
        </section>
      )}

      {view === "list" && (
        <section className="section">
          <div className="section-heading row">
            <div>
              <p className="eyebrow">Browse</p>
              <h2>{total} records found</h2>
            </div>
            <div className="downloads">
              {["csv", "xlsx", "fasta", "dotbracket"].map((format) => (
                <a key={format} href={downloadUrl(format, activeDownloadParams)}>
                  {format}
                </a>
              ))}
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Switch</th>
                  <th>Species</th>
                  <th>Sequence</th>
                  <th>Length</th>
                  <th>Category</th>
                  <th>Inducer</th>
                  <th>DOI</th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.switch_id} onClick={() => setSelectedId(record.switch_id)}>
                    <td>{record.switch_name}</td>
                    <td>{record.species}</td>
                    <td className="sequence">{compactSequence(record.sequence)}</td>
                    <td>{record.length}</td>
                    <td>{record.category ?? "Unassigned"}</td>
                    <td>{record.inducer ?? "Unknown"}</td>
                    <td>{record.doi ?? "Not yet added"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {view === "detail" && detail && (
        <section className="section detail">
          <button className="back" onClick={() => setView("list")}>
            Back to results
          </button>
          <div className="detail-head">
            <div>
              <p className="eyebrow">RNA switch detail</p>
              <h2>{detail.switch_name}</h2>
              <p>{detail.species}</p>
            </div>
            <div className="downloads">
              {["csv", "xlsx", "fasta", "dotbracket"].map((format) => (
                <a key={format} href={downloadUrl(format, { q: detail.switch_name })}>
                  {format}
                </a>
              ))}
            </div>
          </div>

          <div className="metadata">
            <div><strong>Length</strong><span>{detail.length} nt</span></div>
            <div><strong>Inducer</strong><span>{detail.inducer ?? "Unknown"}</span></div>
            <div><strong>Inducer type</strong><span>{detail.inducer_type ?? "Not yet added"}</span></div>
            <div><strong>Category</strong><span>{detail.category ?? "Not yet added"}</span></div>
            <div><strong>Function</strong><span>{detail.function ?? "Not yet added"}</span></div>
            <div><strong>Publication</strong><span>{detail.journal ?? "Journal pending"} {detail.publication_year ?? ""}</span></div>
            <div><strong>DOI</strong><span>{detail.doi ?? "Not yet added"}</span></div>
          </div>

          <article className="sequence-block">
            <h3>Sequence</h3>
            <p>{detail.sequence}</p>
          </article>

          <div className="structure-grid">
            <SecondaryStructureViewer
              label={detail.state_1_name}
              sequence={detail.sequence}
              dotBracket={detail.state_1_dot_bracket}
            />
            <SecondaryStructureViewer
              label={detail.state_2_name}
              sequence={detail.sequence}
              dotBracket={detail.state_2_dot_bracket}
            />
          </div>

          <article className="compare-card">
            <h3>Structure transition analysis</h3>
            {compare ? (
              <div className="stats compact">
                <div>
                  <span>{compare.secondary_structure_distance}</span>
                  secondary structure distance
                </div>
                <div>
                  <span>{compare.base_pair_distance}</span>
                  base pair distance
                </div>
              </div>
            ) : (
              <p className="notice warning">
                {compareError ??
                  "Comparison is loading. ViennaRNA is required for strict distance calculation."}
              </p>
            )}
          </article>

          {detail.remarks && (
            <article className="sequence-block">
              <h3>Remarks</h3>
              <p>{detail.remarks}</p>
            </article>
          )}
        </section>
      )}
    </main>
  );
}

export default App;
