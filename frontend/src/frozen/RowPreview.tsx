import { useEffect, useState } from "react";
import { StateThumbs } from "./StateThumbs";

type Spot = { id: string; left: number; top: number };

/**
 * The two state drawings beside the record name under the pointer or keyboard focus, so shapes can be
 * compared without opening records. It takes no pointer events, and touch screens do not get it.
 */
export function RowPreview() {
  const [spot, set] = useState<Spot | null>(null);
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (min-width: 701px)").matches) return;
    let timer = 0;
    let current = "";
    const show = (target: EventTarget | null) => {
      const link = (target as Element | null)?.closest?.<HTMLElement>("[data-preview]");
      const id = link?.dataset.preview ?? "";
      if (id === current) return;
      current = id;
      window.clearTimeout(timer);
      if (!link) return set(null);
      // long enough that running the pointer down the list does not fetch every record
      timer = window.setTimeout(() => {
        const r = link.getBoundingClientRect();
        set({
          id,
          left: Math.min(r.right + 14, window.innerWidth - 316),
          top: Math.max(8, Math.min(r.top + r.height / 2 - 58, window.innerHeight - 124)),
        });
      }, 180);
    };
    const over = (e: Event) => show(e.target);
    const focus = (e: Event) => (e.target as Element).matches?.(":focus-visible") && show(e.target);
    const away = () => show(null);
    // content that appears on hover or focus must be dismissible without moving either
    const escape = (e: KeyboardEvent) => e.key === "Escape" && (window.clearTimeout(timer), set(null));
    const scrolled = () => {
      away();
      // tabbing down the list scrolls the page; the focused row keeps its preview
      const held = document.activeElement;
      if (held?.matches("[data-preview]:focus-visible")) show(held);
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("focusin", focus);
    document.addEventListener("keydown", escape);
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("scroll", scrolled);
    };
  }, []);
  return (
    spot && (
      <div className="row-preview" style={{ left: spot.left, top: spot.top }} aria-hidden="true">
        <StateThumbs key={spot.id} id={spot.id} />
      </div>
    )
  );
}
