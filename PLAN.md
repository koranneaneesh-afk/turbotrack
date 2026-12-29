# MIDNIGHT VECTOR — Build Plan

> Original single-player highway traffic-cutting game. Browser-first (WebGL2), strict TypeScript, no game engine.
> Branding, manufacturers, car names, UI and copy are original. The game is *inspired by* the traffic-cutting server genre; it does not use any real marque, model, track, logo or third-party game asset.

## 1. Product decisions

| Topic | Decision |
| --- | --- |
| Title | **MIDNIGHT VECTOR** |
| Fantasy brands | Kestrel Works, Sable Motors, Halcyon Motor Co., Oryx Automotive, Bramble Motors, Northwind Vehicles, Meridian Commercial, Vantage Coachworks |
| Default session | Night, dry, 25 traffic vehicles / km / direction, auto gearbox, assists on |
| Player goal | Survive the endless highway, cut through traffic at speed, chain near misses, climb the per-car leaderboard |
| Run end | Third hard crash banks nothing and ends the run; light contact halves the multiplier |
| Input | Keyboard + gamepad, remappable, with speed-sensitive and rate-limited steering |
| Licence posture | Only CC0 / CC-BY assets; licences recorded in `CREDITS.md`; no invented URLs |

### Architecture at a glance

```
Input ──► Game (state machine: menu / garage / run / pause)
            │
            ├─► Fixed-step loop (240 Hz physics, render interpolation)
            │      ├─ Vehicle (rigid body + 4 wheels + engine/clutch/gearbox/LSD)
            │      ├─ Collision (swept OBB/capsule queries, response)
            │      ├─ Traffic AI (IDM + MOBIL, signals, reactions, passability guard)
            │      └─ Score (per-step event stream: near miss, split, contact, crash)
            │
            ├─► World (seeded highway chunks, floating origin, pools)
            ├─► Scene/View (Three.js: cars, road, environment, cameras, effects, post FX)
            ├─► UI (DOM HUD, garage, menus, settings, remapping)
            └─► Audio (Web Audio graph driven by physics state)
```

Simulation is engine-independent plain TypeScript. Three.js only reads interpolated snapshots. Physics, scoring, generation and traffic planning run headlessly under Vitest.

## 2. Hard rules baked into the codebase

- No `BoxGeometry` and no cube-shaped props, cars, particles or placeholders. Geometry is built from smooth lofts, lathes, capsules, tubes, extruded profiles and splines. A lint-style Vitest guard scans `src/` for `BoxGeometry`, `Box3` misuse as geometry, and boxy `CylinderGeometry` radial counts below 8.
- Visible surfaces use textures (PBR maps where lit): every material has an albedo/roughness/normal or procedural fallback map. Nothing visible is a bare untextured flat material.
- Effects are soft-edged, textured, camera-facing or velocity-stretched sprites: flipbook tire smoke, spark streaks with gravity, rain streaks, road spray. No cube particles.
- Every tuning number lives in `src/config/tuning.ts`. Vehicle specifications (mass, drivetrain, torque curve, gears, dimensions) live in `public/assets/cars.json`.
- No stubs, no `TODO`s, no dead placeholder systems in a shipped milestone.

## 3. Technology

- **TypeScript (strict)** with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `noImplicitOverride`.
- **Vite** (latest stable) for dev/build, static public assets.
- **Three.js** (latest stable, WebGL2 renderer) for rendering only. APIs checked against the installed version's type definitions and official docs before use.
- **Web Audio API** for the procedural engine/turbo/wind/tire/doppler/horn mix.
- **Vitest** for unit tests.
- **playwright-core** driving the locally installed Chrome for launch, screenshots, console checks and measured FPS.
- No physics library, no UI framework, no state library.

## 4. Coordinate, timing and memory conventions

- Three.js world: right-handed, `+Y` up. Car forward is local `+Z`; local `+X` is the car's right side. Heading `psi` rotates local `+Z` toward world `+X`.
- Planar physics uses `(x, z)` world metres, heading `psi` (rad), body velocities `(u` forward, `v` left) and yaw rate `r` (positive left).
- Units are SI internally (m, s, kg, N, rad). The HUD converts to km/h, RPM, degrees.
- Physics runs at **240 Hz** (`DT = 1/240`). The loop accumulates real time, clamps frame delta, runs at most `MAX_STEPS` per frame and exposes `alpha` for render interpolation between previous/current snapshots.
- Hot loops allocate nothing: preallocated `WheelState` arrays, scratch vectors, pooled particles and pooled traffic entries. Render-side DOM writes are throttled.
- Floating origin: the world recenters chunks and actors whenever the player is beyond a threshold from the origin (Milestone 2+). Physics positions are always near the origin.

## 5. Vehicle physics design

One core model (`Vehicle`) parameterised by `CarSpec`; drivetrain layout decides driven wheels and torque split.

### 5.1 Rigid body
- States: world `(x, z)`, `psi`, body `(u, v)`, yaw rate `r`, plus suspension heave `z`, pitch and roll with velocities.
- Forces: four tyre forces at contact patches, aero drag, rolling resistance, downforce, gravity component (flat in Milestone 1), collision impulses.
- Equations in body frame with Coriolis terms (`u_dot = Fx/m + v*r`, `v_dot = Fy/m - u*r`). Semi-implicit Euler at 240 Hz.

### 5.2 Suspension and load transfer
- Each corner has spring rate, damper, static load, bump-stop clamp. Corner compression derives from heave/pitch/roll; spring forces integrate into heave/pitch/roll accelerations and into per-wheel normal load.
- Tyre lateral/longitudinal forces acting at ground height add pitch/roll moments (`h * Fx`, `h * Fy`), so acceleration, braking and cornering transfer load through springs and dampers rather than a canned formula.
- Downforce adds speed-squared load to each axle. Load sensitivity slightly reduces tyre friction at high load.

### 5.3 Tyres
- Simplified Pacejka magic formula, normalised peak grip: `F = D * sin(C * atan(B*s - E*(B*s - atan(B*s))))`.
- Combined slip: normalised slip vector `(sigma_x, sigma_y)` from slip ratio and `tan(alpha)`, one shared magnitude curve so friction ellipse behaviour emerges; force direction opposes slip.
- Low-speed relaxation via a reference speed floor and slip smoothing. Per-wheel angular velocity is integrated (`I_w * omega_dot`) from drive torque, brake torque, rolling resistance and tyre reaction. Lock-ups and wheelspin are therefore real states.
- Per-axle grip multipliers allow the "grip bias" garage tune.

### 5.4 Drivetrain
- Engine: torque curve piecewise-linear interpolation, throttle map, friction and engine braking, idle governor, rev limiter. State: engine omega.
- Clutch: viscous capacity-limited coupling between engine omega and gearbox input speed (`omega_wheel * finalDrive * gearRatio`), engagement 0..1. Launches slip; shifts open the clutch.
- Gearbox: automatic (RPM/throttle shift maps, kickdown, shift time) and manual (clutch input, sequential shifts, optional auto-clutch below stall). Reverse gear included.
- Differentials: open baseline + viscous/clutch LSD locking torque proportional to left/right wheel speed difference, capped; FWD/RWD/AWD use the same driven-wheel solver with configurable front/rear torque split and centre coupling. FWD gets lift-off oversteer/understeer traits from weight distribution and front driven tyre load; AWD has mechanical traction advantage; RWD power-oversteer from LSD and rear load.

### 5.5 Steering and assists
- `SteeringController`: speed-sensitive maximum steer angle, input target from keyboard (ramped) or gamepad (analogue, deadzone, response curve), rate limit on actual road-wheel angle with faster return-to-centre. Ackermann geometry on front wheels.
- ABS: per-wheel brake release when wheel speed falls below vehicle speed threshold; restores smoothly. Toggleable.
- TC: throttle cut and mild per-wheel brake when driven wheels exceed slip threshold; toggleable.
- Stability control: compares yaw rate to grip-limited desired yaw rate, applies individual-wheel brake corrections and torque reduction; toggleable.
- Assists only scale driver inputs; raw physics remains intact.

### 5.6 Collision
- `CollisionWorld` holds static barrier segments and dynamic traffic OBBs.
- Continuous swept tests (moving OBB/capsule vs segment and OBB) using conservative advancement / swept-SAT with time-of-impact. At 300 km/h a frame moves ~0.35 m, smaller than any collider thickness, but swept tests still guarantee no tunnelling at low frame rates or high speed.
- Static barriers: compute time of impact along motion, place the car at contact, reflect normal velocity with restitution, apply friction and yaw impulse, report contact strength.
- Contact classification: `hard` when normal impulse/speed change exceeds threshold or a hard collision occurs; `light` otherwise. Event stream goes to scoring and effects.

## 6. World generation (Milestones 2+)

- Seeded PRNG (`mulberry32` + string hash); identical seed guarantees identical chunk layout, traffic, weather and props.
- Highway centreline is an arc-length-parameterised spline: gentle curvature and elevation, 4 lanes × 3.6 m in each direction, 2.4 m shoulders, median barrier with 1.2 m gap. Player default carriageway is right-hand traffic; oncoming carriageway reachable via incidents/median gaps at designated overpass/tunnel-free zones.
- Endless chunk stream: chunks are ~120 m long, generated ahead, recycled behind. Deterministic features by `(seed, side, chunkIndex)`: curvature/elevation control points, overpasses, tunnels, gantries, streetlights, billboards, skyline clusters, terrain, guardrails. LOD levels switch by distance; infrastructure uses InstancedMesh.
- Floating origin recentres world chunks, pooled props, traffic and player physics when |x| or |z| exceeds 4 km; deterministic chunk keys are offset-aware.
- Road/terrain/props built with ribbon, loft, tube, lathe and instanced geometry only; no cubes. Tunnel portals and overpasses use rounded/extruded profiles.
- Environment presets: night (default), dusk, day × dry/wet. Wet lowers tyre-road µ, raises spray/reflection and rain audio; puddles from masked roughness.
- Object pools: traffic slots, smoke/spray/spark/rain sprites, sign/lamp variants, audio voices.

## 7. Traffic AI (Milestone 3)

- Up to 96 active vehicles, density setting default 25 vehicles/km/direction (spawned out of sight ahead/behind, despawned outside a window). Traffic runs on lane-centric Frenet coordinates relative to the highway spline, then converts to world poses.
- Longitudinal control: IDM with lane-dependent desired speeds 80–130 km/h, per-driver aggressiveness, safe time headway, minimum gap. Emergency braking propagates; no unavoidable walls: a passability guard tests every lane slice ahead and rejects/rewrites spawns/changes that would close all lanes with stopping distance.
- Lane changes: MOBIL utility (own acceleration gain vs follower/leader impedances), turn signal active before every change (minimum 0.7 s), smooth lateral blend, abort if gap disappears.
- Signals and lights: brake lights on deceleration, indicators during changes, hazards for erratic drivers.
- Erratic minority (~8%): occasional late braking, slight lane wander, inconsistent headway. Still subject to passability guard.
- Reactions: player high beams within reaction cone trigger slow drivers to yield/move over after a delay; horn triggers startled/annoyed responses (some brake-check, most clear the lane). Both have cooldowns.
- Vehicle types: 12+ classes (sedan, compact, crossover, SUV, pickup, van, taxi, shuttle, city bus, coach, box truck, semi + trailer) with randomized paint and wear. Car-following accounts for length and acceleration limits.
- Oncoming carriageway: traffic runs opposite the player's heading; near-miss/contact code understands relative velocities.

## 8. Scoring (Milestone 4)

- Per-step score only above 80 km/h, rate scaled by speed band and multiplier. Combo multiplier increases per near miss (soft cap via config), decays after 4 s without a near miss, decays faster below the speed floor.
- Near miss: closest lateral gap < 1.2 m at closing speed > 30 km/h. Tighter gap yields a higher tier. Splitting two vehicles in adjacent lanes (one left, one right within a time window) awards a split bonus and a larger multiplier bump.
- Light contact halves the multiplier and emits a contact penalty flash; a hard crash banks nothing (score and combo reset for the run) and increments crash count; 3 hard crashes end the run.
- Oncoming-lane passes earn a bonus multiplier/score. Personal best and local top-10 leaderboard stored per car id in `localStorage`; garage shows best score, top speed, clean distance, near-miss count.
- Deterministic event stream unit-tested for every rule above.

## 9. Rendering and feel (Milestones 5–7)

- `WebGLRenderer` with ACES filmic tone mapping, sRGB output, PCF soft shadows, `powerPreference: 'high-performance'`.
- PBR materials from Poly Haven / ambientCG: asphalt, concrete, corrugated guardrail metal, painted lines, grime, plus car-specific clearcoat paint, glass, rubber, metal. HDRI night/dusk environment via PMREM.
- KTX2 textures (Basis) served for runtime; build script converts downloaded PNG/JPG to `.ktx2` and generates LOD variants. Source files cached under `public/assets/source` or a build cache; credits retained.
- Cars: runtime loads `public/assets/cars.json`, resolves `assets/cars/<id>.glb` via `GLTFLoader` + `KTX2Loader`; normaliser inspects nodes, converts axes/scale to metres, locates the four wheel nodes, re-parents wheel pivots for steering/spin, classifies paint/glass/light materials. If a GLB is missing, a smooth lofted-spline procedural car (paint, glass, lights, round wheels) is built from the spec. `scripts/inspect-car` prints GLB node tree, bounds and material names.
- Car visuals: clearcoat paint with metal-flake texture, tinted glass, emissive head/tail lamp lenses, license plate texture, detailed round wheels (lathe tyre, rim, spokes, disc, caliper). Headlight spot lights, glow sprites and light cones; tail-light glow and brake intensity.
- Sky/lighting: HDRI sky dome, sun/moon directional light, fog. Night uses light pools, lit signs, skyline emissive windows (procedural texture on rounded cylinder/loft towers — no cubes).
- Effects: sprite particle system with soft-edged textures — tire smoke flipbook, velocity-stretched sparks with gravity, rain streaks, wheel road spray, skid marks (ribbon decals). Pooled, one draw call per texture atlas where possible.
- Cameras: chase, hood, bumper, cockpit; speed-based FOV, spring smoothing, subtle shake scaled by speed/impacts, look-back. Cockpit has interior dash/steering wheel geometry (no box).
- Post: restrained bloom via `EffectComposer`/`UnrealBloomPass`, motion blur, FXAA/SMAA/MSAA appropriate to backend. Cascaded shadow maps for directional light following the player.
- HUD (DOM/CSS): speed, gear, RPM tach, score, multiplier, combo timer ring, near-miss popups, crash/contact flashes, minimap optional. Pause, settings, key/gamepad remapping, graphics presets (Low/Medium/High/Ultra) with quality scaling.
- Audio: procedural RPM/load engine per car spec (oscillator/noise layers + filter), turbo spool/blow-off, backfire crackle, tyre squeal from slip, wind noise from speed, doppler pass-by whoosh for traffic, horns (player horn + AI reactions). Master/individual volumes in settings.

## 10. Performance budget

- Target 60 fps at 1080p on mid-range laptop GPU (AMD Radeon 780M class in dev).
- < 300 draw calls, < 500k visible triangles typical. Instancing for guardrails/posts/streetlights/skyline/vegetation; LOD switches; pooled traffic/props.
- Geometry and materials shared; merge static chunk props per material where instancing is not suitable.
- No per-frame allocations in physics, traffic or effects hot loops; reusable scratch objects; avoid DOM churn in HUD.
- KTX2 compressed textures with mipmaps; renderer pixelRatio capped; cascaded shadows at conservative resolution; bloom at half res.
- Profiling checkpoints each milestone using the in-app FPS meter and Chrome tracing; measured FPS reported.

## 11. File layout (target)

```
midnight-vector/
├─ PLAN.md
├─ README.md
├─ CREDITS.md
├─ index.html
├─ package.json
├─ tsconfig.json
├─ vite.config.ts
├─ vitest.config.ts
├─ public/
│  └─ assets/
│     ├─ cars.json
│     ├─ cars/                  # *_<id>.glb (manually supplied / fetch-assets --cars)
│     ├─ models/                # CC0 models for traffic/props where available
│     ├─ textures/{pbr,ktx2}/   # downloaded + converted PBR maps
│     ├─ hdri/                  # night/dusk HDRIs
│     └─ fonts/                 # optional OFL display fonts (credited)
├─ scripts/
│  ├─ fetch-assets.mjs          # Poly Haven + ambientCG CC0 downloader, licence manifest
│  ├─ build-ktx2.mjs            # texture -> KTX2 conversion pipeline
│  ├─ inspect-car.mjs           # list GLB nodes/materials/bounds
│  └─ verify-dist.mjs           # post-build asset/link checks
├─ src/
│  ├─ main.ts
│  ├─ style.css
│  ├─ config/
│  │  ├─ tuning.ts              # ALL tunable constants, presets, vehicle dynamics params
│  │  └─ controls.ts            # default key/gamepad bindings
│  ├─ core/
│  │  ├─ math.ts                # clamp, lerp, damp, angle helpers, Vec3 scratch
│  │  ├─ rng.ts                 # hash + mulberry32 + range/pick helpers
│  │  ├─ events.ts              # typed event emitter
│  │  ├─ pool.ts                # generic object pool
│  │  └─ loop.ts                # fixed-step accumulator + interpolation alpha
│  ├─ physics/
│  │  ├─ types.ts
│  │  ├─ tire.ts                # Pacejka + combined slip
│  │  ├─ drivetrain.ts          # engine, clutch, gearbox, diffs
│  │  ├─ steering.ts
│  │  ├─ aero.ts
│  │  ├─ vehicle.ts             # rigid body, suspension, 4 wheels, assists
│  │  └─ collision.ts           # swept static + dynamic collision
│  ├─ world/
│  │  ├─ types.ts
│  │  ├─ rng.ts                 # seedable chunk RNG
│  │  ├─ spline.ts              # arc-length highway centreline
│  │  ├─ generator.ts           # deterministic chunk parameters/features
│  │  ├─ chunkManager.ts        # streaming, pooling, LOD
│  │  ├─ floatingOrigin.ts
│  │  ├─ roadBuilder.ts         # ribbons, markings, barriers, portals
│  │  ├─ props.ts               # gantries, lamps, signs, terrain, skyline
│  │  └─ testLoop.ts            # Milestone 1 proving ground
│  ├─ traffic/
│  │  ├─ types.ts
│  │  ├─ idm.ts
│  │  ├─ mobil.ts
│  │  ├─ passability.ts
│  │  ├─ driver.ts
│  │  └─ trafficManager.ts
│  ├─ scoring/
│  │  ├─ types.ts
│  │  └─ scoreSystem.ts
│  ├─ vehicles/
│  │  ├─ types.ts
│  │  ├─ catalog.ts             # loads public/assets/cars.json + validation
│  │  ├─ proceduralCar.ts       # lofted-spline body fallback (Milestone 1+)
│  │  ├─ glbCarLoader.ts        # load + normalise scale/axes/wheel pivots
│  │  ├─ materials.ts           # clearcoat paint, glass, rubber, lamp, plate
│  │  └─ wheelFactory.ts
│  ├─ render/
│  │  ├─ renderer.ts            # WebGLRenderer, tone mapping, resize, stats
│  │  ├─ environment.ts         # procedural fallback + HDRI sky/env, sun, fog
│  │  ├─ proceduralTextures.ts  # canvas PBR fallback textures (Milestone 1 prov. ground)
│  │  ├─ cameraRig.ts
│  │  ├─ effects.ts             # sprite pools: smoke, sparks, rain, spray
│  │  ├─ skidmarks.ts
│  │  ├─ postfx.ts
│  │  └─ debugOverlay.ts
│  ├─ audio/
│  │  └─ audioEngine.ts
│  ├─ input/
│  │  ├─ inputManager.ts        # keyboard + gamepad, remapping
│  │  └─ steeringInput.ts
│  ├─ game/
│  │  ├─ game.ts                # state machine + integration
│  │  └─ runState.ts
│  └─ ui/
│     ├─ shell.ts               # title/menus/settings/pause
│     ├─ hud.ts
│     ├─ garage.ts
│     └─ formats.ts
└─ tests/
   ├─ physics.test.ts
   ├─ drivetrain.test.ts
   ├─ collision.test.ts
   ├─ noCubeGuard.test.ts
   ├─ generation.test.ts       # Milestone 2+
   ├─ traffic.test.ts          # Milestone 3+
   ├─ scoring.test.ts          # Milestone 4+
   └─ helpers.ts
```

## 12. Milestones and acceptance

Each milestone ends with: typecheck, unit tests, production build, launch in Chrome, screenshot + console/error check, measured FPS, and a report of what works / what does not. Work pauses for approval before the next milestone.

### Milestone 1 — Physics + one car on a test road + debug telemetry
- Project scaffold, PLAN, config, tests.
- Complete four-wheel physics core: Pacejka combined slip, wheel spin states, spring/damper suspension heave/pitch/roll load transfer, aero drag/downforce, torque curve, clutch, auto + manual gearbox, LSD, ABS/TC/stability toggles, speed-sensitive rate-limited steering.
- Procedural lofted-spline test car ("Kestrel Vanta R" visual fallback) with round wheels, glass, lights, clearcoat paint; no cubes.
- Closed, textured "Meridian Proving Loop" test road with guardrails/barriers; swept collision against barriers.
- 240 Hz fixed step, interpolated rendering, chase camera, basic HUD, toggleable debug telemetry overlay.
- Tests: physics stability at speed, acceleration/top speed/braking/steering, FWD/RWD/AWD distinctions, swept collision, no-cube guard.
- Launch + FPS measurement.

### Milestone 2 — Endless highway generator
- Seeded chunk generator, spline highway (4×3.6 m lanes each way, shoulders, median), overpasses, tunnels, gantries, streetlights, skyline, scenery, LOD + instancing, floating origin, pools, deterministic tests. Replaces M1 proving loop in run mode while keeping the test loop for handling mode.

### Milestone 3 — Traffic AI + collisions
- 12+ traffic vehicle visuals (procedural fallbacks with type-specific lofts, weathering), IDM, MOBIL, signals, brake lights, lane-dependent speeds, erratic drivers, reactions to lights/horn, passability guard, spawning out of sight, swept vehicle-vehicle collisions. Tests for following stability, lane-change safety and guaranteed passable route.

### Milestone 4 — Scoring + HUD
- Scoring engine, combo decay, near miss/split/oncoming bonuses, contact/crash rules, per-car leaderboards, HUD (speed, gear, tach, score, multiplier, combo timer, popups), pause. Tests for all scoring rules.

### Milestone 5 — Assets, materials, lighting
- Asset fetch/convert scripts, inspect utility, credits/licences, GLB normalising loader, HDRI skies, Poly Haven/ambientCG PBR materials, night/dusk/day, dry/wet, skyline/lighting, remapped car materials, candidate model list with verified links.

### Milestone 6 — All cars + garage
- 10+ original player cars across required classes/drivetrains, 3D turntable garage, stats, paint, wheels, final drive/grip bias/brake bias tunes, per-car leaderboard display, procedural fallback for every car.

### Milestone 7 — Audio, effects, menus, optimization
- Web Audio engine per car, turbo/backfire, tyre squeal, wind, doppler pass-bys, horns; smoke/spark/rain/spray sprites; cameras (chase/hood/bumper/cockpit, FOV, shake, look-back); cascaded shadows, bloom, motion blur, AA; full menu/settings/remapping/graphics presets; performance pass to 60 fps / <300 draw calls. Final tests, build, launch, FPS report.

## 13. Risks and mitigations

- **Explicit tyre/wheel stiffness at 240 Hz** → wheel inertia + low-speed slip relaxation + clamp + dedicated stability tests; tune only in `tuning.ts`.
- **Clearcoat + HDRI + shadows heavy on laptop GPU** → quality presets scale pixel ratio, shadow tiers, post FX; profile each milestone.
- **Procedural car beauty** → lofted spline with multi-section profiles and PBR detail during M1–M5; GLB support takes over when assets are provided, fallback remains production-quality.
- **CC0 model availability** → only verified URLs listed; downloadable assets fetched by scripts; procedural fallback guarantees the game is playable without manual downloads.
- **Traffic jams creating unavoidable walls** → passability guard as a hard invariant and property-style tests with fixed seeds.
