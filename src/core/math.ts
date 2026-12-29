export const EPSILON = 1e-9;
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;
export const TWO_PI = Math.PI * 2;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function invLerp(a: number, b: number, value: number): number {
  if (a === b) return 0;
  return clamp01((value - a) / (b - a));
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = invLerp(edge0, edge1, value);
  return t * t * (3 - 2 * t);
}

/** Frame-rate independent exponential approach. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function moveToward(current: number, target: number, maxDelta: number): number {
  const delta = target - current;
  if (Math.abs(delta) <= maxDelta) return target;
  return current + Math.sign(delta) * maxDelta;
}

export function moveTowardZero(value: number, maxDelta: number): number {
  return moveToward(value, 0, maxDelta);
}

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(angle: number): number {
  let wrapped = (angle + Math.PI) % TWO_PI;
  if (wrapped < 0) wrapped += TWO_PI;
  return wrapped - Math.PI;
}

/** Shortest signed difference from `from` to `to`, in (-PI, PI]. */
export function angleDelta(from: number, to: number): number {
  return wrapAngle(to - from);
}

export function lerpAngle(from: number, to: number, t: number): number {
  return from + angleDelta(from, to) * t;
}

/** Positive modulo that always lands in [0, modulus). */
export function positiveMod(value: number, modulus: number): number {
  if (modulus <= 0) return 0;
  const result = value % modulus;
  return result < 0 ? result + modulus : result;
}

export function degToRad(degrees: number): number {
  return degrees * DEG_TO_RAD;
}

export function radToDeg(radians: number): number {
  return radians * RAD_TO_DEG;
}

export function signOrZero(value: number, epsilon = EPSILON): number {
  return value > epsilon ? 1 : value < -epsilon ? -1 : 0;
}

export function isFiniteNumber(value: number): boolean {
  return Number.isFinite(value);
}

/** Symmetric smooth saturation, useful for softening inputs. */
export function softSign(value: number, sharpness = 1): number {
  return Math.tanh(value * sharpness);
}

/** Linear interpolation through a sorted [x, y] table. */
export function sampleCurve(points: readonly (readonly [number, number])[], x: number): number {
  const count = points.length;
  if (count === 0) return 0;
  const first = points[0]!;
  if (x <= first[0]) return first[1];
  const last = points[count - 1]!;
  if (x >= last[0]) return last[1];
  let lo = 0;
  let hi = count - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid]![0] <= x) lo = mid;
    else hi = mid;
  }
  const a = points[lo]!;
  const b = points[hi]!;
  const span = b[0] - a[0];
  if (span <= EPSILON) return b[1];
  return a[1] + (b[1] - a[1]) * ((x - a[0]) / span);
}

/** Cubic Hermite interpolation with Catmull-Rom-style tangents. */
export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}
