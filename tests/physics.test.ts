import { describe, expect, it } from "vitest";
import { RAD_TO_DEG } from "../src/core/math";
import { TUNING } from "../src/config/tuning";
import { FIXED_STEP_SECONDS, type Vehicle } from "../src/physics/vehicle";
import {
  drive,
  expectFiniteVehicle,
  loadTestSpec,
  makeVehicle,
  setCruise,
  withLayout,
} from "./helpers";

const SPEC = loadTestSpec();
const REDLINE = SPEC.engine.redlineRpm;

function launchMetrics(vehicle: Vehicle, seconds: number): { t100: number; maxTcCut: number } {
  let t100 = -1;
  let maxTcCut = 0;
  drive(vehicle, seconds, { throttle: 1 }, null, (car) => {
    if (t100 < 0 && car.speedKmh >= 100) t100 = car.elapsed;
    maxTcCut = Math.max(maxTcCut, car.tractionCut);
  });
  return { t100, maxTcCut };
}

describe("acceleration and top speed", () => {
  it("launches cleanly: 0-100 km/h in a realistic window, TC active, no instability", () => {
    const car = makeVehicle(SPEC);
    const { t100, maxTcCut } = launchMetrics(car, 12);
    expect(t100).toBeGreaterThan(3.2);
    expect(t100).toBeLessThan(6.2);
    expect(car.speedKmh).toBeGreaterThan(160);
    expect(car.gear).toBeGreaterThanOrEqual(4);
    expect(car.rpm).toBeLessThanOrEqual(REDLINE + 80);
    expect(maxTcCut).toBeGreaterThan(0.02);
    expect(maxTcCut).toBeLessThanOrEqual(TUNING.assists.tc.maxCut);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });

  it("reaches 300 km/h and tops out above it in 6th, still finite and composed", () => {
    const car = makeVehicle(SPEC);
    let maxSpeed = 0;
    let t300 = -1;
    drive(car, 80, { throttle: 1 }, null, (c) => {
      maxSpeed = Math.max(maxSpeed, c.speedKmh);
      if (t300 < 0 && c.speedKmh >= 300) t300 = c.elapsed;
    });
    expect(t300).toBeGreaterThan(20);
    expect(t300).toBeLessThan(60);
    expect(maxSpeed).toBeGreaterThan(305);
    expect(maxSpeed).toBeLessThan(340);
    expect(car.gear).toBe(6);
    expect(car.rpm).toBeLessThanOrEqual(REDLINE + 120);
    expect(Math.abs(car.heading)).toBeLessThan(0.02);
    expect(Math.abs(car.pitch)).toBeLessThan(0.02);
    expect(Math.abs(car.roll)).toBeLessThan(0.01);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });
});

describe("braking", () => {
  function brakeRun(abs: boolean) {
    const car = makeVehicle(SPEC, { assists: { abs, tc: false, esc: false } });
    drive(car, 12, { throttle: 1 });
    const brakeStart = car.elapsed;
    const startX = car.x;
    const startZ = car.z;
    const startKmh = car.speedKmh;
    let lockedSteps = 0;
    let firstLockTime = Infinity;
    let minAbsGain = 1;
    let maxYaw = 0;
    let stopTime = -1;
    let stopDistance = -1;
    let stopHeading = 0;
    let stopYaw = 0;
    let stoppedLockedSteps = 0;
    let holdSpeedAfterStop = 0;
    let sawFast = false;
    drive(car, 6, { throttle: 0, brake: 1 }, null, (c) => {
      let lockedThisStep = false;
      for (const w of c.wheels) {
        if (w.isFront) minAbsGain = Math.min(minAbsGain, w.absGain);
        if (Math.abs(w.omega) < 0.5 && c.speed > 5) lockedThisStep = true;
      }
      if (lockedThisStep) {
        lockedSteps++;
        if (firstLockTime === Infinity) firstLockTime = c.elapsed - brakeStart;
      }
      maxYaw = Math.max(maxYaw, Math.abs(c.yawRate));
      if (c.speedKmh > 5) sawFast = true;
      if (stopTime < 0) {
        if (sawFast && c.speedKmh < 0.3) {
          stopTime = c.elapsed - brakeStart;
          stopDistance = Math.hypot(c.x - startX, c.z - startZ);
          stopHeading = c.heading;
          stopYaw = c.yawRate;
        }
      } else if (c.elapsed - brakeStart - stopTime <= 0.75) {
        holdSpeedAfterStop = Math.max(holdSpeedAfterStop, c.speedKmh);
        if (lockedThisStep) stoppedLockedSteps++;
      }
    });
    return {
      car,
      startKmh,
      stopTime,
      stopDistance,
      stopHeading,
      stopYaw,
      holdSpeedAfterStop,
      stoppedLockedSteps,
      lockedSteps,
      firstLockTime,
      minAbsGain,
      maxYaw,
    };
  }

  it("stops hard and straight from ~180 km/h with ABS, no wheel lock and no spin", () => {
    const run = brakeRun(true);
    expect(run.startKmh).toBeGreaterThan(170);
    expect(run.stopTime).toBeGreaterThan(3.2);
    expect(run.stopTime).toBeLessThan(5.0);
    expect(run.stopDistance).toBeGreaterThan(95);
    expect(run.stopDistance).toBeLessThan(125);
    // Holds still under the brake until the reverse-hold timer expires (0.9 s), then
    // keeping the brake held at rest deliberately selects reverse and backs up.
    expect(run.holdSpeedAfterStop).toBeLessThan(0.5);
    expect(run.car.gear).toBe(-1);
    expect(run.car.u).toBeLessThan(-0.3);
    expect(run.car.speedKmh).toBeGreaterThan(2);
    expect(run.lockedSteps).toBe(0);
    expect(run.stoppedLockedSteps).toBe(0);
    expect(run.firstLockTime).toBe(Infinity);
    // ABS modulates brake pressure deeply at full pedal rather than just ticking.
    expect(run.minAbsGain).toBeLessThan(0.8);
    expect(Math.abs(run.stopHeading)).toBeLessThan(0.03);
    expect(Math.abs(run.stopYaw)).toBeLessThan(0.02);
    expect(run.maxYaw).toBeLessThan(0.2);
    expect(Math.abs(run.car.pitch)).toBeLessThan(TUNING.chassis.maxPitchRad);
    expect(run.car.recoveries).toBe(0);
    expectFiniteVehicle(run.car);
  });

  it("locks the fronts early without ABS, proving the ABS toggle changes the dynamics", () => {
    const absOn = brakeRun(true);
    const absOff = brakeRun(false);
    expect(absOff.lockedSteps).toBeGreaterThan(100);
    expect(absOff.firstLockTime).toBeLessThan(1.2);
    expect(absOn.lockedSteps).toBe(0);
    expect(absOn.firstLockTime).toBe(Infinity);
    expect(absOff.minAbsGain).toBe(1);
    expect(absOff.stopDistance).toBeGreaterThan(absOn.stopDistance);
    expect(absOff.holdSpeedAfterStop).toBeLessThan(0.5);
    expectFiniteVehicle(absOff.car);
  });
});

describe("high-speed stability", () => {
  it("holds a 300 km/h cruise straight and level for 30 s", () => {
    const car = makeVehicle(SPEC);
    setCruise(car, 300 / 3.6, 6);
    let maxLat = 0;
    drive(car, 30, { throttle: 1 }, null, (c) => {
      maxLat = Math.max(maxLat, Math.abs(c.v));
      expect(Number.isFinite(c.speedKmh)).toBe(true);
    });
    expect(car.speedKmh).toBeGreaterThan(300);
    expect(Math.abs(car.heading)).toBeLessThan(0.02);
    expect(maxLat).toBeLessThan(0.2);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });

  it("limits steering lock and remains stable under full high-speed steering input", () => {
    const low = makeVehicle(SPEC);
    drive(low, 0.8, { steer: 1 });
    const lowAngleDeg = low.steering.angle * RAD_TO_DEG;
    expect(lowAngleDeg).toBeGreaterThan(25);
    expect(lowAngleDeg).toBeLessThanOrEqual(TUNING.physics.maxSteerVisualDeg);

    const car = makeVehicle(SPEC);
    setCruise(car, 300 / 3.6, 6);
    let maxYaw = 0;
    let maxBeta = 0;
    drive(car, 1.2, { throttle: 1, steer: 1 }, null, (c) => {
      maxYaw = Math.max(maxYaw, Math.abs(c.yawRate));
      maxBeta = Math.max(maxBeta, Math.abs(c.sideslipAngle));
    });
    const steerDeg = car.steering.angle * RAD_TO_DEG;
    expect(steerDeg).toBeGreaterThan(0.05);
    expect(steerDeg).toBeLessThan(2.0);
    expect(maxYaw).toBeLessThan(0.35);
    expect(maxBeta).toBeLessThan(0.1);
    expect(car.speedKmh).toBeGreaterThan(285);

    drive(car, 3, { throttle: 1, steer: 0 });
    expect(Math.abs(car.yawRate)).toBeLessThan(0.03);
    expect(Math.abs(car.sideslipAngle)).toBeLessThan(0.02);
    expect(car.speedKmh).toBeGreaterThan(290);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });
});

describe("drivetrain layouts", () => {
  it("AWD out-launches RWD, which out-launches FWD, with the expected driven wheels", () => {
    const times: Record<string, number> = {};
    for (const layout of ["FWD", "RWD", "AWD"] as const) {
      const spec = withLayout(SPEC, layout);
      const car = makeVehicle(spec);
      const frontDriven = car.wheels.filter((w) => w.isFront && w.driven).length;
      const rearDriven = car.wheels.filter((w) => !w.isFront && w.driven).length;
      if (layout === "FWD") {
        expect(frontDriven).toBe(2);
        expect(rearDriven).toBe(0);
      } else if (layout === "RWD") {
        expect(frontDriven).toBe(0);
        expect(rearDriven).toBe(2);
      } else {
        expect(frontDriven).toBe(2);
        expect(rearDriven).toBe(2);
      }
      const { t100 } = launchMetrics(car, 8);
      expect(t100).toBeGreaterThan(3.2);
      expect(t100).toBeLessThan(7.0);
      expect(car.recoveries).toBe(0);
      expectFiniteVehicle(car);
      times[layout] = t100;
    }
    expect(times.AWD!).toBeLessThan(times.RWD!);
    expect(times.RWD!).toBeLessThan(times.FWD!);
    // Layout changes must be meaningful, not noise.
    expect(times.FWD! - times.AWD!).toBeGreaterThan(0.4);
  });
});

describe("driver assists", () => {
  it("traction control cuts wheelspin on launch and is fully disabled when switched off", () => {
    const on = makeVehicle(SPEC, { assists: { tc: true, esc: false } });
    let onSlipSum = 0;
    let onSlipSamples = 0;
    let onCut = 0;
    drive(on, 12, { throttle: 1 }, null, (c) => {
      onCut = Math.max(onCut, c.tractionCut);
      for (const w of c.wheels) {
        if (w.driven && c.speedKmh < 100) {
          onSlipSum += Math.abs(w.slipRatio);
          onSlipSamples++;
        }
      }
    });

    const off = makeVehicle(SPEC, { assists: { tc: false, esc: false } });
    let offSlipSum = 0;
    let offSlipSamples = 0;
    let offCut = 0;
    drive(off, 12, { throttle: 1 }, null, (c) => {
      offCut = Math.max(offCut, c.tractionCut);
      for (const w of c.wheels) {
        if (w.driven && c.speedKmh < 100) {
          offSlipSum += Math.abs(w.slipRatio);
          offSlipSamples++;
        }
      }
    });

    const onMeanSlip = onSlipSum / onSlipSamples;
    const offMeanSlip = offSlipSum / offSlipSamples;
    expect(onSlipSamples).toBeGreaterThan(100);
    expect(offSlipSamples).toBeGreaterThan(100);
    expect(onCut).toBeGreaterThan(0.1);
    expect(onCut).toBeLessThanOrEqual(TUNING.assists.tc.maxCut);
    expect(offCut).toBe(0);
    // TC roughly halves the average driven-wheel slip during the 0-100 km/h launch.
    expect(onMeanSlip).toBeGreaterThan(0.05);
    expect(onMeanSlip).toBeLessThan(offMeanSlip * 0.75);
    // The two launches are measurably different by 3 s, not just numerically identical.
    expect(Math.abs(on.speedKmh - off.speedKmh) + Math.abs(on.x - off.x)).toBeGreaterThan(0.5);
    expectFiniteVehicle(on);
    expectFiniteVehicle(off);
  });

  it("stability control brakes and cuts torque during oversteer, and does nothing when off", () => {
    const results: Record<string, { maxCut: number; maxEscBrake: number; finalYaw: number }> = {};
    for (const esc of [false, true]) {
      const car = makeVehicle(SPEC, { assists: { esc, tc: false, abs: false } });
      setCruise(car, 30, 3);
      car.v = 4;
      car.yawRate = 0.7;
      let maxCut = 0;
      let maxEscBrake = 0;
      drive(car, 1.5, { throttle: 1, steer: 0 }, null, (c) => {
        maxCut = Math.max(maxCut, c.stabilityCut);
        for (const w of c.wheels) maxEscBrake = Math.max(maxEscBrake, w.escBrake);
      });
      results[esc ? "on" : "off"] = {
        maxCut,
        maxEscBrake,
        finalYaw: Math.abs(car.yawRate),
      };
      expectFiniteVehicle(car);
    }
    expect(results.on!.maxCut).toBeGreaterThan(0.1);
    expect(results.on!.maxEscBrake).toBeGreaterThan(200);
    expect(results.off!.maxCut).toBe(0);
    expect(results.off!.maxEscBrake).toBe(0);
    expect(results.on!.finalYaw).toBeLessThan(results.off!.finalYaw);
  });

  it("toggling assists through setAssist clears their interventions", () => {
    const car = makeVehicle(SPEC);
    drive(car, 1.5, { throttle: 1 });
    expect(car.tractionCut).toBeGreaterThan(0);
    car.setAssist("tc", false);
    expect(car.tractionCut).toBe(0);
    expect(car.assists.tc).toBe(false);
    expect(FIXED_STEP_SECONDS).toBeCloseTo(1 / 240, 12);
  });
});
