import type { Detail } from "./api";
import { effectText, figureList, joinKnown, label, textLang } from "./text";

type Entry = Detail["evidence"][number];

const TYPES: Record<string, string> = {
  chemical_probing: "Chemical probing",
  structure_xray: "X-ray structure",
  structure_nmr: "NMR structure",
  nmr_dynamics: "NMR dynamics",
  structure_em: "Cryo-EM structure",
  structure_saxs: "SAXS",
  single_molecule_fret: "Single-molecule FRET",
  computational_model: "Computational model",
  functional_assay: "Functional assay",
  genetic_assay: "Genetic assay",
  itc: "Binding (ITC)",
  spr: "Binding (SPR)",
  review: "Review",
};
const STRUCTURAL = new Set([
  "structure_xray",
  "structure_nmr",
  "structure_em",
  "structure_saxs",
  "chemical_probing",
  "nmr_dynamics",
  "single_molecule_fret",
  "computational_model",
]);
const typeName = (t: string) => TYPES[t] ?? label(t);

const STATUS = {
  tested: ["Function tested", "What the statement rests on"],
  inferred_only: ["Function inferred, not measured", "What the inference rests on"],
  not_tested: ["Function not tested", "What the statement rests on"],
} as const;

export function FunctionEvidence({ detail }: { detail: Detail }) {
  const fc = detail.function_change;
  const status = (detail.fc_status in STATUS ? detail.fc_status : "not_tested") as keyof typeof STATUS;
  const cited = new Set(fc.evidence_ids ?? []);
  const basis = detail.evidence.filter((e) => cited.has(e.ev_id));
  const rest = detail.evidence.filter((e) => !cited.has(e.ev_id));
  const structural = rest.filter((e) => STRUCTURAL.has(e.ev_type));
  const other = rest.filter((e) => !STRUCTURAL.has(e.ev_type));
  const number = new Map(detail.citations.map((c, i) => [c.cite_id, i + 1]));
  const side = (id: string | null) => {
    const i = detail.states.findIndex((s) => s.state_id === id);
    return i < 0 ? "Whole record" : "State " + (i ? "B" : "A");
  };
  const jump = (id: string) => {
    const el = document.getElementById("ref-" + id);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    el?.focus({ preventScroll: true });
  };

  const entry = (ev: Entry, grades = true) => (
    <article className="evidence-item" key={ev.ev_id}>
      <header>
        <strong>{typeName(ev.ev_type)}</strong>
        <span className={{ "State A": "side-a", "State B": "side-b" }[side(ev.state_id)]}>{side(ev.state_id)}</span>
        {ev.cite_id && number.has(ev.cite_id) ? (
          <button type="button" onClick={() => jump(ev.cite_id!)}>
            <span className="sr-only">Reference </span>[{number.get(ev.cite_id)}]
          </button>
        ) : (
          <span>No citation recorded</span>
        )}
      </header>
      <p lang={textLang(ev.description)}>{ev.description}</p>
      <small>
        {joinKnown(
          figureList(ev.figures) || null,
          ev.page_ref && "Page " + ev.page_ref,
          ev.locator && "Locator: " + ev.locator,
        )}
      </small>
      <small className="grades">
        {joinKnown(
          ev.ev_id,
          label(ev.source_class),
          ev.level && "Level " + ev.level,
          grades && ev.strength && "Structure grade " + ev.strength,
          grades && ev.function_strength && "Function grade " + ev.function_strength,
        )}
      </small>
    </article>
  );

  const byType = (list: Entry[]) =>
    [...new Set(list.map((e) => e.ev_type))].map((type) => (
      <div className="evidence-group" key={type}>
        <h4>
          {typeName(type)} <span>{list.filter((e) => e.ev_type === type).length}</span>
        </h4>
        <div className="evidence-cards">{list.filter((e) => e.ev_type === type).map((e) => entry(e))}</div>
      </div>
    ));

  return (
    <section className="detail-section evidence-section" id="sec-function">
      <div className="section-title">
        <p className="kicker">Function and evidence</p>
        <h2>Does the structural change affect function?</h2>
      </div>

      <div className={"verdict is-" + status}>
        <div className="verdict-head">
          <span className="function-status">{STATUS[status][0]}</span>
          {status !== "not_tested" && detail.fc_change && (
            <span className="function-change">B vs A: {label(detail.fc_change)}</span>
          )}
          {detail.mechanism_class && (
            <span className="verdict-mechanism">Mechanism class: {label(detail.mechanism_class)}</span>
          )}
        </div>
        {status === "not_tested" ? (
          <p className="verdict-none">
            No functional comparison of the two states is recorded. This does not show that function is unchanged.
          </p>
        ) : (
          <div className="verdict-states">
            <div className="side-a">
              <b>State A</b>
              <span lang={textLang(fc.state_a)}>{fc.state_a || "—"}</span>
            </div>
            <i aria-hidden="true">→</i>
            <div className="side-b">
              <b>State B</b>
              <span lang={textLang(fc.state_b)}>{fc.state_b || "—"}</span>
            </div>
          </div>
        )}
        <dl>
          {status !== "not_tested" && (
            <div>
              <dt>Reported effect</dt>
              <dd lang={textLang(fc.value)}>{effectText(detail.fc_status, fc.value)}</dd>
            </div>
          )}
          <div>
            <dt>Summary</dt>
            <dd lang={textLang(fc.summary)}>{fc.summary || "—"}</dd>
          </div>
        </dl>
      </div>

      {(status !== "not_tested" || basis.length > 0 || !detail.evidence.length) && (
      <div className="evidence-block">
        <h3>
          {STATUS[status][1]} <span>{basis.length}</span>
        </h3>
        {basis.length ? (
          <div className="evidence-cards">{basis.map((e) => entry(e, status === "tested"))}</div>
        ) : (
          <p className="evidence-none">
            {detail.evidence.length
              ? "No evidence entry is cited for the functional statement. Absence is not negative evidence."
              : "Not recorded; absence is not negative evidence."}
          </p>
        )}
      </div>
      )}

      {[
        ["How the structures were determined", structural] as const,
        ["Other functional and binding experiments", other] as const,
      ].map(
        ([title, list]) =>
          list.length > 0 && (
            <details className="evidence-fold" key={title}>
              <summary>
                {title} <span>{list.length}</span>
                <small>{[...new Set(list.map((e) => typeName(e.ev_type)))].join(" · ")}</small>
              </summary>
              {byType(list)}
            </details>
          ),
      )}

      <div className="evidence-block references">
        <h3>
          References <span>{detail.citations.length}</span>
        </h3>
        <ol>
          {detail.citations.map((c) => (
            <li className="citation-item" key={c.cite_id} id={"ref-" + c.cite_id} tabIndex={-1}>
              <strong>{c.title}</strong>
              <span>{joinKnown(c.authors, c.journal, c.year ? String(c.year) : null, c.cite_id)}</span>
              <span className="reference-links">
                {c.doi && (
                  <a href={`https://doi.org/${encodeURI(c.doi)}`} target="_blank" rel="noreferrer">
                    DOI: {c.doi} ↗
                  </a>
                )}
                {c.pmid && (
                  <a href={`https://pubmed.ncbi.nlm.nih.gov/${c.pmid}/`} target="_blank" rel="noreferrer">
                    PMID: {c.pmid} ↗
                  </a>
                )}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
