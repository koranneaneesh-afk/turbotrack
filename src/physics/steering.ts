import { TUNING } from "../config/tuning";
import { clamp, degToRad, lerp, moveToward, smoothstep } from "../core/math";

const STEERING = TUNING.steering;

/**
 * Speed-sensitive, rate-limited road-wheel steering.
 *
 * Low speed: full 34 degrees of lock. Above the grip-limited knee the maximum
 * steer angle shrinks with 1/v^2 so full input at 300 km/h asks for roughly
 * 1 g instead of spinning the car. The slew rate scales with the current lock
 * angle, keeping high-speed inputs calm while low-speed counter-steer is quick.
 */
export class SteeringController {
  private readonly wheelbase: number;
  angle = 0;

  constructor(wheelbase: number) {
    this.wheelbase = wheelbase;
  }

  maxAngleAt(speed: number): number {
    const absoluteSpeed = Math.abs(speed);
    const lowMax = degToRad(STEERING.lowMaxAngleDeg);
    if (absoluteSpeed <= STEERING.lowSpeedLimit) return lowMax;
    const gripLimited = Math.atan((this.wheelbase * STEERING.maxLateralAccel) / (absoluteSpeed * absoluteSpeed));
    return Math.min(lowMax, Math.max(gripLimited, 0.0012));
  }

  update(steerInput: number, speed: number, dt: number): number {
    const maxAngle = this.maxAngleAt(speed);
    const target = clamp(steerInput, -1, 1) * maxAngle;
    const speedNorm = clamp(Math.abs(speed) / STEERING.highSpeedRef, 0, 1);
    const reachTime = lerp(STEERING.reachTimeLow, STEERING.reachTimeHigh, smoothstep(0, 1, speedNorm));
    const returning = Math.abs(target) < Math.abs(this.angle) || target * this.angle < 0;
    const reference = Math.max(maxAngle, Math.abs(this.angle));
    const rate = (reference / reachTime) * (returning ? STEERING.returnRateMultiplier : 1);
    this.angle = moveToward(this.angle, target, rate * dt);
    return this.angle;
  }

  reset(): void {
    this.angle = 0;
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
