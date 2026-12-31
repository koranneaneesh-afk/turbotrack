import * as THREE from "three";
import type { CarMaterials } from "./materials";

export type WheelStyleKey = "twin5" | "mesh" | "five" | "turbine" | "split5" | "aero" | "classic5" | "rally6" | "twin7" | "steel";

export interface WheelStyleSpec {
  /** Number of spoke groups (pairs when `pairs` is set). */
  readonly spokes: number;
  readonly pairs: boolean;
  /** Angular spread of a pair, or sweep of a single blade around its own axis. */
  readonly twist: number;
  /** Blade radius as a fraction of the rim radius. */
  readonly bladeWidth: number;
  /** Blade cylinder length as a fraction of the rim radius. */
  readonly bladeLength: number;
  /** Radial position of the blade centre as a fraction of the rim radius. */
  readonly bladeRadiusPos: number;
  /** Blade thickness multiplier along the wheel axis. */
  readonly bladeDepth: number;
  /** Rim radius as a fraction of the tyre radius. */
  readonly rimRatio: number;
  readonly hubRatio: number;
  /** Rim barrel half width as a fraction of the tyre half width. */
  readonly rimDepth: number;
  /** Render the blades in the dark trim material (steel wheel slots). */
  readonly darkBlades?: boolean;
}

export const WHEEL_STYLES: Readonly<Record<WheelStyleKey, WheelStyleSpec>> = {
  twin5: { spokes: 5, pairs: true, twist: 0.115, bladeWidth: 0.095, bladeLength: 0.74, bladeRadiusPos: 0.53, bladeDepth: 0.78, rimRatio: 0.7, hubRatio: 0.3, rimDepth: 0.84 },
  mesh: { spokes: 9, pairs: true, twist: 0.14, bladeWidth: 0.058, bladeLength: 0.8, bladeRadiusPos: 0.55, bladeDepth: 0.7, rimRatio: 0.72, hubRatio: 0.24, rimDepth: 0.86 },
  five: { spokes: 5, pairs: false, twist: 0, bladeWidth: 0.15, bladeLength: 0.72, bladeRadiusPos: 0.52, bladeDepth: 0.86, rimRatio: 0.68, hubRatio: 0.3, rimDepth: 0.82 },
  turbine: { spokes: 11, pairs: false, twist: 0.42, bladeWidth: 0.072, bladeLength: 0.88, bladeRadiusPos: 0.58, bladeDepth: 0.6, rimRatio: 0.75, hubRatio: 0.22, rimDepth: 0.88 },
  split5: { spokes: 5, pairs: true, twist: 0.22, bladeWidth: 0.074, bladeLength: 0.78, bladeRadiusPos: 0.52, bladeDepth: 0.72, rimRatio: 0.71, hubRatio: 0.26, rimDepth: 0.85 },
  aero: { spokes: 7, pairs: false, twist: 0.3, bladeWidth: 0.17, bladeLength: 0.86, bladeRadiusPos: 0.57, bladeDepth: 0.55, rimRatio: 0.765, hubRatio: 0.2, rimDepth: 0.9 },
  classic5: { spokes: 5, pairs: false, twist: 0, bladeWidth: 0.082, bladeLength: 0.7, bladeRadiusPos: 0.52, bladeDepth: 0.8, rimRatio: 0.69, hubRatio: 0.34, rimDepth: 0.8 },
  rally6: { spokes: 6, pairs: false, twist: 0, bladeWidth: 0.12, bladeLength: 0.73, bladeRadiusPos: 0.52, bladeDepth: 0.9, rimRatio: 0.67, hubRatio: 0.31, rimDepth: 0.84 },
  twin7: { spokes: 7, pairs: true, twist: 0.1, bladeWidth: 0.058, bladeLength: 0.84, bladeRadiusPos: 0.56, bladeDepth: 0.7, rimRatio: 0.74, hubRatio: 0.23, rimDepth: 0.87 },
  steel: { spokes: 8, pairs: false, twist: 0, bladeWidth: 0.085, bladeLength: 0.26, bladeRadiusPos: 0.34, bladeDepth: 0.7, rimRatio: 0.62, hubRatio: 0.42, rimDepth: 0.78, darkBlades: true },
};

export interface WheelGeometrySet {
  readonly style: WheelStyleSpec;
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
export function createWheelGeometries(radius: number, width: number, styleKey: WheelStyleKey = "twin5"): WheelGeometrySet {
  const style = WHEEL_STYLES[styleKey];
  const halfW = width * 0.5;
  const rimRadius = radius * style.rimRatio;
  const rimHalf = halfW * style.rimDepth;

  const tyreProfile: THREE.Vector2[] = [
    new THREE.Vector2(rimRadius + 0.004, -halfW * 0.9),
    new THREE.Vector2(radius * 0.9, -halfW * 0.96),
    new THREE.Vector2(radius * 0.975, -halfW * 0.8),
    new THREE.Vector2(radius, -halfW * 0.38),
    new THREE.Vector2(radius, halfW * 0.38),
    new THREE.Vector2(radius * 0.975, halfW * 0.8),
    new THREE.Vector2(radius * 0.9, halfW * 0.96),
    new THREE.Vector2(rimRadius + 0.004, halfW * 0.9),
  ];
  const tyre = new THREE.LatheGeometry(tyreProfile, 44);
  tyre.computeVertexNormals();

  const rimProfile: THREE.Vector2[] = [
    new THREE.Vector2(rimRadius * 0.9, -rimHalf * 1.01),
    new THREE.Vector2(rimRadius * 0.985, -rimHalf),
    new THREE.Vector2(rimRadius * 0.985, -rimHalf * 0.55),
    new THREE.Vector2(rimRadius * 0.92, -rimHalf * 0.42),
    new THREE.Vector2(rimRadius * 0.92, rimHalf * 0.42),
    new THREE.Vector2(rimRadius * 0.985, rimHalf * 0.55),
    new THREE.Vector2(rimRadius * 0.985, rimHalf),
    new THREE.Vector2(rimRadius * 0.9, rimHalf * 1.01),
  ];
  const rimBarrel = new THREE.LatheGeometry(rimProfile, 36);
  rimBarrel.computeVertexNormals();

  const spokeRaw = new THREE.CapsuleGeometry(rimRadius * style.bladeWidth, rimRadius * style.bladeLength, 3, 8);
  spokeRaw.rotateZ(-Math.PI / 2);
  spokeRaw.computeVertexNormals();

  const hub = new THREE.CylinderGeometry(rimRadius * style.hubRatio, rimRadius * (style.hubRatio + 0.06), width * 0.44, 20);
  const hubCap = new THREE.CylinderGeometry(rimRadius * style.hubRatio * 0.55, rimRadius * style.hubRatio * 0.6, 0.022, 16);
  const disc = new THREE.CylinderGeometry(rimRadius * 0.8, rimRadius * 0.8, 0.03, 32);
  const caliperRaw = new THREE.CapsuleGeometry(0.05, 0.125, 4, 9);
  caliperRaw.rotateX(Math.PI / 2);

  return {
    style,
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
  const style = set.style;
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

  // Spokes are laid out by the per-car wheel style.
  const bladeMaterial = style.darkBlades ? materials.glossBlack : materials.rim;
  const spokeRadius = set.rimRadius * style.bladeRadiusPos;
  const bladeCount = style.pairs ? style.spokes * 2 : style.spokes;
  for (let i = 0; i < bladeCount; i++) {
    let angle: number;
    let sweep: number;
    if (style.pairs) {
      const pair = Math.floor(i / 2);
      const offset = i % 2 === 0 ? -style.twist : style.twist;
      angle = (pair / style.spokes) * Math.PI * 2 + offset;
      sweep = 0;
    } else {
      angle = (i / style.spokes) * Math.PI * 2;
      sweep = style.twist;
    }
    const spoke = new THREE.Mesh(set.spoke, bladeMaterial);
    spoke.position.set(Math.cos(angle) * spokeRadius, 0, -Math.sin(angle) * spokeRadius);
    spoke.rotation.y = angle + sweep;
    spoke.scale.set(1, style.bladeDepth, 0.9);
    spoke.castShadow = false;
    latheFrame.add(spoke);
  }

  // Brake caliper is fixed to the upright, so it does not spin.
  const caliper = new THREE.Mesh(set.caliper, materials.caliper);
  caliper.position.set(0, set.rimRadius * 0.62, 0.06);
  caliper.castShadow = false;
  steer.add(caliper);

  return { steer, spin };
}
