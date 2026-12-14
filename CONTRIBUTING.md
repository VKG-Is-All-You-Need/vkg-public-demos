# Contributing a New Industrial VKG Demo

This repository uses npm workspaces (`packages/*`, `demos/*/web`) and dynamic portal assembly (`scripts/build-site.mjs`). Adding a new scenario requires **no edits** to the root portal HTML or other demos.

## 1. Create `demos/<new-slug>/`

Use an existing demo (for example, [`demos/grid/`](demos/grid/) or [`demos/netops/`](demos/netops/)) as a template and provide:

1. **`demos/<new-slug>/demo.json`** — required manifest fields:
   - `slug` (`string`, must match folder name `<new-slug>`)
   - `title` (`string`)
   - `subtitle` (`string`)
   - `domain` (`string`)
   - `description` (`string`)
   - `tags` (`string[]`, standards & ontologies used)
   - `engines` (`string[]`, browser runtime/simulation engines)
   - `highlights` (`string[]`, 3–4 concise capabilities)
   - `order` (`number`, portal card sort order)
   - `hasBackend` (`boolean`, whether optional `VITE_RUNTIME_MODE=http` backend/compose exists)
   - `defaultMode` (`"static"` or `"http"`)
2. **`demos/<new-slug>/README.md`** — documents static browser quickstart and optional `VITE_RUNTIME_MODE=http` setup.
3. **`demos/<new-slug>/web/`** — Vite + TypeScript frontend:
   - Declare `"vkg-3d-layers": "1.0.0"` and `"vkg-browser-runtime": "1.0.0"` in `package.json` and import from them directly instead of copying shared `vkg/` or `runtime/` files.
   - Set `base: './'` in `vite.config.ts`.
   - Narrow `server.fs.allow` in `vite.config.ts` to the demo directory, `packages/vkg-3d-layers`, `packages/vkg-browser-runtime`, and root `node_modules`.
   - Use only relative paths or `import.meta.env.BASE_URL` for runtime assets — never root-absolute `/...` paths or external CDN URLs.
   - Keep `VITE_RUNTIME_MODE=http` backend adapters optional so static builds produce zero `/api` requests.

## 2. Asset & Dataset Provenance

- Only include open-standard ontologies, synthetic/anonymized data, or permissively licensed benchmarks.
- Document any new datasets, third-party libraries, or license obligations in [`PROVENANCE.md`](PROVENANCE.md) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
- Never commit secrets, personal filesystem paths, internal LAN IP addresses, `.env` files, or `.runtime/` artifacts.

## 3. Verification Checklist Before Opening a PR

Run from the repository root:

```bash
npm install
npm run typecheck
npm test
npm run build -w demos/<new-slug>/web
npm run build:site
npm run verify:hygiene
npm run verify:browser
```

If you include an optional `compose.yaml`, also verify:

```bash
docker compose -f demos/<new-slug>/compose.yaml config --quiet
```
