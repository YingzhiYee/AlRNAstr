import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "./rna/morph";

/** Eases 0..1 toward the selected state. A new resetKey jumps straight to it. */
export function useMix(side: number, resetKey: unknown, duration = 1100) {
  const [mix, setMix] = useState(side);
  const value = useRef(side);
  const last = useRef(resetKey);
  useEffect(() => {
    if (last.current !== resetKey || reducedMotion()) {
      last.current = resetKey;
      value.current = side;
      setMix(side);
      return;
    }
    const from = value.current;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      value.current = from + (side - from) * eased;
      setMix(value.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [side, resetKey, duration]);
  return mix;
}
