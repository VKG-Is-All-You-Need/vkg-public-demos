# `demos/city` — VKG × Urban Data Fusion (城市多源数据融合 3D 孪生)

Ported from [`VKG-Is-All-You-Need` (`examples/city`)](https://vkg-is-all-you-need.github.io/examples/city/) as a standalone native **Vite + TypeScript + Three.js** scenario inside `vkg-public-demos`, with upgraded CC0 open-source 3D `.glb` architecture, vehicles, nature, street furniture, and characters.

> **Simulation & Execution Disclosure (Browser-Native Zero-Backend)**:
> - All **8 urban data sources** (`gis`, `traffic`, `mobility`, `iot`, `weather`, `commerce`, `hr`, `community`) are **simulated deterministically in-browser** in TypeScript from fixed random seeds covering a 7-day urban schedule.
> - All **11 cross-source queries** execute dynamically in the browser TypeScript engine against the simulated sources; toggling any data source immediately drops or degrades dependent results and 3D graph links.
> - The **Federated SQL (Trino / Ontop R2RML) code blocks** displayed below the 3D viewport are **illustrative query rewrites** showing how the ontology queries correspond to federated catalog SQL in production deployments.

---

## Quickstart

Run from the repository root (`vkg-public-demos`):

```bash
# Install unified workspace dependencies once at root
npm install

# Typecheck & run City unit tests
npm run typecheck -w demos/city/web
npm run test -w demos/city/web

# Start Vite dev server (http://127.0.0.1:19500)
npm run dev -w demos/city/web

# Production build (outputs demos/city/web/dist/ with base: './')
npm run build -w demos/city/web
```

### Bilingual & Theme Controls

- Switch cleanly between Simplified Chinese (`zh-CN`, default) and English (`en`) via the prominent **`中文 · EN`** / **`EN · 中文`** button in the header and 3D control bar, or via `?lang=zh` / `?lang=en` (`localStorage` persisted).
- Switch between Dark and Light UI themes via the header theme button; toggle 3D night lighting independently via the moon button in the 3D timeline bar.

---

## 3D Model Attribution Summary

Curated, normalized, and offline-optimized `.glb` assets (**26 models**, `646,788` bytes total) in `demos/city/web/public/models/` are sourced from **Kenney** (<https://kenney.nl>) under **CC0 1.0 Universal (Public Domain)**:

- `City Kit (Commercial)` — towers, skyscrapers, hospital, market hall, storefront shops, clinics, transit canopy
- `City Kit (Suburban)` — lakeside pavilion, mid/low-rise residential villa variants
- `City Kit (Industrial)` — weather station solar array panel
- `City Kit (Roads)` — curved street lamps, traffic light housings
- `Car Kit` — sedans, SUVs, taxis, delivery vans
- `Train Kit` — transit shuttle/bus body
- `Nature Kit` — oak trees, round pine trees, park bushes
- `Mini Characters` — stylized pedestrian variants

See root [PROVENANCE.md](../../PROVENANCE.md) and [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) for per-asset SHA-256 checksums, optimization parameters, and full license records.
