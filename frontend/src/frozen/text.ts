/** Display wording for values that are empty, unclassified or stored in Chinese in the release. */
/** Category codes of the database that do not read as English once the underscores are gone. */
const WORDS: Record<string, string> = {
  utr_3prime: "3′ UTR",
  utr_5prime: "5′ UTR",
  viral_utr: "viral UTR",
  pre_miRNA: "pre-miRNA",
  miRNA_precursor: "miRNA precursor",
  pre_mRNA: "pre-mRNA",
  ncRNA_other: "other ncRNA",
  other_RNA: "other RNA",
  rna_partner: "RNA partner",
};

export function label(value: string | null | undefined): string {
  if (!value) return "—";
  if (value === "unknown" || value === "undetermined") return "Unspecified";
  return WORDS[value] ?? value.replaceAll("_", " ");
}

const SOURCES: Record<string, string> = {
  实验结构: "Experimental structure",
  探针推断: "Probing inference",
  纯计算: "Computational",
  来源未证: "Unverified source",
  // the wording of structure_source_en, shown with the names used by the filters
  "experimental structure": "Experimental structure",
  "probe-inferred": "Probing inference",
  "purely computational": "Computational",
  "source unverified": "Unverified source",
};
export const sourceName = (value: string | null | undefined) =>
  value ? (SOURCES[value] ?? value) : "—";

export function stateName(stateClass: string | null | undefined, index: number) {
  if (!stateClass || stateClass === "unknown") return "State " + (index ? "B" : "A");
  const words = stateClass.replaceAll("_", " ");
  return words[0].toUpperCase() + words.slice(1) + " state";
}

/** The data note says an empty function value does not mean there was no change. */
export function effectText(status: string, value: string | null) {
  if (value) return value;
  if (status === "not_tested") return "Not tested";
  if (status === "inferred_only") return "No measured value (inferred)";
  return "No value transcribed in this release";
}

/** Figure lists arrive as JSON array text. */
export function figureList(value: string | null): string {
  if (!value) return "";
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.join(", ") : String(parsed);
  } catch {
    return value;
  }
}

/** Curation notes at the end of a molecule summary are not reader text. */
export const readerText = (value: string | undefined) =>
  (value ?? "").replace(/\s*\(RNA element\/case as titled in the source paper; staging [A-Z0-9_]+\)\.?/, "");

/** Marks text that is still Chinese, so it is read and shaped correctly. */
export const textLang = (value: string | null | undefined) =>
  value && /[\u3400-\u9fff]/.test(value) ? "zh-CN" : undefined;

export const joinKnown = (...parts: (string | null | undefined | false)[]) =>
  parts.filter(Boolean).join(" · ");
