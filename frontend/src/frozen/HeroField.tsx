import { useEffect, useRef } from "react";
import { reducedMotion } from "./rna/morph";

type Mote = { x: number; y: number; vx: number; vy: number; bx: number; by: number; r: number; c: string; t: number; base: string };
const COLORS = ["165,180,252", "94,234,212", "249,168,212", "255,255,255"];
const REACH = 190;

/**
 * Drifting nucleotides behind the home hero. The pointer draws them in and short "pairs"
 * form between neighbours; a click scatters them. Stops when off screen or in a hidden tab.
 */
export function HeroField({ paused }: { paused: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const held = useRef(paused);
  const resume = useRef(() => {});
  useEffect(() => {
    held.current = paused;
    resume.current();
  }, [paused]);
  useEffect(() => {
    const canvas = ref.current!;
    const frameBox = canvas.parentElement!;
    // the layer is behind the text, so pointer events are taken from the whole hero
    const host = canvas.closest<HTMLElement>(".hero") ?? frameBox;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let w = 0, h = 0, frame = 0, seen = true;
    const panel = host.querySelector<HTMLElement>(".hero-stage");
    let motes: Mote[] = [];
    let pointer: { x: number; y: number } | null = null;
    const rings: { x: number; y: number; at: number }[] = [];
    const still = reducedMotion();

    const make = (i: number): Mote => {
      const bx = (Math.random() - 0.5) * 0.22, by = (Math.random() - 0.5) * 0.22;
      return {
        x: Math.random() * w, y: Math.random() * h, vx: bx, vy: by, bx, by,
        r: i % 9 === 0 ? 3 + Math.random() : 1.1 + Math.random() * 1.4,
        c: COLORS[i % COLORS.length], t: Math.random() * 6.28,
        base: i % 9 === 0 ? "ACGU"[(i / 9) % 4] : "",
      };
    };

    function draw(now: number) {
      ctx!.clearRect(0, 0, w, h);
      const near: Mote[] = [];
      for (const m of motes) {
        if (pointer) {
          const dx = pointer.x - m.x, dy = pointer.y - m.y, d = Math.hypot(dx, dy) || 1;
          if (d < REACH) {
            // pull in, but hold a small orbit so they do not collapse onto the cursor
            const pull = (1 - d / REACH) * 0.09 * (d > 46 ? 1 : -1.2);
            m.vx += (dx / d) * pull;
            m.vy += (dy / d) * pull;
            near.push(m);
          }
        }
        if (!still) {
          m.vx = (m.vx - m.bx) * 0.955 + m.bx;
          m.vy = (m.vy - m.by) * 0.955 + m.by;
          m.x = (m.x + m.vx + w) % w;
          m.y = (m.y + m.vy + h) % h;
        }
        const glow = 0.5 + 0.35 * Math.sin(now / 900 + m.t);
        ctx!.fillStyle = `rgba(${m.c},${glow * 0.24})`;
        ctx!.beginPath();
        ctx!.arc(m.x, m.y, m.r * 3.6, 0, 6.29);
        ctx!.fill();
        ctx!.fillStyle = `rgba(${m.c},${0.45 + glow * 0.55})`;
        ctx!.beginPath();
        ctx!.arc(m.x, m.y, m.r, 0, 6.29);
        ctx!.fill();
        if (m.base) {
          ctx!.font = "600 10px ui-monospace, monospace";
          ctx!.fillStyle = `rgba(${m.c},${0.5 + glow * 0.4})`;
          ctx!.fillText(m.base, m.x + m.r + 4, m.y + 3);
        }
      }
      ctx!.lineWidth = 1;
      for (let i = 0; i < near.length; i++)
        for (let j = i + 1; j < near.length; j++) {
          const d = Math.hypot(near[i].x - near[j].x, near[i].y - near[j].y);
          if (d > 74) continue;
          ctx!.strokeStyle = `rgba(${near[i].c},${(1 - d / 74) * 0.85})`;
          ctx!.beginPath();
          ctx!.moveTo(near[i].x, near[i].y);
          ctx!.lineTo(near[j].x, near[j].y);
          ctx!.stroke();
        }
      for (let i = rings.length - 1; i >= 0; i--) {
        const age = Math.max(0, (now - rings[i].at) / 700);
        if (age >= 1) {
          rings.splice(i, 1);
          continue;
        }
        ctx!.strokeStyle = `rgba(165,243,230,${(1 - age) * 0.6})`;
        ctx!.lineWidth = 2 * (1 - age);
        ctx!.beginPath();
        ctx!.arc(rings[i].x, rings[i].y, 8 + age * 190, 0, 6.29);
        ctx!.stroke();
      }
      // Quiet under the diagram panel, so drifting letters are not read as part of the structure.
      if (panel) {
        ctx!.globalCompositeOperation = "destination-out";
        ctx!.fillStyle = "rgba(0,0,0,.75)";
        ctx!.beginPath();
        ctx!.roundRect(panel.offsetLeft - frameBox.offsetLeft, panel.offsetTop - frameBox.offsetTop, panel.offsetWidth, panel.offsetHeight, 26);
        ctx!.fill();
        ctx!.globalCompositeOperation = "source-over";
      }
    }

    const loop = (now: number) => {
      if (held.current) {
        frame = 0;
        return;
      }
      draw(now);
      frame = seen && !document.hidden ? requestAnimationFrame(loop) : 0;
    };
    const wake = () => {
      if (!still && !held.current && !frame && seen && !document.hidden) frame = requestAnimationFrame(loop);
    };
    resume.current = wake;
    const size = new ResizeObserver(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = frameBox.clientWidth;
      h = frameBox.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(55, Math.round((w * h) / 21000));
      motes = Array.from({ length: count }, (_, i) => make(i));
      draw(0);
      wake();
    });
    size.observe(frameBox);
    const view = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      wake();
    });
    view.observe(frameBox);

    const where = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const move = (e: PointerEvent) => (pointer = e.pointerType === "mouse" ? where(e) : null);
    const leave = () => (pointer = null);
    const burst = (e: PointerEvent) => {
      if (held.current || (e.target as Element).closest("button, a, input, li, .hero-stage")) return;
      const p = where(e);
      rings.push({ ...p, at: performance.now() });
      for (const m of motes) {
        const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (d > 260) continue;
        const push = (1 - d / 260) * 7.5;
        m.vx += (dx / d) * push;
        m.vy += (dy / d) * push;
      }
    };
    if (!still) {
      host.addEventListener("pointermove", move, { passive: true });
      host.addEventListener("pointerleave", leave);
      host.addEventListener("pointerdown", burst);
      document.addEventListener("visibilitychange", wake);
    }
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      view.disconnect();
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("pointerdown", burst);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  return <canvas className="hero-field" ref={ref} aria-hidden="true" />;
}
