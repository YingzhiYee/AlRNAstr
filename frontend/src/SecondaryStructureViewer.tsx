import { useEffect, useId, useRef, useState } from "react";
import "./forna.css";

interface Props {
  label: string;
  sequence: string;
  dotBracket: string | null;
  nNts: number;
  source: string;
}

let fornaPromise: Promise<FornaLibrary> | null = null;

function loadForna(): Promise<FornaLibrary> {
  if (window.fornac) return Promise.resolve(window.fornac);
  if (fornaPromise) return fornaPromise;
  const pending = new Promise<FornaLibrary>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `${import.meta.env.BASE_URL}vendor/fornac.js`;
      script.async = true;
      script.onload = () => window.fornac
        ? resolve(window.fornac)
        : reject(new Error("Forna loaded without its browser export"));
      script.onerror = () => reject(new Error("Could not load the structure renderer"));
      document.head.appendChild(script);
  }).catch((reason) => {
    fornaPromise = null;
    throw reason;
  });
  fornaPromise = pending;
  return pending;
}

export function SecondaryStructureViewer({ label, sequence, dotBracket, nNts, source }: Props) {
  const id = `forna_${useId().replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    const element = host.current;
    if (!element) return;
    element.replaceChildren();
    setReady(false);
    setError(null);
    if (!dotBracket) {
      setError("No validated dot-bracket structure is supplied for this state");
      return;
    }
    if (sequence.replaceAll("&", "").length !== nNts || dotBracket.replaceAll("&", "").length !== nNts) {
      setError("State sequence and structure lengths differ; the diagram was withheld.");
      return;
    }
    (async () => {
      try {
        const library = await loadForna();
        if (cancelled) return;
        const plot = new library.FornaContainer(`#${id}`, {
          applyForce: false,
          allowPanningAndZooming: true,
          resizeSvgOnResize: true,
        });
        plot.addRNA(dotBracket, { sequence, name: label });
        plot.setSize();
        observer = new ResizeObserver(() => plot.setSize());
        observer.observe(element);
        setReady(true);
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Structure renderer failed.");
      }
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
      element.replaceChildren();
    };
  }, [id, label, sequence, dotBracket, nNts]);

  return (
    <div className="structure-panel">
      <div className="structure-panel-head">
        <div><strong>{label}</strong><span>{nNts} nt · {source}</span></div>
        <span className="subtle">Drag to pan · scroll to zoom</span>
      </div>
      <div id={id} ref={host} className={`forna-canvas${nNts > 250 ? " long" : ""}`} role={dotBracket ? "img" : undefined} aria-label={dotBracket ? `${label} RNA secondary structure` : undefined} />
      {!ready && !error && <p className="structure-status">Drawing secondary structure…</p>}
      {error && <p className="structure-status error">Diagram unavailable: {error}. The original DBN remains below.</p>}
      <details className="dbn-details">
        <summary>View state sequence and dot-bracket notation</summary>
        <strong>Sequence</strong><code>{sequence}</code>
        <strong>DBN</strong><code>{dotBracket || "Not available"}</code>
      </details>
    </div>
  );
}
