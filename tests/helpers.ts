import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseCarsFile, cloneCarSpec } from "../src/vehicles/catalog";
import type { CarSpec, DriveLayout } from "../src/vehicles/types";
import type { VehicleSetup, AssistToggles, DriveMode } from "../src/physics/types";
import { Vehicle, FIXED_STEP_SECONDS } from "../src/physics/vehicle";
import type { CollisionWorld } from "../src/physics/collision";

const CARS_PATH = fileURLToPath(new URL("../public/assets/cars.json", import.meta.url));

let cachedSpec: CarSpec | null = null;

export function loadTestSpec(id = "kestrel-vanta-r"): CarSpec {
  if (!cachedSpec) {
    const raw = JSON.parse(readFileSync(CARS_PATH, "utf8")) as unknown;
    const parsed = parseCarsFile(raw);
    cachedSpec = parsed.cars.find((car) => car.id === id) ?? parsed.cars[0]!;
  }
  return cachedSpec;
}

export interface TestDriveInput {
  throttle?: number;
  brake?: number;
  steer?: number;
  clutchPedal?: number;
  handbrake?: number;
  shiftUp?: boolean;
  shiftDown?: boolean;
}

export interface VehicleOptions {
  mode?: DriveMode;
  assists?: Partial<AssistToggles>;
  setup?: Partial<VehicleSetup>;
}

export function makeVehicle(spec: CarSpec = loadTestSpec(), options: VehicleOptions = {}): Vehicle {
  return new Vehicle(spec, options);
}

export function applyInput(vehicle: Vehicle, input: TestDriveInput): void {
  if (input.throttle !== undefined) vehicle.controls.throttle = input.throttle;
  if (input.brake !== undefined) vehicle.controls.brake = input.brake;
  if (input.steer !== undefined) vehicle.controls.steer = input.steer;
  if (input.clutchPedal !== undefined) vehicle.controls.clutchPedal = input.clutchPedal;
  if (input.handbrake !== undefined) vehicle.controls.handbrake = input.handbrake;
  if (input.shiftUp !== undefined) vehicle.controls.shiftUp = input.shiftUp;
  if (input.shiftDown !== undefined) vehicle.controls.shiftDown = input.shiftDown;
}

export function drive(
  vehicle: Vehicle,
  seconds: number,
  input: TestDriveInput = {},
  world: CollisionWorld | null = null,
  onStep?: (vehicle: Vehicle, step: number) => void,
): number {
  applyInput(vehicle, input);
  const steps = Math.round(seconds / FIXED_STEP_SECONDS);
  for (let i = 0; i < steps; i++) {
    vehicle.step(FIXED_STEP_SECONDS, world);
    onStep?.(vehicle, i);
  }
  return steps;
}

export function pulseShift(vehicle: Vehicle, direction: "up" | "down", world: CollisionWorld | null = null): void {
  if (direction === "up") {
    vehicle.controls.shiftUp = true;
    vehicle.controls.shiftDown = false;
  } else {
    vehicle.controls.shiftDown = true;
    vehicle.controls.shiftUp = false;
  }
  vehicle.step(FIXED_STEP_SECONDS, world);
  vehicle.controls.shiftUp = false;
  vehicle.controls.shiftDown = false;
  vehicle.step(FIXED_STEP_SECONDS, world);
}

/** Put the car at a steady speed in a chosen gear (useful for high-speed tests). */
export function setCruise(vehicle: Vehicle, speedMps: number, gear: number): void {
  const spec = vehicle.spec;
  const ratio = gear === -1 ? -spec.driveline.reverseRatio : (spec.driveline.gearRatios[gear - 1] ?? 0);
  const finalDrive = spec.driveline.finalDrive * vehicle.setup.finalDrive;
  vehicle.u = speedMps;
  vehicle.v = 0;
  vehicle.yawRate = 0;
  vehicle.drivetrain.gear = gear;
  vehicle.drivetrain.omegaE = Math.max(
    vehicle.drivetrain.idleOmega,
    Math.abs((speedMps / spec.wheelRadius) * ratio * finalDrive),
  );
  vehicle.drivetrain.clutch = 1;
  vehicle.drivetrain.shiftTimer = 0;
  vehicle.drivetrain.shiftCooldown = 0;
  for (const wheel of vehicle.wheels) {
    wheel.omega = speedMps / spec.wheelRadius;
    wheel.lastSlipRatio = 0;
  }
  vehicle.syncPoses();
}

/** Build a drivable variant of a car with a different drivetrain layout. */
export function withLayout(base: CarSpec, layout: DriveLayout): CarSpec {
  const spec = cloneCarSpec(base);
  if (layout === "FWD") {
    return {
      ...spec,
      layout,
      weightDistributionFront: 0.62,
      rollInertia: 560,
      driveline: {
        ...spec.driveline,
        frontTorqueShare: 1,
        lsdFront: { preload: 40, locking: 16, maxLock: 400 },
        lsdRear: { preload: 0, locking: 0, maxLock: 0 },
        lsdCenter: { preload: 0, locking: 0, maxLock: 0 },
      },
    };
  }
  if (layout === "AWD") {
    return {
      ...spec,
      layout,
      weightDistributionFront: 0.55,
      driveline: {
        ...spec.driveline,
        frontTorqueShare: 0.42,
        lsdCenter: { preload: 80, locking: 30, maxLock: 900 },
      },
      tires: { ...spec.tires, rearGripMultiplier: 1.0 },
    };
  }
  return { ...spec, layout: "RWD", driveline: { ...spec.driveline, frontTorqueShare: 0 } };
}

export function expectFiniteVehicle(vehicle: Vehicle): void {
  const values = [
    vehicle.x,
    vehicle.z,
    vehicle.u,
    vehicle.v,
    vehicle.yawRate,
    vehicle.heave,
    vehicle.pitch,
    vehicle.roll,
    vehicle.drivetrain.omegaE,
    ...vehicle.wheels.flatMap((w) => [w.omega, w.fz, w.fx, w.fy, w.slipRatio, w.slipAngle]),
  ];
  for (const value of values) {
    if (!Number.isFinite(value)) throw new Error(`Non-finite vehicle state: ${String(value)}`);
  }
}
