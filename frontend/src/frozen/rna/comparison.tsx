import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Comparison, Site, StateDisplay, Tier } from "../api";

export const names = {
  switch: "Switch",
  gain: "Gain",
  loss: "Loss",
  reclass: "Reclass",
};
export type Fate = keyof typeof names;
export const fateLabel = (f: Fate, unordered = false) =>
  unordered && f === "gain"
    ? "B only"
    : unordered && f === "loss"
      ? "A only"
      : names[f];
export const key = (r: Site) => r.chain_role + ":" + r.ref_pos;
type Selection = { keys: string[]; region?: number; pair?: number };
type Range = {
  roles: string[];
  start: number;
  end: number;
  keys: string[];
  fates: Fate[];
};
export function merge(regions: Comparison["regions"]) {
  const out: Range[] = [],
    copies = new Map<string, Range>();
  for (const { role, start, end, fates } of regions) {
    const sig = [start, end, ...fates].join("/");
    let r = /^copy\d+$/.test(role) ? copies.get(sig) : undefined;
    if (!r) {
      r = { roles: [], start, end, keys: [], fates: fates as Fate[] };
      out.push(r);
      if (/^copy\d+$/.test(role)) copies.set(sig, r);
    }
    r.roles.push(role);
    r.keys.push(...fates.map((_, i) => role + ":" + (start + i)));
  }
  return out;
}

export function build(states: StateDisplay[], comparison: Comparison) {
  const regions = merge(comparison?.regions ?? []);
  const fate = new Map<string, Fate>();
  for (const r of regions)
    r.keys.forEach((k, i) => fate.set(k, r.fates[i % r.fates.length]));

  const maps = states.map((s, n) => {
    const residues = s.residues ?? [],
      seen = new Set<string>(),
      duplicate = new Set<string>();
    for (const r of residues) {
      if (seen.has(key(r))) duplicate.add(key(r));
      seen.add(key(r));
    }
    const ids = residues.map((r, i) => {
      const ok =
        n < 2 &&
        r.ref_pos != null &&
        !duplicate.has(key(r)) &&
        !r.comparison_excluded;
      return ok ? key(r) : "@" + n + "/" + i;
    });
    const index = new Map(ids.map((k, i) => [k, i]));
    const partners = ids.map(() => [] as { id: string; tier: Tier }[]);
    for (const { i, j, tier } of s.pairs ?? []) {
      // Noncanonical pairs are not drawn, so they are not offered as partners either.
      if (tier !== "normal" || i == null || j == null || !ids[i] || !ids[j]) continue;
      partners[i].push({ id: ids[j], tier });
      partners[j].push({ id: ids[i], tier });
    }
    return {
      s,
      ids,
      index,
      partners,
      dbn: { text: s.dbn.replaceAll("&", ""), source: "Normal-pair DBN" },
    };
  });
  const shared = (k: string) => maps.slice(0, 2).every((m) => m.index.has(k));
  return { maps, comparison, regions, fate, shared };
}
function useModel(states: StateDisplay[], comparison: Comparison) {
  const model = useMemo(() => build(states, comparison), [states, comparison]);
  const [focus, setFocus] = useState<Selection | null>(() => {
      if (!comparison || !states.some((s) => s.n_nts > 1600)) return null;
      const first =
        model.regions[0]?.keys[0] ??
        model.maps[0].partners.findIndex((ps) => ps.length);
      const id = typeof first === "string" ? first : model.maps[0].ids[first];
      return id ? { keys: [id] } : null;
    }),
    [hover, setHover] = useState(""),
    [reset, setReset] = useState(0);
  const visible = model.fate;
  const filter = comparison.mode === "normal" ? "formal" : "all";
  const expanded = useMemo(() => {
    const full = new Set(focus?.keys);
    for (const k of focus?.keys ?? [])
      for (const m of model.maps) {
        const i = m.index.get(k);
        if (i != null)
          for (const p of m.partners[i])
            if (model.shared(p.id) && model.shared(k)) full.add(p.id);
      }
    return full;
  }, [model, focus, comparison]);
  function clear() {
    setFocus(null);
    setHover("");
    setReset((v) => v + 1);
  }
  function select(value: Selection, jump = false) {
    setHover("");
    setFocus(value);
    if (jump)
      requestAnimationFrame(() =>
        document
          .querySelector(".explorer .states-grid")
          ?.scrollIntoView({ block: "center" }),
      );
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".explorer.is-wide"))
        clear();
    };
    window.addEventListener("keydown", esc);
    if (location.hash === "#structures")
      requestAnimationFrame(() =>
        document.getElementById("structures")?.scrollIntoView(),
      );
    return () => window.removeEventListener("keydown", esc);
  }, []);
  return {
    ...model,
    focus,
    hover,
    setHover,
    reset,
    filter,

    visible,
    expanded,
    clear,
    select,
  };
}
type Model = ReturnType<typeof useModel>;
const Context = createContext<Model | null>(null);
export function StructureProvider({
  states,
  comparison,

  children,
}: {
  states: StateDisplay[];
  comparison: Comparison;

  children: React.ReactNode;
}) {
  const model = useModel(states, comparison);
  return <Context.Provider value={model}>{children}</Context.Provider>;
}
export function useComparison() {
  return useContext(Context)!;
}
export function Legend({ fates }: { fates: Fate[] }) {
  const { comparison } = useComparison();
  const counts = new Map<Fate, number>();
  for (const f of fates) counts.set(f, (counts.get(f) ?? 0) + 1);
  return (
    <span className="fate-legend">
      {(Object.keys(names) as Fate[])
        .filter((f) => counts.has(f))
        .map((f) => (
          <span key={f} className={"f-" + f}>
            {fateLabel(f, comparison?.unordered)} {counts.get(f)}
          </span>
        ))}
    </span>
  );
}
