import { useEffect } from "react";

const REVEAL =
  ".stat-grid > div, .feature-card, .chart-card, .download-grid article, .publication-list article, .help-page section, .section-title, .path-card";
const LIT =
  ".feature-card, .path-card, .stat-grid > div, .download-grid article, .publication-list article, .chart-card, " +
  ".verdict, .detail-metadata > div, .evidence-section .evidence-item, .references ol, .identity-box, .provenance-box, .help-page section";

/**
 * Cards rise in once as they enter the viewport, and the card under the pointer gets a lit edge.
 * Nothing inside the structure viewer moves by itself. Honours prefers-reduced-motion.
 */
export function useMotion() {
  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let order = 0;
    let reset = 0;
    const show = (el: HTMLElement) => {
      el.style.transitionDelay = Math.min(order++, 7) * 55 + "ms";
      el.classList.add("reveal-in");
      window.clearTimeout(reset);
      reset = window.setTimeout(() => (order = 0), 120);
      window.setTimeout(() => {
        el.classList.remove("reveal", "reveal-in");
        el.style.transitionDelay = "";
      }, 1100);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            observer.unobserve(entry.target);
            show(entry.target as HTMLElement);
          }
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    const seen = new WeakSet<Element>();
    const scan = () => {
      if (still.matches) return;
      root.querySelectorAll<HTMLElement>(REVEAL).forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        // Content already on screen must never be hidden after it has painted.
        if (el.getBoundingClientRect().top < window.innerHeight * 0.94) return;
        el.classList.add("reveal");
        observer.observe(el);
      });
    };
    const mutations = new MutationObserver(scan);
    mutations.observe(root, { childList: true, subtree: true });
    scan();

    let frame = 0;
    const point = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const card = (event.target as Element).closest?.<HTMLElement>(LIT);
        if (!card) return;
        const box = card.getBoundingClientRect();
        card.style.setProperty("--mx", event.clientX - box.left + "px");
        card.style.setProperty("--my", event.clientY - box.top + "px");
      });
    };
    const scrolled = () =>
      document.documentElement.classList.toggle("is-scrolled", window.scrollY > 12);
    document.addEventListener("pointermove", point, { passive: true });
    window.addEventListener("scroll", scrolled, { passive: true });
    scrolled();
    // the header wraps to two or three rows at some widths: sticky bars and scroll targets follow its height
    const header = document.querySelector<HTMLElement>(".site-header");
    const measure = () => {
      if (!header) return;
      const sticky = getComputedStyle(header).position === "sticky";
      document.documentElement.style.setProperty("--header-h", (sticky ? header.offsetHeight : 0) + "px");
    };
    const sized = new ResizeObserver(measure);
    if (header) sized.observe(header);
    window.addEventListener("resize", measure);
    return () => {
      sized.disconnect();
      window.removeEventListener("resize", measure);
      observer.disconnect();
      mutations.disconnect();
      document.removeEventListener("pointermove", point);
      window.removeEventListener("scroll", scrolled);
    };
  }, []);
}
