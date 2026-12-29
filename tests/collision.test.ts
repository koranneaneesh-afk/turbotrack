import { describe, expect, it } from "vitest";
import {
  CollisionWorld,
  createCapsuleHit,
  createSweepHit,
  sweepCircleSegment,
} from "../src/physics/collision";
import { FIXED_STEP_SECONDS } from "../src/physics/vehicle";
import { expectFiniteVehicle, loadTestSpec, makeVehicle, setCruise } from "./helpers";

const SPEC = loadTestSpec();

describe("swept circle vs segment", () => {
  it("finds the exact first contact time and inward normal for a head-on hit", () => {
    const hit = createSweepHit();
    const found = sweepCircleSegment(0, 0, 0.5, 0, 10, -10, 2, 10, 2, hit);
    expect(found).toBe(true);
    expect(hit.t).toBeCloseTo((2 - 0.5) / 10, 10);
    expect(hit.nx).toBeCloseTo(0, 10);
    expect(hit.nz).toBeCloseTo(-1, 10);
  });

  it("misses when the swept path stays clear of the barrier", () => {
    const hit = createSweepHit();
    expect(sweepCircleSegment(0, 0, 0.5, 10, 0, -10, 2, 10, 2, hit)).toBe(false);
    expect(sweepCircleSegment(0, 0, 0.5, 0, 1, -10, 2, 10, 2, hit)).toBe(false);
  });

  it("cannot tunnel through a wall even at 1000 m per step", () => {
    const hit = createSweepHit();
    const found = sweepCircleSegment(0, 0, 0.5, 0, 1000, -10, 2, 10, 2, hit);
    expect(found).toBe(true);
    expect(hit.t).toBeCloseTo((2 - 0.5) / 1000, 12);
    expect(hit.nz).toBeCloseTo(-1, 10);
  });

  it("treats segment endpoints as round caps", () => {
    const hit = createSweepHit();
    // Moving +x toward the endpoint (5, 5) from (4, 5): circle radius 0.5 touches at x = 4.5.
    const found = sweepCircleSegment(4, 5, 0.5, 2, 0, 5, 5, 10, 5, hit);
    expect(found).toBe(true);
    expect(hit.t).toBeCloseTo(0.25, 10);
    expect(hit.nx).toBeCloseTo(-1, 10);
    expect(hit.nz).toBeCloseTo(0, 10);
  });

  it("reports t = 0 and an escape normal when starting in contact", () => {
    const hit = createSweepHit();
    const found = sweepCircleSegment(0, 0.2, 0.5, 3, 0, -10, 0, 10, 0, hit);
    expect(found).toBe(true);
    expect(hit.t).toBe(0);
    expect(hit.nx).toBeCloseTo(0, 10);
    expect(hit.nz).toBeCloseTo(1, 10);
  });
});

describe("CollisionWorld broadphase", () => {
  it("returns the earliest of several nearby barriers, regardless of insertion order", () => {
    const world = new CollisionWorld(8);
    world.addSegment(-100, 9, 100, 9);
    world.addSegment(-100, 4, 100, 4);
    world.addSegment(-100, 6, 100, 6);
    world.build();
    expect(world.segmentCount).toBe(3);

    const hit = createSweepHit();
    // Circle radius 1 moving 200 m in one query: circle touches z=4 first at (4 - 1) / 200.
    const found = world.sweepCircle(0, 0, 1, 0, 200, hit);
    expect(found).toBe(true);
    expect(hit.t).toBeCloseTo(3 / 200, 10);
    expect(hit.nx).toBeCloseTo(0, 10);
    expect(hit.nz).toBeCloseTo(-1, 10);
  });

  it("misses when all barriers are out of reach", () => {
    const world = new CollisionWorld(8);
    world.addSegment(50, 50, 60, 50);
    world.build();
    expect(world.sweepCircle(0, 0, 1, 100, 0, createSweepHit())).toBe(false);
  });

  it("sweeps a three-circle capsule and reports which circle hit first", () => {
    const world = new CollisionWorld(8);
    world.addSegment(-100, 2, 100, 2);
    world.build();
    const offsetsX = new Float64Array([-1.8, 0, 1.8]);
    const offsetsY = new Float64Array([0, 0, 0]);
    const hit = createCapsuleHit();
    // Centre moves z: -1.5 -> -0.5 at heading 0, so the front circle moves z: 0.3 -> 1.3.
    // With radius 1 the front circle touches the wall (z = 2) at moving-circle z = 1.0.
    const found = world.sweepCapsule(0, -1.5, 0, 0, -0.5, 0, offsetsX, offsetsY, 3, 1, hit);
    expect(found).toBe(true);
    expect(hit.circleIndex).toBe(2);
    expect(hit.circleX).toBeCloseTo(1.8, 10);
    expect(hit.t).toBeCloseTo(0.7, 10);
    expect(hit.nz).toBeCloseTo(-1, 10);
  });

  it("addPolyline registers closed loops with the final closing segment", () => {
    const world = new CollisionWorld(8);
    world.addPolyline(
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      true,
    );
    expect(world.segmentCount).toBe(4);
    world.build();
    // Inside the square moving toward the x = 10 wall.
    const hit = createSweepHit();
    expect(world.sweepCircle(5, 5, 0.5, 10, 0, hit)).toBe(true);
    expect(hit.nx).toBeCloseTo(-1, 10);
    expect(hit.nz).toBeCloseTo(0, 10);
    expect(hit.t).toBeCloseTo((10 - 0.5 - 5) / 10, 10);
  });
});

describe("vehicle vs barrier", () => {
  it("300 km/h crash into a barrier never tunnels, bounces with restitution and stays finite", () => {
    const world = new CollisionWorld(8);
    // Single zero-thickness wall across the path at z = 12.
    world.addSegment(-100, 12, 100, 12);
    world.build();

    const car = makeVehicle(SPEC, { assists: { tc: false } });
    setCruise(car, 300 / 3.6, 6);
    let maxZ = -Infinity;
    let minZAfterHit = Infinity;
    let minUAfterHit = Infinity;
    let hitStep = -1;
    const steps = Math.round(0.6 / FIXED_STEP_SECONDS);
    car.controls.throttle = 1;
    for (let i = 0; i < steps; i++) {
      car.step(FIXED_STEP_SECONDS, world);
      maxZ = Math.max(maxZ, car.z);
      if (hitStep < 0 && car.collisionCount > 0) hitStep = i;
      if (hitStep >= 0) {
        minUAfterHit = Math.min(minUAfterHit, car.u);
        minZAfterHit = Math.min(minZAfterHit, car.z);
      }
    }

    // The front capsule circle has radius width/2 and centre offset (length/2 - radius),
    // so the car centre must stop at wall - length/2 = 12 - 2.31 = 9.69.
    const stopZ = 12 - SPEC.length * 0.5;
    expect(hitStep).toBeGreaterThan(0);
    expect(hitStep).toBeLessThan(steps - 10);
    expect(car.collisionCount).toBeGreaterThan(0);
    expect(maxZ).toBeGreaterThan(stopZ - 0.08);
    expect(maxZ).toBeLessThanOrEqual(stopZ + 0.01);
    expect(minUAfterHit).toBeLessThan(-8); // restitution 0.16 bounces the car backwards
    expect(minZAfterHit).toBeLessThan(stopZ - 0.1);
    expect(car.lastCollisionSpeed).toBeGreaterThan(70);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });

  it("glancing contact deflects the car, keeping it on the near side of the barrier", () => {
    const world = new CollisionWorld(8);
    // Barrier running along +z at x = 6.
    world.addSegment(6, -100, 6, 100);
    world.build();

    const car = makeVehicle(SPEC, { assists: { tc: false, esc: false } });
    // Heading +20 degrees (left) aims the car across the lane at the wall on the right side (x = 6).
    const angle = (20 * Math.PI) / 180;
    car.reset(0, 0, angle);
    setCruise(car, 45, 4);
    let maxCircleX = -Infinity;
    let hit = false;
    car.controls.throttle = 0.5;
    const steps = Math.round(0.8 / FIXED_STEP_SECONDS);
    const frontOffset = car.spec.length * 0.5 - car.spec.width * 0.5;
    for (let i = 0; i < steps; i++) {
      car.step(FIXED_STEP_SECONDS, world);
      const centreX = car.x + frontOffset * Math.sin(car.heading);
      maxCircleX = Math.max(maxCircleX, centreX);
      if (car.collisionCount > 0) hit = true;
    }
    expect(hit).toBe(true);
    // Capsule circle centre + radius must stay on the near side of x = 6 (plus tiny skin).
    expect(maxCircleX).toBeLessThanOrEqual(6 - car.spec.width * 0.5 + 0.03);
    expect(car.x).toBeLessThanOrEqual(6 - car.spec.width * 0.5 + 0.03);
    expect(car.collisionCount).toBeGreaterThan(0);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });
});
