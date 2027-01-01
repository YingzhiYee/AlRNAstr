import { useLayoutEffect, useRef, useState } from "react";

export type Box = { x: number; y: number; w: number; h: number };

/** Measures the current entry of a tab row, so one highlight can slide between entries. */
export function useCapsule<T extends HTMLElement>(selector: string, key: unknown) {
  const ref = useRef<T>(null);
  const [box, set] = useState<Box | null>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;
    let live = true;
    const measure = () => {
      const el = row.querySelector<HTMLElement>(selector);
      if (live) set(el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null);
      // On a narrow screen the row scrolls sideways; keep the current entry in it.
      // Set directly: a smooth scroll is cancelled while the page itself is scrolling.
      if (el && row.scrollWidth > row.clientWidth) row.scrollLeft = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    document.fonts?.ready.then(measure);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [selector, key]);
  return [ref, box] as const;
}

export function Capsule({ box }: { box: Box }) {
  return (
    <span
      className="capsule"
      aria-hidden="true"
      style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h }}
    />
  );
}
