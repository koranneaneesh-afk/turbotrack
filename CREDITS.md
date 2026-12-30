# CREDITS

## Project
- MIDNIGHT VECTOR code and procedural visuals: original project work in this repository.

## Third-party assets
No third-party game assets are bundled or fetched by default.

The asset pipeline (`scripts/fetch-assets.mjs` + `scripts/assets.manifest.json`) is manifest-driven and only downloads entries explicitly listed in the manifest. Do not add URLs that have not been verified. Only CC0 or CC-BY assets are allowed; CC-BY entries must include attribution below.

When an asset is added, record:
- asset name / id
- source page URL
- author
- license (CC0 / CC-BY x.y)
- files used
- modifications (resized, converted to KTX2, color-adjusted, etc.)

## Runtime libraries
- Three.js (MIT) — rendering library loaded via npm dependency (see `package.json`/lockfile).
- Vite / Vitest / TypeScript / Playwright (dev tooling; see lockfile).

## Fonts / system
- UI uses system fonts (no bundled third-party font files).
