import * as THREE from "three";
import { TUNING } from "../config/tuning";
import { catmullRom, lerp } from "../core/math";
import type { RenderPose, WheelState } from "../physics/types";
import type { CarSpec } from "./types";
import { createCarMaterials, type CarMaterialSet } from "./materials";
import { createGlowTexture } from "../render/proceduralTextures";
import {
  createWheelGeometries,
  createWheelVisual,
  disposeWheelGeometries,
  type WheelGeometrySet,
  type WheelVisual,
} from "./wheelFactory";

const RENDER = TUNING.render;

export interface CarVisual {
  readonly root: THREE.Group;
  readonly body: THREE.Group;
  readonly wheels: readonly WheelVisual[];
  /** Apply an interpolated physics pose and brake state to the visual rig. */
  update(pose: RenderPose, wheels: readonly WheelState[], braking: boolean): void;
  dispose(): void;
}

interface BodyStation {
  z: number;
  hw: number;
  bottom: number;
  top: number;
  exponent: number;
}

interface CanopyStation {
  z: number;
  hw: number;
  yBase: number;
  height: number;
  exponent: number;
}

function smoothScalars<T extends { z: number }>(
  source: readonly T[],
  subdivisions: number,
  interpolate: (a: T, b: T, c: T, d: T, t: number) => T,
): T[] {
  const n = source.length;
  const result: T[] = [];
  const pick = (i: number): T => source[Math.max(0, Math.min(n - 1, i))]!;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pick(i - 1);
    const p1 = pick(i);
    const p2 = pick(i + 1);
    const p3 = pick(i + 2);
    for (let j = 0; j < subdivisions; j++) {
      result.push(interpolate(p0, p1, p2, p3, j / subdivisions));
    }
  }
  result.push({ ...source[n - 1]! });
  return result;
}

/** Lower body tables: z (rear -> front), half width, sill height, deck height, superellipse power. */
const BODY_STATIONS: readonly BodyStation[] = [
  { z: -2.31, hw: 0.6, bottom: 0.35, top: 0.72, exponent: 2.5 },
  { z: -2.2, hw: 0.79, bottom: 0.26, top: 0.8, exponent: 3.1 },
  { z: -1.85, hw: 0.825, bottom: 0.21, top: 0.865, exponent: 3.3 },
  { z: -1.42, hw: 0.815, bottom: 0.19, top: 0.87, exponent: 3.3 },
  { z: -0.8, hw: 0.805, bottom: 0.18, top: 0.855, exponent: 3.2 },
  { z: -0.1, hw: 0.795, bottom: 0.17, top: 0.835, exponent: 3.1 },
  { z: 0.55, hw: 0.8, bottom: 0.17, top: 0.82, exponent: 3.1 },
  { z: 1.25, hw: 0.81, bottom: 0.18, top: 0.805, exponent: 3.2 },
  { z: 1.8, hw: 0.775, bottom: 0.22, top: 0.745, exponent: 3.0 },
  { z: 2.2, hw: 0.7, bottom: 0.27, top: 0.665, exponent: 2.7 },
  { z: 2.31, hw: 0.56, bottom: 0.35, top: 0.585, exponent: 2.3 },
];

const CANOPY_STATIONS: readonly CanopyStation[] = [
  { z: -1.68, hw: 0.66, yBase: 0.79, height: 0.025, exponent: 2.6 },
  { z: -1.42, hw: 0.73, yBase: 0.79, height: 0.17, exponent: 2.8 },
  { z: -1.05, hw: 0.765, yBase: 0.79, height: 0.36, exponent: 2.9 },
  { z: -0.62, hw: 0.78, yBase: 0.79, height: 0.47, exponent: 2.9 },
  { z: -0.2, hw: 0.78, yBase: 0.79, height: 0.5, exponent: 2.8 },
  { z: 0.15, hw: 0.77, yBase: 0.785, height: 0.4, exponent: 2.7 },
  { z: 0.56, hw: 0.73, yBase: 0.78, height: 0.21, exponent: 2.6 },
  { z: 0.88, hw: 0.66, yBase: 0.775, height: 0.03, exponent: 2.5 },
];

function smoothBodyStations(): BodyStation[] {
  return smoothScalars(BODY_STATIONS, 3, (p0, p1, p2, p3, t) => ({
    z: lerp(p1.z, p2.z, t),
    hw: Math.max(0.1, catmullRom(p0.hw, p1.hw, p2.hw, p3.hw, t)),
    bottom: Math.max(0.1, catmullRom(p0.bottom, p1.bottom, p2.bottom, p3.bottom, t)),
    top: Math.max(0.2, catmullRom(p0.top, p1.top, p2.top, p3.top, t)),
    exponent: Math.max(2.0, catmullRom(p0.exponent, p1.exponent, p2.exponent, p3.exponent, t)),
  })).map((s) => ({ ...s, top: Math.max(s.top, s.bottom + 0.08) }));
}

function smoothCanopyStations(): CanopyStation[] {
  // The parameter order is custom because z is shared; adapt via a wrapper record.
  const wrapped = CANOPY_STATIONS.map((s) => ({ ...s }));
  return smoothScalars(wrapped, 2, (p0, p1, p2, p3, t) => ({
    z: lerp(p1.z, p2.z, t),
    hw: Math.max(0.1, catmullRom(p0.hw, p1.hw, p2.hw, p3.hw, t)),
    yBase: catmullRom(p0.yBase, p1.yBase, p2.yBase, p3.yBase, t),
    height: Math.max(0.012, catmullRom(p0.height, p1.height, p2.height, p3.height, t)),
    exponent: Math.max(2.0, catmullRom(p0.exponent, p1.exponent, p2.exponent, p3.exponent, t)),
  }));
}

function superellipse(theta: number, hw: number, yc: number, hh: number, exponent: number): [number, number] {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const e = 2 / exponent;
  const x = hw * Math.sign(c) * Math.pow(Math.abs(c), e);
  const y = yc + hh * Math.sign(s) * Math.pow(Math.abs(s), e);
  return [x, y];
}

/** Closed lofted shell for the lower body with smooth vertex normals and end caps. */
function buildBodyGeometry(stations: readonly BodyStation[], ringK: number): THREE.BufferGeometry {
  const rows = stations.length;
  const positions = new Float32Array((rows * ringK + 2) * 3);
  for (let i = 0; i < rows; i++) {
    const s = stations[i]!;
    const yc = (s.bottom + s.top) * 0.5;
    const hh = (s.top - s.bottom) * 0.5;
    for (let k = 0; k < ringK; k++) {
      const theta = (k / ringK) * Math.PI * 2;
      const [x, y] = superellipse(theta, s.hw, yc, hh, s.exponent);
      const o = (i * ringK + k) * 3;
      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = s.z;
    }
  }
  const rearCenter = rows * ringK;
  const frontCenter = rearCenter + 1;
  const first = stations[0]!;
  const last = stations[rows - 1]!;
  positions[rearCenter * 3] = 0;
  positions[rearCenter * 3 + 1] = (first.bottom + first.top) * 0.5;
  positions[rearCenter * 3 + 2] = first.z - 0.015;
  positions[frontCenter * 3] = 0;
  positions[frontCenter * 3 + 1] = (last.bottom + last.top) * 0.5;
  positions[frontCenter * 3 + 2] = last.z + 0.012;

  const indices: number[] = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let k = 0; k < ringK; k++) {
      const kNext = (k + 1) % ringK;
      const a = i * ringK + k;
      const b = i * ringK + kNext;
      const c = (i + 1) * ringK + k;
      const d = (i + 1) * ringK + kNext;
      indices.push(a, b, c, b, d, c);
    }
  }
  // Front cap (+Z).
  for (let k = 0; k < ringK; k++) {
    const kNext = (k + 1) % ringK;
    indices.push(frontCenter, (rows - 1) * ringK + k, (rows - 1) * ringK + kNext);
    indices.push(rearCenter, kNext, k);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Canopy loft split into glass (group 0) and painted roof panel (group 1). */
function buildCanopyGeometry(stations: readonly CanopyStation[], ringK: number): THREE.BufferGeometry {
  const rows = stations.length;
  const positions = new Float32Array((rows * ringK + 2) * 3);
  for (let i = 0; i < rows; i++) {
    const s = stations[i]!;
    const yc = s.yBase + s.height * 0.5;
    const hh = s.height * 0.5;
    for (let k = 0; k < ringK; k++) {
      const theta = (k / ringK) * Math.PI * 2;
      const [x, y] = superellipse(theta, s.hw, yc, hh, s.exponent);
      const o = (i * ringK + k) * 3;
      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = s.z;
    }
  }
  const rearCenter = rows * ringK;
  const frontCenter = rearCenter + 1;
  const first = stations[0]!;
  const last = stations[rows - 1]!;
  positions[rearCenter * 3] = 0;
  positions[rearCenter * 3 + 1] = first.yBase + first.height * 0.5;
  positions[rearCenter * 3 + 2] = first.z - 0.01;
  positions[frontCenter * 3] = 0;
  positions[frontCenter * 3 + 1] = last.yBase + last.height * 0.5;
  positions[frontCenter * 3 + 2] = last.z + 0.01;

  const glassIndices: number[] = [];
  const roofIndices: number[] = [];
  const v = (i: number, k: number): [number, number, number] => {
    const o = (i * ringK + (k % ringK)) * 3;
    return [positions[o]!, positions[o + 1]!, positions[o + 2]!];
  };
  const roofStartZ = -1.08;
  const roofEndZ = -0.16;
  for (let i = 0; i < rows - 1; i++) {
    for (let k = 0; k < ringK; k++) {
      const a = i * ringK + k;
      const b = i * ringK + ((k + 1) % ringK);
      const c = (i + 1) * ringK + k;
      const d = (i + 1) * ringK + ((k + 1) % ringK);
      const pa = v(i, k);
      const pb = v(i, k + 1);
      const pc = v(i + 1, k);
      const pd = v(i + 1, k + 1);
      // Quad normal from the diagonals.
      const ux = pc[0] - pb[0];
      const uy = pc[1] - pb[1];
      const uz = pc[2] - pb[2];
      const vx = pd[0] - pa[0];
      const vy = pd[1] - pa[1];
      const vz = pd[2] - pa[2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      const centroidZ = (pa[2] + pb[2] + pc[2] + pd[2]) * 0.25;
      const centroidX = (pa[0] + pb[0] + pc[0] + pd[0]) * 0.25;
      const isRoof =
        centroidZ > roofStartZ &&
        centroidZ < roofEndZ &&
        ny / len > 0.42 &&
        Math.abs(centroidX) < 0.6;
      const target = isRoof ? roofIndices : glassIndices;
      target.push(a, b, c, b, d, c);
    }
  }
  // End caps (glass).
  for (let k = 0; k < ringK; k++) {
    const kNext = (k + 1) % ringK;
    glassIndices.push(frontCenter, (rows - 1) * ringK + k, (rows - 1) * ringK + kNext);
    glassIndices.push(rearCenter, kNext, k);
  }

  const indices = [...glassIndices, ...roofIndices];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.addGroup(0, glassIndices.length, 0);
  geometry.addGroup(glassIndices.length, roofIndices.length, 1);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Builds the original Kestrel Vanta R procedural coupe from lofted splines and lathes. */
export function createProceduralCar(spec: CarSpec): CarVisual {
  const root = new THREE.Group();
  root.name = `${spec.manufacturer} ${spec.name}`;

  const materialSet: CarMaterialSet = createCarMaterials(spec);
  const materials = materialSet.materials;
  const glowTexture = createGlowTexture();
  const geometries: THREE.BufferGeometry[] = [];
  const wheelGeometrySets: WheelGeometrySet[] = [];
  const extraMaterials: THREE.Material[] = [];

  const ownGeometry = <T extends THREE.BufferGeometry>(geometry: T): T => {
    geometries.push(geometry);
    return geometry;
  };
  const ownMaterial = <T extends THREE.Material>(material: T): T => {
    extraMaterials.push(material);
    return material;
  };

  const cg = spec.cgHeight;
  const body = new THREE.Group();
  body.name = "SprungBody";
  body.position.y = cg;
  root.add(body);
  // All body parts are authored in ground coordinates, then shifted by -cg so
  // the sprung body pivots around its centre of gravity.
  const shell = new THREE.Group();
  shell.position.y = -cg;
  body.add(shell);

  const addShellMesh = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material | THREE.Material[],
    castShadow = true,
    receiveShadow = false,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    shell.add(mesh);
    return mesh;
  };

  // --------------------------------------------------------------- Body shell
  const bodyStations = smoothBodyStations();
  const bodyGeometry = ownGeometry(buildBodyGeometry(bodyStations, 32));
  const bodyMesh = addShellMesh(bodyGeometry, materials.paint);
  bodyMesh.name = "BodyLower";

  // Canopy: group 0 glass, group 1 painted roof.
  const canopyStations = smoothCanopyStations();
  const canopyGeometry = ownGeometry(buildCanopyGeometry(canopyStations, 28));
  const canopyMesh = addShellMesh(canopyGeometry, [materials.glass, materials.paint], false);
  canopyMesh.name = "Canopy";
  canopyMesh.renderOrder = 2;

  // Roof edge rails give the canopy a crisper silhouette.
  const roofRailGeometry = ownGeometry(new THREE.CapsuleGeometry(0.021, 0.92, 3, 8));
  roofRailGeometry.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const rail = addShellMesh(roofRailGeometry, materials.paint, false);
    rail.position.set(side * 0.55, 1.25, -0.52);
    rail.rotation.x = -0.035;
    rail.scale.set(1, 0.8, 1);
  }

  // -------------------------------------------------- Wide-body wheel arches
  const archGeometryFront = ownGeometry(new THREE.TorusGeometry(0.445, 0.074, 10, 26, Math.PI));
  archGeometryFront.rotateY(Math.PI / 2);
  const archGeometryRear = ownGeometry(new THREE.TorusGeometry(0.455, 0.08, 10, 26, Math.PI));
  archGeometryRear.rotateY(Math.PI / 2);

  // ------------------------------------------------------------- Aero / trim
  const splitterGeometry = ownGeometry(new THREE.CapsuleGeometry(0.034, 1.34, 4, 10));
  splitterGeometry.rotateZ(Math.PI / 2);
  const splitter = addShellMesh(splitterGeometry, materials.trim);
  splitter.position.set(0, 0.155, 2.14);
  splitter.scale.set(1, 1, 2.1);

  const skirtGeometry = ownGeometry(new THREE.CapsuleGeometry(0.038, 2.18, 4, 10));
  skirtGeometry.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const skirt = addShellMesh(skirtGeometry, materials.trim);
    skirt.position.set(side * 0.805, 0.165, -0.02);
    skirt.scale.set(1.15, 1, 1);
  }

  const diffuserGeometry = ownGeometry(new THREE.CapsuleGeometry(0.048, 1.16, 4, 10));
  diffuserGeometry.rotateZ(Math.PI / 2);
  const diffuser = addShellMesh(diffuserGeometry, materials.trim);
  diffuser.position.set(0, 0.24, -2.19);
  diffuser.scale.set(1, 0.9, 2.2);

  // Rear wing: twin risers, blade and rounded endplates.
  const riserGeometry = ownGeometry(new THREE.CapsuleGeometry(0.024, 0.1, 3, 8));
  for (const side of [-1, 1]) {
    const riser = addShellMesh(riserGeometry, materials.trim);
    riser.position.set(side * 0.52, 0.915, -2.0);
    riser.rotation.x = -0.22;
  }
  const bladeGeometry = ownGeometry(new THREE.CapsuleGeometry(0.038, 1.34, 4, 12));
  bladeGeometry.rotateZ(Math.PI / 2);
  const blade = addShellMesh(bladeGeometry, materials.paint);
  blade.position.set(0, 0.995, -2.06);
  blade.rotation.x = 0.1;
  blade.scale.set(1, 0.8, 2.0);
  const endplateGeometry = ownGeometry(new THREE.SphereGeometry(1, 16, 10));
  for (const side of [-1, 1]) {
    const endplate = addShellMesh(endplateGeometry, materials.paint);
    endplate.position.set(side * 0.7, 1.0, -2.06);
    endplate.scale.set(0.028, 0.075, 0.16);
  }

  // Front grille and brake ducts.
  const grilleGeometry = ownGeometry(new THREE.SphereGeometry(1, 20, 12));
  const grille = addShellMesh(grilleGeometry, materials.trim);
  grille.position.set(0, 0.37, 2.225);
  grille.scale.set(0.38, 0.085, 0.1);
  for (const side of [-1, 1]) {
    const duct = addShellMesh(grilleGeometry, materials.trim);
    duct.position.set(side * 0.54, 0.355, 2.16);
    duct.scale.set(0.16, 0.07, 0.09);
  }

  // Headlight housings and emissive lenses.
  const lensSphere = ownGeometry(new THREE.SphereGeometry(1, 20, 12));
  for (const side of [-1, 1]) {
    const housing = addShellMesh(lensSphere, materials.trim, false);
    housing.position.set(side * 0.5, 0.655, 2.055);
    housing.rotation.y = side * -0.25;
    housing.rotation.x = -0.28;
    housing.scale.set(0.19, 0.075, 0.105);
    const lens = addShellMesh(lensSphere, materials.headLens, false);
    lens.position.set(side * 0.51, 0.667, 2.095);
    lens.rotation.y = side * -0.25;
    lens.rotation.x = -0.28;
    lens.scale.set(0.15, 0.048, 0.075);
    const indicator = addShellMesh(lensSphere, materials.caliper, false);
    indicator.position.set(side * 0.68, 0.6, 1.985);
    indicator.rotation.y = side * -0.45;
    indicator.scale.set(0.055, 0.026, 0.05);
  }

  // Rear lighting signature.
  const tailBarGeometry = ownGeometry(new THREE.CapsuleGeometry(0.065, 0.3, 5, 14));
  tailBarGeometry.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    const bar = addShellMesh(tailBarGeometry, materials.tailLens, false);
    bar.position.set(side * 0.44, 0.675, -2.268);
    bar.scale.set(1.0, 0.82, 0.6);
    const reverse = addShellMesh(lensSphere, materials.reverseLens, false);
    reverse.position.set(side * 0.23, 0.61, -2.3);
    reverse.scale.set(0.075, 0.03, 0.03);
  }
  const centerTailGeometry = ownGeometry(new THREE.CapsuleGeometry(0.022, 0.5, 4, 10));
  centerTailGeometry.rotateZ(Math.PI / 2);
  const centerTail = addShellMesh(centerTailGeometry, materials.tailLens, false);
  centerTail.position.set(0, 0.7, -2.298);

  // Emblem on the nose.
  const emblem = addShellMesh(lensSphere, materials.emblem, false);
  emblem.position.set(0, 0.61, 2.29);
  emblem.scale.set(0.045, 0.022, 0.012);

  // Side mirrors.
  const mirrorStalkGeometry = ownGeometry(new THREE.CapsuleGeometry(0.017, 0.07, 3, 8));
  for (const side of [-1, 1]) {
    const cap = addShellMesh(lensSphere, materials.paint);
    cap.position.set(side * 0.935, 0.925, 0.56);
    cap.scale.set(0.115, 0.07, 0.085);
    const glassFace = addShellMesh(lensSphere, materials.trim, false);
    glassFace.position.set(side * 0.935, 0.922, 0.505);
    glassFace.scale.set(0.085, 0.048, 0.02);
    const stalk = addShellMesh(mirrorStalkGeometry, materials.trim, false);
    stalk.position.set(side * 0.85, 0.885, 0.57);
    stalk.rotation.z = side * 1.05;
  }

  // Rear licence plate and exhausts.
  const plateGeometry = ownGeometry(new THREE.PlaneGeometry(0.5, 0.125));
  const plateMesh = addShellMesh(plateGeometry, materials.plate, false);
  plateMesh.position.set(0, 0.475, -2.302);
  plateMesh.rotation.y = Math.PI;

  const exhaustGeometry = ownGeometry(new THREE.CylinderGeometry(0.048, 0.056, 0.24, 16, 1, true));
  const exhaustInside = ownGeometry(new THREE.CircleGeometry(0.044, 16));
  for (const side of [-1, 1]) {
    const pipe = addShellMesh(exhaustGeometry, materials.chrome, false);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(side * 0.35, 0.245, -2.3);
    const inner = addShellMesh(exhaustInside, materials.darkPlastic, false);
    inner.position.set(side * 0.35, 0.245, -2.425);
    inner.rotation.y = Math.PI;
  }

  // Underbody pan keeps low camera angles from seeing through the loft.
  const panGeometry = ownGeometry(new THREE.CapsuleGeometry(0.38, 2.5, 4, 12));
  panGeometry.rotateX(Math.PI / 2);
  const pan = addShellMesh(panGeometry, materials.darkPlastic, false);
  pan.position.set(0, 0.175, -0.05);
  pan.scale.set(1.85, 1, 0.22);

  // ----------------------------------------------------- Headlight spotlights
  const headlightSpec = RENDER.headlights;
  const glowSpriteMaterial = ownMaterial(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xffffff,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  const headGlowMaterials: THREE.SpriteMaterial[] = [];
  const tailGlowMaterials: THREE.SpriteMaterial[] = [];

  for (const side of [-1, 1]) {
    const spot = new THREE.SpotLight(
      headlightSpec.color,
      headlightSpec.intensity,
      headlightSpec.distance,
      headlightSpec.angle,
      headlightSpec.penumbra,
      headlightSpec.decay,
    );
    spot.position.set(side * 0.52, 0.665, 2.07);
    const target = new THREE.Object3D();
    target.position.set(side * 0.4, headlightSpec.targetY, 2.07 + headlightSpec.targetZ);
    shell.add(spot);
    shell.add(target);
    spot.target = target;

    // Reuse a single material per lamp colour; sprites are cheap.
    const headGlowMat = ownMaterial(glowSpriteMaterial.clone());
    headGlowMat.color.set(0xfff0d2);
    headGlowMat.opacity = 0.62;
    headGlowMaterials.push(headGlowMat);
    const headGlow = new THREE.Sprite(headGlowMat);
    headGlow.position.set(side * 0.53, 0.675, 2.14);
    const hs = RENDER.taillights.headlightGlowSize;
    headGlow.scale.set(hs * 0.82, hs, 1);
    shell.add(headGlow);

    const tailGlowMat = ownMaterial(glowSpriteMaterial.clone());
    tailGlowMat.color.set(0xff2848);
    tailGlowMat.opacity = 0.5;
    tailGlowMaterials.push(tailGlowMat);
    const tailGlow = new THREE.Sprite(tailGlowMat);
    tailGlow.position.set(side * 0.45, 0.68, -2.34);
    const ts = RENDER.taillights.glowSize;
    tailGlow.scale.set(ts * 1.55, ts * 0.85, 1);
    shell.add(tailGlow);
  }

  // ------------------------------------------------------------------- Wheels
  const a = spec.wheelbase * (1 - spec.weightDistributionFront);
  const b = spec.wheelbase - a;
  const halfTrackF = spec.trackFront * 0.5;
  const halfTrackR = spec.trackRear * 0.5;
  const frontSet = createWheelGeometries(spec.wheelRadius, spec.wheelWidthFront);
  const rearSet = createWheelGeometries(spec.wheelRadius, spec.wheelWidthRear);
  wheelGeometrySets.push(frontSet, rearSet);

  const wheelSpecs: { x: number; z: number; front: boolean; set: WheelGeometrySet }[] = [
    { x: halfTrackF, z: a, front: true, set: frontSet },
    { x: -halfTrackF, z: a, front: true, set: frontSet },
    { x: halfTrackR, z: -b, front: false, set: rearSet },
    { x: -halfTrackR, z: -b, front: false, set: rearSet },
  ];
  const wheels: WheelVisual[] = [];
  for (const ws of wheelSpecs) {
    const visual = createWheelVisual(ws.set, materials);
    visual.steer.position.set(ws.x, spec.wheelRadius, ws.z);
    root.add(visual.steer);
    wheels.push(visual);

    // Flared arch above this wheel.
    const side = Math.sign(ws.x);
    const arch = addShellMesh(ws.front ? archGeometryFront : archGeometryRear, materials.paint);
    arch.position.set(side * (Math.abs(ws.x) + (ws.front ? 0.032 : 0.028)), spec.wheelRadius, ws.z);
    arch.scale.set(ws.front ? 1.52 : 1.58, 1, 1);
  }

  // ---------------------------------------------------------------- Behaviour
  const update = (pose: RenderPose, wheelStates: readonly WheelState[], braking: boolean): void => {
    root.position.set(pose.x, 0, pose.z);
    root.rotation.y = pose.heading;
    body.position.y = cg + pose.heave;
    body.rotation.x = -pose.pitch;
    body.rotation.z = pose.roll;
    for (let i = 0; i < wheels.length; i++) {
      const visual = wheels[i]!;
      const state = wheelStates[i];
      visual.steer.rotation.y = state ? state.steerAngle : 0;
      visual.spin.rotation.x = pose.wheelSpin[i] ?? 0;
    }
    const brakeGlow = braking ? 1 : 0;
    for (const mat of tailGlowMaterials) mat.opacity = braking ? 0.95 : 0.46;
    materials.tailLens.emissiveIntensity = 1.9 + brakeGlow * 4.4;
    for (const mat of headGlowMaterials) mat.opacity = 0.62;
  };

  return {
    root,
    body,
    wheels,
    update,
    dispose(): void {
      for (const geometry of geometries) geometry.dispose();
      for (const set of wheelGeometrySets) disposeWheelGeometries(set);
      for (const material of extraMaterials) material.dispose();
      glowTexture.dispose();
      materialSet.materials.dispose();
    },
  };
}
