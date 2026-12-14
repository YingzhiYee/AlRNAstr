# Candidate data snapshot

`snapshot/` contains 21 provisional JSON records, the matching summary, the supplied JSON Schema, and a manifest with file hashes. `builder/build_db.py` validates the snapshot and builds the normalized SQLite query database from these sources. The builder verifies the summary's formal pair-change counts and checks foreign keys.

The raw JSON is preserved byte-for-byte in the database. Its `_v3` field is processing metadata outside the supplied v0.5.0 exchange schema; validation excludes only this field and does not rewrite the record. The current record `schema_version` values are preserved as supplied.

The generated `candidate_dataset.sqlite` is ignored by Git. Build it with:

```bash
python data_release/builder/build_db.py
```

The data is a **candidate**, not a reviewed public release. In particular, literature attribution and several record-level classifications still need review. Publishing the website or repository should wait for a reviewed snapshot and updated release status.
