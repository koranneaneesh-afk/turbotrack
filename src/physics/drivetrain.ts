import { TUNING } from "../config/tuning";
import { clamp, sampleCurve, TWO_PI } from "../core/math";
import type { WheelState } from "./types";
import type { CarSpec, LsdSpec } from "../vehicles/types";

const DRIVE = TUNING.drivetrain;
const DRIFT = TUNING.drift;

export function lsdLockTorque(deltaOmega: number, lsd: LsdSpec): number {
  if (lsd.maxLock <= 0 || (lsd.locking <= 0 && lsd.preload <= 0)) return 0;
  const raw = lsd.locking * deltaOmega + lsd.preload * Math.tanh(deltaOmega * 3);
  return clamp(raw, -lsd.maxLock, lsd.maxLock);
}

/**
 * Distribute clutch output torque to the four wheels through the gearbox,
 * final drive, centre coupling and clutch-type limited-slip differentials.
 *
 * `out` must be a preallocated length-4 array (FL, FR, RL, RR).
 */
export function distributeDriveTorque(
  wheels: readonly WheelState[],
  frontShare: number,
  finalDrive: number,
  ratioSigned: number,
  efficiency: number,
  clutchTorque: number,
  lsdFront: LsdSpec,
  lsdRear: LsdSpec,
  lsdCenter: LsdSpec,
  out: Float64Array,
): number {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  if (ratioSigned === 0 || Math.abs(clutchTorque) < 1e-6) return 0;

  const totalTorque = clutchTorque * ratioSigned * finalDrive * efficiency;

  const frontMean = ((wheels[0]?.omega ?? 0) + (wheels[1]?.omega ?? 0)) * 0.5;
  const rearMean = ((wheels[2]?.omega ?? 0) + (wheels[3]?.omega ?? 0)) * 0.5;
  // Positive transfer moves torque from the faster front axle to the rear axle.
  const centerTransfer = lsdLockTorque(frontMean - rearMean, lsdCenter);

  const frontAxle = totalTorque * frontShare - centerTransfer;
  const rearAxle = totalTorque * (1 - frontShare) + centerTransfer;

  const frontLock = lsdLockTorque((wheels[0]?.omega ?? 0) - (wheels[1]?.omega ?? 0), lsdFront);
  const rearLock = lsdLockTorque((wheels[2]?.omega ?? 0) - (wheels[3]?.omega ?? 0), lsdRear);

  out[0] = frontAxle * 0.5 - frontLock;
  out[1] = frontAxle * 0.5 + frontLock;
  out[2] = rearAxle * 0.5 - rearLock;
  out[3] = rearAxle * 0.5 + rearLock;
  return totalTorque;
}

/**
 * Engine, clutch and gearbox state. The engine speed is a real state variable;
 * the clutch is a capacity-limited coupling so launches slip and shifts open it.
 */
export class Drivetrain {
  readonly spec: CarSpec;
  readonly gearCount: number;

  omegaE: number;
  gear: number;
  clutch = 0;
  shiftTimer = 0;
  shiftCooldown = 0;
  limiterTimer = 0;
  reverseHold = 0;
  reverseExit = 0;

  effectiveThrottle = 0;
  effectiveBrake = 0;
  readonly idleOmega: number;
  readonly redlineOmega: number;
  readonly shiftUpOmega: number;
  readonly shiftDownOmega: number;

  private prevShiftUp = false;
  private prevShiftDown = false;
  private readonly torqueCurve: readonly (readonly [number, number])[];

  constructor(spec: CarSpec) {
    this.spec = spec;
    this.gearCount = spec.driveline.gearRatios.length;
    this.idleOmega = (spec.engine.idleRpm * TWO_PI) / 60;
    this.redlineOmega = (spec.engine.redlineRpm * TWO_PI) / 60;
    this.shiftUpOmega = (spec.engine.shiftUpRpm * TWO_PI) / 60;
    this.shiftDownOmega = (spec.engine.shiftDownRpm * TWO_PI) / 60;
    this.torqueCurve = spec.engine.torqueCurve;
    this.omegaE = this.idleOmega;
    this.gear = 1;
  }

  get rpm(): number {
    return (this.omegaE * 60) / TWO_PI;
  }

  get shifting(): boolean {
    return this.shiftTimer > 0;
  }

  get gearLabel(): string {
    if (this.gear === -1) return "R";
    if (this.gear === 0) return "N";
    return String(this.gear);
  }

  /** Signed ratio of the current gear (reverse is negative, neutral is zero). */
  ratioSigned(gear = this.gear): number {
    if (gear === -1) return -this.spec.driveline.reverseRatio;
    if (gear <= 0) return 0;
    return this.spec.driveline.gearRatios[gear - 1] ?? 0;
  }

  reset(mode: "auto" | "manual"): void {
    this.omegaE = this.idleOmega;
    this.gear = mode === "auto" ? 1 : 0;
    this.clutch = 0;
    this.shiftTimer = 0;
    this.shiftCooldown = 0;
    this.limiterTimer = 0;
    this.reverseHold = 0;
    this.reverseExit = 0;
    this.effectiveThrottle = 0;
    this.effectiveBrake = 0;
    this.prevShiftUp = false;
    this.prevShiftDown = false;
  }

  private requestGear(newGear: number): void {
    if (newGear === this.gear) return;
    this.gear = newGear;
    this.shiftTimer = DRIVE.shiftTime;
    this.shiftCooldown = DRIVE.shiftTime + DRIVE.shiftCooldown;
    this.clutch = Math.min(this.clutch, 0.05);
  }

  /**
   * Gear selection, pedal-role swaps and clutch engagement for this tick.
   * Positional scalar arguments keep the 240 Hz hot path allocation-free.
   */
  update(
    dt: number,
    throttle: number,
    brake: number,
    speedForward: number,
    clutchPedal: number,
    shiftUp: boolean,
    shiftDown: boolean,
    mode: "auto" | "manual",
    handbrake = 0,
  ): void {
    const rawThrottle = clamp(throttle, 0, 1);
    const rawBrake = clamp(brake, 0, 1);
    const speed = speedForward;
    const handbrakeOn = clamp(handbrake, 0, 1) > DRIFT.handbrakeThreshold;

    // Shift timers.
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    this.limiterTimer = Math.max(0, this.limiterTimer - dt);

    if (mode === "auto") {
      if (this.gear === -1) {
        // In reverse S is throttle and W is brake.
        this.effectiveThrottle = rawBrake;
        this.effectiveBrake = rawThrottle;
        if (rawThrottle > 0.35 && speed < DRIVE.reverseMaxSpeed && this.shiftTimer <= 0) {
          this.reverseExit += dt;
          if (this.reverseExit >= DRIVE.reverseExitHoldTime) {
            this.reverseExit = 0;
            this.requestGear(1);
          }
        } else {
          this.reverseExit = 0;
        }
      } else {
        this.effectiveThrottle = rawThrottle;
        this.effectiveBrake = rawBrake;
        this.reverseExit = 0;
        if (this.gear === 0) {
          this.requestGear(1);
        }
        if (Math.abs(speed) < DRIVE.reverseEngageMaxSpeed && rawBrake > 0.55 && rawThrottle < 0.08 && this.shiftTimer <= 0) {
          this.reverseHold += dt;
          if (this.reverseHold >= DRIVE.reverseHoldTime) {
            this.reverseHold = 0;
            this.requestGear(-1);
          }
        } else {
          this.reverseHold = 0;
        }

        // Automatic shifting. Held off while the handbrake is on so a drift does
        // not trigger a panic downshift as the rear wheels lock and the car slows.
        if (!handbrakeOn && this.gear >= 1 && this.shiftTimer <= 0 && this.shiftCooldown <= 0 && this.clutch > 0.92) {
          const upThreshold = this.shiftUpOmega - (1 - rawThrottle) * ((DRIVE.autoUpshiftRpmSpan * TWO_PI) / 60);
          const downThreshold = this.shiftDownOmega + rawThrottle * ((DRIVE.autoDownshiftRpmSpan * TWO_PI) / 60);
          if (this.omegaE > upThreshold && this.gear < this.gearCount) {
            this.requestGear(this.gear + 1);
          } else if (this.omegaE < downThreshold && this.gear > 1) {
            this.requestGear(this.gear - 1);
          } else if (Math.abs(speed) < 1.6 && this.gear > 1) {
            this.requestGear(this.gear - 1);
          }
        }
      }
    } else {
      // Manual gearbox: pedals keep their normal roles.
      this.effectiveThrottle = rawThrottle;
      this.effectiveBrake = rawBrake;
      const upEdge = shiftUp && !this.prevShiftUp;
      const downEdge = shiftDown && !this.prevShiftDown;

      if (upEdge && this.shiftTimer <= 0) {
        if (this.gear === -1) {
          this.requestGear(0);
        } else if (this.gear === 0) {
          this.requestGear(1);
        } else if (this.gear < this.gearCount) {
          this.requestGear(this.gear + 1);
        }
      } else if (downEdge && this.shiftTimer <= 0) {
        if (this.gear >= 2) {
          this.requestGear(this.gear - 1);
        } else if (this.gear === 1) {
          if (Math.abs(speed) < 1.6) this.requestGear(0);
        } else if (this.gear === 0) {
          if (Math.abs(speed) < DRIVE.reverseMaxSpeed) this.requestGear(-1);
        }
      }
    }

    this.prevShiftUp = shiftUp;
    this.prevShiftDown = shiftDown;

    // Clutch engagement. The handbrake opens the clutch like a drift clutch:
    // the rear wheels are braked cleanly by the handbrake, the engine free-revs
    // with throttle instead of stalling against locked wheels, and re-engaging
    // the clutch on release delivers a controllable clutch kick.
    let target = 1;
    if (this.shiftTimer > 0 || clutchPedal > 0.35 || this.gear === 0 || handbrakeOn) {
      target = 0;
    } else if (mode === "auto" && this.effectiveThrottle < 0.04 && Math.abs(speed) < DRIVE.autoCreepSpeed) {
      // Anti-creep: open the clutch at rest with no drive request so brakes hold cleanly.
      // Uses effectiveThrottle so holding S in reverse (where it is the throttle) still launches.
      target = 0;
    } else if (mode === "manual" && Math.abs(speed) < DRIVE.manualClutchReleaseSpeed) {
      // Auto-clutch on manual launches: stay open until the driver asks for drive.
      if (this.effectiveThrottle < 0.06 && this.omegaE < this.idleOmega + 8) target = 0;
    }
    if (target > this.clutch) {
      this.clutch = Math.min(target, this.clutch + dt * DRIVE.clutchEngageRate);
    } else {
      this.clutch = Math.max(target, this.clutch - dt * DRIVE.clutchReleaseRate);
    }
    if (this.clutch < 0.001) this.clutch = 0;
  }

  /**
   * Net engine torque before clutch reaction (indicated torque - friction +
   * idle governor), applying the rev limiter. Deterministic and allocation-free.
   */
  computeEngineTorque(throttleAfterTc: number): number {
    const spec = this.spec;
    const throttle = clamp(throttleAfterTc, 0, 1);
    if (this.omegaE >= this.redlineOmega) {
      this.limiterTimer = Math.max(this.limiterTimer, spec.engine.limitCutTime);
    }
    // Ignition cut while the clutch is open for a shift keeps the engine from
    // free-revving into the limiter and stops shift hunting.
    const fuelCut = this.limiterTimer > 0 || this.shiftTimer > 0;
    const rpm = this.rpm;
    const friction = spec.engine.frictionTorque + spec.engine.frictionPerRad * this.omegaE;
    const indicated = fuelCut ? 0 : sampleCurve(this.torqueCurve, rpm) * throttle;
    let idleAssist = 0;
    if (!fuelCut && throttle < 0.95) {
      const idleDemand = (this.idleOmega - this.omegaE) * DRIVE.idleGovernorGain + friction;
      idleAssist = clamp(idleDemand, 0, spec.engine.idleTorqueMax) * (1 - throttle);
    }
    return indicated - friction + idleAssist;
  }

  /** Capacity-limited clutch torque (positive drives the wheels). */
  computeClutchTorque(drivenOmegaAverage: number, finalDriveMultiplier = 1): number {
    const ratio = this.ratioSigned();
    if (ratio === 0 || this.clutch <= 0) return 0;
    const inputOmega = drivenOmegaAverage * ratio * this.spec.driveline.finalDrive * finalDriveMultiplier;
    const slip = this.omegaE - inputOmega;
    const capacity = this.spec.engine.maxClutchTorque * this.clutch;
    return clamp(DRIVE.clutchStiffness * slip, -capacity, capacity);
  }

  integrateEngine(dt: number, netEngineTorque: number, clutchTorque: number): void {
    const inertia = this.spec.engine.inertia;
    this.omegaE += (dt * (netEngineTorque - clutchTorque)) / inertia;
    const minOmega = this.idleOmega * DRIVE.engineMinOmegaFactor;
    const maxOmega = this.redlineOmega + DRIVE.engineMaxOverRevRad;
    if (this.omegaE < minOmega) this.omegaE = minOmega;
    if (this.omegaE > maxOmega) this.omegaE = maxOmega;
  }
}
