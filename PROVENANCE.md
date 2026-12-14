# Provenance & Asset Origins

This document records the origins of the shared engines, semantic artifacts, precompiled SQL rewrites, and benchmark/synthetic datasets included in `vkg-public-demos`.

## 1. Shared Packages

- **`packages/vkg-3d-layers`**: Generalized from [`VKG-Is-All-You-Need`](https://github.com/VKG-Is-All-You-Need/vkg-is-all-you-need.github.io) (commit `9b4614b`, authored by the same maintainer). Provides the Three.js `EffectComposer` + `UnrealBloomPass` + `Line2` 4-layer VKG renderer, framework-agnostic guided tour state machine, DOM spotlight guide overlay, 5-ring flywheel widget, and theme tokens.
- **`packages/vkg-browser-runtime`**: Authored for this monorepo. Wraps `@electric-sql/pglite` (WASM PostgreSQL), `shacl-engine` + `n3` (W3C SHACL validation), `@noble/hashes` (deterministic SHA-256 PROV-O audit chains), and versioned precompiled Ontop query catalogs.

## 2. Semantic Vocabularies & Precompiled OBDA Catalogs

- **Ontologies (`demos/*/semantic/{v1.0,v1.1}/ontology.ttl`)**: Subset profiles aligned with open standards — **IEC 61970 / 61968 CIM** (`grid`), **NORIA-O + OpenTelemetry** (`netops`), **OGC GeoSPARQL + SAREF4WATR + NGSI-LD** (`water`), **IEC 63278 AAS v3 + W3C SOSA + Brick Schema** (`factory`), and **W3C PROV-O** + **W3C SHACL** across all demos.
- **Precompiled SQL Catalogs (`demos/*/web/src/engine/compiledQueries.ts`)**: Captured offline from Ontop (`5.2.1` / `5.5.0`) `/ontop/reformulate` and `ontop` CLI against each demo's `ontology.ttl`, `mapping.ttl`, and PostgreSQL/PostGIS schemas, with cryptographic SHA-256 digests verified in unit tests.

## 3. Benchmarks & Synthetic Datasets

- **`demos/grid`**: Uses the classic **IEEE 33-Bus (`case33bw`)** radial distribution benchmark (Baran & Wu, 1989) with calibrated thermal/voltage bounds and synthetic utility crew, spare part, and V2G hub metadata. Cross-validated in tests against `pandapower 3.5.6` golden outputs (`pandapowerGolden.ts`).
- **`demos/netops`**: Uses a synthetic 400G Clos fabric topology (2 border gateways, 2 spines, 4 leaves, 4 compute nodes, 15 links) and deterministic seeded telemetry/alarm records (`SIMULATION_SEED = 20260412`) plus synthetic RoCEv2 RDMA GPU training slices (`v1.1`).
- **`demos/water`**: Directly embeds the US EPA **EPANET `Net1.inp`** benchmark network (`demos/water/web/src/engine/Net1.inp`), linearly projected into a fictional East China urban district (`120.15°E, 30.25°N`) with synthetic sensitive facilities, valves, repair crews, and stormwater drain nodes (`v1.1`).
- **`demos/factory`**: Uses synthetic **IEC 63278 AAS v3** packages (`demos/factory/db/aas_samples/*.aas.json` / `*.aasx`) generated via `basyx-python-sdk` and deterministic exponential bearing degradation curves (`SIMULATION_SEED = 202604`) for 6 fictional production line assets.
