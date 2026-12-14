# Site revision status

## Implemented in the local revision

- The 21-record candidate JSON snapshot and its supplied schema are included in the local revision with hashes. A reproducible builder validates them and creates the normalized SQLite query database.
- The API exposes versioned record search, detail, mapped formal/extended pair comparison, exact raw JSON, statistics, and filtered CSV/JSON downloads.
- The frontend now works with `TRS` record IDs, ordered state arrays, candidate/review labels, per-state structure sources, literature evidence, and provenance.
- The old custom `.()`-only diagram has been replaced with Forna. A renderer check compares Forna's parsed pairs with all 42 source DBNs, including pseudoknots and multi-chain records.
- The Dockerfile builds a single-origin site and API; `render.yaml` prepares a manual Render deployment. A manually triggered GitHub Pages workflow remains available for separate frontend hosting.
- Ego Lite checks confirmed the homepage, browse page, short, long, multi-chain, and literature-derived diagrams. The browser-only Forna import failure was fixed by loading its classic browser bundle. Mobile layout and 390px structure rendering were checked after removing a fixed-width crop.

## Before public release

1. Review the candidate data issues documented in the research workspace: source citations for TRS000094/095, zero-delta classification, control marking, empty ligand entities, and the 93→21 selection log. Produce a reviewed snapshot with a new ID and release status.
2. Decide the repository and data license. Forna and D3 notices are copied into the built site; the project's own license remains undecided.
3. Publish the single-origin service or use the separate Pages workflow, then verify the public homepage, detail deep link, `/docs`, raw JSON, and downloads at the actual URLs. Long structures remain overviews that users zoom to inspect.

The manuscript is outside this repository and was not edited by this site revision.
