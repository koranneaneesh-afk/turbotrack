import { TUNING } from "../config/tuning";
import { wrapAngle } from "../core/math";

export interface LoopSample {
  /** Arc length along the loop (metres, already wrapped into [0, length)). */
  s: number;
  /** Centreline position in physics/Three ground plane (x, z). */
  x: number;
  z: number;
  /** Unit tangent (direction of increasing s). */
  tx: number;
  tz: number;
  /** Heading, atan2(tx, tz): rotates +Z toward +X in Three. */
  heading: number;
  /** Unit left vector. Positive lane offsets use this direction. */
  leftX: number;
  leftZ: number;
  /** Signed curvature (positive = left-hand bend in physics convention). */
  curvature: number;
}

export function createLoopSample(): LoopSample {
  return { s: 0, x: 0, z: 0, tx: 0, tz: 1, heading: 0, leftX: 1, leftZ: 0, curvature: 0 };
}

/**
 * Meridian Proving Loop — a closed analytic stadium loop: two 1300 m straights
 * joined by two 900 m radius turns. Every query is closed-form (no spline
 * lookup tables), so the centreline, UVs, barriers and reset poses stay exactly
 * consistent.
 *
 * Layout:
 *   s in [0, 2H)                  east-side straight, heading 0 (north, +Z)
 *   s in [2H, 2H + pi R)          top turn (clockwise), heading 0 -> -pi
 *   s in [2H + pi R, 4H + pi R)   west-side straight, heading -pi (south)
 *   s in [4H + pi R, 4H + 2 pi R) bottom turn (clockwise), heading -pi -> -2pi
 */
export class MeridianLoop {
  readonly straightHalfLength: number;
  readonly turnRadius: number;
  readonly straightLength: number;
  readonly arcLength: number;
  readonly length: number;

  constructor(
    straightHalfLength = TUNING.world.testLoop.straightHalfLength,
    turnRadius = TUNING.world.testLoop.turnRadius,
  ) {
    this.straightHalfLength = straightHalfLength;
    this.turnRadius = turnRadius;
    this.straightLength = straightHalfLength * 2;
    this.arcLength = Math.PI * turnRadius;
    this.length = this.straightLength * 2 + this.arcLength * 2;
  }

  wrap(s: number): number {
    const result = s % this.length;
    return result < 0 ? result + this.length : result;
  }

  /** Sample the centreline at arc length `s` into `out` (allocation-free). */
  sample(s: number, out: LoopSample): LoopSample {
    const H = this.straightHalfLength;
    const R = this.turnRadius;
    const straight = this.straightLength;
    const arc = this.arcLength;
    const wrapped = this.wrap(s);
    out.s = wrapped;

    if (wrapped < straight) {
      // East straight: x = +R, z from -H to +H.
      out.x = R;
      out.z = -H + wrapped;
      out.tx = 0;
      out.tz = 1;
      out.heading = 0;
      out.leftX = 1;
      out.leftZ = 0;
      out.curvature = 0;
    } else if (wrapped < straight + arc) {
      // Top turn: centre (0, +H), angle phi from 0 to pi.
      const phi = (wrapped - straight) / R;
      out.x = R * Math.cos(phi);
      out.z = H + R * Math.sin(phi);
      out.tx = -Math.sin(phi);
      out.tz = Math.cos(phi);
      out.heading = wrapAngle(-phi);
      out.leftX = Math.cos(phi);
      out.leftZ = Math.sin(phi);
      out.curvature = -1 / R;
    } else if (wrapped < straight * 2 + arc) {
      // West straight: x = -R, z from +H to -H.
      const d = wrapped - (straight + arc);
      out.x = -R;
      out.z = H - d;
      out.tx = 0;
      out.tz = -1;
      out.heading = wrapAngle(-Math.PI);
      out.leftX = -1;
      out.leftZ = 0;
      out.curvature = 0;
    } else {
      // Bottom turn: centre (0, -H), theta from pi to 2pi.
      const theta = Math.PI + (wrapped - (straight * 2 + arc)) / R;
      out.x = R * Math.cos(theta);
      out.z = -H + R * Math.sin(theta);
      out.tx = -Math.sin(theta);
      out.tz = Math.cos(theta);
      out.heading = wrapAngle(-theta);
      out.leftX = Math.cos(theta);
      out.leftZ = Math.sin(theta);
      out.curvature = -1 / R;
    }
    return out;
  }

  /** World position of a point at arc length `s` and lateral offset (left positive). */
  pointAt(s: number, lateralOffset: number, out: { x: number; z: number; heading: number }): void {
    const sample = this.sample(s, createLoopSample());
    out.x = sample.x + sample.leftX * lateralOffset;
    out.z = sample.z + sample.leftZ * lateralOffset;
    out.heading = sample.heading;
  }
}
