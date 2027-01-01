import { useEffect, useRef, useState } from "react";
import type { StateDisplay } from "./api";
import { buildMorph, MorphSvg, type Morph } from "./rna/morph";

const MIN_STAGE = 260;
const FILLS = { G: "#cfe0ff", C: "#c5f0e2", A: "#ffe7ad", U: "#ffd3e0", other: "#e6e5f5" };
// State A is held, turns into State B, then State B is held before the diagrams return.
const HOLD_A = 250;
const TURN = 1700;
const HOLD_B = 700;
const TOTAL = HOLD_A + TURN + HOLD_B;
const FADE = 250;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const uneased = (m: number) => (m < 0.5 ? Math.cbrt(m / 4) : 1 - Math.cbrt(2 * (1 - m)) / 2);

/**
 * Plays State A turning into State B over the structure section, then gets out of the way.
 * Dragging the bar takes over: the picture follows the pointer and stays until it is closed.
 */
export function TransitionIntro({ states, done }: { states: StateDisplay[]; done: () => void }) {
  const [morph, setMorph] = useState<Morph | null>(null);
  const [seen, setSeen] = useState(false);
  const [mix, setMix] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [taken, setTaken] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const clock = useRef(0);
  const overControls = useRef(false);
  const fromControls = useRef(false);

  useEffect(() => {
    let cancelled = false;
    buildMorph(states, true)
      .then((m) => !cancelled && setMorph(m))
      .catch(() => !cancelled && done());
    return () => {
      cancelled = true;
    };
  }, [states]);

  // Start only when there is room to watch it; on a short screen that is after a little scrolling.
  useEffect(() => {
    // the ref is cleared before this observer is disconnected, so hold the element itself
    const root = host.current!;
    const observer = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || !root.isConnected) return;
        observer.disconnect();
        const stage = root.firstElementChild as HTMLElement;
        const room = window.innerHeight - stage.getBoundingClientRect().top - 14;
        stage.style.height = Math.max(MIN_STAGE, Math.min(460, room)) + "px";
        setSeen(true);
      },
      { rootMargin: `0px 0px -${MIN_STAGE}px 0px` },
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!morph || !seen || !playing) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // a hidden tab must not jump to the end when it comes back
      clock.current = Math.min(TOTAL, clock.current + Math.min(Math.max(0, now - last), 100));
      last = now;
      setMix(ease(Math.min(1, Math.max(0, (clock.current - HOLD_A) / TURN))));
      if (clock.current >= TOTAL && !overControls.current) {
        // someone who has been dragging decides when to close
        if (taken) setPlaying(false);
        else setLeaving(true);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [morph, seen, playing, taken]);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(done, FADE);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && done();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  function scrub(value: number) {
    setTaken(true);
    setPlaying(false);
    setLeaving(false);
    setMix(value);
    clock.current = HOLD_A + uneased(value) * TURN;
  }
  function toggle() {
    if (!playing && clock.current >= HOLD_A + TURN) {
      clock.current = 0;
      setMix(0);
    }
    setTaken(true);
    setPlaying(!playing);
  }

  return (
    <div
      className={"intro" + (leaving ? " is-leaving" : "")}
      ref={host}
      onPointerDown={(e) => {
        fromControls.current = !!(e.target as Element).closest(".intro-controls, .intro-head span");
      }}
      // a drag that ends outside the bar must not count as a click to skip
      onClick={() => !fromControls.current && done()}
    >
      <div className="intro-stage">
        <div className="intro-head">
          <span className={"side-a" + (mix < 0.5 ? " on" : "")}>State A</span>
          <i aria-hidden="true">→</i>
          <span className={"side-b" + (mix < 0.5 ? "" : " on")}>State B</span>
          <button type="button">{taken ? "Close" : "Skip"}</button>
        </div>
        <div className="intro-canvas">
          {morph && <MorphSvg morph={morph} mix={mix} fills={FILLS} label="State A turning into State B" />}
        </div>
        {!seen && <p className="intro-hint">Scroll down to watch State A turn into State B</p>}
        <p className="intro-note">Frames between A and B are an illustration, not measured intermediates.</p>
        <div
          className="intro-controls"
          onClick={(e) => e.stopPropagation()}
          onPointerEnter={() => (overControls.current = true)}
          onPointerLeave={() => (overControls.current = false)}
        >
          <button type="button" className="intro-play" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
            {playing ? "❚❚" : "▶"}
          </button>
          <b className="side-a" aria-hidden="true">A</b>
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(mix * 1000)}
            aria-label="Transition from State A to State B"
            aria-valuetext={Math.round(mix * 100) + "% of the way to State B"}
            style={{ "--at": mix * 100 + "%" } as React.CSSProperties}
            onChange={(e) => scrub(Number(e.target.value) / 1000)}
          />
          <b className="side-b" aria-hidden="true">B</b>
        </div>
      </div>
    </div>
  );
}
