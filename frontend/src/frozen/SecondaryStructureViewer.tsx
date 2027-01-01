import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useComparison, fateLabel } from "./rna/comparison";
import { arcD, fateRuns } from "./rna/geometry";
import { marks, numberStep, place, type Numbers } from "./rna/annotations";
import type { Layout, Point } from "./rna/types";
import { useSharedScale } from "./rna/sharedScale";
type Camera = { x: number; y: number; s: number };
const colors = ["#4f46e5", "#0f766e", "#8b5cf6", "#b45309", "#475569"];
const pos = (n: Point) => n.x.toFixed(2) + " " + n.y.toFixed(2);
const letters: Record<string, string> = {
  G: "#d6e8fa",
  A: "#ffebbd",
  C: "#ccefe1",
  U: "#ffdad8",
};
function frame(
  l: Layout,
  w: number,
  h: number,
  main: Point[],
  expanded: Point[],
) {
  const box = (pts: Point[]) => {
    const xs = pts.map((p) => p.x),
      ys = pts.map((p) => p.y);
    const { x0, x1, y0, y1 } = pts.length
      ? {
          x0: Math.min(...xs),
          x1: Math.max(...xs),
          y0: Math.min(...ys),
          y1: Math.max(...ys),
        }
      : l.bbox;
    const pad = pts.length ? 48 : 64,
      min = pts.length ? 75 : 0;
    const s = Math.min(
      pts.length ? 3.4 : 2.1,
      (0.94 * w) / (Math.max(min, x1 - x0) + pad),
      (0.94 * h) / (Math.max(min, y1 - y0) + pad),
    );
    return { s, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  };
  if (!main.length) return box([]);
  const full = box(expanded);
  if (full.s >= 1.75) return full;
  const own = box(main);
  // Preserve every target even when partners span different wrapped rows.
  if (full.s > own.s * 0.5) own.s = Math.max(full.s, Math.min(1.75, own.s));
  return own;
}
function Diagram({ n, l }: { n: number; l: Layout }) {
  const {
    maps,
    visible,
    focus,
    hover,
    setHover,
    select,
    clear,
    expanded,
    reset,
    filter,
  } = useComparison();
  const m = maps[n];
  const host = useRef<HTMLDivElement>(null);
  const [{ w, h }, resize] = useState({ w: 520, h: 420 });
  const [manual, move] = useState<Camera | null>(null);
  const drag = useRef<{
    x: number;
    y: number;
    c: Camera;
    moved: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      resize({ w: e.contentRect.width, h: e.contentRect.height }),
    );
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => move(null), [focus, reset, w, h]);
  const scene = useMemo(() => {
    const cuts = new Set(
      [...l.cuts, ...(l.gaps ?? [])].map((a) => a.join("/")),
    );
    const paths = l.chains.map((ch) =>
      l.nodes
        .slice(ch.start, ch.end + 1)
        .map(
          (p) =>
            (p.i === ch.start || cuts.has(p.i - 1 + "/" + p.i) ? "M" : "L") +
            pos(p),
        )
        .join(""),
    );
    const links = l.links.map((e) => {
      const a = l.nodes[e.a],
        b = l.nodes[e.b];
      return {
        e,
        d: e.arc ? arcD(l, e, a, b) : "M" + pos(a) + "L" + pos(b),
        a: m.ids[a.src],
        b: m.ids[b.src],
      };
    });
    const bands = fateRuns(
      l,
      m.ids.map((k) => visible.get(k)),
      { switch: true, reclass: true, gain: n === 1, loss: n === 0 },
    );
    const roles = [
      ...new Set(
        maps.flatMap((item) =>
          (item.s.residues ?? []).map((r) => r.chain_role),
        ),
      ),
    ].sort();
    const ink = l.chains.map(
      (ch) => colors[Math.max(0, roles.indexOf(ch.role)) % colors.length],
    );
    return { paths, links, bands, ink };
  }, [l, m, maps, n, visible]);
  const locked = useMemo(() => {
    const keys = new Set(focus?.keys);
    const primary = l.nodes.filter((p) => keys.has(m.ids[p.src]));

    const partners = new Set(
      primary.flatMap((p) => m.partners[p.src].map((q) => q.id)),
    );
    const extra = l.nodes.filter(
      (p) => partners.has(m.ids[p.src]) || expanded.has(m.ids[p.src]),
    );
    return { keys, partners, primary, extra };
  }, [l, focus, m, expanded]);
  const location = frame(l, w, h, locked.primary, locked.extra);
  // At opposite ends of a long RNA, keep one selected end readable and
  // offer a separate all-sites fit. Single contiguous intervals stay whole.
  const anchor = locked.primary.find((p) => m.ids[p.src] === focus?.keys[0]);
  const separate = anchor && location.s < 0.55 && focus?.pair != null;
  const shared = useSharedScale();
  const whole = frame(l, w, h, [], []);
  // The height that shows the whole drawing at this width, with the same margins as frame().
  const want = Math.ceil(
    ((l.bbox.y1 - l.bbox.y0 + 64) * Math.min(2.1, (0.94 * w) / (l.bbox.x1 - l.bbox.x0 + 64))) / 0.94,
  );
  useLayoutEffect(() => shared.report(n, whole.s, location.s, want), [n, whole.s, location.s, want]);
  const camera =
    manual ??
    (separate
      ? frame(l, w, h, [anchor], locked.extra)
      : { ...location, s: Math.min(location.s, shared.view) });
  const { x, y, s } = camera;
  const inView = (p: Point) =>
    Math.abs(p.x - x) * s < w / 2 + 10 && Math.abs(p.y - y) * s < h / 2 + 10;
  const outside = locked.extra.filter((p) => !inView(p)).length;
  const near =
    hover && m.index.has(hover)
      ? m.partners[m.index.get(hover)!].map((p) => p.id)
      : [];
  const zoom = (factor: number, dx = 0, dy = 0) => {
    const scale = Math.min(
      6,
      Math.max(frame(l, w, h, [], []).s * 0.6, s * factor),
    );
    move({
      s: scale,
      x: x + dx * (1 / s - 1 / scale),
      y: y + dy * (1 / s - 1 / scale),
    });
  };
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    const el = host.current!;
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomRef.current(
        Math.exp(-e.deltaY * 0.007),
        e.clientX - r.left - r.width / 2,
        e.clientY - r.top - r.height / 2,
      );
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  function hit(target: EventTarget) {
    const g = (target as Element).closest("[data-base]");
    return g ? m.ids[Number(g.getAttribute("data-base"))] : "";
  }
  const sparse = l.nodes.length > 1600 && s < 0.32;
  // position numbers get denser as the picture is zoomed in
  const numbers: Numbers = useMemo(() => l.nodes.map((p) => m.s.residues[p.src].ref_pos), [l, m]);
  const step = numberStep(l, s);
  const labels = useMemo(() => marks(l, numbers, step), [l, numbers, step]);
  return (
    <>
      {m.ids.length > 1600 && (
        <div className="long-track">
          <span>Full sequence · {m.ids.length.toLocaleString("en-US")} nt</span>
          <div>
            {m.ids.map(
              (id, i) =>
                visible.has(id) && (
                  <i
                    key={i}
                    className={"f-" + visible.get(id)}
                    style={{ left: (100 * i) / m.ids.length + "%" }}
                  />
                ),
            )}
            <input
              aria-label={"Navigate " + m.s.state_id}
              type="range"
              min={1}
              max={m.ids.length}
              value={(m.index.get(focus?.keys[0] ?? "") ?? 0) + 1}
              onChange={(e) =>
                select({ keys: [m.ids[Number(e.target.value) - 1]] })
              }
            />
          </div>
        </div>
      )}
      <div
        className="rna-canvas"
        ref={host}
        style={shared.height ? ({ "--want": shared.height + "px" } as React.CSSProperties) : undefined}
      >
        <svg
          // a group, not an image: the bases inside can be pointed at
          role="group"
          aria-label={m.s.state_id + " secondary structure. Use Position and Go, or the sequence view, to pick a base by keyboard."}
          data-mode={l.mode}
          data-scale={s}
          viewBox={[x - w / 2 / s, y - h / 2 / s, w / s, h / s].join(" ")}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            drag.current = {
              x: e.clientX,
              y: e.clientY,
              c: camera,
              moved: false,
            };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) {
              setHover(hit(e.target));
              return;
            }
            const dx = e.clientX - d.x,
              dy = e.clientY - d.y;
            if (!d.moved && Math.hypot(dx, dy) < 4) return;
            d.moved = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            move({ ...d.c, x: d.c.x - dx / d.c.s, y: d.c.y - dy / d.c.s });
          }}
          onPointerCancel={() => (drag.current = null)}
          onPointerLeave={() => {
            setHover("");
            if (!drag.current?.moved) drag.current = null;
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (!d || d.moved) return;
            const k = hit(e.target);
            if (k) select({ keys: [k] });
            else clear();
          }}
        >
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {scene.bands.map((b, i) => (
              <path
                key={i}
                data-sites={b.idx.length}
                className={"band f-" + b.f}
                d={b.d}
                strokeWidth={Math.max(17, 6.5 / s)}
              />
            ))}
            {scene.links.map(({ e, a, b, d }, i) => {
              const active =
                locked.keys.has(a) ||
                locked.keys.has(b) ||
                hover === a ||
                hover === b;
              return (
                <path
                  key={i}
                  d={d}
                  className={
                    "bond " +
                    e.tier +
                    (e.pk ? " pk" : "") +
                    (active ? " active" : "")
                  }
                  opacity={
                    active
                      ? 1
                      : filter !== "all" && e.tier !== filter
                        ? 0.14
                        : locked.primary.length
                          ? 0.32
                          : 0.78
                  }
                  strokeWidth={Math.max(
                    active ? 1.7 : 1,
                    (active ? 1.6 : 0.65) / s,
                  )}
                />
              );
            })}
            {scene.paths.map((d, i) => (
              <path
                key={i}
                d={d}
                stroke={scene.ink[i]}
                strokeWidth={Math.max(1.55, 1.2 / s)}
                opacity=".85"
              />
            ))}
            {(l.gaps ?? []).map(([a, b], i) => (
              <path
                key={i}
                d={"M" + pos(l.nodes[a]) + "L" + pos(l.nodes[b])}
                stroke="#9caea9"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
            ))}
          </g>
          {l.nodes.map((p) => {
            const id = m.ids[p.src],
              active = locked.keys.has(id),
              partner = !active && locked.partners.has(id),
              hot = hover === id;
            if (
              (!inView(p) && !active) ||
              (sparse && !active && !partner && !hot && !visible.has(id))
            )
              return null;
            const radius = s < 0.47 ? 3.6 : 5.65;
            return (
              <g
                key={p.src}
                data-base={p.src}
                data-key={id}
                transform={"translate(" + pos(p) + ")"}
                className={
                  "nt" +
                  (active ? " focus-base" : partner ? " partner-base" : "") +
                  (hot ? " hovered" : "")
                }
              >
                <circle r="7.3" fill="transparent" />
                {(active || partner || hot || near.includes(id)) && (
                  <circle
                    className="halo"
                    stroke={hot ? "#008b83" : active ? "#003e3c" : "#425d79"}
                    fill="none"
                    strokeWidth={Math.max(1.25, 1.5 / s)}
                    strokeDasharray={!active && !hot ? "2 1.5" : undefined}
                    r={Math.max(6.9, 3 / s)}
                  />
                )}
                <circle
                  className="node"
                  r={radius}
                  fill={active ? "#ffe275" : letters[p.nt] || "#ecf0ed"}
                  stroke={scene.ink[p.c]}
                  strokeWidth=".72"
                />
                {s > 0.76 && (
                  <text y=".34em" textAnchor="middle">
                    {p.nt}
                  </text>
                )}
              </g>
            );
          })}
          <g className="marks" aria-hidden="true">
            {place(labels, l.nodes, { x, y, s, w, h }).map((mark, i) => {
              // the offsets and sizes are in screen pixels, so the text reads the same at any zoom
              const from = 7.2 + 1 / s,
                to = from + (mark.end ? 6 : 5) / s;
              return (
                <g key={i} transform={"translate(" + pos(mark.at) + ")"} className={mark.end ? "mark-end" : "mark-number"}>
                  <line
                    x1={mark.dx * from}
                    y1={mark.dy * from}
                    x2={mark.dx * to}
                    y2={mark.dy * to}
                    strokeWidth={1 / s}
                  />
                  <text
                    x={mark.tx / s}
                    y={mark.ty / s}
                    textAnchor={mark.anchor}
                    style={{ fontSize: mark.size / s, strokeWidth: 3 / s }}
                  >
                    {mark.text}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
        <div className="zoom-tools">
          <button aria-label="Zoom out" onClick={() => zoom(0.76)}>
            −
          </button>
          <button
            aria-label="Fit this state"
            onClick={() => move({ ...whole, s: Math.min(whole.s, shared.whole) })}
          >
            Fit
          </button>
          <button aria-label="Zoom in" onClick={() => zoom(1.32)}>
            +
          </button>
        </div>
        {outside > 0 && (
          <button
            className="fit-all"
            onClick={() => move(frame(l, w, h, locked.extra, locked.extra))}
          >
            Include {outside} off-screen {outside === 1 ? "site" : "sites"}
          </button>
        )}
      </div>
      <div className="chain-legend">
        {l.chains.map((ch, i) => (
          <span key={i} style={{ color: scene.ink[i] }}>
            ● {ch.role}
          </span>
        ))}
        <span className="legend-pair">Base pair</span>
        {l.links.some((p) => p.pk) && <span className="legend-pair knot">Pseudoknot</span>}
      </div>
    </>
  );
}
export function SecondaryStructureViewer({ n }: { n: number }) {
  const { maps, focus, hover, select, comparison, fate } = useComparison();
  const m = maps[n],
    s = m.s;
  const [l, set] = useState<Layout | null>(),
    [jump, setJump] = useState("");
  useEffect(() => {
    const worker = new Worker(
      new URL("./rna/layout.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.onmessage = (e) => {
      set(e.data);
      worker.terminate();
    };
    worker.onerror = () => {
      set(null);
      worker.terminate();
    };
    worker.postMessage({ residues: s.residues, pairs: s.pairs, dbn: s.dbn });
    return () => worker.terminate();
  }, [s]);
  const k = hover || focus?.keys[0] || "",
    i = m.index.get(k),
    r = i == null ? null : s.residues[i];
  const selected = i != null && r;
  // positions are the reference numbers of the whole molecule, also while a segment is shown
  const numbered = s.residues.flatMap((p) => (p.ref_pos == null ? [] : [p.ref_pos]));
  const first = numbered.length ? Math.min(...numbered) : 1,
    last = numbered.length ? Math.max(...numbered) : s.n_nts;
  return (
    <div className="structure-panel">
      <div className="residue-bar">
        <span>
          {selected ? (
            <>
              <b>
                {r.parent_base}
                {r.ref_pos ?? ""}
              </b>{" "}
              · chain {r.chain_id} ·{" "}
              {r.ref_pos == null ? "unmapped, residue " + (i + 1) + " of this view" : r.chain_role}
              {r.comparison_excluded && " · Excluded from comparison"}
              {fate.has(k)
                ? " · " + fateLabel(fate.get(k)!, comparison?.unordered)
                : ""}
            </>
          ) : k ? (
            "No unique match"
          ) : (
            "Positions " + first + "–" + last
          )}
        </span>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const keys = m.ids.filter((_, k) => s.residues[k].ref_pos === Number(jump));
            if (keys.length) {
              select({ keys });
              setJump("");
              return;
            }
            // a gap in a segment can hold a position inside the range: say so instead of doing nothing
            const field = e.currentTarget.querySelector("input")!;
            field.setCustomValidity("Position " + jump + " is not in this view");
            field.reportValidity();
          }}
        >
          <input
            type="number"
            aria-label={"Position in " + s.state_id}
            placeholder="Position"
            min={first}
            max={last}
            required
            value={jump}
            onChange={(e) => {
              e.target.setCustomValidity("");
              setJump(e.target.value);
            }}
          />
          <button>Go</button>
        </form>
      </div>
      <div className="partner-info">
        {selected ? (
          m.partners[i].length ? (
            <>
              Pairs with{" "}
              {m.partners[i].map(({ id }, j) => {
                const ix = m.index.get(id)!,
                  p = s.residues[ix];
                return (
                  <button key={j} onClick={() => select({ keys: [id] })}>
                    {p.ref_pos == null
                      ? "#" + (ix + 1)
                      : p.chain_role + ":" + p.ref_pos}
                  </button>
                );
              })}
            </>
          ) : (
            "No reported partner"
          )
        ) : null}
      </div>
      {l ? (
        <Diagram n={n} l={l} />
      ) : l === null ? (
        <p className="diagram-warning">
          Unable to resolve every pair. See the reported annotations below.
        </p>
      ) : (
        <div className="rna-canvas loading">Drawing structure…</div>
      )}
    </div>
  );
}
