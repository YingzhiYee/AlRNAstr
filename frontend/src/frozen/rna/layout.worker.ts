import "./rna2d.js";
import "./layout.js";
import { knotted, pairKey } from "./knots";
import type { StateDisplay } from "../api";
import type { Layout } from "./types";
const engine = (
  globalThis as unknown as { RNA5L: { build: (s: unknown) => Layout } }
).RNA5L;
self.onmessage = ({ data }: MessageEvent<StateDisplay>) => {
  try {
    // Only the rendering library uses its historical style names.
    const l = engine.build({
      ...data,
      pairs: data.pairs.map((p) => ({
        ...p,
        tier: p.is_normal ? "formal" : "extended",
      })),
    });
    // Two intervals of one chain can be separated by thousands of omitted bases.
    // Preserve chain identity but never draw a backbone across that omission.
    if (l.ok) {
      const cuts = new Set([...l.cuts, ...l.gaps].map((x) => x.join("/")));
      for (let i = 1; i < l.nodes.length; i++) {
        const a = l.nodes[i - 1],
          b = l.nodes[i];
        if (
          a.c === b.c &&
          data.residues[b.src].ref_pos !== data.residues[a.src].ref_pos + 1 &&
          !cuts.has(i - 1 + "/" + i)
        )
          l.cuts.push([i - 1, i]);
      }
    }
    if (
      !l.ok ||
      l.nodes.length !== data.residues.length ||
      l.links.length !== data.pairs?.length ||
      l.nodes.some((p) => !Number.isFinite(p.x + p.y))
    )
      throw Error("Incomplete coordinates");
    // which lines are dashed is a display rule; it does not move any residue
    const dashed = knotted(data.pairs, data.dbn);
    for (const link of l.links)
      link.pk = link.tier === "formal" && dashed.has(pairKey(l.nodes[link.a].src, l.nodes[link.b].src));
    self.postMessage(l);
  } catch {
    self.postMessage(null);
  }
};
