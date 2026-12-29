import * as THREE from "three";
import { TUNING } from "../config/tuning";
import { FixedStepLoop } from "../core/loop";
import { clamp, damp, RAD_TO_DEG } from "../core/math";
import { InputManager, type GameAction, type InputFrame } from "../input/inputManager";
import { RenderPose, type AssistToggles, type DriveMode } from "../physics/types";
import { FIXED_STEP_SECONDS, Vehicle } from "../physics/vehicle";
import type { CarSpec } from "../vehicles/types";
import { loadCarsFile } from "../vehicles/catalog";
import { createProceduralCar, type CarVisual } from "../vehicles/proceduralCar";
import { buildLoopScene, type LoopSceneBuild } from "../world/loopScene";
import { MeridianLoop } from "../world/testLoop";
import { ChaseCameraRig } from "../render/cameraRig";
import { DebugOverlay, type TelemetrySnapshot, type WheelTelemetry } from "../render/debugOverlay";
import { createEnvironment, type EnvironmentRig } from "../render/environment";
import { createRenderer, resizeRenderer } from "../render/renderer";

const SIM = TUNING.simulation;

const WHEEL_LABELS = ["FL", "FR", "RL", "RR"] as const;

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
}

export interface MidnightVectorDebug {
  readonly ready: boolean;
  getStats(): GameStats;
  reset(): void;
  setDriveMode(mode: DriveMode): void;
  setAssist(name: keyof AssistToggles, enabled: boolean): void;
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

/**
 * Top-level game controller for Milestone 1: owns the Three.js scene, the
 * fixed 240 Hz physics loop, input, camera, car visual, HUD and telemetry.
 */
export class Game {
  readonly debugApi: MidnightVectorDebug;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cameraRig = new ChaseCameraRig();
  private readonly environment: EnvironmentRig;
  private readonly loopScene: LoopSceneBuild;
  private readonly carVisual: CarVisual;
  private readonly vehicle: Vehicle;
  private readonly input = new InputManager();
  private readonly overlay: DebugOverlay;
  private readonly stepLoop = new FixedStepLoop({
    stepSeconds: FIXED_STEP_SECONDS,
    maxFrameDt: SIM.maxFrameDt,
    maxStepsPerFrame: SIM.maxStepsPerFrame,
  });
  private readonly spec: CarSpec;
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
  private lastImpactToast = -10;
  private resizeHandler: (() => void) | null = null;

  private constructor(canvas: HTMLCanvasElement, spec: CarSpec) {
    this.spec = spec;
    this.overlay = new DebugOverlay(document);
    this.renderer = createRenderer(canvas);
    this.gpuInfo = readGpuInfo(this.renderer);
    resizeRenderer(this.renderer, this.cameraRig.camera, window.innerWidth, window.innerHeight);
    this.scene.name = "MidnightVectorScene";

    this.environment = createEnvironment(this.renderer, this.scene);
    const path = new MeridianLoop();
    this.loopScene = buildLoopScene(path);
    this.scene.add(this.loopScene.group);

    this.vehicle = new Vehicle(spec, {
      mode: "auto",
      assists: { abs: true, tc: true, esc: true },
    });
    this.renderPose = new RenderPose();
    this.carVisual = createProceduralCar(spec);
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
    };

    this.input.attach(window);
    this.placeCarAtStart();
    this.installResizeHandler();
  }

  static async create(canvas: HTMLCanvasElement): Promise<Game> {
    const cars = await loadCarsFile();
    const spec = cars.cars[0];
    if (!spec) throw new Error("cars.json does not contain a playable car");
    return new Game(canvas, spec);
  }

  private installResizeHandler(): void {
    this.resizeHandler = (): void => {
      resizeRenderer(this.renderer, this.cameraRig.camera, window.innerWidth, window.innerHeight);
    };
    window.addEventListener("resize", this.resizeHandler);
  }

  private placeCarAtStart(): void {
    const start = this.loopScene.getStartPose(TUNING.world.testLoop.startOffset);
    this.vehicle.reset(start.x, start.z, start.heading);
    this.stepLoop.reset();
    this.syncVisual(1);
    this.cameraRig.snap(this.renderPose);
    this.environment.update(start.x, start.z);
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
    this.loopScene.dispose();
    this.environment.dispose();
    this.renderer.dispose();
  }

  resetCar(): void {
    this.placeCarAtStart();
    this.input.clearKeys();
    this.overlay.showToast("VEHICLE RESET");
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

    // FPS measured over a rolling window of TUNING.debug.fpsWindowSeconds.
    // The first rendered frame compiles shaders and uploads textures, so the
    // window starts after it and the readout reflects steady-state playback.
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

    this.handleActions(this.input.consumeActions());
    const inputFrame = this.input.poll(Math.max(dt, 1 / 240), this.vehicle.u, this.vehicle.steering.driftBlend);
    this.applyInput(inputFrame);

    const collisionsBefore = this.vehicle.collisionCount;
    let impact = 0;
    this.physicsStepsLastFrame = this.stepLoop.advance(dt, () => {
      this.vehicle.step(FIXED_STEP_SECONDS, this.loopScene.collision);
      if (this.vehicle.collisionCount > collisionsBefore) {
        impact = Math.max(impact, this.vehicle.lastCollisionSpeed);
      }
    });
    if (impact > 0) {
      this.cameraRig.addImpact(clamp(impact / 10, 0.12, 1));
      if (impact > 1.1 && this.vehicle.elapsed - this.lastImpactToast > 0.7) {
        this.lastImpactToast = this.vehicle.elapsed;
        this.overlay.showToast(`BARRIER CONTACT · ${(impact * 3.6).toFixed(0)} KM/H`, 1200);
      }
    }

    this.syncVisual(this.stepLoop.alphaValue);
    // Only follow sideways travel when moving forwards; reversing keeps the camera behind the body.
    const cameraSlip = this.vehicle.u > 2 ? this.vehicle.sideslipAngle : 0;
    this.cameraRig.update(this.renderPose, this.vehicle.speed, dt, this.timeSeconds, cameraSlip);
    this.environment.update(this.renderPose.x, this.renderPose.z);
    this.renderer.render(this.scene, this.cameraRig.camera);

    this.overlay.update(this.buildTelemetry(this.physicsStepsLastFrame), nowMs);

    if (!this.ready) {
      this.ready = true;
      document.body.dataset.mvReady = "true";
    }
  };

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
      x: vehicle.x,
      z: vehicle.z,
      headingRad: vehicle.heading,
      wheels: this.wheelTelemetry,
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
      x: vehicle.x,
      z: vehicle.z,
      headingRad: vehicle.heading,
      collisions: vehicle.collisionCount,
      recoveries: vehicle.recoveries,
      telemetryVisible: this.overlay.isTelemetryVisible,
      gpu: this.gpuInfo.gpu,
      webglVersion: this.gpuInfo.webglVersion,
    };
  }
}
