import * as THREE from "three";
import { TUNING } from "../config/tuning";
import type { RenderPose, WheelState } from "../physics/types";
import type { CarSpec } from "./types";
import { createCarMaterials, type CarMaterialSet } from "./materials";
import { createGlowTexture } from "../render/proceduralTextures";
import {
  buildArchFanGeometry,
  buildArchLipGeometry,
  buildBodyGeometry,
  buildCabinGeometry,
  buildDucktailGeometry,
  buildHoodSeamGeometry,
  buildHoodVentGeometry,
  buildPanelSeamGeometry,
  buildSideSkirtGeometry,
  createBodySkin,
  roundedRectGeometry,
  smoothBodyStations,
  smoothCabinStations,
  type ArchSpan,
  type BodyStation,
  type CabinStation,
} from "./carGeometry";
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

/** Lower body sections, rear (-z) to front (+z). Dimensions come from the car spec. */
const BODY_STATIONS: readonly BodyStation[] = [
  { z: -2.31, hw: 0.79, yBottom: 0.38, ySide: 0.62, yTop: 0.872, eTop: 3.4, eBottom: 3.0, tuck: 0.1 },
  { z: -2.22, hw: 0.878, yBottom: 0.3, ySide: 0.62, yTop: 0.905, eTop: 4.2, eBottom: 3.2, tuck: 0.09 },
  { z: -2.05, hw: 0.925, yBottom: 0.245, ySide: 0.612, yTop: 0.924, eTop: 4.6, eBottom: 3.4, tuck: 0.08 },
  { z: -1.8, hw: 0.946, yBottom: 0.215, ySide: 0.602, yTop: 0.932, eTop: 4.8, eBottom: 3.5, tuck: 0.075 },
  { z: -1.469, hw: 0.956, yBottom: 0.2, ySide: 0.6, yTop: 0.931, eTop: 4.8, eBottom: 3.5, tuck: 0.07 },
  { z: -1.15, hw: 0.936, yBottom: 0.192, ySide: 0.592, yTop: 0.918, eTop: 4.8, eBottom: 3.5, tuck: 0.07 },
  { z: -0.7, hw: 0.9, yBottom: 0.186, ySide: 0.582, yTop: 0.901, eTop: 4.6, eBottom: 3.5, tuck: 0.07 },
  { z: -0.2, hw: 0.888, yBottom: 0.182, ySide: 0.575, yTop: 0.887, eTop: 4.6, eBottom: 3.5, tuck: 0.07 },
  { z: 0.3, hw: 0.888, yBottom: 0.182, ySide: 0.57, yTop: 0.879, eTop: 4.6, eBottom: 3.5, tuck: 0.07 },
  { z: 0.75, hw: 0.897, yBottom: 0.186, ySide: 0.566, yTop: 0.869, eTop: 4.5, eBottom: 3.5, tuck: 0.07 },
  { z: 1.05, hw: 0.924, yBottom: 0.192, ySide: 0.56, yTop: 0.853, eTop: 4.5, eBottom: 3.5, tuck: 0.07 },
  { z: 1.251, hw: 0.943, yBottom: 0.198, ySide: 0.556, yTop: 0.84, eTop: 4.5, eBottom: 3.5, tuck: 0.07 },
  { z: 1.5, hw: 0.93, yBottom: 0.205, ySide: 0.548, yTop: 0.82, eTop: 4.5, eBottom: 3.5, tuck: 0.07 },
  { z: 1.8, hw: 0.912, yBottom: 0.215, ySide: 0.536, yTop: 0.788, eTop: 4.2, eBottom: 3.4, tuck: 0.07 },
  { z: 2.05, hw: 0.886, yBottom: 0.238, ySide: 0.514, yTop: 0.742, eTop: 3.8, eBottom: 3.2, tuck: 0.08 },
  { z: 2.22, hw: 0.842, yBottom: 0.282, ySide: 0.484, yTop: 0.686, eTop: 3.4, eBottom: 3.0, tuck: 0.09 },
  { z: 2.31, hw: 0.742, yBottom: 0.345, ySide: 0.452, yTop: 0.616, eTop: 3.0, eBottom: 2.8, tuck: 0.1 },
];

/** Greenhouse sections. The lower half of the loft sits inside the body shell. */
const CABIN_STATIONS: readonly CabinStation[] = [
  { z: -1.68, yBase: 0.74, hwBase: 0.7, yTop: 0.885, hwTop: 0.5, exponent: 3.0 },
  { z: -1.55, yBase: 0.74, hwBase: 0.76, yTop: 0.955, hwTop: 0.545, exponent: 3.2 },
  { z: -1.35, yBase: 0.74, hwBase: 0.795, yTop: 1.095, hwTop: 0.58, exponent: 3.4 },
  { z: -1.08, yBase: 0.74, hwBase: 0.815, yTop: 1.235, hwTop: 0.6, exponent: 3.6 },
  { z: -0.8, yBase: 0.74, hwBase: 0.826, yTop: 1.295, hwTop: 0.62, exponent: 3.8 },
  { z: -0.5, yBase: 0.74, hwBase: 0.832, yTop: 1.31, hwTop: 0.625, exponent: 3.8 },
  { z: -0.15, yBase: 0.74, hwBase: 0.832, yTop: 1.303, hwTop: 0.625, exponent: 3.8 },
  { z: 0.15, yBase: 0.74, hwBase: 0.826, yTop: 1.268, hwTop: 0.615, exponent: 3.6 },
  { z: 0.45, yBase: 0.74, hwBase: 0.812, yTop: 1.168, hwTop: 0.6, exponent: 3.4 },
  { z: 0.72, yBase: 0.74, hwBase: 0.792, yTop: 1.04, hwTop: 0.58, exponent: 3.2 },
  { z: 0.95, yBase: 0.74, hwBase: 0.772, yTop: 0.93, hwTop: 0.56, exponent: 3.0 },
  { z: 1.06, yBase: 0.74, hwBase: 0.74, yTop: 0.86, hwTop: 0.54, exponent: 2.8 },
];

const DIFFUSER_STATIONS: readonly BodyStation[] = [
  { z: -2.305, hw: 0.835, yBottom: 0.265, ySide: 0.33, yTop: 0.462, eTop: 3.4, eBottom: 3.0, tuck: 0.06 },
  { z: -2.2, hw: 0.878, yBottom: 0.235, ySide: 0.3, yTop: 0.46, eTop: 3.5, eBottom: 3.0, tuck: 0.06 },
  { z: -2.0, hw: 0.868, yBottom: 0.22, ySide: 0.285, yTop: 0.43, eTop: 3.5, eBottom: 3.0, tuck: 0.06 },
  { z: -1.8, hw: 0.8, yBottom: 0.215, ySide: 0.275, yTop: 0.4, eTop: 3.2, eBottom: 3.0, tuck: 0.06 },
];

/** Builds the original Kestrel Vanta R coupe from lofted surfaces, lathes and swept trim. */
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
  // Everything is authored in ground coordinates, then offset by -cg so the
  // sprung body heaves, pitches and rolls around its centre of gravity.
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

  const unitSphere = ownGeometry(new THREE.SphereGeometry(1, 26, 18));
  const addEllipsoid = (
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    castShadow = false,
  ): THREE.Mesh => {
    const mesh = addShellMesh(unitSphere, material, castShadow);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    return mesh;
  };

  // --------------------------------------------------------------- Body shell
  const bodyStations = smoothBodyStations(BODY_STATIONS, 3);
  const BODY_RING = 48;
  const bodySkin = createBodySkin(bodyStations, BODY_RING);
  const bodyGeometry = ownGeometry(buildBodyGeometry(bodyStations, BODY_RING));
  const bodyMesh = addShellMesh(bodyGeometry, materials.paint);
  bodyMesh.name = "BodyLower";

  // ----------------------------------------------------------- Greenhouse
  const cabinStations = smoothCabinStations(CABIN_STATIONS, 3);
  const cabinGeometry = ownGeometry(
    buildCabinGeometry(cabinStations, 56, {
      roofRearZ: -0.88,
      roofFrontZ: 0.1,
      pillarRearShare: 0.56,
      pillarFrontShare: 0.7,
      roofRailDepth: 0.078,
      bPillarZ: -0.42,
      bPillarHalfWidth: 0.055,
    }),
  );
  const canopyMesh = addShellMesh(
    cabinGeometry,
    [materials.glass, materials.paint, materials.glossBlack],
    false,
  );
  canopyMesh.name = "Greenhouse";
  canopyMesh.renderOrder = 2;

  // --------------------------------------------------------------- Interior
  // Dark tub, dash, seats and wheel seen through the tinted glass.
  addEllipsoid(materials.interior, 0, 0.872, -0.34, 0.72, 0.048, 1.04);
  addEllipsoid(materials.interior, 0, 0.915, -1.2, 0.61, 0.03, 0.25);
  addEllipsoid(materials.interior, 0, 0.92, 0.58, 0.68, 0.072, 0.22);
  addEllipsoid(materials.interior, 0.36, 0.978, 0.49, 0.2, 0.068, 0.09);
  addEllipsoid(materials.interior, 0, 0.928, 0.04, 0.1, 0.058, 0.44);
  addEllipsoid(materials.leather, 0.36, 0.975, 0.49, 0.17, 0.05, 0.075);
  addEllipsoid(materials.interior, 0, 1.188, 0.19, 0.095, 0.03, 0.018);
  addEllipsoid(materials.leather, 0, 0.925, -0.29, 0.55, 0.05, 0.22);

  const bolsterGeometry = ownGeometry(new THREE.CapsuleGeometry(0.044, 0.25, 4, 10));
  for (const seatX of [-0.35, 0.35]) {
    const seat = new THREE.Group();
    seat.position.set(seatX, 0.86, -0.55);
    seat.rotation.x = -0.2;
    shell.add(seat);
    const back = new THREE.Mesh(unitSphere, materials.leather);
    back.position.set(0, 0.16, 0);
    back.scale.set(0.235, 0.175, 0.072);
    seat.add(back);
    for (const side of [-1, 1]) {
      const bolster = new THREE.Mesh(bolsterGeometry, materials.leather);
      bolster.position.set(side * 0.19, 0.155, 0.034);
      bolster.scale.set(1, 1, 0.8);
      seat.add(bolster);
    }
    const headrest = new THREE.Mesh(unitSphere, materials.leather);
    headrest.position.set(0, 0.35, -0.012);
    headrest.scale.set(0.128, 0.08, 0.062);
    seat.add(headrest);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(ownGeometry(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 8)), materials.chrome);
      post.position.set(side * 0.055, 0.3, -0.01);
      seat.add(post);
    }
  }

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.36, 1.0, 0.3);
  steeringWheel.rotation.x = -2.62;
  shell.add(steeringWheel);
  const rimTorus = new THREE.Mesh(ownGeometry(new THREE.TorusGeometry(0.152, 0.018, 10, 36)), materials.leather);
  steeringWheel.add(rimTorus);
  const hub = new THREE.Mesh(ownGeometry(new THREE.CylinderGeometry(0.042, 0.05, 0.032, 18)), materials.glossBlack);
  hub.rotation.x = Math.PI / 2;
  steeringWheel.add(hub);
  const spokeGeometry = ownGeometry(new THREE.CapsuleGeometry(0.012, 0.1, 3, 8));
  spokeGeometry.rotateZ(Math.PI / 2);
  for (const angle of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    const spoke = new THREE.Mesh(spokeGeometry, materials.glossBlack);
    spoke.position.set(Math.sin(angle) * 0.07, -Math.cos(angle) * 0.07, 0.004);
    spoke.rotation.z = angle;
    steeringWheel.add(spoke);
  }

  // ----------------------------------------------------- Wheel arch openings
  const a = spec.wheelbase * (1 - spec.weightDistributionFront);
  const b = spec.wheelbase - a;
  const halfTrackF = spec.trackFront * 0.5;
  const halfTrackR = spec.trackRear * 0.5;
  const frontArchRadius = spec.wheelRadius + 0.062;
  const rearArchRadius = spec.wheelRadius + 0.068;
  const archSpan: ArchSpan = { zMin: 0, zMax: 0, angleMin: -0.3, angleMax: Math.PI + 0.3 };
  const wheelLayout: { x: number; z: number; front: boolean }[] = [
    { x: halfTrackF + 0.032, z: a, front: true },
    { x: -(halfTrackF + 0.032), z: a, front: true },
    { x: halfTrackR + 0.03, z: -b, front: false },
    { x: -(halfTrackR + 0.03), z: -b, front: false },
  ];
  for (const layout of wheelLayout) {
    const side: 1 | -1 = layout.x >= 0 ? 1 : -1;
    const radius = layout.front ? frontArchRadius : rearArchRadius;
    const fan = ownGeometry(
      buildArchFanGeometry(bodySkin, layout.z, spec.wheelRadius, radius, side, archSpan, 0.005),
    );
    const panel = addShellMesh(fan, materials.underbody, false);
    panel.name = "ArchFan";
    const lip = ownGeometry(
      buildArchLipGeometry(bodySkin, layout.z, spec.wheelRadius, radius, side, archSpan),
    );
    const lipMesh = addShellMesh(lip, materials.paint, false);
    lipMesh.name = layout.front ? "FrontFenderLip" : "RearFenderLip";
  }

  // ----------------------------------------------------------- Side details
  const skirtGeometry = ownGeometry(buildSideSkirtGeometry(bodySkin, -1.03, 0.82, 0.168, 0.262, 1));
  const skirtGeometryLeft = ownGeometry(buildSideSkirtGeometry(bodySkin, -1.03, 0.82, 0.168, 0.262, -1));
  addShellMesh(skirtGeometry, materials.satinBlack, false);
  addShellMesh(skirtGeometryLeft, materials.satinBlack, false);

  for (const side of [1, -1] as const) {
    for (const seamZ of [0.8, -0.6]) {
      const seam = ownGeometry(buildPanelSeamGeometry(bodySkin, seamZ, 0.27, 0.845, side));
      addShellMesh(seam, materials.glossBlack, false);
    }

    // Door handle sits on the outer skin at the rear of the door.
    const handleGeometry = ownGeometry(new THREE.CapsuleGeometry(0.016, 0.1, 4, 10));
    handleGeometry.rotateX(Math.PI / 2);
    const handle = addShellMesh(handleGeometry, materials.paint, false);
    handle.position.set(side * 0.858, 0.8, -0.42);
    handle.scale.set(1, 0.85, 1);

    // Twin vent slots behind the front wheel.
    const slotGeometry = ownGeometry(new THREE.CapsuleGeometry(0.011, 0.115, 3, 8));
    for (const slotZ of [0.69, 0.745]) {
      const slot = addShellMesh(slotGeometry, materials.glossBlack, false);
      slot.position.set(side * 0.899, 0.555, slotZ);
      slot.rotation.x = 0.34;
      slot.scale.set(1, 1, 0.7);
    }

    // Door mirror: a short arm climbs from the door shoulder to a painted
    // cap that carries a reflective glass face and an amber side repeater.
    const mirrorBase = new THREE.Vector3(side * 0.755, 0.862, 0.612);
    const mirrorHead = new THREE.Vector3(side * 0.944, 0.942, 0.56);
    const stalkDir = mirrorHead.clone().sub(mirrorBase);
    const stalkLength = stalkDir.length();
    const stalkGeometry = ownGeometry(new THREE.CapsuleGeometry(0.024, stalkLength, 4, 10));
    const stalk = addShellMesh(stalkGeometry, materials.satinBlack, false);
    stalk.position.copy(mirrorBase).addScaledVector(stalkDir, 0.5);
    stalk.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), stalkDir.normalize());
    stalk.scale.set(1, 1, 1.35);
    const foot = addEllipsoid(materials.satinBlack, side * 0.775, 0.868, 0.61, 0.052, 0.028, 0.07, false);
    foot.rotation.set(-0.25, 0, side * -0.35);
    const cap = addEllipsoid(materials.paint, side * 0.952, 0.95, 0.548, 0.082, 0.043, 0.082, true);
    cap.rotation.set(-0.1, 0, side * 0.1);
    addEllipsoid(materials.mirrorGlass, side * 0.952, 0.951, 0.464, 0.068, 0.034, 0.013, false);
    const mirrorLampGeometry = ownGeometry(new THREE.CapsuleGeometry(0.006, 0.044, 3, 8));
    mirrorLampGeometry.rotateZ(Math.PI / 2);
    const mirrorLamp = addShellMesh(mirrorLampGeometry, materials.amberLens, false);
    mirrorLamp.position.set(side * 0.972, 0.934, 0.643);
    mirrorLamp.rotation.z = side * -0.3;
  }

  // ---------------------------------------------------------------- Rear end
  const rearPanelGeometry = ownGeometry(roundedRectGeometry(1.46, 0.195, 0.06));
  const rearPanel = addShellMesh(rearPanelGeometry, materials.glossBlack, false);
  rearPanel.position.set(0, 0.775, -2.312);
  rearPanel.rotation.y = Math.PI;

  const tailLampGeometry = ownGeometry(new THREE.TorusGeometry(0.09, 0.011, 8, 28));
  const chromeRingGeometry = ownGeometry(new THREE.TorusGeometry(0.076, 0.005, 8, 26));
  const reverseGeometry = ownGeometry(roundedRectGeometry(0.078, 0.034, 0.014));
  for (const side of [-1, 1]) {
    for (const offset of [0.362, 0.6]) {
      const lampX = side * offset;
      const bezel = addShellMesh(tailLampGeometry, materials.glossBlack, false);
      bezel.position.set(lampX, 0.785, -2.334);
      const ring = addShellMesh(chromeRingGeometry, materials.chrome, false);
      ring.position.set(lampX, 0.785, -2.339);
      const lens = addEllipsoid(materials.tailLens, lampX, 0.785, -2.335, 0.078, 0.078, 0.022, false);
      lens.renderOrder = 1;
    }
    const reverse = addShellMesh(reverseGeometry, materials.reverseLens, false);
    reverse.position.set(side * 0.152, 0.785, -2.329);
    reverse.rotation.y = Math.PI;
  }
  addEllipsoid(materials.emblem, 0, 0.785, -2.336, 0.068, 0.016, 0.01, false);

  // Licence plate sits in a recessed gloss-black surround on the bumper.
  const plateRecess = addShellMesh(ownGeometry(roundedRectGeometry(0.6, 0.18, 0.03)), materials.glossBlack, false);
  plateRecess.position.set(0, 0.535, -2.317);
  plateRecess.rotation.y = Math.PI;
  const plateMesh = addShellMesh(ownGeometry(new THREE.PlaneGeometry(0.5, 0.115)), materials.plate, false);
  plateMesh.position.set(0, 0.535, -2.337);
  plateMesh.rotation.y = Math.PI;

  // Ducktail lip lofted flush onto the boot lid's trailing edge.
  const spoilerGeometry = ownGeometry(buildDucktailGeometry(bodyStations, 0.67, -1.92, -2.3, 0.066));
  const spoiler = addShellMesh(spoilerGeometry, materials.paint, true);
  spoiler.name = "Ducktail";

  // High-mounted stop lamp tucked under the top of the backlight.
  const stopLampGeometry = ownGeometry(new THREE.CapsuleGeometry(0.011, 0.34, 3, 10));
  stopLampGeometry.rotateZ(Math.PI / 2);
  const stopLamp = addShellMesh(stopLampGeometry, materials.tailLens, false);
  stopLamp.position.set(0, 1.226, -1.02);
  stopLamp.rotation.x = 0.42;
  stopLamp.scale.set(1, 0.7, 0.7);

  // Dark diffuser valance, vertical strakes and twin rolled exhaust tips.
  const diffuserGeometry = ownGeometry(buildBodyGeometry(smoothBodyStations(DIFFUSER_STATIONS, 2), 28));
  const diffuser = addShellMesh(diffuserGeometry, materials.underbody, false);
  diffuser.name = "RearDiffuser";

  const finGeometry = ownGeometry(new THREE.CapsuleGeometry(0.013, 0.075, 3, 8));
  for (const finX of [-0.3, -0.13, 0.13, 0.3]) {
    const fin = addShellMesh(finGeometry, materials.satinBlack, false);
    fin.position.set(finX, 0.272, -2.305);
    fin.scale.set(1, 1, 2.3);
  }

  const exhaustTipProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.049, 0.088),
    new THREE.Vector2(0.066, 0.088),
    new THREE.Vector2(0.066, 0.032),
    new THREE.Vector2(0.071, -0.036),
    new THREE.Vector2(0.069, -0.064),
    new THREE.Vector2(0.062, -0.076),
    new THREE.Vector2(0.056, -0.07),
    new THREE.Vector2(0.054, 0.025),
    new THREE.Vector2(0.049, 0.088),
  ];
  const exhaustGeometry = ownGeometry(new THREE.LatheGeometry(exhaustTipProfile, 30));
  exhaustGeometry.rotateX(Math.PI / 2);
  const exhaustInnerGeometry = ownGeometry(new THREE.CircleGeometry(0.054, 24));
  for (const side of [-1, 1]) {
    const tip = addShellMesh(exhaustGeometry, materials.exhaust, false);
    tip.position.set(side * 0.445, 0.345, -2.295);
    const inner = addShellMesh(exhaustInnerGeometry, materials.underbody, false);
    inner.position.set(side * 0.445, 0.345, -2.25);
    inner.rotation.y = Math.PI;
  }

  // --------------------------------------------------------------- Front end
  for (const side of [-1, 1] as const) {
    // Lamp cluster built like a real unit: black bucket, smoked glass cover
    // and bright projector cores plus a slim daytime running strip.
    const head = new THREE.Group();
    head.position.set(side * 0.585, 0.707, 2.035);
    head.rotation.set(-0.3, side * 0.34, 0);
    shell.add(head);
    const housing = new THREE.Mesh(unitSphere, materials.glossBlack);
    housing.scale.set(0.226, 0.05, 0.108);
    head.add(housing);
    const lens = new THREE.Mesh(unitSphere, materials.headLens);
    lens.position.set(side * 0.004, 0.005, 0.044);
    lens.scale.set(0.208, 0.046, 0.082);
    head.add(lens);
    const projectorGeometry = ownGeometry(new THREE.CapsuleGeometry(0.024, 0.02, 4, 12));
    projectorGeometry.rotateZ(Math.PI / 2);
    for (const [px, pz, sc] of [
      [side * 0.07, 0.121, 1],
      [-side * 0.028, 0.123, 0.86],
    ] as const) {
      const projector = new THREE.Mesh(projectorGeometry, materials.drlLens);
      projector.position.set(px, 0.014, pz);
      projector.scale.set(1, sc, 0.62);
      head.add(projector);
    }
    const drlGeometry = ownGeometry(new THREE.CapsuleGeometry(0.0095, 0.235, 3, 10));
    drlGeometry.rotateZ(Math.PI / 2);
    const drl = new THREE.Mesh(drlGeometry, materials.drlLens);
    drl.position.set(side * 0.024, -0.014, 0.121);
    drl.rotation.z = side * 0.075;
    drl.scale.set(1, 0.7, 0.8);
    head.add(drl);
    const marker = addEllipsoid(materials.amberLens, side * 0.858, 0.592, 2.105, 0.038, 0.02, 0.028, false);
    marker.rotation.y = side * 0.35;
  }

  const grille = addShellMesh(ownGeometry(roundedRectGeometry(0.7, 0.145, 0.045)), materials.glossBlack, false);
  grille.position.set(0, 0.455, 2.306);
  const grilleBarGeometry = ownGeometry(new THREE.CapsuleGeometry(0.007, 0.58, 3, 8));
  grilleBarGeometry.rotateZ(Math.PI / 2);
  for (const barY of [0.432, 0.478]) {
    const bar = addShellMesh(grilleBarGeometry, materials.darkPlastic, false);
    bar.position.set(0, barY, 2.327);
    bar.scale.set(1, 0.8, 1);
  }
  for (const side of [-1, 1]) {
    const intake = addShellMesh(ownGeometry(roundedRectGeometry(0.17, 0.082, 0.035)), materials.glossBlack, false);
    intake.position.set(side * 0.555, 0.43, 2.302);
    intake.rotation.y = side * 0.12;
  }
  addEllipsoid(materials.emblem, 0, 0.552, 2.329, 0.036, 0.014, 0.012, false);

  const splitterGeometry = ownGeometry(new THREE.CapsuleGeometry(0.032, 1.42, 5, 14));
  splitterGeometry.rotateZ(Math.PI / 2);
  const splitter = addShellMesh(splitterGeometry, materials.satinBlack, false);
  splitter.position.set(0, 0.26, 2.21);
  splitter.scale.set(1, 0.72, 2.25);

  // Louvered hood vents pressed flush into the bonnet skin.
  for (const side of [-1, 1]) {
    const vent = addShellMesh(
      ownGeometry(buildHoodVentGeometry(bodyStations, side * 0.3, 1.8, 1.42, 0.04, 6, 0.008)),
      materials.glossBlack,
      false,
    );
    vent.name = "HoodVent";
    const seam = addShellMesh(
      ownGeometry(buildHoodSeamGeometry(bodyStations, side * 0.672, 2.03, 1.085)),
      materials.glossBlack,
      false,
    );
    seam.name = "HoodShutLine";
  }

  // Twin wiper blades parked along the base of the windscreen.
  const wiperGeometry = ownGeometry(new THREE.CapsuleGeometry(0.0075, 0.36, 3, 8));
  wiperGeometry.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    const wiper = addShellMesh(wiperGeometry, materials.satinBlack, false);
    wiper.position.set(side * 0.27, 0.874, 1.038);
    wiper.rotation.set(0.32, side * -0.06, side * 0.1);
  }

  // Underbody pan closes the gap between the axles at low viewing angles.
  addEllipsoid(materials.underbody, 0, 0.172, -0.02, 0.8, 0.038, 1.9);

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
    spot.position.set(side * 0.59, 0.728, 2.09);
    const target = new THREE.Object3D();
    target.position.set(side * 0.46, headlightSpec.targetY, 2.09 + headlightSpec.targetZ);
    shell.add(spot);
    shell.add(target);
    spot.target = target;

    const headGlowMat = ownMaterial(glowSpriteMaterial.clone());
    headGlowMat.color.set(0xfff0d2);
    headGlowMat.opacity = 0.4;
    headGlowMaterials.push(headGlowMat);
    const headGlow = new THREE.Sprite(headGlowMat);
    headGlow.position.set(side * 0.6, 0.735, 2.14);
    const hs = RENDER.taillights.headlightGlowSize;
    headGlow.scale.set(hs * 0.56, hs * 0.44, 1);
    shell.add(headGlow);

    const tailGlowMat = ownMaterial(glowSpriteMaterial.clone());
    tailGlowMat.color.set(0xff1226);
    tailGlowMat.opacity = 0.26;
    tailGlowMaterials.push(tailGlowMat);
    const tailGlow = new THREE.Sprite(tailGlowMat);
    tailGlow.position.set(side * 0.481, 0.785, -2.385);
    const ts = RENDER.taillights.glowSize;
    tailGlow.scale.set(ts * 1.7, ts * 0.82, 1);
    shell.add(tailGlow);
  }

  // ------------------------------------------------------------------- Wheels
  const frontSet = createWheelGeometries(spec.wheelRadius, spec.wheelWidthFront);
  const rearSet = createWheelGeometries(spec.wheelRadius, spec.wheelWidthRear);
  wheelGeometrySets.push(frontSet, rearSet);

  const wheels: WheelVisual[] = [];
  for (const layout of wheelLayout) {
    const set = layout.front ? frontSet : rearSet;
    const visual = createWheelVisual(set, materials);
    visual.steer.position.set(layout.x, spec.wheelRadius, layout.z);
    root.add(visual.steer);
    wheels.push(visual);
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
    for (const mat of tailGlowMaterials) mat.opacity = braking ? 0.86 : 0.26;
    materials.tailLens.emissiveIntensity = braking ? 4.8 : 1.3;
    for (const mat of headGlowMaterials) mat.opacity = 0.4;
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
