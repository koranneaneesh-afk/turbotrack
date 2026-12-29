import { TUNING } from "../config/tuning";
import { clamp } from "../core/math";
import type { TireEvaluation } from "./types";

const TIRE = TUNING.tire;
const PHYS = TUNING.physics;

/** Normalised simplified Pacejka magic formula. Peak output is close to 1. */
export function magicFormula(normalisedSlip: number, b = TIRE.pacejkaB, c = TIRE.pacejkaC, e = TIRE.pacejkaE): number {
  const bs = b * normalisedSlip;
  const inner = bs - e * (bs - Math.atan(bs));
  return Math.sin(c * Math.atan(inner));
}

/** magicFormula(s)/s with finite slope at s = 0. */
export function magicPerSlip(normalisedSlip: number, b = TIRE.pacejkaB, c = TIRE.pacejkaC, e = TIRE.pacejkaE): number {
  if (normalisedSlip < 1e-7) return b * c;
  return magicFormula(normalisedSlip, b, c, e) / normalisedSlip;
}

/**
 * Combined-slip tyre evaluation.
 *
 * @param out preallocated result
 * @param wheelSteer steer angle of this wheel (rad, positive left)
 * @param wheelOmega wheel angular speed (rad/s, positive forward)
 * @param wheelRadius metres
 * @param fz normal load (N)
 * @param vx body-frame contact velocity forward (m/s)
 * @param vy body-frame contact velocity left (m/s)
 * @param mu effective friction coefficient for this wheel
 */
export function evaluateTire(
  out: TireEvaluation,
  wheelSteer: number,
  wheelOmega: number,
  wheelRadius: number,
  fz: number,
  vx: number,
  vy: number,
  mu: number,
): void {
  if (fz <= 0) {
    out.slipRatio = 0;
    out.slipAngle = 0;
    out.slipMagnitude = 0;
    out.magic = 0;
    out.fx = 0;
    out.fy = 0;
    return;
  }

  const cosSteer = Math.cos(wheelSteer);
  const sinSteer = Math.sin(wheelSteer);
  const vLong = vx * cosSteer + vy * sinSteer;
  const vLat = -vx * sinSteer + vy * cosSteer;

  const absLong = Math.abs(vLong);
  const slipDenom = Math.max(absLong, TIRE.slipRatioSpeedFloor);
  const slipRatio = clamp((wheelOmega * wheelRadius - vLong) / slipDenom, -TIRE.maxSlipRatio, TIRE.maxSlipRatio);

  const angleDenom = Math.max(absLong, TIRE.slipAngleSpeedFloor);
  const slipAngle = Math.atan2(vLat, angleDenom);
  const tanAlpha = clamp(Math.tan(slipAngle), -TIRE.tanAlphaClamp, TIRE.tanAlphaClamp);

  // Saturating normalisation keeps the combined slip vector in (-1, 1).
  const sx = slipRatio / (1 + Math.abs(slipRatio));
  const sy = tanAlpha / (1 + Math.abs(tanAlpha));
  const slipMagnitude = Math.hypot(sx, sy);

  const magic = magicFormula(slipMagnitude);
  const factor = mu * fz * magicPerSlip(slipMagnitude);

  out.slipRatio = slipRatio;
  out.slipAngle = slipAngle;
  out.slipMagnitude = slipMagnitude;
  out.magic = magic;
  out.fx = factor * sx;
  out.fy = -factor * sy;
}

/** Load-sensitive friction coefficient, clamped to avoid extremes. */
export function effectiveFriction(baseMu: number, fz: number, nominalLoad: number): number {
  const ratio = nominalLoad > 1 ? fz / nominalLoad : 1;
  const factor = 1 - TIRE.loadSensitivity * (ratio - 1);
  return baseMu * clamp(factor, TIRE.loadSensitivityMinFactor, TIRE.loadSensitivityMaxFactor);
}

function makeEval(): TireEvaluation {
  return { slipRatio: 0, slipAngle: 0, slipMagnitude: 0, magic: 0, fx: 0, fy: 0 };
}

/**
 * Implicit wheel-spin integrator.
 *
 * Longitudinal tyre stiffness divided by wheel inertia is far too stiff for
 * explicit integration at 240 Hz (the classic low-speed wheel-spin
 * oscillation). Each wheel's implicit Euler equation is solved with a tiny
 * Newton iteration instead. Brake torque opposes motion and is clamped at zero
 * speed, so locked wheels and ABS release both behave correctly.
 */
export class WheelSpinSolver {
  private readonly evalA: TireEvaluation = makeEval();
  private dt = 0;
  private inertia = 1;
  private radius = 0.33;
  private steer = 0;
  private vx = 0;
  private vy = 0;
  private fz = 0;
  private mu = 0;
  private drive = 0;

  private netTorqueAt(omega: number, brakeOpposing: number): number {
    evaluateTire(this.evalA, this.steer, omega, this.radius, this.fz, this.vx, this.vy, this.mu);
    const rolling = PHYS.rollingResistance * this.fz * this.radius * Math.tanh((omega * this.radius) / 0.35);
    return this.drive - this.evalA.fx * this.radius - rolling - brakeOpposing;
  }

  private solveMoving(omegaStart: number, direction: number, brakeTorque: number): number {
    const opposing = brakeTorque * direction;
    const dtOverI = this.dt / this.inertia;
    let omega = omegaStart;
    for (let iter = 0; iter < 6; iter++) {
      const net = this.netTorqueAt(omega, opposing);
      const residual = omega - omegaStart - dtOverI * net;
      if (Math.abs(residual) < 1e-5) break;
      const eps = 0.25;
      const net2 = this.netTorqueAt(omega + eps, opposing);
      const derivative = 1 - dtOverI * ((net2 - net) / eps);
      if (Math.abs(derivative) < 1e-4) break;
      let step = residual / derivative;
      const maxStep = 60;
      if (step > maxStep) step = maxStep;
      else if (step < -maxStep) step = -maxStep;
      omega -= step;
    }
    return omega;
  }

  /**
   * Advance a single wheel's angular velocity by `dt`.
   * Returns the clamped wheel speed for the end of the step.
   */
  solve(
    currentOmega: number,
    dt: number,
    inertia: number,
    radius: number,
    steer: number,
    vx: number,
    vy: number,
    fz: number,
    mu: number,
    driveTorque: number,
    brakeTorque: number,
  ): number {
    this.dt = dt;
    this.inertia = inertia;
    this.radius = radius;
    this.steer = steer;
    this.vx = vx;
    this.vy = vy;
    this.fz = fz;
    this.mu = mu;
    this.drive = driveTorque;

    const dtOverI = dt / inertia;
    const brake = Math.max(0, brakeTorque);

    if (fz <= 0) {
      // Wheel in the air: only drivetrain/brake torques act.
      const opposing = brake * Math.sign(currentOmega);
      let omega = currentOmega + dtOverI * (driveTorque - opposing);
      if (currentOmega > 0 && omega < 0) omega = 0;
      if (currentOmega < 0 && omega > 0) omega = 0;
      return clamp(omega, -380, 480);
    }

    const netAtZero = this.netTorqueAt(0, 0);
    if (Math.abs(currentOmega) < 1e-4) {
      if (Math.abs(netAtZero) <= brake) return 0;
      const direction = Math.sign(netAtZero);
      const omega = this.solveMoving(0, direction, brake);
      return clamp(omega, -380, 480);
    }

    const direction = Math.sign(currentOmega);
    const candidate = this.solveMoving(currentOmega, direction, brake);
    if (candidate * direction >= 0) {
      return clamp(candidate, -380, 480);
    }

    // The wheel would cross zero during this step: decide whether the brake
    // holds it or whether torque is strong enough to spin it the other way.
    if (Math.abs(netAtZero) <= brake || Math.sign(netAtZero) === direction) {
      return 0;
    }
    const reverse = this.solveMoving(0, Math.sign(netAtZero), brake);
    return clamp(reverse, -380, 480);
  }
}
