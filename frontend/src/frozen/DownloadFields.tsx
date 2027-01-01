const GROUPS: [string, [string, string][]][] = [
  [
    "Identity",
    [
      ["record_id", "Transition record ID (TRS…)."],
      ["rna_id", "Molecule ID."],
      ["name", "Molecule name."],
      ["organism", "Source organism."],
      ["rna_type", "RNA type."],
      ["system_class", "Biological system class."],
      ["sequence_length", "Length of the reference sequence in nucleotides."],
      ["snapshot_id, release", "Dataset version and release code."],
    ],
  ],
  [
    "Structures and coverage",
    [
      ["sources", "Structure source categories of the two states, separated by “ | ”."],
      ["pdb_ids", "PDB entries used by either state."],
      ["partial", "True when the two states record different ranges and the counts cover the shared part."],
      ["segment_total", "Number of display segments."],
      ["evidence_basis", "Basis of the structural comparison."],
      ["membership_mode", "ordered: the A to B direction is meaningful. unordered: it is not."],
    ],
  ],
  [
    "Pair counts",
    [
      ["delta_bp", "Normal pairs present in exactly one state."],
      ["delta_ext", "The same difference over all adopted pairs."],
      ["n_gained, n_lost, n_shared", "Normal pairs only in B, only in A and in both."],
      ["n_comparable", "n_gained + n_lost + n_shared."],
      ["delta_bp_norm", "delta_bp / n_comparable."],
      ["change_metric", "pair_level, or element_level when pairs were not tested one by one."],
      ["metric_version", "Version of the counting rule."],
    ],
  ],
  [
    "Trigger, function and evidence",
    [
      ["trigger_type", "Condition that drives the transition."],
      ["mechanism_class", "Curated mechanism category. It may be empty or undetermined."],
      ["fc_status", "tested, inferred_only or not_tested."],
      ["fc_change", "increase, decrease or switch, B relative to A. Empty when not tested."],
      ["evidence_count", "Evidence entries attached to the record."],
    ],
  ],
];

export function DownloadFields() {
  return (
    <section className="field-guide">
      <div className="section-title">
        <p className="kicker">Data dictionary</p>
        <h2>Summary columns</h2>
        <p>
          The CSV and JSON summaries share these fields. A record JSON adds both states with sequences, dot-bracket
          strings and pairs, the comparisons, function, evidence and citations. Its pair lists include noncanonical
          pairs, flagged with is_normal = false. Descriptive fields are in Chinese, each with its English in a field
          ending in _en.
        </p>
      </div>
      {GROUPS.map(([name, fields], i) => (
        <details key={name} open={i === 0}>
          <summary>
            {name} <span>{fields.length}</span>
          </summary>
          <dl>
            {fields.map(([field, meaning]) => (
              <div key={field}>
                <dt>
                  <code>{field}</code>
                </dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
        </details>
      ))}
    </section>
  );
}
