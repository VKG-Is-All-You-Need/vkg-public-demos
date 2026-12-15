# Unified Architecture Diagram (`architecture/`)

Bilingual (`zh` / `en`) source specification, trimmed isometric illustrations, and pre-built downloadable release files for the **Dynamic Ontology System over Virtual Knowledge Graphs** (*基于虚拟知识图谱的动态本体系统*) 16:9 v10 architecture diagram.

## Directory Layout

- `architecture/src/art/*.png`: 2 trimmed zero-text isometric illustrations (`ontology`, `hitl`).
- `architecture/src/copy.mjs`: Bilingual Simplified Chinese (`zh`) and English (`en`) copy definitions and forbidden-terminology checks.
- `architecture/src/render-svg.mjs`: Deterministic pure-native 16:9 SVG generator (`viewBox="0 0 1600 900"`, zero `<foreignObject>`, zero `<script>`, zero external HTTP dependencies, inline sRGB JPEG artwork).
- `architecture/release/`: Pre-built static release artifacts served at `./architecture/` on the Portal and committed so CI / GitHub Pages (`npm run build:site`) never require a headless browser at build time:
  - `vkg-dynamic-ontology-architecture-zh.{svg,png,pdf}`
  - `vkg-dynamic-ontology-architecture-en.{svg,png,pdf}`
- `architecture/checksums.json`: SHA-256 digests and byte sizes verified by `npm run verify:hygiene`.

## Regenerating Release Artifacts (Maintainers)

```bash
npm run export:architecture
```

### Toolchain & Font Notes

- **Node.js**: `>= 22` (tested on `v24.22.1`)
- **Playwright Chromium**: `playwright@1.56.0` (`chromium-1228`) for bounding-box verification, 2× Retina `3200×1800` PNG capture, and single-page 16:9 vector PDF rendering
- **Python Pillow**: `12.x` for sRGB JPEG inline compression (`600px` / `520px` wide) and lossless PNG optimization
- **Poppler (`pdffonts`, `pdftotext`, `pdfimages`, `pdfinfo`)**: verifies single-page `1600×900 px` (16:9) output, embedded font subsets, searchable vector text, and exactly 2 embedded images
- **Fonts**: Uses `Noto Sans CJK SC` (`SIL OFL-1.1`) / `Noto Sans` for crisp CJK + Latin glyphs embedded as font subsets in PDF exports
- **Optional Outlined SVG**: If downstream print/DTP workflows require glyph outlines without installed fonts, convert via Inkscape:

  ```bash
  inkscape architecture/release/vkg-dynamic-ontology-architecture-zh.svg \
    --export-text-to-path --export-plain-svg -o architecture-zh-outlined.svg
  ```
