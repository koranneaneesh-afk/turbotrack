import { describe, expect, it } from "vitest";
import { distributeDriveTorque, Drivetrain, lsdLockTorque } from "../src/physics/drivetrain";
import type { WheelState } from "../src/physics/types";
import type { LsdSpec } from "../src/vehicles/types";
import { drive, expectFiniteVehicle, loadTestSpec, makeVehicle, pulseShift, setCruise } from "./helpers";

const SPEC = loadTestSpec();
const OPEN: LsdSpec = { preload: 0, locking: 0, maxLock: 0 };

function wheelsAt(omegas: readonly [number, number, number, number]): readonly WheelState[] {
  return omegas.map((omega) => ({ omega }) as unknown as WheelState);
}

function distribute(
  omegas: readonly [number, number, number, number],
  options: {
    frontShare?: number;
    ratio?: number;
    clutchTorque?: number;
    lsdFront?: LsdSpec;
    lsdRear?: LsdSpec;
    lsdCenter?: LsdSpec;
  } = {},
): Float64Array {
  const out = new Float64Array(4);
  distributeDriveTorque(
    wheelsAt(omegas),
    options.frontShare ?? 0,
    3.55,
    options.ratio ?? 1,
    0.9,
    options.clutchTorque ?? 300,
    options.lsdFront ?? OPEN,
    options.lsdRear ?? OPEN,
    options.lsdCenter ?? OPEN,
    out,
  );
  return out;
}

describe("limited-slip differentials", () => {
  it("lsdLockTorque is zero at equal speed, resists slip, respects maxLock and open diffs", () => {
    const lsd: LsdSpec = { preload: 55, locking: 22, maxLock: 620 };
    expect(lsdLockTorque(0, lsd)).toBe(0);
    const low = lsdLockTorque(1, lsd);
    const high = lsdLockTorque(10, lsd);
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(low);
    expect(lsdLockTorque(1000, lsd)).toBe(620);
    expect(lsdLockTorque(-1000, lsd)).toBe(-620);
    expect(lsdLockTorque(10, OPEN)).toBe(0);
  });

  it("splits drive torque evenly across an open axle", () => {
    const out = distribute([10, 10, 10, 10]);
    const total = 300 * 3.55 * 0.9;
    expect(out[0]).toBeCloseTo(0, 9);
    expect(out[1]).toBeCloseTo(0, 9);
    expect(out[2]).toBeCloseTo(total / 2, 9);
    expect(out[3]).toBeCloseTo(total / 2, 9);
  });

  it("transfers torque away from the faster rear wheel and conserves the axle total", () => {
    const lsdRear: LsdSpec = { preload: 20, locking: 10, maxLock: 60 };
    const out = distribute([10, 10, 20, 10], { lsdRear });
    const total = 300 * 3.55 * 0.9;
    // Left rear is spinning 10 rad/s faster: locking torque moves torque to the right rear.
    expect(out[2]).toBeCloseTo(total / 2 - 60, 9);
    expect(out[3]).toBeCloseTo(total / 2 + 60, 9);
    expect(out[2]! + out[3]!).toBeCloseTo(total, 9);
    // No torque reaches the front axle on a RWD car.
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(0);
  });

  it("splits torque front/rear for AWD and sends torque to the slower axle via the centre coupling", () => {
    const lsdCenter: LsdSpec = { preload: 0, locking: 5, maxLock: 80 };
    const equalSpeeds = distribute([10, 10, 10, 10], { frontShare: 0.4, lsdCenter });
    const total = 300 * 3.55 * 0.9;
    expect(equalSpeeds[0]! + equalSpeeds[1]!).toBeCloseTo(total * 0.4, 9);
    expect(equalSpeeds[2]! + equalSpeeds[3]!).toBeCloseTo(total * 0.6, 9);

    // Front axle spinning faster than the rear: torque shifts rearward (capped at maxLock).
    const slippingFront = distribute([30, 30, 10, 10], { frontShare: 0.4, lsdCenter });
    expect(slippingFront[0]! + slippingFront[1]!).toBeCloseTo(total * 0.4 - 80, 9);
    expect(slippingFront[2]! + slippingFront[3]!).toBeCloseTo(total * 0.6 + 80, 9);
    const sum = slippingFront[0]! + slippingFront[1]! + slippingFront[2]! + slippingFront[3]!;
    expect(sum).toBeCloseTo(total, 9);
  });

  it("reverses torque sign in reverse and delivers nothing in neutral or with the clutch open", () => {
    const reverse = distribute([10, 10, 10, 10], { ratio: -3.4 });
    expect(reverse[2]!).toBeLessThan(0);
    expect(reverse[3]!).toBeLessThan(0);
    expect(reverse[2]! + reverse[3]!).toBeLessThan(0);

    const neutral = distribute([10, 10, 10, 10], { ratio: 0 });
    expect([...neutral]).toEqual([0, 0, 0, 0]);

    const clutchOpen = distribute([10, 10, 10, 10], { clutchTorque: 0 });
    expect([...clutchOpen]).toEqual([0, 0, 0, 0]);
  });
});

describe("automatic gearbox", () => {
  it("holds still at idle without creeping, then drives off with throttle", () => {
    const car = makeVehicle(SPEC);
    drive(car, 2);
    expect(Math.abs(car.speedKmh)).toBeLessThan(0.1);
    expect(car.gear).toBe(1);
    expect(car.rpm).toBeGreaterThan(700);
    expect(car.rpm).toBeLessThan(1100);
    drive(car, 1, { throttle: 0.4 });
    expect(car.speedKmh).toBeGreaterThan(5);
    expectFiniteVehicle(car);
  });

  it("upshifts through the gearbox under full throttle and keeps rpm at or below the limiter", () => {
    const car = makeVehicle(SPEC);
    const seen = new Set<number>();
    let maxRpm = 0;
    drive(car, 30, { throttle: 1 }, null, (c) => {
      seen.add(c.gear);
      maxRpm = Math.max(maxRpm, c.rpm);
    });
    expect([...seen].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(maxRpm).toBeLessThan(SPEC.engine.redlineRpm + 80);
    expect(car.gear).toBe(6);
    expect(car.recoveries).toBe(0);
  });

  it("engages reverse after holding the brake at rest, drives backwards, and exits with throttle", () => {
    const car = makeVehicle(SPEC);
    // At rest holding the brake: 0.5 s is not yet enough to select reverse.
    drive(car, 0.5, { brake: 1 });
    expect(car.gear).toBe(1);
    // Crossing the 0.9 s rest-hold threshold selects reverse even at zero speed.
    drive(car, 0.5, { brake: 1 });
    expect(car.gear).toBe(-1);
    expect(car.drivetrain.gearLabel).toBe("R");
    // In reverse S (brake input) is throttle.
    drive(car, 1.6, { brake: 1 });
    expect(car.u).toBeLessThan(-0.3);
    expect(car.speedKmh).toBeGreaterThan(1);
    // W exits reverse back to first and brakes the reverse motion.
    drive(car, 0.3, { throttle: 1 });
    expect(car.gear).toBe(1);
    expectFiniteVehicle(car);
  });

  it("does not select reverse while still rolling", () => {
    const car = makeVehicle(SPEC);
    drive(car, 3, { throttle: 1 });
    const speed = car.speedKmh;
    expect(speed).toBeGreaterThan(30);
    drive(car, 0.5, { brake: 0.7 });
    expect(car.gear).toBeGreaterThan(0);
  });

  it("downshifts when slowing and is back in first at low speed", () => {
    const car = makeVehicle(SPEC);
    drive(car, 12, { throttle: 1 });
    const startGear = car.gear;
    expect(startGear).toBeGreaterThanOrEqual(4);
    const gears = new Set<number>();
    drive(car, 7.5, { throttle: 0, brake: 0.5 }, null, (c) => gears.add(c.gear));
    for (let g = 1; g <= startGear; g++) expect(gears.has(g)).toBe(true);
    expect(car.gear).toBe(1);
    expect(car.speedKmh).toBeLessThan(45);
  });
});

describe("manual gearbox", () => {
  it("starts in neutral, shifts sequentially with the clutch auto-managed, and blocks reverse while moving", () => {
    const car = makeVehicle(SPEC, { mode: "manual" });
    expect(car.gear).toBe(0);
    expect(car.drivetrain.gearLabel).toBe("N");

    // Free-revving in neutral does not move the car.
    drive(car, 1, { throttle: 0.6 });
    expect(car.speedKmh).toBeLessThan(0.2);

    pulseShift(car, "up"); // N -> 1
    expect(car.gear).toBe(1);
    drive(car, 1.2, { throttle: 0.7 });
    expect(car.speedKmh).toBeGreaterThan(8);

    // Shift up to 2nd and 3rd while accelerating, clutch opens during the shift.
    pulseShift(car, "up");
    expect(car.gear).toBe(2);
    expect(car.drivetrain.shifting).toBe(true);
    drive(car, 0.5, { throttle: 0.7 });
    pulseShift(car, "up");
    expect(car.gear).toBe(3);
    drive(car, 1, { throttle: 0.5 });

    // Downshifts to 2 and 1 work, but 1 -> reverse is refused while moving.
    pulseShift(car, "down");
    expect(car.gear).toBe(2);
    drive(car, 0.5, { throttle: 0 });
    pulseShift(car, "down");
    expect(car.gear).toBe(1);
    drive(car, 0.3, { throttle: 0 });
    expect(car.speedKmh).toBeGreaterThan(5);
    pulseShift(car, "down");
    expect(car.gear).toBe(1);

    // Manual shifts are refused while the shift timer is running.
    pulseShift(car, "up");
    expect(car.gear).toBe(2);
    pulseShift(car, "up");
    expect(car.gear).toBe(2);
  });

  it("selects neutral then reverse from rest in manual mode", () => {
    const car = makeVehicle(SPEC, { mode: "manual" });
    drive(car, 0.5);
    pulseShift(car, "down"); // N -> R is allowed at rest
    expect(car.gear).toBe(-1);
    drive(car, 1.5, { throttle: 0.5 }); // throttle drives the wheels in manual reverse
    expect(car.u).toBeLessThan(-0.2);
    pulseShift(car, "up"); // R -> N
    expect(car.gear).toBe(0);
    expectFiniteVehicle(car);
  });

  it("keeps the clutch open in neutral and under full clutch pedal", () => {
    const car = makeVehicle(SPEC, { mode: "manual" });
    pulseShift(car, "up");
    expect(car.gear).toBe(1);
    drive(car, 0.5, { throttle: 0.8, clutchPedal: 1 });
    expect(car.speedKmh).toBeLessThan(1);
    expect(car.drivetrain.clutch).toBeLessThan(0.05);
    drive(car, 0.5, { throttle: 0.8, clutchPedal: 0 });
    expect(car.speedKmh).toBeGreaterThan(5);
  });

  it("supports a high-speed cruise in top gear and engine braking in gear", () => {
    const car = makeVehicle(SPEC, { mode: "manual" });
    setCruise(car, 70, 6);
    const startKmh = car.speedKmh;
    drive(car, 2, { throttle: 0 });
    expect(car.speedKmh).toBeLessThan(startKmh);
    expect(car.gear).toBe(6);
    expect(car.drivetrain.clutch).toBeGreaterThan(0.9);
  });
});

describe("drivetrain state reset", () => {
  it("reset restores idle, 1st gear (auto) or neutral (manual), and zero clutch", () => {
    const auto = new Drivetrain(SPEC);
    auto.omegaE = 600;
    auto.gear = 4;
    auto.clutch = 1;
    auto.reset("auto");
    expect(auto.gear).toBe(1);
    expect(auto.clutch).toBe(0);
    expect(auto.rpm).toBeCloseTo(SPEC.engine.idleRpm, 6);

    const manual = new Drivetrain(SPEC);
    manual.gear = 3;
    manual.clutch = 1;
    manual.reset("manual");
    expect(manual.gear).toBe(0);
    expect(manual.gearLabel).toBe("N");
    expect(manual.clutch).toBe(0);
  });
});
