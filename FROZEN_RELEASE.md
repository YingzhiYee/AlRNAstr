# Frozen RNA website

The frozen site is an opt-in application in the existing website project. It uses the same visual styles, the original search flow and a linked comparison viewer. The repository includes code and synthetic tests. Obtain the approved data package separately. Never add research files, download credentials or screenshots of private records to this repository.

## Run locally

Use the existing Python and Node environments from the README. Set the directory to the package root containing the export summary, molecules, segments and SQLite archive.

```sh
export RNA_FROZEN_DIR=/absolute/path/to/package
npm ci
npm run build:frozen
python -m uvicorn backend.app.entrypoint:app --host 127.0.0.1 --port 8016
```

Open [the local site](http://127.0.0.1:8016/) and verify [health](http://127.0.0.1:8016/api/health) before reviewing results. Local access requires a loopback connection. No live database is modified.

## Cloud deployment

The Docker build prepares two separate frontends. With neither frozen input variable configured, the original candidate server and data remain active. Setting one of the following inputs selects the frozen server. Failure to retrieve or verify the configured input stops startup.

| Setting | Purpose |
|---|---|
| RNA_FROZEN_DIR | Read-only package directory mounted outside both frontend directories. |
| RNA_FROZEN_URL | HTTPS endpoint returning the approved deployment ZIP. Use this instead of the directory when deploying with remote storage. |
| RNA_FROZEN_TOKEN | Optional server-only secret with read access to the asset. For a private GitHub release use the asset API URL and a token scoped to read contents of the data repository only. Credentials are withheld on redirects. |
| RNA_ACCESS | Defaults to local. For a restricted HTTPS deployment use private. Set public only after data distribution is approved. |
| RNA_REVIEW_PASSWORD | Server secret required for private access. Use a long, randomly generated password of at least 16 characters. The Basic auth username is review. |

1. With a verified local package, run `python -m scripts.package_frozen "$RNA_FROZEN_DIR" /path/outside/repository/release.zip`. The command reopens the ZIP and checks the complete catalog. It refuses to overwrite an existing file.
2. Store the artifact as a versioned asset in the private data repository. Keep the original package, source documentation and checksums there as well.
3. Deploy the application image to a restricted service with the asset URL, read-only credential and private access settings configured as runtime variables. Never supply credentials as Vite or build arguments. Health reports only the release identity. Test that anonymous requests to the site, documentation and data routes return HTTP 401 before sharing credentials.
4. After publication approval, use the same pinned data to publish the reader service. Confirm access rights, attribution and a durable versioned archive for citation before enabling public access. Verify the version, example records and downloads against the approved package. Keep automatic deployment disabled until reviewed.

The server reads the archive at startup, validates its contents and keeps the catalog in memory. The external artifact must remain accessible after service restarts. Changing releases requires updating the expected archive and projection digests and validating the metric contract. Restore the prior image and matching input settings together when rolling back.

## Reader API

- `GET /api/v1/records` lists original transitions. Filters include scope, literal sequence, system class, organism, evidence basis and structural source. Sorting supports delta_bp and delta_ext.
- `GET /api/v1/records/{id}?segment=0` returns the complete molecule projection. Positive segment indices select display windows. Append `/download` to the record path for a JSON attachment. The website opens the first window and preserves the selected window in the URL.
- `GET /api/v1/records/{id}/compare?mode=normal&segment=0` compares normal pairs. Use mode=all for all adopted pairs. The range is an intersection per chain role. Both endpoints must be in range. A change in classification may affect the normal set without changing the all-pairs set.
- `GET /api/v1/download?format=csv` or `format=json` returns one summary per matching molecule across all pages. Statistics and literature use the same scope. Evidence and functional descriptions remain attached to the original record.
- A dot in the displayed notation can denote an excluded position. The ampersand separates sequence blocks and does not increment the nucleotide index. The diagram retains pairs omitted from the supplied dot-bracket notation. Structural sources apply to states. Interpret inferred function separately from tested function.

## Checks

Run `python data_release/builder/build_db.py` for the existing candidate tests, then `python -m pytest -q`. Without RNA_FROZEN_DIR the package integration tests skip and synthetic regressions still run. Use `npm run build`, `npm run build:frozen` and `npm run test:render` for the two build paths and original renderer. With Playwright and Chromium installed, run `node scripts/check-frozen.cjs` against the running local server. The browser checks support QA_SHARDS and zero-based QA_SLOT for parallel runs.
