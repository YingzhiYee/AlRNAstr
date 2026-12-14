import { FormEvent, useEffect, useState } from "react";
import {
  API_BASE_URL, Comparison, Publication, QueryFilters, RecordDetail, RecordSummary, StatsResponse,
  downloadUrl, fetchComparison, fetchPublications, fetchRecord, fetchRecords, fetchStats, rawUrl
} from "./api";
import { SecondaryStructureViewer } from "./SecondaryStructureViewer";
import "./styles.css";
import "./structure-layout.css";

type View = "home" | "browse" | "detail" | "publications" | "statistics" | "download" | "help";
type Tier = "formal" | "extended";

const initialFilters = { q: "", sequence: "", rna_type: "", trigger_type: "", organism: "", source_type: "", change_class: "", sort: "record_id", order: "asc" };
type SearchForm = typeof initialFilters;
const pageSize = 20;
function filtersFromUrl(): SearchForm {
  const params = new URLSearchParams(window.location.search);
  return Object.fromEntries(Object.entries(initialFilters).map(([key, fallback]) => [key, params.get(key) ?? fallback])) as SearchForm;
}
function viewFromUrl(): View {
  const params = new URLSearchParams(window.location.search);
  if (params.has("record")) return "detail";
  const view = params.get("view");
  return view === "browse" || view === "publications" || view === "statistics" || view === "download" || view === "help" ? view : "home";
}
function browseUrl(form: SearchForm, offset = 0): string {
  const params = new URLSearchParams({ view: "browse" });
  Object.entries(form).forEach(([key, value]) => { if (value && value !== initialFilters[key as keyof SearchForm]) params.set(key, value); });
  if (offset) params.set("offset", String(offset));
  return `?${params}`;
}

function label(value: string | null | undefined): string {
  return value ? value.replaceAll("_", " ") : "Not recorded";
}

function pairLabel(pair: { a: { chain_role: string; ref_pos: number }; b: { chain_role: string; ref_pos: number } }) {
  return `${pair.a.chain_role}:${pair.a.ref_pos} ↔ ${pair.b.chain_role}:${pair.b.ref_pos}`;
}

function changeClass(record: RecordSummary) {
  if (record.formal_delta === null || record.extended_delta === null) return "Not computable";
  if (record.formal_delta > 0) return "Formal pair change";
  if (record.extended_delta > 0) return "Extended pairs only";
  return "No pair delta";
}

function App() {
  const initialId = new URLSearchParams(window.location.search).get("record");
  const [view, setView] = useState<View>(viewFromUrl);
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [draft, setDraft] = useState<SearchForm>(filtersFromUrl);
  const [active, setActive] = useState<SearchForm>(filtersFromUrl);
  const [offset, setOffset] = useState(() => Math.max(0, Number(new URLSearchParams(window.location.search).get("offset")) || 0));
  const [publications, setPublications] = useState<Publication[]>([]);
  const [publicationQuery, setPublicationQuery] = useState("");
  const [records, setRecords] = useState<RecordSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [comparisons, setComparisons] = useState<Partial<Record<Tier, Comparison>>>({});
  const [tier, setTier] = useState<Tier>("formal");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchStats().then(setStats)
      .catch((reason: Error) => setError(reason.message));
  }, []);

  useEffect(() => {
    if (view !== "browse") return;
    let cancelled = false;
    setLoading(true); setError(null);
    fetchRecords({ ...active, limit: pageSize, offset }).then(page => {
      if (!cancelled) { setRecords(page.items); setTotal(page.total); }
    }).catch((reason: Error) => { if (!cancelled) setError(reason.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [view, active, offset]);

  useEffect(() => {
    if (view !== "publications") return;
    let cancelled = false;
    setLoading(true); setError(null);
    fetchPublications(publicationQuery).then(data => { if (!cancelled) setPublications(data.items); })
      .catch((reason: Error) => { if (!cancelled) setError(reason.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [view, publicationQuery]);

  useEffect(() => {
    function onPopState() {
      const id = new URLSearchParams(window.location.search).get("record");
      setSelectedId(id);
      setView(viewFromUrl());
      const next = filtersFromUrl();
      setActive(next); setDraft(next);
      setOffset(Math.max(0, Number(new URLSearchParams(window.location.search).get("offset")) || 0));
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!selectedId) { setDetail(null); setComparisons({}); return; }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDetail(null);
    setComparisons({});
    Promise.all([fetchRecord(selectedId), fetchComparison(selectedId, "formal"), fetchComparison(selectedId, "extended")]).then(([record, formal, extended]) => {
      if (cancelled) return;
      setDetail(record);
      setComparisons({ formal, extended });
      setView("detail");
    }).catch((reason: Error) => { if (!cancelled) setError(reason.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId]);

  function openRecord(id: string) {
    window.history.pushState(null, "", `?record=${encodeURIComponent(id)}`);
    setSelectedId(id);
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
    window.history.pushState(null, "", next === "home" ? window.location.pathname : `?view=${next}`);
    setSelectedId(null); setView(next); window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function search(event?: FormEvent) {
    event?.preventDefault();
    const next = { ...draft };
    window.history.pushState(null, "", browseUrl(next));
    setOffset(0); setActive(next); setSelectedId(null); setView("browse");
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
    setDraft(next); setActive(next); setOffset(0);
    window.history.pushState(null, "", browseUrl(next)); setView("browse");
  }

  const activeComparison = comparisons[tier];
  const downloadParams: QueryFilters = { ...active };

  return (
    <div className="site-shell">
      <header className="site-header">
        <div className="header-inner">
          <button className="wordmark" onClick={goHome} aria-label="RNA Structural Transitions home">
            <span className="mark">R<span>↔</span></span><span>RNA Structural<br />Transitions</span>
          </button>
          <nav aria-label="Primary navigation">
            {(["home", "browse", "publications", "statistics", "download", "help"] as const).map(item =>
              <button key={item} className={view === item ? "active" : ""} onClick={() => item === "browse" ? goBrowse() : goView(item)}>{item === "home" ? "Home" : item[0].toUpperCase() + item.slice(1)}</button>)}
          </nav>
        </div>
      </header>

      <div className="release-banner">
        <span className="status-dot" /> Candidate snapshot · {stats?.snapshot_id ?? "loading"} · Records remain provisional pending source review
      </div>

      {error && <div className="page-notice error" role="alert">{error}</div>}
      {loading && <div className="page-notice">Loading records…</div>}

      {view === "home" && <>
        <section className="hero">
          <div className="hero-copy">
            <p className="kicker">An evidence-linked RNA structure resource</p>
            <h1>Explore how an RNA changes between structural states.</h1>
            <p className="lead">Each record connects the compared states, their structural sources, mapped base-pair changes and supporting literature.</p>
            <form className="hero-search" onSubmit={search}><label htmlFor="home-search">Search transitions</label><div><input id="home-search" value={draft.q} onChange={e => setDraft({ ...draft, q: e.target.value })} placeholder="RNA, ID, PDB, DOI, PMID…" /><button className="button primary">Search</button></div></form>
            <div className="hero-actions">
              <button className="button primary" onClick={goBrowse}>Browse the records <span>↗</span></button>
              <a className="button ghost" href={downloadUrl("csv")}>Download summary CSV</a>
            </div>
          </div>
          <div className="hero-graphic" aria-label="Two RNA structure states connected by a comparison">
            <div className="graphic-label">STRUCTURAL TRANSITION</div>
            <div className="graphic-state"><span>01</span><i className="motif motif-one" /><strong>State A</strong></div>
            <div className="graphic-arrow">↔</div>
            <div className="graphic-state"><span>02</span><i className="motif motif-two" /><strong>State B</strong></div>
            <div className="graphic-foot">Mapped residues <span>·</span> Base-pair changes <span>·</span> Evidence</div>
          </div>
        </section>

        <section className="content-section overview-section">
          <div className="section-title"><p className="kicker">Current candidate set</p><h2>What is in the database</h2></div>
          <div className="stat-grid">
            <div><strong>{stats?.record_count ?? "—"}</strong><span>transition records</span></div>
            <div><strong>{stats?.state_count ?? "—"}</strong><span>structure states</span></div>
            <div><strong>{stats?.rna_count ?? "—"}</strong><span>distinct RNA entities</span></div>
            <div><strong>{stats?.publication_count ?? "—"}</strong><span>distinct cited publications</span></div>
          </div>
          <p className="method-note">Counts describe the candidate snapshot. Pair changes are calculated on residues mapped in both compared states; extended pairs are reported separately.</p>
          <div className="category-links"><strong>Browse by RNA type</strong>{Object.entries(stats?.rna_types ?? {}).map(([value, count]) => <button key={value} onClick={() => browseCategory("rna_type", value)}>{label(value)} ({count})</button>)}</div>
          <div className="category-links"><strong>Browse by trigger</strong>{Object.entries(stats?.trigger_types ?? {}).map(([value, count]) => <button key={value} onClick={() => browseCategory("trigger_type", value)}>{label(value)} ({count})</button>)}</div>
        </section>

        <section className="content-section">
          <div className="section-title row"><div><p className="kicker">Starting points</p><h2>Explore selected records</h2></div><button className="text-button" onClick={goBrowse}>View all records ↗</button></div>
          <div className="feature-grid">
            {stats?.featured.map((record) => <button key={record.record_id} className="feature-card" onClick={() => openRecord(record.record_id)}>
              <span className="mono">{record.record_id}</span><strong>{record.rna_name}</strong>
              <span>{label(record.rna_type)} · {record.pdb_ids.join(" / ") || label(record.source_types[0])}</span>
              <span className="feature-bottom">{record.formal_delta} formal pair changes <b>↗</b></span>
            </button>)}
          </div>
        </section>

        <section className="content-section scope-section">
          <div><p className="kicker">How to read a record</p><h2>Structure, comparison, evidence.</h2></div>
          <p>The state diagrams show the supplied dot-bracket structures. Pair-change counts come from adopted pair annotations on shared mapped residues. Every record retains the source JSON, review status and literature evidence.</p>
        </section>
      </>}

      {view === "browse" && <main className="content-section browse-page">
        <div className="section-title"><p className="kicker">Dataset explorer</p><h1>Browse structural transitions</h1><p>Keyword searches IDs, names, aliases, gene, organism, Rfam, PDB, trigger and citation metadata. Sequence is a separate literal substring search (case insensitive; T/U unchanged).</p></div>
        <form className="search-form" onSubmit={search}>
          <label className="search-main"><span>Search</span><input value={draft.q} onChange={e => setDraft({ ...draft, q: e.target.value })} placeholder="e.g. TRS000001, preQ1, 6VUH" /></label>
          <label className="search-main"><span>Reference sequence substring</span><input value={draft.sequence} onChange={e => setDraft({ ...draft, sequence: e.target.value })} placeholder="e.g. GGGAG" /></label>
          <div className="filter-grid">
            <label><span>RNA type</span><select value={draft.rna_type} onChange={e => setDraft({ ...draft, rna_type: e.target.value })}><option value="">All RNA types</option>{Object.keys(stats?.rna_types ?? {}).map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label>
            <label><span>Trigger</span><select value={draft.trigger_type} onChange={e => setDraft({ ...draft, trigger_type: e.target.value })}><option value="">All triggers</option>{Object.keys(stats?.trigger_types ?? {}).map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label>
            <label><span>Structure source</span><select value={draft.source_type} onChange={e => setDraft({ ...draft, source_type: e.target.value })}><option value="">All sources</option>{Object.keys(stats?.source_types ?? {}).map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label>
            <label><span>Pair change</span><select value={draft.change_class} onChange={e => setDraft({ ...draft, change_class: e.target.value })}><option value="">All classes</option><option value="formal">Formal pair change</option><option value="extended">Extended only</option><option value="none">No pair delta</option></select></label>
            <label><span>Organism</span><select value={draft.organism} onChange={e => setDraft({ ...draft, organism: e.target.value })}><option value="">All organisms</option>{(stats?.organisms ?? []).map(v => <option key={v} value={v}>{v}</option>)}</select></label>
            <label><span>Sort by</span><select value={draft.sort} onChange={e => setDraft({ ...draft, sort: e.target.value })}>{[["record_id", "Record ID"], ["rna_name", "RNA name"], ["sequence_length", "Length"], ["formal_delta", "Formal Δ"], ["extended_delta", "Extended Δ"]].map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>
            <label><span>Order</span><select value={draft.order} onChange={e => setDraft({ ...draft, order: e.target.value })}><option value="asc">Ascending</option><option value="desc">Descending</option></select></label>
          </div>
          <div className="form-actions"><button className="button primary" type="submit">Apply filters</button><button className="button plain" type="button" onClick={clearSearch}>Clear</button></div>
        </form>
        <div className="results-head"><div><h2>{total} {total === 1 ? "record" : "records"}</h2><span>Candidate snapshot · exports include every filtered result, across all pages</span></div><div className="download-links"><a href={downloadUrl("csv", downloadParams)}>CSV ↧</a><a href={downloadUrl("json", downloadParams)}>JSON ↧</a></div></div>
        <div className="table-scroll"><table className="record-table"><thead><tr><th>Record / RNA</th><th>Type / length</th><th>Trigger</th><th>Structure sources</th><th>Formal / extended Δ</th><th>Evidence</th></tr></thead><tbody>
          {records.map(record => <tr key={record.record_id}>
            <td><button className="record-link" onClick={() => openRecord(record.record_id)}><span>{record.record_id}</span><strong>{record.rna_name}</strong><small>{record.organism || "Organism not recorded"}</small></button></td>
            <td>{label(record.rna_type)}<small className="table-sub">{record.sequence_length ?? "N/A"} nt</small></td><td>{label(record.trigger_type)}</td>
            <td>{record.pdb_ids.length ? record.pdb_ids.join(" / ") : record.source_types.map(label).join(", ")}</td>
            <td><span className={`delta-pill ${record.formal_delta ? "positive" : "muted"}`}>{record.formal_delta ?? "N/A"} / {record.extended_delta ?? "N/A"}</span><small className="table-sub">{changeClass(record)}</small></td>
            <td>{record.evidence_count} entries</td>
          </tr>)}
        </tbody></table>{!records.length && <p className="empty-state">No records match these filters.</p>}</div>
        <div className="pagination"><span>Showing {total ? offset + 1 : 0}–{Math.min(offset + pageSize, total)} of {total}</span><div><button disabled={offset === 0} onClick={() => changePage(Math.max(0, offset - pageSize))}>Previous</button><button disabled={offset + pageSize >= total} onClick={() => changePage(offset + pageSize)}>Next</button></div></div>
      </main>}

      {view === "detail" && <main className="content-section detail-page">
        <button className="back-button" onClick={goBrowse}>← Back to records</button>
        {detail && <>
          <div className="detail-title"><div><p className="kicker">{detail.record_id} · {label(detail.rna.rna_type)}</p><h1>{detail.rna.name}</h1><p>{detail.rna.organism || "Organism not recorded"}</p></div><div className="detail-actions"><a href={rawUrl(detail.record_id)} target="_blank" rel="noreferrer">Raw JSON ↗</a><a href={downloadUrl("csv", { q: detail.record_id })}>CSV ↧</a></div></div>
          <div className="review-alert"><strong>Provisional record</strong><span>Review status: {label(detail.review_status)}. Literature and structure attribution are shown as recorded in this candidate snapshot.</span></div>

          <div className="detail-metadata">
            <div><span>Transition trigger</span><strong>{label(detail.transition.trigger_type)}</strong><p>{detail.transition.trigger_detail || "No further detail"}</p></div>
            <div><span>States</span><strong>{detail.states.length}</strong><p>{detail.states.map(s => label(s.state_class)).join(" → ")}</p></div>
            <div><span>Shared mapped residues</span><strong>{detail.metrics.formal.comparable_residue_count}</strong><p>First → last state; {label(detail.metrics.formal.scope)}</p></div>
            <div><span>Record evidence</span><strong>{detail.evidence.length}</strong><p>{detail.citations.length} recorded citation(s)</p></div>
          </div>
          <section className="identity-box"><h2>RNA identity and transition</h2><dl><div><dt>RNA ID</dt><dd>{detail.rna.rna_id}</dd></div><div><dt>Gene / Rfam</dt><dd>{detail.rna.gene || "N/A"} / {detail.rna.rfam_acc || "N/A"}</dd></div><div><dt>Construct</dt><dd>{label(detail.rna.construct_class)}</dd></div><div><dt>Aliases</dt><dd>{detail.rna.aliases?.join(", ") || "N/A"}</dd></div><div><dt>Mechanism</dt><dd>{label(detail.transition.mechanism_class)}</dd></div><div><dt>Functional effect</dt><dd>{detail.transition.functional_effect || "Not recorded"}</dd></div><div><dt>Causal link</dt><dd>{label(detail.transition.causal_link)}</dd></div><div><dt>Negative control flag</dt><dd>{detail.transition.is_negative_control === null ? "Not recorded" : String(detail.transition.is_negative_control)}</dd></div></dl><details><summary>Reference sequence · {label(detail.seq_kind)}</summary><code>{detail.reference_sequence || "Not recorded"}</code></details></section>

          <section className="detail-section"><div className="section-title"><p className="kicker">01 / Structures</p><h2>Ordered states</h2><p>All states are shown in source order. The comparison uses the first and last states only. Each diagram uses that state's observed residue sequence; chain boundaries are preserved.</p></div>
            <div className={`states-grid${detail.states.some(state => state.n_nts > 250) ? " large-structures" : ""}`}>{detail.states.map(state => <article className="state-card" key={state.state_id}>
              <div className="state-card-head"><span className="state-number">0{state.ordinal + 1}</span><div><h3>{label(state.state_class)}</h3><p className="mono">{state.state_id}</p></div></div>
              <div className="state-facts"><span>{label(state.source_type)}</span><span>{state.n_nts} nt</span><span>{state.chain_count} chain{state.chain_count === 1 ? "" : "s"}</span></div>
              <SecondaryStructureViewer label={label(state.state_class)} sequence={state.sequence} dotBracket={state.dbn} nNts={state.n_nts} source={state.display_tool || state.display_extraction_method || "DBN"} />
              <dl className="state-details"><div><dt>PDB</dt><dd>{state.pdb_id ? <a href={`https://www.rcsb.org/structure/${encodeURIComponent(state.pdb_id)}`} target="_blank" rel="noreferrer">{state.pdb_id} ↗</a> : "Not recorded"}</dd></div><div><dt>Basis</dt><dd>{label(state.structure_basis)}</dd></div><div><dt>Method</dt><dd>{state.method || "Not recorded"}</dd></div><div><dt>Resolution</dt><dd>{state.resolution !== null ? `${state.resolution} Å` : "Not recorded"}</dd></div><div><dt>Display pairs</dt><dd>{state.display_pair_count ?? "N/A"} · distinct from adopted comparison pairs</dd></div><div><dt>Review</dt><dd>{label(state.review_status)}</dd></div><div><dt>Construct</dt><dd>{state.construct_note || "Not recorded"}</dd></div></dl>
            </article>)}</div>
          </section>

          <section className="detail-section"><div className="section-title"><p className="kicker">02 / Comparison</p><h2>Base-pair changes</h2><p>Counts use adopted pair annotations and positions mapped in both states. They are distinct from the display DBN pair counts.</p></div>
            <div className="compare-panel"><div className="tier-tabs" role="tablist" aria-label="Pair definition"><button role="tab" aria-selected={tier === "formal"} className={tier === "formal" ? "active" : ""} onClick={() => setTier("formal")}>Formal pairs</button><button role="tab" aria-selected={tier === "extended"} className={tier === "extended" ? "active" : ""} onClick={() => setTier("extended")}>Extended pairs</button></div>
              {activeComparison && <>{activeComparison.unavailable_reason && <p className="page-notice">Comparison unavailable: {label(activeComparison.unavailable_reason)}</p>}<div className="compare-stats"><div><strong>{activeComparison.gained ?? "N/A"}</strong><span>gained</span></div><div><strong>{activeComparison.lost ?? "N/A"}</strong><span>lost</span></div><div><strong>{activeComparison.shared ?? "N/A"}</strong><span>shared</span></div><div><strong>{activeComparison.delta ?? "N/A"}</strong><span>total changed</span></div></div>
                <div className="pair-list-grid"><details><summary>Gained pairs ({activeComparison.gained ?? "N/A"})</summary><div className="pair-list">{activeComparison.gained_pairs.length ? activeComparison.gained_pairs.map((pair, i) => <code key={i}>{pairLabel(pair)}</code>) : <span>{activeComparison.unavailable_reason ? "Unavailable" : "No gained pairs"}</span>}</div></details><details><summary>Lost pairs ({activeComparison.lost ?? "N/A"})</summary><div className="pair-list">{activeComparison.lost_pairs.length ? activeComparison.lost_pairs.map((pair, i) => <code key={i}>{pairLabel(pair)}</code>) : <span>{activeComparison.unavailable_reason ? "Unavailable" : "No lost pairs"}</span>}</div></details></div>
                <p className="metric-foot">Metric version: <code>{activeComparison.metric_version}</code> · {label(activeComparison.scope)} · {activeComparison.state_from} → {activeComparison.state_to}</p></>}
            </div>
          </section>

          <section className="detail-section"><div className="section-title"><p className="kicker">03 / Sources</p><h2>Evidence and literature</h2><p>Citations currently support the record as a whole; state-specific paper links await source review.</p></div>
            <div className="evidence-grid"><div><h3>Evidence entries</h3>{detail.evidence.length === 0 && <p>Not recorded; absence is not negative evidence.</p>}{detail.evidence.map(ev => <article className="evidence-item" key={ev.ev_id}><span className="mono">{ev.ev_id} · {label(ev.ev_type)} · {label(ev.source_class)}</span><p>{ev.description}</p><small>Level: {label(ev.level)} · Strength: {label(ev.strength)} · Function strength: {label(ev.function_strength)}</small><small>Figures: {ev.figures?.join(", ") || "N/A"} · Page: {ev.page_ref || "N/A"} · Locator: {ev.locator || "N/A"}</small><small>Citation: {ev.cite_id || "N/A"}</small></article>)}</div>
            <div><h3>Recorded citations</h3>{detail.citations.map(citation => <article className="citation-item" key={citation.cite_id}><span className="mono">{citation.cite_id} · {citation.year || "Year pending"}</span><strong>{citation.title || "Title not recorded"}</strong><span>{citation.authors || "Authors not recorded"} · {citation.journal || "Journal not recorded"}</span>{citation.doi && <a href={`https://doi.org/${encodeURIComponent(citation.doi)}`} target="_blank" rel="noreferrer">DOI: {citation.doi} ↗</a>}{citation.pmid && <a href={`https://pubmed.ncbi.nlm.nih.gov/${citation.pmid}/`} target="_blank" rel="noreferrer">PMID: {citation.pmid} ↗</a>}</article>)}</div></div>
          </section>

          <section className="provenance-box"><div><p className="kicker">Record provenance</p><h2>Trace this entry</h2><p>Schema {detail.schema_version} · {detail.provenance.length} provenance revision(s) · SHA-256 <code>{detail.raw_sha256}</code></p></div><a className="button ghost" href={rawUrl(detail.record_id)} target="_blank" rel="noreferrer">Open original JSON ↗</a></section>
        </>}
      </main>}

      {view === "publications" && <main className="content-section simple-page"><div className="section-title"><p className="kicker">Literature index</p><h1>Publications</h1><p>Citations are grouped by normalized DOI, then PMID. Links to states are shown only when directly supported; current candidate links are at record level.</p></div><label className="inline-search">Search title, DOI, PMID, author or journal<input value={publicationQuery} onChange={e => setPublicationQuery(e.target.value)} placeholder="Search publications" /></label><p>{publications.length} matching publications in this candidate snapshot</p><div className="publication-list">{publications.map(pub => <article key={pub.id}><span className="kicker">{pub.year || "Year not recorded"} · {pub.journal || "Journal not recorded"}</span><h2>{pub.title || "Title not recorded"}</h2><p>{pub.authors || "Authors not recorded"}</p>{pub.metadata_conflict && <p className="conflict">Citation title conflict across source records; review required.</p>}<div className="link-row">{pub.doi && <a href={`https://doi.org/${encodeURIComponent(pub.doi)}`} target="_blank" rel="noreferrer">DOI ↗</a>}{pub.pmid && <a href={`https://pubmed.ncbi.nlm.nih.gov/${pub.pmid}/`} target="_blank" rel="noreferrer">PubMed ↗</a>}</div><strong>{pub.record_count} linked record{pub.record_count === 1 ? "" : "s"}</strong><div className="link-row">{pub.record_ids.map(id => <button key={id} onClick={() => openRecord(id)}>{id} ↗</button>)}</div></article>)}{!publications.length && !loading && <p className="empty-state">No publications match.</p>}</div></main>}

      {view === "statistics" && <main className="content-section simple-page"><div className="section-title"><p className="kicker">Candidate snapshot · {stats?.snapshot_id}</p><h1>Statistics</h1><p>Counts come from the same candidate snapshot database as Browse. Unless noted, the unit is one transition record. A source category can count a record in more than one group.</p></div><a className="button ghost" href={`${API_BASE_URL}/api/v1/stats/download`}>Download chart data JSON ↧</a><p className="method-note">Metric version: {stats?.metric_version || "Loading"}. Valid n, zero and missing are separate. Candidate data cannot support release-level scientific claims.</p><div className="stat-grid stats-overview"><div><strong>{stats?.record_count ?? "—"}</strong><span>transition records</span></div><div><strong>{stats?.state_count ?? "—"}</strong><span>states</span></div><div><strong>{stats?.rna_count ?? "—"}</strong><span>RNA entities</span></div><div><strong>{stats?.publication_count ?? "—"}</strong><span>publications</span></div></div><div className="chart-grid">{stats && ([ ["RNA type", stats.rna_types, stats.record_count], ["Trigger", stats.trigger_types, stats.record_count], ["Structure source", stats.source_types, stats.record_count], ["Pair change class", stats.change_classes, stats.record_count], ["Evidence type (entries)", stats.evidence_types, Object.values(stats.evidence_types).reduce((a,b) => a+b, 0)], ["Evidence level (uninterpreted codes)", stats.evidence_levels, Object.values(stats.evidence_levels).reduce((a,b) => a+b, 0)], ["Annotation granularity", stats.annotation_levels, Object.values(stats.annotation_levels).reduce((a,b) => a+b, 0)] ] as [string, Record<string, number>, number][]).map(([title, values, n]) => <section className="chart-card" key={title}><h2>{title}</h2><p>Unit: {title.startsWith("Evidence") ? "evidence entry" : title.startsWith("Annotation") ? "structure annotation" : "transition record"} · n={n}</p>{Object.entries(values).map(([name, value]) => <div className="bar-row" key={name}><span>{label(name)}</span><div><i style={{ width: `${n ? value / n * 100 : 0}%` }} /></div><strong>{value}</strong></div>)}</section>)}{stats && (["formal", "extended"] as const).map(t => { const distribution = stats.metric_distribution[t]; return <section className="chart-card" key={t}><h2>{label(t)} pair distance</h2><p>Unit: transition record · valid n={distribution.valid_n} · zero={distribution.zero_n} · missing={distribution.missing_n}</p>{Object.entries(distribution.values).map(([name, value]) => <div className="bar-row" key={name}><span>Δ {name}</span><div><i style={{ width: `${distribution.valid_n ? value / distribution.valid_n * 100 : 0}%` }} /></div><strong>{value}</strong></div>)}</section>; })}<section className="chart-card"><h2>RNA length</h2><p>Unit: RNA reference sequence · valid n={stats?.length_distribution.valid_n ?? "—"} · missing={stats?.length_distribution.missing_n ?? "—"}</p><p>Exact length frequencies are available in the chart data JSON.</p></section></div></main>}

      {view === "download" && <main className="content-section simple-page"><div className="section-title"><p className="kicker">Machine-readable data</p><h1>Download</h1><p>Current version: {stats?.snapshot_id || "Loading"} · status: {stats?.status || "Loading"}. This is a candidate review snapshot.</p></div><div className="download-grid"><article><h2>Transition summaries</h2><p>All {stats?.record_count ?? "—"} records, one row per transition. CSV includes IDs, states, source types and formal / extended distance.</p><a href={downloadUrl("csv")}>Download CSV ↧</a></article><article><h2>Original records</h2><p>JSON bundle preserves every source record and its state and evidence arrays.</p><a href={downloadUrl("json")}>Download JSON ↧</a></article><article><h2>Schema</h2><p>Supplied v0.5.0 exchange schema; source records keep their own schema version.</p><a href={`${API_BASE_URL}/api/v1/schema`}>Download Schema ↧</a></article><article><h2>Statistics</h2><p>Versioned, exact chart values with units and missing counts.</p><a href={`${API_BASE_URL}/api/v1/stats/download`}>Download JSON ↧</a></article></div><p className="method-note">Use Browse to export every record matching a query. Individual original JSON and SHA-256 are linked from each detail page. FASTA and DBN bulk exports await a confirmed format protocol; no structure is inferred to fill gaps.</p><a href={`${API_BASE_URL}/docs`} target="_blank" rel="noreferrer">Interactive API documentation ↗</a></main>}

      {view === "help" && <main className="content-section simple-page help-page"><div className="section-title"><p className="kicker">Reading the resource</p><h1>Help</h1><p>Explore a candidate collection of evidence-linked RNA structural transitions.</p></div><section><h2>Find a transition</h2><p>Use the Home search or Browse filters. Keyword search covers record and RNA IDs, names, aliases, gene, organism, Rfam, PDB, trigger and publication metadata. A separate sequence field searches literal case-insensitive substrings of the supplied reference sequence; T and U are not converted. Filters combine with AND. Sort and page settings remain in the URL.</p><button className="text-button" onClick={() => browseCategory("q", "TRS000001")}>Try TRS000001 ↗</button></section><section><h2>Read structures and comparisons</h2><p>A record is one transition; its ordered states may have different constructs, observation coverage and sources. Display diagrams use supplied dot-bracket notation and each state's residue sequence. The formal and extended metrics use adopted pair annotations on positions mapped in both endpoint states. For A=first and B=last, gained=|B−A|, lost=|A−B| and Δ=gained+lost. Extended is reported separately. A zero pair distance does not rule out other structural changes. Missing or noncomputable metrics appear as N/A with a reason.</p><p>Metric version: <code>{stats?.metric_version || "audit-shared-mapped-v1"}</code>. Pair endpoints use chain role and reference position. Display DBN pair counts can differ from comparison counts.</p></section><section><h2>Evidence, provenance and limits</h2><p>Evidence entries retain their recorded type, level, strength, locator and citation. These codes are displayed as supplied; their scientific definitions await the data team's SOP. A citation attached to a record is not automatically attributed to every state. Missing evidence is not negative evidence. Each detail page includes the original JSON and SHA-256 for tracing the source.</p><p>This candidate snapshot is for review. Formal inclusion criteria, evidence-grade definitions, license, contact and recommended citation remain pending team approval. No database DOI is claimed.</p></section><section><h2>API and reuse</h2><p>Browse and download endpoints accept the same filters, so an export includes all matching records rather than a single page. See the API documentation for parameters and response schemas.</p><a href={`${API_BASE_URL}/docs`} target="_blank" rel="noreferrer">Open API documentation ↗</a></section></main>}

      <footer className="site-footer"><div><strong>RNA Structural Transitions</strong><span>{stats?.snapshot_id || "Candidate dataset"}</span></div><div><a href={`${API_BASE_URL}/docs`} target="_blank" rel="noreferrer">API documentation ↗</a><span>Public candidate preview · sources pending review.</span></div></footer>
    </div>
  );
}

export default App;
