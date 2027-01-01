import { useEffect, useRef, useState } from "react";
import { fetchRecord, type Detail } from "./api";
import { buildMorph, MorphSvg, reducedMotion, type Morph } from "./rna/morph";
import { sourceName } from "./text";
import { useMix } from "./useMix";

/** Representative tested records, shown in turn. One missing from a release is skipped. */
const EXAMPLES = ["TRS000038", "TRS000109", "TRS000156"];
const FILLS = { G: "#7cc4ff", C: "#5ee6c5", A: "#ffd37a", U: "#ff9ec4", other: "#c7c9ff" };
type Scene = { detail: Detail; morph: Morph };

export function HeroStage({ open, paused }: { open: (id: string) => void; paused: boolean }) {
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [at, setAt] = useState(0);
  const [side, setSide] = useState(0);
  const [pinned, setPinned] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const seen = useRef(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // one at a time: the first drawing should not wait for the others
      for (const id of EXAMPLES) {
        try {
          const detail = await fetchRecord(id, 0);
          const morph = await buildMorph(detail.states);
          if (cancelled) return;
          setScenes((old) => [...old, { detail, morph }]);
        } catch {
          /* skip this example */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => (seen.current = e.isIntersecting));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);

  // A, then B, then the next record. Hover, focus or a manual choice holds the picture.
  useEffect(() => {
    if (!scenes.length || pinned || paused || reducedMotion()) return;
    let timer = 0;
    const step = () => {
      if (document.hidden || !seen.current || host.current?.matches(":hover, :focus-within")) {
        timer = window.setTimeout(step, 700);
        return;
      }
      if (!side) setSide(1);
      else {
        setSide(0);
        setAt((i) => (i + 1) % scenes.length);
      }
    };
    timer = window.setTimeout(step, side ? 4200 : 2800);
    return () => window.clearTimeout(timer);
  }, [scenes.length, pinned, paused, side, at]);

  const scene = scenes[at] ?? scenes[0];
  const mix = useMix(side, scene?.detail.record_id);
  const detail = scene?.detail;

  return (
    <div className="hero-stage" ref={host}>
      <div className="stage-head">
        <span className="stage-title">
          {detail ? detail.name : "Loading a recorded transition"}
          {detail && <small>Structures: {sourceName(detail.states[0].structure_source).toLowerCase()}</small>}
        </span>
        <div className="stage-switch" role="group" aria-label="Structural state">
          {["State A", "State B"].map((name, i) => (
            <button
              key={name}
              type="button"
              className={i ? "side-b" : "side-a"}
              aria-pressed={side === i}
              onClick={() => {
                setPinned(true);
                setSide(i);
              }}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="stage-canvas">
        {scene && (
          <div className="stage-fade" key={scene.detail.record_id}>
            <MorphSvg
              morph={scene.morph}
              mix={mix}
              fills={FILLS}
              label={`${scene.detail.name}, state ${side ? "B" : "A"} secondary structure`}
            />
          </div>
        )}
      </div>
      {scenes.length > 1 && (
        <div className="stage-dots" role="group" aria-label="Example record">
          {scenes.map((s, i) => (
            <button
              key={s.detail.record_id}
              type="button"
              aria-label={s.detail.name}
              title={s.detail.name}
              aria-pressed={i === at}
              onClick={() => {
                setPinned(true);
                setSide(0);
                setAt(i);
              }}
            />
          ))}
        </div>
      )}
      {detail && (
        <div className="stage-foot">
          <div className="stage-function">
            {detail.states.map((state, i) => (
              <p key={state.state_id} className={(i ? "side-b" : "side-a") + (side === i ? " on" : "")}>
                <b>State {i ? "B" : "A"}</b>
                {state.n_normal_pairs} normal pairs
              </p>
            ))}
            {detail.fc_change && (
              <p className="stage-verdict">
                <b>{detail.fc_status === "tested" ? "Function tested" : "Function inferred"}</b>
                {detail.fc_change} in B
              </p>
            )}
          </div>
          <button type="button" className="stage-open" onClick={() => open(detail.record_id)}>
            Open {detail.record_id}
          </button>
        </div>
      )}
    </div>
  );
}
