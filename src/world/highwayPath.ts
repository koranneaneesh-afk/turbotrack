import { TUNING } from "../config/tuning";
import { hashSeed, Rng } from "../core/rng";
import { wrapAngle } from "../core/math";

const HW = TUNING.world.highway;

export interface RoadSample {
  s: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  heading: number;
  leftX: number;
  leftZ: number;
  curvature: number;
}

export function createRoadSample(): RoadSample {
  return { s: 0, x: 0, z: 0, tx: 0, tz: 1, heading: 0, leftX: 1, leftZ: 0, curvature: 0 };
}

interface StoredSample {
  s: number;
  x: number;
  z: number;
  heading: number;
  curvature: number;
}

/**
 * Deterministic, infinite-forward highway centreline.
 *
 * Heading is the integral-friendly sum of a few seeded waves, which gives a
 * smooth road with continuous curvature (no kinks) and no random walk drift off
 * to infinity. Position is integrated numerically at a fixed arc-length step and
 * cached so sampling is stable and allocation-free.
 */
export class HighwayPath {
  readonly seed: number;
  readonly step: number;

  private readonly samples: StoredSample[] = [];
  private readonly rng: Rng;
  private readonly phaseA: number;
  private readonly phaseB: number;
  private readonly phaseC: number;
  private readonly phaseD: number;
  private readonly phaseE: number;
  private readonly freqA: number;
  private readonly freqB: number;
  private readonly freqC: number;
  private readonly freqD: number;
  private readonly freqE: number;
  private readonly ampA: number;
  private readonly ampB: number;
  private readonly ampC: number;
  private readonly ampD: number;
  private readonly ampE: number;

  constructor(seed: number = HW.seed, step: number = HW.sampleStep) {
    this.seed = seed;
    this.step = step;
    this.rng = new Rng(hashSeed(`highway:${seed}`));
    this.phaseA = this.rng.range(0, Math.PI * 2);
    this.phaseB = this.rng.range(0, Math.PI * 2);
    this.phaseC = this.rng.range(0, Math.PI * 2);
    this.phaseD = this.rng.range(0, Math.PI * 2);
    this.phaseE = this.rng.range(0, Math.PI * 2);
    this.freqA = (Math.PI * 2) / HW.wavelengthA;
    this.freqB = (Math.PI * 2) / HW.wavelengthB;
    this.freqC = (Math.PI * 2) / HW.wavelengthC;
    this.freqD = (Math.PI * 2) / (HW.wavelengthA * 1.7);
    this.freqE = (Math.PI * 2) / (HW.wavelengthB * 2.3);
    this.ampA = HW.curvatureWaveA * (0.75 + this.rng.next() * 0.5);
    this.ampB = HW.curvatureWaveB * (0.75 + this.rng.next() * 0.5) * (this.rng.next() < 0.5 ? -1 : 1);
    this.ampC = HW.curvatureWaveC * (0.75 + this.rng.next() * 0.5);
    this.ampD = HW.curvatureWaveB * 0.35 * (0.75 + this.rng.next() * 0.5);
    this.ampE = HW.curvatureWaveC * 0.45 * (0.75 + this.rng.next() * 0.5);
    this.samples.push({ s: 0, x: 0, z: 0, heading: 0, curvature: this.curvatureAt(0) });
  }

  private curvatureAt(s: number): number {
    const k =
      this.ampA * Math.sin(s * this.freqA + this.phaseA) +
      this.ampB * Math.sin(s * this.freqB + this.phaseB) +
      this.ampC * Math.sin(s * this.freqC + this.phaseC) +
      this.ampD * Math.sin(s * this.freqD + this.phaseD) +
      this.ampE * Math.sin(s * this.freqE + this.phaseE);
    const max = HW.maxCurvature;
    return k > max ? max : k < -max ? -max : k;
  }

  private ensureLength(targetS: number): void {
    let last = this.samples[this.samples.length - 1]!;
    while (last.s < targetS) {
      const s0 = last.s;
      const s1 = s0 + this.step;
      const mid = s0 + this.step * 0.5;
      // Midpoint integration for heading, then position using the mid heading.
      const k0 = last.curvature;
      const kMid = this.curvatureAt(mid);
      const k1 = this.curvatureAt(s1);
      const headingMid = last.heading + k0 * (this.step * 0.5);
      const heading1 = last.heading + ((k0 + 4 * kMid + k1) / 6) * this.step;
      const x1 = last.x + Math.sin(headingMid) * this.step;
      const z1 = last.z + Math.cos(headingMid) * this.step;
      last = { s: s1, x: x1, z: z1, heading: wrapAngle(heading1), curvature: k1 };
      this.samples.push(last);
    }
  }

  sample(s: number, out: RoadSample): RoadSample {
    const clamped = s < 0 ? 0 : s;
    this.ensureLength(clamped + this.step * 2);
    const index = Math.min(this.samples.length - 2, Math.max(0, Math.floor(clamped / this.step)));
    const a = this.samples[index]!;
    const b = this.samples[index + 1] ?? a;
    const span = b.s - a.s;
    const t = span > 1e-6 ? (clamped - a.s) / span : 0;
    const it = 1 - t;
    // Lerp position/heading; curvature lerp is fine for visuals/colliders.
    out.s = clamped;
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.z + (b.z - a.z) * t;
    // Interpolate heading along shortest arc.
    let dh = b.heading - a.heading;
    if (dh > Math.PI) dh -= Math.PI * 2;
    if (dh < -Math.PI) dh += Math.PI * 2;
    out.heading = wrapAngle(a.heading + dh * t);
    out.tx = Math.sin(out.heading);
    out.tz = Math.cos(out.heading);
    out.leftX = Math.cos(out.heading);
    out.leftZ = -Math.sin(out.heading);
    out.curvature = a.curvature + (b.curvature - a.curvature) * t;
    void it;
    return out;
  }

  /** World position for an arc-length/lateral pair. */
  pointAt(s: number, lateralOffset: number, out: { x: number; z: number; heading: number }): void {
    const sample = this.sample(s, createRoadSample());
    out.x = sample.x + sample.leftX * lateralOffset;
    out.z = sample.z + sample.leftZ * lateralOffset;
    out.heading = sample.heading;
  }

  /** Forward lane center offset (negative = right side in our left-positive convention). */
  forwardLaneOffset(laneIndex: number): number {
    const lane = Math.max(0, Math.min(HW.lanesPerDirection - 1, laneIndex));
    return -(HW.medianHalfWidth + HW.laneWidth * (lane + 0.5));
  }

  /** Oncoming lane center offset (positive = left side). */
  oncomingLaneOffset(laneIndex: number): number {
    const lane = Math.max(0, Math.min(HW.lanesPerDirection - 1, laneIndex));
    return HW.medianHalfWidth + HW.laneWidth * (lane + 0.5);
  }
}
