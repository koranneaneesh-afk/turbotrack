# CREDITS

## Project
- MIDNIGHT VECTOR code and procedural visuals: original project work in this repository.

## Third-party assets
Only verified CC0/CC-BY assets are used. Manifest: `scripts/assets.manifest.json`.

### Moonless Golf (HDRI)
- Asset: Moonless Golf (1k HDR)
- Source: https://polyhaven.com/a/moonless_golf
- Download: https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/moonless_golf_1k.hdr
- Author: Greg Zaal / Poly Haven
- License: CC0 (https://polyhaven.com/license)
- Files used: `public/assets/hdri/moonless_golf_1k.hdr`
- Modifications: downloaded 1k HDR; used as runtime environment/background lighting.

### Asphalt 04 (Texture)
- Asset: Asphalt 04 (1k JPG PBR set)
- Source: https://polyhaven.com/a/asphalt_04
- Downloads: https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_04/asphalt_04_diff_1k.jpg , https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_04/asphalt_04_nor_gl_1k.jpg , https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_04/asphalt_04_arm_1k.jpg
- Author: Rob Tuytel / Poly Haven
- License: CC0 (https://polyhaven.com/license)
- Files used: `public/assets/textures/asphalt_04/asphalt_04_diff_1k.jpg`, `public/assets/textures/asphalt_04/asphalt_04_nor_gl_1k.jpg`, `public/assets/textures/asphalt_04/asphalt_04_arm_1k.jpg`
- Modifications: downloaded 1k JPG maps; used for road PBR material (AO/roughness/metalness from ARM).

## Runtime libraries
- Three.js (MIT) - rendering library loaded via npm dependency (see `package.json`/lockfile).
- Vite / Vitest / TypeScript / Playwright (dev tooling; see lockfile).

## Fonts / system
- UI uses system fonts (no bundled third-party font files).
