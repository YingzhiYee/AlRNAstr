import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><div id=plot></div>", { url: "http://localhost" });
global.window = dom.window;
global.document = dom.window.document;
global.SVGElement = dom.window.SVGElement;
Object.defineProperty(dom.window.SVGElement.prototype, "transform", {
  value: { baseVal: { consolidate: () => null } },
});
const fornac = (await import("fornac")).default;

function pairsFromDbn(dbn) {
  const open = "([{<";
  const close = ")]}>";
  const stacks = Object.fromEntries([...open].map(symbol => [symbol, []]));
  const pairs = new Set();
  let position = 0;
  for (const symbol of dbn) {
    if (symbol === "&") { position += 2; continue; }
    position++;
    const opening = open.indexOf(symbol);
    const closing = close.indexOf(symbol);
    if (opening >= 0) stacks[symbol].push(position);
    if (closing >= 0) {
      const start = stacks[open[closing]].pop();
      if (!start) throw new Error("Unbalanced DBN");
      pairs.add(`${start}-${position}`);
    }
  }
  return pairs;
}

const dir = fileURLToPath(new URL("../data_release/snapshot/records/", import.meta.url));
const files = (await fs.readdir(dir)).filter(name => name.endsWith(".json"));
const failures = [];
let states = 0;
const start = Date.now();
for (const file of files) {
  const record = JSON.parse(await fs.readFile(`${dir}/${file}`, "utf8"));
  for (const state of record.states) {
    states++;
    const host = document.getElementById("plot");
    host.replaceChildren();
    const symbols = state.secondary_structure.dbn.replaceAll("&", "");
    let sequence = "", structure = "", previous = null;
    state.residues.forEach((residue, index) => {
      if (previous && previous !== residue.chain_id) { sequence += "&"; structure += "&"; }
      sequence += residue.parent_base || "N";
      structure += symbols[index];
      previous = residue.chain_id;
    });
    try {
      const plot = new fornac.FornaContainer("#plot", { applyForce: false, initialSize: [600, 400] });
      plot.addRNA(structure, { sequence });
      const nodes = [...host.querySelectorAll('circle.node[node_type="nucleotide"]')];
      const displayed = nodes.map(node => node.parentNode.querySelector("text").firstChild.nodeValue).join("");
      if (nodes.length !== state.residues.length || displayed !== sequence.replaceAll("&", "")) {
        throw new Error("Rendered nucleotide order differs from the state residue list");
      }
      const graph = Object.values(plot.rnas)[0];
      const expected = pairsFromDbn(structure);
      const actual = new Set();
      for (let i = 1; i < graph.pairtable.length; i++) {
        if (graph.pairtable[i] > i) actual.add(`${i}-${graph.pairtable[i]}`);
      }
      for (const [i, j] of graph.pseudoknotPairs) actual.add(`${i}-${j}`);
      if (actual.size !== expected.size || [...expected].some(pair => !actual.has(pair))) {
        failures.push({ record_id: record.record_id, state_id: state.state_id,
          expected: expected.size, actual: actual.size,
          missing: [...expected].filter(pair => !actual.has(pair)).slice(0, 5) });
      }
      plot.force.stop();
    } catch (error) {
      failures.push({ record_id: record.record_id, state_id: state.state_id, error: String(error) });
    }
  }
}
console.log(JSON.stringify({ states, failures, seconds: (Date.now() - start) / 1000 }, null, 2));
process.exit(failures.length ? 1 : 0);
