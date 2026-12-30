import * as THREE from "three";
import type { CarMaterials } from "./materials";

export interface WheelGeometrySet {
  readonly rimRadius: number;
  readonly hubHalfLength: number;
  readonly tyre: THREE.BufferGeometry;
  readonly rimBarrel: THREE.BufferGeometry;
  readonly spoke: THREE.BufferGeometry;
  readonly hub: THREE.BufferGeometry;
  readonly hubCap: THREE.BufferGeometry;
  readonly disc: THREE.BufferGeometry;
  readonly caliper: THREE.BufferGeometry;
}

export interface WheelVisual {
  readonly steer: THREE.Group;
  readonly spin: THREE.Group;
}

/**
 * Wheel geometry lives in a lathe frame whose axis is +Y; the visual wrapper
 * rotates that frame so the axle maps onto local +X (the physics wheel axle).
 */
export function createWheelGeometries(radius: number, width: number): WheelGeometrySet {
  const halfW = width * 0.5;
  const rimRadius = radius * 0.7;
  const rimHalf = halfW * 0.84;

  const tyreProfile: THREE.Vector2[] = [
    new THREE.Vector2(rimRadius + 0.004, -rimHalf),
    new THREE.Vector2(radius * 0.9, -halfW * 0.96),
    new THREE.Vector2(radius * 0.975, -halfW * 0.8),
    new THREE.Vector2(radius, -halfW * 0.38),
    new THREE.Vector2(radius, halfW * 0.38),
    new THREE.Vector2(radius * 0.975, halfW * 0.8),
    new THREE.Vector2(radius * 0.9, halfW * 0.96),
    new THREE.Vector2(rimRadius + 0.004, rimHalf),
  ];
  const tyre = new THREE.LatheGeometry(tyreProfile, 44);
  tyre.computeVertexNormals();

  const rimProfile: THREE.Vector2[] = [
    new THREE.Vector2(rimRadius * 0.9, -rimHalf * 1.01),
    new THREE.Vector2(rimRadius * 0.985, -halfW * 0.8),
    new THREE.Vector2(rimRadius * 0.985, -rimHalf * 0.45),
    new THREE.Vector2(rimRadius * 0.92, -rimHalf * 0.35),
    new THREE.Vector2(rimRadius * 0.92, rimHalf * 0.35),
    new THREE.Vector2(rimRadius * 0.985, rimHalf * 0.45),
    new THREE.Vector2(rimRadius * 0.985, halfW * 0.8),
    new THREE.Vector2(rimRadius * 0.9, rimHalf * 1.01),
  ];
  const rimBarrel = new THREE.LatheGeometry(rimProfile, 36);
  rimBarrel.computeVertexNormals();

  const spokeRaw = new THREE.CapsuleGeometry(0.023, rimRadius * 0.74, 3, 7);
  spokeRaw.rotateZ(-Math.PI / 2);
  spokeRaw.computeVertexNormals();

  const hub = new THREE.CylinderGeometry(rimRadius * 0.27, rimRadius * 0.34, width * 0.44, 20);
  const hubCap = new THREE.CylinderGeometry(rimRadius * 0.145, rimRadius * 0.155, 0.022, 16);
  const disc = new THREE.CylinderGeometry(rimRadius * 0.8, rimRadius * 0.8, 0.03, 32);
  const caliperRaw = new THREE.CapsuleGeometry(0.05, 0.125, 4, 9);
  caliperRaw.rotateX(Math.PI / 2);

  return {
    rimRadius,
    hubHalfLength: width * 0.22,
    tyre,
    rimBarrel,
    spoke: spokeRaw,
    hub,
    hubCap,
    disc,
    caliper: caliperRaw,
  };
}

export function disposeWheelGeometries(set: WheelGeometrySet): void {
  set.tyre.dispose();
  set.rimBarrel.dispose();
  set.spoke.dispose();
  set.hub.dispose();
  set.hubCap.dispose();
  set.disc.dispose();
  set.caliper.dispose();
}

/** Creates one wheel: steering pivot -> spinning hub -> lathe frame. */
export function createWheelVisual(set: WheelGeometrySet, materials: CarMaterials): WheelVisual {
  const steer = new THREE.Group();
  steer.name = "WheelSteer";
  const spin = new THREE.Group();
  spin.name = "WheelSpin";
  steer.add(spin);

  const latheFrame = new THREE.Group();
  latheFrame.rotation.z = -Math.PI / 2;
  spin.add(latheFrame);

  const tyre = new THREE.Mesh(set.tyre, materials.rubber);
  tyre.castShadow = true;
  tyre.receiveShadow = true;
  latheFrame.add(tyre);

  const barrel = new THREE.Mesh(set.rimBarrel, materials.rim);
  barrel.castShadow = false;
  latheFrame.add(barrel);

  // Brake disc and hub spin with the wheel.
  const disc = new THREE.Mesh(set.disc, materials.disc);
  disc.position.y = 0.0;
  latheFrame.add(disc);

  const hub = new THREE.Mesh(set.hub, materials.rim);
  hub.castShadow = false;
  latheFrame.add(hub);

  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(set.hubCap, materials.emblem);
    cap.position.y = side * (set.hubHalfLength + 0.009);
    latheFrame.add(cap);
  }

  // Five twin spokes (ten blades) with a small twist for visual depth.
  const spokeRadius = set.rimRadius * 0.53;
  for (let pair = 0; pair < 5; pair++) {
    for (const offset of [-0.115, 0.115]) {
      const angle = (pair / 5) * Math.PI * 2 + offset;
      const spoke = new THREE.Mesh(set.spoke, materials.rim);
      spoke.position.set(Math.cos(angle) * spokeRadius, 0, -Math.sin(angle) * spokeRadius);
      spoke.rotation.y = angle;
      spoke.scale.set(1, 0.78, 0.88);
      spoke.castShadow = false;
      latheFrame.add(spoke);
    }
  }

  // Brake caliper is fixed to the upright, so it does not spin.
  const caliper = new THREE.Mesh(set.caliper, materials.caliper);
  caliper.position.set(0, set.rimRadius * 0.62, 0.06);
  caliper.castShadow = false;
  steer.add(caliper);

  return { steer, spin };
}
