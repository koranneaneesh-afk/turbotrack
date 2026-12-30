import { TUNING } from "../config/tuning";
import { angleDelta, clamp, degToRad, lerp, moveToward, moveTowardZero, TWO_PI, wrapAngle } from "../core/math";
import { evaluateAero, createAeroResult, type AeroResult } from "./aero";
import {
  CollisionWorld,
  createCapsuleHit,
  type CapsuleHit,
} from "./collision";
import { distributeDriveTorque, Drivetrain } from "./drivetrain";
import { ackermannAngles, SteeringController } from "./steering";
import { effectiveFriction, evaluateTire, WheelSpinSolver } from "./tire";
import {
  createDefaultAssists,
  createNeutralControls,
  RenderPose,
  type AssistToggles,
  type DriveMode,
  type TireEvaluation,
  type VehicleControls,
  type VehicleSetup,
  type WheelState,
} from "./types";
import type { CarSpec } from "../vehicles/types";

const SIM = TUNING.simulation;
const PHYS = TUNING.physics;
const CHASSIS = TUNING.chassis;
const ASSIST = TUNING.assists;
const DRIFT = TUNING.drift;
const COLLISION = TUNING.collision;
const DRIFT_SLIDE_KEEP_RAD = degToRad(DRIFT.slideKeepDeg);

function makeTireEval(): TireEvaluation {
  return { slipRatio: 0, slipAngle: 0, slipMagnitude: 0, magic: 0, fx: 0, fy: 0 };
}

function createWheel(
  index: number,
  isFront: boolean,
  isLeft: boolean,
  x: number,
  y: number,
  radius: number,
  width: number,
  springRate: number,
  damperRate: number,
  staticLoad: number,
  driven: boolean,
): WheelState {
  const tireEval = makeTireEval();
  return {
    index,
    isFront,
    isLeft,
    x,
    y,
    radius,
    width,
    springRate,
    damperRate,
    driven,
    steerAngle: 0,
    omega: 0,
    spinAngle: 0,
    driveTorque: 0,
    brakeTorque: 0,
    brakeDemand: 0,
    absGain: 1,
    escBrake: 0,
    fz: staticLoad,
    staticLoad,
    suspensionForce: 0,
    fx: 0,
    fy: 0,
    fxBody: 0,
    fyBody: 0,
    slipRatio: 0,
    slipAngle: 0,
    slipMagnitude: 0,
    magic: 0,
    lastSlipRatio: 0,
    contact: 1,
    tireEval,
  };
}

export interface VehicleInit {
  mode?: DriveMode;
  assists?: Partial<AssistToggles>;
  setup?: Partial<VehicleSetup>;
}

/**
 * Four-wheel road vehicle with a 240 Hz fixed-step model.
 *
 * Frames: physics body local +x forward, +y left. World forward at heading 0
 * is +z, left is +x; world heading increases turning left. The render layer
 * maps this onto Three.js (+Z forward, +X right) without touching physics.
 */
export class Vehicle {
  readonly spec: CarSpec;
  readonly drivetrain: Drivetrain;
  readonly steering: SteeringController;
  readonly controls: VehicleControls = createNeutralControls();
  readonly assists: AssistToggles = createDefaultAssists();
  readonly setup: VehicleSetup;
  mode: DriveMode;
  gripScale: number = TUNING.physics.dryGripScale;

  // Planar rigid-body state.
  x = 0;
  z = 0;
  heading = 0;
  /** Forward body velocity (m/s). */
  u = 0;
  /** Left body velocity (m/s). */
  v = 0;
  /** Yaw rate, positive left (rad/s). */
  yawRate = 0;

  // Sprung-mass suspension states (relative to static equilibrium).
  heave = 0;
  pitch = 0; // nose up positive
  roll = 0; // left side up positive
  heaveVel = 0;
  pitchVel = 0;
  rollVel = 0;

  // Telemetry.
  longAccel = 0;
  latAccel = 0;
  elapsed = 0;
  collisionCount = 0;
  lastCollisionSpeed = 0;
  lastCollisionTime = -999;
  recoveries = 0;
  /** True while handbrake drift mode is active (steering lock open, ESC and TC standing down). */
  drifting = false;

  readonly wheels: readonly WheelState[];
  readonly prevPose = new RenderPose();
  readonly currPose = new RenderPose();

  private readonly staticLoads = new Float64Array(4);
  private readonly driveTorqueOut = new Float64Array(4);
  private readonly frontSteer = new Float64Array(2);
  private readonly aero: AeroResult = createAeroResult();
  private readonly frontShare: number;
  private readonly frontAxleOffset: number;
  private readonly fzNominal: number;
  private readonly capsuleX = new Float64Array(3);
  private readonly capsuleY = new Float64Array(3);
  private readonly capsuleRadius: number;
  private readonly capsuleCount = COLLISION.circleCount;
  private readonly capsuleHit: CapsuleHit = createCapsuleHit();
  private readonly spinSolver = new WheelSpinSolver();
  private tcCut = 0;
  private escThrottleCut = 0;
  private readonly escBrake = new Float64Array(4);
  private readonly escTarget = new Float64Array(4);
  private readonly wheelSpinScratch = new Float64Array(4);
  private driftTimer = 0;

  // Drivetrain telemetry (updated every tick).
  totalDriveTorque = 0;
  drivenOmegaAvg = 0;

  constructor(spec: CarSpec, init: VehicleInit = {}) {
    this.spec = spec;
    this.mode = init.mode ?? "auto";
    if (init.assists) {
      if (init.assists.abs !== undefined) this.assists.abs = init.assists.abs;
      if (init.assists.tc !== undefined) this.assists.tc = init.assists.tc;
      if (init.assists.esc !== undefined) this.assists.esc = init.assists.esc;
    }
    this.setup = {
      finalDrive: init.setup?.finalDrive ?? 1,
      gripBias: init.setup?.gripBias ?? 0,
      brakeBiasFront: init.setup?.brakeBiasFront ?? spec.brakes.biasFront,
    };
    this.setup.finalDrive = clamp(this.setup.finalDrive, 0.7, 1.35);
    this.setup.gripBias = clamp(this.setup.gripBias, -1, 1);
    this.setup.brakeBiasFront = clamp(this.setup.brakeBiasFront, 0.35, 0.9);

    this.drivetrain = new Drivetrain(spec);
    this.steering = new SteeringController(spec.wheelbase);

    const a = spec.wheelbase * (1 - spec.weightDistributionFront);
    const b = spec.wheelbase - a;
    this.frontAxleOffset = a;
    const weight = spec.mass * PHYS.gravity;
    const frontEach = (weight * spec.weightDistributionFront) / 2;
    const rearEach = (weight * (1 - spec.weightDistributionFront)) / 2;
    this.staticLoads[0] = frontEach;
    this.staticLoads[1] = frontEach;
    this.staticLoads[2] = rearEach;
    this.staticLoads[3] = rearEach;
    this.fzNominal = weight / 4;

    const frontShare = spec.layout === "FWD" ? 1 : spec.layout === "RWD" ? 0 : spec.driveline.frontTorqueShare;
    this.frontShare = frontShare;
    const frontDriven = frontShare > 0.001;
    const rearDriven = frontShare < 0.999;

    const halfTrackF = spec.trackFront * 0.5;
    const halfTrackR = spec.trackRear * 0.5;
    this.wheels = [
      createWheel(0, true, true, a, halfTrackF, spec.wheelRadius, spec.wheelWidthFront, spec.suspension.springRateFront, spec.suspension.damperFront, frontEach, frontDriven),
      createWheel(1, true, false, a, -halfTrackF, spec.wheelRadius, spec.wheelWidthFront, spec.suspension.springRateFront, spec.suspension.damperFront, frontEach, frontDriven),
      createWheel(2, false, true, -b, halfTrackR, spec.wheelRadius, spec.wheelWidthRear, spec.suspension.springRateRear, spec.suspension.damperRear, rearEach, rearDriven),
      createWheel(3, false, false, -b, -halfTrackR, spec.wheelRadius, spec.wheelWidthRear, spec.suspension.springRateRear, spec.suspension.damperRear, rearEach, rearDriven),
    ];

    this.capsuleRadius = spec.width * 0.5;
    const offset = Math.max(0, spec.length * 0.5 - this.capsuleRadius);
    if (this.capsuleCount === 3) {
      this.capsuleX[0] = -offset;
      this.capsuleX[1] = 0;
      this.capsuleX[2] = offset;
    } else {
      for (let i = 0; i < this.capsuleCount; i++) {
        const t = this.capsuleCount <= 1 ? 0.5 : i / (this.capsuleCount - 1);
        this.capsuleX[i] = lerp(-offset, offset, t);
      }
    }
    for (let i = 0; i < this.capsuleCount; i++) this.capsuleY[i] = 0;

    this.reset(0, 0, 0);
  }

  get speed(): number {
    return Math.hypot(this.u, this.v);
  }

  get speedKmh(): number {
    return this.speed * 3.6;
  }

  get rpm(): number {
    return this.drivetrain.rpm;
  }

  get gear(): number {
    return this.drivetrain.gear;
  }

  get sideslipAngle(): number {
    return Math.atan2(this.v, Math.max(Math.abs(this.u), 0.5));
  }

  get tractionCut(): number {
    return this.tcCut;
  }

  get stabilityCut(): number {
    return this.escThrottleCut;
  }

  setDriveMode(mode: DriveMode): void {
    this.mode = mode;
  }

  setAssist(name: keyof AssistToggles, enabled: boolean): void {
    this.assists[name] = enabled;
    if (!enabled) {
      if (name === "tc") this.tcCut = 0;
      if (name === "abs") {
        for (const wheel of this.wheels) wheel.absGain = 1;
      }
      if (name === "esc") {
        this.escBrake.fill(0);
        this.escTarget.fill(0);
        this.escThrottleCut = 0;
      }
    }
  }

  setSetup(patch: Partial<VehicleSetup>): void {
    if (patch.finalDrive !== undefined) this.setup.finalDrive = clamp(patch.finalDrive, 0.7, 1.35);
    if (patch.gripBias !== undefined) this.setup.gripBias = clamp(patch.gripBias, -1, 1);
    if (patch.brakeBiasFront !== undefined) this.setup.brakeBiasFront = clamp(patch.brakeBiasFront, 0.35, 0.9);
  }

  /** Place the car at rest and reset drivetrain, suspension and wheel states. */
  reset(x: number, z: number, heading: number): void {
    this.x = x;
    this.z = z;
    this.heading = wrapAngle(heading);
    this.u = 0;
    this.v = 0;
    this.yawRate = 0;
    this.heave = 0;
    this.pitch = 0;
    this.roll = 0;
    this.heaveVel = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.longAccel = 0;
    this.latAccel = 0;
    this.elapsed = 0;
    this.lastCollisionTime = -999;
    this.lastCollisionSpeed = 0;
    this.tcCut = 0;
    this.escThrottleCut = 0;
    this.driftTimer = 0;
    this.drifting = false;
    this.totalDriveTorque = 0;
    this.drivenOmegaAvg = 0;
    this.drivetrain.reset(this.mode);
    this.steering.reset();
    this.controls.throttle = 0;
    this.controls.brake = 0;
    this.controls.steer = 0;
    this.controls.clutchPedal = 0;
    this.controls.handbrake = 0;
    this.controls.shiftUp = false;
    this.controls.shiftDown = false;
    this.tcCut = 0;
    this.escThrottleCut = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i]!;
      w.steerAngle = 0;
      w.omega = 0;
      w.spinAngle = 0;
      w.driveTorque = 0;
      w.brakeTorque = 0;
      w.brakeDemand = 0;
      w.absGain = 1;
      w.escBrake = 0;
      w.fz = this.staticLoads[i]!;
      w.suspensionForce = 0;
      w.fx = 0;
      w.fy = 0;
      w.fxBody = 0;
      w.fyBody = 0;
      w.slipRatio = 0;
      w.slipAngle = 0;
      w.slipMagnitude = 0;
      w.magic = 0;
      w.lastSlipRatio = 0;
      w.contact = 1;
      w.tireEval.fx = 0;
      w.tireEval.fy = 0;
      w.tireEval.slipAngle = 0;
      w.tireEval.slipRatio = 0;
      w.tireEval.slipMagnitude = 0;
      w.tireEval.magic = 0;
      this.escBrake[i] = 0;
      this.escTarget[i] = 0;
    }
    this.syncPoses();
  }

  /** Copy current state into both interpolation snapshots (teleports/tests). */
  syncPoses(): void {
    this.writePose(this.currPose);
    this.prevPose.copyFrom(this.currPose);
  }

  private writePose(pose: RenderPose): void {
    for (let i = 0; i < 4; i++) this.wheelSpinScratch[i] = this.wheels[i]!.spinAngle;
    pose.set(
      this.x,
      0,
      this.z,
      this.heading,
      this.heave,
      this.pitch,
      this.roll,
      this.steering.angle,
      this.wheelSpinScratch,
    );
  }

  /** Interpolated pose for rendering. Writes into `out` without allocating. */
  getRenderPose(alpha: number, out: RenderPose): RenderPose {
    RenderPose.interpolate(this.prevPose, this.currPose, alpha, out);
    return out;
  }

  /** Advance one fixed 1/240 s physics tick. Allocation-free. */
  step(dt: number, world: CollisionWorld | null = null): void {
    this.prevPose.copyFrom(this.currPose);
    const oldX = this.x;
    const oldZ = this.z;
    const oldHeading = this.heading;

    this.elapsed += dt;
    this.totalDriveTorque = 0;
    this.drivenOmegaAvg = 0;

    const spec = this.spec;
    const wheels = this.wheels;
    const controls = this.controls;
    const handbrake = clamp(controls.handbrake, 0, 1);
    const sideslip = Math.atan2(this.v, Math.max(Math.abs(this.u), 0.5));

    // 0) Drift mode. The handbrake engages it; it stays on while the handbrake is
    //    held, while the car keeps sliding after release, and for a short grace
    //    period so the slide can be caught or powered through.
    if (handbrake > DRIFT.handbrakeThreshold) {
      this.driftTimer = DRIFT.assistHoldTime;
    } else if (this.driftTimer > 0 && Math.abs(sideslip) > DRIFT_SLIDE_KEEP_RAD) {
      this.driftTimer = DRIFT.assistHoldTime;
    } else {
      this.driftTimer = Math.max(0, this.driftTimer - dt);
    }
    this.drifting = this.driftTimer > 0;

    // 1) Steering: speed-sensitive lock (opening to drift lock while sliding) + rate limit + countersteer
    //    assist while sliding, then Ackermann split. Reverse has no front-axle assist.
    const frontAxleSlip = this.u > 3 ? Math.atan2(this.v + this.yawRate * this.frontAxleOffset, this.u) : 0;
    const steerAngle = this.steering.update(controls.steer, this.u, dt, handbrake, sideslip, frontAxleSlip);
    ackermannAngles(steerAngle, spec.wheelbase, spec.trackFront, this.frontSteer);
    wheels[0]!.steerAngle = this.frontSteer[0]!;
    wheels[1]!.steerAngle = this.frontSteer[1]!;
    wheels[2]!.steerAngle = 0;
    wheels[3]!.steerAngle = 0;

    // 2) Gear selection, pedal roles and clutch target.
    this.drivetrain.update(
      dt,
      clamp(controls.throttle, 0, 1),
      clamp(controls.brake, 0, 1),
      this.u,
      clamp(controls.clutchPedal, 0, 1),
      controls.shiftUp,
      controls.shiftDown,
      this.mode,
      handbrake,
    );

    // 3) Traction control cuts effective throttle based on previous wheel slip.
    const throttleAfterTc = clamp(this.drivetrain.effectiveThrottle * (1 - this.tcCut), 0, 1);
    const throttleToEngine = throttleAfterTc * (1 - this.escThrottleCut);

    // 4) Engine, clutch and torque distribution.
    const netEngineTorque = this.drivetrain.computeEngineTorque(throttleToEngine);
    const frontMean = (wheels[0]!.omega + wheels[1]!.omega) * 0.5;
    const rearMean = (wheels[2]!.omega + wheels[3]!.omega) * 0.5;
    this.drivenOmegaAvg = frontMean * this.frontShare + rearMean * (1 - this.frontShare);
    const clutchTorque = this.drivetrain.computeClutchTorque(this.drivenOmegaAvg, this.setup.finalDrive);
    const finalDrive = spec.driveline.finalDrive * this.setup.finalDrive;
    const ratioSigned = this.drivetrain.ratioSigned();
    this.totalDriveTorque = distributeDriveTorque(
      wheels,
      this.frontShare,
      finalDrive,
      ratioSigned,
      spec.driveline.efficiency,
      clutchTorque,
      spec.driveline.lsdFront,
      spec.driveline.lsdRear,
      spec.driveline.lsdCenter,
      this.driveTorqueOut,
    );
    for (let i = 0; i < 4; i++) wheels[i]!.driveTorque = this.driveTorqueOut[i]!;
    this.drivetrain.integrateEngine(dt, netEngineTorque, clutchTorque);

    // 5) Brakes, ABS modulation, ESC brake additions and handbrake.
    const speedAbs = Math.hypot(this.u, this.v);
    const brakeInput = clamp(this.drivetrain.effectiveBrake, 0, 1);
    const biasFront = this.setup.brakeBiasFront;
    const totalBrakeTorque = brakeInput * spec.brakes.maxTorque;
    const handbrakeShare = (handbrake * spec.brakes.handbrakeTorque) / 2;
    const frontDemand = totalBrakeTorque * biasFront * 0.5;
    const rearDemand = totalBrakeTorque * (1 - biasFront) * 0.5;

    for (let i = 0; i < 4; i++) {
      const w = wheels[i]!;
      const footDemand = w.isFront ? frontDemand : rearDemand;
      // ABS regulates the foot brake only; the handbrake is a mechanical rear
      // brake with no ABS, so it locks the rear wheels for a drift as intended.
      const handbrakeDemand = w.isFront ? 0 : handbrakeShare;
      let gain = 1;
      if (this.assists.abs && brakeInput > 0.02) {
        if (speedAbs > ASSIST.abs.minSpeed) {
          const slip = w.lastSlipRatio;
          if (slip < ASSIST.abs.targetSlip - 0.015) {
            const release = clamp((ASSIST.abs.targetSlip - slip) * ASSIST.abs.lockReleaseGain, 0, 1);
            gain = Math.max(ASSIST.abs.minGain, w.absGain - release * ASSIST.abs.releaseRate * dt);
          } else {
            gain = Math.min(1, w.absGain + ASSIST.abs.applyRate * dt);
          }
        } else {
          gain = 1;
        }
      }
      w.absGain = gain;
      w.brakeDemand = footDemand * gain + handbrakeDemand;
      w.escBrake = this.assists.esc ? this.escBrake[i]! : 0;
      w.brakeTorque = footDemand * gain + handbrakeDemand + w.escBrake;
    }

    // 6) Tyre forces (combined slip) in wheel and body frames.
    const muDry = this.gripScale;
    const frontGrip = spec.tires.grip * spec.tires.frontGripMultiplier * (1 + this.setup.gripBias * 0.1);
    const rearGrip = spec.tires.grip * spec.tires.rearGripMultiplier * (1 - this.setup.gripBias * 0.1);
    let fxBodyTotal = 0;
    let fyBodyTotal = 0;
    let yawTorque = 0;

    for (let i = 0; i < 4; i++) {
      const w = wheels[i]!;
      const vxContact = this.u - this.yawRate * w.y;
      const vyContact = this.v + this.yawRate * w.x;
      const baseMu = (w.isFront ? frontGrip : rearGrip) * muDry;
      const mu = effectiveFriction(baseMu, w.fz, this.fzNominal);
      const evalOut = w.tireEval;
      evaluateTire(evalOut, w.steerAngle, w.omega, w.radius, w.fz, vxContact, vyContact, mu);
      w.fx = evalOut.fx;
      w.fy = evalOut.fy;
      w.slipRatio = evalOut.slipRatio;
      w.slipAngle = evalOut.slipAngle;
      w.slipMagnitude = evalOut.slipMagnitude;
      w.magic = evalOut.magic;
      w.contact = w.fz > 1 ? 1 : 0;

      const cosSteer = Math.cos(w.steerAngle);
      const sinSteer = Math.sin(w.steerAngle);
      const fxb = w.fx * cosSteer - w.fy * sinSteer;
      const fyb = w.fx * sinSteer + w.fy * cosSteer;
      w.fxBody = fxb;
      w.fyBody = fyb;
      fxBodyTotal += fxb;
      fyBodyTotal += fyb;
      yawTorque += w.x * fyb - w.y * fxb;
    }

    // 7) Aerodynamics.
    evaluateAero(this.aero, this.u, this.v, spec.aero.cda, spec.aero.clFront, spec.aero.clRear);
    const fxTotal = fxBodyTotal + this.aero.dragFx;
    const fyTotal = fyBodyTotal + this.aero.dragFy;
    const mass = spec.mass;

    // 8) Suspension: corner springs/dampers/bump stops drive heave, pitch, roll
    //    and produce the next tick's normal loads.
    const cg = spec.cgHeight;
    let sumSpring = 0;
    let pitchSpringTorque = 0;
    let rollSpringTorque = 0;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i]!;
      const dz = this.heave + w.x * this.pitch + w.y * this.roll;
      const dzv = this.heaveVel + w.x * this.pitchVel + w.y * this.rollVel;
      let force = -w.springRate * dz - w.damperRate * dzv;
      if (dz < -CHASSIS.bumpStopTravel) {
        const penetration = -dz - CHASSIS.bumpStopTravel;
        force += CHASSIS.bumpStopRate * penetration * penetration;
        if (dzv < 0) force += -CHASSIS.bumpStopDamping * dzv * clamp(penetration / CHASSIS.bumpStopTravel, 0, 3);
      } else if (dz > CHASSIS.droopStopTravel) {
        const extension = dz - CHASSIS.droopStopTravel;
        force -= CHASSIS.droopStopRate * extension * extension;
        if (dzv > 0) force -= CHASSIS.droopStopDamping * dzv * clamp(extension / CHASSIS.droopStopTravel, 0, 3);
      }
      w.suspensionForce = force;
      sumSpring += force;
      pitchSpringTorque += w.x * force;
      rollSpringTorque += w.y * force;

      const downforceShare = (w.isFront ? this.aero.downforceFront : this.aero.downforceRear) * 0.5;
      const newLoad = this.staticLoads[i]! + downforceShare + force;
      w.fz = newLoad > 0 ? newLoad : 0;
    }

    const heaveAcc = sumSpring / mass;
    const pitchAcc = (pitchSpringTorque + cg * fxTotal) / spec.pitchInertia;
    const rollAcc = (rollSpringTorque + cg * fyTotal) / spec.rollInertia;

    this.heaveVel += heaveAcc * dt;
    this.pitchVel += pitchAcc * dt;
    this.rollVel += rollAcc * dt;
    this.heave += this.heaveVel * dt;
    this.pitch += this.pitchVel * dt;
    this.roll += this.rollVel * dt;

    // Keep visual/dynamic suspension excursions within sane bounds.
    if (this.heave < CHASSIS.minHeave) {
      this.heave = CHASSIS.minHeave;
      if (this.heaveVel < 0) this.heaveVel = 0;
    } else if (this.heave > CHASSIS.maxHeave) {
      this.heave = CHASSIS.maxHeave;
      if (this.heaveVel > 0) this.heaveVel = 0;
    }
    if (this.pitch < -CHASSIS.maxPitchRad) {
      this.pitch = -CHASSIS.maxPitchRad;
      if (this.pitchVel < 0) this.pitchVel = 0;
    } else if (this.pitch > CHASSIS.maxPitchRad) {
      this.pitch = CHASSIS.maxPitchRad;
      if (this.pitchVel > 0) this.pitchVel = 0;
    }
    if (this.roll < -CHASSIS.maxRollRad) {
      this.roll = -CHASSIS.maxRollRad;
      if (this.rollVel < 0) this.rollVel = 0;
    } else if (this.roll > CHASSIS.maxRollRad) {
      this.roll = CHASSIS.maxRollRad;
      if (this.rollVel > 0) this.rollVel = 0;
    }

    // 9) Planar rigid-body integration (semi-implicit Euler, body frame).
    const longAccel = fxTotal / mass;
    const latAccel = fyTotal / mass;
    this.longAccel = longAccel;
    this.latAccel = latAccel;

    const uDot = longAccel + this.v * this.yawRate;
    const vDot = latAccel - this.u * this.yawRate;
    this.u += uDot * dt;
    this.v += vDot * dt;
    this.yawRate += (yawTorque / spec.yawInertia) * dt;

    // Kill residual numeric jitter when held stationary by the brakes.
    if (Math.abs(this.u) < 0.04 && Math.abs(this.v) < 0.04 && brakeInput > 0.25 && this.drivetrain.effectiveThrottle < 0.03) {
      this.u = 0;
      this.v = 0;
      this.yawRate = 0;
    }

    const sinHeading = Math.sin(this.heading);
    const cosHeading = Math.cos(this.heading);
    this.x += (this.u * sinHeading + this.v * cosHeading) * dt;
    this.z += (this.u * cosHeading - this.v * sinHeading) * dt;
    this.heading = wrapAngle(this.heading + this.yawRate * dt);

    // 10) Wheel spin dynamics: implicit per-wheel solve (stable at 240 Hz even
    //     with stiff longitudinal slip and full brake lock).
    for (let i = 0; i < 4; i++) {
      const w = wheels[i]!;
      const vxContact = this.u - this.yawRate * w.y;
      const vyContact = this.v + this.yawRate * w.x;
      const baseMu = (w.isFront ? frontGrip : rearGrip) * muDry;
      const mu = effectiveFriction(baseMu, w.fz, this.fzNominal);
      w.omega = this.spinSolver.solve(
        w.omega,
        dt,
        spec.wheelInertia,
        w.radius,
        w.steerAngle,
        vxContact,
        vyContact,
        w.fz,
        mu,
        w.driveTorque,
        w.brakeTorque,
      );
      w.lastSlipRatio = w.slipRatio;
      w.spinAngle += w.omega * dt;
      if (w.spinAngle > TWO_PI * 512 || w.spinAngle < -TWO_PI * 512) w.spinAngle %= TWO_PI;
    }

    // 11) Traction control for the next tick.
    this.updateTractionControl(dt);

    // 12) Stability control for the next tick.
    this.updateStabilityControl(dt, steerAngle);

    // 13) Swept collision against static barriers.
    if (world && world.segmentCount > 0) {
      this.resolveStaticCollisions(world, oldX, oldZ, oldHeading);
    }

    // 14) Publish the interpolation snapshot.
    this.writePose(this.currPose);

    if (!this.stateIsFinite()) {
      this.recoveries++;
      const keepX = oldX;
      const keepZ = oldZ;
      const keepHeading = oldHeading;
      this.reset(keepX, keepZ, keepHeading);
    }
  }

  private updateTractionControl(dt: number): void {
    if (!this.assists.tc) {
      this.tcCut = moveTowardZero(this.tcCut, ASSIST.tc.cutRampUp * dt);
      return;
    }
    if (this.drifting) {
      // Drift mode: let the driver use wheelspin to hold the slide.
      this.tcCut = moveTowardZero(this.tcCut, DRIFT.tcReleaseRate * dt);
      return;
    }
    const wheels = this.wheels;
    let worst = 0;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i]!;
      if (!w.driven) continue;
      const slipExcess = (w.lastSlipRatio - ASSIST.tc.slipThreshold) * ASSIST.tc.cutGain;
      const lateralExcess = (Math.abs(w.slipAngle) - ASSIST.tc.lateralSlipThreshold) * ASSIST.tc.cutGain * 1.3;
      if (slipExcess > worst) worst = slipExcess;
      if (lateralExcess > worst) worst = lateralExcess;
    }
    const target = clamp(worst, 0, 1) * ASSIST.tc.maxCut;
    if (target > this.tcCut) {
      this.tcCut = moveToward(this.tcCut, target, ASSIST.tc.cutRampUp * dt);
    } else {
      this.tcCut = moveToward(this.tcCut, target, ASSIST.tc.cutReleaseRate * dt);
    }
  }

  private updateStabilityControl(dt: number, steerAngle: number): void {
    this.escTarget.fill(0);
    let targetThrottleCut = 0;

    if (this.assists.esc && !this.drifting && Math.abs(this.u) > ASSIST.esc.minSpeed) {
      const speed = Math.abs(this.u);
      const mu = this.spec.tires.grip * this.gripScale;
      const maxYaw = Math.min(
        ASSIST.esc.maxDesiredYawSpeed,
        (ASSIST.esc.desiredYawGripFactor * mu * PHYS.gravity) / Math.max(speed, 1),
      );
      const desiredYaw = clamp((this.u * Math.tan(steerAngle)) / this.spec.wheelbase, -maxYaw, maxYaw);
      const error = this.yawRate - desiredYaw;
      const magnitude = Math.abs(error) - ASSIST.esc.yawDeadzone;
      if (magnitude > 0) {
        const sameDirection = desiredYaw * this.yawRate >= 0;
        const understeer = sameDirection && Math.abs(this.yawRate) < Math.abs(desiredYaw);
        if (understeer) {
          // Brake the inner rear wheel to add yaw toward the intended direction.
          const targetWheel = desiredYaw > 0 ? 2 : 3;
          this.escTarget[targetWheel] = Math.min(
            ASSIST.esc.maxBrakeTorque,
            magnitude * ASSIST.esc.yawErrorGain * ASSIST.esc.understeerBias,
          );
        } else {
          // Brake the outer front wheel to arrest oversteer / rotation.
          const targetWheel = this.yawRate > 0 ? 1 : 0;
          this.escTarget[targetWheel] = Math.min(
            ASSIST.esc.maxBrakeTorque,
            magnitude * ASSIST.esc.yawErrorGain * ASSIST.esc.oversteerBias,
          );
          targetThrottleCut = clamp(magnitude * ASSIST.esc.throttleCutGain, 0, 1) * ASSIST.esc.throttleCut;
        }
      }
    }

    const brakeRamp = (this.drifting ? DRIFT.escReleaseRate : ASSIST.esc.brakeRampRate) * dt;
    for (let i = 0; i < 4; i++) {
      this.escBrake[i] = moveToward(this.escBrake[i]!, this.escTarget[i]!, brakeRamp);
    }
    this.escThrottleCut = moveToward(this.escThrottleCut, targetThrottleCut, ASSIST.esc.throttleCutRamp * dt);
  }

  private resolveStaticCollisions(world: CollisionWorld, oldX: number, oldZ: number, oldHeading: number): void {
    const hit = this.capsuleHit;
    const found = world.sweepCapsule(
      oldX,
      oldZ,
      oldHeading,
      this.x,
      this.z,
      this.heading,
      this.capsuleX,
      this.capsuleY,
      this.capsuleCount,
      this.capsuleRadius,
      hit,
    );
    if (!found) return;

    const t = clamp(hit.t, 0, 1);
    const headingDelta = angleDelta(oldHeading, this.heading);
    const hitX = oldX + (this.x - oldX) * t + hit.nx * COLLISION.skin;
    const hitZ = oldZ + (this.z - oldZ) * t + hit.nz * COLLISION.skin;
    const hitHeading = wrapAngle(oldHeading + headingDelta * t);
    this.x = hitX;
    this.z = hitZ;
    this.heading = hitHeading;

    // World normal -> body local (forward, left).
    const sinH = Math.sin(hitHeading);
    const cosH = Math.cos(hitHeading);
    const nF = hit.nx * sinH + hit.nz * cosH;
    const nL = hit.nx * cosH - hit.nz * sinH;

    // Contact velocity at the circle center in local body coordinates.
    const rx = hit.circleX;
    const ry = hit.circleY;
    let vF = this.u - this.yawRate * ry;
    let vL = this.v + this.yawRate * rx;
    const normalSpeed = vF * nF + vL * nL;

    if (normalSpeed < 0) {
      const invMass = 1 / this.spec.mass;
      const invIzz = 1 / this.spec.yawInertia;
      const rCrossN = rx * nL - ry * nF;
      const denomN = invMass + rCrossN * rCrossN * invIzz;
      const normalImpulse = (-(1 + COLLISION.restitution) * normalSpeed) / denomN;
      this.u += normalImpulse * nF * invMass;
      this.v += normalImpulse * nL * invMass;
      this.yawRate += rCrossN * normalImpulse * invIzz;

      // Coulomb friction clamped by the normal impulse.
      vF = this.u - this.yawRate * ry;
      vL = this.v + this.yawRate * rx;
      const tF = -nL;
      const tL = nF;
      const tangentSpeed = vF * tF + vL * tL;
      const rCrossT = rx * tL - ry * tF;
      const denomT = invMass + rCrossT * rCrossT * invIzz;
      const maxFriction = COLLISION.friction * Math.abs(normalImpulse);
      const tangentImpulse = clamp(-tangentSpeed / denomT, -maxFriction, maxFriction);
      this.u += tangentImpulse * tF * invMass;
      this.v += tangentImpulse * tL * invMass;
      this.yawRate += rCrossT * tangentImpulse * invIzz;

      const impactSpeed = -normalSpeed;
      if (impactSpeed > this.lastCollisionSpeed || this.elapsed - this.lastCollisionTime > 0.35) {
        this.lastCollisionSpeed = impactSpeed;
      }
      this.collisionCount++;
      this.lastCollisionTime = this.elapsed;
    }
  }

  private stateIsFinite(): boolean {
    return (
      Number.isFinite(this.x) &&
      Number.isFinite(this.z) &&
      Number.isFinite(this.heading) &&
      Number.isFinite(this.u) &&
      Number.isFinite(this.v) &&
      Number.isFinite(this.yawRate) &&
      Number.isFinite(this.heave) &&
      Number.isFinite(this.pitch) &&
      Number.isFinite(this.roll) &&
      Number.isFinite(this.drivetrain.omegaE) &&
      Number.isFinite(this.wheels[0]!.omega) &&
      Number.isFinite(this.wheels[1]!.omega) &&
      Number.isFinite(this.wheels[2]!.omega) &&
      Number.isFinite(this.wheels[3]!.omega)
    );
  }
}

/** Fixed-step helper shared by tests and the main loop. */
export const FIXED_STEP_SECONDS = 1 / SIM.physicsHz;
