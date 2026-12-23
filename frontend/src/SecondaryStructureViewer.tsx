import { useEffect, useId, useRef, useState } from "react";
import "./forna.css";

import type { StateDisplay } from "./api";
import type { Mark } from "./StructureExplorer";

interface Props {
  label: string;
  state: StateDisplay;
  flags: (Mark | undefined)[];
  position: number;
  partner: number;
  selection: object | null;
  reset: number;
  onPick: (index: number) => void;
}

let fornaPromise: Promise<FornaLibrary> | null = null;

function loadForna(): Promise<FornaLibrary> {
  if (window.fornac) return Promise.resolve(window.fornac);
  if (fornaPromise) return fornaPromise;
  const pending = new Promise<FornaLibrary>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `${import.meta.env.BASE_URL}vendor/fornac.js`;
      script.async = true;
      script.onload = () => window.fornac
        ? resolve(window.fornac)
        : reject(new Error("Forna loaded without its browser export"));
      script.onerror = () => reject(new Error("Could not load the structure renderer"));
      document.head.appendChild(script);
  }).catch((reason) => {
    fornaPromise = null;
    throw reason;
  });
  fornaPromise = pending;
  return pending;
}

function center(plot: FornaPlot, host: HTMLElement, node?: SVGGElement) {
  const point = node?.transform.baseVal.consolidate()?.matrix;
  const drawing = node?.parentElement?.parentElement;
  if (!point || !drawing) {
    plot.centerView();
    return;
  }
  const scale = 2.55;
  const offset: [number, number] = [host.clientWidth / 2 - point.e * scale, host.clientHeight / 2 - point.f * scale];
  plot.zoomer.scale(scale);
  plot.zoomer.translate(offset);
  drawing.setAttribute("transform", `translate(${offset}) scale(${scale})`);
}

export function SecondaryStructureViewer({ label, state, flags, position, partner, selection, reset, onPick }: Props) {
  const { sequence, dbn, residues, n_nts: count } = state;
  const id = "forna_" + useId().replace(/[^a-zA-Z0-9_-]/g, "_");
  const host = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const plot = useRef<FornaPlot | null>(null);
  const nodes = useRef<SVGGElement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [jump, setJump] = useState("");
  const bases = sequence.replaceAll("&", "");
  const symbols = dbn?.replaceAll("&", "");
  const valid = bases.length === count && (!dbn || (symbols?.length === count &&
    dbn.length === sequence.length && [...dbn].every((c,i) => (c === "&") === (sequence[i] === "&"))));
  const active = position >= 0 ? residues[position] : null;
  const currentIndex = useRef(position);
  currentIndex.current = position;

  useEffect(() => {
    const element = host.current;
    if (!element || !dbn || !valid) return;
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    let frame = 0;
    loadForna().then(library => {
      if (cancelled) return;
      const previous = document.activeElement;
      const scrollY = window.scrollY;
      const view = new library.FornaContainer("#" + id, {
        applyForce: false, allowPanningAndZooming: true, resizeSvgOnResize: true,
      });
      plot.current = view;
      // Forna focuses the host and registers a global resize handler on construction.
      // Keep the page position stable and use a single element observer instead.
      window.removeEventListener("resize", view.setSize);
      element.removeAttribute("tabindex");
      element.blur();
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
      window.scrollTo(0, scrollY);
      view.addRNA(dbn, { sequence, name: label });
      const circles = Array.from(element.querySelectorAll<SVGCircleElement>('circle.node[node_type="nucleotide"]'));
      // Forna resets node_num on every chain and inserts two invisible nodes at '&'.
      // Use only visible nucleotide groups, checked against the ordered state bases.
      const groups = circles.map(circle => circle.parentNode as SVGGElement);
      if (groups.length !== count || groups.some((g,i) => g.querySelector("text")?.firstChild?.nodeValue !== bases[i])) {
        throw new Error("The diagram could not be matched to the state sequence.");
      }
      groups.forEach((g,i) => {
        g.dataset.base = String(i);
        const title = g.querySelector("title");
        if (title) title.textContent = `${bases[i]}${i + 1} · chain ${residues[i].chain_id}`;
        if (flags[i]) g.classList.add(flags[i]!);
      });
      nodes.current = groups;
      observer = new ResizeObserver(() => {
        view.setSize();
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            if (currentIndex.current >= 0) center(view, element, groups[currentIndex.current]);
          });
        });
      });
      observer.observe(element);
      setReady(true);
    }).catch(reason => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "Structure renderer failed.");
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      plot.current?.force.stop();
      plot.current = null;
      nodes.current = [];
      element.replaceChildren();
    };
  }, [state, id]);

  useEffect(() => {
    if (plot.current && host.current && ready) {
      nodes.current.forEach((node,i) => {
        node.classList.toggle("focus-base", i === position);
        node.classList.toggle("partner-base", i === partner);
      });
      center(plot.current, host.current, nodes.current[position]);
    }
    const row = strip.current;
    const base = row?.querySelector<HTMLElement>(`[data-pos="${position}"]`);
    if (row) row.scrollLeft = base ? base.offsetLeft - row.clientWidth / 2 + base.clientWidth / 2 : 0;
    setJump("");
  }, [position, partner, ready, selection, reset]);

  return <div className="structure-panel">
    <div className="residue-bar">
      <span>{active ? <><b>{bases[position]}{position + 1}</b> · chain {active.chain_id} · {active.ref_pos == null ? "unmapped" : `${active.chain_role}:${active.ref_pos}`}</> :
        selection ? "No unique match" : `Positions 1–${count}`}</span>
      <form onSubmit={e => { e.preventDefault(); onPick(Number(jump) - 1); }}>
        <input type="number" min={1} max={count} required placeholder="Position" aria-label={label + " base position"} value={jump} onChange={e=>setJump(e.target.value)}/>
        <button>Go</button>
      </form>
    </div>
    <div className="seq-wrap">
      <div className="seq-names"><span>Sequence</span><span>Dot-bracket</span></div>
      <div className="seq-strip" ref={strip}>
        {residues.map((r,i) => <button key={i} data-pos={i} type="button"
          className={`base-cell ${flags[i] ?? ""} ${i === partner ? "partner-base" : ""} ${i && r.chain_id !== residues[i-1].chain_id ? "break-before" : ""}`}
          aria-pressed={position === i} title={`${bases[i]}${i+1} · chain ${r.chain_id} · ${flags[i] || "Select base"}`}
          aria-label={`${label} ${bases[i]}${i+1}, chain ${r.chain_id}, ${flags[i] || "select"}`}
          tabIndex={i === Math.max(0,position) ? 0 : -1}
          onKeyDown={e => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const next = Math.min(count-1, Math.max(0,i+(e.key === "ArrowLeft" ? -1 : 1)));
            strip.current?.querySelector<HTMLElement>(`[data-pos="${next}"]`)?.focus();
            onPick(next);
          }}
          onClick={() => onPick(i)}>
          <small>{i === 0 || (i+1)%10 === 0 ? i+1 : ""}</small>
          <span>{bases[i]}</span><span>{valid && symbols ? symbols[i] : "–"}</span>
        </button>)}
      </div>
    </div>
    <div className="overview-track" title="Jump to a position along the sequence">
      {flags.map((flag,i) => flag || i === position ?
        <i key={i} className={i === position ? "target" : flag} style={{ left: (i / Math.max(count-1,1))*100 + "%" }}/> : null)}
      <input type="range" min={1} max={count} value={position < 0 ? 1 : position+1}
        aria-label={label + " sequence overview"} onChange={e => onPick(Number(e.target.value)-1)} />
    </div>
    {dbn && valid && !error && <div id={id} ref={host} className="forna-canvas" role="img" aria-label={label + " secondary structure"}
      onClickCapture={e => {
        const node = (e.target as Element).closest<SVGGElement>("g[data-base]");
        if (node && !e.defaultPrevented) onPick(Number(node.dataset.base));
      }}/>}
    {dbn && valid && !ready && !error && <p className="structure-status">Drawing secondary structure…</p>}
    {(!dbn || !valid || error) && <p className="diagram-warning">{error || (!dbn ? "No validated dot-bracket notation available." : "Sequence and structure do not align.")}</p>}
    <details className="dbn-details">
      <summary>Full sequence &amp; dot-bracket · {state.display_tool || state.display_extraction_method || "DBN"}</summary>
      <strong>Sequence</strong><code>{sequence}</code>
      <strong>DBN</strong><code>{dbn || "Not available"}</code>
    </details>
  </div>;
}
