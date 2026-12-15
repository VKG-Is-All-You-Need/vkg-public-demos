# Provenance & Asset Origins

This document records the origins of the shared engines, semantic artifacts, precompiled SQL rewrites, and benchmark/synthetic datasets included in `vkg-public-demos`.

## 1. Shared Packages

- **`packages/vkg-3d-layers`**: Generalized from [`VKG-Is-All-You-Need`](https://github.com/VKG-Is-All-You-Need/vkg-is-all-you-need.github.io) (commit `9b4614b`, authored by the same maintainer). Provides the Three.js `EffectComposer` + `UnrealBloomPass` + `Line2` 4-layer VKG renderer, framework-agnostic guided tour state machine, DOM spotlight guide overlay, 5-ring flywheel widget, and theme tokens.
- **`packages/vkg-browser-runtime`**: Authored for this monorepo. Wraps `@electric-sql/pglite` (WASM PostgreSQL), `shacl-engine` + `n3` (W3C SHACL validation), `@noble/hashes` (deterministic SHA-256 PROV-O audit chains), and versioned precompiled Ontop query catalogs.

## 2. Semantic Vocabularies & Precompiled OBDA Catalogs

- **Ontologies (`demos/*/semantic/{v1.0,v1.1}/ontology.ttl`)**: Subset profiles aligned with open standards — **IEC 61970 / 61968 CIM** (`grid`), **NORIA-O + OpenTelemetry** (`netops`), **OGC GeoSPARQL + SAREF4WATR + NGSI-LD** (`water`), **IEC 63278 AAS v3 + W3C SOSA + Brick Schema** (`factory`), and **W3C PROV-O** + **W3C SHACL** across all demos.
- **Precompiled SQL Catalogs (`demos/{grid,netops,water,factory}/web/src/engine/compiledQueries.ts`)**: Captured offline from Ontop (`5.2.1` / `5.5.0`) `/ontop/reformulate` and `ontop` CLI against each demo's `ontology.ttl`, `mapping.ttl`, and PostgreSQL/PostGIS schemas, with cryptographic SHA-256 digests verified in unit tests. `demos/city` instead executes parameterized PostgreSQL SQL reads directly against in-browser PGlite WASM paired with deterministic trajectory/microclimate computation (`executionMode: "browser-pglite-parameterized-sql"`), keeping illustrative Ontop R2RML/federated SQL references clearly separated inside its collapsible Technical Evidence drawer.

## 3. Benchmarks & Synthetic Datasets

- **`demos/grid`**: Uses the classic **IEEE 33-Bus (`case33bw`)** radial distribution benchmark (Baran & Wu, 1989) with calibrated thermal/voltage bounds and synthetic utility crew, spare part, and V2G hub metadata. Cross-validated in tests against `pandapower 3.5.6` golden outputs (`pandapowerGolden.ts`).
- **`demos/netops`**: Uses a synthetic 400G Clos fabric topology (2 border gateways, 2 spines, 4 leaves, 4 compute nodes, 15 links) and deterministic seeded telemetry/alarm records (`SIMULATION_SEED = 20260412`) plus synthetic RoCEv2 RDMA GPU training slices (`v1.1`).
- **`demos/water`**: Directly embeds the US EPA **EPANET `Net1.inp`** benchmark network (`demos/water/web/src/engine/Net1.inp`), linearly projected into a fictional East China urban district (`120.15°E, 30.25°N`) with synthetic sensitive facilities, valves, repair crews, and stormwater drain nodes (`v1.1`).
- **`demos/factory`**: Uses synthetic **IEC 63278 AAS v3** packages (`demos/factory/db/aas_samples/*.aas.json` / `*.aasx`) generated via `basyx-python-sdk` and deterministic exponential bearing degradation curves (`SIMULATION_SEED = 202604`) for 6 fictional production line assets.

## 4. `demos/city` — Upstream Port & Open-Source 3D Model Provenance

### Upstream Code Port & Browser-Native Dynamic Ontology Upgrade

- **Source Repository**: [`VKG-Is-All-You-Need/vkg-is-all-you-need.github.io`](https://github.com/VKG-Is-All-You-Need/vkg-is-all-you-need.github.io)
- **Pinned Upstream Commit SHA**: `35eae67b2d1cb9d98ed2db251075d2e0c17e7239` (repo owner authorized Apache-2.0 inclusion in `vkg-public-demos`).
- **Ported Modules**:
  - Spatial & urban simulation core: `src/lib/geo/{spatial.ts,names.ts,city.ts}` and `src/lib/city/{calendar.ts,commerce.ts,mobility.ts,people.ts,plans.ts,queries.ts,records.ts,roads.ts,sensors.ts,sources.ts,time.ts,traffic.ts,vehicles.ts,walk.ts,weather.ts}`
  - UI runtime & bilingual localization: `src/i18n/{index.ts,runtime.ts}`, `src/lib/highlight.ts`, `src/city/{controller.ts,icons.ts,info.ts,lifecycle.ts}`, `src/styles/{global.css,explorer.css,city.css}`, and `public/art/hero-city.webp`
  - Adapted to native Vite + TypeScript in `demos/city/web/` (`main.ts`, `appTemplate.ts`, `render/*`, `src/city/{world.ts,scene.ts,wikiView.ts}`), upgraded to batched Three.js `InstancedMesh` rendering over curated CC0 `.glb` assets and integrated with `vkg-browser-runtime` (`src/engine/*`: PGlite multi-schema runtime, parameterized SQL queries, SHACL guardrails, PROV-O audit chain, LLM Wiki dossier generator, unified tool registry, built-in playbooks, memory-only BYOK client, and atomic `v1.0 ↔ v1.1` ontology evolution defined in `demos/city/semantic/{v1.0,v1.1}/`).

### Curated 3D Assets & Offline Optimization (`26` GLBs, `CC0-1.0`)

All `.glb` assets under `demos/city/web/public/models/` were optimized offline from upstream **Kenney** packs using pinned `@gltf-transform/core@4.3.0`, `@gltf-transform/extensions@4.3.0`, `@gltf-transform/functions@4.3.0`, `meshoptimizer`, and `sharp` (removing unused animation clips and tangent arrays, converting embedded palette PNG textures to lossless WebP, and applying `prune({ keepLeaves: true }), dedup(), weld()` + `meshopt(high)` on the 23 rigid models and `quantize()` on the 3 rigged pedestrian models; total reduced from `3,716,980 B` raw to `646,788 B`).

| Model | Repo Path | Upstream Source File | Kenney Pack | License | Raw Bytes | Optimized Bytes | Tris | SHA-256 |
| :--- | :--- | :--- | :--- | :--- | ---: | ---: | ---: | :--- |
| `shop-a` | `demos/city/web/public/models/buildings/shop-a.glb` | `city-kit-commercial/Models/GLB format/building-a.glb` | [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | `CC0-1.0` | 108936 | 17916 | 1252 | `50d5cd760281133933610cac2d7cd91910ab48871245d1d9c2d956267aacb695` |
| `cafe-c` | `demos/city/web/public/models/buildings/cafe-c.glb` | `city-kit-commercial/Models/GLB format/building-c.glb` | [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | `CC0-1.0` | 102788 | 17092 | 1195 | `5b82d402be65aa57d88c530687e7f7e860a315d17210b790ae7be5871e8e28fe` |
| `clinic-e` | `demos/city/web/public/models/buildings/clinic-e.glb` | `city-kit-commercial/Models/GLB format/building-e.glb` | [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | `CC0-1.0` | 128208 | 21192 | 1509 | `fde1baad994f40f1fea5008cc3a32d0794f82293d14674fd6118ec34d0ffb0af` |
| `market-k` | `demos/city/web/public/models/buildings/market-k.glb` | `city-kit-commercial/Models/GLB format/building-k.glb` | [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | `CC0-1.0` | 246976 | 34636 | 2960 | `b28b55feda1ab9835ba08077dc04c58f082516989e2523fb7bc4a156b67df3c2` |
| `apt-l` | `demos/city/web/public/models/buildings/apt-l.glb` | `city-kit-commercial/Models/GLB format/building-l.glb` | [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | `CC0-1.0` | 290516 | 39388 | 3512 | `4c16f0645ee2a2239630f12627512e6516d2dc96f6da83816ec4600e764a1508` |
| `tower-m` | `demos/city/web/public/models/buildings/tower-m.glb` | `city-kit-commercial/Models/GLB format/building-m.glb` | [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | `CC0-1.0` | 301004 | 40520 | 3740 | `4b22a3c84e1ef106ca9670a66325398fbf4479e4e2e8c13c4bffaaafd7f8e3b2` |
| `hospital-n` | `demos/city/web/public/models/buildings/hospital-n.glb` | `city-kit-commercial/Models/GLB format/building-n.glb` | [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | `CC0-1.0` | 341232 | 45644 | 4350 | `f8251f362505016f1eca37a3ae557ea25954654467dfe00814090d8b6706c446` |
| `skyscraper-a` | `demos/city/web/public/models/buildings/skyscraper-a.glb` | `city-kit-commercial/Models/GLB format/building-skyscraper-a.glb` | [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | `CC0-1.0` | 111336 | 19600 | 1292 | `9ec07b77fb492b1d305c1e6c8f74a706839b51d34f64b26e11981536d8b57500` |
| `skyscraper-b` | `demos/city/web/public/models/buildings/skyscraper-b.glb` | `city-kit-commercial/Models/GLB format/building-skyscraper-b.glb` | [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | `CC0-1.0` | 138480 | 22688 | 1592 | `9d681b3ec84de6744e3d457450921792314ffdc17ac769d975bb6a6f5b981d4e` |
| `villa-b` | `demos/city/web/public/models/buildings/villa-b.glb` | `city-kit-suburban/Models/GLB format/building-type-b.glb` | [City Kit (Suburban)](https://kenney.nl/assets/city-kit-suburban) | `CC0-1.0` | 146720 | 27404 | 1748 | `0e39b6b6cc691fae6a6699cfdbc3574cb79d973d9aaf4af4ffb2521512729e7e` |
| `pavilion-m` | `demos/city/web/public/models/buildings/pavilion-m.glb` | `city-kit-suburban/Models/GLB format/building-type-m.glb` | [City Kit (Suburban)](https://kenney.nl/assets/city-kit-suburban) | `CC0-1.0` | 96996 | 22512 | 1112 | `55d69d0355c49ed401afcf13a4e1827682ab03bb1c4b2816ceb3245ef4234277` |
| `sedan` | `demos/city/web/public/models/vehicles/sedan.glb` | `car-kit/Models/GLB format/sedan.glb` | [Car Kit](https://kenney.nl/assets/car-kit) | `CC0-1.0` | 172216 | 36928 | 1368 | `f05d53f97794fa0149ad886ac0864a1d6ea1271ec2728d8062c53fefbfbbb185` |
| `suv` | `demos/city/web/public/models/vehicles/suv.glb` | `car-kit/Models/GLB format/suv.glb` | [Car Kit](https://kenney.nl/assets/car-kit) | `CC0-1.0` | 207572 | 40636 | 1810 | `e9e55fc9f841101557966c97827e9a876822aa08335ffbd859d588da8b9da71f` |
| `taxi` | `demos/city/web/public/models/vehicles/taxi.glb` | `car-kit/Models/GLB format/taxi.glb` | [Car Kit](https://kenney.nl/assets/car-kit) | `CC0-1.0` | 175608 | 35992 | 1408 | `01c1219ebf341ce9fe0fe94f0be5457f8a3e62eac5cdf07e0b5a518ccfb8562e` |
| `van` | `demos/city/web/public/models/vehicles/van.glb` | `car-kit/Models/GLB format/van.glb` | [Car Kit](https://kenney.nl/assets/car-kit) | `CC0-1.0` | 175664 | 37436 | 1418 | `d50a21899e64bfca80ab62c58bc3d4ce811bce95d7f93383730dcaaaba3ed7ba` |
| `bus` | `demos/city/web/public/models/vehicles/bus.glb` | `train-kit/Models/GLB format/train-electric-city-a.glb` | [Train Kit](https://kenney.nl/assets/train-kit) | `CC0-1.0` | 104168 | 31976 | 814 | `6ed6f1cef78e608b2d8ef08bb8de380ac8755ffaffbacaea96f84d7012e61816` |
| `tree-oak` | `demos/city/web/public/models/nature/tree-oak.glb` | `nature-kit/Models/GLTF format/tree_oak.glb` | [Nature Kit](https://kenney.nl/assets/nature-kit) | `CC0-1.0` | 14644 | 5328 | 196 | `90d50176fb71b9241a2d185d01d00d467a74832c5ac512872981cdae9c7d4f9b` |
| `tree-pine` | `demos/city/web/public/models/nature/tree-pine.glb` | `nature-kit/Models/GLTF format/tree_pineRoundA.glb` | [Nature Kit](https://kenney.nl/assets/nature-kit) | `CC0-1.0` | 14488 | 5192 | 204 | `ea68eb9a2643793746eb9d768d0dfcc52fed6f95c4f1b427fcca2e0a02ddbbd5` |
| `bush-large` | `demos/city/web/public/models/nature/bush-large.glb` | `nature-kit/Models/GLTF format/plant_bushLarge.glb` | [Nature Kit](https://kenney.nl/assets/nature-kit) | `CC0-1.0` | 6436 | 2928 | 60 | `4721124cdc650f725cf5d312b6d12eb221941454c918b7de37048fc300f50bc8` |
| `street-lamp` | `demos/city/web/public/models/street/street-lamp.glb` | `city-kit-roads/Models/GLB format/light-curved.glb` | [City Kit (Roads)](https://kenney.nl/assets/city-kit-roads) | `CC0-1.0` | 9492 | 6332 | 92 | `dc74deca1ce793dccc79e575bc0e5f25b1a5557e223a1ad7e16e090a7dd57c7c` |
| `traffic-light` | `demos/city/web/public/models/street/traffic-light.glb` | `city-kit-roads/Models/GLB format/traffic-light.glb` | [City Kit (Roads)](https://kenney.nl/assets/city-kit-roads) | `CC0-1.0` | 20344 | 7536 | 212 | `223cdaa966b0d8520674db33bd0c5e8e65f1313a3f3dbf5409c798c3c60d67b9` |
| `transit-shelter` | `demos/city/web/public/models/street/transit-shelter.glb` | `city-kit-commercial/Models/GLB format/detail-overhang-wide.glb` | [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | `CC0-1.0` | 6716 | 6228 | 64 | `a739f82e98194670bce2fbdd782c1dc7078b3a04b41a5ac8477188379079838b` |
| `solar-panel` | `demos/city/web/public/models/street/solar-panel.glb` | `city-kit-industrial/Models/GLB format/solar-panel-portrait.glb` | [City Kit (Industrial)](https://kenney.nl/assets/city-kit-industrial) | `CC0-1.0` | 21772 | 10416 | 244 | `e034e5177102b4a81e6895cf9d0631f245d4023446449a09aef492e1556a3b21` |
| `pedestrian-a` | `demos/city/web/public/models/characters/pedestrian-a.glb` | `mini-characters/Models/GLB format/character-male-a.glb` | [Mini Characters](https://kenney.nl/assets/mini-characters) | `CC0-1.0` | 245232 | 33728 | 771 | `6bfec7fd165bd3d9abfee824414a032b164e2e6680bf11d364784c051267a4c9` |
| `pedestrian-b` | `demos/city/web/public/models/characters/pedestrian-b.glb` | `mini-characters/Models/GLB format/character-female-a.glb` | [Mini Characters](https://kenney.nl/assets/mini-characters) | `CC0-1.0` | 269200 | 39660 | 924 | `3d1b9fee3589fd991c5964ee41232b18108f80bd6056427040fde3cf3feddc25` |
| `pedestrian-c` | `demos/city/web/public/models/characters/pedestrian-c.glb` | `mini-characters/Models/GLB format/character-worker.glb` | [Mini Characters](https://kenney.nl/assets/mini-characters) | `CC0-1.0` | 260236 | 37880 | 893 | `6a2762687629227b8f0fa0c6d8ecd3dbbc5ac91fe86335ae6b6dd05dd91c317b` |

## 5. Unified Architecture Diagram & AI-Illustrated Visual Assets (`architecture/`)

- **Architecture Diagram Layout & Generator (`architecture/src/{copy.mjs,render-svg.mjs}`, `scripts/export-architecture.mjs`)**: Authored for `vkg-public-demos` (v3 unified architecture specification) and released under **Apache-2.0**. Generates self-contained bilingual (`zh` / `en`) native SVGs (`1600×1320`), 2× Retina PNGs (`3200×2640`), and single-page vector PDFs under `architecture/release/`, with integrity digests tracked in `architecture/checksums.json`.
- **AI-Generated Isometric Spot & Domain Illustrations (`7` PNGs under `architecture/src/art/`)**: Generated via **Nano Banana** (zero-text isometric architectural/industrial dioramas), cropped/trimmed with matching corner tones, sRGB-normalized without embedded ICC profiles, and offline-compressed to baseline sRGB JPEGs (`520px`–`600px` wide) when embedded inside the release SVGs. Included under **Apache-2.0** by repo maintainers.

| Slot | Repo Path | Diagram Placement | Corner Tone | Dimensions | Bytes | SHA-256 |
| :--- | :--- | :--- | :--- | :--- | ---: | :--- |
| `grid` | `architecture/src/art/grid.png` | Bottom showcase card #1 (Smart Grid) | `#F1F4F9` | `950×712` | 954452 | `6e04c486cd002030bd587639cb4226bf54933927a46b7410d1e392ea70f2d539` |
| `netops` | `architecture/src/art/netops.png` | Bottom showcase card #2 (AI Fabric NetOps) | `#F0F3F8` | `1002×721` | 1103959 | `6b8cf9e36fa74252239c5e0c5b0bdc61ca31d43ab72d360528a8820deb979248` |
| `water` | `architecture/src/art/water.png` | Bottom showcase card #3 (Urban Water) | `#F8F4E8` | `868×718` | 936471 | `69db9abce963c44282e6a15090dbbc51eb70b58ee91bd7f80d0de44b2dca2729` |
| `factory` | `architecture/src/art/factory.png` | Bottom showcase card #4 (Smart Factory) | `#F2F5FA` | `926×636` | 853762 | `b2d6d988e505278c47933edf78759e5119c6bf63f13676c77f2e8a1ada0234eb` |
| `city` | `architecture/src/art/city.png` | Bottom showcase card #5 (Smart City) | `#F1F8F1` | `1036×733` | 1140833 | `4c16adae295b83cff6b7035f940d5c6351a7b550eb03c6fa74e4d6f2bb7573eb` |
| `ontology` | `architecture/src/art/ontology.png` | Zone 2 spot graphic (Objects · Links · Time) | `#F3FAF2` | `840×528` | 437917 | `65ef8ff17da74a1a88785d714ee7bf643a29588ec423a2f792770e8651dded3e` |
| `hitl` | `architecture/src/art/hitl.png` | Zone 3 spot graphic (3D Twin & Human Approval) | `#FFFFFF` | `988×675` | 678712 | `86a67a7d314be0535e7a76e170613a6f1272314d0a37290cd45098e5ed70a745` |

See [`architecture/checksums.json`](architecture/checksums.json) and [`architecture/README.md`](architecture/README.md) for full SHA-256 verification records of all 6 release deliverables (`vkg-dynamic-ontology-architecture-{zh,en}.{svg,png,pdf}`).
