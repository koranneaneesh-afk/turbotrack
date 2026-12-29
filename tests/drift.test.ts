import { describe, expect, it } from "vitest";
import { TUNING } from "../src/config/tuning";
import { RAD_TO_DEG, degToRad } from "../src/core/math";
import { InputManager } from "../src/input/inputManager";
import { RenderPose } from "../src/physics/types";
import { ChaseCameraRig } from "../src/render/cameraRig";
import { drive, expectFiniteVehicle, loadTestSpec, makeVehicle, setCruise } from "./helpers";

const SPEC = loadTestSpec();

describe("keyboard steering feel", () => {
  function makeInput(): {
    input: InputManager;
    press: (code: string) => void;
    release: (code: string) => void;
  } {
    const handlers = new Map<string, (event: unknown) => void>();
    const target = {
      addEventListener: (type: string, fn: (event: unknown) => void) => handlers.set(type, fn),
      removeEventListener: () => undefined,
    };
    const input = new InputManager();
    input.attach(target as unknown as Window);
    return {
      input,
      press: (code) => handlers.get("keydown")?.({ code, repeat: false, preventDefault() {} }),
      release: (code) => handlers.get("keyup")?.({ code }),
    };
  }

  it("ramps slower at highway speed, faster in drift mode, and still returns quickly", () => {
    const { input, press, release } = makeInput();

    press("KeyA");
    const low1 = input.poll(0.05, 0, 0).steer;
    const low2 = input.poll(0.05, 0, 0).steer;
    expect(low1).toBeCloseTo(0.5, 5);
    expect(low2).toBeCloseTo(1, 5);
    input.clearKeys();

    press("KeyA");
    const high1 = input.poll(0.05, 50, 0).steer;
    const high2 = input.poll(0.05, 50, 0).steer;
    expect(high1).toBeGreaterThan(0.25);
    expect(high1).toBeLessThan(0.4);
    expect(high2).toBeCloseTo(high1 * 2, 5);
    input.clearKeys();

    press("KeyA");
    const drift1 = input.poll(0.05, 50, 1).steer;
    expect(drift1).toBeCloseTo(0.6, 5);
    expect(drift1).toBeGreaterThan(high1 * 1.5);
    input.clearKeys();

    // Releasing at highway speed still centres at the full return rate.
    press("KeyA");
    input.poll(0.05, 50, 0);
    release("KeyA");
    expect(input.poll(0.05, 50, 0).steer).toBe(0);
  });

  it("flicks to opposite lock through centre quickly even at speed", () => {
    const { input, press, release } = makeInput();
    press("KeyA");
    for (let i = 0; i < 4; i++) input.poll(0.05, 50, 0);
    expect(input.poll(0.05, 50, 0).steer).toBe(1);
    release("KeyA");
    press("KeyD");
    // Reversing uses the return rate (10/s): +1 -> +0.5 -> 0 -> -0.5 in 0.15 s.
    expect(input.poll(0.05, 50, 0).steer).toBeCloseTo(0.5, 5);
    expect(input.poll(0.05, 50, 0).steer).toBeCloseTo(0, 5);
    expect(input.poll(0.05, 50, 0).steer).toBeLessThan(-0.2);
  });
});

describe("handbrake drift", () => {
  it("locks the rear wheels and starts a drift even with ABS, TC and ESC all on", () => {
    const car = makeVehicle(SPEC);
    setCruise(car, 25, 3);
    const start = car.elapsed;
    let maxBeta = 0;
    let maxYaw = 0;
    let maxTractionCut = 0;
    let maxEscCut = 0;
    let maxEscBrake = 0;
    let sawDrifting = false;
    let sawRearLock = false;
    let wheelDegAtSpeed = 0;
    drive(car, 0.4, { throttle: 1, steer: 1, handbrake: 1 }, null, (c) => {
      maxBeta = Math.max(maxBeta, Math.abs(c.sideslipAngle) * RAD_TO_DEG);
      maxYaw = Math.max(maxYaw, Math.abs(c.yawRate));
      maxTractionCut = Math.max(maxTractionCut, c.tractionCut);
      maxEscCut = Math.max(maxEscCut, c.stabilityCut);
      for (const w of c.wheels) {
        maxEscBrake = Math.max(maxEscBrake, w.escBrake);
        if (!w.isFront && w.slipRatio < -0.8) sawRearLock = true;
      }
      if (c.drifting) sawDrifting = true;
      if (c.elapsed - start > 0.25) wheelDegAtSpeed = Math.max(wheelDegAtSpeed, Math.abs(c.steering.angle) * RAD_TO_DEG);
    });

    expect(sawRearLock).toBe(true);
    expect(sawDrifting).toBe(true);
    expect(maxBeta).toBeGreaterThan(3);
    expect(maxYaw).toBeGreaterThan(0.5);
    // Drift mode lets the driver hold the slide instead of fighting TC and ESC.
    expect(maxTractionCut).toBeLessThan(0.02);
    expect(maxEscCut).toBeLessThan(0.01);
    expect(maxEscBrake).toBeLessThan(20);
    // The lock opens up from the ~3 degree grip angle to a proper drift angle.
    const gripLockDeg = car.steering.maxAngleAt(25) * RAD_TO_DEG;
    const driftLockDeg = car.steering.driftMaxAngleAt(25) * RAD_TO_DEG;
    expect(gripLockDeg).toBeLessThan(5);
    expect(driftLockDeg).toBeGreaterThan(gripLockDeg * 4);
    expect(driftLockDeg).toBeLessThanOrEqual(TUNING.drift.steeringLockDeg + 1e-6);
    expect(wheelDegAtSpeed).toBeGreaterThan(gripLockDeg * 4);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });

  it("flicking the handbrake turns the car and then self-centres with the steering released", () => {
    const car = makeVehicle(SPEC);
    setCruise(car, 25, 3);
    const start = car.elapsed;
    let maxBeta = 0;
    let maxYaw = 0;
    drive(car, 0.35, { throttle: 1, steer: 1, handbrake: 1 }, null, (c) => {
      maxBeta = Math.max(maxBeta, Math.abs(c.sideslipAngle) * RAD_TO_DEG);
    });
    let settledAt = -1;
    drive(car, 3.5, { throttle: 1, steer: 0, handbrake: 0 }, null, (c) => {
      const beta = Math.abs(c.sideslipAngle) * RAD_TO_DEG;
      maxBeta = Math.max(maxBeta, beta);
      maxYaw = Math.max(maxYaw, Math.abs(c.yawRate));
      if (settledAt < 0 && c.elapsed - start > 0.8 && beta < 0.5 && Math.abs(c.yawRate) < 0.02) {
        settledAt = c.elapsed - start;
      }
    });

    expect(maxBeta).toBeGreaterThan(12);
    expect(maxBeta).toBeLessThan(35);
    expect(maxYaw).toBeGreaterThan(0.6);
    expect(settledAt).toBeGreaterThan(0.8);
    expect(settledAt).toBeLessThan(2.8);
    expect(Math.abs(car.sideslipAngle) * RAD_TO_DEG).toBeLessThan(0.5);
    expect(Math.abs(car.yawRate)).toBeLessThan(0.02);
    expect(Math.abs(car.heading) * RAD_TO_DEG).toBeGreaterThan(5);
    // A drift should not scrub all the speed, and the gearbox must not panic-shift into reverse.
    expect(car.speedKmh).toBeGreaterThan(110);
    expect(car.gear).toBeGreaterThanOrEqual(3);
    expect(car.drifting).toBe(false);
    expect(car.steering.driftBlend).toBe(0);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });

  it("can be caught with opposite lock without spinning out", () => {
    const car = makeVehicle(SPEC);
    setCruise(car, 25, 3);
    const start = car.elapsed;
    drive(car, 0.3, { throttle: 1, steer: 1, handbrake: 1 });
    drive(car, 0.15, { throttle: 1, steer: 0, handbrake: 1 });
    drive(car, 0.45, { throttle: 1, steer: -1, handbrake: 0 });
    const betaAtRelease = car.sideslipAngle * RAD_TO_DEG;
    let peakReverseBeta = 0;
    let maxYaw = 0;
    let settledAt = -1;
    drive(car, 3, { throttle: 1, steer: 0, handbrake: 0 }, null, (c) => {
      const beta = c.sideslipAngle * RAD_TO_DEG;
      peakReverseBeta = Math.max(peakReverseBeta, beta);
      maxYaw = Math.max(maxYaw, Math.abs(c.yawRate));
      if (settledAt < 0 && c.elapsed - start > 1.0 && Math.abs(beta) < 0.5 && Math.abs(c.yawRate) < 0.02) {
        settledAt = c.elapsed - start;
      }
    });

    expect(betaAtRelease).toBeLessThan(-4);
    expect(peakReverseBeta).toBeGreaterThan(5);
    expect(peakReverseBeta).toBeLessThan(30);
    expect(maxYaw).toBeLessThan(2);
    expect(settledAt).toBeGreaterThan(0);
    expect(settledAt).toBeLessThan(3.2);
    expect(Math.abs(car.sideslipAngle) * RAD_TO_DEG).toBeLessThan(0.5);
    expect(Math.abs(car.yawRate)).toBeLessThan(0.02);
    expect(car.speedKmh).toBeGreaterThan(100);
    expect(car.drifting).toBe(false);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });

  it("opens a smaller, capped drift lock at 160 km/h and still recovers cleanly", () => {
    const car = makeVehicle(SPEC);
    setCruise(car, 44, 4);
    const start = car.elapsed;
    let maxBeta = 0;
    let maxYaw = 0;
    let maxWheelDeg = 0;
    drive(car, 0.3, { throttle: 1, steer: 1, handbrake: 1 }, null, (c) => {
      maxBeta = Math.max(maxBeta, Math.abs(c.sideslipAngle) * RAD_TO_DEG);
      maxWheelDeg = Math.max(maxWheelDeg, Math.abs(c.steering.angle) * RAD_TO_DEG);
    });
    let settledAt = -1;
    drive(car, 3.5, { throttle: 1, steer: 0, handbrake: 0 }, null, (c) => {
      const beta = Math.abs(c.sideslipAngle) * RAD_TO_DEG;
      maxBeta = Math.max(maxBeta, beta);
      maxYaw = Math.max(maxYaw, Math.abs(c.yawRate));
      if (settledAt < 0 && c.elapsed - start > 1.0 && beta < 0.5 && Math.abs(c.yawRate) < 0.02) {
        settledAt = c.elapsed - start;
      }
    });

    const gripLockDeg = car.steering.maxAngleAt(44) * RAD_TO_DEG;
    const driftLockDeg = car.steering.driftMaxAngleAt(44) * RAD_TO_DEG;
    expect(gripLockDeg).toBeLessThan(1.5);
    expect(driftLockDeg).toBeGreaterThan(8);
    expect(driftLockDeg).toBeLessThan(TUNING.drift.steeringLockDeg);
    expect(maxWheelDeg).toBeGreaterThan(gripLockDeg * 4);
    expect(maxWheelDeg).toBeLessThan(driftLockDeg + 2);
    expect(maxBeta).toBeGreaterThan(12);
    expect(maxBeta).toBeLessThan(30);
    expect(maxYaw).toBeLessThan(1.5);
    expect(settledAt).toBeGreaterThan(0);
    expect(settledAt).toBeLessThan(3.5);
    expect(car.speedKmh).toBeGreaterThan(160);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });

  it("ABS still regulates the foot brake while the handbrake locks the rear wheels", () => {
    const car = makeVehicle(SPEC);
    setCruise(car, 30, 4);
    let minFrontAbsGain = 1;
    let rearLocked = false;
    drive(car, 0.4, { brake: 1, handbrake: 1 }, null, (c) => {
      for (const w of c.wheels) {
        if (w.isFront) minFrontAbsGain = Math.min(minFrontAbsGain, w.absGain);
        else if (w.slipRatio < -0.8) rearLocked = true;
      }
    });
    expect(minFrontAbsGain).toBeLessThan(0.9);
    expect(rearLocked).toBe(true);
    expect(Math.abs(car.yawRate)).toBeLessThan(0.05);
    expect(car.recoveries).toBe(0);
    expectFiniteVehicle(car);
  });

  it("re-arms the grip steering lock and drift assist once the car is straight", () => {
    const car = makeVehicle(SPEC);
    setCruise(car, 25, 3);
    drive(car, 0.35, { throttle: 1, steer: 1, handbrake: 1 });
    drive(car, 3.5, { throttle: 1, steer: 0, handbrake: 0 });
    expect(car.drifting).toBe(false);
    expect(car.steering.driftBlend).toBe(0);
    const speed = Math.abs(car.u);
    expect(car.steering.currentMaxAngle(speed)).toBeCloseTo(car.steering.maxAngleAt(speed), 6);
    // The drift lock is still available for the next slide, just not applied while gripping.
    expect(car.steering.driftMaxAngleAt(speed)).toBeGreaterThan(car.steering.maxAngleAt(speed));
  });
});

describe("drift chase camera", () => {
  it("swings part-way toward the travel direction in a slide and settles behind the car afterwards", () => {
    const rig = new ChaseCameraRig();
    const pose = new RenderPose();
    pose.x = 0;
    pose.y = 0;
    pose.z = 0;
    pose.heading = 0;
    rig.snap(pose);
    expect(Math.abs(rig.camera.position.x)).toBeLessThan(1e-6);

    let time = 0;
    for (let i = 0; i < 180; i++) {
      time += 1 / 60;
      rig.update(pose, 25, 1 / 60, time, degToRad(-20));
    }
    // Sliding with the velocity to the right of the heading swings the camera to the car's left,
    // so the car visibly points into the corner.
    const expectedX = Math.sin(degToRad(20) * TUNING.camera.driftFollow) * TUNING.camera.chaseDistance;
    expect(rig.camera.position.x).toBeCloseTo(expectedX, 1);
    expect(rig.camera.position.x).toBeGreaterThan(0.6);
    expect(rig.camera.position.x).toBeLessThan(expectedX + 0.05);

    for (let i = 0; i < 300; i++) {
      time += 1 / 60;
      rig.update(pose, 25, 1 / 60, time, 0);
    }
    expect(Math.abs(rig.camera.position.x)).toBeLessThan(0.05);
    expect(rig.camera.position.z).toBeLessThan(-TUNING.camera.chaseDistance + 0.05);
  });
});
