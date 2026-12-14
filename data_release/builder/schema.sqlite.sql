PRAGMA foreign_keys = ON;

-- This is a query model for a frozen candidate snapshot. The original JSON
-- bytes remain the source of truth in transition_record.raw_json_blob.
CREATE TABLE dataset_snapshot (
    snapshot_id TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('candidate', 'public')),
    schema_sha256 TEXT NOT NULL,
    summary_sha256 TEXT NOT NULL,
    record_count INTEGER NOT NULL CHECK (record_count >= 0)
);

CREATE TABLE rna (
    snapshot_id TEXT NOT NULL,
    rna_id TEXT NOT NULL,
    name TEXT NOT NULL,
    rna_type TEXT,
    organism TEXT,
    taxid INTEGER,
    rfam_acc TEXT,
    identity_scope TEXT,
    PRIMARY KEY (snapshot_id, rna_id),
    FOREIGN KEY (snapshot_id) REFERENCES dataset_snapshot(snapshot_id)
);

CREATE TABLE rna_sequence (
    snapshot_id TEXT NOT NULL,
    seq_id TEXT NOT NULL,
    rna_id TEXT NOT NULL,
    sequence TEXT NOT NULL,
    seq_kind TEXT NOT NULL,
    sequence_length INTEGER NOT NULL CHECK (sequence_length >= 0),
    PRIMARY KEY (snapshot_id, seq_id),
    FOREIGN KEY (snapshot_id, rna_id) REFERENCES rna(snapshot_id, rna_id)
);

CREATE TABLE transition_record (
    snapshot_id TEXT NOT NULL,
    record_id TEXT NOT NULL,
    rna_id TEXT NOT NULL,
    schema_version TEXT NOT NULL,
    provisional INTEGER NOT NULL CHECK (provisional IN (0, 1)),
    review_status TEXT NOT NULL,
    pair_type TEXT NOT NULL,
    trigger_type TEXT NOT NULL,
    trigger_detail TEXT,
    change_metric TEXT NOT NULL,
    causal_link TEXT,
    mechanism_class TEXT,
    is_negative_control INTEGER CHECK (is_negative_control IN (0, 1)),
    raw_sha256 TEXT NOT NULL,
    raw_json_blob BLOB NOT NULL,
    processing_meta_json TEXT,
    PRIMARY KEY (snapshot_id, record_id),
    FOREIGN KEY (snapshot_id, rna_id) REFERENCES rna(snapshot_id, rna_id)
);

CREATE TABLE state (
    snapshot_id TEXT NOT NULL,
    state_id TEXT NOT NULL,
    source_type TEXT NOT NULL,
    structure_basis TEXT NOT NULL,
    state_class TEXT,
    pdb_id TEXT,
    pdb_role TEXT,
    method TEXT,
    resolution REAL,
    construct_note TEXT,
    PRIMARY KEY (snapshot_id, state_id),
    FOREIGN KEY (snapshot_id) REFERENCES dataset_snapshot(snapshot_id)
);

-- The ordinal is the source JSON array order. It supports future 3+ state records.
CREATE TABLE transition_state (
    snapshot_id TEXT NOT NULL,
    record_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    state_id TEXT NOT NULL,
    PRIMARY KEY (snapshot_id, record_id, ordinal),
    UNIQUE (snapshot_id, record_id, state_id),
    FOREIGN KEY (snapshot_id, record_id) REFERENCES transition_record(snapshot_id, record_id),
    FOREIGN KEY (snapshot_id, state_id) REFERENCES state(snapshot_id, state_id)
);

CREATE TABLE state_chain (
    snapshot_id TEXT NOT NULL,
    state_id TEXT NOT NULL,
    chain_id TEXT NOT NULL,
    chain_role TEXT NOT NULL,
    label_asym_id TEXT,
    copy_index INTEGER,
    seq_id TEXT,
    PRIMARY KEY (snapshot_id, state_id, chain_id),
    FOREIGN KEY (snapshot_id, state_id) REFERENCES state(snapshot_id, state_id),
    FOREIGN KEY (snapshot_id, seq_id) REFERENCES rna_sequence(snapshot_id, seq_id)
);

CREATE TABLE state_residue (
    snapshot_id TEXT NOT NULL,
    state_id TEXT NOT NULL,
    chain_id TEXT NOT NULL,
    auth_seq_id INTEGER NOT NULL,
    ins_code TEXT NOT NULL DEFAULT '',
    chain_role TEXT NOT NULL,
    ref_seq_id TEXT,
    ref_pos INTEGER,
    mapping_method TEXT,
    mapping_confidence REAL,
    is_observed INTEGER CHECK (is_observed IN (0, 1)),
    is_polymer INTEGER CHECK (is_polymer IN (0, 1)),
    PRIMARY KEY (snapshot_id, state_id, chain_id, auth_seq_id, ins_code),
    FOREIGN KEY (snapshot_id, state_id, chain_id) REFERENCES state_chain(snapshot_id, state_id, chain_id),
    FOREIGN KEY (snapshot_id, ref_seq_id) REFERENCES rna_sequence(snapshot_id, seq_id)
);

CREATE TABLE state_ligand (
    snapshot_id TEXT NOT NULL,
    state_id TEXT NOT NULL,
    lig_id TEXT NOT NULL,
    name TEXT,
    ligand_class TEXT,
    ligand_role TEXT,
    PRIMARY KEY (snapshot_id, state_id, lig_id),
    FOREIGN KEY (snapshot_id, state_id) REFERENCES state(snapshot_id, state_id)
);

-- Display DBN is separate from an adopted pair annotation. Their ss_id and
-- n_pairs_formal values do not always agree in the current data.
CREATE TABLE display_secondary_structure (
    snapshot_id TEXT NOT NULL,
    state_id TEXT NOT NULL,
    ss_id TEXT NOT NULL,
    dbn TEXT,
    n_nts INTEGER,
    n_pairs_formal INTEGER,
    extraction_method TEXT,
    claim_origin TEXT,
    PRIMARY KEY (snapshot_id, state_id),
    FOREIGN KEY (snapshot_id, state_id) REFERENCES state(snapshot_id, state_id)
);

CREATE TABLE structure_annotation (
    snapshot_id TEXT NOT NULL,
    state_id TEXT NOT NULL,
    ss_id TEXT NOT NULL,
    role TEXT,
    tool TEXT NOT NULL,
    extraction_method TEXT NOT NULL,
    claim_origin TEXT NOT NULL,
    representation_level TEXT NOT NULL,
    review_status TEXT,
    PRIMARY KEY (snapshot_id, state_id, ss_id),
    FOREIGN KEY (snapshot_id, state_id) REFERENCES state(snapshot_id, state_id)
);

CREATE TABLE annotation_pair (
    snapshot_id TEXT NOT NULL,
    state_id TEXT NOT NULL,
    ss_id TEXT NOT NULL,
    tier TEXT NOT NULL CHECK (tier IN ('formal', 'extended')),
    chain_role_a TEXT NOT NULL,
    ref_pos_a INTEGER NOT NULL,
    chain_role_b TEXT NOT NULL,
    ref_pos_b INTEGER NOT NULL,
    source_chain_a TEXT NOT NULL,
    source_chain_b TEXT NOT NULL,
    bp_family TEXT,
    lw_class TEXT,
    is_pseudoknot INTEGER CHECK (is_pseudoknot IN (0, 1)),
    is_cross_chain INTEGER CHECK (is_cross_chain IN (0, 1)),
    PRIMARY KEY (snapshot_id, state_id, ss_id, tier, chain_role_a, ref_pos_a, chain_role_b, ref_pos_b),
    FOREIGN KEY (snapshot_id, state_id, ss_id) REFERENCES structure_annotation(snapshot_id, state_id, ss_id)
);

-- cite_id, ev_id and prov_id are source IDs, not guaranteed global keys.
CREATE TABLE citation (
    snapshot_id TEXT NOT NULL,
    record_id TEXT NOT NULL,
    cite_id TEXT NOT NULL,
    doi TEXT,
    pmid INTEGER,
    title TEXT,
    journal TEXT,
    publication_year INTEGER,
    authors TEXT,
    PRIMARY KEY (snapshot_id, record_id, cite_id),
    FOREIGN KEY (snapshot_id, record_id) REFERENCES transition_record(snapshot_id, record_id)
);

CREATE TABLE evidence (
    snapshot_id TEXT NOT NULL,
    record_id TEXT NOT NULL,
    ev_id TEXT NOT NULL,
    cite_id TEXT,
    ev_type TEXT NOT NULL,
    source_class TEXT NOT NULL,
    strength TEXT,
    function_strength TEXT,
    locator TEXT,
    description TEXT NOT NULL,
    PRIMARY KEY (snapshot_id, record_id, ev_id),
    FOREIGN KEY (snapshot_id, record_id) REFERENCES transition_record(snapshot_id, record_id),
    FOREIGN KEY (snapshot_id, record_id, cite_id) REFERENCES citation(snapshot_id, record_id, cite_id)
);

-- Use after curator review to identify the exact paper supporting each state.
CREATE TABLE state_citation (
    snapshot_id TEXT NOT NULL,
    record_id TEXT NOT NULL,
    state_id TEXT NOT NULL,
    cite_id TEXT NOT NULL,
    relationship TEXT NOT NULL,
    PRIMARY KEY (snapshot_id, record_id, state_id, cite_id, relationship),
    FOREIGN KEY (snapshot_id, record_id, state_id) REFERENCES transition_state(snapshot_id, record_id, state_id),
    FOREIGN KEY (snapshot_id, record_id, cite_id) REFERENCES citation(snapshot_id, record_id, cite_id)
);

CREATE TABLE provenance_revision (
    snapshot_id TEXT NOT NULL,
    record_id TEXT NOT NULL,
    prov_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    generated_at TEXT NOT NULL,
    generated_by TEXT NOT NULL,
    reason TEXT,
    raw_json TEXT NOT NULL,
    PRIMARY KEY (snapshot_id, record_id, prov_id, revision),
    FOREIGN KEY (snapshot_id, record_id) REFERENCES transition_record(snapshot_id, record_id)
);

CREATE TABLE structure_source (
    snapshot_id TEXT NOT NULL,
    record_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    source_role TEXT NOT NULL,
    source_path TEXT NOT NULL,
    sha256 TEXT,
    recoverable INTEGER CHECK (recoverable IN (0, 1)),
    PRIMARY KEY (snapshot_id, record_id, ordinal),
    FOREIGN KEY (snapshot_id, record_id) REFERENCES transition_record(snapshot_id, record_id)
);

CREATE TABLE record_metric (
    snapshot_id TEXT NOT NULL,
    record_id TEXT NOT NULL,
    metric_version TEXT NOT NULL,
    tier TEXT NOT NULL CHECK (tier IN ('formal', 'extended')),
    scope TEXT NOT NULL,
    comparable_residue_count INTEGER NOT NULL,
    gained INTEGER,
    lost INTEGER,
    delta INTEGER CHECK (delta = gained + lost),
    unavailable_reason TEXT,
    PRIMARY KEY (snapshot_id, record_id, metric_version, tier),
    FOREIGN KEY (snapshot_id, record_id) REFERENCES transition_record(snapshot_id, record_id)
);

CREATE INDEX idx_rna_name ON rna(snapshot_id, name);
CREATE INDEX idx_rna_type ON rna(snapshot_id, rna_type);
CREATE INDEX idx_rna_organism ON rna(snapshot_id, organism);
CREATE INDEX idx_transition_trigger ON transition_record(snapshot_id, trigger_type);
CREATE INDEX idx_state_pdb ON state(snapshot_id, pdb_id);
CREATE INDEX idx_citation_doi ON citation(snapshot_id, doi);
CREATE INDEX idx_citation_pmid ON citation(snapshot_id, pmid);
CREATE INDEX idx_residue_ref ON state_residue(snapshot_id, state_id, chain_role, ref_pos);
CREATE INDEX idx_pair_position ON annotation_pair(snapshot_id, chain_role_a, ref_pos_a, chain_role_b, ref_pos_b);
CREATE INDEX idx_metric_delta ON record_metric(snapshot_id, tier, delta);

CREATE VIEW v_record_summary AS
SELECT t.snapshot_id, t.record_id, r.name AS rna_name, r.rna_type, r.organism,
       t.trigger_type, t.review_status, t.provisional,
       COUNT(DISTINCT ts.ordinal) AS state_count,
       MAX(CASE WHEN m.tier = 'formal' THEN m.delta END) AS formal_delta,
       MAX(CASE WHEN m.tier = 'extended' THEN m.delta END) AS extended_delta
FROM transition_record AS t
JOIN rna AS r ON r.snapshot_id = t.snapshot_id AND r.rna_id = t.rna_id
JOIN transition_state AS ts ON ts.snapshot_id = t.snapshot_id AND ts.record_id = t.record_id
LEFT JOIN record_metric AS m ON m.snapshot_id = t.snapshot_id AND m.record_id = t.record_id
GROUP BY t.snapshot_id, t.record_id;
