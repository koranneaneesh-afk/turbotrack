# MIDNIGHT VECTOR

An original single-player browser highway traffic-cutting game. Strict TypeScript, Vite, Three.js (WebGL2), custom 240 Hz vehicle physics and procedural presentation. No third-party game assets are used yet; all current visuals and audio-free surfaces are generated in code.

## Status - Milestone 5 (Assets/materials/lighting foundation)

Delivered through M4: custom physics and a single procedural car, a seeded deterministic endless highway (run mode) with chunk streaming, divided 4+4 lane road, barriers/collision, streetlights, gantries, overpasses, tunnel sections, skyline/scenery, and floating origin, plus highway traffic (12+ vehicle types using IDM car-following and MOBIL lane changes, working headlights/brake lights, horn, and swept player-vs-traffic collisions). The Meridian Proving Loop remains available as handling/test mode (Tab toggles Loop/Highway). Steering is speed-sensitive with keyboard rate shaping, and the handbrake initiates a rear-slip drift that can be caught with countersteer (ESC/TC stand down while the car is sliding). The Kestrel Vanta R is a sculpted 1998 GT coupe with lofted bodywork, glass-covered lamps, an interior and PBR materials. Scoring/HUD includes near-miss/close-call/split/oncoming bonuses, combo decay, crash rules, pause, and per-car best score saved in local storage.

Milestone 5 foundation in this build: manifest-driven asset fetch script (`scripts/fetch-assets.mjs`, empty verified manifest), GLB inspector (`scripts/inspect-car.mjs`), KTX2 conversion helper (`scripts/build-ktx2.mjs`), `CREDITS.md`, a GLB car loader/normalizer fallback path (`src/vehicles/glbCarLoader.ts`), and runtime lighting/surface presets (`L` night/dusk/day, `K` dry/wet) with wet grip scaling. No third-party assets have been downloaded or invented; procedural visuals remain the default.

- **Car:** Kestrel Vanta R â€” 1998 coupe, RWD, 6-speed, 495 hp, defined in `public/assets/cars.json` and loaded/validated at runtime; built in code from lofted bodywork, PBR paint/glass/chrome/leather materials and lathe-turned wheels in `src/vehicles/`.
- **Physics:** 240 Hz fixed step with render interpolation. Four-wheel Pacejka-style combined-slip tyres with load transfer, suspension, aero, torque curve, clutch, automatic and manual gearbox, limited-slip differentials, and toggleable ABS / traction control / stability control. Swept collisions (barriers and traffic) cannot tunnel at 300 km/h.
- **Road:** Meridian Proving Loop â€” a closed 8.25 km stadium circuit (1300 m straights, 900 m radius turns) with run-off shoulders, barriers, start gantry, streetlights, trees and distant hills â€” and the seeded Midnight Highway with pooled traffic.
- **Presentation:** procedural dusk sky, procedural PBR-style textures, shadowed car and streetlights, headlight spotlights and glows, chase camera, HUD (speed, gear, RPM tach, assist chips) and a live debug telemetry panel.
- **Note:** there is no game audio yet (arrives in Milestone 7). `stats.zeroTo100` in `cars.json` is a marketing claim; measured 0â€“100 km/h is about 5.2 s.

## Controls

| Key | Action |
| --- | --- |
| W / S (or â†‘ / â†“) | Throttle / brake (in automatic: hold S at standstill for reverse) |
| A / D (or â† / â†’) | Steer left / right |
| Space | Handbrake |
| Shift | Clutch pedal (manual) |
| Q / E | Shift down / up (manual mode) |
| M | Toggle automatic / manual gearbox |
| 1 / 2 / 3 | Toggle ABS / traction control / stability control |
| H | Horn (highway traffic) |
| Tab | Switch between Loop and Highway |
| F | Toggle telemetry panel |
| L | Cycle lighting (night / dusk / day) |
| K | Toggle surface (dry / wet) |
| P / Esc | Pause / resume |
| R | Reset car to the start grid |

## Commands

```sh
npm install
npm run dev        # Vite dev server
npm run typecheck  # tsc --noEmit
npm test           # Vitest physics, drivetrain, collision, guard suites
npm run build      # typecheck + production bundle into out/
npm start          # serve out/ on 0.0.0.0:$PORT (default 10000), Node built-ins only
npm run launch     # build, serve out/ with vite preview, drive the game in Chrome
                   # via playwright-core, measure FPS, write screenshots/ + report JSON
npm run launch:live  # run the same browser check against the live deployment
```

`npm run launch` expects Chrome at `C:\Program Files\Google\Chrome\Application\chrome.exe` (override with `CHROME_PATH`) and uses GPU flags for headless WebGL2. Outputs land in `screenshots/` (`m1-launch.png`, `m1-launch-idle.png`, `m1-launch-report.json`; the live check writes `live-launch*`). Node 22.12 or newer is required (`.node-version` pins 22.12.0 for CI and Render).

## Deployment

The game is live at **https://turbotrack-7s7o.onrender.com/** as a Render Web Service that deploys automatically from `main` of `github.com/koranneaneesh-afk/turbotrack` (repo name kept so the Render link and URL stay the same).

- Build command: `npm run build` (installs dev dependencies, typechecks, emits the static site into `out/`).
- Start command: `npm start` â†’ `scripts/serve.mjs`, a zero-dependency static server that binds `0.0.0.0:$PORT`, serves hashed bundles as immutable, other files with `no-cache`, and answers route-like paths such as the old `/play` bookmark with `index.html`.
- Vite uses a relative base, so the same `out/` also works from any sub-path or plain file server.
- `public/sw.js` is a self-removing cleanup worker deployed at the same path as the previous app's service worker; together with `retireLegacyOfflineCache()` in `src/main.ts` it clears the old offline caches and unregisters any worker left in a returning player's browser. The game itself registers no service worker.

To ship a change: commit to `main` and push (or open a PR and merge). Render rebuilds and restarts on its own; `npm run launch:live` verifies the deployed build end to end once it is up.

## Layout

```
index.html, src/main.ts, src/style.css   App shell, HUD markup and styling
src/config/tuning.ts                     Single home for every tuning constant
src/core/                                Math helpers, seeded RNG, loop geometry
src/physics/                             Vehicle, tyres, drivetrain, steering, aero, collisions
src/vehicles/                            Car catalog loader, materials, lofted car geometry, wheels, traffic visuals
src/scoring/                             Score/combo rules and per-car local leaderboard
src/world/                               Meridian Proving Loop and its Three.js scene
src/render/                              Renderer, environment/lighting, chase camera, debug overlay
src/input/                               Keyboard/gamepad input mapping and edge actions
src/game/                                Game loop, step accumulator, telemetry glue
tests/                                   Vitest suites (physics, drivetrain, collision, guards)
scripts/serve.mjs                        Production static server used by `npm start` / Render
scripts/launch-check.mjs                 End-to-end launch + FPS + screenshot check (local or --url)
scripts/fetch-assets.mjs                 Manifest-driven CC0/CC-BY asset downloader (no invented URLs)
scripts/inspect-car.mjs                  GLB/GLTF node/material summary
scripts/build-ktx2.mjs                   Optional PNG/JPG -> KTX2 conversion helper
scripts/assets.manifest.json             Verified asset manifest (empty by default)
public/assets/cars.json                  Per-car hardware specifications
public/sw.js                             Self-removing cleanup worker for the previous app's offline cache
.github/workflows/ci.yml                 Typecheck, tests and production build on push / PR
PLAN.md                                  Full milestone plan for the project
```

Remaining M5+ work: populate `scripts/assets.manifest.json` with verified CC0/CC-BY URLs and record them in `CREDITS.md`, add real fetched PBR/HDRI assets, then continue with full car roster/garage (M6) and audio/effects/menus/optimisation (M7).
