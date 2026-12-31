export type Point = {
  x: number;
  y: number;
  src: number;
  i: number;
  c: number;
  nt: string;
};
export type Link = {
  a: number;
  b: number;
  tier: string;
  arc: boolean;
  pk: boolean;
  x: boolean;
};
export type Layout = {
  ok: boolean;
  mode: string;
  nodes: Point[];
  links: Link[];
  chains: { role: string; start: number; end: number }[];
  cuts: number[][];
  gaps: number[][];
  bbox: { x0: number; x1: number; y0: number; y1: number };
};
