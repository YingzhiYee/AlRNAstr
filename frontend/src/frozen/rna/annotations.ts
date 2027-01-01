import type { Layout, Point } from "./types";

/** A 5′ or 3′ end, or a numbered base: where it belongs and the direction with the most room. */
export type Mark = { at: Point; dx: number; dy: number; text: string; end?: boolean };

/** The reference position of each node, null where the record does not map it. */
export type Numbers = (number | null | undefined)[];

/**
 * The direction from a base that points furthest from everything around it: away from its backbone
 * neighbours, its pairing partners and whatever else is drawn close by.
 */
function outward(l: Layout, at: Point, linked: number[]) {
  let x = 0, y = 0;
  const push = (p: Point, weight: number) => {
    const dx = at.x - p.x, dy = at.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d) {
      x += (dx / d) * weight;
      y += (dy / d) * weight;
    }
  };
  for (const i of linked) push(l.nodes[i], 2);
  for (const p of l.nodes) {
    const d = Math.hypot(at.x - p.x, at.y - p.y);
    if (p !== at && d < 40) push(p, 1 - d / 40);
  }
  const length = Math.hypot(x, y);
  return length > 0.05 ? { dx: x / length, dy: y / length } : { dx: 0, dy: -1 };
}

/** The smallest round step that keeps numbered bases about `apart` units from one another. */
export function numberStep(l: Layout, scale: number) {
  const steps = l.nodes
    .slice(1)
    .map((p, i) => Math.hypot(p.x - l.nodes[i].x, p.y - l.nodes[i].y))
    .sort((a, b) => a - b);
  const spacing = (steps[steps.length >> 1] || 12) * scale;
  return [10, 20, 50, 100, 200, 500, 1000].find((step) => step * spacing >= 85) ?? 2000;
}

/**
 * Both ends of every chain, and every `step`-th position in the numbering of the whole molecule, so a
 * segment keeps the numbers used in the literature and sequence alignments.
 */
export function marks(l: Layout, numbers: Numbers, step: number): Mark[] {
  const linked = l.nodes.map(() => [] as number[]);
  for (const chain of l.chains)
    for (let i = chain.start; i < chain.end; i++) {
      linked[i].push(i + 1);
      linked[i + 1].push(i);
    }
  for (const link of l.links) {
    linked[link.a].push(link.b);
    linked[link.b].push(link.a);
  }
  const out: Mark[] = [];
  const add = (i: number, text: string, end?: boolean) =>
    out.push({ at: l.nodes[i], ...outward(l, l.nodes[i], linked[i]), text, end });
  for (const chain of l.chains) {
    const first = numbers[chain.start], last = numbers[chain.end];
    // an end that is not position 1 also says which position it is
    add(chain.start, first == null || first === 1 ? "5′" : "5′ " + first, true);
    if (chain.end !== chain.start) add(chain.end, last == null ? "3′" : "3′ " + last, true);
    let previous = -step;
    for (let i = chain.start; i <= chain.end; i++) {
      const number = numbers[i];
      if (number == null || number % step) continue;
      // the ends already carry their numbers; a number right beside one would collide with it
      if (i - chain.start < 4 || chain.end - i < 4 || i - previous < 4) continue;
      previous = i;
      add(i, String(number));
    }
  }
  return out;
}

export type Placed = Mark & { size: number; tx: number; ty: number; anchor: "start" | "middle" | "end" };
type View = { x: number; y: number; s: number; w: number; h: number };

/**
 * Screen positions for the marks in view. Each label takes the side of its base that stays inside the
 * picture, clear of other labels and covering the fewest bases; labels near an edge slide inwards.
 * A number with no free side is left out, an end is always kept.
 */
export function place(labels: Mark[], nodes: Point[], { x, y, s, w, h }: View): Placed[] {
  const screen = (p: Point) => [(p.x - x) * s + w / 2, (p.y - y) * s + h / 2];
  const drawn = nodes.map(screen).filter(([px, py]) => px >= 0 && px <= w && py >= 0 && py <= h);
  const taken: number[][] = [];
  const out: Placed[] = [];
  // ends first, so that numbers give way to them
  for (const mark of [...labels].sort((a, b) => Number(!!b.end) - Number(!!a.end))) {
    const [cx, cy] = screen(mark.at);
    if (cx < 0 || cx > w || cy < 0 || cy > h) continue;
    const size = mark.end ? 12 : 11;
    const width = mark.text.length * size * 0.6;
    const reach = 7.2 * s + 1 + (mark.end ? 6 : 5) + 2;
    const base = Math.atan2(mark.dy, mark.dx);
    let best: { placed: Placed; box: number[]; cost: number } | null = null;
    // the preferred direction first, then turning away from it to either side
    for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
      const angle = base + (turn * Math.PI) / 4;
      const dx = Math.cos(angle),
        dy = Math.sin(angle);
      const anchor = dx > 0.35 ? ("start" as const) : dx < -0.35 ? ("end" as const) : ("middle" as const);
      const shift = anchor === "start" ? 0 : anchor === "end" ? width : width / 2;
      let tx = dx * reach;
      const ty = dy * reach + size * (0.35 + 0.35 * dy);
      // a label centred above or below a base may slide to stay inside the picture
      if (anchor === "middle") tx += Math.max(2, Math.min(w - 2 - width, cx + tx - shift)) - (cx + tx - shift);
      const left = cx + tx - shift;
      const box = [left, cy + ty - size * 0.8, left + width, cy + ty + size * 0.2];
      if (box[0] < 2 || box[2] > w - 2 || box[1] < 2 || box[3] > h - 2) continue;
      if (taken.some((o) => box[0] <= o[2] + 2 && box[2] >= o[0] - 2 && box[1] <= o[3] + 1 && box[3] >= o[1] - 1))
        continue;
      let cost = Math.abs(turn) * 0.1;
      for (const [px, py] of drawn)
        if (px > box[0] - 2 && px < box[2] + 2 && py > box[1] - 2 && py < box[3] + 2) cost++;
      if (!best || cost < best.cost) best = { placed: { ...mark, dx, dy, size, tx, ty, anchor }, box, cost };
      if (cost === 0) break;
    }
    if (best) {
      taken.push(best.box);
      out.push(best.placed);
    } else if (mark.end) {
      const anchor = mark.dx > 0.35 ? "start" : mark.dx < -0.35 ? "end" : "middle";
      out.push({ ...mark, size, tx: mark.dx * reach, ty: mark.dy * reach + size * (0.35 + 0.35 * mark.dy), anchor });
    }
  }
  return out;
}
