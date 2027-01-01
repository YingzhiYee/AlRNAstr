import { createContext, useCallback, useContext, useMemo, useState } from "react";

type Scales = { whole: number; view: number; want: number };
type Shared = {
  report: (n: number, whole: number, view: number, want: number) => void;
  whole: number;
  view: number;
  height: number;
};
const Context = createContext<Shared>({ report: () => {}, whole: Infinity, view: Infinity, height: 0 });

/** Both state diagrams draw at the smaller of their two fitting scales, so a base is the same size in each,
 *  and share the canvas height that the taller drawing needs. */
export function SharedScale({ children }: { children: React.ReactNode }) {
  const [scales, set] = useState<Record<number, Scales>>({});
  const report = useCallback((n: number, whole: number, view: number, want: number) => {
    set((old) =>
      old[n]?.whole === whole && old[n]?.view === view && old[n]?.want === want
        ? old
        : { ...old, [n]: { whole, view, want } },
    );
  }, []);
  const value = useMemo(() => {
    const all = Object.values(scales);
    return {
      report,
      whole: Math.min(Infinity, ...all.map((s) => s.whole)),
      view: Math.min(Infinity, ...all.map((s) => s.view)),
      height: Math.max(0, ...all.map((s) => s.want)),
    };
  }, [scales, report]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export const useSharedScale = () => useContext(Context);
