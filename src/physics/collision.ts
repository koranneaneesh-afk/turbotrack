import { clamp } from "../core/math";

export interface StaticSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface SweepHit {
  /** Time of impact in [0, 1] along the motion. */
  t: number;
  /** Unit normal pointing from the barrier toward the circle at impact. */
  nx: number;
  nz: number;
}

export interface CapsuleHit extends SweepHit {
  circleIndex: number;
  circleX: number;
  circleY: number;
}

export function createSweepHit(): SweepHit {
  return { t: 1, nx: 0, nz: 0 };
}

export function createCapsuleHit(): CapsuleHit {
  return { t: 1, nx: 0, nz: 0, circleIndex: -1, circleX: 0, circleY: 0 };
}

function closestPointOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { qx: number; qz: number; u: number } {
  const abx = bx - ax;
  const abz = bz - az;
  const lengthSq = abx * abx + abz * abz;
  if (lengthSq <= 1e-12) return { qx: ax, qz: az, u: 0 };
  const u = clamp(((px - ax) * abx + (pz - az) * abz) / lengthSq, 0, 1);
  return { qx: ax + abx * u, qz: az + abz * u, u };
}

/** Squared distance from a point to a segment, plus closest point. */
export function distanceSqPointSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const c = closestPointOnSegment(px, pz, ax, az, bx, bz);
  const dx = px - c.qx;
  const dz = pz - c.qz;
  return dx * dx + dz * dz;
}

/**
 * Exact swept circle vs segment test (capsule ray cast).
 * Returns the earliest time in [0, 1] at which the moving circle touches the
 * segment, writing the contact normal into `out`. Large per-step motions are
 * handled exactly, so fast bodies cannot tunnel through thin barriers.
 */
export function sweepCircleSegment(
  cx: number,
  cz: number,
  radius: number,
  dx: number,
  dz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  out: SweepHit,
): boolean {
  const r = Math.max(radius, 1e-6);
  const abx = bx - ax;
  const abz = bz - az;
  const length = Math.hypot(abx, abz);

  // Already overlapping at t = 0.
  const startClosest = closestPointOnSegment(cx, cz, ax, az, bx, bz);
  const startDx = cx - startClosest.qx;
  const startDz = cz - startClosest.qz;
  const startDistSq = startDx * startDx + startDz * startDz;
  if (startDistSq <= r * r) {
    const dist = Math.sqrt(startDistSq);
    if (dist > 1e-7) {
      out.nx = startDx / dist;
      out.nz = startDz / dist;
    } else if (length > 1e-9) {
      out.nx = -abz / length;
      out.nz = abx / length;
    } else {
      out.nx = 1;
      out.nz = 0;
    }
    out.t = 0;
    return true;
  }

  if (length <= 1e-9) {
    // Degenerate segment behaves as a static circle; start check already failed.
    return false;
  }

  const tx = abx / length;
  const tz = abz / length;
  const nx = -tz;
  const nz = tx;

  let bestT = Infinity;
  let bestNx = 0;
  let bestNz = 0;

  // --- Side planes of the capsule (offset lines parallel to the segment). ---
  const d0 = (cx - ax) * nx + (cz - az) * nz;
  const dv = dx * nx + dz * nz;
  if (Math.abs(dv) > 1e-12) {
    for (let sign = -1; sign <= 1; sign += 2) {
      const target = sign * r;
      const t = (target - d0) / dv;
      if (t < 0 || t > 1 || t >= bestT) continue;
      const px = cx + dx * t;
      const pz = cz + dz * t;
      const along = (px - ax) * tx + (pz - az) * tz;
      if (along < 0 || along > length) continue;
      bestT = t;
      bestNx = nx * sign;
      bestNz = nz * sign;
    }
  }

  // --- Endpoint circles. ---
  const a = dx * dx + dz * dz;
  if (a > 1e-18) {
    for (let endpoint = 0; endpoint < 2; endpoint++) {
      const ex = endpoint === 0 ? ax : bx;
      const ez = endpoint === 0 ? az : bz;
      const ox = cx - ex;
      const oz = cz - ez;
      const b = 2 * (ox * dx + oz * dz);
      const c = ox * ox + oz * oz - r * r;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const root = Math.sqrt(disc);
      const t1 = (-b - root) / (2 * a);
      const t2 = (-b + root) / (2 * a);
      const t = t1 >= 0 && t1 <= 1 ? t1 : t2 >= 0 && t2 <= 1 ? t2 : -1;
      if (t < 0 || t >= bestT) continue;
      const px = cx + dx * t - ex;
      const pz = cz + dz * t - ez;
      const pdist = Math.hypot(px, pz);
      if (pdist <= 1e-9) continue;
      bestT = t;
      bestNx = px / pdist;
      bestNz = pz / pdist;
    }
  }

  if (!Number.isFinite(bestT)) return false;
  out.t = clamp(bestT, 0, 1);
  out.nx = bestNx;
  out.nz = bestNz;
  return true;
}

/**
 * Uniform-grid broadphase over static barrier segments. All hot-path queries
 * reuse preallocated stamps and hit records.
 */
export class CollisionWorld {
  readonly cellSize: number;
  private readonly segments: StaticSegment[] = [];
  private readonly grid = new Map<number, number[]>();
  private stamps: Int32Array = new Int32Array(0);
  private queryStamp = 0;
  private built = false;
  private readonly scratchHit: SweepHit = createSweepHit();

  constructor(cellSize = 16) {
    this.cellSize = cellSize;
  }

  get segmentCount(): number {
    return this.segments.length;
  }

  clear(): void {
    this.segments.length = 0;
    this.grid.clear();
    this.stamps = new Int32Array(0);
    this.queryStamp = 0;
    this.built = false;
  }

  addSegment(ax: number, az: number, bx: number, bz: number): number {
    const index = this.segments.length;
    this.segments.push({ ax, az, bx, bz });
    this.built = false;
    return index;
  }

  /** Marks a segment degenerate so it is ignored by sweeps until rebuilt/cleared. */
  invalidateSegment(index: number): void {
    const s = this.segments[index];
    if (!s) return;
    s.ax = 0;
    s.az = 0;
    s.bx = 0;
    s.bz = 0;
    this.built = false;
  }

  /** Shifts all segments (used for floating-origin recentring). */
  shift(dx: number, dz: number): void {
    if (dx === 0 && dz === 0) return;
    for (let i = 0; i < this.segments.length; i++) {
      const s = this.segments[i]!;
      s.ax += dx;
      s.az += dz;
      s.bx += dx;
      s.bz += dz;
    }
    this.built = false;
  }

  addPolyline(points: readonly (readonly [number, number])[], closed = false): number[] {
    const indices: number[] = [];
    const count = points.length;
    if (count < 2) return indices;
    for (let i = 0; i < count - 1; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      indices.push(this.addSegment(a[0], a[1], b[0], b[1]));
    }
    if (closed) {
      const a = points[count - 1]!;
      const b = points[0]!;
      indices.push(this.addSegment(a[0], a[1], b[0], b[1]));
    }
    return indices;
  }

  build(): void {
    this.grid.clear();
    const inv = 1 / this.cellSize;
    for (let index = 0; index < this.segments.length; index++) {
      const s = this.segments[index]!;
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      if (dx * dx + dz * dz <= 1e-9) continue;
      const pad = 2;
      const minCx = Math.floor(Math.min(s.ax, s.bx) * inv) - pad;
      const maxCx = Math.floor(Math.max(s.ax, s.bx) * inv) + pad;
      const minCz = Math.floor(Math.min(s.az, s.bz) * inv) - pad;
      const maxCz = Math.floor(Math.max(s.az, s.bz) * inv) + pad;
      for (let cz = minCz; cz <= maxCz; cz++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const key = this.cellKey(cx, cz);
          let bucket = this.grid.get(key);
          if (!bucket) {
            bucket = [];
            this.grid.set(key, bucket);
          }
          bucket.push(index);
        }
      }
    }
    if (this.stamps.length !== this.segments.length) this.stamps = new Int32Array(this.segments.length);
    this.built = true;
  }

  private cellKey(cx: number, cz: number): number {
    // Offsets keep keys non-negative for the meaningful world extent.
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  /**
   * Sweep a circle against all nearby static segments. Returns the earliest hit.
   */
  sweepCircle(
    cx: number,
    cz: number,
    radius: number,
    dx: number,
    dz: number,
    out: SweepHit,
  ): boolean {
    if (!this.built) this.build();
    const inv = 1 / this.cellSize;
    const pad = radius + 0.75;
    const minX = Math.min(cx, cx + dx) - pad;
    const maxX = Math.max(cx, cx + dx) + pad;
    const minZ = Math.min(cz, cz + dz) - pad;
    const maxZ = Math.max(cz, cz + dz) + pad;
    const minCx = Math.floor(minX * inv);
    const maxCx = Math.floor(maxX * inv);
    const minCz = Math.floor(minZ * inv);
    const maxCz = Math.floor(maxZ * inv);

    this.queryStamp = (this.queryStamp + 1) | 0;
    if (this.queryStamp <= 0) {
      this.stamps.fill(0);
      this.queryStamp = 1;
    }
    const stamp = this.queryStamp;
    let bestFound = false;
    let bestT = Infinity;

    for (let gz = minCz; gz <= maxCz; gz++) {
      for (let gx = minCx; gx <= maxCx; gx++) {
        const bucket = this.grid.get(this.cellKey(gx, gz));
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          const idx = bucket[b]!;
          if (this.stamps[idx] === stamp) continue;
          this.stamps[idx] = stamp;
          const s = this.segments[idx]!;
          if (sweepCircleSegment(cx, cz, radius, dx, dz, s.ax, s.az, s.bx, s.bz, this.scratchHit)) {
            if (this.scratchHit.t < bestT) {
              bestT = this.scratchHit.t;
              out.t = this.scratchHit.t;
              out.nx = this.scratchHit.nx;
              out.nz = this.scratchHit.nz;
              bestFound = true;
            }
          }
        }
      }
    }
    return bestFound;
  }

  /**
   * Sweep a capsule approximated by a chain of circles attached to a turning
   * rigid pose. Finds the earliest static barrier contact for the whole body.
   */
  sweepCapsule(
    oldX: number,
    oldZ: number,
    oldHeading: number,
    newX: number,
    newZ: number,
    newHeading: number,
    localOffsetsX: Float64Array,
    localOffsetsY: Float64Array,
    circleCount: number,
    radius: number,
    out: CapsuleHit,
  ): boolean {
    const oldSin = Math.sin(oldHeading);
    const oldCos = Math.cos(oldHeading);
    const newSin = Math.sin(newHeading);
    const newCos = Math.cos(newHeading);

    let found = false;
    let bestT = Infinity;
    for (let i = 0; i < circleCount; i++) {
      const lx = localOffsetsX[i] ?? 0;
      const ly = localOffsetsY[i] ?? 0;
      const ox = oldX + lx * oldSin + ly * oldCos;
      const oz = oldZ + lx * oldCos - ly * oldSin;
      const nx = newX + lx * newSin + ly * newCos;
      const nz = newZ + lx * newCos - ly * newSin;
      if (this.sweepCircle(ox, oz, radius, nx - ox, nz - oz, this.scratchHit)) {
        if (this.scratchHit.t < bestT) {
          bestT = this.scratchHit.t;
          out.t = this.scratchHit.t;
          out.nx = this.scratchHit.nx;
          out.nz = this.scratchHit.nz;
          out.circleIndex = i;
          out.circleX = lx;
          out.circleY = ly;
          found = true;
        }
      }
    }
    return found;
  }
}

export interface CircleHit {
  t: number;
  nx: number;
  nz: number;
}

export function createCircleHit(): CircleHit {
  return { t: 1, nx: 0, nz: 0 };
}

/**
 * Swept circle vs circle. Circle A moves by (dx, dz) relative to stationary circle B.
 * Returns true if the expanded circles intersect within t in [0,1].
 */
export function sweepCircleVsCircle(
  ax: number,
  az: number,
  dx: number,
  dz: number,
  radiusA: number,
  bx: number,
  bz: number,
  radiusB: number,
  out: CircleHit,
): boolean {
  const r = radiusA + radiusB;
  const ox = ax - bx;
  const oz = az - bz;
  const a = dx * dx + dz * dz;
  const b = 2 * (ox * dx + oz * dz);
  const c = ox * ox + oz * oz - r * r;

  if (c <= 0) {
    const dist = Math.sqrt(Math.max(1e-9, ox * ox + oz * oz));
    out.t = 0;
    out.nx = ox / dist;
    out.nz = oz / dist;
    return true;
  }
  if (a <= 1e-9) return false;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return false;
  const sqrtDisc = Math.sqrt(disc);
  let t = (-b - sqrtDisc) / (2 * a);
  if (t < 0 || t > 1) {
    t = (-b + sqrtDisc) / (2 * a);
    if (t < 0 || t > 1) return false;
  }
  const hx = ox + dx * t;
  const hz = oz + dz * t;
  const dist = Math.sqrt(Math.max(1e-9, hx * hx + hz * hz));
  out.t = t;
  out.nx = hx / dist;
  out.nz = hz / dist;
  return true;
}
