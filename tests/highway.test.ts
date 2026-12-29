import { describe, expect, it } from "vitest";
import { HighwayPath, createRoadSample } from "../src/world/highwayPath";
import { TUNING } from "../src/config/tuning";

describe("highway path (M2)", () => {
  it("is deterministic for the same seed and differs for a different seed", () => {
    const a = new HighwayPath(1337);
    const b = new HighwayPath(1337);
    const c = new HighwayPath(2026);
    const sa = createRoadSample();
    const sb = createRoadSample();
    const sc = createRoadSample();
    for (const s of [0, 60, 120, 500, 1200, 2400]) {
      a.sample(s, sa);
      b.sample(s, sb);
      c.sample(s, sc);
      expect(sa.x).toBeCloseTo(sb.x, 6);
      expect(sa.z).toBeCloseTo(sb.z, 6);
      expect(sa.heading).toBeCloseTo(sb.heading, 6);
      expect(sa.curvature).toBeCloseTo(sb.curvature, 6);
    }
    // Different seed should produce a different road (not a strict guarantee at one point, but overwhelmingly likely).
    a.sample(1200, sa);
    c.sample(1200, sc);
    const diff = Math.hypot(sa.x - sc.x, sa.z - sc.z) + Math.abs(sa.heading - sc.heading);
    expect(diff).toBeGreaterThan(0.1);
  });

  it("produces continuous, finite samples with bounded curvature", () => {
    const path = new HighwayPath(1337);
    const prev = createRoadSample();
    const cur = createRoadSample();
    path.sample(0, prev);
    for (let s = 6; s <= 6000; s += 6) {
      path.sample(s, cur);
      const dx = cur.x - prev.x;
      const dz = cur.z - prev.z;
      const dist = Math.hypot(dx, dz);
      expect(Number.isFinite(cur.x)).toBe(true);
      expect(Number.isFinite(cur.z)).toBe(true);
      expect(Number.isFinite(cur.heading)).toBe(true);
      expect(Math.abs(cur.curvature)).toBeLessThanOrEqual(TUNING.world.highway.maxCurvature + 1e-6);
      // Step distance should be close to sample spacing (path is arc-length parameterised).
      expect(dist).toBeGreaterThan(4.5);
      expect(dist).toBeLessThan(7.5);
      // Heading should not jump discontinuously.
      let dh = Math.abs(cur.heading - prev.heading);
      if (dh > Math.PI) dh = Math.abs(dh - Math.PI * 2);
      expect(dh).toBeLessThan(0.05);
      prev.x = cur.x; prev.z = cur.z; prev.heading = cur.heading;
    }
  });

  it("maps lane offsets to the correct side of travel", () => {
    const path = new HighwayPath(1337);
    const center = { x: 0, z: 0, heading: 0 };
    const left = { x: 0, z: 0, heading: 0 };
    const right = { x: 0, z: 0, heading: 0 };
    const s = 300;
    path.pointAt(s, 0, center);
    path.pointAt(s, 2, left);
    path.pointAt(s, -2, right);
    const sample = createRoadSample();
    path.sample(s, sample);
    const leftDot = (left.x - center.x) * sample.leftX + (left.z - center.z) * sample.leftZ;
    const rightDot = (right.x - center.x) * sample.leftX + (right.z - center.z) * sample.leftZ;
    expect(leftDot).toBeGreaterThan(1.5);
    expect(rightDot).toBeLessThan(-1.5);
  });
});
