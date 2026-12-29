import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCarsFile, cloneCarSpec } from "../src/vehicles/catalog";
import { TUNING } from "../src/config/tuning";
import { wrapAngle } from "../src/core/math";
import { createLoopSample, MeridianLoop } from "../src/world/testLoop";

const SRC_DIR = fileURLToPath(new URL("../src", import.meta.url));
const ROOT_DIR = fileURLToPath(new URL("..", import.meta.url));

function collectFiles(dir: string, extension: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full, extension));
    else if (entry.name.endsWith(extension)) out.push(full);
  }
  return out.sort();
}

const SOURCE_FILES = collectFiles(SRC_DIR, ".ts");
const ALL_OWN_CODE = [...SOURCE_FILES, ...collectFiles(join(ROOT_DIR, "scripts"), ".mjs"), join(ROOT_DIR, "index.html")];

describe("project guards", () => {
  it("scans a meaningful number of source files", () => {
    expect(SOURCE_FILES.length).toBeGreaterThanOrEqual(20);
  });

  it("never uses cube or cone geometry primitives anywhere in src", () => {
    const forbidden = /\b(BoxGeometry|RoundedBoxGeometry|ConeGeometry|Box3Helper)\b/;
    const offenders = SOURCE_FILES.filter((file) => forbidden.test(readFileSync(file, "utf8")));
    expect(offenders.map((file) => relative(SRC_DIR, file))).toEqual([]);
  });

  it("contains no unfinished markers or placeholder stubs", () => {
    const leftovers = /\b(TODO|FIXME|HACK|XXX|placeholder|stub)\b/i;
    const offenders = ALL_OWN_CODE.filter((file) => {
      if (file.endsWith("guards.test.ts")) return false;
      return leftovers.test(readFileSync(file, "utf8"));
    });
    expect(offenders.map((file) => relative(ROOT_DIR, file))).toEqual([]);
  });

  it("uses no unseeded randomness in gameplay code", () => {
    const offenders = SOURCE_FILES.filter((file) => /Math\.random\s*\(/.test(readFileSync(file, "utf8")));
    expect(offenders.map((file) => relative(SRC_DIR, file))).toEqual([]);
  });

  it("keeps all tuning values in a single config module", () => {
    expect(TUNING.simulation.physicsHz).toBe(240);
    expect(TUNING.simulation.maxFrameDt).toBeLessThanOrEqual(0.1);
    expect(TUNING.simulation.maxStepsPerFrame).toBeGreaterThanOrEqual(
      Math.ceil(TUNING.simulation.maxFrameDt * TUNING.simulation.physicsHz),
    );
    expect(TUNING.camera.chaseDistance).toBeGreaterThan(3);
    expect(TUNING.world.laneCenters.length).toBe(4);
  });
});

describe("session assets and track data", () => {
  const raw = JSON.parse(readFileSync(join(ROOT_DIR, "public", "assets", "cars.json"), "utf8")) as unknown;

  it("cars.json parses and describes a complete six-speed RWD coupe", () => {
    const parsed = parseCarsFile(raw);
    expect(parsed.schemaVersion).toBe(1);
    const car = parsed.cars[0]!;
    expect(car.id).toBe("kestrel-vanta-r");
    expect(car.layout).toBe("RWD");
    expect(car.driveline.gearRatios).toHaveLength(6);
    expect(car.driveline.gearRatios).toEqual([...car.driveline.gearRatios].sort((a, b) => b - a));
    expect(car.engine.torqueCurve.length).toBeGreaterThanOrEqual(5);
    expect(car.engine.idleRpm).toBeLessThan(car.engine.shiftDownRpm);
    expect(car.engine.shiftDownRpm).toBeLessThan(car.engine.shiftUpRpm);
    expect(car.engine.shiftUpRpm).toBeLessThanOrEqual(car.engine.redlineRpm);
    expect(car.glb).toBeNull();
  });

  it("cloneCarSpec produces an independent deep copy", () => {
    const parsed = parseCarsFile(raw);
    const original = parsed.cars[0]!;
    const copy = cloneCarSpec(original);
    (copy as { mass: number }).mass = 999;
    (copy.driveline.gearRatios as number[])[0] = 99;
    (copy as unknown as { driveline: { lsdRear: { preload: number } } }).driveline.lsdRear.preload = 0;
    (copy as { layout: string }).layout = "FWD";
    expect(original.mass).not.toBe(999);
    expect(original.driveline.gearRatios[0]).not.toBe(99);
    expect(original.driveline.lsdRear.preload).toBeGreaterThan(0);
    expect(original.layout).toBe("RWD");
  });

  it("rejects malformed car data with a path-specific error", () => {
    const badLayout = structuredClone(raw) as { cars: Record<string, unknown>[] };
    badLayout.cars[0]!.layout = "4WD";
    expect(() => parseCarsFile(badLayout)).toThrow(/cars\[0\]\.layout/);

    const badCurve = structuredClone(raw) as { cars: { engine: { torqueCurve: number[][] } }[] };
    badCurve.cars[0]!.engine.torqueCurve[1]![0] = 500;
    expect(() => parseCarsFile(badCurve)).toThrow(/torqueCurve\[1\]\[0\]/);

    const rwdFrontShare = structuredClone(raw) as { cars: { driveline: { frontTorqueShare: number } }[] };
    rwdFrontShare.cars[0]!.driveline.frontTorqueShare = 0.5;
    expect(() => parseCarsFile(rwdFrontShare)).toThrow(/frontTorqueShare/);

    const noCars = structuredClone(raw) as { cars: unknown[] };
    noCars.cars = [];
    expect(() => parseCarsFile(noCars)).toThrow(/expected at least one car/);

    expect(() => parseCarsFile({ schemaVersion: 2, cars: [] })).toThrow(/schemaVersion/);
  });

  it("Meridian Proving Loop is a closed, smooth, bank-free stadium of the tuned size", () => {
    const loop = new MeridianLoop();
    const expectedLength = 4 * TUNING.world.testLoop.straightHalfLength + 2 * Math.PI * TUNING.world.testLoop.turnRadius;
    expect(loop.length).toBeCloseTo(expectedLength, 6);

    const out = createLoopSample();
    const start = loop.sample(0, out);
    const startSnapshot = { x: start.x, z: start.z, heading: start.heading };
    const end = loop.sample(loop.length, out);
    expect(startSnapshot.x).toBeCloseTo(end.x, 6);
    expect(startSnapshot.z).toBeCloseTo(end.z, 6);
    expect(startSnapshot.heading).toBeCloseTo(end.heading, 6);

    const expectedStep = loop.length / 2000;
    let maxCurvature = 0;
    let previousX = start.x;
    let previousZ = start.z;
    for (let i = 1; i <= 2000; i++) {
      const sample = loop.sample((i / 2000) * loop.length, out);
      maxCurvature = Math.max(maxCurvature, Math.abs(sample.curvature));
      const step = Math.hypot(sample.x - previousX, sample.z - previousZ);
      expect(step).toBeLessThan(expectedStep * 1.03);
      expect(step).toBeGreaterThan(expectedStep * 0.97);
      expect(Math.abs(wrapAngle(sample.heading - Math.atan2(sample.tx, sample.tz)))).toBeLessThan(1e-9);
      previousX = sample.x;
      previousZ = sample.z;
    }
    // Radius-900 turns, no bank or banking-induced curvature spikes.
    expect(maxCurvature).toBeCloseTo(1 / TUNING.world.testLoop.turnRadius, 6);

    // Deterministic and no lateral slope in the straight sections.
    const a = loop.sample(1234.5, createLoopSample());
    const b = loop.sample(1234.5, createLoopSample());
    expect(a).toEqual(b);
    const straight = loop.sample(100, createLoopSample());
    expect(straight.leftX).toBeCloseTo(1, 12);
    expect(straight.leftZ).toBeCloseTo(0, 12);
    expect(straight.curvature).toBe(0);
  });
});
