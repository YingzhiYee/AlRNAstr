import type { Detail, StateDisplay } from "../api";
import type { Layout } from "./types";
import { knotted, pairKey } from "./knots";

type Dot = { x: number; y: number };
export type Morph = {
  frames: Dot[][];
  pairs: [number, number, boolean][][];
  cuts: Set<number>;
  bases: string[];
  view: string;
};

/** A morph needs the same residues, in the same order, in both states. */
export function canMorph(states: StateDisplay[]) {
  const [a, b] = states;
  return (
    !!a?.residues &&
    !!b?.residues &&
    a.residues.length === b.residues.length &&
    a.residues.length <= 600 &&
    a.residues.every(
      (r, i) => r.chain_role === b.residues[i].chain_role && r.ref_pos === b.residues[i].ref_pos,
    )
  );
}

function layout(state: StateDisplay) {
  return new Promise<Layout>((resolve, reject) => {
    const worker = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event) => {
      worker.terminate();
      event.data ? resolve(event.data) : reject(new Error("layout"));
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error("layout"));
    };
    worker.postMessage({ residues: state.residues, pairs: state.pairs, dbn: state.dbn });
  });
}

/** Centre a drawing and turn it onto its long axis so it fills a landscape stage. */
export function settle(points: Dot[]) {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  let xx = 0, yy = 0, xy = 0;
  for (const p of points) {
    xx += (p.x - cx) ** 2;
    yy += (p.y - cy) ** 2;
    xy += (p.x - cx) * (p.y - cy);
  }
  const turn = -0.5 * Math.atan2(2 * xy, xx - yy);
  const turned = points.map((p) => ({
    x: (p.x - cx) * Math.cos(turn) - (p.y - cy) * Math.sin(turn),
    y: (p.x - cx) * Math.sin(turn) + (p.y - cy) * Math.cos(turn),
  }));
  // Keep the 5' end on the left in both states so the morph does not flip.
  return turned[0].x > 0 ? turned.map((p) => ({ x: -p.x, y: -p.y })) : turned;
}

/** Rotate (never mirror) one centred drawing so its residues travel as little as possible to the other. */
export function turnOnto(from: Dot[], to: Dot[]) {
  let dot = 0, cross = 0;
  from.forEach((p, i) => {
    dot += p.x * to[i].x + p.y * to[i].y;
    cross += p.x * to[i].y - p.y * to[i].x;
  });
  const a = Math.atan2(cross, dot);
  return from.map((p) => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) }));
}

export async function buildMorph(states: Detail["states"], align = false): Promise<Morph> {
  if (!canMorph(states)) throw new Error("morph");
  const [a, b] = states;
  const drawn = await Promise.all([layout(a), layout(b)]);
  const frames = drawn.map((l) => {
    const byResidue: Dot[] = [];
    for (const node of l.nodes) byResidue[node.src] = node;
    return settle(byResidue);
  });
  if (align) frames[1] = turnOnto(frames[1], frames[0]);
  const pairs = [a, b].map((s) => {
    const dashed = knotted(s.pairs, s.dbn);
    return s.pairs
      .filter((p) => p.is_normal)
      .map((p) => [p.i, p.j, dashed.has(pairKey(p.i, p.j))] as [number, number, boolean]);
  });
  const cuts = new Set<number>();
  a.residues.forEach((r, i) => {
    const prev = a.residues[i - 1];
    if (i && (r.chain_role !== prev.chain_role || r.ref_pos !== prev.ref_pos + 1)) cuts.add(i);
  });
  const all = frames.flat();
  const xs = all.map((p) => p.x), ys = all.map((p) => p.y);
  const pad = 16;
  const view = [
    Math.min(...xs) - pad,
    Math.min(...ys) - pad,
    Math.max(...xs) - Math.min(...xs) + pad * 2,
    Math.max(...ys) - Math.min(...ys) + pad * 2,
  ].join(" ");
  return { frames, pairs, cuts, bases: a.residues.map((r) => r.parent_base), view };
}

export type Drawing = { views: string[]; chains: string[]; pairs: string[]; knots: string[] };

const round = (p: Dot) => p.x.toFixed(1) + " " + p.y.toFixed(1);

/** Both states as line drawings at one common scale. They need not share residues. */
export async function drawStates(states: Detail["states"]): Promise<Drawing> {
  const two = states.slice(0, 2);
  if (two.length < 2 || two.some((s) => !s.residues?.length)) throw new Error("drawing");
  const drawn = await Promise.all(two.map(layout));
  const frames = drawn.map((l) => {
    const byResidue: Dot[] = [];
    for (const node of l.nodes) byResidue[node.src] = node;
    return settle(byResidue);
  });
  if (frames[0].length === frames[1].length) frames[1] = turnOnto(frames[1], frames[0]);
  const spans = frames.map((f) => {
    const xs = f.map((p) => p.x), ys = f.map((p) => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  });
  const w = Math.max(...spans.map((s) => s.w)) + 24;
  const h = Math.max(...spans.map((s) => s.h)) + 24;
  // pseudoknot pairs are kept apart so they can be dashed, as in the full diagrams
  const lines = (n: number, knot: boolean) => {
    const dashed = knotted(two[n].pairs, two[n].dbn);
    return two[n].pairs
      .filter((p) => p.is_normal && dashed.has(pairKey(p.i, p.j)) === knot && frames[n][p.i] && frames[n][p.j])
      .map((p) => "M" + round(frames[n][p.i]) + "L" + round(frames[n][p.j]))
      .join("");
  };
  return {
    views: spans.map((s) => [s.cx - w / 2, s.cy - h / 2, w, h].join(" ")),
    chains: two.map(({ residues }, n) =>
      residues
        .map((r, i) => {
          const prev = residues[i - 1];
          const joined = i && r.chain_role === prev.chain_role && r.chain_id === prev.chain_id;
          return (joined ? "L" : "M") + round(frames[n][i]);
        })
        .join(""),
    ),
    pairs: two.map((_, n) => lines(n, false)),
    knots: two.map((_, n) => lines(n, true)),
  };
}

export function MorphSvg({
  morph,
  mix,
  fills,
  label,
}: {
  morph: Morph;
  mix: number;
  fills: Record<string, string>;
  label: string;
}) {
  const dots = morph.frames[0].map((p, i) => ({
    x: p.x + (morph.frames[1][i].x - p.x) * mix,
    y: p.y + (morph.frames[1][i].y - p.y) * mix,
  }));
  return (
    <svg viewBox={morph.view} role="img" aria-label={label}>
      {[0, 1].map((s) => (
        <g key={s} className={"stage-pairs state-" + s} opacity={s ? mix : 1 - mix}>
          {morph.pairs[s].map(([i, j, knot], k) => (
            <line key={k} className={knot ? "knot" : undefined} x1={dots[i].x} y1={dots[i].y} x2={dots[j].x} y2={dots[j].y} />
          ))}
        </g>
      ))}
      <path
        className="stage-backbone"
        d={dots.map((p, i) => (i && !morph.cuts.has(i) ? "L" : "M") + p.x.toFixed(2) + " " + p.y.toFixed(2)).join("")}
      />
      {dots.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r="4.4" fill={fills[morph.bases[i]] || fills.other} />
      ))}
      {/* the end labels sit beyond the chain ends, away from the neighbouring base */}
      {([["5′", 0, 1], ["3′", dots.length - 1, dots.length - 2]] as const).map(([name, end, next]) => {
        const dx = dots[end].x - dots[next].x, dy = dots[end].y - dots[next].y;
        const size = Math.hypot(dx, dy) || 1;
        return (
          <text key={name} x={dots[end].x + (dx / size) * 13} y={dots[end].y + (dy / size) * 13 + 4}>
            {name}
          </text>
        );
      })}
    </svg>
  );
}

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
