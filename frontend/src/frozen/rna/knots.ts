type Pair = { i: number; j: number; is_normal: boolean; in_main_dbn: boolean };

export const pairKey = (i: number, j: number) => Math.min(i, j) + "-" + Math.max(i, j);

/**
 * Normal pairs to dash as pseudoknot pairs. The dataset flags both sides of a knot, which would
 * dash whole structures. Here the largest set of pairs that do not cross stays solid (ties go to
 * the ( ) level of the dot-bracket string) and the pairs that cross that set are dashed.
 */
export function knotted(pairs: Pair[], dbn: string) {
  const round = new Set<string>();
  const stack: number[] = [];
  [...dbn.replaceAll("&", "")].forEach((c, i) => {
    if (c === "(") stack.push(i);
    else if (c === ")") round.add(pairKey(stack.pop()!, i));
  });
  const normal = pairs
    .filter((p) => p.is_normal)
    .map((p) => ({ a: Math.min(p.i, p.j), b: Math.max(p.i, p.j), main: p.in_main_dbn }));
  const main = normal.filter((p) => p.main);
  const points = [...new Set(main.flatMap((p) => [p.a, p.b]))].sort((x, y) => x - y);
  const at = new Map(points.map((p, k) => [p, k]));
  const n = points.length;
  const opens = points.map(() => [] as { k: number; w: number }[]);
  for (const p of main)
    opens[at.get(p.a)!].push({ k: at.get(p.b)!, w: round.has(pairKey(p.a, p.b)) ? 100001 : 100000 });
  // table[i][j] is the best weight of non-crossing pairs within points i..j (0 when i > j)
  const width = n + 1;
  const table = new Int32Array((n + 2) * width);
  const best = (i: number, j: number) => (i > j ? 0 : table[i * width + j]);
  for (let i = n - 1; i >= 0; i--)
    for (let j = i; j < n; j++) {
      let v = best(i + 1, j);
      for (const { k, w } of opens[i])
        if (k <= j) v = Math.max(v, w + best(i + 1, k - 1) + best(k + 1, j));
      table[i * width + j] = v;
    }
  const solid: [number, number][] = [];
  const todo: [number, number][] = [[0, n - 1]];
  while (todo.length) {
    const [i, j] = todo.pop()!;
    if (i >= j) continue;
    if (best(i, j) === best(i + 1, j)) {
      todo.push([i + 1, j]);
      continue;
    }
    const { k } = opens[i].find(
      ({ k, w }) => k <= j && w + best(i + 1, k - 1) + best(k + 1, j) === best(i, j),
    )!;
    solid.push([points[i], points[k]]);
    todo.push([i + 1, k - 1], [k + 1, j]);
  }
  return new Set(
    normal
      .filter((p) => solid.some(([a, b]) => (a < p.a && p.a < b && b < p.b) || (p.a < a && a < p.b && p.b < b)))
      .map((p) => pairKey(p.a, p.b)),
  );
}
