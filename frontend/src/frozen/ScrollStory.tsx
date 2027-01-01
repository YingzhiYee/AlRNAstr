import { useEffect, useMemo, useRef, useState } from "react";
import { fetchRecord, type Detail } from "./api";
import { buildMorph, reducedMotion, type Morph } from "./rna/morph";
import { label, sourceName } from "./text";
import "./scrollStory.css";

/** The record the story is told with. Every number and sentence below is read from it. */
const RECORD = "TRS000131";

type Dot = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
type Rung = { i: number; j: number; knotA: boolean; knotB: boolean; fate: "kept" | "lost" | "gained"; order: number };
type Scene = {
  detail: Detail;
  morph: Morph;
  rungs: Rung[];
  changed: Set<number>;
  /** residues of the largest group of pairs that break: where the camera goes */
  site: number[];
  /** every new pair uses a base that an old pair has just let go */
  reused: boolean;
};

/** Base letters as strokes: text would be laid out again at every zoom step and drops frames. */
const GLYPHS: Record<string, string> = {
  A: "M-1.4 1.7L0-1.7L1.4 1.7M-.85.55H.85",
  C: "M1.3-1.05C1-1.5.6-1.7.1-1.7C-.8-1.7-1.35-.95-1.35 0S-.8 1.7.1 1.7C.6 1.7 1 1.5 1.3 1.05",
  G: "M1.3-1.05C1-1.5.6-1.7.1-1.7C-.8-1.7-1.35-.95-1.35 0S-.8 1.7.1 1.7C.7 1.7 1.1 1.55 1.4 1.25V.2H.3",
  U: "M-1.3-1.7V.45C-1.3 1.25-.75 1.7 0 1.7S1.3 1.25 1.3.45V-1.7",
  other: "M-1.2 1.7V-1.7L1.2 1.7V-1.7",
};
const A = [125, 211, 252];
const B = [216, 180, 254];
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const span = (p: number, from: number, to: number) => clamp((p - from) / (to - from));
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const tint = (t: number) => `rgb(${A.map((v, i) => Math.round(lerp(v, B[i], t))).join(",")})`;

/** Scroll positions (0 to 1) where each caption takes over, and where a chapter button lands. */
const CHAPTERS = [
  { name: "State A", from: 0, at: 0 },
  { name: "What changes", from: 0.16, at: 0.32 },
  { name: "Consequence", from: 0.62, at: 0.74 },
  { name: "Evidence", from: 0.82, at: 0.96 },
];

function prepare(detail: Detail, morph: Morph): Scene {
  const key = (p: [number, number, boolean]) => p[0] + ":" + p[1];
  const [a, b] = morph.pairs;
  const inA = new Set(a.map(key));
  const inB = new Map(b.map((p) => [key(p), p[2]]));
  const rungs: Rung[] = [
    ...a.map(([i, j, knot]): Rung => {
      const later = inB.get(i + ":" + j);
      return { i, j, knotA: knot, knotB: later ?? knot, fate: later === undefined ? "lost" : "kept", order: 0 };
    }),
    ...b
      .filter((p) => !inA.has(key(p)))
      .map(([i, j, knot]): Rung => ({ i, j, knotA: knot, knotB: knot, fate: "gained", order: 0 })),
  ];
  for (const fate of ["lost", "gained"] as const) {
    const group = rungs.filter((r) => r.fate === fate).sort((x, y) => x.i - y.i);
    group.forEach((r, n) => (r.order = group.length > 1 ? n / (group.length - 1) : 0));
  }
  const lost = rungs.filter((r) => r.fate === "lost");
  const gained = rungs.filter((r) => r.fate === "gained");
  const changed = new Set([...lost, ...gained].flatMap((r) => [r.i, r.j]));
  // Nested or neighbouring pairs that break form one group; the largest group gets the close-up.
  const groups: { lo: number; hi: number; pairs: Rung[] }[] = [];
  for (const r of [...(lost.length ? lost : gained)].sort((x, y) => x.i - y.i)) {
    const last = groups[groups.length - 1];
    if (last && r.i <= last.hi) {
      last.hi = Math.max(last.hi, r.j);
      last.pairs.push(r);
    } else groups.push({ lo: r.i, hi: r.j, pairs: [r] });
  }
  const best = groups.sort((x, y) => y.pairs.length - x.pairs.length)[0];
  const site = best ? best.pairs.flatMap((r) => [r.i, r.j]) : morph.bases.map((_, i) => i);
  const freed = new Set(lost.flatMap((r) => [r.i, r.j]));
  const reused = gained.length > 0 && gained.every((r) => freed.has(r.i) || freed.has(r.j));
  return { detail, morph, rungs, changed, site, reused };
}

function bounds(points: Dot[], pad: number): Box {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    x0: Math.min(...xs) - pad,
    y0: Math.min(...ys) - pad,
    x1: Math.max(...xs) + pad,
    y1: Math.max(...ys) + pad,
  };
}

/** A smooth line through the residues; it breaks where the chain breaks. */
function ribbon(points: Dot[], cuts: Set<number>) {
  let d = "";
  points.forEach((p, i) => {
    if (!i || cuts.has(i)) {
      d += `M${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
      return;
    }
    const from = points[i - 1];
    const before = i > 1 && !cuts.has(i - 1) ? points[i - 2] : from;
    const after = i + 1 < points.length && !cuts.has(i + 1) ? points[i + 1] : p;
    d += `C${(from.x + (p.x - before.x) / 6).toFixed(2)} ${(from.y + (p.y - before.y) / 6).toFixed(2)} ${(p.x - (after.x - from.x) / 6).toFixed(2)} ${(p.y - (after.y - from.y) / 6).toFixed(2)} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
  });
  return d;
}

/** Positions for one moment of the transition. Pairs let go first, then the chain relaxes. */
function positions(frames: Dot[][], mix: number) {
  const t = ease(span(mix, 0.15, 1));
  return frames[0].map((p, i) => ({ x: lerp(p.x, frames[1][i].x, t), y: lerp(p.y, frames[1][i].y, t) }));
}

function Molecule({
  scene,
  points,
  mix,
  halo,
  pixels,
}: {
  scene: Scene;
  points: Dot[];
  mix: number;
  halo: number;
  pixels: number;
}) {
  const { morph, rungs, changed } = scene;
  const line = ribbon(points, morph.cuts);
  const letters = span(pixels * 4.8, 7, 10);
  const last = points.length - 1;
  return (
    <>
      {halo > 0 && (
        <g opacity={halo}>
          {[...changed].map((i) => (
            <circle key={i} className="story-halo" cx={points[i].x} cy={points[i].y} r="8" fill={tint(mix)} />
          ))}
        </g>
      )}
      <path className="story-ribbon-glow" d={line} />
      <path className="story-ribbon" d={line} />
      {rungs.map((r) => {
        const from = points[r.i];
        const to = points[r.j];
        // how much of the pair is there: 1 is whole, 0 has let go
        const held =
          r.fate === "kept"
            ? 1
            : r.fate === "lost"
              ? 1 - ease(span(mix, r.order * 0.3, r.order * 0.3 + 0.28))
              : ease(span(mix, 0.58 + r.order * 0.2, 0.8 + r.order * 0.2));
        if (held <= 0.001) return null;
        // long-range pairs bow a little so they do not slice through the drawing
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const length = Math.hypot(dx, dy) || 1;
        const bow = Math.min(34, Math.max(0, length - 45) * 0.2) / length;
        const d = `M${from.x.toFixed(2)} ${from.y.toFixed(2)}Q${((from.x + to.x) / 2 - dy * bow).toFixed(2)} ${((from.y + to.y) / 2 + dx * bow).toFixed(2)} ${to.x.toFixed(2)} ${to.y.toFixed(2)}`;
        const knot = mix < 0.5 ? r.knotA : r.knotB;
        const whole = held >= 0.999;
        return (
          <path
            key={r.fate + r.i + ":" + r.j}
            className={"story-rung is-" + r.fate + (knot && whole ? " is-knot" : "")}
            stroke={r.fate === "kept" ? "#eeedff" : tint(r.fate === "lost" ? 0 : 1)}
            d={d}
            opacity={whole ? undefined : 0.35 + 0.65 * held}
            // a pair lets go from the middle, and closes from both ends
            pathLength={whole ? undefined : 1}
            strokeDasharray={whole ? undefined : `${held / 2} ${1 - held} ${held / 2}`}
          />
        );
      })}
      {points.map((p, i) => (
        <g key={i} transform={`translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`}>
          <circle className="story-base" r="4.5" fill={changed.has(i) ? tint(mix) : "#d9d8f7"} />
          {letters > 0 && <path className="story-letter" d={GLYPHS[morph.bases[i]] || GLYPHS.other} opacity={letters} />}
        </g>
      ))}
      {([["5′", 0, 1], ["3′", last, last - 1]] as const).map(([name, end, next]) => {
        const dx = points[end].x - points[next].x;
        const dy = points[end].y - points[next].y;
        const size = Math.hypot(dx, dy) || 1;
        return (
          <text key={name} className="story-end" x={points[end].x + (dx / size) * 12} y={points[end].y + (dy / size) * 12 + 2.5}>
            {name}
          </text>
        );
      })}
    </>
  );
}

function facts(detail: Detail) {
  const [a, b] = detail.states;
  const assays = [...new Set(detail.evidence.map((e) => e.ev_type))].map((v) => label(v).replace(/\bfret\b/i, "FRET"));
  const sources = [...new Set(detail.states.map((s) => sourceName(s.structure_source)))];
  const fc = detail.function_change;
  const status =
    detail.fc_status === "tested" ? "Function tested" : detail.fc_status === "inferred_only" ? "Function inferred" : "Function not tested";
  return { a, b, assays, sources, fc, status };
}

function Captions({
  scene,
  active,
  open,
  atlas,
}: {
  scene: Scene;
  active: number | null;
  open: (id: string) => void;
  atlas: () => void;
}) {
  const { detail, reused } = scene;
  const { a, b, assays, sources, fc, status } = facts(detail);
  const tested = detail.fc_status !== "not_tested";
  const cls = (n: number) => "story-card" + (active === null || active === n ? " on" : "");
  return (
    <div className="story-cards">
      <article className={cls(0)}>
        <p className="story-eyebrow">{label(detail.trigger_type)} switches this RNA</p>
        <h3>{detail.name}</h3>
        <p>
          {detail.sequence_length} nt. In State A it holds <b className="is-a">{a.n_normal_pairs} base pairs</b>.
        </p>
        {tested && fc.state_a && <p className="story-state is-a">State A · {fc.state_a}</p>}
      </article>
      <article className={cls(1)}>
        <p className="story-eyebrow">What changes</p>
        <h3>
          {detail.n_lost} pairs break{detail.n_gained ? `, ${detail.n_gained} form` : ""}
        </h3>
        <p>
          {detail.n_shared} pairs are found in both states{detail.n_gained ? "." : " and State B adds none."}
          {reused && " Each new pair uses a base that an old pair has let go."}
        </p>
        <p className="story-key">
          <span className="is-lost">A only</span>
          {detail.n_gained > 0 && <span className="is-gained">B only</span>}
          <span className="is-kept">In both</span>
          {scene.rungs.some((r) => r.knotA || r.knotB) && <span className="is-pseudoknot">Pseudoknot</span>}
        </p>
      </article>
      <article className={cls(2)}>
        <p className="story-eyebrow">Functional consequence</p>
        <h3>{tested ? fc.state_b : "Not tested"}</h3>
        {tested && fc.summary && <p>{fc.summary.replace(/\.$/, "")}.</p>}
        {tested && (
          <p className="story-state is-b">
            State B · {b.n_normal_pairs} base pairs
          </p>
        )}
      </article>
      <article className={cls(3)}>
        <p className="story-eyebrow">Evidence status</p>
        <h3>{status}</h3>
        <dl>
          <div>
            <dt>Structures</dt>
            <dd>{sources.join(", ")}</dd>
          </div>
          <div>
            <dt>Evidence</dt>
            <dd className="story-list">{assays.join(", ")}</dd>
          </div>
          <div>
            <dt>Citations</dt>
            <dd>{detail.citations.length}</dd>
          </div>
        </dl>
        <div className="story-actions">
          <button type="button" className="story-open" onClick={() => open(detail.record_id)}>
            Open {detail.record_id} <span aria-hidden="true">→</span>
          </button>
          <button type="button" className="story-more" onClick={atlas}>
            Open the Atlas
          </button>
        </div>
      </article>
    </div>
  );
}

const NOTE = "Drawing computed from recorded pairs. Frames between A and B, and the order of change, are an illustration.";

type Props = { open: (id: string) => void; atlas: () => void };

function useStill() {
  const query = "(prefers-reduced-motion: reduce), (max-height: 540px)";
  const [still, setStill] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const change = () => setStill(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  return still || reducedMotion();
}

/** For reduced motion and very short screens: both states at once, all four captions, no pinning. */
function StillStory({ scene, open, atlas }: Props & { scene: Scene }) {
  return (
    <div className="story-still">
      <div className="story-pair">
        {[0, 1].map((side) => {
          const points = scene.morph.frames[side];
          const box = bounds(points, 18);
          return (
            <figure key={side}>
              <svg
                viewBox={`${box.x0} ${box.y0} ${box.x1 - box.x0} ${box.y1 - box.y0}`}
                role="img"
                aria-label={`${scene.detail.name}, State ${side ? "B" : "A"} secondary structure`}
              >
                <Molecule scene={scene} points={points} mix={side} halo={1} pixels={2} />
              </svg>
              <figcaption className={side ? "is-b" : "is-a"}>State {side ? "B" : "A"}</figcaption>
            </figure>
          );
        })}
      </div>
      <Captions scene={scene} active={null} open={open} atlas={atlas} />
      <p className="story-note">Drawings computed from recorded pairs.</p>
    </div>
  );
}

/**
 * Page scroll drives a camera into one recorded transition: the whole molecule, a push into the part
 * that changes while State A turns into State B, then back out to the evidence and the record.
 * The page scrolls natively; the stage is only pinned with position: sticky.
 */
export function ScrollStory({ open, atlas }: Props) {
  const [scene, setScene] = useState<Scene | null>(null);
  const [failed, setFailed] = useState(false);
  const [near, setNear] = useState(false);
  const [progress, setProgress] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const still = useStill();
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "700px 0px" });
    observer.observe(section.current!);
    return () => observer.disconnect();
  }, [failed]);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    const load = () =>
      fetchRecord(RECORD, 0).then(async (detail) => prepare(detail, await buildMorph(detail.states, true)));
    // one retry before the section is left out: a single failed request or worker should not remove it
    load()
      .catch(load)
      .then((s) => !cancelled && setScene(s))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [near]);

  useEffect(() => {
    if (still || failed) return;
    const root = section.current!;
    const box = stage.current!;
    const header = document.querySelector<HTMLElement>(".site-header");
    let frame = 0;
    let top = 0;
    const read = () => {
      frame = 0;
      const rect = root.getBoundingClientRect();
      const travel = rect.height - box.offsetHeight;
      setProgress(Math.round(clamp((top - rect.top) / Math.max(1, travel)) * 2000) / 2000);
    };
    const scrolled = () => {
      frame ||= requestAnimationFrame(read);
    };
    const measure = () => {
      top = header && getComputedStyle(header).position === "sticky" ? header.offsetHeight : 0;
      root.style.setProperty("--story-top", top + "px");
      setSize({ w: box.clientWidth, h: box.clientHeight });
      scrolled();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (header) observer.observe(header);
    window.addEventListener("scroll", scrolled, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", scrolled);
      cancelAnimationFrame(frame);
    };
  }, [still, failed]);

  // the same test as the stylesheet, so the drawing and the caption card agree
  const narrow = window.matchMedia("(max-width: 759px)").matches;
  const tall = size.h > size.w * 1.05;

  // On a tall screen the drawing is turned a quarter so it fills the height (turned, never mirrored).
  const frames = useMemo(
    () => scene && (tall ? scene.morph.frames.map((f) => f.map((p) => ({ x: -p.y, y: p.x }))) : scene.morph.frames),
    [scene, tall],
  );

  function goTo(p: number) {
    const root = section.current!;
    const rect = root.getBoundingClientRect();
    const top = parseFloat(root.style.getPropertyValue("--story-top")) || 0;
    window.scrollTo({ top: window.scrollY + rect.top - top + p * (rect.height - stage.current!.offsetHeight), behavior: "smooth" });
  }
  function skip() {
    const root = section.current!;
    const top = parseFloat(root.style.getPropertyValue("--story-top")) || 0;
    window.scrollTo({ top: window.scrollY + root.getBoundingClientRect().bottom - top, behavior: "smooth" });
  }

  if (failed) return null;

  const chapter = CHAPTERS.reduce((found, c, n) => (progress >= c.from ? n : found), 0);
  const mix = span(progress, 0.34, 0.66);
  // in on the pairs about to break, then back out as the freed bases find new partners
  const close = ease(span(progress, 0.08, 0.3)) * (1 - ease(span(progress, 0.46, 0.66)));

  let view = null;
  if (scene && frames && size.w) {
    const points = positions(frames, mix);
    // the part of the stage that no caption or control covers
    const gutter = Math.max(24, (size.w - 1340) / 2);
    const free = narrow
      ? { x: 14, y: 58, w: size.w - 28, h: size.h - 58 - 300 }
      : { x: gutter + 376, y: 70, w: size.w - 2 * gutter - 382, h: size.h - 130 };
    const fit = (box: Box) => ({
      k: Math.min(free.w / (box.x1 - box.x0), free.h / (box.y1 - box.y0)),
      x: (box.x0 + box.x1) / 2,
      y: (box.y0 + box.y1) / 2,
    });
    const whole = fit(bounds(points, 17));
    const part = fit(bounds(scene.site.map((i) => points[i]), 14));
    const near = Math.max(whole.k, Math.min(part.k, whole.k * 3.2));
    // zoom evenly to the eye: scale moves geometrically, the centre follows the scale
    const k = whole.k * (near / whole.k) ** close;
    const along = near / whole.k > 1.001 ? (1 - whole.k / k) / (1 - whole.k / near) : close;
    const cx = lerp(whole.x, part.x, along);
    const cy = lerp(whole.y, part.y, along);
    const tx = free.x + free.w / 2 - cx * k;
    const ty = free.y + free.h / 2 - cy * k;
    view = { points, k, tx, ty, free, zoom: k / whole.k };
  }

  let map = null;
  if (view) {
    const all = bounds(view.points, 10);
    const { k, tx, ty, free } = view;
    map = (
      <svg
        className="story-map"
        viewBox={`${all.x0} ${all.y0} ${all.x1 - all.x0} ${all.y1 - all.y0}`}
        style={{ opacity: span(view.zoom, 1.15, 1.5) }}
        aria-hidden="true"
      >
        <path d={ribbon(view.points, scene!.morph.cuts)} />
        <rect x={(free.x - tx) / k} y={(free.y - ty) / k} width={free.w / k} height={free.h / k} rx={4} />
      </svg>
    );
  }

  return (
    <section
      className={"story" + (still ? " is-still" : "")}
      ref={section}
      aria-labelledby="story-title"
    >
      <div className="story-stage" ref={stage}>
        <div className="story-head">
          <h2 id="story-title">One transition, up close</h2>
          {!still && (
            <>
              <p className="story-states" aria-hidden="true" style={{ "--mix": mix } as React.CSSProperties}>
                <span className={"is-a" + (mix < 0.5 ? " on" : "")}>State A</span>
                <i />
                <span className={"is-b" + (mix < 0.5 ? "" : " on")}>State B</span>
              </p>
              <button type="button" className="story-skip" onClick={skip}>
                Skip <span aria-hidden="true">↓</span>
              </button>
            </>
          )}
        </div>
        {still ? (
          scene && <StillStory scene={scene} open={open} atlas={atlas} />
        ) : (
          <>
            {view ? (
              <svg className="story-canvas" role="img" aria-label={`${scene!.detail.name}: secondary structure, State A turning into State B`}>
                <g transform={`translate(${view.tx.toFixed(2)} ${view.ty.toFixed(2)}) scale(${view.k.toFixed(4)})`}>
                  <Molecule
                    scene={scene!}
                    points={view.points}
                    mix={mix}
                    halo={span(progress, 0.14, 0.26)}
                    pixels={view.k}
                  />
                </g>
              </svg>
            ) : (
              <p className="story-wait">Drawing the structure…</p>
            )}
            {map}
            {scene && (
              <>
                <Captions scene={scene} active={chapter} open={open} atlas={atlas} />
                <div className="story-foot">
                  <nav aria-label="Story chapters">
                    {CHAPTERS.map((c, n) => (
                      <button
                        key={c.name}
                        type="button"
                        aria-current={chapter === n ? "step" : undefined}
                        onClick={() => goTo(c.at)}
                      >
                        <i style={{ "--fill": span(progress, c.from, CHAPTERS[n + 1]?.from ?? 1) } as React.CSSProperties} />
                        <span>{c.name}</span>
                      </button>
                    ))}
                  </nav>
                  <p className="story-note">{NOTE}</p>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
