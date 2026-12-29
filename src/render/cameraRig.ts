import * as THREE from "three";
import { TUNING } from "../config/tuning";
import { clamp, damp, degToRad, smoothstep } from "../core/math";
import type { RenderPose } from "../physics/types";

const CAM = TUNING.camera;
const DRIFT_FOLLOW_MAX_RAD = degToRad(CAM.driftFollowMaxDeg);

/**
 * Spring-damped third-person chase camera with speed FOV, subtle shake and roll.
 * In grip driving it sits directly behind the car's heading; while the car is
 * sliding it swings part-way toward the direction of travel so a drift reads
 * as the car rotating in the frame (the Horizon chase-cam look).
 */
export class ChaseCameraRig {
  readonly camera: THREE.PerspectiveCamera;

  private readonly position = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly desiredPosition = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly lookScratch = new THREE.Vector3();
  private fov: number = CAM.baseFov;
  private impactShake = 0;
  private followSlip = 0;
  private initialised = false;

  constructor(aspect = 16 / 9) {
    this.camera = new THREE.PerspectiveCamera(CAM.baseFov, aspect, CAM.near, CAM.far);
    this.camera.rotation.order = "YXZ";
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Extra camera shake from a collision (strength in 0..1). */
  addImpact(strength: number): void {
    this.impactShake = Math.max(this.impactShake, clamp(strength, 0, 1));
  }

  private computeTargets(pose: RenderPose): void {
    const yaw = pose.heading + this.followSlip;
    const sinH = Math.sin(yaw);
    const cosH = Math.cos(yaw);
    // +X is the car's left in Three, so right = (-cosH, 0, sinH).
    const rightX = -cosH;
    const rightZ = sinH;
    const carY = pose.y;
    this.desiredPosition.set(
      pose.x - sinH * CAM.chaseDistance + rightX * CAM.chaseLateralShift,
      carY + CAM.chaseHeight,
      pose.z - cosH * CAM.chaseDistance + rightZ * CAM.chaseLateralShift,
    );
    this.desiredLook.set(
      pose.x + sinH * CAM.lookAhead,
      carY + CAM.lookHeight,
      pose.z + cosH * CAM.lookAhead,
    );
  }

  /** Teleport the camera behind the car without smoothing. */
  snap(pose: RenderPose): void {
    this.followSlip = 0;
    this.computeTargets(pose);
    this.position.copy(this.desiredPosition);
    this.look.copy(this.desiredLook);
    this.fov = CAM.baseFov;
    this.impactShake = 0;
    this.initialised = true;
    this.applyTransform(pose, 0);
  }

  /** Shift internal camera state by a world-origin delta (no visual jump). */
  shift(dx: number, dz: number): void {
    this.position.x -= dx;
    this.position.z -= dz;
    this.look.x -= dx;
    this.look.z -= dz;
    this.desiredPosition.x -= dx;
    this.desiredPosition.z -= dz;
    this.desiredLook.x -= dx;
    this.desiredLook.z -= dz;
    this.camera.position.x -= dx;
    this.camera.position.z -= dz;
  }

  /**
   * @param slipAngle body sideslip angle (rad); positive means the velocity is to
   *        the left of the heading, negative means the car is sliding right.
   */
  update(pose: RenderPose, speed: number, dt: number, time: number, slipAngle = 0): void {
    if (!this.initialised) {
      this.snap(pose);
      return;
    }
    const targetSlip = clamp(slipAngle, -DRIFT_FOLLOW_MAX_RAD, DRIFT_FOLLOW_MAX_RAD) * CAM.driftFollow;
    this.followSlip = damp(this.followSlip, targetSlip, CAM.driftFollowSmoothing, dt);
    this.computeTargets(pose);
    const posT = 1 - Math.exp(-CAM.positionSmoothing * dt);
    const lookT = 1 - Math.exp(-CAM.lookSmoothing * dt);
    this.position.lerp(this.desiredPosition, posT);
    this.look.lerp(this.desiredLook, lookT);

    const speedNorm = smoothstep(CAM.fovSpeedStart, CAM.fovSpeedEnd, Math.abs(speed));
    const targetFov = CAM.baseFov + (CAM.maxFov - CAM.baseFov) * speedNorm;
    this.fov = damp(this.fov, targetFov, 4.0, dt);
    this.impactShake = damp(this.impactShake, 0, 5.5, dt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();

    this.applyTransform(pose, speed, time);
  }

  private applyTransform(pose: RenderPose, speed: number, time = 0): void {
    const speedShake = smoothstep(CAM.shakeSpeedStart, CAM.shakeSpeedEnd, Math.abs(speed)) * CAM.shakeMax;
    const amplitude = speedShake + this.impactShake * 0.12;
    this.camera.position.copy(this.position);
    this.lookScratch.copy(this.look);
    if (amplitude > 1e-5) {
      const sx = Math.sin(time * 36.7) * 0.65 + Math.sin(time * 17.3 + 1.7) * 0.35;
      const sy = Math.sin(time * 43.1 + 0.6) * 0.7 + Math.sin(time * 23.9) * 0.3;
      this.camera.position.x += sx * amplitude;
      this.camera.position.y += sy * amplitude;
      this.lookScratch.x += sx * amplitude * 0.9;
      this.lookScratch.y += sy * amplitude * 0.9;
    }
    this.camera.lookAt(this.lookScratch);
    // Positive physics roll raises the car's left side, so the camera banks right (negative Z roll).
    this.camera.rotateZ(-pose.roll * CAM.rollFactor + Math.sin(time * 29.3) * amplitude * 0.35);
  }
}
