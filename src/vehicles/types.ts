export const DRIVE_LAYOUTS = ["FWD", "RWD", "AWD"] as const;
export type DriveLayout = (typeof DRIVE_LAYOUTS)[number];

export const CAR_CLASSES = [
  "JDM coupe",
  "sport sedan",
  "muscle",
  "supercar",
  "hot hatch",
  "AWD turbo",
  "wagon",
  "exotic",
] as const;
export type CarClass = (typeof CAR_CLASSES)[number];

export type CurvePoint = readonly [rpm: number, torqueNm: number];

export interface LsdSpec {
  readonly preload: number;
  readonly locking: number;
  readonly maxLock: number;
}

export interface EngineSpec {
  readonly idleRpm: number;
  readonly redlineRpm: number;
  readonly shiftUpRpm: number;
  readonly shiftDownRpm: number;
  readonly inertia: number;
  readonly maxClutchTorque: number;
  readonly frictionTorque: number;
  readonly frictionPerRad: number;
  readonly idleTorqueMax: number;
  readonly limitCutTime: number;
  readonly torqueCurve: readonly CurvePoint[];
}

export interface DrivelineSpec {
  readonly finalDrive: number;
  readonly gearRatios: readonly number[];
  readonly reverseRatio: number;
  readonly efficiency: number;
  readonly frontTorqueShare: number;
  readonly lsdFront: LsdSpec;
  readonly lsdRear: LsdSpec;
  readonly lsdCenter: LsdSpec;
}

export interface SuspensionSpec {
  readonly springRateFront: number;
  readonly springRateRear: number;
  readonly damperFront: number;
  readonly damperRear: number;
}

export interface BrakesSpec {
  readonly maxTorque: number;
  readonly biasFront: number;
  readonly handbrakeTorque: number;
}

export interface TiresSpec {
  readonly grip: number;
  readonly frontGripMultiplier: number;
  readonly rearGripMultiplier: number;
}

export interface AeroSpec {
  readonly cda: number;
  readonly clFront: number;
  readonly clRear: number;
}

export interface VisualSpec {
  readonly paint: string;
  readonly paintName: string;
  readonly wheelColor: string;
  readonly caliperColor: string;
  readonly lampColor: string;
}

export interface StatsSpec {
  readonly powerHp: number;
  readonly torqueNm: number;
  readonly topSpeedKph: number;
  readonly zeroTo100: number;
}

export interface CarSpec {
  readonly id: string;
  readonly name: string;
  readonly manufacturer: string;
  readonly year: number;
  readonly class: CarClass;
  readonly layout: DriveLayout;
  readonly glb: string | null;
  readonly mass: number;
  readonly weightDistributionFront: number;
  readonly cgHeight: number;
  readonly wheelbase: number;
  readonly trackFront: number;
  readonly trackRear: number;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly wheelRadius: number;
  readonly wheelWidthFront: number;
  readonly wheelWidthRear: number;
  readonly wheelInertia: number;
  readonly yawInertia: number;
  readonly pitchInertia: number;
  readonly rollInertia: number;
  readonly engine: EngineSpec;
  readonly driveline: DrivelineSpec;
  readonly suspension: SuspensionSpec;
  readonly brakes: BrakesSpec;
  readonly tires: TiresSpec;
  readonly aero: AeroSpec;
  readonly visual: VisualSpec;
  readonly stats: StatsSpec;
}

export interface CarsFile {
  readonly schemaVersion: number;
  readonly cars: readonly CarSpec[];
}
