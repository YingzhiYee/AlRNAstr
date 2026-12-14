import { FormEvent, useEffect, useState } from "react";
import {
  API_BASE_URL, Comparison, QueryFilters, RecordDetail, RecordSummary, StatsResponse,
  downloadUrl, fetchComparison, fetchRecord, fetchRecords, fetchStats, rawUrl
} from "./api";
import { SecondaryStructureViewer } from "./SecondaryStructureViewer";
import "./styles.css";
import "./structure-layout.css";

type View = "home" | "browse" | "detail";
type Tier = "formal" | "extended";

const initialFilters = { q: "", rna_type: "", trigger_type: "", source_type: "", change_class: "" };
type SearchForm = typeof initialFilters;

function label(value: string | null | undefined): string {
  return value ? value.replaceAll("_", " ") : "Not recorded";
}

function pairLabel(pair: { a: { chain_role: string; ref_pos: number }; b: { chain_role: string; ref_pos: number } }) {
  return `${pair.a.chain_role}:${pair.a.ref_pos} ↔ ${pair.b.chain_role}:${pair.b.ref_pos}`;
}

function changeClass(record: RecordSummary) {
  if (record.formal_delta > 0) return "Formal pair change";
  if (record.extended_delta > 0) return "Extended pairs only";
  return "No pair delta";
}

function App() {
  const initialId = new URLSearchParams(window.location.search).get("record");
  const [view, setView] = useState<View>(initialId ? "detail" : "home");
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [draft, setDraft] = useState<SearchForm>(initialFilters);
  const [active, setActive] = useState<SearchForm>(initialFilters);
  const [records, setRecords] = useState<RecordSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [comparisons, setComparisons] = useState<Partial<Record<Tier, Comparison>>>({});
  const [tier, setTier] = useState<Tier>("formal");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetchStats(), fetchRecords({ limit: 100 })])
      .then(([summary, page]) => { setStats(summary); setRecords(page.items); setTotal(page.total); })
      .catch((reason: Error) => setError(reason.message));
  }, []);

  useEffect(() => {
    function onPopState() {
      const id = new URLSearchParams(window.location.search).get("record");
      setSelectedId(id);
      setView(id ? "detail" : "browse");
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
    Promise.all([
      fetchRecord(selectedId),
      fetchComparison(selectedId, "formal"),
      fetchComparison(selectedId, "extended"),
    ]).then(([record, formal, extended]) => {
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
    window.history.pushState(null, "", window.location.pathname);
    setSelectedId(null);
    setView("browse");
  }

  function goHome() {
    window.history.pushState(null, "", window.location.pathname);
    setSelectedId(null);
    setView("home");
  }

  function search(event?: FormEvent) {
    event?.preventDefault();
    setLoading(true);
    setError(null);
    const next = { ...draft };
    const params: QueryFilters = { ...next, limit: 100 };
    fetchRecords(params).then((page) => {
      setRecords(page.items);
      setTotal(page.total);
      setActive(next);
      setView("browse");
    }).catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
  }

  function clearSearch() {
    setDraft(initialFilters);
    setActive(initialFilters);
    setLoading(true);
    fetchRecords({ limit: 100 }).then((page) => { setRecords(page.items); setTotal(page.total); })
      .catch((reason: Error) => setError(reason.message)).finally(() => setLoading(false));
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
            <button className={view === "home" ? "active" : ""} onClick={goHome}>Overview</button>
            <button className={view === "browse" ? "active" : ""} onClick={goBrowse}>Browse records</button>
            <a href={`${API_BASE_URL}/docs`} target="_blank" rel="noreferrer">API docs ↗</a>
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
            <div><strong>{stats?.change_classes.formal ?? "—"}</strong><span>formal pair changes</span></div>
            <div><strong>{stats?.source_types.pdb ?? "—"}</strong><span>records with PDB states</span></div>
          </div>
          <p className="method-note">Counts describe the candidate snapshot. Pair changes are calculated on residues mapped in both compared states; extended pairs are reported separately.</p>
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
        <div className="section-title"><p className="kicker">Dataset explorer</p><h1>Browse structural transitions</h1><p>Search a record ID, RNA, organism, sequence, PDB ID or paper title.</p></div>
        <form className="search-form" onSubmit={search}>
          <label className="search-main"><span>Search</span><input value={draft.q} onChange={e => setDraft({ ...draft, q: e.target.value })} placeholder="e.g. TRS000001, preQ1, 6VUH" /></label>
          <div className="filter-grid">
            <label><span>RNA type</span><select value={draft.rna_type} onChange={e => setDraft({ ...draft, rna_type: e.target.value })}><option value="">All RNA types</option>{Object.keys(stats?.rna_types ?? {}).map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label>
            <label><span>Trigger</span><select value={draft.trigger_type} onChange={e => setDraft({ ...draft, trigger_type: e.target.value })}><option value="">All triggers</option>{Object.keys(stats?.trigger_types ?? {}).map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label>
            <label><span>Structure source</span><select value={draft.source_type} onChange={e => setDraft({ ...draft, source_type: e.target.value })}><option value="">All sources</option>{Object.keys(stats?.source_types ?? {}).map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label>
            <label><span>Pair change</span><select value={draft.change_class} onChange={e => setDraft({ ...draft, change_class: e.target.value })}><option value="">All classes</option><option value="formal">Formal pair change</option><option value="extended">Extended only</option><option value="none">No pair delta</option></select></label>
          </div>
          <div className="form-actions"><button className="button primary" type="submit">Apply filters</button><button className="button plain" type="button" onClick={clearSearch}>Clear</button></div>
        </form>
        <div className="results-head"><div><h2>{total} {total === 1 ? "record" : "records"}</h2><span>Candidate snapshot · compare the sources before drawing biological conclusions</span></div><div className="download-links"><a href={downloadUrl("csv", downloadParams)}>CSV ↧</a><a href={downloadUrl("json", downloadParams)}>JSON ↧</a></div></div>
        <div className="table-scroll"><table className="record-table"><thead><tr><th>Record / RNA</th><th>Type</th><th>Trigger</th><th>Structure sources</th><th>Formal Δ</th><th>Evidence</th></tr></thead><tbody>
          {records.map(record => <tr key={record.record_id}>
            <td><button className="record-link" onClick={() => openRecord(record.record_id)}><span>{record.record_id}</span><strong>{record.rna_name}</strong><small>{record.organism || "Organism not recorded"}</small></button></td>
            <td>{label(record.rna_type)}</td><td>{label(record.trigger_type)}</td>
            <td>{record.pdb_ids.length ? record.pdb_ids.join(" / ") : record.source_types.map(label).join(", ")}</td>
            <td><span className={`delta-pill ${record.formal_delta ? "positive" : "muted"}`}>{record.formal_delta}</span><small className="table-sub">{changeClass(record)}</small></td>
            <td>{record.evidence_count} entries</td>
          </tr>)}
        </tbody></table>{!records.length && <p className="empty-state">No records match these filters.</p>}</div>
      </main>}

      {view === "detail" && <main className="content-section detail-page">
        <button className="back-button" onClick={goBrowse}>← Back to records</button>
        {detail && <>
          <div className="detail-title"><div><p className="kicker">{detail.record_id} · {label(detail.rna.rna_type)}</p><h1>{detail.rna.name}</h1><p>{detail.rna.organism || "Organism not recorded"}</p></div><div className="detail-actions"><a href={rawUrl(detail.record_id)} target="_blank" rel="noreferrer">Raw JSON ↗</a><a href={downloadUrl("csv", { q: detail.record_id })}>CSV ↧</a></div></div>
          <div className="review-alert"><strong>Provisional record</strong><span>Review status: {label(detail.review_status)}. Literature and structure attribution are shown as recorded in this candidate snapshot.</span></div>

          <div className="detail-metadata">
            <div><span>Transition trigger</span><strong>{label(detail.transition.trigger_type)}</strong><p>{detail.transition.trigger_detail || "No further detail"}</p></div>
            <div><span>States</span><strong>{detail.states.length}</strong><p>{detail.states.map(s => label(s.state_class)).join(" → ")}</p></div>
            <div><span>Shared mapped residues</span><strong>{detail.metrics.formal.comparable_residue_count}</strong><p>Comparison scope: {label(detail.metrics.formal.scope)}</p></div>
            <div><span>Record evidence</span><strong>{detail.evidence.length}</strong><p>{detail.citations.length} recorded citation(s)</p></div>
          </div>

          <section className="detail-section"><div className="section-title"><p className="kicker">01 / Structures</p><h2>Compared states</h2><p>Each diagram uses that state's observed residue sequence. Chain boundaries are preserved.</p></div>
            <div className={`states-grid${detail.states.some(state => state.n_nts > 250) ? " large-structures" : ""}`}>{detail.states.map(state => <article className="state-card" key={state.state_id}>
              <div className="state-card-head"><span className="state-number">0{state.ordinal + 1}</span><div><h3>{label(state.state_class)}</h3><p className="mono">{state.state_id}</p></div></div>
              <div className="state-facts"><span>{label(state.source_type)}</span><span>{state.n_nts} nt</span><span>{state.chain_count} chain{state.chain_count === 1 ? "" : "s"}</span></div>
              <SecondaryStructureViewer label={label(state.state_class)} sequence={state.sequence} dotBracket={state.dbn} nNts={state.n_nts} source={state.display_tool || state.display_extraction_method || "DBN"} />
              <dl className="state-details"><div><dt>PDB</dt><dd>{state.pdb_id ? <a href={`https://www.rcsb.org/structure/${encodeURIComponent(state.pdb_id)}`} target="_blank" rel="noreferrer">{state.pdb_id} ↗</a> : "Literature-derived"}</dd></div><div><dt>Method</dt><dd>{state.method || "Not recorded"}</dd></div><div><dt>Resolution</dt><dd>{state.resolution ? `${state.resolution} Å` : "Not applicable"}</dd></div><div><dt>Construct</dt><dd>{state.construct_note || "Not recorded"}</dd></div></dl>
            </article>)}</div>
          </section>

          <section className="detail-section"><div className="section-title"><p className="kicker">02 / Comparison</p><h2>Base-pair changes</h2><p>Counts use adopted pair annotations and positions mapped in both states. They are distinct from the display DBN pair counts.</p></div>
            <div className="compare-panel"><div className="tier-tabs" role="tablist" aria-label="Pair definition"><button className={tier === "formal" ? "active" : ""} onClick={() => setTier("formal")}>Formal pairs</button><button className={tier === "extended" ? "active" : ""} onClick={() => setTier("extended")}>Extended pairs</button></div>
              {activeComparison && <><div className="compare-stats"><div><strong>{activeComparison.gained}</strong><span>gained</span></div><div><strong>{activeComparison.lost}</strong><span>lost</span></div><div><strong>{activeComparison.delta}</strong><span>total changed</span></div><div><strong>{activeComparison.comparable_residue_count}</strong><span>comparable residues</span></div></div>
                <div className="pair-list-grid"><details><summary>Gained pairs ({activeComparison.gained})</summary><div className="pair-list">{activeComparison.gained_pairs.length ? activeComparison.gained_pairs.map((pair, i) => <code key={i}>{pairLabel(pair)}</code>) : <span>No gained pairs</span>}</div></details><details><summary>Lost pairs ({activeComparison.lost})</summary><div className="pair-list">{activeComparison.lost_pairs.length ? activeComparison.lost_pairs.map((pair, i) => <code key={i}>{pairLabel(pair)}</code>) : <span>No lost pairs</span>}</div></details></div>
                <p className="metric-foot">Metric version: <code>{activeComparison.metric_version}</code> · {label(activeComparison.scope)} · {activeComparison.state_from} → {activeComparison.state_to}</p></>}
            </div>
          </section>

          <section className="detail-section"><div className="section-title"><p className="kicker">03 / Sources</p><h2>Evidence and literature</h2><p>Citations currently support the record as a whole; state-specific paper links await source review.</p></div>
            <div className="evidence-grid"><div><h3>Evidence entries</h3>{detail.evidence.map(ev => <article className="evidence-item" key={ev.ev_id}><span className="mono">{ev.ev_id} · {label(ev.ev_type)} · {label(ev.source_class)}</span><p>{ev.description}</p>{ev.locator && <small>Locator: {ev.locator}</small>}</article>)}</div>
            <div><h3>Recorded citations</h3>{detail.citations.map(citation => <article className="citation-item" key={citation.cite_id}><span className="mono">{citation.cite_id} · {citation.year || "Year pending"}</span><strong>{citation.title || "Title not recorded"}</strong><span>{citation.journal || "Journal not recorded"}</span>{citation.doi && <a href={`https://doi.org/${encodeURIComponent(citation.doi)}`} target="_blank" rel="noreferrer">DOI: {citation.doi} ↗</a>}</article>)}</div></div>
          </section>

          <section className="provenance-box"><div><p className="kicker">Record provenance</p><h2>Trace this entry</h2><p>Schema {detail.schema_version} · {detail.provenance.length} provenance revision(s) · SHA-256 <code>{detail.raw_sha256}</code></p></div><a className="button ghost" href={rawUrl(detail.record_id)} target="_blank" rel="noreferrer">Open original JSON ↗</a></section>
        </>}
      </main>}

      <footer className="site-footer"><div><strong>RNA Structural Transitions</strong><span>{stats?.snapshot_id || "Candidate dataset"}</span></div><div><a href={`${API_BASE_URL}/docs`} target="_blank" rel="noreferrer">API documentation ↗</a><span>Public candidate preview · sources pending review.</span></div></footer>
    </div>
  );
}

export default App;
