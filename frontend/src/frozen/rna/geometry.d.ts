import type { Layout, Link, Point } from "./types";
import type { Fate } from "./comparison";
export function arcD(l: Layout, edge: Link, a: Point, b: Point): string;
export function fateRuns(
  l: Layout,
  f: (Fate | undefined)[],
  mark: Record<string, boolean>,
): { d: string; f: Fate; idx: number[] }[];
