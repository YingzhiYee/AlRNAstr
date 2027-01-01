import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { fetchRecords, type Summary } from "./api";
import { cachedDrawing, paint, requestDrawing, type AtlasDrawing } from "./atlasData";
import { label } from "./text";
import { choices, Select, type Option } from "./Select";
import "./atlas.css";

const FUNCTION: Record<string, string> = { tested: "Function tested", inferred_only: "Function inferred", not_tested: "Not tested" };
const GROUPS: Record<string, string> = { fc: "Function evidence", type: "RNA type", trigger: "Trigger", none: "No grouping" };
const SORTS: Record<string, string> = { short: "Shortest first", share: "Share changed", change: "Pairs changed", id: "Record ID" };
const compare: Record<string, (a: Summary, b: Summary) => number> = {
  change: (a, b) => b.delta_bp - a.delta_bp,
  share: (a, b) => b.delta_bp_norm - a.delta_bp_norm,
  short: (a, b) => a.sequence_length - b.sequence_length,
  id: () => 0,
};
const defaults = { a_group: "fc", a_sort: "short", a_fc: "", a_type: "", a_trigger: "", a_q: "" };
type Choice = typeof defaults;
const fromUrl = (): Choice => {
  const params = new URLSearchParams(location.search);
  const choice = Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, params.get(k) ?? v])) as Choice;
  if (!(choice.a_group in GROUPS)) choice.a_group = defaults.a_group;
  if (!(choice.a_sort in SORTS)) choice.a_sort = defaults.a_sort;
  return choice;
};

const effect = (r: Summary) =>
  (r.fc_status === "tested" ? "Tested" : r.fc_status === "inferred_only" ? "Inferred" : "Not tested") +
  (r.fc_change ? " · " + r.fc_change : "");

/* One clock drives every drawing, outside React so that 94 tiles never re-render per frame. */
type Surface = { canvas: HTMLCanvasElement; drawing: AtlasDrawing; visible: boolean; large?: boolean };
type Clock = { mix: number; surfaces: Set<Surface> };
const HOLD = 1700, TRAVEL = 1600, CYCLE = 2 * (HOLD + TRAVEL);
function mixAt(time: number) {
  const t = time % CYCLE;
  if (t < HOLD) return 0;
  if (t < HOLD + TRAVEL) return (t - HOLD) / TRAVEL;
  if (t < 2 * HOLD + TRAVEL) return 1;
  return 1 - (t - 2 * HOLD - TRAVEL) / TRAVEL;
}
/* kept while the reader is on a record page, so that Back redraws the wall at once */
let listed: { snapshot: string; items: Summary[] } | null = null;

const Tile = memo(function Tile({
  record,
  snapshot,
  clock,
  onOpen,
  onPeek,
}: {
  record: Summary;
  snapshot: string;
  clock: Clock;
  onOpen: (event: MouseEvent, id: string) => void;
  onPeek: (record: Summary | null, at?: HTMLElement) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"waiting" | "ready" | "failed">("waiting");
  useEffect(() => {
    const element = canvas.current!;
    let surface: Surface | null = null;
    let visible = false;
    let withdraw: (() => void) | null = null;
    let gone = false;
    const show = (drawing: AtlasDrawing) => {
      surface = { canvas: element, drawing, visible };
      clock.surfaces.add(surface);
      if (visible) paint(element, drawing, clock.mix);
      setState("ready");
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (surface) {
          surface.visible = visible;
          if (visible) paint(element, surface.drawing, clock.mix);
          return;
        }
        if (!visible) {
          // scrolled past before its turn came: give the slot to tiles on screen
          withdraw?.();
          withdraw = null;
          return;
        }
        const cached = cachedDrawing(snapshot, record.record_id);
        if (cached) return show(cached);
        withdraw ??= requestDrawing(snapshot, record.record_id, (drawing) => {
          if (gone) return;
          if (drawing) show(drawing);
          else setState("failed");
        });
      },
      { rootMargin: "160px" },
    );
    observer.observe(element);
    return () => {
      gone = true;
      withdraw?.();
      observer.disconnect();
      if (surface) clock.surfaces.delete(surface);
    };
  }, [record.record_id, snapshot, clock]);
  return (
    <a
      className={"atlas-tile " + state}
      href={"?record=" + encodeURIComponent(record.record_id)}
      onClick={(e) => onOpen(e, record.record_id)}
      onPointerEnter={(e) => e.pointerType === "mouse" && onPeek(record, e.currentTarget)}
      onPointerLeave={() => onPeek(null)}
      onFocus={(e) => {
        const tile = e.currentTarget;
        // after the scroll that brings a focused tile into view, which closes any open preview
        if (tile.matches(":focus-visible")) setTimeout(() => document.activeElement === tile && onPeek(record, tile), 120);
      }}
      onBlur={() => onPeek(null)}
    >
      <span className="atlas-art">
        <canvas ref={canvas} aria-hidden="true" />
        {record.segment_total > 1 && <small>Segment 1 of {record.segment_total}</small>}
        {state === "failed" && <i>Drawing unavailable</i>}
      </span>
      <span className="sr-only">{record.record_id}: </span>
      <span className="atlas-name">{record.name}</span>
      <span className="atlas-facts">
        <b className="gain">+{record.n_gained}<span className="sr-only"> pairs gained</span></b>
        <b className="loss">−{record.n_lost}<span className="sr-only"> pairs lost</span></b>
      </span>
      <span className={"atlas-effect " + record.fc_status}><span className="sr-only">Function: </span>{effect(record)}</span>
    </a>
  );
});

type Peek = { record: Summary; left: number; top: number };

function PeekCard({ peek, snapshot, clock }: { peek: Peek; snapshot: string; clock: Clock }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { record } = peek;
  useEffect(() => {
    let surface: Surface | null = null;
    let timer = 0;
    const attach = () => {
      const drawing = cachedDrawing(snapshot, record.record_id);
      if (!drawing) {
        timer = window.setTimeout(attach, 250);
        return;
      }
      surface = { canvas: canvas.current!, drawing, visible: true, large: true };
      clock.surfaces.add(surface);
      paint(surface.canvas, drawing, clock.mix, true);
    };
    attach();
    return () => {
      clearTimeout(timer);
      if (surface) clock.surfaces.delete(surface);
    };
  }, [record.record_id, snapshot, clock]);
  return (
    <div className="atlas-peek" style={{ left: peek.left, top: peek.top }} aria-hidden="true">
      <canvas ref={canvas} />
      <strong>{record.name}</strong>
      <p>
        {record.record_id}
        {record.organism ? " · " : ""}
        <i>{record.organism}</i>
      </p>
      <dl>
        <dt>RNA type</dt>
        <dd>{label(record.rna_type)}</dd>
        <dt>Trigger</dt>
        <dd>{label(record.trigger_type)}</dd>
        <dt>Base pairs</dt>
        <dd>
          <b className="gain">{record.n_gained} gained</b>, <b className="loss">{record.n_lost} lost</b>, {record.n_shared} shared
        </dd>
        <dt>Function</dt>
        <dd>{effect(record)}</dd>
      </dl>
      {record.segment_total > 1 && (
        <small>Drawing shows segment 1 of {record.segment_total}. Counts are for the whole record.</small>
      )}
    </div>
  );
}

export function Atlas({ onOpen }: { onOpen: (id: string) => void }) {
  const [records, setRecords] = useState<Summary[] | null>(listed?.items ?? null);
  const [snapshot, setSnapshot] = useState(listed?.snapshot ?? "");
  const [error, setError] = useState(false);
  const [choice, setChoice] = useState<Choice>(fromUrl);
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  // one pass from A to B and back on the first visit, then the wall rests until Play is pressed
  const [playing, setPlaying] = useState(() => !still && !listed);
  const once = useRef(true);
  const [peek, setPeek] = useState<Peek | null>(null);
  const [more, setMore] = useState(false);
  const clock = useRef<Clock>({ mix: 0, surfaces: new Set() }).current;
  const slider = useRef<HTMLInputElement>(null);
  const stateA = useRef<HTMLButtonElement>(null);
  const stateB = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (listed) return;
    let cancelled = false;
    // the API returns at most 100 records at a time
    const all = async () => {
      const first = await fetchRecords({ limit: 100 });
      const items = [...first.items];
      while (items.length < first.total) {
        const more = await fetchRecords({ limit: 100, offset: items.length });
        if (!more.items.length) break;
        items.push(...more.items);
      }
      return { ...first, items };
    };
    all()
      .then((r) => {
        if (cancelled) return;
        listed = { snapshot: (r as unknown as { snapshot_id: string }).snapshot_id, items: r.items };
        setSnapshot(listed.snapshot);
        setRecords(listed.items);
      })
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, []);

  // back from a record page: same arrangement, same place on the wall
  useEffect(() => {
    const top = history.state?.atlasScroll;
    if (records && top) window.scrollTo({ top, behavior: "instant" });
  }, [records]);

  const set = (mix: number) => {
    clock.mix = mix;
    for (const s of clock.surfaces) if (s.visible) paint(s.canvas, s.drawing, mix, s.large);
    if (slider.current) {
      slider.current.value = String(Math.round(mix * 1000));
      slider.current.setAttribute("aria-valuetext", mix === 0 ? "State A" : mix === 1 ? "State B" : "Between A and B");
    }
    stateA.current?.setAttribute("aria-pressed", String(mix === 0));
    stateB.current?.setAttribute("aria-pressed", String(mix === 1));
  };

  useEffect(() => {
    if (!playing || !records) return;
    // resume from the frame on screen, travelling toward B
    let time = clock.mix === 0 ? HOLD * 0.4 : clock.mix === 1 ? HOLD + TRAVEL : HOLD + clock.mix * TRAVEL;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      time += Math.min(Math.max(now - last, 0), 100);
      last = now;
      if (once.current && time >= CYCLE) {
        set(0);
        setPlaying(false);
        return;
      }
      const mix = mixAt(time);
      if (mix !== clock.mix) set(mix);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, records]);

  useEffect(() => {
    const redraw = () => set(clock.mix);
    const close = () => setPeek(null);
    window.addEventListener("resize", redraw);
    window.addEventListener("scroll", close, { passive: true });
    return () => {
      window.removeEventListener("resize", redraw);
      window.removeEventListener("scroll", close);
    };
  }, []);

  // the control bar sticks just under the header, whose height changes where it wraps
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = document.querySelector<HTMLElement>(".site-header");
    if (!header) return;
    const measure = () =>
      page.current?.style.setProperty(
        "--atlas-top",
        (getComputedStyle(header).position === "sticky" ? header.offsetHeight - 2 : 0) + "px",
      );
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  function apply(next: Choice) {
    setChoice(next);
    setPeek(null);
    const params = new URLSearchParams({ view: "atlas" });
    for (const [k, v] of Object.entries(next)) if (v !== defaults[k as keyof Choice]) params.set(k, v);
    history.replaceState(null, "", "?" + params);
  }
  const change = (key: keyof Choice, value: string) => apply({ ...choice, [key]: value });

  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  const [handlers] = useState(() => ({
    open(event: MouseEvent, id: string) {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.button) return;
      event.preventDefault();
      history.replaceState({ atlasScroll: window.scrollY }, "");
      openRef.current(id);
    },
    peek(record: Summary | null, at?: HTMLElement) {
      if (!record || !at || window.innerWidth < 760) return setPeek(null);
      const box = at.getBoundingClientRect();
      const width = 344, height = 452;
      setPeek({
        record,
        left: box.right + 10 + width < window.innerWidth - 12 ? box.right + 10 : box.left - width - 10,
        top: Math.max(8, Math.min(box.top - 60, window.innerHeight - height - 8)),
      });
    },
  }));

  const shown = useMemo(() => {
    const words = choice.a_q.trim().toLowerCase();
    return (records ?? [])
      .filter(
        (r) =>
          (!choice.a_fc || r.fc_status === choice.a_fc) &&
          (!choice.a_type || r.rna_type === choice.a_type) &&
          (!choice.a_trigger || r.trigger_type === choice.a_trigger) &&
          (!words || [r.record_id, r.name, r.organism, ...r.pdb_ids].join(" ").toLowerCase().includes(words)),
      )
      .sort((a, b) => compare[choice.a_sort](a, b) || a.record_id.localeCompare(b.record_id));
  }, [records, choice]);

  const groups = useMemo((): [string, Summary[]][] => {
    const by = choice.a_group;
    if (by === "none") return [["", shown]];
    const key = (r: Summary) => (by === "fc" ? r.fc_status : by === "type" ? r.rna_type : r.trigger_type);
    const map = new Map<string, Summary[]>();
    for (const r of shown) map.set(key(r), [...(map.get(key(r)) ?? []), r]);
    const order = Object.keys(FUNCTION);
    return [...map]
      .sort((a, b) => (by === "fc" ? order.indexOf(a[0]) - order.indexOf(b[0]) : b[1].length - a[1].length))
      .map(([k, list]) => [by === "fc" ? (FUNCTION[k] ?? label(k)) : label(k), list]);
  }, [shown, choice.a_group]);

  const options = (field: "rna_type" | "trigger_type") =>
    choices("All", Object.fromEntries([...new Set((records ?? []).map((r) => r[field]))].sort().map((v) => [v, 0])));
  const choose = (key: keyof Choice, name: string, list: Option[]) => (
    <Select label={name} value={choice[key]} options={list} onChange={(value) => change(key, value)} />
  );
  const plain = (values: Record<string, string>) => Object.entries(values).map(([value, text]) => ({ value, label: text }));

  return (
    <main ref={page} className="content-section atlas-page">
      <div className="atlas-head">
        <h1>Atlas of transitions</h1>
        <p>Every record from State A to State B. Choose a drawing to open its record.</p>
        <button type="button" className="atlas-more" aria-expanded={more} aria-controls="atlas-controls" onClick={() => setMore(!more)}>
          {more ? "Hide filters" : "Filter and arrange"}
        </button>
      </div>

      <div id="atlas-controls" className={"atlas-controls" + (more ? " open" : "")}>
        {choose("a_group", "Group by", plain(GROUPS))}
        {choose("a_sort", "Order", plain(SORTS))}
        {choose("a_fc", "Function", [{ value: "", label: "All" }, ...plain(FUNCTION)])}
        {choose("a_type", "RNA type", options("rna_type"))}
        {choose("a_trigger", "Trigger", options("trigger_type"))}
        <label className="atlas-find">
          Find
          <input type="search" value={choice.a_q} placeholder="Name, organism, PDB or ID" onChange={(e) => change("a_q", e.target.value)} />
        </label>
      </div>

      <div className="atlas-transport">
        <div className="atlas-play">
          {!still && (
            <button type="button" className="atlas-toggle" onClick={() => ((once.current = false), setPlaying(!playing))}>
              {playing ? "Pause" : "Play"}
            </button>
          )}
          <button type="button" ref={stateA} className="side-a" aria-pressed="true" onClick={() => (setPlaying(false), set(0))}>
            State A
          </button>
          <input
            ref={slider}
            type="range"
            min="0"
            max="1000"
            defaultValue="0"
            aria-label="Position between State A and State B, all drawings"
            onInput={(e) => (setPlaying(false), set(Number(e.currentTarget.value) / 1000))}
          />
          <button type="button" ref={stateB} className="side-b" aria-pressed="false" onClick={() => (setPlaying(false), set(1))}>
            State B
          </button>
        </div>
        <ul className="atlas-legend">
          <li className="lost">Lost (A only)</li>
          <li className="gained">Gained (B only)</li>
          <li>Other pairs</li>
        </ul>
        <span className="atlas-count" role="status">
          {records ? `${shown.length} of ${records.length} records` : ""}
        </span>
      </div>
      <p className="atlas-note">
        In-between frames are an illustration, not a folding pathway. Drawings are not to one scale. Faint long lines are
        long-range pairs.
      </p>

      {error && <p className="empty-state" role="alert">Unable to load the records.</p>}
      {!records && !error && <p className="empty-state">Loading records…</p>}
      {records && !shown.length && (
        <p className="empty-state">
          No record matches.{" "}
          <button type="button" className="atlas-reset" onClick={() => apply(defaults)}>
            Clear filters
          </button>
        </p>
      )}
      {records &&
        groups.map(([name, list]) => (
          <section key={choice.a_group + name} className="atlas-group">
            {name && (
              <h2>
                {name} <span>{list.length}</span>
              </h2>
            )}
            <div className="atlas-wall">
              {list.map((r) => (
                <Tile key={r.record_id} record={r} snapshot={snapshot} clock={clock} onOpen={handlers.open} onPeek={handlers.peek} />
              ))}
            </div>
          </section>
        ))}
      {peek && <PeekCard key={peek.record.record_id} peek={peek} snapshot={snapshot} clock={clock} />}
    </main>
  );
}
