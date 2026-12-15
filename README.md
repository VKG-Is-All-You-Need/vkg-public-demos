# VKG Industrial Demos (`vkg-public-demos`)

**Live Interactive Demo Portal:** <https://vkg-is-all-you-need.github.io/vkg-public-demos/>

Browser-native **Virtual Knowledge Graph (VKG / OBDA)** and **Dynamic Ontology** industrial twins powered by in-browser PostgreSQL (`@electric-sql/pglite` WASM), PostGIS 3.7 WASM, EPANET 2.2 WASM, W3C SHACL guardrails (`shacl-engine`), pure-JS SHA-256 PROV-O audit chains (`@noble/hashes`), precompiled Ontop SQL rewrites, and interactive Three.js 4-layer VKG visualization.

All 5 scenarios default to **Simplified Chinese (`zh`)** with **live zero-reload Chinese ↔ English (`zh ↔ en`) switching** across the Portal and every 3D twin (via `packages/vkg-i18n`, URL `?lang=zh|en`, and unified `localStorage['vkg-public-demos-lang']`). They run **100% client-side with zero backend or Docker required** out of the box (`demos/grid`, `demos/netops`, `demos/water`, `demos/factory`, and `demos/city` all run real in-browser **PGlite WASM** multi-schema PostgreSQL + W3C SHACL guardrails + SHA-256 PROV-O chains; the first four also offer optional `VITE_RUNTIME_MODE=http` Docker stacks).

---

## Live Demo Catalog

| # | Demo | Domain & Standards | Browser-Native WASM Engines | Live Demo | Optional HTTP Ports (`Web / API / Ontop / PG`) |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **[Grid](demos/grid/)** | Smart Power Grid (`IEC 61970/61968 CIM`, `IEEE 33-Bus`, `OWL 2 QL`, `W3C SHACL`, `PROV-O`) | `PGlite 0.6.1`, Polar AC Newton-Raphson Solver, `shacl-engine`, `Three.js` | [Launch Grid](https://vkg-is-all-you-need.github.io/vkg-public-demos/grid/) | `19100 / 19101 / 19102 / 19103` |
| 2 | **[NetOps](demos/netops/)** | AI Data Center & Telecom (`NORIA-O`, `OpenTelemetry`, `RoCEv2 RDMA`, `W3C SHACL`, `PROV-O`) | `PGlite 0.6.1`, `shacl-engine`, `@noble/hashes`, `Three.js` | [Launch NetOps](https://vkg-is-all-you-need.github.io/vkg-public-demos/netops/) | `19200 / 19201 / 19202 / 19203` |
| 3 | **[Water](demos/water/)** | Urban Lifeline Water (`OGC GeoSPARQL`, `SAREF4WATR`, `NGSI-LD`, `W3C SHACL`, `PROV-O`) | `PGlite 0.6.1` + `PostGIS 3.7 WASM`, `EPANET 2.2 WASM`, `shacl-engine`, `Three.js` | [Launch Water](https://vkg-is-all-you-need.github.io/vkg-public-demos/water/) | `19300 / 19301 / 19302 / 19303` |
| 4 | **[Factory](demos/factory/)** | Smart Manufacturing (`IEC 63278 AAS v3`, `W3C SOSA`, `Brick Schema`, `W3C SHACL`, `PROV-O`) | `PGlite 0.6.1`, AAS v3 JSON Parser, `shacl-engine`, `Three.js` | [Launch Factory](https://vkg-is-all-you-need.github.io/vkg-public-demos/factory/) | `19400 / 19401 / 19402 / 19403` |
| 5 | **[City](demos/city/)** | Smart City Dynamic Ontology × LLM Wiki (`W3C SOSA/SSN`, `GeoSPARQL`, `OWL-Time`, `SHACL`, `PROV-O`) | `PGlite 0.6.1` (8-Schema + `ops`/`audit`/`v1.1 hydro_ext`), `shacl-engine`, `@noble/hashes`, `Three.js` + CC0 `.glb` | [Launch City](https://vkg-is-all-you-need.github.io/vkg-public-demos/city/) | `—` (100% browser-native, live zh/en + BYOK) |

---

## Core Architecture

1. **Zero-Copy Multi-Schema Sources (`PGlite` / `PostGIS` WASM)** — Each demo runs authentic multi-schema PostgreSQL tables directly in browser memory without moving data into a separate graph store.
2. **4-Layer VKG Visualization (`packages/vkg-3d-layers`)** — Smoothly transitions between the physical industrial 3D scene and the 4-layer VKG stack (`Ontology` → `Virtual Knowledge Graph` → `R2RML Mapping` → `Source Databases`) with 4-stage query execution timelines and selection chains.
3. **Transactional W3C SHACL Guardrails (`packages/vkg-browser-runtime`)** — Every Kinetic write action executes inside a `pgRuntime.runTransaction()` block, parses verbatim `semantic/{v1.0,v1.1}/shapes.ttl` via `shacl-engine`, rolls back immediately on violation (`tx.rollback()`), and commits atomically with a canonical SHA-256 PROV-O audit record when compliant.
4. **Online Schema Evolution (`v1.0 ↔ v1.1`)** — Injects new domain tables (`der.v2g_charging_hubs`, `ai_fabric.rdma_gpu_slices`, `hydro.stormwater_drain_nodes`, `aas_ext.energy_carbon_meters`), introspects `information_schema` & foreign keys live, runs positive/negative SHACL self-tests, and hot-switches the active semantic bundle.

---

## Quickstart (Node 22+)

```bash
# 1. Install all workspace packages and demos using the unified root lockfile
npm ci

# 2. Run TypeScript checks and Vitest test suites across all packages and demos
npm run typecheck
npm test

# 3. Build all 5 demos + the unified Demo Portal into site-dist/
npm run build:site

# 4. Preview the unified portal under /vkg-public-demos/ (http://127.0.0.1:19080/vkg-public-demos/)
npm run preview:site
```

### Working on a Single Demo

```bash
# Start Vite dev server for one demo
npm run dev -w demos/grid/web

# Build one demo independently (outputs demos/<slug>/web/dist/ with base: './')
npm run build -w demos/water/web

# Optional full-stack HTTP mode (requires running each demo's Docker Compose + Python backend)
VITE_RUNTIME_MODE=http npm run dev -w demos/factory/web
```

See each demo's `README.md` and `compose.yaml` (using local-dev placeholder credentials only) for optional `VITE_RUNTIME_MODE=http` setup with PostgreSQL 16 and Ontop 5.2.1.

---

## Repository Layout

```text
vkg-public-demos/
├── packages/
│   ├── vkg-3d-layers/         # Shared Three.js 4-layer VKG engine, tour state machine, spotlight guide & tokens
│   ├── vkg-browser-runtime/   # Shared PGlite runtime, SHACL validator, SHA-256 PROV-O chain & semantic catalog
│   └── vkg-i18n/              # Shared zero-dependency zh/en locale store, ?lang= URL/storage sync & parity helpers
├── demos/
│   ├── grid/                  # demo.json, README.md, semantic/, db/, backend/, cli.py, compose.yaml, web/
│   ├── netops/
│   ├── water/
│   ├── factory/
│   └── city/                  # demo.json, README.md, semantic/, web/ (PGlite 8-schema, LLM Wiki, SHACL, evolution, CC0 GLBs)
├── scripts/
│   ├── build-site.mjs         # Dynamically reads demos/*/demo.json and builds site-dist/
│   ├── serve-site.mjs         # Subpath static preview server under /vkg-public-demos/
│   ├── verify-hygiene.mjs     # Secret, internal IP/path, manifest, and bundle audit
│   └── verify-browser.mjs     # Headless Chromium smoke + E2E check across portal & all 5 demos
├── .github/workflows/
│   ├── ci.yml                 # Typecheck, tests, build:site, and hygiene checks on push/PR
│   └── deploy-pages.yml       # Official GitHub Pages deployment from site-dist/
├── CONTRIBUTING.md            # How to add a new demo in 3 artifacts
├── PROVENANCE.md              # Origins of 3D engine, Ontop SQL catalogs, ontologies, and datasets
└── THIRD_PARTY_NOTICES.md     # License inventory including Water's PostGIS WASM (GPL-2.0-or-later)
```

---

## Adding a New Demo

`scripts/build-site.mjs` discovers scenarios automatically from `demos/*/demo.json`. To add a new demo:
1. Create `demos/<new-slug>/demo.json` (with `slug`, `order`, `hasBackend`, `defaultMode`, and `i18n.{zh,en}` containing `title`, `subtitle`, `domain`, `description`, `tags`, `engines`, `highlights`).
2. Add `demos/<new-slug>/README.md`.
3. Add `demos/<new-slug>/web/` importing `vkg-3d-layers`, `vkg-browser-runtime`, and `vkg-i18n` with `base: './'`.
4. Run `npm run build:site`, `npm run verify:hygiene`, and `npm run verify:browser`.

Full details and checklist are in [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Static Hosting Notes (Subpaths & PostGIS WASM)

- **GitHub Pages (Verified):** All demos configure Vite `base: './'` and reference assets purely via relative URLs or `import.meta.env.BASE_URL`, allowing zero-config subpath deployment at `/vkg-public-demos/<slug>/`.
- **PostGIS WASM Archive (`demos/water`):** `@electric-sql/pglite` unpacks `postgis.tar-*.gz` in the browser using `DecompressionStream('gzip')`. Static hosts **must** serve that archive as raw gzip bytes **without** adding a `Content-Encoding: gzip` HTTP header (which causes browsers to pre-decompress the stream before `DecompressionStream('gzip')` runs).
  - **GitHub Pages** serves these bundles cleanly with no `Content-Encoding: gzip` header (verified in CI/live acceptance).
  - **Cloudflare Pages** users deploying `site-dist/` should ensure `_headers` / compression rules do not attach `Content-Encoding: gzip` to `/water/assets/postgis.tar*` (or serve with `Content-Type: application/gzip` and `Cache-Control: public, max-age=31536000, immutable`).

---

## License & Third-Party Notices

- Repository source code is licensed under the **Apache License, Version 2.0** ([LICENSE](LICENSE)).
- Third-party dependencies, fonts, and datasets are documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [PROVENANCE.md](PROVENANCE.md).
- **Important Notice for `demos/water`:** `@electric-sql/pglite-postgis` (`0.3.1`) bundles PostGIS compiled to WebAssembly (`postgis.tar.gz`) under **GPL-2.0-or-later** alongside its Apache-2.0 JS wrapper; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for upstream source repositories and license details.
