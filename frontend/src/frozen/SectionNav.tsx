import { useEffect, useState } from "react";
import { Capsule, useCapsule } from "./capsule";

const SECTIONS = [
  ["sec-overview", "Overview"],
  ["sec-structures", "Structures"],
  ["sec-sequence", "Sequence"],
  ["sec-function", "Function and evidence"],
  ["sec-pairs", "Base pairs"],
  ["sec-identity", "RNA identity"],
] as const;

/** The bar under the header on a record: the way back and the page contents. Buttons, so the URL stays. */
export function SectionNav({ back, to, ready }: { back: () => void; to: string; ready: boolean }) {
  const [current, set] = useState<string>(SECTIONS[0][0]);
  const [host, box] = useCapsule<HTMLDivElement>('[aria-current="true"]', current + ready);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      let found: string = SECTIONS[0][0];
      for (const [id] of SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < 190) found = id;
      }
      set(found);
    };
    const scroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    window.addEventListener("scroll", scroll, { passive: true });
    read();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scroll);
    };
  }, []);
  return (
    <nav className="section-nav" aria-label="Record">
      <button type="button" className="back-button" onClick={back}>
        ← Back to {to}
      </button>
      {ready && (
        <div className={"section-tabs" + (box ? " has-capsule" : "")} ref={host}>
          {box && <Capsule box={box} />}
          {SECTIONS.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-current={current === id ? "true" : undefined}
              onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </nav>
  );
}
