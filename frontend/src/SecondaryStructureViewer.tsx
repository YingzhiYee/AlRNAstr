import { PointerEvent, WheelEvent, useMemo, useState } from "react";

interface SecondaryStructureViewerProps {
  label: string;
  sequence: string;
  dotBracket: string;
}

interface StructureNode {
  base: string;
  index: number;
  sourceIndex: number;
  structureChar: "." | "(" | ")";
  x: number;
  y: number;
}

interface ParsedStructure {
  nodes: StructureNode[];
  pairs: Array<[number, number]>;
  mode: "strict" | "annotated";
  skippedAnnotationChars: number;
}

const BASE_COLORS: Record<string, { fill: string; stroke: string }> = {
  A: { fill: "#cf3f9c", stroke: "#8d2870" },
  U: { fill: "#3f237e", stroke: "#241149" },
  G: { fill: "#5aa4c8", stroke: "#34708d" },
  C: { fill: "#f0d05d", stroke: "#aa8f2d" },
  "•": { fill: "#d8ccac", stroke: "#8b8064" },
  "‹": { fill: "#5aa4c8", stroke: "#34708d" },
  "›": { fill: "#cf3f9c", stroke: "#8d2870" }
};

const STANDARD_DOT_BRACKET = new Set([".", "(", ")"]);
const LOOP_RADIUS = 58;
const STEM_GAP = 104;
const ROW_GAP = 42;

function cleanSequence(sequence: string) {
  return sequence.replace(/[^ACGUT]/gi, "").toUpperCase().replaceAll("T", "U");
}

function extractStructureSymbols(dotBracket: string) {
  return Array.from(dotBracket).filter((char) => STANDARD_DOT_BRACKET.has(char)) as Array<"." | "(" | ")">;
}

function parsePairs(chars: Array<"." | "(" | ")">) {
  const stack: number[] = [];
  const pairs: Array<[number, number]> = [];

  chars.forEach((char, index) => {
    if (char === "(") {
      stack.push(index);
    }
    if (char === ")") {
      const start = stack.pop();
      if (start !== undefined) {
        pairs.push([start, index]);
      }
    }
  });

  return pairs;
}

function loopCoordinates(count: number, centerX: number, centerY: number, upward = true) {
  if (count === 1) {
    return [{ x: centerX, y: centerY + (upward ? -LOOP_RADIUS : LOOP_RADIUS) }];
  }

  return Array.from({ length: count }, (_, index) => {
    const start = upward ? Math.PI * 1.08 : -Math.PI * 1.08;
    const end = upward ? Math.PI * -0.08 : Math.PI * 0.08;
    const angle = start + ((end - start) * index) / Math.max(1, count - 1);
    return {
      x: centerX + Math.cos(angle) * LOOP_RADIUS,
      y: centerY + Math.sin(angle) * LOOP_RADIUS
    };
  });
}

function buildStemLoopLayout(chars: Array<"." | "(" | ")">, bases: string[]): StructureNode[] {
  const pairMap = new Map<number, number>();
  parsePairs(chars).forEach(([left, right]) => {
    pairMap.set(left, right);
    pairMap.set(right, left);
  });

  const nodes = chars.map((structureChar, index) => ({
    base: bases[index] ?? "N",
    index,
    sourceIndex: index,
    structureChar,
    x: 0,
    y: 0
  }));

  let cursorY = 0;
  let index = 0;

  while (index < chars.length) {
    const partner = pairMap.get(index);

    if (partner !== undefined && partner > index) {
      const stemPairs: Array<[number, number]> = [];
      let left = index;
      let right = partner;

      while (left < right && pairMap.get(left) === right) {
        stemPairs.push([left, right]);
        left += 1;
        right -= 1;
      }

      stemPairs.forEach(([leftIndex, rightIndex], offset) => {
        nodes[leftIndex].x = -STEM_GAP / 2;
        nodes[leftIndex].y = cursorY + offset * ROW_GAP;
        nodes[rightIndex].x = STEM_GAP / 2;
        nodes[rightIndex].y = cursorY + offset * ROW_GAP;
      });

      cursorY += stemPairs.length * ROW_GAP;

      const loopStart = stemPairs[stemPairs.length - 1][0] + 1;
      const loopEnd = stemPairs[stemPairs.length - 1][1] - 1;
      const loopIndices = Array.from({ length: Math.max(0, loopEnd - loopStart + 1) }, (_, offset) => loopStart + offset);
      const loopCoords = loopCoordinates(loopIndices.length, 0, cursorY, true);
      loopIndices.forEach((loopIndex, offset) => {
        nodes[loopIndex].x = loopCoords[offset].x;
        nodes[loopIndex].y = loopCoords[offset].y;
      });

      cursorY += loopIndices.length > 0 ? LOOP_RADIUS * 1.3 : ROW_GAP * 0.5;
      index = partner + 1;
      continue;
    }

    const unpairedStart = index;
    const unpairedIndices: number[] = [];
    while (index < chars.length) {
      const currentPartner = pairMap.get(index);
      if (currentPartner !== undefined && currentPartner > index) {
        break;
      }
      if (currentPartner === undefined) {
        unpairedIndices.push(index);
      }
      index += 1;
    }

    const coords = loopCoordinates(unpairedIndices.length, 0, cursorY + LOOP_RADIUS * 0.4, unpairedStart === 0);
    unpairedIndices.forEach((unpairedIndex, offset) => {
      nodes[unpairedIndex].x = coords[offset].x;
      nodes[unpairedIndex].y = coords[offset].y;
    });
    cursorY += Math.max(ROW_GAP, LOOP_RADIUS);
  }

  const centerX = nodes.reduce((sum, node) => sum + node.x, 0) / Math.max(1, nodes.length);
  const centerY = nodes.reduce((sum, node) => sum + node.y, 0) / Math.max(1, nodes.length);
  return nodes.map((node) => ({ ...node, x: node.x - centerX, y: node.y - centerY }));
}

function parseStructure(sequence: string, dotBracket: string): ParsedStructure {
  const sequenceBases = cleanSequence(sequence).split("");
  const structureChars = extractStructureSymbols(dotBracket);
  const rawChars = Array.from(dotBracket);
  const skippedAnnotationChars = rawChars.filter((char) => !STANDARD_DOT_BRACKET.has(char) && !/\s/.test(char)).length;
  const isStrict = skippedAnnotationChars === 0 && sequenceBases.length === structureChars.length;
  const bases = isStrict ? sequenceBases : structureChars.map((char) => (char === "." ? "•" : char === "(" ? "‹" : "›"));
  const nodes = buildStemLoopLayout(structureChars, bases);

  return {
    nodes,
    pairs: parsePairs(structureChars),
    mode: isStrict ? "strict" : "annotated",
    skippedAnnotationChars
  };
}

function viewBoxFor(nodes: StructureNode[]) {
  if (nodes.length === 0) {
    return "-220 -220 440 440";
  }
  const xs = nodes.map((node) => node.x);
  const ys = nodes.map((node) => node.y);
  const minX = Math.min(...xs) - 100;
  const maxX = Math.max(...xs) + 100;
  const minY = Math.min(...ys) - 100;
  const maxY = Math.max(...ys) + 100;
  return `${minX} ${minY} ${maxX - minX} ${maxY - minY}`;
}

export function SecondaryStructureViewer({ label, sequence, dotBracket }: SecondaryStructureViewerProps) {
  const parsed = useMemo(() => parseStructure(sequence, dotBracket), [sequence, dotBracket]);
  const nodeByIndex = useMemo(() => new Map(parsed.nodes.map((node) => [node.index, node])), [parsed.nodes]);
  const baseViewBox = useMemo(() => viewBoxFor(parsed.nodes), [parsed.nodes]);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragStart, setDragStart] = useState<{ x: number; y: number; panX: number; panY: number } | null>(null);

  function zoom(delta: number) {
    setScale((value) => Math.min(3, Math.max(0.45, Number((value + delta).toFixed(2)))));
  }

  function handleWheel(event: WheelEvent<SVGSVGElement>) {
    event.preventDefault();
    zoom(event.deltaY > 0 ? -0.08 : 0.08);
  }

  function handlePointerDown(event: PointerEvent<SVGSVGElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragStart({ x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y });
  }

  function handlePointerMove(event: PointerEvent<SVGSVGElement>) {
    if (!dragStart) {
      return;
    }
    setPan({
      x: dragStart.panX + (event.clientX - dragStart.x) / scale,
      y: dragStart.panY + (event.clientY - dragStart.y) / scale
    });
  }

  function endDrag() {
    setDragStart(null);
  }

  function resetView() {
    setScale(1);
    setPan({ x: 0, y: 0 });
  }

  return (
    <div className="structure-card">
      <div className="structure-toolbar">
        <div>
          <div className="structure-title">{label}</div>
          <p>
            {parsed.nodes.length} structure symbols · {parsed.pairs.length} base pairs ·{" "}
            {parsed.mode === "strict" ? "sequence-mapped" : "annotation schematic"}
          </p>
        </div>
        <div className="structure-actions" aria-label={`${label} view controls`}>
          <button type="button" onClick={() => zoom(-0.15)} aria-label={`Zoom out ${label}`}>
            -
          </button>
          <span>{Math.round(scale * 100)}%</span>
          <button type="button" onClick={() => zoom(0.15)} aria-label={`Zoom in ${label}`}>
            +
          </button>
          <button type="button" onClick={resetView}>
            Reset
          </button>
        </div>
      </div>
      {parsed.mode === "annotated" && (
        <div className="structure-note">
          注释示意图：这条记录的结构长度或字符与完整 sequence 不严格匹配，因此按 dot-bracket 结构符号绘制 stem-loop，不强行映射完整碱基序列。
          {parsed.skippedAnnotationChars > 0 ? ` ${parsed.skippedAnnotationChars} 个注释字符保留在原文中。` : ""}
        </div>
      )}
      <div className="structure-canvas">
        <svg
          role="img"
          aria-label={`${label} secondary structure`}
          viewBox={baseViewBox}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <g transform={`translate(${pan.x} ${pan.y}) scale(${scale})`}>
            {parsed.nodes.slice(1).map((node, index) => {
              const previous = parsed.nodes[index];
              return (
                <line
                  className="backbone-line"
                  key={`backbone-${node.index}`}
                  x1={previous.x}
                  y1={previous.y}
                  x2={node.x}
                  y2={node.y}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            {parsed.pairs.map(([left, right]) => {
              const leftNode = nodeByIndex.get(left);
              const rightNode = nodeByIndex.get(right);
              if (!leftNode || !rightNode) {
                return null;
              }
              return (
                <line
                  className="pair-line"
                  key={`${left}-${right}`}
                  x1={leftNode.x}
                  y1={leftNode.y}
                  x2={rightNode.x}
                  y2={rightNode.y}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            {parsed.nodes.map((node) => {
              const color = BASE_COLORS[node.base] ?? BASE_COLORS["•"];
              const shouldLabel = node.index === 0 || (node.index + 1) % 10 === 0 || node.index === parsed.nodes.length - 1;
              return (
                <g key={node.index} className={parsed.mode === "strict" ? "base-node" : "base-node schematic-node"}>
                  {shouldLabel && (
                    <>
                      <circle className="index-dot" cx={node.x - 25} cy={node.y} r="3.5" />
                      <text className="index-label" x={node.x - 34} y={node.y + 5} textAnchor="end">
                        {node.index + 1}
                      </text>
                    </>
                  )}
                  <circle cx={node.x} cy={node.y} r="15" fill={color.fill} stroke={color.stroke} strokeWidth="3" />
                  <text x={node.x} y={node.y + 6} textAnchor="middle">
                    {node.base}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>
      <details className="dotbracket-details">
        <summary>Raw dot-bracket annotation</summary>
        <pre>{dotBracket}</pre>
      </details>
    </div>
  );
}
