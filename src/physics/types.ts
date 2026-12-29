import { lerp, lerpAngle } from "../core/math";

export type DriveMode = "auto" | "manual";

export interface AssistToggles {
  abs: boolean;
  tc: boolean;
  esc: boolean;
}

export interface VehicleControls {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1..1, positive = left */
  steer: number;
  /** 0..1, 1 = clutch pedal fully pressed (manual) */
  clutchPedal: number;
  /** 0..1 */
  handbrake: number;
  /** Edge-triggered sequential upshift request. */
  shiftUp: boolean;
  /** Edge-triggered sequential downshift request. */
  shiftDown: boolean;
}

export function createNeutralControls(): VehicleControls {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    clutchPedal: 0,
    handbrake: 0,
    shiftUp: false,
    shiftDown: false,
  };
}

export function createDefaultAssists(): AssistToggles {
  return { abs: true, tc: true, esc: true };
}

export interface VehicleSetup {
  /** Multiplier applied to the car's stock final drive. */
  finalDrive: number;
  /** -1 = rear grip bias, 0 = stock, +1 = front grip bias. */
  gripBias: number;
  /** Front brake torque fraction, overrides the stock value. */
  brakeBiasFront: number;
}

export interface TireEvaluation {
  slipRatio: number;
  slipAngle: number;
  slipMagnitude: number;
  magic: number;
  fx: number;
  fy: number;
}

export interface WheelState {
  readonly index: number;
  readonly isFront: boolean;
  readonly isLeft: boolean;
  /** Local forward offset of the contact patch from CG. */
  readonly x: number;
  /** Local left offset of the contact patch from CG. */
  readonly y: number;
  readonly radius: number;
  readonly width: number;
  readonly springRate: number;
  readonly damperRate: number;
  driven: boolean;

  steerAngle: number;
  omega: number;
  spinAngle: number;
  /** Drive torque delivered to this wheel (Nm). */
  driveTorque: number;
  /** Total brake torque requested including ABS/ESC/handbrake (Nm). */
  brakeTorque: number;
  /** Driver brake share before ABS (Nm). */
  brakeDemand: number;
  /** 0..1 multiplier applied by ABS. */
  absGain: number;
  /** ESC-requested extra brake torque (Nm). */
  escBrake: number;
  /** Current normal load (N). */
  fz: number;
  /** Static corner weight (N). */
  staticLoad: number;
  /** Dynamic suspension force on the body (N), positive up. */
  suspensionForce: number;
  /** Tyre force in wheel coordinates (N). */
  fx: number;
  fy: number;
  /** Tyre force in body coordinates (N). */
  fxBody: number;
  fyBody: number;
  slipRatio: number;
  slipAngle: number;
  slipMagnitude: number;
  magic: number;
  /** Cached longitudinal slip ratio used by ABS/TC on the following step. */
  lastSlipRatio: number;
  contact: number;
  tireEval: TireEvaluation;
}

/** Interpolated render pose; physics never reads this back. */
export class RenderPose {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  heave = 0;
  pitch = 0;
  roll = 0;
  steerAngle = 0;
  readonly wheelSpin = new Float64Array(4);

  copyFrom(other: RenderPose): void {
    this.x = other.x;
    this.y = other.y;
    this.z = other.z;
    this.heading = other.heading;
    this.heave = other.heave;
    this.pitch = other.pitch;
    this.roll = other.roll;
    this.steerAngle = other.steerAngle;
    for (let i = 0; i < 4; i++) this.wheelSpin[i] = other.wheelSpin[i]!;
  }

  set(
    x: number,
    y: number,
    z: number,
    heading: number,
    heave: number,
    pitch: number,
    roll: number,
    steerAngle: number,
    wheelSpin: Float64Array,
  ): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.heading = heading;
    this.heave = heave;
    this.pitch = pitch;
    this.roll = roll;
    this.steerAngle = steerAngle;
    for (let i = 0; i < 4; i++) this.wheelSpin[i] = wheelSpin[i]!;
  }

  /** Interpolate `previous` -> `current` into `out` (no allocations). */
  static interpolate(previous: RenderPose, current: RenderPose, alpha: number, out: RenderPose): void {
    out.x = lerp(previous.x, current.x, alpha);
    out.y = lerp(previous.y, current.y, alpha);
    out.z = lerp(previous.z, current.z, alpha);
    out.heading = lerpAngle(previous.heading, current.heading, alpha);
    out.heave = lerp(previous.heave, current.heave, alpha);
    out.pitch = lerp(previous.pitch, current.pitch, alpha);
    out.roll = lerp(previous.roll, current.roll, alpha);
    out.steerAngle = lerp(previous.steerAngle, current.steerAngle, alpha);
    for (let i = 0; i < 4; i++) {
      out.wheelSpin[i] = lerp(previous.wheelSpin[i]!, current.wheelSpin[i]!, alpha);
    }
  }
}
