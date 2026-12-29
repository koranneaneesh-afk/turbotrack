import { TUNING } from "../config/tuning";

export interface AeroResult {
  dragFx: number;
  dragFy: number;
  dragMagnitude: number;
  downforceFront: number;
  downforceRear: number;
}

export function createAeroResult(): AeroResult {
  return { dragFx: 0, dragFy: 0, dragMagnitude: 0, downforceFront: 0, downforceRear: 0 };
}

/**
 * Aerodynamic drag (body-frame components, opposing the velocity vector) and
 * axle downforce. Writes into `out`; no allocations.
 */
export function evaluateAero(
  out: AeroResult,
  u: number,
  v: number,
  cda: number,
  clFront: number,
  clRear: number,
): void {
  const rho = TUNING.physics.airDensity;
  const speedSq = u * u + v * v;
  const speed = Math.sqrt(speedSq);
  if (speed < 1e-4) {
    out.dragFx = 0;
    out.dragFy = 0;
    out.dragMagnitude = 0;
    out.downforceFront = 0;
    out.downforceRear = 0;
    return;
  }
  const dynamicPressure = 0.5 * rho * speedSq;
  const drag = dynamicPressure * cda;
  const lateralScale = TUNING.physics.bodyDragLateralShare;
  out.dragMagnitude = drag;
  out.dragFx = (-drag * u) / speed;
  out.dragFy = (-drag * v * lateralScale) / speed;
  out.downforceFront = dynamicPressure * clFront;
  out.downforceRear = dynamicPressure * clRear;
}
