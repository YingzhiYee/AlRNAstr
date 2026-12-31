import { tierName, type Mode } from "./api";
import { useEffect, useState } from "react";
import type { StateDisplay, Annotation } from "./api";
import { SecondaryStructureViewer } from "./SecondaryStructureViewer";
import "./explorer.css";

import { key, useComparison, Legend } from "./rna/comparison";
const ends = (p: Annotation) =>
  p.chain_a + ":" + p.ref_pos_a + " ↔ " + p.chain_b + ":" + p.ref_pos_b;

export function Arcs({
  state,
  targets = [],
  pick,
}: {
  state: StateDisplay;
  targets?: number[];
  pick?: (indexes: number[]) => void;
}) {
  const pairs = state.pairs || [];
  const sparse = !state.residues;
  const at = (p: Annotation) =>
    sparse ? [p.ref_pos_a, p.ref_pos_b] : [p.i!, p.j!];
  const range = pairs.flatMap(at).filter((i) => i != null);
  const lo = targets.length ? Math.min(...targets) : Math.min(...range);
  const hi = targets.length ? Math.max(...targets) : Math.max(...range);
  const gap = targets.length ? Math.max(3, (hi - lo) * 0.12) : 0;
  const x = (i: number) =>
    18 + (524 * (i - lo + gap)) / Math.max(1, hi - lo + 2 * gap);
  return (
    <svg
      viewBox="0 0 560 208"
      className="arcs"
      role="img"
      aria-label="Reported pair arcs"
    >
      <line
        x1="14"
        x2="546"
        y1="187"
        y2="187"
        stroke="currentColor"
        opacity=".4"
      />
      {pairs.map((p, k) => {
        const [i, j] = at(p);
        if (
          i == null ||
          j == null ||
          i < lo - gap ||
          j < lo - gap ||
          i > hi + gap ||
          j > hi + gap
        )
          return null;
        const a = x(i),
          b = x(j),
          h = Math.sqrt(Math.abs(b - a) / 524) * 231;
        const active = targets.includes(i) && targets.includes(j);
        return (
          <path
            key={k}
            fill="none"
            stroke={
              active ? "#dd632a" : p.tier === "normal" ? "#007a70" : "#8461aa"
            }
            strokeWidth={active ? 3 : 1.65}
            opacity={targets.length && !active ? 0.24 : 0.9}
            d={`M${a},187 C${a},${187 - h} ${b},${187 - h} ${b},187`}
            style={{ cursor: pick ? "pointer" : "default" }}
            onClick={() => pick?.([i, j])}
          >
            <title>
              {ends(p)} · {tierName(p.tier)}
              {p.is_pseudoknot ? " · pseudoknot" : ""}
              {p.is_normal && !p.in_main_dbn ? " · omitted from DBN" : ""}
              {p.is_cross_chain ? " · cross-chain" : ""}
            </title>
          </path>
        );
      })}
      {[...new Set([lo, hi])].map((i) => (
        <text
          key={i}
          x={x(i)}
          y="204"
          textAnchor="middle"
          fontSize="12"
          fill="currentColor"
        >
          {i + (sparse ? 0 : 1)}
        </text>
      ))}
    </svg>
  );
}

function PairList({
  s,
  choose,
}: {
  s: StateDisplay;
  choose?: (i: number[]) => void;
}) {
  return (
    <details>
      <summary>{s.pairs!.length} adopted pairs</summary>
      <div className="pairlist">
        {s.pairs!.map((p, i) => (
          <button
            key={i}
            disabled={!choose || p.i == null || p.j == null}
            onClick={() => choose?.([p.i!, p.j!])}
          >
            {ends(p)} · {tierName(p.tier)}
            {p.is_normal && !p.in_main_dbn ? " · omitted from DBN" : ""}
            {p.is_cross_chain ? " · cross-chain" : ""}
            {p.is_pseudoknot ? " · pseudoknot" : ""}
          </button>
        ))}
      </div>
    </details>
  );
}

export function StructureExplorer({
  onTier,
  metadata,
}: {
  onTier: (t: Mode) => void;
  metadata: (s: StateDisplay) => React.ReactNode;
}) {
  const {
    maps,

    comparison,
    focus,
    clear,
    select,
    visible,

    regions,
    expanded,
  } = useComparison();
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!wide) return;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWide(false);
    };
    window.addEventListener("keydown", esc);
    return () => {
      document.body.style.overflow = old;
      window.removeEventListener("keydown", esc);
    };
  }, [wide]);
  const changes = [
    ...comparison.lost_pairs.map((p) => ({ ...p, type: "lost" })),
    ...comparison.gained_pairs.map((p) => ({ ...p, type: "gained" })),
  ];
  const lost = changes.filter((p) => p.type === "lost").length;
  const gained = changes.filter((p) => p.type === "gained").length;

  function step(dir: number) {
    const pair =
      ((focus?.pair ?? (dir === 1 ? -1 : 0)) + dir + changes.length) %
      changes.length;
    const p = changes[pair];
    select({ keys: [key(p.a), key(p.b)], pair });
  }
  const shown = regions.filter((r) => r.keys.some((k) => visible.has(k)));
  return (
    <section id="structures" className={"explorer" + (wide ? " is-wide" : "")}>
      {comparison && (
        <>
          {!changes.length && (
            <p className="warn">
              No {comparison.mode === "normal" ? "normal" : "adopted"} pair
              differences in this view. Check the other pair set or the complete
              molecule for context.
            </p>
          )}
          <div className="explorer-tools">
            <div className="scope-toggle">
              {(["normal", "all"] as const).map((t) => (
                <button
                  key={t}
                  aria-pressed={comparison.mode === t}
                  onClick={() => onTier(t)}
                >
                  {t === "normal" ? "Normal pairs" : "All pairs"}
                </button>
              ))}
            </div>
            <div className="change-key">
              <span className="lost">
                {comparison.unordered
                  ? lost + " A only"
                  : "− " + lost + " lost"}
              </span>
              <span className="gained">
                {comparison.unordered
                  ? gained + " B only"
                  : "+ " + gained + " gained"}
              </span>
            </div>
            <div className="step-controls">
              <button
                aria-label="Previous change"
                onClick={() => step(-1)}
                disabled={!changes.length}
              >
                ←
              </button>
              <button onClick={() => step(1)} disabled={!changes.length}>
                Next change →
              </button>
              <button onClick={clear}>Reset view</button>
              <button aria-pressed={wide} onClick={() => setWide(!wide)}>
                {wide ? "Exit focus" : "Focus view"}
              </button>
            </div>
          </div>
          {shown.length > 0 && (
            <details className="intervals">
              <summary>
                Changed intervals ·{" "}
                {comparison.mode === "normal" ? "normal pairs" : "all pairs"} (
                {shown.length})
              </summary>
              <div className="regions">
                {shown.map((r, i) => (
                  <button
                    key={i}
                    aria-pressed={focus?.region === i}
                    onClick={() =>
                      focus?.region === i
                        ? clear()
                        : select({ region: i, keys: r.keys })
                    }
                  >
                    <b>
                      {r.roles.join(" + ")} · {r.start}
                      {r.end !== r.start ? "–" + r.end : ""}
                    </b>
                    <Legend fates={r.fates} />
                  </button>
                ))}
              </div>
            </details>
          )}
          <div className="focus-readout" aria-live="polite">
            {focus ? (
              <>
                <b>
                  {focus.pair != null
                    ? "Pair " +
                      (focus.pair + 1) +
                      " / " +
                      changes.length +
                      " · " +
                      tierName(changes[focus.pair].tier) +
                      " · " +
                      (comparison.unordered
                        ? changes[focus.pair].type === "lost"
                          ? "A only"
                          : "B only"
                        : changes[focus.pair].type)
                    : focus.region != null
                      ? "Interval · " + focus.keys.length + " sites"
                      : "Selected"}
                </b>
                {focus.pair != null
                  ? focus.keys.map((k) => (
                      <button
                        key={k}
                        aria-pressed={focus.keys[0] === k}
                        onClick={() =>
                          select({
                            ...focus,
                            keys: [k, ...focus.keys.filter((id) => id !== k)],
                          })
                        }
                      >
                        {k}
                      </button>
                    ))
                  : focus.region != null
                    ? shown[focus.region].roles.join(" + ") +
                      " · " +
                      shown[focus.region].start +
                      "–" +
                      shown[focus.region].end
                    : focus.keys
                        .filter((k) => !k.startsWith("@"))
                        .slice(0, 4)
                        .join(" · ")}
                <span>Solid ring · target &nbsp; Dashed ring · partner</span>
              </>
            ) : (
              <>
                <Legend fates={[...visible.values()]} />
                <span>Drag to pan · Select a base or interval to zoom</span>
              </>
            )}
          </div>
        </>
      )}
      <div className="states-grid">
        {maps.map(({ s, index, ids }, n) => {
          const choose = (indices: number[]) =>
            select({ keys: indices.map((i) => ids[i]) });
          const arcs = new Set(expanded);
          for (const k of focus?.keys ?? []) {
            const i = index.get(k);
            if (i != null) for (const p of maps[n].partners[i]) arcs.add(p.id);
          }
          const targets = Array.from(arcs).flatMap((k) =>
            index.has(k) ? [index.get(k)!] : [],
          );
          return (
            <article className="state-card" key={s.state_id}>
              <div className="state-card-head">
                <span className="state-number">{n ? "B" : "A"} </span>
                <div>
                  <h3>{s.state_class?.replaceAll("_", " ") || s.state_id}</h3>
                  <p className="mono">
                    {s.state_id} · {s.pdb_id || s.source_type}
                  </p>
                </div>
                {s.residues && (
                  <span className="state-size">
                    {s.n_nts} nt · {s.chain_count}{" "}
                    {s.chain_count === 1 ? "chain" : "chains"}
                  </span>
                )}
              </div>
              <div className="state-body">
                {s.residues && <SecondaryStructureViewer n={n} />}
                {s.pairs.length ? (
                  <details className="state-meta" open={!s.residues}>
                    <summary>
                      Pair arcs · {s.pairs.length} adopted annotations
                    </summary>
                    <Arcs
                      state={s}
                      targets={targets}
                      pick={s.residues ? choose : undefined}
                    />
                    <small>
                      {s.residues
                        ? "Display positions"
                        : "Reported reference positions"}{" "}
                      · <b className="teal">Normal</b> /{" "}
                      <b className="purple">Noncanonical</b>
                    </small>
                    <PairList s={s} choose={s.residues ? choose : undefined} />
                  </details>
                ) : null}
                <details className="state-meta">
                  <summary>Structure details</summary>
                  {metadata(s)}
                </details>
              </div>
            </article>
          );
        })}
      </div>
      {comparison && (
        <p className="metric-foot">
          Colors mark reported pairing{" "}
          {comparison.unordered
            ? "differences between A and B"
            : "changes from A to B"}
          in the common range. Positions count bases in each state, excluding
          chain breaks. Missing reports do not establish absence of pairing.
        </p>
      )}
    </section>
  );
}
