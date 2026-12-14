# Third-Party Notices & Licenses

Source code authored in this repository is licensed under the **Apache License, Version 2.0** (`LICENSE`). Bundled or imported third-party open-source packages, WASM binaries, fonts, and benchmark models retain their respective licenses below.

---

## 1. Runtime & Browser WASM Dependencies

| Package | Version | License | Upstream Repository | Used By |
| :--- | :--- | :--- | :--- | :--- |
| `@electric-sql/pglite` | `0.6.1` | `Apache-2.0` (contains PostgreSQL under PostgreSQL License) | <https://github.com/electric-sql/pglite> | All demos |
| `@electric-sql/pglite-postgis` | `0.3.1` | `Apache-2.0 AND GPL-2.0-or-later` | <https://github.com/electric-sql/pglite> | `demos/water` **only** |
| `epanet-js` | `0.9.0` | `MIT` (wraps US EPA EPANET 2.2) | <https://github.com/epanet-js/epanet-js-toolkit> | `demos/water` |
| `three` | `0.186.1` | `MIT` | <https://github.com/mrdoob/three.js> | `packages/vkg-3d-layers` & all demos |
| `shacl-engine` | `0.1.5` | `MIT` | <https://github.com/rdf-ext/shacl-engine> | `packages/vkg-browser-runtime` & all demos |
| `n3` | `2.13.12` | `MIT` | <https://github.com/rdfjs/N3.js> | `packages/vkg-browser-runtime` & all demos |
| `@rdfjs/data-model` | `2.1.2` | `MIT` | <https://github.com/rdfjs-base/data-model> | `packages/vkg-browser-runtime` & all demos |
| `@rdfjs/dataset` | `2.0.3` | `MIT` | <https://github.com/rdfjs-base/dataset> | `packages/vkg-browser-runtime` & all demos |
| `@noble/hashes` | `2.4.0` | `MIT` | <https://github.com/paulmillr/noble-hashes> | `packages/vkg-browser-runtime` & all demos |
| `react`, `react-dom` | `18.3.1` (`water`), `19.x` (`grid`, `netops`, `factory`) | `MIT` | <https://github.com/facebook/react> | All demos |
| `lucide-react` | `0.511.0` | `ISC` | <https://github.com/lucide-icons/lucide> | `demos/grid` |
| `@fontsource-variable/inter` | `5.3.0` | `SIL OFL-1.1` | <https://github.com/fontsource/font-files> | `demos/netops` |
| `@fontsource-variable/jetbrains-mono` | `5.3.0` | `SIL OFL-1.1` | <https://github.com/fontsource/font-files> | `demos/netops` |
| `@fontsource/instrument-serif` | `5.3.0` | `SIL OFL-1.1` | <https://github.com/fontsource/font-files> | `demos/netops` |

---

## 2. Detailed GPL-2.0-or-later Notice for Water Demo (`@electric-sql/pglite-postgis@0.3.1`)

`demos/water` bundles `@electric-sql/pglite-postgis@0.3.1`, which is dual-part licensed as **`Apache-2.0 AND GPL-2.0-or-later`**:

1. **JavaScript/TypeScript wrapper (`dist/index.*`)**: Licensed under the **Apache License, Version 2.0**.
2. **PostGIS WebAssembly extension archive (`postgis.tar-*.gz`)**: Contains **PostGIS** compiled to WebAssembly together with its underlying geospatial libraries (including **GEOS** [LGPL-2.1-or-later], **PROJ** [MIT], **GDAL** [MIT/X], and **SFCGAL/CGAL** where built), licensed under the **GNU General Public License, version 2 or (at your option) any later version (`GPL-2.0-or-later`)**.

### Corresponding Source & Build Instructions

When static builds of `demos/water` are distributed (including via `site-dist/water/` on GitHub Pages), the complete license text and PostGIS/library notices are included at `site-dist/water/POSTGIS_WASM_LICENSE.txt` (verbatim copy of `@electric-sql/pglite-postgis/LICENSE`).

The corresponding source code and WebAssembly build scripts for `@electric-sql/pglite-postgis@0.3.1` are maintained upstream at:

- **PGlite Monorepo (`@electric-sql/pglite-postgis@0.3.1`)**: <https://github.com/electric-sql/pglite> (directory `packages/pglite-extensions/pglite-postgis`, matching the `@electric-sql/pglite-postgis@0.3.1` release tag and its recorded `postgres-pglite` submodule commit).
- **PostgreSQL + PostGIS WASM Fork & Build Scripts**: <https://github.com/electric-sql/postgres-pglite> (`build-pglite.sh`, `pglite/build-postgis.sh`, `pglite/other_extensions/Makefile`, `pglite/builder/Dockerfile`).
- **Upstream PostGIS**: <https://github.com/postgis/postgis> (included as the `pglite/other_extensions/postgis` submodule of `postgres-pglite`).

Note: `grid`, `netops`, and `factory` do **not** depend on or bundle `@electric-sql/pglite-postgis`.

---

## 3. Optional Full-Stack / Server-Mode Reference Tools (`VITE_RUNTIME_MODE=http`)

When optionally running `VITE_RUNTIME_MODE=http` locally with Docker Compose and Python (`demos/*/backend/`, `demos/*/pyproject.toml`), containers and Python packages remain separate external installations not bundled into static browser artifacts:
- **PostgreSQL 16** (`postgres:16-alpine`, PostgreSQL License) & **PostGIS 16-3.5** (`postgis/postgis:16-3.5`, GPL-2.0-or-later)
- **Ontop 5.2.1** (`ontop/ontop:5.2.1`, Apache-2.0)
- **EPANET 2.2 / WNTR** (`wntr`, Revised BSD License) & **pandapower** (BSD-3-Clause)
- **Eclipse BaSyx Python SDK** (`basyx-python-sdk`, EPL-2.0) & **pyshacl** (Apache-2.0)
