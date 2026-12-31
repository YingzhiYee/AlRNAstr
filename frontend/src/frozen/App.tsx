import { FormEvent, useEffect, useState } from "react";
import {
  API_BASE_URL,
  Mode,
  Paper as Publication,
  QueryFilters,
  Detail as RecordDetail,
  Summary as RecordSummary,
  Stats as StatsResponse,
  downloadUrl,
  fetchPublications,
  fetchRecord,
  fetchRecords,
  fetchStats,
} from "./api";
import { StructureExplorer } from "./StructureExplorer";
import { StructureProvider } from "./rna/comparison";
import { Alignment } from "./rna/Alignment";
import "../styles.css";
import "../structure-layout.css";
import "./rna/view.css";

type View =
  | "home"
  | "browse"
  | "detail"
  | "publications"
  | "statistics"
  | "download"
  | "help";
import graphicA from "./dis-A.svg";
import graphicB from "./dis-B.svg";

const initialFilters = {
  q: "",
  sequence: "",
  rna_type: "",
  trigger_type: "",
  organism: "",
  source: "",
  system_class: "",
  scope: "",
  evidence_basis: "",
  sort: "record_id",
  order: "asc",
};
type SearchForm = typeof initialFilters;
const pageSize = 20;
function filtersFromUrl(): SearchForm {
  const params = new URLSearchParams(window.location.search);
  return Object.fromEntries(
    Object.entries(initialFilters).map(([key, fallback]) => [
      key,
      params.get(key) ?? fallback,
    ]),
  ) as SearchForm;
}
function viewFromUrl(): View {
  const params = new URLSearchParams(window.location.search);
  if (params.has("record")) return "detail";
  const view = params.get("view");
  return view === "browse" ||
    view === "publications" ||
    view === "statistics" ||
    view === "download" ||
    view === "help"
    ? view
    : "home";
}
function browseUrl(form: SearchForm, offset = 0): string {
  const params = new URLSearchParams({ view: "browse" });
  Object.entries(form).forEach(([key, value]) => {
    if (value && value !== initialFilters[key as keyof SearchForm])
      params.set(key, value);
  });
  if (offset) params.set("offset", String(offset));
  return `?${params}`;
}

function label(value: string | null | undefined): string {
  return value ? value.replaceAll("_", " ") : "Not recorded";
}

function pairLabel(pair: {
  a: { chain_role: string; ref_pos: number };
  b: { chain_role: string; ref_pos: number };
}) {
  return `${pair.a.chain_role}:${pair.a.ref_pos} ↔ ${pair.b.chain_role}:${pair.b.ref_pos}`;
}

const scopes = {
  website: "All records",
  multiple: "Multiple segments",
  partial: "Partial coverage",
  noncanonical: "Noncanonical changes only",
  tested: "Function tested",
  inferred_only: "Function inferred",
  not_tested: "Function not tested",
} as const;
function segmentFromUrl() {
  return Number(new URLSearchParams(location.search).get("segment") ?? 1);
}
function scopeFromUrl() {
  const value = new URLSearchParams(window.location.search).get("scope") ?? "";
  return Object.hasOwnProperty.call(scopes, value)
    ? (value as keyof typeof scopes)
    : "website";
}

function App() {
  const initialId = new URLSearchParams(window.location.search).get("record");
  const [view, setView] = useState<View>(viewFromUrl);
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [draft, setDraft] = useState<SearchForm>(filtersFromUrl);
  const [active, setActive] = useState<SearchForm>(filtersFromUrl);
  const [offset, setOffset] = useState(() =>
    Math.max(
      0,
      Number(new URLSearchParams(window.location.search).get("offset")) || 0,
    ),
  );
  const [publications, setPublications] = useState<
    (Publication & { records: string[] })[]
  >([]);
  const [publicationQuery, setPublicationQuery] = useState("");
  const [records, setRecords] = useState<RecordSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [segment, setSegment] = useState(segmentFromUrl);
  const [featured, setFeatured] = useState<RecordSummary[]>([]);
  const subset = scopeFromUrl();
  const statsScope = view === "statistics" ? subset : "website";
  const [mode, setMode] = useState<Mode>("normal");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchStats(statsScope)
      .then((s) => {
        if (!cancelled) setStats(s);
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      });
    return () => {
      cancelled = true;
    };
  }, [statsScope]);

  useEffect(() => {
    // Resolve only included records, even when an example leaves the next release.
    Promise.all(
      ["TRS000015", "TRS000001", "TRS000134", "TRS000202"].map((q) =>
        fetchRecords({ q }),
      ),
    )
      .then((pages) => setFeatured(pages.flatMap(({ items }) => items)))
      .catch((reason: Error) => setError(reason.message));
  }, []);

  useEffect(() => {
    if (view !== "browse") return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchRecords({ ...active, limit: pageSize, offset })
      .then((page) => {
        if (!cancelled) {
          setRecords(page.items);
          setTotal(page.total);
        }
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [view, active, offset]);

  useEffect(() => {
    if (view !== "publications") return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchPublications(publicationQuery, subset)
      .then((data) => {
        if (!cancelled)
          setPublications(
            data.items.map((p) => ({ ...p, records: p.records || [] })),
          );
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [view, publicationQuery, subset]);

  useEffect(() => {
    function onPopState() {
      const id = new URLSearchParams(window.location.search).get("record");
      setSelectedId(id);
      setSegment(segmentFromUrl());
      setView(viewFromUrl());
      // Switching windows via Back must preserve the previous browse query.
      if (id) return;
      const next = filtersFromUrl();
      setActive(next);
      setDraft(next);
      setOffset(
        Math.max(
          0,
          Number(new URLSearchParams(window.location.search).get("offset")) ||
            0,
        ),
      );
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setError(null);
      setLoading(false);
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDetail(null);

    fetchRecord(selectedId, segment)
      .then((record) => {
        if (cancelled) return;
        setDetail(record);
        setMode(
          record.comparisons.normal.display_change_count === 0 &&
            record.comparisons.all.display_change_count > 0
            ? "all"
            : "normal",
        );
        setView("detail");
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, segment]);

  function openRecord(id: string) {
    window.history.pushState(null, "", `?record=${encodeURIComponent(id)}`);
    setSelectedId(id);
    setSegment(segmentFromUrl());
    setView("detail");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function goBrowse() {
    window.history.pushState(null, "", browseUrl(active, offset));
    setSelectedId(null);
    setView("browse");
  }

  function goHome() {
    window.history.pushState(null, "", window.location.pathname);
    setSelectedId(null);
    setView("home");
  }

  function goView(next: View) {
    window.history.pushState(
      null,
      "",
      next === "home" ? window.location.pathname : `?view=${next}`,
    );
    setSelectedId(null);
    setView(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function search(event?: FormEvent) {
    event?.preventDefault();
    const next = { ...draft };
    window.history.pushState(null, "", browseUrl(next));
    setOffset(0);
    setActive(next);
    setSelectedId(null);
    setView("browse");
  }

  function clearSearch() {
    setDraft(initialFilters);
    setActive(initialFilters);
    setOffset(0);
    window.history.pushState(null, "", browseUrl(initialFilters));
  }

  function changePage(next: number) {
    setOffset(next);
    window.history.pushState(null, "", browseUrl(active, next));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function browseCategory(key: keyof SearchForm, value: string) {
    const next = { ...initialFilters, [key]: value };
    setDraft(next);
    setActive(next);
    setOffset(0);
    window.history.pushState(null, "", browseUrl(next));
    setView("browse");
  }

  const comparison = detail?.comparisons[mode];
  function chooseSegment(n: number) {
    if (n === segment) return;
    window.history.pushState(
      null,
      "",
      "?record=" + encodeURIComponent(selectedId!) + "&segment=" + n,
    );
    setSegment(n);
  }
  const scopeLinks = (
    <div className="link-row">
      {(Object.keys(scopes) as (keyof typeof scopes)[]).map((scope) => (
        <a
          key={scope}
          href={`?view=${view}&scope=${scope}`}
          aria-current={subset === scope ? "page" : undefined}
        >
          {scopes[scope]}
          {scope === subset ? " ✓" : ""}
        </a>
      ))}
    </div>
  );
  const downloadParams: QueryFilters = { ...active };

  return (
    <div className="site-shell">
      <header className="site-header">
        <div className="header-inner">
          <button
            className="wordmark"
            onClick={goHome}
            aria-label="RNA Structural Transitions home"
          >
            <span className="mark">
              R<span>↔</span>
            </span>
            <span>
              RNA Structural
              <br />
              Transitions
            </span>
          </button>
          <nav aria-label="Primary navigation">
            {(
              [
                "home",
                "browse",
                "publications",
                "statistics",
                "download",
                "help",
              ] as const
            ).map((item) => (
              <button
                key={item}
                className={view === item ? "active" : ""}
                onClick={() => (item === "browse" ? goBrowse() : goView(item))}
              >
                {item === "home"
                  ? "Home"
                  : item[0].toUpperCase() + item.slice(1)}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <div className="release-banner">
        <span className="status-dot" /> Frozen release · {stats?.snapshot_id} ·{" "}
        {stats?.release} · Research access
      </div>

      {error && (
        <div className="page-notice error" role="alert">
          {error}
        </div>
      )}
      {loading && <div className="page-notice">Loading records…</div>}

      {view === "home" && (
        <>
          <section className="hero">
            <div className="hero-copy">
              <p className="kicker">
                An evidence-linked RNA structure resource
              </p>
              <h1>Explore how an RNA changes between structural states.</h1>
              <p className="lead">
                Each record connects the compared states, their structural
                sources, mapped base-pair changes and supporting literature.
              </p>
              <form className="hero-search" onSubmit={search}>
                <label htmlFor="home-search">Search transitions</label>
                <div>
                  <input
                    id="home-search"
                    value={draft.q}
                    onChange={(e) => setDraft({ ...draft, q: e.target.value })}
                    placeholder="RNA, ID, PDB, DOI, PMID…"
                  />
                  <button className="button primary">Search</button>
                </div>
              </form>
              <div className="hero-actions">
                <button className="button primary" onClick={goBrowse}>
                  Browse the records <span>↗</span>
                </button>
                <a className="button ghost" href={downloadUrl("csv")}>
                  Download summary CSV
                </a>
              </div>
            </div>
            <div
              className="hero-graphic"
              aria-label="HIV-1 DIS two-state illustration"
            >
              <div className="graphic-label">HIV-1 DIS · STRUCTURE DEMO</div>
              <div className="graphic-state">
                <span>01</span>
                <img
                  className="dis-art"
                  src={graphicA}
                  alt="HIV-1 DIS state A"
                />
                <strong>State A</strong>
              </div>
              <div className="graphic-arrow">↔</div>
              <div className="graphic-state">
                <span>02</span>
                <img
                  className="dis-art"
                  src={graphicB}
                  alt="HIV-1 DIS state B"
                />
                <strong>State B</strong>
              </div>
              <div className="graphic-foot">
                Mapped residues <span>·</span> Base-pair changes <span>·</span>{" "}
                Evidence
              </div>
            </div>
          </section>

          <section className="content-section overview-section">
            <div className="section-title">
              <p className="kicker">Frozen dataset</p>
              <h2>What is in the database</h2>
            </div>
            <div className="stat-grid">
              <div>
                <strong>{stats?.records ?? "—"}</strong>
                <span>transition records</span>
              </div>
              <div>
                <strong>{stats?.states ?? "—"}</strong>
                <span>structure states</span>
              </div>
              <div>
                <strong>{stats?.segments ?? "—"}</strong>
                <span>display segments</span>
              </div>
              <div>
                <strong>{stats?.citations ?? "—"}</strong>
                <span>distinct cited publications</span>
              </div>
            </div>
            <p className="method-note">
              {stats?.multiple} records contain several segments.{" "}
              {stats?.partial} comparisons cover a partial range. Each record
              contributes once to the totals.
            </p>
            <div className="category-links">
              <strong>Browse by RNA type</strong>
              {Object.entries(stats?.rna_type ?? {}).map(([value, count]) => (
                <button
                  key={value}
                  onClick={() => browseCategory("rna_type", value)}
                >
                  {label(value)} ({count})
                </button>
              ))}
            </div>
            <div className="category-links">
              <strong>Browse by trigger</strong>
              {Object.entries(stats?.trigger_type ?? {}).map(
                ([value, count]) => (
                  <button
                    key={value}
                    onClick={() => browseCategory("trigger_type", value)}
                  >
                    {label(value)} ({count})
                  </button>
                ),
              )}
            </div>
          </section>

          <section className="content-section">
            <div className="section-title row">
              <div>
                <p className="kicker">Starting points</p>
                <h2>Explore selected records</h2>
              </div>
              <button className="text-button" onClick={goBrowse}>
                View all records ↗
              </button>
            </div>
            <div className="feature-grid">
              {featured.map((record) => (
                <button
                  key={record.record_id}
                  className="feature-card"
                  onClick={() => openRecord(record.record_id)}
                >
                  <span className="mono">{record.record_id}</span>
                  <strong>{record.name}</strong>
                  <span>
                    {label(record.rna_type)} ·{" "}
                    {record.pdb_ids.join(" / ") || label(record.sources[0])}
                  </span>
                  <span className="feature-bottom">
                    Δbp {record.delta_bp} · Δext {record.delta_ext} <b>↗</b>
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="content-section scope-section">
            <div>
              <p className="kicker">How to read a record</p>
              <h2>Structure, comparison, evidence.</h2>
            </div>
            <p>
              Diagrams use adopted pairs. Dot-bracket notation shows normal
              pairs. Reported pairs can also be explored as arcs. Literature
              evidence and functional status accompany each record.
            </p>
          </section>
        </>
      )}

      {view === "browse" && (
        <main className="content-section browse-page">
          <div className="section-title">
            <p className="kicker">Dataset explorer</p>
            <h1>Browse structural transitions</h1>
            <p>
              Keyword searches IDs, names, aliases, gene, organism, Rfam, PDB,
              trigger and citation metadata. Sequence is a separate literal
              substring search (case insensitive; T/U unchanged).
            </p>
          </div>
          <form className="search-form" onSubmit={search}>
            <label className="search-main">
              <span>Search</span>
              <input
                value={draft.q}
                onChange={(e) => setDraft({ ...draft, q: e.target.value })}
                placeholder="e.g. TRS000001, preQ1, 6VUH"
              />
            </label>
            <label className="search-main">
              <span>Bound sequence substring</span>
              <input
                value={draft.sequence}
                onChange={(e) =>
                  setDraft({ ...draft, sequence: e.target.value })
                }
                placeholder="e.g. GGGAG"
              />
            </label>
            <div className="filter-grid">
              <label>
                <span>RNA type</span>
                <select
                  value={draft.rna_type}
                  onChange={(e) =>
                    setDraft({ ...draft, rna_type: e.target.value })
                  }
                >
                  <option value="">All RNA types</option>
                  {Object.keys(stats?.rna_type ?? {}).map((v) => (
                    <option key={v} value={v}>
                      {label(v)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Trigger</span>
                <select
                  value={draft.trigger_type}
                  onChange={(e) =>
                    setDraft({ ...draft, trigger_type: e.target.value })
                  }
                >
                  <option value="">All triggers</option>
                  {Object.keys(stats?.trigger_type ?? {}).map((v) => (
                    <option key={v} value={v}>
                      {label(v)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Structure source</span>
                <select
                  value={draft.source}
                  onChange={(e) =>
                    setDraft({ ...draft, source: e.target.value })
                  }
                >
                  <option value="">All sources</option>
                  {Object.keys(stats?.sources ?? {}).map((v) => (
                    <option key={v} value={v}>
                      {label(v)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>System class</span>
                <select
                  name="system_class"
                  value={draft.system_class}
                  onChange={(e) =>
                    setDraft({ ...draft, system_class: e.target.value })
                  }
                >
                  <option value="">All systems</option>
                  {Object.keys(stats?.system_class ?? {}).map((v) => (
                    <option key={v} value={v}>
                      {label(v)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Record scope</span>
                <select
                  name="scope"
                  value={draft.scope}
                  onChange={(e) =>
                    setDraft({ ...draft, scope: e.target.value })
                  }
                >
                  <option value="">All records</option>
                  {Object.entries(scopes)
                    .slice(1)
                    .map(([v, name]) => (
                      <option key={v} value={v}>
                        {name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                <span>Evidence basis</span>
                <select
                  value={draft.evidence_basis}
                  onChange={(e) =>
                    setDraft({ ...draft, evidence_basis: e.target.value })
                  }
                >
                  <option value="">All evidence</option>
                  {Object.keys(stats?.evidence_basis ?? {}).map((v) => (
                    <option key={v} value={v}>
                      {label(v)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Organism</span>
                <select
                  value={draft.organism}
                  onChange={(e) =>
                    setDraft({ ...draft, organism: e.target.value })
                  }
                >
                  <option value="">All organisms</option>
                  {Object.keys(stats?.organism ?? {}).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Sort by</span>
                <select
                  value={draft.sort}
                  onChange={(e) => setDraft({ ...draft, sort: e.target.value })}
                >
                  {[
                    ["record_id", "Record ID"],
                    ["name", "Molecule name"],
                    ["sequence_length", "Length"],
                    ["delta_bp", "Normal differences"],
                    ["delta_ext", "All differences"],
                  ].map(([v, name]) => (
                    <option key={v} value={v}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Order</span>
                <select
                  value={draft.order}
                  onChange={(e) =>
                    setDraft({ ...draft, order: e.target.value })
                  }
                >
                  <option value="asc">Ascending</option>
                  <option value="desc">Descending</option>
                </select>
              </label>
            </div>
            <div className="form-actions">
              <button className="button primary" type="submit">
                Apply filters
              </button>
              <button
                className="button plain"
                type="button"
                onClick={clearSearch}
              >
                Clear
              </button>
            </div>
          </form>
          <div className="results-head">
            <div>
              <h2>
                {total} {total === 1 ? "record" : "records"}
              </h2>
              <span>
                Frozen release · exports include every filtered result, across
                all pages
              </span>
            </div>
            <div className="download-links">
              <a href={downloadUrl("csv", downloadParams)}>CSV ↧</a>
              <a href={downloadUrl("json", downloadParams)}>JSON ↧</a>
            </div>
          </div>
          <div className="table-scroll">
            <table className="record-table">
              <thead>
                <tr>
                  <th>Record / molecule</th>
                  <th>Type / length</th>
                  <th>Trigger</th>
                  <th>Structure sources</th>
                  <th>Pair changes</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.record_id}>
                    <td>
                      <button
                        className="record-link"
                        onClick={() => openRecord(record.record_id)}
                      >
                        <span>{record.record_id}</span>
                        <strong>{record.name}</strong>
                        <small>
                          {record.organism || "Organism not recorded"}
                        </small>
                      </button>
                    </td>
                    <td>
                      {label(record.rna_type)}
                      <small className="table-sub">
                        {record.sequence_length ?? "N/A"} nt
                      </small>
                    </td>
                    <td>{label(record.trigger_type)}</td>
                    <td>
                      {record.pdb_ids.length
                        ? record.pdb_ids.join(" / ")
                        : record.sources.map(label).join(", ")}
                    </td>
                    <td>
                      <span className="delta-pill positive">
                        Δbp {record.delta_bp} · Δext {record.delta_ext}
                      </span>
                      <small className="table-sub">
                        {record.segment_total} segment
                        {record.segment_total === 1 ? "" : "s"}
                        {record.partial ? " · partial range" : ""}
                      </small>
                    </td>
                    <td>
                      {record.evidence_count} entries
                      <small className="table-sub">
                        {label(record.fc_status)}
                      </small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!records.length && (
              <p className="empty-state">No records match these filters.</p>
            )}
          </div>
          <div className="pagination">
            <span>
              Showing {total ? offset + 1 : 0}–
              {Math.min(offset + pageSize, total)} of {total}
            </span>
            <div>
              <button
                disabled={offset === 0}
                onClick={() => changePage(Math.max(0, offset - pageSize))}
              >
                Previous
              </button>
              <button
                disabled={offset + pageSize >= total}
                onClick={() => changePage(offset + pageSize)}
              >
                Next
              </button>
            </div>
          </div>
        </main>
      )}

      {view === "detail" && (
        <main className="content-section detail-page">
          <button className="back-button" onClick={goBrowse}>
            ← Back to records
          </button>
          {detail && comparison && (
            <StructureProvider
              key={detail.record_id + "/" + segment + "/" + mode}
              states={detail.states}
              comparison={comparison}
            >
              <div className="detail-title">
                <div>
                  <p className="kicker">
                    {detail.record_id} · {label(detail.rna_type)}
                  </p>
                  <h1>{detail.name}</h1>
                  <p>{detail.organism || "Organism not recorded"}</p>
                </div>
                <div className="detail-actions">
                  <a
                    href={
                      API_BASE_URL +
                      "/api/v1/records/" +
                      detail.record_id +
                      "/download?segment=" +
                      segment
                    }
                  >
                    View JSON ↧
                  </a>
                  <a href={downloadUrl("csv", { q: detail.record_id })}>
                    CSV ↧
                  </a>
                </div>
              </div>
              <div className="review-alert">
                <strong>Whole molecule</strong>
                <span>
                  Δbp {detail.delta_bp} · Δext {detail.delta_ext} · Normalized
                  Δbp {detail.delta_bp_norm.toFixed(4)} ·{" "}
                  {detail.partial ? "Partial comparison" : "Common range"} ·{" "}
                  {detail.comparable_range}
                </span>
              </div>
              <div className="view-picker">
                <div role="group" aria-label="Structure view">
                  {[0, ...detail.segments.map((x) => x.segment_index)].map(
                    (i) => (
                      <button
                        key={i}
                        aria-pressed={segment === i}
                        onClick={() => chooseSegment(i)}
                      >
                        {i ? "Segment " + i : "Whole molecule"}
                      </button>
                    ),
                  )}
                </div>
                <small>
                  {segment
                    ? detail.segments[segment - 1].split_intervals
                        .map(
                          (x) => x.chain_role + " " + x.ref_lo + "–" + x.ref_hi,
                        )
                        .join(" · ")
                    : "Full chain projection · overlapping reference positions can appear once per chain"}
                </small>
              </div>
              <Alignment />
              <div className="detail-metadata">
                <div>
                  <span>Transition trigger</span>
                  <strong>{label(detail.trigger_type)}</strong>
                  <p>{label(detail.evidence_basis)}</p>
                </div>
                <div>
                  <span>Functional evidence</span>
                  <strong>{label(detail.fc_status)}</strong>
                  <p>
                    {detail.fc_status === "not_tested"
                      ? "Direction untested"
                      : label(detail.fc_change)}
                  </p>
                </div>
                <div>
                  <span>Shared positions in view</span>
                  <strong>{comparison.comparable_residue_count}</strong>
                  <p>
                    {detail.segment_total} segment(s) · {detail.sequence_length}{" "}
                    nt reference
                  </p>
                </div>
                <div>
                  <span>Record evidence</span>
                  <strong>{detail.evidence.length}</strong>
                  <p>{detail.citations.length} recorded citation(s)</p>
                </div>
              </div>
              <section className="identity-box">
                <h2>RNA identity and function</h2>
                <p>{detail.profile?.summary}</p>
                <p>{detail.function_change.summary}</p>
                <dl>
                  {[
                    ["RNA ID", detail.rna_id],
                    [
                      "Gene / Rfam",
                      [detail.gene, detail.rfam_acc]
                        .filter(Boolean)
                        .join(" / "),
                    ],
                    ["Aliases", detail.aliases.join(", ")],
                    ["State A", detail.function_change.state_a],
                    ["State B", detail.function_change.state_b],
                    ["Reported effect", detail.function_change.value],
                    [
                      "Function evidence",
                      detail.function_change.evidence_ids?.join(", "),
                    ],
                  ].map(([name, value]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{value || "Not reported"}</dd>
                    </div>
                  ))}
                </dl>
                <details>
                  <summary>Biological context</summary>
                  {[
                    detail.profile?.biological_role,
                    detail.profile?.functional_context,
                    detail.profile?.discovery_background,
                  ].map((v, i) => v && <p key={i}>{v}</p>)}
                </details>
              </section>
              <section className="detail-section">
                <div className="section-title">
                  <p className="kicker">01 / Structures</p>
                  <h2>Compare structures</h2>
                  <p>
                    Linked positions share a chain role and reference number.{" "}
                    {comparison.unordered ? "A and B are unordered. " : ""}
                    Select a changed interval to zoom in on both states.
                  </p>
                </div>
                <StructureExplorer
                  onTier={setMode}
                  metadata={(s) => (
                    <dl className="state-details">
                      {[
                        ["Structure source", s.structure_source],
                        ["Structure basis", label(s.structure_basis)],
                        ["PDB", s.pdb_id],
                        ["Method", s.method],
                        ["Normal pairs", s.n_normal_pairs],
                        ["In DBN", s.n_dbn_pairs],
                        ["Omitted from DBN", s.n_dbn_dropped_pairs],
                        ["Sequence blocks", s.blocks],
                      ].map(([name, v]) => (
                        <div key={name}>
                          <dt>{name}</dt>
                          <dd>{v ?? "Not recorded"}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                />
                {detail.boundary.length > 0 && (
                  <details className="identity-box">
                    <summary>
                      Pairs outside this segment ({detail.boundary.length})
                    </summary>
                    <p>
                      These pairs have one or both endpoints outside this view.
                      See the whole molecule for their context.
                    </p>
                    <div className="pair-list">
                      {detail.boundary.map((p, i) => (
                        <code key={i}>
                          {p.ref_role_a}:{p.ref_pos_a} ↔ {p.ref_role_b}:
                          {p.ref_pos_b} · {p.present_in} · {label(p.scope)} ·{" "}
                          {p.is_normal ? "Normal" : "Noncanonical"}{" "}
                          {p.partner_segment_ids?.join(", ")}
                        </code>
                      ))}
                    </div>
                  </details>
                )}
              </section>
              <section className="detail-section">
                <div className="section-title">
                  <p className="kicker">02 / Comparison</p>
                  <h2>Base-pair changes</h2>
                  <p>
                    Whole molecule · Δbp {detail.delta_bp} normal differences /
                    Δext {detail.delta_ext} differences across all adopted
                    pairs. Counts use the common recorded range.
                  </p>
                </div>
                <div className="compare-panel">
                  <div className="tier-tabs">
                    {(["normal", "all"] as const).map((t) => (
                      <button
                        key={t}
                        aria-pressed={mode === t}
                        className={mode === t ? "active" : ""}
                        onClick={() => setMode(t)}
                      >
                        {t === "normal" ? "Normal pairs" : "All pairs"}
                      </button>
                    ))}
                  </div>
                  <p className="metric-foot comparison-total">
                    <strong>
                      {segment ? "Segment " + segment : "Whole molecule"}
                    </strong>{" "}
                    · {comparison.display_change_count} changed pairs in this
                    view
                  </p>
                  <div className="compare-stats">
                    {[
                      [
                        comparison.gained_pairs.length,
                        comparison.unordered ? "B only" : "gained",
                      ],
                      [
                        comparison.lost_pairs.length,
                        comparison.unordered ? "A only" : "lost",
                      ],
                      [comparison.shared, "shared"],
                      [comparison.display_change_count, "total changed"],
                    ].map(([v, name]) => (
                      <div key={name}>
                        <strong>{v}</strong>
                        <span>{name}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pair-list-grid">
                    {[comparison.gained_pairs, comparison.lost_pairs].map(
                      (pairs, i) => (
                        <details key={i}>
                          <summary>
                            {i ? "A only" : "B only"} ({pairs.length})
                          </summary>
                          <div className="pair-list">
                            {pairs.map((pair, j) => (
                              <code key={j}>{pairLabel(pair)}</code>
                            ))}
                          </div>
                        </details>
                      ),
                    )}
                  </div>
                  <p className="metric-foot">
                    Whole molecule · Normal pairs · A only {detail.n_lost} · B
                    only {detail.n_gained} · Shared {detail.n_shared} · Union{" "}
                    {detail.n_comparable}. Source classifications apply to
                    states. They do not establish individual experimental
                    support for every pair.
                  </p>
                </div>
              </section>
              <section className="detail-section">
                <div className="section-title">
                  <p className="kicker">03 / Sources</p>
                  <h2>Evidence and literature</h2>
                  <p>
                    Function, evidence and citations belong to the original
                    record.
                  </p>
                </div>
                <div className="evidence-grid">
                  <div>
                    <h3>Evidence entries</h3>
                    {detail.evidence.length === 0 && (
                      <p>Not recorded; absence is not negative evidence.</p>
                    )}
                    {detail.evidence.map((ev) => (
                      <article className="evidence-item" key={ev.ev_id}>
                        <span className="mono">
                          {ev.ev_id} · {ev.state_id || "Record"} ·{" "}
                          {label(ev.ev_type)} · {label(ev.source_class)}
                        </span>
                        <p>{ev.description}</p>
                        <small>
                          Level: {label(ev.level)} · Strength:{" "}
                          {label(ev.strength)} · Function strength:{" "}
                          {label(ev.function_strength)}
                        </small>
                        <small>
                          Figures: {ev.figures || "N/A"} · Page:{" "}
                          {ev.page_ref || "N/A"} · Locator:{" "}
                          {ev.locator || "N/A"}
                        </small>
                        <small>Citation: {ev.cite_id || "N/A"}</small>
                      </article>
                    ))}
                  </div>
                  <div>
                    <h3>Recorded citations</h3>
                    {detail.citations.map((citation) => (
                      <article className="citation-item" key={citation.cite_id}>
                        <span className="mono">
                          {citation.cite_id} · {citation.year || "Year pending"}
                        </span>
                        <strong>
                          {citation.title || "Title not recorded"}
                        </strong>
                        <span>
                          {citation.authors || "Authors not recorded"} ·{" "}
                          {citation.journal || "Journal not recorded"}
                        </span>
                        {citation.doi && (
                          <a
                            href={`https://doi.org/${encodeURI(citation.doi)}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            DOI: {citation.doi} ↗
                          </a>
                        )}
                        {citation.pmid && (
                          <a
                            href={`https://pubmed.ncbi.nlm.nih.gov/${citation.pmid}/`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            PMID: {citation.pmid} ↗
                          </a>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              </section>

              <section className="provenance-box">
                <div>
                  <p className="kicker">Record provenance</p>
                  <h2>Trace this entry</h2>
                  <p>
                    {detail.metric_version} · {stats?.release} ·{" "}
                    {stats?.snapshot_id}
                  </p>
                </div>
                <a
                  className="button ghost"
                  href={downloadUrl("json", { q: detail.record_id })}
                >
                  Download summary JSON ↧
                </a>
              </section>
            </StructureProvider>
          )}
        </main>
      )}

      {view === "publications" && (
        <main className="content-section simple-page">
          <div className="section-title">
            <p className="kicker">Literature index</p>
            <h1>Publications</h1>
            <p>
              Citations are grouped by citation ID and linked to the records
              they support.
            </p>
          </div>
          {scopeLinks}
          <label className="inline-search">
            Search title, DOI, PMID, author or journal
            <input
              value={publicationQuery}
              onChange={(e) => setPublicationQuery(e.target.value)}
              placeholder="Search publications"
            />
          </label>
          <p>{publications.length} matching publications in this selection</p>
          <div className="publication-list">
            {publications.map((pub) => (
              <article key={pub.cite_id}>
                <span className="kicker">
                  {pub.year || "Year not recorded"} ·{" "}
                  {pub.journal || "Journal not recorded"}
                </span>
                <h2>{pub.title || "Title not recorded"}</h2>
                <p>{pub.authors || "Authors not recorded"}</p>
                <div className="link-row">
                  {pub.doi && (
                    <a
                      href={`https://doi.org/${encodeURI(pub.doi)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      DOI ↗
                    </a>
                  )}
                  {pub.pmid && (
                    <a
                      href={`https://pubmed.ncbi.nlm.nih.gov/${pub.pmid}/`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      PubMed ↗
                    </a>
                  )}
                </div>
                <strong>
                  {pub.records.length} linked record
                  {pub.records.length === 1 ? "" : "s"}
                </strong>
                <div className="link-row">
                  {pub.records.map((id) => (
                    <button key={id} onClick={() => openRecord(id)}>
                      {id} ↗
                    </button>
                  ))}
                </div>
              </article>
            ))}
            {!publications.length && !loading && (
              <p className="empty-state">No publications match.</p>
            )}
          </div>
        </main>
      )}

      {view === "statistics" && (
        <main className="content-section simple-page">
          <div className="section-title">
            <p className="kicker">Frozen release · {stats?.snapshot_id}</p>
            <h1>Statistics</h1>
            <p>
              One record per molecule. Segments share the original function and
              evidence.
            </p>
          </div>
          {scopeLinks}
          <a
            className="button ghost"
            href={API_BASE_URL + "/api/v1/stats/download?scope=" + subset}
          >
            Download chart data JSON ↧
          </a>
          {stats && (
            <>
              <div className="stat-grid stats-overview">
                {[
                  [stats.records, "records"],
                  [stats.states, "states"],
                  [stats.segments, "display segments"],
                  [stats.citations, "publications"],
                ].map(([v, k]) => (
                  <div key={k}>
                    <strong>{v}</strong>
                    <span>{k}</span>
                  </div>
                ))}
              </div>
              <p className="method-note">
                {stats.evidence} evidence entries · {stats.partial} partial
                comparisons · {stats.multiple} records with multiple segments
              </p>
              <div className="chart-grid">
                {(
                  [
                    ["RNA type", stats.rna_type],
                    ["Trigger", stats.trigger_type],
                    ["State source", stats.sources],
                    ["Functional evidence", stats.fc_status],
                    ["Evidence basis", stats.evidence_basis],
                    ["System", stats.system_class],
                  ] as [string, Record<string, number>][]
                ).map(([name, values]) => {
                  const n =
                    values === stats.sources ? stats.states : stats.records;
                  return (
                    <section key={name} className="chart-card">
                      <h2>{name}</h2>
                      <p>
                        {values === stats.sources ? "States" : "Records"} · n=
                        {n}
                      </p>
                      {Object.entries(values).map(([key, v]) => (
                        <div className="bar-row" key={key}>
                          <span>{label(key)}</span>
                          <div>
                            <i
                              style={{
                                width: (v / Math.max(n, 1)) * 100 + "%",
                              }}
                            />
                          </div>
                          <strong>{v}</strong>
                        </div>
                      ))}
                    </section>
                  );
                })}
              </div>
            </>
          )}
        </main>
      )}
      {view === "download" && (
        <main className="content-section simple-page">
          <div className="section-title">
            <p className="kicker">Machine-readable data</p>
            <h1>Download</h1>
            <p>
              {stats?.snapshot_id} · {stats?.release} · Use Browse to export
              filtered records.
            </p>
          </div>
          <div className="download-grid">
            {(["csv", "json"] as const).map((f) => (
              <article key={f}>
                <h2>Transition summaries</h2>
                <p>
                  One row per molecule, including both pair metrics and
                  functional status.
                </p>
                <a href={downloadUrl(f)}>Download {f.toUpperCase()} ↧</a>
              </article>
            ))}
            <article>
              <h2>Statistics</h2>
              <p>Counts by record and structural state.</p>
              <a href={API_BASE_URL + "/api/v1/stats/download"}>
                Download JSON ↧
              </a>
            </article>
            <article>
              <h2>Programmatic access</h2>
              <p>
                Query each record with segment=0 for the molecule or a one-based
                segment index for a window.
              </p>
              <a href={API_BASE_URL + "/docs"}>API documentation ↗</a>
            </article>
          </div>
        </main>
      )}
      {view === "help" && (
        <main className="content-section simple-page help-page">
          <div className="section-title">
            <h1>Help</h1>
          </div>
          <section>
            <h2>Search and scope</h2>
            <p>
              Search IDs, names, genes and literature. Sequence search matches
              literal substrings. The same filters apply to downloads across
              pages.
            </p>
          </section>
          <section>
            <h2>Read the comparison</h2>
            <p>
              Δbp counts normal pairs present in just one state. Δext uses all
              adopted pairs, including noncanonical pairs. Both endpoints must
              lie in the common recorded intervals of their chain roles.
              Normalized Δbp divides Δbp by the union of normal pairs.
            </p>
            <p>
              Normal pairs include AU, GC and GU with cWW or undetermined
              geometry. Dot-bracket notation represents normal pairs subject to
              one partner per base. An ampersand separates blocks. A dot can
              also mark a site outside common coverage. N is an unknown base.
            </p>
            <p>
              Select a base or bracket to inspect both states. Gold marks a
              partner switch, green marks B only and orange marks A only. The
              legend counts sites. The comparison table counts pairs. Escape
              resets the focus.
            </p>
          </section>
          <section>
            <h2>Interpret the evidence</h2>
            <p>
              Separate tested function from inference and untested function. A
              missing effect size or citation needs source review. A segment
              inherits evidence from its molecule and is never counted as an
              additional record.
            </p>
          </section>
        </main>
      )}

      <footer className="site-footer">
        <div>
          <strong>RNA Structural Transitions</strong>
          <span>{stats?.snapshot_id || "Frozen dataset"}</span>
        </div>
        <div>
          <a href={`${API_BASE_URL}/docs`} target="_blank" rel="noreferrer">
            API documentation ↗
          </a>
          <span>Frozen release · REL005</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
