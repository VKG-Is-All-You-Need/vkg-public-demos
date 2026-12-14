# `vkg-browser-runtime`

Shared, zero-backend, zero-React TypeScript runtime for browser-native VKG + Dynamic Ontology industrial demos (`grid` / `netops` / `water` / `factory`). Runs identically in modern browsers (both HTTPS and plain LAN HTTP) and Node/Vitest.

## Architecture Role

Paired with `packages/vkg-3d-layers/` in a two-shared-package architecture:

- **`packages/vkg-3d-layers/`**: 3D four-layer VKG visualization, guided tour, spotlight focus, and 5-ring flywheel.
- **`packages/vkg-browser-runtime/`**: In-browser PostgreSQL (PGlite), W3C SHACL validation (`shacl-engine` + `n3`), deterministic SHA-256 PROV-O audit chain (`@noble/hashes/sha2.js`), and versioned precompiled Ontop semantic catalog.

## Workspace Consumption

All 5 files under `src/` are strictly self-contained with zero React/DOM/Node-only coupling and no relative paths outside `src/`:

```
src/
  pgRuntime.ts        # PGlite multi-schema DB, native tx rollback, single-flight mutex, schema introspection
  shaclRuntime.ts     # W3C SHACL Turtle validation (shacl-engine + n3) & dual positive/negative self-test
  provChain.ts        # @noble/hashes/sha2.js canonical JSON SHA-256 PROV-O audit chain & tamper detection
  semanticCatalog.ts  # v1.0 / v1.1 precompiled Ontop semantic catalog, atomic hot-switch & live execution
  index.ts            # Unified barrel exports
```

Downstream demos declare `"vkg-browser-runtime": "1.0.0"` in `package.json` and import directly via npm workspaces (`import { createPgRuntime } from 'vkg-browser-runtime'`, or subpath exports like `'vkg-browser-runtime/pgRuntime'`), so Vite compiles the TypeScript sources directly without duplicating files.

## Dependencies

Runtime dependencies (all pure ESM / WASM, compatible with both `registry.npmjs.org` and `registry.npmmirror.com`):

- `@electric-sql/pglite` (`0.6.1`): Real in-browser PostgreSQL compiled to WASM (supports optional `extensions` such as PostGIS for `demo-water`).
- `shacl-engine` (`0.1.5`): Lightweight W3C SHACL Core validator (avoids heavy Comunica SPARQL transitive trees and bundles cleanly for browsers).
- `n3` (`2.13.12`): Turtle parser.
- `@rdfjs/data-model` (`2.1.2`) & `@rdfjs/dataset` (`2.0.3`): Spec-compliant RDF/JS DataFactory and DatasetCore for `shacl-engine`.
- `@noble/hashes` (`2.4.0`): Pure-JS SHA-256 via `@noble/hashes/sha2.js` and `@noble/hashes/utils.js` — works deterministically even on plain LAN HTTP (`http://127.0.0.1:19xxx`) where `window.crypto.subtle` is `undefined`.

TypeScript devDependencies for workspace consumers:

- `@rdfjs/types`, `@types/n3`, `@types/rdfjs__data-model`, `@types/rdfjs__dataset`.

## Module Overview

### 1. `pgRuntime.ts`

- `createSingleFlightLock()`: FIFO async mutex queue preventing race conditions on single-connection PGlite across concurrent actions, rollbacks, evolutions, and resets.
- `createPgRuntime(options)`:
  - `init()`: Idempotent, concurrency-safe in-memory PGlite initialization with optional `extensions`, ordered `ddlSql` / `seedSql` / `initSql`, and `onProgress(stage)` cold-start hooks.
  - `query<T>(sql, params?)` & `exec(sql)`: Live PostgreSQL execution.
  - `runTransaction<T>(fn, options?)`: Wraps native `db.transaction(tx => ...)` inside the single-flight lock; automatically rolls back on thrown errors or explicit `await tx.rollback()`.
  - `introspectSchema(schemaName)`: Live introspection via `information_schema.tables`, `information_schema.columns`, `information_schema.table_constraints`, and `pg_catalog.pg_constraint` (accurately discovers cross-schema foreign keys for dynamic v1.1 onboarding).
  - `close()`: Releases resources cleanly.

### 2. `shaclRuntime.ts`

- `validateShaclTurtle({ shapesTurtle, dataTurtle, failOnWarning? })`:
  - Parses both Turtle documents via `n3` + `@rdfjs/data-model` + `@rdfjs/dataset` and runs real W3C SHACL Core validation via `shacl-engine`.
  - Policy toggle: `failOnWarning = false` (default, e.g. `demo-factory`) blocks only `Violation` while allowing `Warning`/`Info`; `failOnWarning = true` (e.g. `demo-grid`) blocks both `Violation` and `Warning`.
  - Faithfully preserves `severity`, `focusNode`, `path`, `message`, `sourceConstraintComponent`, and `sourceShape`.
- `runShaclSelfTest({ shapesTurtle, positiveTurtle, negativeTurtle, failOnWarning? })`:
  - Dual positive/negative verification (`positiveReport.blocked === false && negativeReport.blocked === true`) for dynamic ontology v1.1 validation gates.

### 3. `provChain.ts`

- `GENESIS_HASH`: `'0'.repeat(64)`.
- `canonicalizeJson(value)`: Deterministic recursive JSON serialization with UTF-16 code-unit sorted keys (invariant across browsers, Node, and PostgreSQL `JSONB` round-trips).
- `sha256Hex(text)`: Pure-JS SHA-256 via `@noble/hashes/sha2.js` (`sha256`) and `@noble/hashes/utils.js` (`utf8ToBytes`, `bytesToHex`).
- `buildProvEntry(prevHash, payload)` & `verifyProvChain(entries, genesisHash?)`: Constructs and verifies tamper-evident PROV-O audit chains (`committed` | `rejected` | `rolled_back` | `evolved` | `reset`), pinpointing the exact `brokenAt` index on any tampering or link break.

### 4. `semanticCatalog.ts`

- `createSemanticCatalog(bundles, initialVersion)`:
  - Manages versioned `SemanticVersionBundle` definitions (`v1.0`, `v1.1`, ...) containing ontology/mapping/SHACL Turtle, SHA-256 digests, Ontop version metadata, and precompiled `CompiledQuerySpec` entries (`sparql`, `ontopSql`, `executedSql`, optional `sqlEquivalenceNote`, `columns`, optional `decodeRow`).
  - `switchVersion(version)`: Atomic hot-switch between semantic versions.
  - `executePresetQuery(pg, queryId, params?)`: Executes live SQL against PGlite under the active semantic version, returning real rows + full SPARQL/SQL provenance (`executionMode: 'browser-pglite-precompiled-ontop'`). Rejects queries unavailable in the active version with `SemanticCatalogError('QUERY_NOT_IN_VERSION')`.

## Verification

```bash
cd packages/vkg-browser-runtime
npm install
npx tsc --noEmit
npx vitest run
npm run build
# or all at once:
npm run verify
```
