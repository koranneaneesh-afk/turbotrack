import * as THREE from "three";
import { TUNING } from "../config/tuning";
import { FixedStepLoop } from "../core/loop";
import { clamp, damp, RAD_TO_DEG } from "../core/math";
import { InputManager, type GameAction, type InputFrame } from "../input/inputManager";
import { RenderPose, type AssistToggles, type DriveMode } from "../physics/types";
import { FIXED_STEP_SECONDS, Vehicle } from "../physics/vehicle";
import type { CarSpec } from "../vehicles/types";
import { cloneCarSpec, loadCarsFile } from "../vehicles/catalog";
import type { CarVisual } from "../vehicles/proceduralCar";
import { loadCarVisual } from "../vehicles/glbCarLoader";
import { GarageUI, type GarageTune } from "../ui/garage";
import { buildLoopScene, type LoopSceneBuild } from "../world/loopScene";
import { MeridianLoop } from "../world/testLoop";
import { buildHighwayScene, type HighwaySceneBuild } from "../world/highwayScene";
import { HighwayPath, createRoadSample } from "../world/highwayPath";
import { TrafficManager } from "../traffic/trafficManager";
import { ChaseCameraRig } from "../render/cameraRig";
import { DebugOverlay, type TelemetrySnapshot, type WheelTelemetry } from "../render/debugOverlay";
import { createEnvironment, type EnvironmentRig } from "../render/environment";
import { createRenderer, resizeRenderer } from "../render/renderer";
import { ScoreSystem } from "../scoring/scoreSystem";
import { bestScore, loadLeaderboard, saveScore } from "../scoring/leaderboard";

const SIM = TUNING.simulation;
const HW = TUNING.world.highway;
const WHEEL_LABELS = ["FL", "FR", "RL", "RR"] as const;

export type WorldMode = "loop" | "highway";

export interface GameStats {
  readonly ready: boolean;
  readonly fps: number;
  readonly frameMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly physicsSteps: number;
  readonly speedKmh: number;
  readonly speedMps: number;
  readonly rpm: number;
  readonly gear: number;
  readonly gearLabel: string;
  readonly mode: DriveMode;
  readonly clutch: number;
  readonly throttle: number;
  readonly brake: number;
  readonly steer: number;
  readonly steerAngleDeg: number;
  readonly yawRate: number;
  readonly sideslipRad: number;
  readonly latAccel: number;
  readonly longAccel: number;
  readonly assists: AssistToggles;
  readonly tcCut: number;
  readonly escCut: number;
  readonly drifting: boolean;
  readonly handbrake: number;
  readonly wheels: readonly WheelTelemetry[];
  readonly heave: number;
  readonly pitchRad: number;
  readonly rollRad: number;
  readonly x: number;
  readonly z: number;
  readonly headingRad: number;
  readonly collisions: number;
  readonly recoveries: number;
  readonly telemetryVisible: boolean;
  readonly gpu: string;
  readonly webglVersion: number;
  readonly worldMode: WorldMode;
  readonly roadS: number;
  readonly trafficCount: number;
  readonly score: number;
  readonly bankedScore: number;
  readonly multiplier: number;
  readonly comboTime: number;
  readonly nearMisses: number;
  readonly crashes: number;
  readonly runEnded: boolean;
  readonly paused: boolean;
  readonly bestScore: number;
}

export interface MidnightVectorDebug {
  readonly ready: boolean;
  getStats(): GameStats;
  reset(): void;
  setDriveMode(mode: DriveMode): void;
  setAssist(name: keyof AssistToggles, enabled: boolean): void;
  setWorldMode(mode: WorldMode): void;
}

interface GpuInfo {
  readonly gpu: string;
  readonly webglVersion: number;
}

function readGpuInfo(renderer: THREE.WebGLRenderer): GpuInfo {
  const gl = renderer.getContext();
  const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : "unknown";
  return { gpu, webglVersion: gl.getParameter(gl.VERSION) as number };
}

function nearestHighwayS(path: HighwayPath, x: number, z: number, aroundS: number): number {
  const window = 140;
  const step = 4;
  let bestS = Math.max(0, aroundS);
  let bestD = Number.POSITIVE_INFINITY;
  const sample = createRoadSample();
  const minS = Math.max(0, aroundS - window);
  const maxS = aroundS + window;
  for (let s = minS; s <= maxS; s += step) {
    path.sample(s, sample);
    const dx = x - sample.x;
    const dz = z - sample.z;
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d;
      bestS = s;
    }
  }
  // refine
  for (let s = Math.max(0, bestS - step); s <= bestS + step; s += 1) {
    path.sample(s, sample);
    const dx = x - sample.x;
    const dz = z - sample.z;
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d;
      bestS = s;
    }
  }
  return bestS;
}

/**
 * Top-level game controller: owns the Three.js scene, the fixed 240 Hz physics
 * loop, input, camera, car visual, HUD and telemetry.
 */
export class Game {
  readonly debugApi: MidnightVectorDebug;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cameraRig = new ChaseCameraRig();
  private readonly environment: EnvironmentRig;
  private readonly loopScene: LoopSceneBuild;
  private highwayScene: HighwaySceneBuild;
  private traffic: TrafficManager;
  private carVisual: CarVisual;
  private vehicle: Vehicle;
  private readonly input = new InputManager();
  private readonly overlay: DebugOverlay;
  private readonly stepLoop = new FixedStepLoop({
    stepSeconds: FIXED_STEP_SECONDS,
    maxFrameDt: SIM.maxFrameDt,
    maxStepsPerFrame: SIM.maxStepsPerFrame,
  });
  private spec: CarSpec;
  private readonly gpuInfo: GpuInfo;
  private readonly renderPose: RenderPose;
  private readonly wheelTelemetry: WheelTelemetry[] = WHEEL_LABELS.map((label) => ({
    label,
    fz: 0,
    fx: 0,
    fy: 0,
    slipRatio: 0,
    slipAngleDeg: 0,
  }));
  private readonly score = new ScoreSystem();
  private bestScoreValue = 0;
  private lighting: "night" | "dusk" | "day" = "night";
  private surface: "dry" | "wet" = "dry";

  private readonly cars: CarSpec[];
  private selectedCarIndex = 0;
  private readonly tunes = new Map<string, GarageTune>();
  private readonly garage = new GarageUI();
  private garageOpen = false;
  private garageBusy = false;
  private garageVisual: CarVisual | null = null;
  private garagePlatform: THREE.Group | null = null;
  private garageOrbit = 0;
  private readonly garageAnchor = new THREE.Vector3(0, -500, 0);

  private worldMode: WorldMode = "highway";
  private roadS: number = HW.startS;
  private worldOffsetX = 0;
  private worldOffsetZ = 0;
  private rafId = 0;
  private lastFrameMs = 0;
  private timeSeconds = 0;
  private frameMsAvg = 16.7;
  private fps = 0;
  private fpsFrames = 0;
  private fpsWindowStart = 0;
  private framesRendered = 0;
  private physicsStepsLastFrame = 0;
  private ready = false;
  private running = false;
  private paused = false;
  private lastImpactToast = -10;
  private resizeHandler: (() => void) | null = null;

  private constructor(canvas: HTMLCanvasElement, cars: CarSpec[], selectedIndex: number, spec: CarSpec, carVisual: CarVisual) {
    this.cars = cars;
    this.selectedCarIndex = selectedIndex;
    this.spec = spec;
    this.overlay = new DebugOverlay(document);
    this.renderer = createRenderer(canvas);
    this.gpuInfo = readGpuInfo(this.renderer);
    resizeRenderer(this.renderer, this.cameraRig.camera, window.innerWidth, window.innerHeight);
    this.scene.name = "MidnightVectorScene";

    this.environment = createEnvironment(this.renderer, this.scene);
    this.loopScene = buildLoopScene(new MeridianLoop());
    this.highwayScene = buildHighwayScene(new HighwayPath(HW.seed));
    this.traffic = new TrafficManager(this.highwayScene.path, HW.seed);
    // Add both groups; visibility controlled by mode.
    this.scene.add(this.loopScene.group);
    this.scene.add(this.highwayScene.group);
    this.scene.add(this.traffic.group);

    this.vehicle = new Vehicle(spec, {
      mode: "auto",
      assists: { abs: true, tc: true, esc: true },
    });
    this.renderPose = new RenderPose();
    this.carVisual = carVisual;
    this.scene.add(this.carVisual.root);

    const isReady = (): boolean => this.ready;
    this.debugApi = {
      get ready(): boolean {
        return isReady();
      },
      getStats: () => this.getStats(),
      reset: () => this.resetCar(),
      setDriveMode: (mode) => this.setDriveMode(mode),
      setAssist: (name, enabled) => this.setAssist(name, enabled),
      setWorldMode: (mode) => this.setWorldMode(mode),
    };

    this.bestScoreValue = bestScore(loadLeaderboard(this.spec.id));
    this.initTunes();
    this.garage.bind({
      onPrev: () => { void this.cycleGarage(-1); },
      onNext: () => { void this.cycleGarage(1); },
      onClose: () => { void this.closeGarage(true); },
      onApply: () => { void this.closeGarage(true); },
      onTuneChange: (tune) => { void this.applyTuneToSelected(tune); },
    });
    this.input.attach(window);
    this.setWorldMode("highway", false);
    this.installResizeHandler();
  }

  static async create(canvas: HTMLCanvasElement): Promise<Game> {
    const carsFile = await loadCarsFile();
    const cars = [...carsFile.cars];
    if (cars.length === 0) throw new Error("cars.json does not contain a playable car");
    const selectedIndex = 0;
    const spec = cloneCarSpec(cars[selectedIndex]!);
    const visual = await loadCarVisual(spec);
    return new Game(canvas, cars, selectedIndex, spec, visual);
  }

  private initTunes(): void {
    for (const car of this.cars) {
      this.tunes.set(car.id, {
        finalDrive: car.driveline.finalDrive,
        brakeBiasFront: car.brakes.biasFront,
        gripBias: 0,
        paint: car.visual.paint,
        paintName: car.visual.paintName,
        wheelColor: car.visual.wheelColor,
      });
    }
  }

  private tuneFor(specId: string): GarageTune {
    const tune = this.tunes.get(specId);
    if (tune) return { ...tune };
    const base = this.cars.find((c) => c.id === specId) ?? this.cars[0]!;
    return {
      finalDrive: base.driveline.finalDrive,
      brakeBiasFront: base.brakes.biasFront,
      gripBias: 0,
      paint: base.visual.paint,
      paintName: base.visual.paintName,
      wheelColor: base.visual.wheelColor,
    };
  }

  private buildSpec(index: number): CarSpec {
    const base = cloneCarSpec(this.cars[index]!);
    const tune = this.tuneFor(base.id);
    const frontMult = clamp(1 + tune.gripBias, 0.75, 1.25);
    const rearMult = clamp(1 - tune.gripBias, 0.75, 1.25);
    return {
      ...base,
      driveline: { ...base.driveline, finalDrive: tune.finalDrive },
      brakes: { ...base.brakes, biasFront: tune.brakeBiasFront },
      tires: {
        ...base.tires,
        frontGripMultiplier: base.tires.frontGripMultiplier * frontMult,
        rearGripMultiplier: base.tires.rearGripMultiplier * rearMult,
      },
      visual: { ...base.visual, paint: tune.paint, paintName: tune.paintName, wheelColor: tune.wheelColor },
    };
  }

  private async applyTuneToSelected(tune: GarageTune): Promise<void> {
    const spec = this.cars[this.selectedCarIndex]!;
    this.tunes.set(spec.id, { ...tune });
    if (this.garageOpen && !this.garageBusy) {
      this.garageBusy = true;
      try {
        await this.refreshGarageVisual();
        this.garage.show(this.buildSpec(this.selectedCarIndex), this.selectedCarIndex, this.cars.length, this.tuneFor(spec.id));
      } finally {
        this.garageBusy = false;
      }
    }
  }

  private async cycleGarage(dir: number): Promise<void> {
    if (!this.garageOpen || this.garageBusy) return;
    this.garageBusy = true;
    try {
      const total = this.cars.length;
      this.selectedCarIndex = (this.selectedCarIndex + dir + total) % total;
      await this.refreshGarageVisual();
      const spec = this.buildSpec(this.selectedCarIndex);
      this.garage.show(spec, this.selectedCarIndex, this.cars.length, this.tuneFor(spec.id));
    } finally {
      this.garageBusy = false;
    }
  }

  private makeGaragePlatform(): THREE.Group {
    const group = new THREE.Group();
    group.name = "GaragePlatform";
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.4, 0.18, 48),
      new THREE.MeshStandardMaterial({ color: 0x1a1f2b, roughness: 0.55, metalness: 0.2 }),
    );
    disc.position.y = -0.09;
    disc.receiveShadow = true;
    group.add(disc);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.25, 0.05, 16, 80),
      new THREE.MeshStandardMaterial({ color: 0x6da0ff, emissive: new THREE.Color(0x2a5cff), emissiveIntensity: 1.5, roughness: 0.3, metalness: 0.4 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.01;
    group.add(ring);
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(4.8, 48),
      new THREE.MeshBasicMaterial({ color: 0x3a66aa, transparent: true, opacity: 0.12 }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.01;
    group.add(glow);
    group.position.copy(this.garageAnchor);
    return group;
  }

  private async refreshGarageVisual(): Promise<void> {
    if (this.garageVisual) {
      this.scene.remove(this.garageVisual.root);
      this.garageVisual.dispose();
      this.garageVisual = null;
    }
    const spec = this.buildSpec(this.selectedCarIndex);
    const visual = await loadCarVisual(spec);
    visual.root.position.copy(this.garageAnchor);
    visual.root.rotation.y = Math.PI * 0.85;
    this.scene.add(visual.root);
    this.garageVisual = visual;
  }

  private async openGarage(): Promise<void> {
    if (this.garageOpen || this.garageBusy) return;
    this.garageBusy = true;
    try {
      this.bankCurrentRun("RUN BANKED");
      this.garageOpen = true;
      this.paused = false;
      this.overlay.setPaused(false);
      this.input.clearKeys();
      this.carVisual.root.visible = false;
      this.garagePlatform = this.makeGaragePlatform();
      this.scene.add(this.garagePlatform);
      this.garageOrbit = 0;
      await this.refreshGarageVisual();
      const spec = this.buildSpec(this.selectedCarIndex);
      this.garage.show(spec, this.selectedCarIndex, this.cars.length, this.tuneFor(spec.id));
      this.overlay.showToast("GARAGE");
    } finally {
      this.garageBusy = false;
    }
  }

  private async closeGarage(applySelected: boolean): Promise<void> {
    if (!this.garageOpen || this.garageBusy) return;
    this.garageBusy = true;
    try {
      this.garageOpen = false;
      this.garage.hide();
      if (this.garageVisual) {
        this.scene.remove(this.garageVisual.root);
        this.garageVisual.dispose();
        this.garageVisual = null;
      }
      if (this.garagePlatform) {
        this.scene.remove(this.garagePlatform);
        this.garagePlatform.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          const mat = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat?.dispose();
        });
        this.garagePlatform = null;
      }
      this.carVisual.root.visible = true;
      if (applySelected) {
        await this.applySelectedCarToRun();
      } else {
        this.syncVisual(1);
        this.cameraRig.snap(this.renderPose);
      }
    } finally {
      this.garageBusy = false;
    }
  }

  private async applySelectedCarToRun(): Promise<void> {
    const nextSpec = this.buildSpec(this.selectedCarIndex);
    const visualNeedsReload = nextSpec.id !== this.spec.id ||
      nextSpec.visual.paint !== this.spec.visual.paint ||
      nextSpec.visual.paintName !== this.spec.visual.paintName ||
      nextSpec.visual.wheelColor !== this.spec.visual.wheelColor ||
      nextSpec.visual.caliperColor !== this.spec.visual.caliperColor;

    if (visualNeedsReload) {
      const newVisual = await loadCarVisual(nextSpec);
      this.scene.remove(this.carVisual.root);
      this.carVisual.dispose();
      this.carVisual = newVisual;
      this.scene.add(this.carVisual.root);
    }

    const mode = this.vehicle.mode;
    const assists = { ...this.vehicle.assists };
    this.spec = nextSpec;
    this.vehicle = new Vehicle(this.spec, { mode, assists });
    this.vehicle.gripScale = this.surface === "wet" ? TUNING.physics.wetGripScale : TUNING.physics.dryGripScale;
    this.bestScoreValue = bestScore(loadLeaderboard(this.spec.id));
    this.score.resetRun();
    this.placeCarAtStart();
    this.overlay.showToast(`${this.spec.manufacturer} ${this.spec.name}`);
  }

  private updateGarageCamera(dt: number): void {
    this.garageOrbit += dt * 0.28;
    const radius = 6.2;
    const height = 2.1;
    const cx = this.garageAnchor.x + Math.cos(this.garageOrbit) * radius;
    const cz = this.garageAnchor.z + Math.sin(this.garageOrbit) * radius;
    this.cameraRig.camera.position.set(cx, this.garageAnchor.y + height, cz);
    this.cameraRig.camera.lookAt(this.garageAnchor.x, this.garageAnchor.y + 0.75, this.garageAnchor.z);
    if (this.garageVisual) {
      this.garageVisual.root.position.copy(this.garageAnchor);
      this.garageVisual.root.rotation.y += dt * 0.25;
    }
  }

  private installResizeHandler(): void {
    this.resizeHandler = (): void => {
      resizeRenderer(this.renderer, this.cameraRig.camera, window.innerWidth, window.innerHeight);
    };
    window.addEventListener("resize", this.resizeHandler);
  }

  private currentCollision() {
    return this.worldMode === "loop" ? this.loopScene.collision : this.highwayScene.collision;
  }

  private placeCarAtStart(): void {
    if (this.worldMode === "loop") {
      const start = this.loopScene.getStartPose(TUNING.world.testLoop.startOffset);
      this.vehicle.reset(start.x, start.z, start.heading);
      this.roadS = TUNING.world.testLoop.startS;
      this.traffic.group.visible = false;
    } else {
      const start = this.highwayScene.getStartPose();
      this.vehicle.reset(start.x, start.z, start.heading);
      this.roadS = HW.startS;
      this.traffic.reset(this.roadS);
      this.traffic.syncVisuals(this.worldOffsetX, this.worldOffsetZ);
      this.traffic.group.visible = true;
    }
    this.stepLoop.reset();
    this.syncVisual(1);
    this.cameraRig.snap(this.renderPose);
    this.environment.update(this.renderPose.x, this.renderPose.z);
    if (this.worldMode === "highway") this.highwayScene.update(this.vehicle.x, this.vehicle.z, this.roadS);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrameMs = performance.now();
    this.fpsWindowStart = this.lastFrameMs;
    this.fpsFrames = 0;
    this.rafId = requestAnimationFrame(this.frame);
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.input.detach(window);
    if (this.resizeHandler) window.removeEventListener("resize", this.resizeHandler);
    this.overlay.dispose();
    this.carVisual.dispose();
    this.traffic.dispose();
    this.loopScene.dispose();
    this.highwayScene.dispose();
    this.environment.dispose();
    this.renderer.dispose();
  }

  private bankCurrentRun(reason: string): void {
    const snap = this.score.getSnapshot();
    if (!snap.runEnded && snap.score > 0) {
      this.score.bankRun(reason);
      const entry = this.score.getSnapshot();
      const entries = saveScore(this.spec.id, {
        score: Math.max(entry.score, entry.bankedScore),
        topSpeedKmh: entry.topSpeedKmh,
        nearMisses: entry.nearMisses,
        distanceM: entry.distanceM,
        date: new Date().toISOString(),
      });
      this.bestScoreValue = Math.max(this.bestScoreValue, bestScore(entries));
    } else if (snap.runEnded && snap.bankedScore > 0) {
      // already banked
    }
  }

  resetCar(): void {
    this.bankCurrentRun("RUN BANKED");
    this.score.resetRun();
    this.placeCarAtStart();
    this.input.clearKeys();
    this.overlay.showToast("VEHICLE RESET");
  }

  setWorldMode(mode: WorldMode, toast = true): void {
    this.bankCurrentRun("RUN BANKED");
    this.score.resetRun();
    this.worldMode = mode;
    this.loopScene.group.visible = mode === "loop";
    if (mode === "highway") {
      // Rebuild highway so origin/streaming state is clean.
      this.scene.remove(this.highwayScene.group);
      this.highwayScene.dispose();
      this.highwayScene = buildHighwayScene(new HighwayPath(HW.seed));
      this.scene.add(this.highwayScene.group);
      this.highwayScene.group.visible = true;
      this.scene.remove(this.traffic.group);
      this.traffic.dispose();
      this.traffic = new TrafficManager(this.highwayScene.path, HW.seed);
      this.scene.add(this.traffic.group);
    } else {
      this.highwayScene.group.visible = false;
      this.traffic.group.visible = false;
    }
    this.worldOffsetX = 0;
    this.worldOffsetZ = 0;
    this.placeCarAtStart();
    if (toast) this.overlay.showToast(mode === "highway" ? "WORLD: MIDNIGHT HIGHWAY" : "WORLD: MERIDIAN LOOP");
  }

  setDriveMode(mode: DriveMode): void {
    if (this.vehicle.mode === mode) return;
    this.vehicle.setDriveMode(mode);
    this.overlay.showToast(mode === "auto" ? "GEARBOX: AUTOMATIC" : "GEARBOX: MANUAL · Q / E SHIFT");
  }

  setAssist(name: keyof AssistToggles, enabled: boolean): void {
    this.vehicle.setAssist(name, enabled);
    const label = name === "tc" ? "TRACTION CONTROL" : name === "abs" ? "ABS" : "STABILITY CONTROL";
    this.overlay.showToast(`${label}: ${enabled ? "ON" : "OFF"}`);
  }

  private toggleAssist(name: keyof AssistToggles): void {
    this.setAssist(name, !this.vehicle.assists[name]);
  }

  private handleActions(actions: readonly GameAction[]): void {
    for (const action of actions) {
      switch (action) {
        case "reset":
          this.resetCar();
          break;
        case "toggleMode":
          this.setDriveMode(this.vehicle.mode === "auto" ? "manual" : "auto");
          break;
        case "toggleAbs":
          this.toggleAssist("abs");
          break;
        case "toggleTc":
          this.toggleAssist("tc");
          break;
        case "toggleEsc":
          this.toggleAssist("esc");
          break;
        case "toggleTelemetry": {
          const visible = this.overlay.toggleTelemetry();
          this.overlay.showToast(`TELEMETRY ${visible ? "ON" : "OFF"}`, 1100);
          break;
        }
        case "toggleWorld":
          this.setWorldMode(this.worldMode === "highway" ? "loop" : "highway");
          break;
        case "togglePause":
          this.paused = !this.paused;
          this.overlay.setPaused(this.paused);
          if (this.paused) this.input.clearKeys();
          break;
        case "cycleLighting": {
          const order = ["night", "dusk", "day"] as const;
          const next = order[(order.indexOf(this.lighting) + 1) % order.length]!;
          this.lighting = next;
          this.environment.setPreset(this.lighting, this.surface === "wet");
          this.overlay.showToast(`LIGHTING: ${this.lighting.toUpperCase()}`);
          break;
        }
        case "toggleSurface": {
          this.surface = this.surface === "dry" ? "wet" : "dry";
          this.vehicle.gripScale = this.surface === "wet" ? TUNING.physics.wetGripScale : TUNING.physics.dryGripScale;
          this.environment.setPreset(this.lighting, this.surface === "wet");
          this.overlay.showToast(`SURFACE: ${this.surface.toUpperCase()}`);
          break;
        }
        case "toggleGarage":
          if (this.garageOpen) void this.closeGarage(true);
          else void this.openGarage();
          break;
        case "garagePrev":
          void this.cycleGarage(-1);
          break;
        case "garageNext":
          void this.cycleGarage(1);
          break;
        default:
          break;
      }
    }
  }

  private applyInput(frame: InputFrame): void {
    const controls = this.vehicle.controls;
    controls.throttle = frame.throttle;
    controls.brake = frame.brake;
    controls.steer = frame.steer;
    controls.clutchPedal = frame.clutchPedal;
    controls.handbrake = frame.handbrake;
    controls.shiftUp = frame.shiftUp;
    controls.shiftDown = frame.shiftDown;
  }

  private syncVisual(alpha: number): void {
    this.vehicle.getRenderPose(alpha, this.renderPose);
    const controls = this.vehicle.controls;
    const braking = this.vehicle.drivetrain.effectiveBrake > 0.05 || controls.handbrake > 0.25;
    this.carVisual.update(this.renderPose, this.vehicle.wheels, braking);
  }

  private readonly frame = (nowMs: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.frame);

    const rawDtMs = nowMs - this.lastFrameMs;
    this.lastFrameMs = nowMs;
    const dtMs = clamp(Number.isFinite(rawDtMs) ? rawDtMs : 0, 0, 100);
    const dt = dtMs / 1000;
    this.timeSeconds = nowMs / 1000;

    this.handleActions(this.input.consumeActions());
    if (this.garageOpen) {
      this.input.clearKeys();
      this.physicsStepsLastFrame = 0;
      this.updateGarageCamera(Math.min(dt, 0.05));
      this.renderer.render(this.scene, this.cameraRig.camera);
      this.overlay.update(this.buildTelemetry(0), nowMs);
      this.overlay.updateScore(this.score.getSnapshot(), this.bestScoreValue);
      if (!this.ready) { this.ready = true; document.body.dataset.mvReady = "true"; }
      return;
    }
    if (this.paused) {
      this.input.clearKeys();
      this.physicsStepsLastFrame = 0;
      this.renderer.render(this.scene, this.cameraRig.camera);
      this.overlay.update(this.buildTelemetry(0), nowMs);
      this.overlay.updateScore(this.score.getSnapshot(), this.bestScoreValue);
      return;
    }

    if (this.framesRendered === 0) {
      this.fpsWindowStart = nowMs;
      this.fpsFrames = 0;
    } else {
      this.fpsFrames++;
      const fpsWindowMs = TUNING.debug.fpsWindowSeconds * 1000;
      const windowElapsed = nowMs - this.fpsWindowStart;
      if (windowElapsed >= fpsWindowMs) {
        this.fps = (this.fpsFrames * 1000) / windowElapsed;
        this.fpsFrames = 0;
        this.fpsWindowStart = nowMs;
      }
    }
    this.framesRendered++;
    if (dtMs > 0) this.frameMsAvg = damp(this.frameMsAvg, dtMs, 3, dt);

    const inputFrame = this.input.poll(Math.max(dt, 1 / 240), this.vehicle.u, this.vehicle.steering.driftBlend);
    this.applyInput(inputFrame);

    const prevPlayerX = this.vehicle.x;
    const prevPlayerZ = this.vehicle.z;
    const collisionsBefore = this.vehicle.collisionCount;
    let impact = 0;
    const collision = this.currentCollision();
    this.physicsStepsLastFrame = this.stepLoop.advance(dt, () => {
      this.vehicle.step(FIXED_STEP_SECONDS, collision);
      if (this.vehicle.collisionCount > collisionsBefore) {
        impact = Math.max(impact, this.vehicle.lastCollisionSpeed);
      }
    });
    if (impact > 0) {
      this.cameraRig.addImpact(clamp(impact / 10, 0.12, 1));
      const severity = impact >= TUNING.scoring.hardCrashNormalImpulse ? "hard" : "light";
      this.score.registerContact(severity, impact);
      if (impact > 1.1 && this.vehicle.elapsed - this.lastImpactToast > 0.7) {
        this.lastImpactToast = this.vehicle.elapsed;
        this.overlay.showToast(
          severity === "hard" ? `HARD CRASH - ${(impact * 3.6).toFixed(0)} KM/H` : `BARRIER CONTACT - ${(impact * 3.6).toFixed(0)} KM/H`,
          1200,
        );
      }
    }

    // Traffic (highway mode only).
    if (this.worldMode === "highway") {
      this.traffic.update({
        playerX: this.vehicle.x,
        playerZ: this.vehicle.z,
        playerS: this.roadS,
        playerSpeed: this.vehicle.speed,
        playerHeading: this.vehicle.heading,
        playerRadius: TUNING.traffic.playerCollisionRadius,
        worldOffsetX: this.worldOffsetX,
        worldOffsetZ: this.worldOffsetZ,
        dt,
        horn: inputFrame.horn,
      });
      const hit = this.traffic.resolvePlayerCollision(
        this.vehicle.x,
        this.vehicle.z,
        prevPlayerX,
        prevPlayerZ,
        TUNING.traffic.playerCollisionRadius,
      );
      if (hit.hit) {
        // Push player out of the traffic vehicle and damp speed.
        this.vehicle.x += hit.nx * 0.35;
        this.vehicle.z += hit.nz * 0.35;
        // Reflect velocity component into the traffic normal (simple, stable).
        const vn = this.vehicle.u * (hit.nx * Math.sin(this.vehicle.heading) + hit.nz * Math.cos(this.vehicle.heading))
          + this.vehicle.v * (hit.nx * Math.cos(this.vehicle.heading) - hit.nz * Math.sin(this.vehicle.heading));
        if (vn < 0) {
          // bleed speed on impact
          this.vehicle.u *= 0.82;
          this.vehicle.v *= 0.82;
          this.vehicle.yawRate *= 0.7;
        }
        this.vehicle.syncPoses();
        this.cameraRig.addImpact(clamp(hit.speed / 20, 0.15, 1));
        const severity = hit.speed >= TUNING.scoring.hardCrashNormalImpulse ? "hard" : "light";
        this.score.registerContact(severity, hit.speed);
        if (this.vehicle.elapsed - this.lastImpactToast > 0.7) {
          this.lastImpactToast = this.vehicle.elapsed;
          this.overlay.showToast(severity === "hard" ? "TRAFFIC CRASH" : "TRAFFIC CONTACT", 1000);
        }
        this.vehicle.collisionCount++;
      }
      this.traffic.syncVisuals(this.worldOffsetX, this.worldOffsetZ);
    }

    this.syncVisual(this.stepLoop.alphaValue);
    const cameraSlip = this.vehicle.u > 2 ? this.vehicle.sideslipAngle : 0;
    this.cameraRig.update(this.renderPose, this.vehicle.speed, dt, this.timeSeconds, cameraSlip);
    this.environment.update(this.renderPose.x, this.renderPose.z);

    if (this.worldMode === "highway") {
      this.roadS = nearestHighwayS(this.highwayScene.path, this.vehicle.x + this.worldOffsetX, this.vehicle.z + this.worldOffsetZ, this.roadS);
      this.highwayScene.update(this.vehicle.x, this.vehicle.z, this.roadS);
      this.applyFloatingOrigin();
    } else {
      this.roadS = this.loopScene.path.wrap(this.estimateLoopS());
    }

    const distanceDelta = this.vehicle.speed * dt;
    const forwardX = Math.sin(this.vehicle.heading);
    const forwardZ = Math.cos(this.vehicle.heading);
    const trafficCandidates = this.worldMode === "highway"
      ? this.traffic.vehicles.filter((v) => v.alive).map((v) => ({
          id: v.id,
          x: v.x,
          z: v.z,
          length: v.spec.length,
          width: v.spec.width,
          speed: v.speed,
          heading: v.heading,
          oncoming: Math.cos(v.heading - this.vehicle.heading) < -0.2,
        }))
      : [];
    this.score.update({
      dt,
      speedKmh: this.vehicle.speedKmh,
      playerX: this.vehicle.x,
      playerZ: this.vehicle.z,
      playerHeading: this.vehicle.heading,
      playerForwardX: forwardX,
      playerForwardZ: forwardZ,
      playerRadius: TUNING.traffic.playerCollisionRadius,
      distanceDelta,
      traffic: trafficCandidates,
    });
    this.overlay.updateScore(this.score.getSnapshot(), this.bestScoreValue);

    this.renderer.render(this.scene, this.cameraRig.camera);
    this.overlay.update(this.buildTelemetry(this.physicsStepsLastFrame), nowMs);

    if (!this.ready) {
      this.ready = true;
      document.body.dataset.mvReady = "true";
    }
  };

  private estimateLoopS(): number {
    // Approximate by nearest sample around previous s; the loop is small so linear scan is cheap.
    const path = this.loopScene.path;
    const x = this.vehicle.x;
    const z = this.vehicle.z;
    let bestS = this.roadS;
    let bestD = Number.POSITIVE_INFINITY;
    const probe = { s: 0, x: 0, z: 0, tx: 0, tz: 1, heading: 0, leftX: 1, leftZ: 0, curvature: 0 };
    for (let i = -120; i <= 120; i += 4) {
      const s = path.wrap(this.roadS + i);
      path.sample(s, probe);
      const dx = x - probe.x;
      const dz = z - probe.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; bestS = s; }
    }
    for (let i = -4; i <= 4; i += 1) {
      const s = path.wrap(bestS + i);
      path.sample(s, probe);
      const dx = x - probe.x;
      const dz = z - probe.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; bestS = s; }
    }
    return bestS;
  }

  private applyFloatingOrigin(): void {
    const threshold = HW.floatingOriginStep;
    const x = this.vehicle.x;
    const z = this.vehicle.z;
    if (Math.abs(x) < threshold && Math.abs(z) < threshold) return;
    const shiftX = Math.round(x / threshold) * threshold;
    const shiftZ = Math.round(z / threshold) * threshold;
    if (shiftX === 0 && shiftZ === 0) return;
    this.vehicle.x -= shiftX;
    this.vehicle.z -= shiftZ;
    this.vehicle.syncPoses();
    this.syncVisual(this.stepLoop.alphaValue);
    // Shift the camera by the same delta instead of snapping: snapping resets
    // drift-follow/smoothing state and causes a visible jerk.
    this.cameraRig.shift(shiftX, shiftZ);
    this.highwayScene.shiftOrigin(shiftX, shiftZ);
    this.traffic.shiftOrigin(shiftX, shiftZ);
    this.worldOffsetX += shiftX;
    this.worldOffsetZ += shiftZ;
    this.environment.update(this.renderPose.x, this.renderPose.z);
  }

  private buildTelemetry(steps: number): TelemetrySnapshot {
    const vehicle = this.vehicle;
    for (let i = 0; i < 4; i++) {
      const source = vehicle.wheels[i]!;
      const target = this.wheelTelemetry[i]!;
      target.fz = source.fz;
      target.fx = source.fx;
      target.fy = source.fy;
      target.slipRatio = source.slipRatio;
      target.slipAngleDeg = source.slipAngle * RAD_TO_DEG;
    }
    return {
      fps: this.fps,
      frameMs: this.frameMsAvg,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      physicsSteps: steps,
      speedKmh: vehicle.speedKmh,
      speedMps: vehicle.speed,
      rpm: vehicle.rpm,
      redlineRpm: this.spec.engine.redlineRpm,
      gearLabel: vehicle.drivetrain.gearLabel,
      mode: vehicle.mode,
      clutch: vehicle.drivetrain.clutch,
      throttle: vehicle.controls.throttle,
      brake: vehicle.controls.brake,
      steerInput: vehicle.controls.steer,
      steerAngleDeg: vehicle.steering.angle * RAD_TO_DEG,
      assists: {
        abs: vehicle.assists.abs,
        tc: vehicle.assists.tc,
        esc: vehicle.assists.esc,
      },
      tcCut: vehicle.tractionCut,
      escCut: vehicle.stabilityCut,
      drifting: vehicle.drifting,
      handbrake: vehicle.controls.handbrake,
      latAccel: vehicle.latAccel,
      longAccel: vehicle.longAccel,
      yawRate: vehicle.yawRate,
      sideslipRad: vehicle.sideslipAngle,
      heave: vehicle.heave,
      pitchRad: vehicle.pitch,
      rollRad: vehicle.roll,
      x: vehicle.x + this.worldOffsetX,
      z: vehicle.z + this.worldOffsetZ,
      headingRad: vehicle.heading,
      wheels: this.wheelTelemetry,
      worldMode: this.worldMode,
      roadS: this.roadS,
    };
  }

  getStats(): GameStats {
    const vehicle = this.vehicle;
    return {
      ready: this.ready,
      fps: this.fps,
      frameMs: this.frameMsAvg,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      physicsSteps: this.physicsStepsLastFrame,
      speedKmh: vehicle.speedKmh,
      speedMps: vehicle.speed,
      rpm: vehicle.rpm,
      gear: vehicle.gear,
      gearLabel: vehicle.drivetrain.gearLabel,
      mode: vehicle.mode,
      clutch: vehicle.drivetrain.clutch,
      throttle: vehicle.controls.throttle,
      brake: vehicle.controls.brake,
      steer: vehicle.controls.steer,
      steerAngleDeg: vehicle.steering.angle * RAD_TO_DEG,
      yawRate: vehicle.yawRate,
      sideslipRad: vehicle.sideslipAngle,
      latAccel: vehicle.latAccel,
      longAccel: vehicle.longAccel,
      assists: {
        abs: vehicle.assists.abs,
        tc: vehicle.assists.tc,
        esc: vehicle.assists.esc,
      },
      tcCut: vehicle.tractionCut,
      escCut: vehicle.stabilityCut,
      drifting: vehicle.drifting,
      handbrake: vehicle.controls.handbrake,
      wheels: this.wheelTelemetry.map((wheel) => ({ ...wheel })),
      heave: vehicle.heave,
      pitchRad: vehicle.pitch,
      rollRad: vehicle.roll,
      x: vehicle.x + this.worldOffsetX,
      z: vehicle.z + this.worldOffsetZ,
      headingRad: vehicle.heading,
      collisions: vehicle.collisionCount,
      recoveries: vehicle.recoveries,
      telemetryVisible: this.overlay.isTelemetryVisible,
      gpu: this.gpuInfo.gpu,
      webglVersion: this.gpuInfo.webglVersion,
      worldMode: this.worldMode,
      roadS: this.roadS,
      trafficCount: this.traffic.vehicles.length,
      score: Math.floor(this.score.getSnapshot().score),
      bankedScore: this.score.getSnapshot().bankedScore,
      multiplier: this.score.getSnapshot().multiplier,
      comboTime: this.score.getSnapshot().comboTime,
      nearMisses: this.score.getSnapshot().nearMisses,
      crashes: this.score.getSnapshot().crashes,
      runEnded: this.score.getSnapshot().runEnded,
      paused: this.paused,
      bestScore: this.bestScoreValue,
    };
  }
}
