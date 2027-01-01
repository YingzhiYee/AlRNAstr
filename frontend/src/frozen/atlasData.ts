import { fetchRecord, type Detail, type StateDisplay } from "./api";
import { settle, turnOnto } from "./rna/morph";
import { knotted, pairKey } from "./rna/knots";
import type { Layout } from "./rna/types";

/** kind 1 = lost (drawn on A) or gained (drawn on B); 0 = any other pair. */
export type AtlasPair = [i: number, j: number, kind: 0 | 1, knot: 0 | 1];
export type AtlasDrawing = {
  /** x, y per residue for State A and State B, in one box of size w by h */
  frames: [number[], number[]];
  /** residue indices where the backbone is interrupted, per state */
  cuts: [number[], number[]];
  pairs: [AtlasPair[], AtlasPair[]];
  /** same residues in the same order, so positions can be interpolated */
  morph: boolean;
  w: number;
  h: number;
};

/* Two long-lived layout workers instead of one new worker per drawing. */
type Job = { state: StateDisplay; done: (l: Layout | null) => void };
const waiting: Job[] = [];
const idle: Worker[] = [];
let started = 0;
function pump() {
  while (waiting.length && (idle.length || started < 2)) {
    let worker = idle.pop();
    if (!worker) {
      started++;
      worker = new Worker(new URL("./rna/layout.worker.ts", import.meta.url), { type: "module" });
    }
    const job = waiting.shift()!;
    const own = worker;
    own.onmessage = (event) => {
      idle.push(own);
      job.done(event.data);
      pump();
    };
    own.onerror = () => {
      own.terminate();
      started--;
      job.done(null);
      pump();
    };
    const { residues, pairs, dbn } = job.state;
    own.postMessage({ residues, pairs, dbn });
  }
}
const layout = (state: StateDisplay) =>
  new Promise<Layout | null>((done) => {
    waiting.push({ state, done });
    pump();
  });

async function draw(detail: Detail): Promise<AtlasDrawing> {
  const states = detail.states.slice(0, 2);
  if (states.length < 2 || states.some((s) => !s.residues?.length)) throw Error("drawing");
  const [a, b] = states;
  const morph =
    a.residues.length === b.residues.length &&
    a.residues.every((r, i) => r.chain_role === b.residues[i].chain_role && r.ref_pos === b.residues[i].ref_pos);
  const laid = await Promise.all(states.map(layout));
  const points = laid.map((l) => {
    if (!l) throw Error("layout");
    const byResidue: { x: number; y: number }[] = [];
    for (const node of l.nodes) byResidue[node.src] = node;
    return settle(byResidue);
  });
  if (morph) points[1] = turnOnto(points[1], points[0]);
  const all = points.flat();
  const x0 = Math.min(...all.map((p) => p.x)), x1 = Math.max(...all.map((p) => p.x));
  const y0 = Math.min(...all.map((p) => p.y)), y1 = Math.max(...all.map((p) => p.y));
  const unit = 1000 / Math.max(x1 - x0, y1 - y0, 1);
  const frames = points.map((f) =>
    f.flatMap((p) => [Math.round((p.x - x0) * unit), Math.round((p.y - y0) * unit)]),
  ) as [number[], number[]];
  const cuts = states.map(({ residues }, n) => {
    // bonds the full diagrams leave undrawn: chain breaks, row wraps and omitted stretches
    const { nodes, cuts, gaps } = laid[n]!;
    const undrawn = new Set([...cuts, ...(gaps ?? [])].map(([a, b]) => Math.max(nodes[a].src, nodes[b].src)));
    residues.forEach((r, i) => {
      const prev = residues[i - 1];
      if (i && (r.chain_role !== prev.chain_role || r.chain_id !== prev.chain_id || r.ref_pos !== prev.ref_pos + 1))
        undrawn.add(i);
    });
    return [...undrawn];
  }) as [number[], number[]];
  // Lost and gained come from the database comparison, never from the drawings.
  const comparison = detail.comparisons.normal;
  const pairs = states.map((state, n) => {
    const index = new Map(state.residues.map((r, i) => [r.chain_role + ":" + r.ref_pos, i]));
    const changed = new Set(
      (n ? comparison.gained_pairs : comparison.lost_pairs).flatMap((p) => {
        const i = index.get(p.a.chain_role + ":" + p.a.ref_pos);
        const j = index.get(p.b.chain_role + ":" + p.b.ref_pos);
        return i === undefined || j === undefined ? [] : [pairKey(i, j)];
      }),
    );
    const dashed = knotted(state.pairs, state.dbn);
    return state.pairs
      .filter((p) => p.is_normal)
      .map((p): AtlasPair => [p.i, p.j, changed.has(pairKey(p.i, p.j)) ? 1 : 0, dashed.has(pairKey(p.i, p.j)) ? 1 : 0]);
  }) as [AtlasPair[], AtlasPair[]];
  return { frames, cuts, pairs, morph, w: Math.round((x1 - x0) * unit), h: Math.round((y1 - y0) * unit) };
}

/* Finished drawings are kept in memory while the site is open. Nothing is stored, so a changed layout never shows stale. */
const memory = new Map<string, AtlasDrawing>();
const storeKey = (snapshot: string, id: string) => snapshot + ":" + id;

export function cachedDrawing(snapshot: string, id: string) {
  return memory.get(storeKey(snapshot, id));
}

type Request = { snapshot: string; id: string; done: (d: AtlasDrawing | null) => void };
const queue: Request[] = [];
let active = 0;
function next() {
  while (active < 4 && queue.length) {
    const { snapshot, id, done } = queue.shift()!;
    active++;
    // segment 1 is what the record page opens on
    fetchRecord(id, 1)
      .then(draw)
      .then((drawing) => {
        memory.set(storeKey(snapshot, id), drawing);
        done(drawing);
      })
      .catch(() => done(null))
      .finally(() => {
        active--;
        next();
      });
  }
}

/** Ask for a drawing; the returned function withdraws the request if it has not started. */
export function requestDrawing(snapshot: string, id: string, done: (d: AtlasDrawing | null) => void) {
  const request = { snapshot, id, done };
  queue.push(request);
  next();
  return () => {
    const at = queue.indexOf(request);
    if (at >= 0) queue.splice(at, 1);
  };
}

/* A pair drawn many backbone steps long is a long-range one: kept, but thin and faint so it does not cover the tile. */
const limits = new WeakMap<AtlasDrawing, number[]>();
function longRange(drawing: AtlasDrawing, side: number) {
  let known = limits.get(drawing);
  if (!known) {
    known = drawing.frames.map((f, n) => {
      const cuts = new Set(drawing.cuts[n]);
      const steps: number[] = [];
      for (let i = 1; i < f.length / 2; i++)
        if (!cuts.has(i)) steps.push(Math.hypot(f[i * 2] - f[i * 2 - 2], f[i * 2 + 1] - f[i * 2 - 1]));
      return (steps.sort((a, b) => a - b)[steps.length >> 1] || 1) * 6;
    });
    limits.set(drawing, known);
  }
  return known[side];
}

const clamp = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * One frame between A (mix 0) and B (mix 1): lost pairs part in the middle, the chain moves,
 * then gained pairs reach for each other and close.
 */
export function paint(canvas: HTMLCanvasElement, drawing: AtlasDrawing, mix: number, large = false) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const g = canvas.getContext("2d")!;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, width, height);
  const pad = large ? 18 : 6;
  // tall drawings are turned a quarter so that wide tiles are filled
  const turn = drawing.h > drawing.w !== height > width;
  const boxW = turn ? drawing.h : drawing.w, boxH = turn ? drawing.w : drawing.h;
  const scale = Math.min((width - pad * 2) / Math.max(boxW, 1), (height - pad * 2) / Math.max(boxH, 1));
  const left = (width - boxW * scale) / 2, top = (height - boxH * scale) / 2;

  const move = ease(clamp((mix - 0.2) / 0.6));
  const side = mix < 0.5 ? 0 : 1;
  const from = drawing.frames[drawing.morph ? 0 : side];
  const to = drawing.frames[drawing.morph ? 1 : side];
  const n = from.length / 2;
  const xy = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = from[i * 2] + (to[i * 2] - from[i * 2]) * move;
    const y = from[i * 2 + 1] + (to[i * 2 + 1] - from[i * 2 + 1]) * move;
    xy[i * 2] = left + (turn ? y : x) * scale;
    xy[i * 2 + 1] = top + (turn ? drawing.w - x : y) * scale;
  }
  g.lineCap = "round";
  g.lineJoin = "round";

  const cuts = new Set(drawing.cuts[side]);
  g.beginPath();
  for (let i = 0; i < n; i++) {
    if (i && !cuts.has(i)) g.lineTo(xy[i * 2], xy[i * 2 + 1]);
    else g.moveTo(xy[i * 2], xy[i * 2 + 1]);
  }
  g.strokeStyle = "#8085ad";
  g.lineWidth = large ? 1.5 : 1;
  g.stroke();

  const far = longRange(drawing, side) * scale;

  // reach: how far the two halves of a pair line extend from their residues (1 = closed)
  const lines = (pairs: AtlasPair[], kind: 0 | 1, reach: number, colour: string, weight: number, alpha: number) => {
    if (reach <= 0 || alpha <= 0.01) return;
    for (const [knot, long] of [[0, false], [1, false], [0, true], [1, true]] as const) {
      g.beginPath();
      for (const [i, j, k, isKnot] of pairs) {
        if (k !== kind || isKnot !== knot) continue;
        const ax = xy[i * 2], ay = xy[i * 2 + 1], bx = xy[j * 2], by = xy[j * 2 + 1];
        if (Math.hypot(bx - ax, by - ay) > far !== long) continue;
        g.moveTo(ax, ay);
        if (reach >= 1) g.lineTo(bx, by);
        else {
          g.lineTo(ax + ((bx - ax) * reach) / 2, ay + ((by - ay) * reach) / 2);
          g.moveTo(bx, by);
          g.lineTo(bx + ((ax - bx) * reach) / 2, by + ((ay - by) * reach) / 2);
        }
      }
      g.setLineDash(knot ? [3, 3] : []);
      g.strokeStyle = colour;
      g.lineWidth = long ? 0.7 : weight;
      g.globalAlpha = alpha * (long ? 0.3 : knot ? 0.65 : 1);
      g.stroke();
    }
    g.setLineDash([]);
    g.globalAlpha = 1;
  };
  const thick = large ? 2.8 : 1.9, thin = large ? 1.7 : 1.1;
  // pairs that do not change cross-fade in place; they never appear to break
  lines(drawing.pairs[0], 0, 1, "#d98cab", thin, 1 - move);
  lines(drawing.pairs[1], 0, 1, "#d98cab", thin, move);
  lines(drawing.pairs[0], 1, 1 - ease(clamp(mix / 0.45)), "#0284c7", thick, 1);
  lines(drawing.pairs[1], 1, ease(clamp((mix - 0.55) / 0.45)), "#9333ea", thick, 1);
  if (!large || n < 2) return;
  // the ends are named in the preview, so that the opening between them is not read as missing data
  g.fillStyle = "#4b4f78";
  g.font = "600 11px Inter, 'Segoe UI', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const [five, three] = ([[0, 1], [n - 1, n - 2]] as const).map(([end, next]) => {
    const dx = xy[end * 2] - xy[next * 2], dy = xy[end * 2 + 1] - xy[next * 2 + 1];
    const size = Math.hypot(dx, dy) || 1;
    return { x: xy[end * 2] + (dx / size) * 8, y: xy[end * 2 + 1] + (dy / size) * 8 };
  });
  // two ends that meet would print one label over the other: push them apart
  const gap = Math.hypot(three.x - five.x, three.y - five.y);
  if (gap < 18) {
    const ux = gap > 0.5 ? (three.x - five.x) / gap : 1, uy = gap > 0.5 ? (three.y - five.y) / gap : 0;
    const push = (18 - gap) / 2;
    five.x -= ux * push;
    five.y -= uy * push;
    three.x += ux * push;
    three.y += uy * push;
  }
  g.fillText("5′", five.x, five.y);
  g.fillText("3′", three.x, three.y);
}
