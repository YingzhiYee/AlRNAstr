import { useEffect, useRef, useState } from "react";
import { fetchRecord } from "./api";
import { drawStates, type Drawing } from "./rna/morph";

// drawn once per visit, so hovering a row again or coming back shows it at once
const drawings = new Map<string, Drawing>();

/** Small drawings of State A and State B, computed in the browser when the card comes into view. */
export function StateThumbs({ id }: { id: string }) {
  const host = useRef<HTMLSpanElement>(null);
  const [drawing, set] = useState<Drawing | null>(() => drawings.get(id) ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (drawings.has(id)) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        // segment 1 is what the record page opens on
        fetchRecord(id, 1)
          .then((detail) => drawStates(detail.states))
          .then((d) => {
            drawings.set(id, d);
            if (!cancelled) set(d);
          })
          // the card stays readable without its drawings
          .catch(() => !cancelled && setFailed(true));
      },
      { rootMargin: "200px" },
    );
    observer.observe(host.current!);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [id]);
  return (
    <span className="thumbs" ref={host} aria-hidden="true">
      {[0, 1].map((side) => (
        <span key={side} className={"thumb side-" + (side ? "b" : "a")}>
          <b>{side ? "B" : "A"}</b>
          {failed && !drawing && <i className="thumb-none">No drawing</i>}
          {drawing && (
            <svg viewBox={drawing.views[side]}>
              <path className="thumb-chain" d={drawing.chains[side]} />
              <path className="thumb-pairs" d={drawing.pairs[side]} />
              <path className="thumb-pairs thumb-knot" d={drawing.knots[side]} />
            </svg>
          )}
        </span>
      ))}
    </span>
  );
}
