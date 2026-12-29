import { CAR_CLASSES, DRIVE_LAYOUTS, type CarClass, type CarSpec, type CarsFile, type CurvePoint, type DriveLayout, type LsdSpec } from "./types";

type RawRecord = Record<string, unknown>;

function fail(path: string, message: string): never {
  throw new Error(`Invalid cars.json at ${path}: ${message}`);
}

function asRecord(value: unknown, path: string): RawRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "expected object");
  return value as RawRecord;
}

function asArray(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) fail(path, "expected array");
  return value;
}

function asNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(path, "expected finite number");
  return value;
}

function asPositive(value: unknown, path: string): number {
  const n = asNumber(value, path);
  if (n <= 0) fail(path, "expected number > 0");
  return n;
}

function asNonNegative(value: unknown, path: string): number {
  const n = asNumber(value, path);
  if (n < 0) fail(path, "expected number >= 0");
  return n;
}

function asString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0) fail(path, "expected non-empty string");
  return value;
}

function asEnum<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    fail(path, `expected one of ${allowed.join(", ")}`);
  }
  return value as T;
}

function parseLsd(value: unknown, path: string): LsdSpec {
  const r = asRecord(value, path);
  return {
    preload: asNonNegative(r.preload, `${path}.preload`),
    locking: asNonNegative(r.locking, `${path}.locking`),
    maxLock: asNonNegative(r.maxLock, `${path}.maxLock`),
  };
}

function parseTorqueCurve(value: unknown, path: string): readonly CurvePoint[] {
  const rows = asArray(value, path);
  if (rows.length < 2) fail(path, "expected at least two [rpm, torque] points");
  const points: CurvePoint[] = [];
  let previousRpm = -Infinity;
  for (let i = 0; i < rows.length; i++) {
    const row = asArray(rows[i], `${path}[${i}]`);
    if (row.length !== 2) fail(`${path}[${i}]`, "expected [rpm, torqueNm]");
    const rpm = asPositive(row[0], `${path}[${i}][0]`);
    const torque = asNumber(row[1], `${path}[${i}][1]`);
    if (rpm <= previousRpm) fail(`${path}[${i}][0]`, "rpm values must strictly increase");
    if (torque < 0) fail(`${path}[${i}][1]`, "torque must be >= 0");
    previousRpm = rpm;
    points.push([rpm, torque]);
  }
  return points;
}

export function validateCarSpec(raw: unknown, index = 0): CarSpec {
  const path = `cars[${index}]`;
  const r = asRecord(raw, path);
  const id = asString(r.id, `${path}.id`);
  const layout = asEnum<DriveLayout>(r.layout, DRIVE_LAYOUTS, `${path}.layout`);
  const carClass = asEnum<CarClass>(r.class, CAR_CLASSES, `${path}.class`);
  const glbRaw = r.glb;
  if (glbRaw !== null && glbRaw !== undefined && typeof glbRaw !== "string") {
    fail(`${path}.glb`, "expected string or null");
  }
  const glb = typeof glbRaw === "string" && glbRaw.length > 0 ? glbRaw : null;

  const engineRaw = asRecord(r.engine, `${path}.engine`);
  const drivelineRaw = asRecord(r.driveline, `${path}.driveline`);
  const suspensionRaw = asRecord(r.suspension, `${path}.suspension`);
  const brakesRaw = asRecord(r.brakes, `${path}.brakes`);
  const tiresRaw = asRecord(r.tires, `${path}.tires`);
  const aeroRaw = asRecord(r.aero, `${path}.aero`);
  const visualRaw = asRecord(r.visual, `${path}.visual`);
  const statsRaw = asRecord(r.stats, `${path}.stats`);

  const idleRpm = asPositive(engineRaw.idleRpm, `${path}.engine.idleRpm`);
  const redlineRpm = asPositive(engineRaw.redlineRpm, `${path}.engine.redlineRpm`);
  const shiftUpRpm = asPositive(engineRaw.shiftUpRpm, `${path}.engine.shiftUpRpm`);
  const shiftDownRpm = asPositive(engineRaw.shiftDownRpm, `${path}.engine.shiftDownRpm`);
  if (shiftDownRpm >= shiftUpRpm || shiftUpRpm > redlineRpm || idleRpm >= shiftDownRpm) {
    fail(`${path}.engine`, "expected idle < shiftDown < shiftUp <= redline");
  }

  const gearRatios = asArray(drivelineRaw.gearRatios, `${path}.driveline.gearRatios`).map((g, i) =>
    asPositive(g, `${path}.driveline.gearRatios[${i}]`),
  );
  if (gearRatios.length < 2) fail(`${path}.driveline.gearRatios`, "expected at least two forward gears");

  const frontShare = asNumber(drivelineRaw.frontTorqueShare, `${path}.driveline.frontTorqueShare`);
  if (layout === "FWD" && Math.abs(frontShare - 1) > 1e-6) fail(`${path}.driveline.frontTorqueShare`, "FWD must be 1");
  if (layout === "RWD" && Math.abs(frontShare) > 1e-6) fail(`${path}.driveline.frontTorqueShare`, "RWD must be 0");
  if (frontShare < 0 || frontShare > 1) fail(`${path}.driveline.frontTorqueShare`, "expected 0..1");

  const weightFront = asNumber(r.weightDistributionFront, `${path}.weightDistributionFront`);
  if (weightFront <= 0.25 || weightFront >= 0.75) fail(`${path}.weightDistributionFront`, "expected 0.25..0.75");
  const biasFront = asNumber(brakesRaw.biasFront, `${path}.brakes.biasFront`);
  if (biasFront <= 0.2 || biasFront >= 0.95) fail(`${path}.brakes.biasFront`, "expected 0.2..0.95");

  return {
    id,
    name: asString(r.name, `${path}.name`),
    manufacturer: asString(r.manufacturer, `${path}.manufacturer`),
    year: asPositive(r.year, `${path}.year`),
    class: carClass,
    layout,
    glb,
    mass: asPositive(r.mass, `${path}.mass`),
    weightDistributionFront: weightFront,
    cgHeight: asPositive(r.cgHeight, `${path}.cgHeight`),
    wheelbase: asPositive(r.wheelbase, `${path}.wheelbase`),
    trackFront: asPositive(r.trackFront, `${path}.trackFront`),
    trackRear: asPositive(r.trackRear, `${path}.trackRear`),
    length: asPositive(r.length, `${path}.length`),
    width: asPositive(r.width, `${path}.width`),
    height: asPositive(r.height, `${path}.height`),
    wheelRadius: asPositive(r.wheelRadius, `${path}.wheelRadius`),
    wheelWidthFront: asPositive(r.wheelWidthFront, `${path}.wheelWidthFront`),
    wheelWidthRear: asPositive(r.wheelWidthRear, `${path}.wheelWidthRear`),
    wheelInertia: asPositive(r.wheelInertia, `${path}.wheelInertia`),
    yawInertia: asPositive(r.yawInertia, `${path}.yawInertia`),
    pitchInertia: asPositive(r.pitchInertia, `${path}.pitchInertia`),
    rollInertia: asPositive(r.rollInertia, `${path}.rollInertia`),
    engine: {
      idleRpm,
      redlineRpm,
      shiftUpRpm,
      shiftDownRpm,
      inertia: asPositive(engineRaw.inertia, `${path}.engine.inertia`),
      maxClutchTorque: asPositive(engineRaw.maxClutchTorque, `${path}.engine.maxClutchTorque`),
      frictionTorque: asNonNegative(engineRaw.frictionTorque, `${path}.engine.frictionTorque`),
      frictionPerRad: asNonNegative(engineRaw.frictionPerRad, `${path}.engine.frictionPerRad`),
      idleTorqueMax: asNonNegative(engineRaw.idleTorqueMax, `${path}.engine.idleTorqueMax`),
      limitCutTime: asNonNegative(engineRaw.limitCutTime, `${path}.engine.limitCutTime`),
      torqueCurve: parseTorqueCurve(engineRaw.torqueCurve, `${path}.engine.torqueCurve`),
    },
    driveline: {
      finalDrive: asPositive(drivelineRaw.finalDrive, `${path}.driveline.finalDrive`),
      gearRatios,
      reverseRatio: asPositive(drivelineRaw.reverseRatio, `${path}.driveline.reverseRatio`),
      efficiency: asPositive(drivelineRaw.efficiency, `${path}.driveline.efficiency`),
      frontTorqueShare: frontShare,
      lsdFront: parseLsd(drivelineRaw.lsdFront, `${path}.driveline.lsdFront`),
      lsdRear: parseLsd(drivelineRaw.lsdRear, `${path}.driveline.lsdRear`),
      lsdCenter: parseLsd(drivelineRaw.lsdCenter, `${path}.driveline.lsdCenter`),
    },
    suspension: {
      springRateFront: asPositive(suspensionRaw.springRateFront, `${path}.suspension.springRateFront`),
      springRateRear: asPositive(suspensionRaw.springRateRear, `${path}.suspension.springRateRear`),
      damperFront: asPositive(suspensionRaw.damperFront, `${path}.suspension.damperFront`),
      damperRear: asPositive(suspensionRaw.damperRear, `${path}.suspension.damperRear`),
    },
    brakes: {
      maxTorque: asPositive(brakesRaw.maxTorque, `${path}.brakes.maxTorque`),
      biasFront,
      handbrakeTorque: asNonNegative(brakesRaw.handbrakeTorque, `${path}.brakes.handbrakeTorque`),
    },
    tires: {
      grip: asPositive(tiresRaw.grip, `${path}.tires.grip`),
      frontGripMultiplier: asPositive(tiresRaw.frontGripMultiplier, `${path}.tires.frontGripMultiplier`),
      rearGripMultiplier: asPositive(tiresRaw.rearGripMultiplier, `${path}.tires.rearGripMultiplier`),
    },
    aero: {
      cda: asPositive(aeroRaw.cda, `${path}.aero.cda`),
      clFront: asNonNegative(aeroRaw.clFront, `${path}.aero.clFront`),
      clRear: asNonNegative(aeroRaw.clRear, `${path}.aero.clRear`),
    },
    visual: {
      paint: asString(visualRaw.paint, `${path}.visual.paint`),
      paintName: asString(visualRaw.paintName, `${path}.visual.paintName`),
      wheelColor: asString(visualRaw.wheelColor, `${path}.visual.wheelColor`),
      caliperColor: asString(visualRaw.caliperColor, `${path}.visual.caliperColor`),
      lampColor: asString(visualRaw.lampColor, `${path}.visual.lampColor`),
    },
    stats: {
      powerHp: asPositive(statsRaw.powerHp, `${path}.stats.powerHp`),
      torqueNm: asPositive(statsRaw.torqueNm, `${path}.stats.torqueNm`),
      topSpeedKph: asPositive(statsRaw.topSpeedKph, `${path}.stats.topSpeedKph`),
      zeroTo100: asPositive(statsRaw.zeroTo100, `${path}.stats.zeroTo100`),
    },
  };
}

export function parseCarsFile(raw: unknown): CarsFile {
  const r = asRecord(raw, "root");
  const schemaVersion = asNumber(r.schemaVersion, "schemaVersion");
  if (schemaVersion !== 1) fail("schemaVersion", "unsupported schema version (expected 1)");
  const rawCars = asArray(r.cars, "cars");
  if (rawCars.length === 0) fail("cars", "expected at least one car");
  const seen = new Set<string>();
  const cars: CarSpec[] = [];
  for (let i = 0; i < rawCars.length; i++) {
    const car = validateCarSpec(rawCars[i], i);
    if (seen.has(car.id)) fail(`cars[${i}].id`, `duplicate car id "${car.id}"`);
    seen.add(car.id);
    cars.push(car);
  }
  return { schemaVersion, cars };
}

export async function loadCarsFile(url = `${import.meta.env.BASE_URL}assets/cars.json`): Promise<CarsFile> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`);
  return parseCarsFile((await response.json()) as unknown);
}

export function cloneCarSpec(spec: CarSpec): CarSpec {
  return {
    ...spec,
    engine: {
      ...spec.engine,
      torqueCurve: spec.engine.torqueCurve.map(([rpm, nm]) => [rpm, nm] as const),
    },
    driveline: {
      ...spec.driveline,
      gearRatios: [...spec.driveline.gearRatios],
      lsdFront: { ...spec.driveline.lsdFront },
      lsdRear: { ...spec.driveline.lsdRear },
      lsdCenter: { ...spec.driveline.lsdCenter },
    },
    suspension: { ...spec.suspension },
    brakes: { ...spec.brakes },
    tires: { ...spec.tires },
    aero: { ...spec.aero },
    visual: { ...spec.visual },
    stats: { ...spec.stats },
  };
}
