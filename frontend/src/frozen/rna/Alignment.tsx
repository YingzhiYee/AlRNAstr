import { Select } from "../Select";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Legend, useComparison, fateLabel } from "./comparison";

type Column = {
  role: string;
  pos: number | null;
  idx: (number | undefined)[];
  ids: string[];
};
type Maps = ReturnType<typeof useComparison>["maps"];
export function columns(maps: Maps) {
  // DBN stays indexed by the original residue order, even when chains swap.
  const groups = new Map<string, Map<string, Column & { rank: number }>>();
  maps.forEach(({ s, ids }, n) => {
    let last = 0,
      role = "";
    s.residues.forEach((r, i) => {
      if (role !== r.chain_role) {
        role = r.chain_role;
        last = 0;
      }
      if (!groups.has(role)) groups.set(role, new Map());
      const g = groups.get(role)!;
      const pos = r.ref_pos;
      const k =
        pos == null || g.get(String(pos))?.idx[n] != null
          ? "local" + n + "/" + i
          : String(pos);
      if (pos != null) last = pos;
      if (!g.has(k))
        g.set(k, {
          role,
          pos,
          idx: Array(maps.length).fill(undefined),
          ids: [],
          rank: pos ?? last + 0.5,
        });
      const col = g.get(k)!;
      col.idx[n] = i;
      col.ids.push(ids[i]);
    });
  });
  return [...groups.values()].flatMap((g) =>
    [...g.values()].sort((a, b) => a.rank - b.rank),
  );
}
function Track({ maps, caption }: { maps: Maps; caption: string }) {
  const {
    visible,
    fate,
    shared,

    comparison,
    focus,
    select,
    hover,
    setHover,
  } = useComparison();
  const cols = useMemo(() => columns(maps), [maps]);
  const host = useRef<HTMLDivElement>(null);
  const [per, setPer] = useState(60),
    [start, setStart] = useState(0),
    [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      setPer(
        Math.max(
          10,
          Math.min(100, Math.floor((e.contentRect.width - 83) / 120) * 10),
        ),
      ),
    );
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  const blocks = useMemo(() => {
    const list: Column[][] = [];
    for (const c of cols) {
      const row = list[list.length - 1];
      if (
        !row ||
        row.length >= per ||
        row[0].role !== c.role ||
        c.pos !== Number(row[row.length - 1].pos) + 1
      )
        list.push([c]);
      else row.push(c);
    }
    return list;
  }, [cols, per]);
  const size = open ? Math.min(10, blocks.length) : 1;
  const page = Math.max(0, Math.min(start, blocks.length - size));
  const two = maps.length === 2;
  const mismatch =
    two &&
    cols.some(
      (c) =>
        c.idx.every((i) => i != null) &&
        maps[0].s.residues[c.idx[0]!].parent_base !==
          maps[1].s.residues[c.idx[1]!].parent_base,
    );
  const layout = mismatch
    ? ["Seq A", "State A", "Seq B", "State B"]
    : two
      ? ["Sequence", "State A", "State B"]
      : ["Sequence", "DBN"];
  const active = focus?.keys[0];
  useEffect(() => {
    if (!active) return;
    const at = blocks.findIndex((b) => b.some((c) => c.ids.includes(active)));
    if (at >= 0) setStart((old) => (at < old || at >= old + size ? at : old));
  }, [active, blocks, size]);
  const changed = blocks.map((b) =>
    b.some((c) => c.ids.some((k) => visible.has(k))),
  );
  const sources = [...new Set(maps.map((m) => m.dbn!.source))];
  return (
    <div className="aligned-track" ref={host}>
      <div className="alignment-controls">
        <span>
          {caption}
          {sources.join(" / ")} · {cols.length.toLocaleString("en-US")} columns
        </span>
        {blocks.length > 1 && (
          <div>
            <button
              onClick={() => setStart(Math.max(0, page - size))}
              disabled={!page}
              aria-label="Previous sequence block"
            >
              ←
            </button>
            <Select
              name="Sequence range"
              className="range-field"
              value={String(page)}
              onChange={(v) => setStart(Number(v))}
              options={blocks.map((b, i) => ({
                value: String(i),
                disabled: i > blocks.length - size,
                label: `${b[0].role} · ${b[0].pos ?? "–"}–${b[b.length - 1].pos ?? "–"}${changed[i] ? " •" : ""}`,
              }))}
            />
            <button
              onClick={() => setStart(page + size)}
              disabled={page + size >= blocks.length}
              aria-label="Next sequence block"
            >
              →
            </button>
            <button
              aria-expanded={open}
              onClick={() => {
                setOpen(!open);
                setStart(page);
              }}
            >
              {open ? "Collapse" : "Expand"}
            </button>
          </div>
        )}
      </div>
      {blocks.length > 1 && (
        <div className="block-track">
          {blocks.map((b, j) => (
            <button
              key={j}
              className={changed[j] ? "has-change" : ""}
              aria-pressed={j >= page && j < page + size}
              title={b[0].role + " · " + (b[0].pos ?? "unmapped")}
              aria-label={"Block " + (j + 1)}
              onClick={() => setStart(j)}
            />
          ))}
        </div>
      )}
      {blocks.slice(page, page + size).map((block, j) => (
        <div className="aligned-row" key={page + j}>
          <div className="align-label">
            <small>{block[0].role}</small>
            {layout.map((x) => (
              <span key={x} className={x.endsWith(" A") ? "side-a" : x.endsWith(" B") ? "side-b" : undefined}>
                {x}
              </span>
            ))}
          </div>
          {block.map((c, i) => {
            const seq = maps.map((m, n) =>
              c.idx[n] == null ? "-" : m.s.residues[c.idx[n]!].parent_base,
            );
            const db = maps.map((m, n) =>
              c.idx[n] == null ? "-" : m.dbn!.text[c.idx[n]!],
            );
            const chars = mismatch
              ? [seq[0], db[0], seq[1], db[1]]
              : two
                ? [seq[0] === "-" ? seq[1] : seq[0], ...db]
                : [seq[0], db[0]];
            const k = c.ids[0],
              f = visible.get(k),
              gap = !shared(k);
            const title =
              c.role +
              " · " +
              (c.pos ?? "unmapped") +
              (gap ? " · outside comparison" : "") +
              (fate.has(k)
                ? " · " + fateLabel(fate.get(k)!, comparison?.unordered)
                : "");
            const tick =
              i === 0 ||
              (c.pos != null &&
                c.pos % 10 === 0 &&
                i >= 4 &&
                i < block.length - 2);
            const selected = c.ids.some((x) => focus?.keys.includes(x));
            return (
              <button
                key={i}
                className={[
                  "base-cell",
                  f ? "f-" + f : "",
                  gap ? "gap" : "",
                  c.ids.includes(hover) ? "hovered" : "",
                ].join(" ")}
                data-pos={c.idx[0]}
                data-key={k}
                aria-pressed={selected}
                title={title}
                aria-label={title + " " + chars.join(" ")}
                onMouseEnter={() => setHover(k)}
                onMouseLeave={() => setHover("")}
                onClick={(e) => {
                  const row = Number(
                    (e.target as HTMLElement).dataset.row ?? 0,
                  );
                  const side = mismatch ? Math.floor(row / 2) : row - 1;
                  const id =
                    side >= 0 && c.idx[side] != null
                      ? maps[side].ids[c.idx[side]!]
                      : k;
                  select({ keys: [id] }, true);
                }}
              >
                <small>{tick ? (c.pos ?? "–") : ""}</small>
                {chars.map((x, l) => (
                  <span
                    data-row={l}
                    key={l}
                    className={
                      x === "-"
                        ? "absent"
                        : mismatch && seq[0] !== seq[1] && l % 2 === 0
                          ? "variant"
                          : ""
                    }
                  >
                    {x}
                  </span>
                ))}
              </button>
            );
          })}
        </div>
      ))}
      <div className="align-note">
        {mismatch && "Sequence differences are underlined. "}
        Gray positions are outside the common range. Dashes mark missing bases.
      </div>
    </div>
  );
}
export function Alignment() {
  const { maps, visible } = useComparison();
  const dropped = maps.reduce((sum, m) => sum + m.s.n_dbn_dropped_pairs, 0);
  return (
    <section
      className="alignment"
      id="sec-sequence"
      aria-label="Sequence and secondary structure"
    >
      <header>
        <h2>Sequence &amp; secondary structure</h2>
        <Legend fates={[...visible.values()]} />
      </header>
      <Track caption="" maps={maps} />
      <p>
        Colors show sites whose base pairs differ.{" "}
        {dropped > 0 && (
          <>
            The diagrams include {dropped} additional base pair(s) omitted
            from the notation.{" "}
          </>
        )}
        Select a column to locate it in both diagrams.
      </p>
      <details className="full-notation">
        <summary>Sequences &amp; notation for this view</summary>
        {maps.map(({ s }, i) => (
          <div key={s.state_id}>
            <b>
              State {i ? "B" : "A"} · {s.state_id}
            </b>
            <code>{s.sequence}</code>
            <code>{s.dbn}</code>
          </div>
        ))}
        <p>
          &amp; separates chains or discontinuous blocks and has no base
          position.
        </p>
      </details>
    </section>
  );
}
