import { FormEvent, useEffect, useRef, useState } from "react";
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
import "@fontsource-variable/inter";
import "@fontsource-variable/sora";
import "./theme.css";
import { Logo } from "./brand/Logo";
import { HeroStage } from "./HeroStage";
import { useMotion } from "./motion";
import { joinKnown, label, readerText, sourceName, textLang } from "./text";
import { HeroBackdrop } from "./HeroBackdrop";
import { StateThumbs } from "./StateThumbs";
import { Capsule, useCapsule } from "./capsule";
import { SearchBox } from "./SearchBox";
import { SectionNav } from "./SectionNav";
import { FunctionEvidence } from "./FunctionEvidence";
import { HelpPage } from "./HelpPage";
import { DownloadFields } from "./DownloadFields";
import { TransitionIntro } from "./TransitionIntro";
import { Atlas } from "./Atlas";
import { RowPreview } from "./RowPreview";
import { choices, Select } from "./Select";
import { ScrollStory } from "./ScrollStory";
import { canMorph, reducedMotion } from "./rna/morph";

type View =
  | "home"
  | "browse"
  | "atlas"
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
const paperPageSize = 12;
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
    view === "atlas" ||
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
const filterNames = {
  q: "Search",
  sequence: "Sequence",
  rna_type: "RNA type",
  trigger_type: "Trigger",
  source: "Structure source",
  system_class: "System class",
  scope: "Record scope",
  evidence_basis: "Evidence basis",
  organism: "Organism",
} as const;
function segmentFromUrl() {
  return Number(new URLSearchParams(location.search).get("segment") ?? 1);
}

/** A single segment can show exactly what the whole molecule shows; then one button is enough. */
async function singleView(record: RecordDetail, segment: number) {
  if (record.segment_total !== 1) return false;
  const other = await fetchRecord(record.record_id, segment ? 0 : 1).catch(() => null);
  if (!other) return false;
  const content = (d: RecordDetail) => JSON.stringify({ ...d, segment_index: 0 });
  return content(record) === content(other);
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
  const [paperPage, setPaperPage] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const [records, setRecords] = useState<RecordSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [segment, setSegment] = useState(segmentFromUrl);
  const [merged, setMerged] = useState(false);
  const [paused, setPaused] = useState(false);
  const [maxBp, setMaxBp] = useState(0);
  const [featured, setFeatured] = useState<RecordSummary[]>([]);
  const subset = scopeFromUrl();
  useMotion();

  // after a change of page the control that was used is gone: put focus back at the top of the new page
  const lastPage = useRef(view + ":" + selectedId);
  useEffect(() => {
    const page = view + ":" + selectedId;
    if (page === lastPage.current) return;
    lastPage.current = page;
    if (document.activeElement === document.body) document.getElementById("content")?.focus({ preventScroll: true });
  }, [view, selectedId]);

  // each page names itself in the tab, in history and to a screen reader
  const pageTitle =
    view === "detail"
      ? detail && detail.record_id === selectedId
        ? detail.record_id + " " + detail.name
        : selectedId
      : view === "home"
        ? ""
        : view[0].toUpperCase() + view.slice(1);
  useEffect(() => {
    document.title = (pageTitle ? pageTitle + " · " : "") + "RNA Structural Transitions";
  }, [pageTitle]);
  const [navRow, navBox] = useCapsule<HTMLElement>(".active", view);
  useEffect(() => setPaperPage(0), [publicationQuery, subset]);
  const statsScope = view === "statistics" ? subset : "website";
  const [mode, setMode] = useState<Mode>("normal");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intro, setIntro] = useState<string | null>(null);

  const [introRun, setIntroRun] = useState(0);
  const introduced = useRef<string | null>(null);

  // The A to B introduction plays on every visit to a record; switching segment does not repeat it.
  useEffect(() => {
    if (selectedId) return;
    introduced.current = null;
    setIntro(null);
  }, [selectedId]);
  useEffect(() => {
    if (!detail || introduced.current === detail.record_id) return;
    introduced.current = detail.record_id;
    setIntro(!reducedMotion() && canMorph(detail.states) ? detail.record_id : null);
  }, [detail]);
  function replayIntro() {
    setIntro(detail!.record_id);
    setIntroRun((n) => n + 1);
    document.getElementById("sec-structures")?.scrollIntoView({ behavior: "smooth" });
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".intro-head button")?.focus({ preventScroll: true }));
  }
  function closeIntro() {
    const inside = !!document.activeElement?.closest(".intro");
    setIntro(null);
    if (inside)
      requestAnimationFrame(() => document.querySelector<HTMLElement>(".explorer button.replay")?.focus({ preventScroll: true }));
  }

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
    // The bar beside each Δbp is drawn against the largest value in the release.
    if (view !== "browse" || maxBp) return;
    fetchRecords({ sort: "delta_bp", order: "desc", limit: 1 })
      .then((page) => setMaxBp(page.items[0]?.delta_bp ?? 0))
      .catch((reason: Error) => setError(reason.message));
  }, [view]);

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
      .then(async (record) => {
        const single = await singleView(record, segment);
        if (cancelled) return;
        setMerged(single);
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

  // `from` travels with the history entry, so the record's back button can return to the atlas as it was left
  function openRecord(id: string, from?: { url: string; scroll: number }) {
    window.history.pushState(from ? { from } : null, "", `?record=${encodeURIComponent(id)}`);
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

  const atlasFrom: { url: string; scroll: number } | undefined = window.history.state?.from;
  function goBack() {
    if (!atlasFrom) return goBrowse();
    window.history.pushState({ atlasScroll: atlasFrom.scroll }, "", atlasFrom.url);
    setSelectedId(null);
    setView("atlas");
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

  function dropFilter(key: keyof typeof filterNames) {
    const next = { ...active, [key]: "" };
    setDraft((old) => ({ ...old, [key]: "" }));
    setActive(next);
    setOffset(0);
    window.history.pushState(null, "", browseUrl(next));
  }
  const applied = (Object.keys(filterNames) as (keyof typeof filterNames)[]).filter(
    (key) => active[key],
  );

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
      window.history.state,
      "",
      "?record=" + encodeURIComponent(selectedId!) + "&segment=" + n,
    );
    setSegment(n);
  }
  const scopeLinks = (
    <div className="link-row scope-links">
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
    <div className={"site-shell" + (view === "home" ? "" : " is-data")}>
      <a
        className="skip-link"
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          const target = document.getElementById("content")!;
          target.focus({ preventScroll: true });
          target.scrollIntoView();
        }}
      >
        Skip to content
      </a>
      <header className="site-header">
        <div className="header-inner">
          <button
            className="wordmark"
            onClick={goHome}
            aria-label="RNA Structural Transitions home"
          >
            <Logo />
            <span>
              RNA Structural
              <br />
              Transitions
            </span>
          </button>
          <p className="release-banner">
            <span className="status-dot" />
            Frozen release · {stats?.snapshot_id} · {stats?.release} · Research access
          </p>
          <nav ref={navRow} aria-label="Primary navigation" className={navBox ? "has-capsule" : ""}>
            {navBox && <Capsule box={navBox} />}
            {(
              [
                "home",
                "browse",
                "atlas",
                "publications",
                "statistics",
                "download",
                "help",
              ] as const
            ).map((item) => (
              <button
                key={item}
                className={view === item ? "active" : ""}
                aria-current={view === item ? "page" : undefined}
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

      <span id="content" tabIndex={-1} />

      {error && (
        <div className="page-notice error" role="alert">
          {error}
        </div>
      )}
      {loading && <div className="page-notice" role="status">Loading records…</div>}

      {view === "home" && (
        <main>
          <section className="hero">
            <HeroBackdrop paused={paused} />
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
                  <SearchBox
                    id="home-search"
                    value={draft.q}
                    change={(q) => setDraft({ ...draft, q })}
                    open={openRecord}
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
            <HeroStage open={openRecord} paused={paused} />
            {!reducedMotion() && (
              <button type="button" className="motion-toggle" onClick={() => setPaused(!paused)}>
                {paused ? "Play motion" : "Pause motion"}
              </button>
            )}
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

          <ScrollStory open={openRecord} atlas={() => goView("atlas")} />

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
                  <StateThumbs id={record.record_id} />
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
              <ol className="steps">
                {[
                  [
                    "Compare two states",
                    "A record pairs two structural states of one RNA and names what drives the change. Positions share their numbering, so you can follow a base from A to B.",
                  ],
                  [
                    "See what changed",
                    "Lines are base pairs, dashed where they form a pseudoknot. Coloured bands mark bases that switch partners, gain a pair or lose one. Pick a changed interval and both diagrams zoom to it.",
                  ],
                  [
                    "Check function and evidence",
                    "Each record says whether a functional difference was tested, inferred or not tested, then lists the evidence and literature behind it.",
                  ],
                ].map(([title, body], i) => (
                  <li className="path-card" key={title}>
                    <b>{i + 1}</b>
                    <div>
                      <h3>{title}</h3>
                      <p>{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <button className="button primary" onClick={() => openRecord("TRS000038")}>
                Try it on an example record
              </button>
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
              <div className="graphic-arrow" aria-hidden="true">↔</div>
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
        </main>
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
            <div className="search-row">
            <label className="search-main">
              <span>Search</span>
              <SearchBox
                value={draft.q}
                change={(q) => setDraft({ ...draft, q })}
                open={openRecord}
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
            </div>
            <details
              className="filters"
              open={showFilters}
              onToggle={(e) => setShowFilters(e.currentTarget.open)}
            >
              <summary>
                Filters and sorting
                {(() => {
                  const used = Object.entries(active).filter(
                    ([key, value]) =>
                      value && !["q", "sequence", "sort", "order"].includes(key),
                  ).length;
                  return used ? <span className="filter-count">{used} applied</span> : null;
                })()}
              </summary>
            <div className="filter-grid">
              <Select
                label="RNA type"
                value={draft.rna_type}
                onChange={(rna_type) => setDraft({ ...draft, rna_type })}
                options={choices("All RNA types", stats?.rna_type)}
              />
              <Select
                label="Trigger"
                value={draft.trigger_type}
                onChange={(trigger_type) => setDraft({ ...draft, trigger_type })}
                options={choices("All triggers", stats?.trigger_type)}
              />
              <Select
                label="Structure source"
                value={draft.source}
                onChange={(source) => setDraft({ ...draft, source })}
                options={choices("All sources", stats?.sources)}
              />
              <Select
                label="System class"
                value={draft.system_class}
                onChange={(system_class) => setDraft({ ...draft, system_class })}
                options={choices("All systems", stats?.system_class)}
              />
              <Select
                label="Record scope"
                value={draft.scope}
                onChange={(scope) => setDraft({ ...draft, scope })}
                options={[
                  { value: "", label: "All records" },
                  ...Object.entries(scopes)
                    .slice(1)
                    .map(([value, name]) => ({ value, label: name })),
                ]}
              />
              <Select
                label="Evidence basis"
                value={draft.evidence_basis}
                onChange={(evidence_basis) => setDraft({ ...draft, evidence_basis })}
                options={choices("All evidence", stats?.evidence_basis)}
              />
              <Select
                label="Organism"
                value={draft.organism}
                onChange={(organism) => setDraft({ ...draft, organism })}
                options={choices("All organisms", stats?.organism, (v) => v)}
              />
              <Select
                label="Sort by"
                value={draft.sort}
                onChange={(sort) => setDraft({ ...draft, sort })}
                options={[
                  { value: "record_id", label: "Record ID" },
                  { value: "name", label: "Molecule name" },
                  { value: "sequence_length", label: "Length" },
                  { value: "delta_bp", label: "Normal differences" },
                  { value: "delta_ext", label: "All differences" },
                ]}
              />
              <Select
                label="Order"
                value={draft.order}
                onChange={(order) => setDraft({ ...draft, order })}
                options={[
                  { value: "asc", label: "Ascending" },
                  { value: "desc", label: "Descending" },
                ]}
              />
            </div>
            </details>
          </form>
          {applied.length > 0 && (
            <div className="chips" aria-label="Applied filters">
              {applied.map((key) => (
                <button key={key} type="button" onClick={() => dropFilter(key)}>
                  <span>{filterNames[key]}</span>
                  {key === "scope"
                    ? scopes[active.scope as keyof typeof scopes] ?? active.scope
                    : key === "q" || key === "sequence" || key === "organism"
                      ? active[key]
                      : label(active[key])}
                  <i aria-hidden="true">×</i>
                  <em className="sr-only">remove</em>
                </button>
              ))}
              {applied.length > 1 && (
                <button type="button" className="chips-clear" onClick={clearSearch}>
                  Clear all
                </button>
              )}
            </div>
          )}
          <div className="results-head">
            <div>
              <h2 aria-live="polite">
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
          <RowPreview />
          <div className="table-scroll">
            <table className="record-table" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">Record / molecule</th>
                  <th role="columnheader">Type / length</th>
                  <th role="columnheader">Trigger</th>
                  <th role="columnheader">Structure sources</th>
                  <th role="columnheader">Pair changes</th>
                  <th role="columnheader">Evidence</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {records.map((record) => (
                  <tr role="row" key={record.record_id}>
                    <td role="cell">
                      <button
                        className="record-link"
                        data-preview={record.record_id}
                        onClick={() => openRecord(record.record_id)}
                      >
                        <span>{record.record_id}</span>
                        <strong>{record.name}</strong>
                        {record.organism && <small>{record.organism}</small>}
                      </button>
                    </td>
                    <td role="cell">
                      {label(record.rna_type)}
                      <small className="table-sub">
                        {record.sequence_length ?? "N/A"} nt
                      </small>
                    </td>
                    <td role="cell">{label(record.trigger_type)}</td>
                    <td role="cell">
                      {record.pdb_ids.length
                        ? record.pdb_ids.join(" / ")
                        : record.sources.map(label).join(", ")}
                    </td>
                    <td role="cell">
                      <span className="delta-pill positive">
                        Δbp {record.delta_bp} · Δext {record.delta_ext}
                      </span>
                      <span className="delta-bar" title={`Δbp ${record.delta_bp} of at most ${maxBp} in this release`} aria-hidden="true">
                        <i style={{ width: maxBp && record.delta_bp ? Math.max(3, (100 * record.delta_bp) / maxBp) + "%" : 0 }} />
                      </span>
                      <small className="table-sub">
                        {record.segment_total} segment
                        {record.segment_total === 1 ? "" : "s"}
                        {record.partial ? " · partial range" : ""}
                      </small>
                    </td>
                    <td role="cell">
                      <span className={"fc-tag is-" + record.fc_status}>
                        {scopes[record.fc_status as keyof typeof scopes] ?? label(record.fc_status)}
                      </span>
                      <small className="table-sub">
                        {record.evidence_count} {record.evidence_count === 1 ? "entry" : "entries"}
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
          <SectionNav key={selectedId} back={goBack} to={atlasFrom ? "atlas" : "records"} ready={!!detail} />
          {detail && comparison && (
            <StructureProvider
              key={detail.record_id + "/" + segment}
              states={detail.states}
              comparison={detail.comparisons.normal}
            >
              <div className="detail-head">
                <div className="detail-title" id="sec-overview">
                  <div>
                    <h1 className={detail.name.length > 52 ? "long" : undefined}>{detail.name}</h1>
                    <p className="record-meta">
                      <b>{detail.record_id}</b> · {label(detail.rna_type)}
                      {detail.organism && <> · <i>{detail.organism}</i></>}
                    </p>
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
                      JSON ↧
                    </a>
                    <a href={downloadUrl("csv", { q: detail.record_id })}>
                      CSV ↧
                    </a>
                  </div>
                </div>
                <p className={"function-line is-" + detail.fc_status}>
                  <span className="function-status">
                    {detail.fc_status === "tested"
                      ? "Function tested"
                      : detail.fc_status === "inferred_only"
                        ? "Function inferred"
                        : "Function not tested"}
                  </span>
                  {detail.fc_status !== "not_tested" && detail.fc_change && (
                    <span className="function-change">B vs A: {label(detail.fc_change)}</span>
                  )}
                  <span className="function-summary" lang={textLang(detail.function_change.summary)}>
                    {detail.function_change.summary}
                  </span>
                </p>
                {/* counts always describe the whole molecule, so say so while a segment is on screen */}
                <dl className="review-alert">
                  <div title="Normal base pairs present in exactly one state">
                    <dt>Δbp{!merged && segment > 0 && ", whole molecule"}</dt>
                    <dd>{detail.delta_bp}</dd>
                  </div>
                  <div title="The same difference over all adopted pairs, noncanonical ones included">
                    <dt>Δext</dt>
                    <dd>{detail.delta_ext}</dd>
                  </div>
                  <div title={"Δbp divided by the normal pairs found in either state: " + detail.delta_bp_norm.toFixed(4)}>
                    <dt>Normalized Δbp</dt>
                    <dd>{detail.delta_bp_norm.toFixed(2)}</dd>
                  </div>
                  <div>
                    <dt>{detail.partial ? "Partial range" : "Compared range"}</dt>
                    <dd>
                      {detail.comparable_range.length > 36 ? (
                        <details className="range-list">
                          <summary>{detail.comparable_range.split(/[,;]/).length} intervals</summary>{" "}
                          {detail.comparable_range}
                        </details>
                      ) : (
                        detail.comparable_range
                      )}
                    </dd>
                  </div>
                  {comparison.unordered && (
                    <div>
                      <dt>State order</dt>
                      <dd>A and B unordered</dd>
                    </div>
                  )}
                </dl>
                <div className="view-picker" hidden={merged}>
                  <div
                    role="group"
                    aria-label="Structure view"
                    title="Whole molecule is a full chain projection: a reference position can appear once per chain."
                  >
                    {(merged ? [] : [0, ...detail.segments.map((x) => x.segment_index)]).map((i) => (
                      <button
                        key={i}
                        aria-pressed={segment === i}
                        onClick={() => chooseSegment(i)}
                      >
                        {i ? "Segment " + i : "Whole molecule"}
                      </button>
                    ))}
                  </div>
                  {!merged && segment > 0 && (
                    <small>
                      {detail.segments[segment - 1].split_intervals
                        .map((x) => x.chain_role + " " + x.ref_lo + "–" + x.ref_hi)
                        .join(" · ")}
                    </small>
                  )}
                </div>
              </div>
              <section className="detail-section structures-section" id="sec-structures">
                {intro === detail.record_id && (
                  <TransitionIntro key={introRun} states={detail.states} done={closeIntro} />
                )}
                <h2 className="sr-only">Compare structures</h2>
                <div inert={intro === detail.record_id}>
                  <StructureExplorer
                    replay={canMorph(detail.states) && !reducedMotion() ? replayIntro : undefined}
                    onlyNoncanonical={
                      detail.comparisons.normal.display_change_count === 0 &&
                      detail.comparisons.all.display_change_count > 0
                    }
                    deltaExt={detail.delta_ext}
                    functionOf={(n) =>
                      detail.fc_status === "not_tested" ? null : (
                        <p className={"state-function is-" + detail.fc_status}>
                          <b>
                            Function{detail.fc_status === "inferred_only" ? " (inferred)" : ""}
                          </b>
                          <span lang={textLang(n ? detail.function_change.state_b : detail.function_change.state_a)}>
                            {n ? detail.function_change.state_b : detail.function_change.state_a}
                          </span>
                        </p>
                      )
                    }
                    metadata={(s) => (
                      <dl className="state-details">
                        {[
                          ["State ID", s.state_id],
                          ["Structure source", sourceName(s.structure_source)],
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
                            <dd>{v ?? "—"}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  />
                </div>
                {detail.boundary.some((p) => p.is_normal) && (
                  <details className="identity-box">
                    <summary>
                      Pairs outside this segment ({detail.boundary.filter((p) => p.is_normal).length})
                    </summary>
                    <p>
                      These pairs have one or both endpoints outside this view.
                      See the whole molecule for their context.
                    </p>
                    <div className="pair-list">
                      {detail.boundary.filter((p) => p.is_normal).map((p, i) => (
                        <code key={i}>
                          {p.ref_role_a}:{p.ref_pos_a} ↔ {p.ref_role_b}:
                          {p.ref_pos_b} · {p.present_in} · {label(p.scope)}{" "}
                          {p.partner_segment_ids?.join(", ")}
                        </code>
                      ))}
                    </div>
                  </details>
                )}
              </section>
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
                      : "B vs A: " + label(detail.fc_change)}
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
              <FunctionEvidence detail={detail} />
              <section className="detail-section" id="sec-pairs">
                <div className="section-title">
                  <p className="kicker">Comparison</p>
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
                      {segment && !merged ? "Segment " + segment : "Whole molecule"}
                    </strong>{" "}
                    · {comparison.display_change_count} changed pairs in this
                    view
                  </p>
                  <div className="compare-stats">
                    {[
                      [
                        comparison.gained_pairs.length,
                        comparison.unordered ? "B only" : "gained",
                        comparison.unordered ? "side-b" : "gained",
                      ],
                      [
                        comparison.lost_pairs.length,
                        comparison.unordered ? "A only" : "lost",
                        comparison.unordered ? "side-a" : "lost",
                      ],
                      [comparison.shared, "shared"],
                      [comparison.display_change_count, "total changed"],
                    ].map(([v, name, tone]) => (
                      <div key={name} className={tone as string | undefined}>
                        <strong>{v}</strong>
                        <span>{name}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pair-list-grid">
                    {[comparison.gained_pairs, comparison.lost_pairs].map(
                      (pairs, i) => (
                        <details key={i} className={i ? "side-a" : "side-b"}>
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
              <section className="identity-box" id="sec-identity">
                <h2>RNA identity and function</h2>
                <p lang={textLang(detail.profile?.summary)}>{readerText(detail.profile?.summary)}</p>
                <dl>
                  {[
                    ["RNA ID", detail.rna_id],
                    [
                      "Gene / Rfam",
                      [detail.gene, detail.rfam_acc].filter(Boolean).join(" / ") || "—",
                    ],
                    ["Aliases", detail.aliases.join(", ") || "—"],
                  ].map(([name, value]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                <details>
                  <summary>Biological context</summary>
                  {[
                    detail.profile?.biological_role,
                    detail.profile?.functional_context,
                    detail.profile?.discovery_background,
                  ].map(
                    (v, i) =>
                      v && (
                        <p key={i} lang={textLang(v)}>
                          {v}
                        </p>
                      ),
                  )}
                </details>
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
            {publications
              .slice(paperPage * paperPageSize, (paperPage + 1) * paperPageSize)
              .map((pub) => (
              <article key={pub.cite_id}>
                <span className="kicker">
                  {joinKnown(pub.year ? String(pub.year) : null, pub.journal) || "Publication"}
                </span>
                <h2>{pub.title || "Title not recorded"}</h2>
                {pub.authors && <p>{pub.authors}</p>}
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
            {publications.length > paperPageSize && (
              <div className="pagination">
                <span>
                  Showing {paperPage * paperPageSize + 1}–
                  {Math.min((paperPage + 1) * paperPageSize, publications.length)} of{" "}
                  {publications.length}
                </span>
                <div>
                  <button
                    disabled={!paperPage}
                    onClick={() => {
                      setPaperPage(paperPage - 1);
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    Previous
                  </button>
                  <button
                    disabled={(paperPage + 1) * paperPageSize >= publications.length}
                    onClick={() => {
                      setPaperPage(paperPage + 1);
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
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
                <h2>Transition summaries, {f.toUpperCase()}</h2>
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
          <DownloadFields />
        </main>
      )}
      {view === "atlas" && (
        <Atlas onOpen={(id) => openRecord(id, { url: window.location.search, scroll: window.scrollY })} />
      )}

      {view === "help" && <HelpPage />}

      <footer className="site-footer">
        <div>
          <strong>RNA Structural Transitions</strong>
          <span>{stats?.snapshot_id || "Frozen dataset"}</span>
        </div>
        <div>
          <a href={`${API_BASE_URL}/docs`} target="_blank" rel="noreferrer">
            API documentation ↗
          </a>
          <span>Frozen release · {stats?.release}</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
