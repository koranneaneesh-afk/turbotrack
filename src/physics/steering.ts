import { TUNING } from "../config/tuning";
import { clamp, degToRad, lerp, moveToward, smoothstep } from "../core/math";

const STEERING = TUNING.steering;
const DRIFT = TUNING.drift;
const SLIDE_ON_RAD = degToRad(DRIFT.slideOnDeg);
const SLIDE_FULL_RAD = degToRad(DRIFT.slideFullDeg);

/**
 * Speed-sensitive, rate-limited road-wheel steering with a drift-lock channel.
 *
 * Grip driving: low speed gets full 34 degrees of lock. Above the grip-limited
 * knee the maximum steer angle shrinks with 1/v^2 so full input at 300 km/h
 * asks for roughly 1.4 g instead of spinning the car; the front tyres saturate
 * slightly before that, which gives the forgiving, readable turn-in of a
 * Horizon-style handling model instead of an on-rails 1 g clamp.
 *
 * Drift mode: while the handbrake is held, while the car keeps sliding after
 * release, and for a short hold window, the lock opens up to the drift angle
 * (near full lock) with a quicker slew rate. That is what lets the driver
 * initiate a slide with handbrake + steering and then apply opposite lock to
 * catch or hold it. Once the car straightens the lock fades back to the
 * speed-sensitive grip angle.
 */
export class SteeringController {
  private readonly wheelbase: number;
  angle = 0;
  /** 0 = grip lock, 1 = full drift lock. */
  driftBlend = 0;
  private driftHold = 0;

  constructor(wheelbase: number) {
    this.wheelbase = wheelbase;
  }

  /** Speed-sensitive lock used for normal grip driving. */
  maxAngleAt(speed: number): number {
    const absoluteSpeed = Math.abs(speed);
    const lowMax = degToRad(STEERING.lowMaxAngleDeg);
    if (absoluteSpeed <= STEERING.lowSpeedLimit) return lowMax;
    const gripLimited = Math.atan((this.wheelbase * STEERING.maxLateralAccel) / (absoluteSpeed * absoluteSpeed));
    return Math.min(lowMax, Math.max(gripLimited, 0.0012));
  }

  /** Speed-sensitive lock once the car is drifting (always >= the grip lock). */
  driftMaxAngleAt(speed: number): number {
    const absoluteSpeed = Math.abs(speed);
    const lowMax = degToRad(STEERING.lowMaxAngleDeg);
    const driftLock = Math.min(lowMax, degToRad(DRIFT.steeringLockDeg));
    if (absoluteSpeed <= STEERING.lowSpeedLimit) return Math.max(this.maxAngleAt(speed), driftLock);
    const offset = degToRad(DRIFT.steeringLockOffsetDeg);
    const opened = Math.min(
      driftLock,
      offset + Math.atan((this.wheelbase * DRIFT.steeringLockAccel) / (absoluteSpeed * absoluteSpeed)),
    );
    return Math.max(this.maxAngleAt(speed), opened);
  }

  /** Maximum allowed road-wheel angle right now, including the drift opening. */
  currentMaxAngle(speed: number): number {
    const grip = this.maxAngleAt(speed);
    return Math.max(grip, lerp(grip, this.driftMaxAngleAt(speed), this.driftBlend));
  }

  /**
   * @param handbrake current handbrake input 0..1
   * @param sideslip body sideslip angle (rad, positive = velocity left of heading)
   * @param frontAxleSlip angle (rad) from the front axle's velocity to the body heading;
   *        steering to this angle lets the front tyres roll freely (countersteer during a slide)
   */
  update(steerInput: number, speed: number, dt: number, handbrake = 0, sideslip = 0, frontAxleSlip = 0): number {
    const handbrakeOn = clamp(handbrake, 0, 1) > DRIFT.handbrakeThreshold;
    if (handbrakeOn) {
      this.driftHold = DRIFT.steeringHoldTime;
    } else {
      this.driftHold = Math.max(0, this.driftHold - dt);
    }

    const slideBlend = smoothstep(SLIDE_ON_RAD, SLIDE_FULL_RAD, Math.abs(sideslip));
    const targetBlend = this.driftHold > 0 ? 1 : slideBlend;
    const blendStep = targetBlend >= this.driftBlend ? dt / DRIFT.steeringEngageTime : dt / DRIFT.steeringReleaseTime;
    this.driftBlend = moveToward(this.driftBlend, targetBlend, blendStep);

    const maxAngle = this.currentMaxAngle(speed);
    const alignAssist = clamp(slideBlend * DRIFT.countersteerAssist, 0, 1);
    const target = clamp(clamp(steerInput, -1, 1) * maxAngle + frontAxleSlip * alignAssist, -maxAngle, maxAngle);
    const speedNorm = clamp(Math.abs(speed) / STEERING.highSpeedRef, 0, 1);
    const gripReach = lerp(STEERING.reachTimeLow, STEERING.reachTimeHigh, smoothstep(0, 1, speedNorm));
    const reachTime = lerp(gripReach, DRIFT.steeringReachTime, this.driftBlend);
    const returning = Math.abs(target) < Math.abs(this.angle) || target * this.angle < 0;
    const reference = Math.max(maxAngle, Math.abs(this.angle));
    const rate = (reference / reachTime) * (returning ? STEERING.returnRateMultiplier : 1);
    this.angle = moveToward(this.angle, target, rate * dt);
    return this.angle;
  }

  reset(): void {
    this.angle = 0;
    this.driftBlend = 0;
    this.driftHold = 0;
  }
}

/**
 * Writes front-left / front-right wheel steer angles into `out[0]`, `out[1]`.
 * Positive centre steer turns left (tyre heading rotates toward body +y).
 */
export function ackermannAngles(centerSteer: number, wheelbase: number, track: number, out: Float64Array): void {
  if (Math.abs(centerSteer) < 1e-5) {
    out[0] = centerSteer;
    out[1] = centerSteer;
    return;
  }
  const tanSteer = Math.tan(centerSteer);
  const radius = wheelbase / tanSteer;
  const inner = Math.atan(wheelbase / (radius - Math.sign(centerSteer) * track * 0.5));
  const outer = Math.atan(wheelbase / (radius + Math.sign(centerSteer) * track * 0.5));
  const left = centerSteer > 0 ? inner : outer;
  const right = centerSteer > 0 ? outer : inner;
  const share = clamp(STEERING.ackermannShare, 0, 1);
  out[0] = lerp(centerSteer, left, share);
  out[1] = lerp(centerSteer, right, share);
}
