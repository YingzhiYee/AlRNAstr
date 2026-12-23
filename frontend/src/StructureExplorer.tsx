import { useEffect, useState } from "react";
import type { Comparison, DisplayResidue, Pair, StateDisplay } from "./api";
import { SecondaryStructureViewer } from "./SecondaryStructureViewer";
import "./explorer.css";

type Site = Pick<DisplayResidue, "chain_role" | "ref_pos">;
export function keyOf(site: Site) {
  return site.chain_role && site.ref_pos != null ? site.chain_role + ":" + site.ref_pos : null;
}

export type Mark = "lost" | "gained" | "both";
type Focus = { state: string; index: number; key: string | null; other?: string | null; pairIndex?: number };
type Props = {
  states: StateDisplay[];
  comparison: Comparison;
  onTier: (tier: Comparison["tier"]) => void;
  metadata: (state: StateDisplay) => React.ReactNode;
};

function uniqueSites(state: StateDisplay) {
  const sites = new Map<string, number>();
  state.residues.forEach((r, i) => {
    const key = keyOf(r);
    if (key) sites.set(key, sites.has(key) ? -1 : i);
  });
  return sites;
}

export function StructureExplorer({ states, comparison, onTier, metadata }: Props) {
  const [reset, setReset] = useState(0);
  const [focus, setFocus] = useState<Focus | null>(null);
  useEffect(() => {
    if (window.location.hash === "#structures") document.getElementById("structures")?.scrollIntoView();
  }, []);
  const maps = states.map(uniqueSites);
  const changes = [
    ...comparison.lost_pairs.map(pair => ({ pair, kind: "lost" as const })),
    ...comparison.gained_pairs.map(pair => ({ pair, kind: "gained" as const })),
  ];
  const marks = new Map<string, Mark>();
  const usable = (key: string | null) => key && (maps[0].get(key) ?? -1) >= 0 &&
    (maps[maps.length - 1].get(key) ?? -1) >= 0;
  const pairs = changes.filter(({ pair }) => usable(keyOf(pair.a)) && usable(keyOf(pair.b)));
  for (const { pair, kind } of pairs) {
    for (const end of [pair.a, pair.b]) {
      const key = keyOf(end)!;
      marks.set(key, marks.has(key) && marks.get(key) !== kind ? "both" : kind);
    }
  }
  function pickPair(i: number, endpoint: keyof Pair = "a") {
    const pair = pairs[i].pair;
    const key = keyOf(pair[endpoint])!;
    setFocus({ state: states[0].state_id, index: maps[0].get(key)!, key,
      other: keyOf(pair[endpoint === "a" ? "b" : "a"]), pairIndex: i });
  }
  function step(direction: number) {
    const i = focus?.pairIndex ?? (direction === 1 ? -1 : 0);
    pickPair((i + direction + pairs.length) % pairs.length);
  }
  const current = focus?.pairIndex != null ? pairs[focus.pairIndex] : null;
  return <div className="explorer" id="structures">
    <div className="explorer-tools">
      <div className="scope-toggle" aria-label="Highlight pair definition" role="group">
        {(["formal", "extended"] as const).map(tier =>
          <button key={tier} aria-pressed={comparison.tier === tier} onClick={() => onTier(tier)}>{tier}</button>)}
      </div>
      <div className="change-key">
        <span className="lost">− {comparison.lost ?? "N/A"} lost</span>
        <span className="gained">+ {comparison.gained ?? "N/A"} gained</span>
        {Array.from(marks.values()).includes("both") && <span className="both">± Both</span>}
      </div>
      <div className="step-controls">
        <button disabled={!pairs.length} onClick={() => step(-1)} aria-label="Previous changed pair">←</button>
        <button disabled={!pairs.length} onClick={() => step(1)}>{current ? `Pair ${focus!.pairIndex! + 1} / ${pairs.length}  →` : "Next change →"}</button>
        <button onClick={() => { setFocus(null); setReset(n => n + 1); }}>Reset view</button>
      </div>
    </div>
    <div className="focus-readout" aria-live="polite">
      {current ? <><b className={current.kind}>{current.kind === "lost" ? "Lost" : "Gained"} pair</b>
        {(["a","b"] as const).map(end => <button key={end} aria-pressed={keyOf(current.pair[end]) === focus?.key}
          onClick={() => pickPair(focus!.pairIndex!, end)}>{keyOf(current.pair[end])}</button>)}
        <span>Choose either endpoint to center both diagrams.</span></> :
        focus ? <><b>Selected · {focus.key || "Local position only"}</b>
          {pairs.map(({pair,kind}, i) => {
            const end = keyOf(pair.a) === focus.key ? "a" : keyOf(pair.b) === focus.key ? "b" : null;
            return end && <button key={i} className={kind} onClick={() => pickPair(i, end)}>{kind} · {keyOf(pair[end === "a" ? "b" : "a"])}</button>;
          })}</> :
        comparison.unavailable_reason ? "Comparison unavailable. Select any base to inspect its position." :
        comparison.delta === 0 ? "No pair changes in this tier. Select a base to compare mapped positions." :
        "Click a base or bracket to zoom in. Use Next change to step through pairs."}
      {pairs.length < changes.length && <span>{changes.length - pairs.length} pairs lack unique positions.</span>}
    </div>
    <div className="states-grid">{states.map((state, s) => {
      const map = maps[s];
      const position = focus?.state === state.state_id ? focus.index : focus?.key ? map.get(focus.key) ?? -1 : -1;
      const endpoint = state.state_id === comparison.state_from || state.state_id === comparison.state_to;
      const label = state.state_class?.replaceAll("_"," ") || "Not recorded";
      const flags = state.residues.map(r => endpoint ? marks.get(keyOf(r) ?? "") : undefined);
      return <article className="state-card" key={state.state_id}>
        <div className="state-card-head"><span className="state-number">{String(s + 1).padStart(2,"0")}</span>
          <div><h3>{label}</h3><p className="mono">{state.state_id} · {state.pdb_id || state.source_type}</p></div>
          <span className="state-size">{state.n_nts} nt · {state.chain_count} {state.chain_count === 1 ? "chain" : "chains"}</span>
        </div>
        <SecondaryStructureViewer state={state} label={label} flags={flags} position={position}
          partner={focus?.other && endpoint ? map.get(focus.other) ?? -1 : -1}
          selection={focus} reset={reset} onPick={index => {
            const key = keyOf(state.residues[index]);
            setFocus({ state: state.state_id, index, key: key && map.get(key) === index ? key : null });
          }}/>
        <details className="state-meta"><summary>Structure details</summary>{metadata(state)}</details>
      </article>;
    })}</div>
    <p className="metric-foot">Colors mark residues involved in lost or gained annotated pairs between the first and last states. Both means a residue participates in both categories. Diagrams follow the supplied dot-bracket notation. Positions count bases within each state, excluding &amp; chain breaks.</p>
  </div>;
}
