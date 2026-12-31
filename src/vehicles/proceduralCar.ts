import * as THREE from "three";
import { TUNING } from "../config/tuning";
import { clamp } from "../core/math";
import type { RenderPose, WheelState } from "../physics/types";
import type { CarSpec } from "./types";
import { createCarMaterials, type CarMaterialSet } from "./materials";
import { createGlowTexture } from "../render/proceduralTextures";
import { resolveCarDesign } from "./carDesigns";
import {
  bodySampleAt,
  bodyTopYAt,
  buildAirfoilGeometry,
  buildArchFanGeometry,
  buildArchLipGeometry,
  buildBodyGeometry,
  buildCabinGeometry,
  buildDucktailGeometry,
  buildHoodSeamGeometry,
  buildHoodScoopGeometry,
  buildHoodVentGeometry,
  buildPanelSeamGeometry,
  buildSideSkirtGeometry,
  buildTopStripeGeometry,
  createBodySkin,
  roundedRectGeometry,
  smoothBodyStations,
  smoothCabinStations,
  type ArchSpan,
  type BodySkin,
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

/**
 * Builds an original car from lofted surfaces, lathes and swept trim. The
 * silhouette, greenhouse, lamps, wings, wheels and trim are all driven by the
 * per-car design selected in carDesigns.ts, so every garage car is distinct.
 */
export function createProceduralCar(spec: CarSpec): CarVisual {
  const design = resolveCarDesign(spec);
  const ds = design.spec;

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
    parent: THREE.Object3D = shell,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(unitSphere, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = castShadow;
    parent.add(mesh);
    return mesh;
  };

  const capsule = (axis: "x" | "y" | "z", radius: number, length: number): THREE.CapsuleGeometry => {
    const g = ownGeometry(new THREE.CapsuleGeometry(radius, length, 4, 10));
    if (axis === "x") g.rotateZ(Math.PI / 2);
    else if (axis === "z") g.rotateX(Math.PI / 2);
    return g;
  };

  // --------------------------------------------------------------- Body shell
  const bodyStations = smoothBodyStations(design.bodyStations, 3);
  const BODY_RING = 48;
  const bodySkin: BodySkin = createBodySkin(bodyStations, BODY_RING);
  const bodyGeometry = ownGeometry(buildBodyGeometry(bodyStations, BODY_RING));
  const bodyMesh = addShellMesh(bodyGeometry, materials.paint);
  bodyMesh.name = "BodyLower";

  const halfL = design.halfL;
  const halfW = design.halfW;
  const height = design.height;
  const peakY = design.peakY;
  const tailZ = -halfL;
  const noseZ = halfL;
  const tailStation = bodySampleAt(bodyStations, tailZ + 0.06);
  const noseStation = bodySampleAt(bodyStations, noseZ - 0.06);
  const tailYTop = tailStation.yTop;
  const tailYBottom = tailStation.yBottom;
  const tailHw = tailStation.hw;
  const noseYTop = noseStation.yTop;
  const noseYBottom = noseStation.yBottom;
  const noseHw = noseStation.hw;
  const sc = height / 1.31;
  const hScale = clamp(sc, 0.86, 1.25);

  // ----------------------------------------------------------- Greenhouse
  const cabinStations = smoothCabinStations(design.cabinStations, 3);
  const cabinGeometry = ownGeometry(buildCabinGeometry(cabinStations, 56, design.bands));
  const canopyMesh = addShellMesh(cabinGeometry, [materials.glass, materials.paint, materials.glossBlack], false);
  canopyMesh.name = "Greenhouse";
  canopyMesh.renderOrder = 2;

  // --------------------------------------------------------------- Interior
  const cabinRearZ = design.cabinRearZ;
  const cabinFrontZ = design.cabinFrontZ;
  const cabinLen = cabinFrontZ - cabinRearZ;
  const cabinMidZ = (cabinRearZ + cabinFrontZ) * 0.5;
  const cabinBaseY = design.cabinBaseY;
  const cowlZ = cabinFrontZ + cabinLen * 0.14;
  const interiorW = halfW * 0.72;
  const dashY = Math.min(peakY - 0.26, cabinBaseY + (peakY - cabinBaseY) * 0.26);
  const seatBaseZ = cabinRearZ + cabinLen * 0.48;
  const seatX = clamp(halfW * 0.36, 0.31, 0.39);
  addEllipsoid(materials.interior, 0, cabinBaseY + 0.04, cabinMidZ - cabinLen * 0.03, interiorW, 0.046, cabinLen * 0.56);
  addEllipsoid(materials.interior, 0, cabinBaseY + 0.06, cabinRearZ + cabinLen * 0.1, interiorW * 0.88, 0.032, cabinLen * 0.2);
  addEllipsoid(materials.interior, 0, cabinBaseY + 0.08, cowlZ - 0.08, interiorW * 0.96, 0.072, cabinLen * 0.18);
  addEllipsoid(materials.interior, 0.36 * (halfW / 0.95), dashY + 0.03, cowlZ - 0.12, 0.2, 0.068, 0.09);
  addEllipsoid(materials.interior, 0, cabinBaseY + 0.09, cabinMidZ + 0.02, 0.1, 0.055, cabinLen * 0.22);
  addEllipsoid(materials.leather, 0.36 * (halfW / 0.95), dashY + 0.03, cowlZ - 0.12, 0.17, 0.05, 0.075);
  addEllipsoid(materials.interior, 0, peakY - 0.12, cabinMidZ + 0.1, 0.095, 0.03, 0.018);
  addEllipsoid(materials.leather, 0, cabinBaseY + 0.07, cabinMidZ - cabinLen * 0.06, interiorW * 0.76, 0.048, cabinLen * 0.22);

  const bolsterGeometry = ownGeometry(new THREE.CapsuleGeometry(0.044, 0.25, 4, 10));
  for (const sx of [-seatX, seatX]) {
    const seat = new THREE.Group();
    seat.position.set(sx, cabinBaseY, seatBaseZ);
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
  steeringWheel.position.set(seatX, dashY + 0.05, cowlZ - 0.28);
  steeringWheel.rotation.x = -2.62;
  shell.add(steeringWheel);
  const rimTorus = new THREE.Mesh(ownGeometry(new THREE.TorusGeometry(0.152, 0.018, 10, 36)), materials.leather);
  steeringWheel.add(rimTorus);
  const hub = new THREE.Mesh(ownGeometry(new THREE.CylinderGeometry(0.042, 0.05, 0.032, 18)), materials.glossBlack);
  hub.rotation.x = Math.PI / 2;
  steeringWheel.add(hub);
  const spokeGeometry = capsule("x", 0.012, 0.1);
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
    const fan = ownGeometry(buildArchFanGeometry(bodySkin, layout.z, spec.wheelRadius, radius, side, archSpan, 0.005));
    const panel = addShellMesh(fan, materials.underbody, false);
    panel.name = "ArchFan";
    const lip = ownGeometry(buildArchLipGeometry(bodySkin, layout.z, spec.wheelRadius, radius, side, archSpan, ds.flares));
    const lipMesh = addShellMesh(lip, materials.paint, false);
    lipMesh.name = layout.front ? "FrontFenderLip" : "RearFenderLip";
  }

  // ----------------------------------------------------------- Side details
  const skirtStart = -halfL * 0.46;
  const skirtEnd = halfL * 0.36;
  const skirtBottom = clamp(height * 0.13, 0.16, 0.22);
  const skirtTop = clamp(height * 0.2, 0.24, 0.31);
  const skirtGeometry = ownGeometry(buildSideSkirtGeometry(bodySkin, skirtStart, skirtEnd, skirtBottom, skirtTop, 1));
  const skirtGeometryLeft = ownGeometry(buildSideSkirtGeometry(bodySkin, skirtStart, skirtEnd, skirtBottom, skirtTop, -1));
  addShellMesh(skirtGeometry, materials.satinBlack, false);
  addShellMesh(skirtGeometryLeft, materials.satinBlack, false);

  const rearSeamZ = cabinRearZ + cabinLen * (ds.doors === 2 ? 0.1 : 0.55);
  const frontSeamZ = cabinFrontZ - cabinLen * 0.12;
  const seamYMin = cabinBaseY - 0.26;
  const seamYMax = cabinBaseY + 0.1;
  for (const side of [1, -1] as const) {
    const seamZs = ds.doors === 2 ? [frontSeamZ, rearSeamZ] : [frontSeamZ];
    for (const seamZ of seamZs) {
      const seam = ownGeometry(buildPanelSeamGeometry(bodySkin, seamZ, seamYMin, seamYMax, side));
      addShellMesh(seam, materials.glossBlack, false);
    }

    // Door handle sits on the outer skin at the rear of the door.
    const handleZ = frontSeamZ - cabinLen * 0.22;
    const handleY = cabinBaseY + 0.04;
    const handleX = side * (design.widthAtU(handleZ / halfL) * halfW - 0.038);
    const handleGeometry = ownGeometry(new THREE.CapsuleGeometry(0.015, 0.1, 4, 10));
    handleGeometry.rotateX(Math.PI / 2);
    const handle = addShellMesh(handleGeometry, materials.paint, false);
    handle.position.set(handleX, handleY, handleZ);
    handle.scale.set(1, 0.85, 1);

    // Side vent / scoop / strakes.
    const ventBaseZ = a - 0.55;
    const ventY = cabinBaseY - 0.2;
    const ventX = side * (design.widthAtU(ventBaseZ / halfL) * halfW - 0.012);
    if (ds.sideVent === "vents") {
      const slotGeometry = ownGeometry(new THREE.CapsuleGeometry(0.011, 0.115, 3, 8));
      for (const dz of [0, 0.055]) {
        const slot = addShellMesh(slotGeometry, materials.glossBlack, false);
        slot.position.set(ventX, ventY, ventBaseZ + dz);
        slot.rotation.x = 0.34;
        slot.scale.set(1, 1, 0.7);
      }
    } else if (ds.sideVent === "scoop") {
      const scoop = addShellMesh(ownGeometry(roundedRectGeometry(0.16, 0.09, 0.02)), materials.glossBlack, false);
      scoop.position.set(ventX - side * 0.006, ventY + 0.01, ventBaseZ + 0.03);
      scoop.rotation.y = side * 0.22;
      const edge = addShellMesh(ownGeometry(new THREE.TorusGeometry(0.048, 0.008, 8, 18, Math.PI)), materials.paint, false);
      edge.position.set(ventX - side * 0.01, ventY + 0.05, ventBaseZ + 0.03);
      edge.rotation.set(0, side * 0.22, Math.PI);
    } else if (ds.sideVent === "strakes") {
      for (let k = 0; k < 4; k++) {
        const strake = addShellMesh(capsule("z", 0.008, 0.12), materials.glossBlack, false);
        strake.position.set(ventX, ventY - 0.03 + k * 0.03, ventBaseZ + 0.02);
        strake.rotation.x = 0.22;
      }
    }

    // Door mirror: arm climbs from the shoulder to a painted cap with glass.
    const mirrorBaseZ = cabinFrontZ - cabinLen * 0.06;
    const mirrorBaseY = cabinBaseY + 0.1;
    const mirrorBaseX = side * (design.widthAtU(mirrorBaseZ / halfL) * halfW - 0.06);
    const mirrorHead = new THREE.Vector3(side * (halfW + 0.03), mirrorBaseY + 0.07, mirrorBaseZ - 0.05);
    const mirrorBase = new THREE.Vector3(mirrorBaseX, mirrorBaseY, mirrorBaseZ);
    const stalkDir = mirrorHead.clone().sub(mirrorBase);
    const stalkLength = stalkDir.length();
    const stalkGeometry = ownGeometry(new THREE.CapsuleGeometry(0.022, stalkLength, 4, 10));
    const stalk = addShellMesh(stalkGeometry, materials.satinBlack, false);
    stalk.position.copy(mirrorBase).addScaledVector(stalkDir, 0.5);
    stalk.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), stalkDir.clone().normalize());
    stalk.scale.set(1, 1, 1.3);
    const foot = addEllipsoid(materials.satinBlack, mirrorBaseX + side * 0.02, mirrorBaseY + 0.005, mirrorBaseZ - 0.005, 0.048, 0.024, 0.06, false);
    foot.rotation.set(-0.25, 0, side * -0.35);
    const cap = addEllipsoid(materials.paint, mirrorHead.x, mirrorHead.y + 0.008, mirrorHead.z - 0.01, 0.078, 0.04, 0.078, true);
    cap.rotation.set(-0.1, 0, side * 0.1);
    addEllipsoid(materials.mirrorGlass, mirrorHead.x, mirrorHead.y + 0.008, mirrorHead.z - 0.085, 0.062, 0.03, 0.012, false);
    const mirrorLampGeometry = capsule("x", 0.006, 0.044);
    const mirrorLamp = addShellMesh(mirrorLampGeometry, materials.amberLens, false);
    mirrorLamp.position.set(mirrorHead.x + side * 0.018, mirrorHead.y - 0.012, mirrorHead.z + 0.085);
    mirrorLamp.rotation.z = side * -0.3;
  }

  // Roof rails (wagon).
  if (ds.roofRails) {
    for (const side of [-1, 1] as const) {
      const railX = side * (halfW * 0.42);
      const railY = peakY + 0.03;
      const rail = addShellMesh(capsule("z", 0.014, cabinLen * 0.72), materials.satinBlack, false);
      rail.position.set(railX, railY, cabinMidZ);
      for (const footZ of [cabinRearZ + cabinLen * 0.18, cabinFrontZ - cabinLen * 0.18]) {
        const foot = addShellMesh(ownGeometry(new THREE.CylinderGeometry(0.012, 0.016, 0.05, 10)), materials.satinBlack, false);
        foot.position.set(railX, railY - 0.025, footZ);
      }
    }
  }
  // ---------------------------------------------------------------- Rear end
  const lampY = clamp(tailYBottom + (tailYTop - tailYBottom) * 0.52, 0.52, tailYTop - 0.07);
  const panelH = clamp((tailYTop - tailYBottom) * 0.42, 0.14, 0.26);
  const panelW = tailHw * 1.72;
  const panelZ = tailZ - 0.02;
  addShellMesh(ownGeometry(roundedRectGeometry(panelW, panelH, 0.06)), materials.glossBlack, false).position.set(0, lampY, panelZ);
  (shell.children[shell.children.length - 1] as THREE.Mesh).rotation.y = Math.PI;

  const tailGlowMaterials: THREE.SpriteMaterial[] = [];
  const makeTailGlow = (x: number, y: number, z: number, sx: number, sy: number, opacity: number): void => {
    const mat = ownMaterial(new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xff1226,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }));
    tailGlowMaterials.push(mat);
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(sx, sy, 1);
    shell.add(sprite);
  };

  const addPlate = (z: number, y: number, rotY: number): void => {
    addShellMesh(ownGeometry(roundedRectGeometry(0.6, 0.18, 0.03)), materials.glossBlack, false).position.set(0, y, z);
    (shell.children[shell.children.length - 1] as THREE.Mesh).rotation.y = rotY;
    const plateMesh = addShellMesh(ownGeometry(new THREE.PlaneGeometry(0.5, 0.115)), materials.plate, false);
    plateMesh.position.set(0, y, z + (rotY === 0 ? 0.02 : -0.02));
    plateMesh.rotation.y = rotY;
  };

  const buildRear = (): void => {
    const zFace = tailZ - 0.044;
    const zLens = tailZ - 0.045;
    const zGlow = tailZ - 0.095;
    const style = ds.tail;
    const addRound = (x: number, y: number, r: number): void => {
      const bezel = addShellMesh(ownGeometry(new THREE.TorusGeometry(r, 0.011 * hScale, 8, 28)), materials.glossBlack, false);
      bezel.position.set(x, y, zFace);
      const ring = addShellMesh(ownGeometry(new THREE.TorusGeometry(r * 0.84, 0.005 * hScale, 8, 26)), materials.chrome, false);
      ring.position.set(x, y, zFace - 0.005);
      addEllipsoid(materials.tailLens, x, y, zLens, r * 0.86, r * 0.86, 0.022, false);
      makeTailGlow(x, y, zGlow, r * 3.4, r * 1.8, 0.24);
    };

    if (style === "roundQuad") {
      for (const side of [-1, 1]) for (const offset of [0.37, 0.6]) addRound(side * offset * (tailHw / 0.84), lampY, 0.09 * hScale);
      for (const side of [-1, 1]) {
        const rev = addShellMesh(ownGeometry(roundedRectGeometry(0.078, 0.034, 0.014)), materials.reverseLens, false);
        rev.position.set(side * 0.152, lampY, zFace + 0.005);
        rev.rotation.y = Math.PI;
      }
      addEllipsoid(materials.emblem, 0, lampY, zFace - 0.002, 0.068, 0.016, 0.01, false);
    } else if (style === "bar") {
      const bar = addShellMesh(capsule("x", 0.042 * hScale, tailHw * 1.42), materials.tailLens, false);
      bar.position.set(0, lampY, zLens);
      for (const side of [-1, 1]) {
        const seg = addShellMesh(capsule("x", 0.018 * hScale, tailHw * 0.42), materials.tailLens, false);
        seg.position.set(side * tailHw * 0.45, lampY, zLens - 0.004);
      }
      // inner red segments as brighter lens strips
      for (const side of [-1, 1]) {
        const inner = addShellMesh(ownGeometry(roundedRectGeometry(tailHw * 0.58, 0.038 * hScale, 0.01)), materials.reverseLens, false);
        inner.position.set(side * tailHw * 0.45, lampY - 0.052 * hScale, zFace + 0.006);
        inner.rotation.y = Math.PI;
      }
      makeTailGlow(-tailHw * 0.45, lampY, zGlow, tailHw * 0.9, 0.12, 0.2);
      makeTailGlow(tailHw * 0.45, lampY, zGlow, tailHw * 0.9, 0.12, 0.2);
      addEllipsoid(materials.emblem, 0, lampY + 0.075, zFace - 0.002, 0.06, 0.014, 0.01, false);
    } else if (style === "triple") {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const x = side * (tailHw * 0.34 + i * 0.12 * hScale);
          const lens = addShellMesh(ownGeometry(roundedRectGeometry(0.09 * hScale, 0.085 * hScale, 0.02)), materials.tailLens, false);
          lens.position.set(x, lampY, zFace + 0.002);
          lens.rotation.y = Math.PI;
          const bezel = addShellMesh(ownGeometry(roundedRectGeometry(0.11 * hScale, 0.105 * hScale, 0.018)), materials.glossBlack, false);
          bezel.position.set(x, lampY, zFace + 0.01);
          bezel.rotation.y = Math.PI;
        }
        makeTailGlow(side * tailHw * 0.46, lampY, zGlow, tailHw * 0.55, 0.14, 0.24);
        const rev = addShellMesh(ownGeometry(roundedRectGeometry(0.07, 0.03, 0.012)), materials.reverseLens, false);
        rev.position.set(side * 0.12, lampY - 0.07 * hScale, zFace + 0.005);
        rev.rotation.y = Math.PI;
      }
      addEllipsoid(materials.emblem, 0, lampY + 0.01, zFace - 0.002, 0.07, 0.018, 0.01, false);
    } else if (style === "ybar") {
      const bar = addShellMesh(capsule("x", 0.03 * hScale, tailHw * 1.2), materials.tailLens, false);
      bar.position.set(0, lampY + 0.03, zLens);
      for (const side of [-1, 1]) {
        const arm = addShellMesh(capsule("x", 0.022 * hScale, tailHw * 0.36), materials.tailLens, false);
        arm.position.set(side * tailHw * 0.48, lampY - 0.03, zLens);
        arm.rotation.z = side * -0.55;
        makeTailGlow(side * tailHw * 0.5, lampY, zGlow, tailHw * 0.45, 0.14, 0.26);
      }
      addEllipsoid(materials.emblem, 0, lampY + 0.08, zFace - 0.002, 0.055, 0.014, 0.01, false);
    } else if (style === "claw") {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const claw = addShellMesh(capsule("z", 0.012 * hScale, 0.09 * hScale), materials.tailLens, false);
          claw.position.set(side * (tailHw * 0.42 + i * 0.06), lampY + (i - 1) * 0.045 * hScale, zLens + 0.02);
          claw.rotation.x = Math.PI / 2;
        }
        makeTailGlow(side * tailHw * 0.5, lampY, zGlow, 0.22, 0.16, 0.26);
      }
      addEllipsoid(materials.emblem, 0, lampY, zFace - 0.002, 0.055, 0.014, 0.01, false);
    } else if (style === "vertical") {
      for (const side of [-1, 1]) {
        const x = side * tailHw * 0.72;
        const housing = addShellMesh(ownGeometry(roundedRectGeometry(0.1 * hScale, panelH * 1.15, 0.02)), materials.glossBlack, false);
        housing.position.set(x, lampY, zFace + 0.004);
        housing.rotation.y = Math.PI;
        for (let i = 0; i < 3; i++) {
          const seg = addShellMesh(ownGeometry(roundedRectGeometry(0.07 * hScale, 0.06 * hScale, 0.012)), materials.tailLens, false);
          seg.position.set(x, lampY - 0.07 * hScale + i * 0.07 * hScale, zFace - 0.001);
          seg.rotation.y = Math.PI;
        }
        makeTailGlow(x, lampY, zGlow, 0.12, panelH * 1.1, 0.24);
      }
      for (const side of [-1, 1]) {
        const rev = addShellMesh(ownGeometry(roundedRectGeometry(0.08, 0.032, 0.012)), materials.reverseLens, false);
        rev.position.set(side * 0.18, lampY - 0.04, zFace + 0.005);
        rev.rotation.y = Math.PI;
      }
      addEllipsoid(materials.emblem, 0, lampY + 0.06, zFace - 0.002, 0.065, 0.015, 0.01, false);
    } else if (style === "dualRound") {
      for (const side of [-1, 1]) addRound(side * 0.44 * (tailHw / 0.82), lampY, 0.12 * hScale);
      addEllipsoid(materials.emblem, 0, lampY + 0.02, zFace - 0.002, 0.075, 0.018, 0.01, false);
    } else if (style === "rally") {
      for (const side of [-1, 1]) {
        const block = addShellMesh(ownGeometry(roundedRectGeometry(0.28 * hScale, 0.1 * hScale, 0.02)), materials.tailLens, false);
        block.position.set(side * tailHw * 0.52, lampY, zFace + 0.002);
        block.rotation.y = Math.PI;
        const frame = addShellMesh(ownGeometry(roundedRectGeometry(0.32 * hScale, 0.13 * hScale, 0.02)), materials.glossBlack, false);
        frame.position.set(side * tailHw * 0.52, lampY, zFace + 0.01);
        frame.rotation.y = Math.PI;
        makeTailGlow(side * tailHw * 0.52, lampY, zGlow, 0.35, 0.14, 0.26);
      }
      addEllipsoid(materials.emblem, 0, lampY, zFace - 0.002, 0.06, 0.015, 0.01, false);
    } else if (style === "boxRound") {
      for (const side of [-1, 1]) {
        const housing = addShellMesh(ownGeometry(roundedRectGeometry(0.26 * hScale, 0.16 * hScale, 0.02)), materials.glossBlack, false);
        housing.position.set(side * tailHw * 0.5, lampY, zFace + 0.005);
        housing.rotation.y = Math.PI;
        addRound(side * tailHw * 0.42, lampY, 0.065 * hScale);
        addRound(side * tailHw * 0.58, lampY, 0.065 * hScale);
        const rev = addShellMesh(ownGeometry(roundedRectGeometry(0.06, 0.04, 0.01)), materials.reverseLens, false);
        rev.position.set(side * tailHw * 0.5, lampY - 0.055 * hScale, zFace - 0.001);
        rev.rotation.y = Math.PI;
      }
      addEllipsoid(materials.emblem, 0, lampY, zFace - 0.002, 0.07, 0.018, 0.01, false);
    } else {
      // splitBar
      for (const side of [-1, 1]) {
        const bar = addShellMesh(capsule("x", 0.03 * hScale, tailHw * 0.62), materials.tailLens, false);
        bar.position.set(side * tailHw * 0.45, lampY, zLens);
        const inner = addShellMesh(capsule("x", 0.016 * hScale, tailHw * 0.18), materials.drlLens, false);
        inner.position.set(side * tailHw * 0.18, lampY, zLens - 0.005);
        makeTailGlow(side * tailHw * 0.45, lampY, zGlow, tailHw * 0.55, 0.12, 0.22);
      }
      addEllipsoid(materials.emblem, 0, lampY + 0.07, zFace - 0.002, 0.058, 0.014, 0.01, false);
    }

    // Licence plate
    const plateY = clamp(tailYBottom + 0.17, 0.38, lampY - panelH * 0.55);
    addPlate(tailZ - 0.03, plateY, Math.PI);
  };
  buildRear();
  // ----------------------------------------------------------------- Spoiler
  const addWing = (kind: "gt" | "swan" | "rally"): void => {
    const span = halfW * (ds.wingSpan + (kind === "rally" ? 0.08 : 0));
    const chord = kind === "swan" ? 0.28 : kind === "rally" ? 0.24 : 0.3;
    const thickness = kind === "swan" ? 0.05 : 0.055;
    const wingY = tailYTop + (kind === "swan" ? 0.02 : ds.wingRise);
    const wingZ = tailZ + (kind === "swan" ? 0.16 : 0.12);
    const wingGeom = ownGeometry(buildAirfoilGeometry(chord, thickness, span * 2));
    const wing = addShellMesh(wingGeom, materials.paint, true);
    wing.position.set(0, wingY, wingZ - chord * 0.5);
    wing.rotation.x = kind === "swan" ? -0.08 : -0.16;
    wing.name = "RearWing";

    const endPlateGeom = ownGeometry(roundedRectGeometry(chord * 0.95, thickness * 2.8, 0.02));
    for (const side of [-1, 1]) {
      const plate = addShellMesh(endPlateGeom, materials.glossBlack, false);
      plate.position.set(side * span, wingY + 0.01, wingZ - chord * 0.12);
      plate.rotation.y = side * Math.PI * 0.5;
    }

    if (kind === "swan") {
      for (const side of [-1, 1]) {
        const upright = addShellMesh(ownGeometry(new THREE.CylinderGeometry(0.028, 0.036, wingY - tailYTop + 0.06, 10)), materials.glossBlack, false);
        upright.position.set(side * span * 0.55, tailYTop + (wingY - tailYTop) * 0.35, wingZ - chord * 0.15);
        upright.rotation.z = side * -0.22;
        upright.rotation.x = 0.18;
      }
    } else {
      for (const side of [-1, 1]) {
        for (const foot of [-0.06, 0.06]) {
          const upright = addShellMesh(ownGeometry(new THREE.CylinderGeometry(0.022, 0.028, wingY - tailYTop + 0.08, 10)), materials.satinBlack, false);
          upright.position.set(side * span * 0.45 + foot * 0.2, tailYTop + (wingY - tailYTop) * 0.45, tailZ + 0.18 + foot);
          upright.rotation.x = 0.12;
        }
      }
    }
  };

  if (ds.wing === "ducktail") {
    const span = halfW * ds.wingSpan;
    const spoilerGeometry = ownGeometry(buildDucktailGeometry(bodyStations, span, tailZ + 0.39, tailZ + 0.01, ds.wingRise));
    const spoiler = addShellMesh(spoilerGeometry, materials.paint, true);
    spoiler.name = "Ducktail";
  } else if (ds.wing === "lip") {
    const span = halfW * ds.wingSpan;
    const lip = ownGeometry(buildDucktailGeometry(bodyStations, span, tailZ + 0.28, tailZ + 0.03, ds.wingRise));
    const lipMesh = addShellMesh(lip, materials.glossBlack, true);
    lipMesh.name = "LipSpoiler";
  } else if (ds.wing === "roof") {
    const roofZ = cabinRearZ + 0.06;
    const roofY = bodyTopYAt(bodyStations, roofZ, 0);
    const span = halfW * 0.72;
    const roofSpoiler = addShellMesh(capsule("x", 0.03, span * 1.7), materials.paint, false);
    roofSpoiler.position.set(0, roofY + 0.035, roofZ - 0.02);
    roofSpoiler.rotation.x = -0.28;
    roofSpoiler.scale.set(1, 0.72, 1.4);
    roofSpoiler.name = "RoofSpoiler";
  } else if (ds.wing === "gt") {
    addWing("gt");
  } else if (ds.wing === "swan") {
    addWing("swan");
  } else if (ds.wing === "rally") {
    addWing("rally");
  }

  // High-mounted stop lamp tucked under the top of the backlight.
  const stopZ = cabinRearZ + cabinLen * 0.18;
  const stopY = Math.min(peakY - 0.06, bodyTopYAt(bodyStations, stopZ, 0) + 0.04);
  const stopLampGeometry = capsule("x", 0.011, 0.34 * clamp(halfW / 0.95, 0.85, 1.1));
  const stopLamp = addShellMesh(stopLampGeometry, materials.tailLens, false);
  stopLamp.position.set(0, stopY, stopZ);
  stopLamp.rotation.x = 0.42;
  stopLamp.scale.set(1, 0.7, 0.7);

  // ---------------------------------------------------------------- Diffuser
  const diffuserDepth = ds.diffuserDepth ?? (ds.exhaust === "centerQuad" || ds.exhaust === "centerTwin" ? 0.12 : 0.08);
  const diffTop = tailYBottom + 0.08;
  const diffZ0 = tailZ + 0.005;
  const diffZ1 = tailZ + 0.11;
  const diffZ2 = tailZ + 0.31;
  const diffZ3 = tailZ + 0.51;
  const diffStations = [
    { z: diffZ0, hw: tailHw * 0.99, yBottom: tailYBottom - diffuserDepth * 0.25, ySide: tailYBottom - diffuserDepth * 0.05, yTop: diffTop, eTop: 3.4, eBottom: 3.0, tuck: 0.06 },
    { z: diffZ1, hw: tailHw * 1.04, yBottom: tailYBottom - diffuserDepth * 0.45, ySide: tailYBottom - diffuserDepth * 0.2, yTop: diffTop - 0.01, eTop: 3.5, eBottom: 3.0, tuck: 0.06 },
    { z: diffZ2, hw: tailHw * 1.02, yBottom: tailYBottom - diffuserDepth * 0.55, ySide: tailYBottom - diffuserDepth * 0.28, yTop: diffTop - 0.04, eTop: 3.5, eBottom: 3.0, tuck: 0.06 },
    { z: diffZ3, hw: tailHw * 0.92, yBottom: tailYBottom - diffuserDepth * 0.45, ySide: tailYBottom - diffuserDepth * 0.24, yTop: diffTop - 0.08, eTop: 3.2, eBottom: 3.0, tuck: 0.06 },
  ];
  const diffuserGeometry = ownGeometry(buildBodyGeometry(smoothBodyStations(diffStations, 2), 28));
  const diffuser = addShellMesh(diffuserGeometry, materials.underbody, false);
  diffuser.name = "RearDiffuser";

  const finCount = ds.diffuserFins;
  if (finCount > 0) {
    const finGeometry = ownGeometry(new THREE.CapsuleGeometry(0.013, 0.075, 3, 8));
    for (let i = 0; i < finCount; i++) {
      const t = finCount === 1 ? 0.5 : i / (finCount - 1);
      const finX = (t * 2 - 1) * tailHw * 0.42;
      const fin = addShellMesh(finGeometry, materials.satinBlack, false);
      fin.position.set(finX, tailYBottom - diffuserDepth * 0.2, tailZ + 0.04);
      fin.scale.set(1, 1, 2.1);
    }
  }
  // ---------------------------------------------------------------- Exhaust
  const exhaustProfile: THREE.Vector2[] = [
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
  const exhaustGeometry = ownGeometry(new THREE.LatheGeometry(exhaustProfile, 28));
  exhaustGeometry.rotateX(Math.PI / 2);
  const exhaustInnerGeometry = ownGeometry(new THREE.CircleGeometry(0.054, 24));
  const placeExhaust = (x: number, y: number, z: number, scale = 1): void => {
    const tip = addShellMesh(exhaustGeometry, materials.exhaust, false);
    tip.position.set(x, y, z);
    tip.scale.setScalar(scale);
    const inner = addShellMesh(exhaustInnerGeometry, materials.underbody, false);
    inner.position.set(x, y, z + 0.045 * scale);
    inner.rotation.y = Math.PI;
    inner.scale.setScalar(scale);
  };
  const exY = tailYBottom - diffuserDepth * 0.05;
  const exZ = tailZ + 0.06;
  const exOuter = tailHw * 0.52;
  switch (ds.exhaust) {
    case "twin":
      placeExhaust(-exOuter, exY, exZ);
      placeExhaust(exOuter, exY, exZ);
      break;
    case "quad":
      for (const side of [-1, 1]) {
        placeExhaust(side * exOuter, exY, exZ, 0.86);
        placeExhaust(side * (exOuter - 0.14), exY, exZ, 0.86);
      }
      break;
    case "single":
      placeExhaust(halfW * 0.32, exY, exZ, 1.05);
      break;
    case "centerTwin":
      placeExhaust(-0.09, exY, exZ, 1.0);
      placeExhaust(0.09, exY, exZ, 1.0);
      break;
    case "centerQuad":
      placeExhaust(-0.19, exY, exZ, 0.92);
      placeExhaust(-0.065, exY, exZ, 0.92);
      placeExhaust(0.065, exY, exZ, 0.92);
      placeExhaust(0.19, exY, exZ, 0.92);
      break;
  }

  // --------------------------------------------------------------- Front end
  const headGlowMaterials: THREE.SpriteMaterial[] = [];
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

  const buildFront = (): void => {
    const headY = noseYBottom + (noseYTop - noseYBottom) * 0.58;
    const headZ = noseZ - 0.1;
    const headXBase = noseHw * 0.68;

    const addHeadGlow = (x: number, y: number, z: number, sx: number, sy: number): void => {
      const mat = ownMaterial(glowSpriteMaterial.clone());
      mat.color.set(0xfff0d2);
      mat.opacity = 0.4;
      headGlowMaterials.push(mat);
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(x, y, z);
      sprite.scale.set(sx, sy, 1);
      shell.add(sprite);
    };
    const addHeadSpot = (x: number, y: number, z: number, targetX: number): void => {
      const spot = new THREE.SpotLight(
        headlightSpec.color,
        headlightSpec.intensity,
        headlightSpec.distance,
        headlightSpec.angle,
        headlightSpec.penumbra,
        headlightSpec.decay,
      );
      spot.position.set(x, y, z);
      const target = new THREE.Object3D();
      target.position.set(targetX, headlightSpec.targetY, z + headlightSpec.targetZ);
      shell.add(spot);
      shell.add(target);
      spot.target = target;
    };

    for (const side of [-1, 1] as const) {
      const sx = side * headXBase;
      if (ds.head === "projector") {
        const head = new THREE.Group();
        head.position.set(sx, headY, headZ);
        head.rotation.set(-0.3, side * 0.34, 0);
        shell.add(head);
        const housing = new THREE.Mesh(unitSphere, materials.glossBlack);
        housing.scale.set(0.226, 0.05, 0.108);
        head.add(housing);
        const lens = new THREE.Mesh(unitSphere, materials.headLens);
        lens.position.set(side * 0.004, 0.005, 0.044);
        lens.scale.set(0.208, 0.046, 0.082);
        head.add(lens);
        const projectorGeometry = capsule("x", 0.024, 0.02);
        for (const [px, pz, scx] of [[side * 0.07, 0.121, 1], [-side * 0.028, 0.123, 0.86]] as const) {
          const projector = new THREE.Mesh(projectorGeometry, materials.drlLens);
          projector.position.set(px, 0.014, pz);
          projector.scale.set(1, scx, 0.62);
          head.add(projector);
        }
        const drlGeometry = capsule("x", 0.0095, 0.235);
        const drl = new THREE.Mesh(drlGeometry, materials.drlLens);
        drl.position.set(side * 0.024, -0.014, 0.121);
        drl.rotation.z = side * 0.075;
        drl.scale.set(1, 0.7, 0.8);
        head.add(drl);
      } else if (ds.head === "slim") {
        const bar = addShellMesh(capsule("x", 0.022, 0.34), materials.headLens, false);
        bar.position.set(sx, headY + 0.02, headZ + 0.06);
        bar.rotation.set(-0.16, side * 0.3, side * 0.06);
        const drl = addShellMesh(capsule("x", 0.01, 0.4), materials.drlLens, false);
        drl.position.set(sx, headY - 0.025, headZ + 0.07);
        drl.rotation.set(-0.16, side * 0.3, side * 0.04);
      } else if (ds.head === "muscle") {
        const housing = addShellMesh(ownGeometry(roundedRectGeometry(0.44, 0.12, 0.03)), materials.glossBlack, false);
        housing.position.set(sx, headY, headZ);
        housing.rotation.y = side * 0.28;
        for (const ix of [-0.1, 0.1]) {
          const ring = addShellMesh(ownGeometry(new THREE.TorusGeometry(0.052, 0.008, 8, 20)), materials.chrome, false);
          ring.position.set(sx + ix, headY, headZ + 0.07);
          ring.rotation.y = side * 0.28;
          const core = addShellMesh(ownGeometry(new THREE.CircleGeometry(0.046, 20)), materials.headLens, false);
          core.position.set(sx + ix, headY, headZ + 0.074);
          core.rotation.y = side * 0.28;
          const proj = addShellMesh(ownGeometry(new THREE.CircleGeometry(0.028, 16)), materials.drlLens, false);
          proj.position.set(sx + ix, headY, headZ + 0.078);
          proj.rotation.y = side * 0.28;
        }
      } else if (ds.head === "yblade") {
        const blade = addShellMesh(capsule("x", 0.018, 0.32), materials.drlLens, false);
        blade.position.set(sx, headY + 0.02, headZ + 0.07);
        blade.rotation.set(-0.18, side * 0.36, side * 0.08);
        const lower = addShellMesh(capsule("x", 0.014, 0.18), materials.drlLens, false);
        lower.position.set(sx - side * 0.02, headY - 0.04, headZ + 0.09);
        lower.rotation.set(-0.14, side * 0.2, side * -0.35);
        const proj = addShellMesh(ownGeometry(new THREE.CylinderGeometry(0.034, 0.034, 0.02, 16)), materials.headLens, false);
        proj.position.set(sx + side * 0.06, headY - 0.01, headZ + 0.09);
        proj.rotation.x = Math.PI / 2;
        proj.rotation.y = side * 0.32;
      } else if (ds.head === "oval") {
        const housing = addShellMesh(ownGeometry(new THREE.CylinderGeometry(0.12, 0.12, 0.035, 24)), materials.glossBlack, false);
        housing.position.set(sx, headY, headZ + 0.04);
        housing.rotation.set(Math.PI / 2, 0, side * 0.25);
        housing.scale.set(1.35, 1, 0.72);
        const lens = addShellMesh(ownGeometry(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 24)), materials.headLens, false);
        lens.position.set(sx, headY, headZ + 0.06);
        lens.rotation.set(Math.PI / 2, 0, side * 0.25);
        lens.scale.set(1.35, 1, 0.72);
        const core = addShellMesh(ownGeometry(new THREE.CylinderGeometry(0.045, 0.045, 0.022, 18)), materials.drlLens, false);
        core.position.set(sx, headY, headZ + 0.075);
        core.rotation.set(Math.PI / 2, 0, side * 0.25);
      } else if (ds.head === "rallyRect") {
        const housing = addShellMesh(ownGeometry(roundedRectGeometry(0.34, 0.16, 0.03)), materials.glossBlack, false);
        housing.position.set(sx, headY, headZ);
        housing.rotation.y = side * 0.18;
        const lens = addShellMesh(ownGeometry(roundedRectGeometry(0.28, 0.11, 0.02)), materials.headLens, false);
        lens.position.set(sx, headY, headZ + 0.015);
        lens.rotation.y = side * 0.18;
        const bar = addShellMesh(capsule("x", 0.008, 0.22), materials.drlLens, false);
        bar.position.set(sx, headY - 0.035, headZ + 0.03);
        bar.rotation.y = side * 0.18;
      } else if (ds.head === "claw") {
        for (let i = 0; i < 3; i++) {
          const claw = addShellMesh(capsule("z", 0.011, 0.11), materials.drlLens, false);
          claw.position.set(sx + side * (i - 1) * 0.05, headY + 0.02, headZ + 0.07);
          claw.rotation.x = -0.28;
          claw.rotation.y = side * 0.3;
        }
        const proj = addShellMesh(ownGeometry(new THREE.SphereGeometry(0.038, 14, 12)), materials.headLens, false);
        proj.position.set(sx - side * 0.08, headY - 0.02, headZ + 0.08);
      } else {
        // round
        for (const ix of [-0.11, 0.11]) {
          const ring = addShellMesh(ownGeometry(new THREE.TorusGeometry(0.082, 0.009, 8, 24)), materials.chrome, false);
          ring.position.set(sx + ix, headY, headZ + 0.08);
          ring.rotation.y = side * 0.2;
          const lens = addShellMesh(ownGeometry(new THREE.CircleGeometry(0.074, 24)), materials.headLens, false);
          lens.position.set(sx + ix, headY, headZ + 0.084);
          lens.rotation.y = side * 0.2;
          const core = addShellMesh(ownGeometry(new THREE.CircleGeometry(0.04, 20)), materials.drlLens, false);
          core.position.set(sx + ix, headY, headZ + 0.088);
          core.rotation.y = side * 0.2;
        }
      }

      const marker = addEllipsoid(materials.amberLens, side * (noseHw * 0.94), headY - 0.12, noseZ - 0.1, 0.038, 0.02, 0.028, false);
      marker.rotation.y = side * 0.35;
      addHeadGlow(sx, headY, noseZ + 0.02, RENDER.taillights.headlightGlowSize * 0.56, RENDER.taillights.headlightGlowSize * 0.44);
      addHeadSpot(sx, headY + 0.02, noseZ - 0.02, side * 0.46);
    }

    // Grille / nose
    const grilleY = noseYBottom + (noseYTop - noseYBottom) * 0.28;
    const grilleZ = noseZ - 0.02;
    if (ds.grille === "wide") {
      addShellMesh(ownGeometry(roundedRectGeometry(noseHw * 0.86, 0.14, 0.045)), materials.glossBlack, false).position.set(0, grilleY, grilleZ);
      const barGeom = capsule("x", 0.007, noseHw * 0.72);
      for (let i = 0; i < ds.grilleBars; i++) {
        const by = grilleY - 0.03 + i * 0.05;
        const bar = addShellMesh(barGeom, materials.darkPlastic, false);
        bar.position.set(0, by, grilleZ + 0.02);
        bar.scale.set(1, 0.8, 1);
      }
      for (const side of [-1, 1]) {
        const intake = addShellMesh(ownGeometry(roundedRectGeometry(0.17, 0.082, 0.035)), materials.glossBlack, false);
        intake.position.set(side * noseHw * 0.66, grilleY - 0.02, grilleZ - 0.01);
        intake.rotation.y = side * 0.12;
      }
    } else if (ds.grille === "split") {
      for (const side of [-1, 1]) {
        const intake = addShellMesh(ownGeometry(roundedRectGeometry(noseHw * 0.45, 0.16, 0.04)), materials.glossBlack, false);
        intake.position.set(side * noseHw * 0.34, grilleY, grilleZ);
        intake.rotation.y = side * 0.08;
        const bar = addShellMesh(capsule("x", 0.006, noseHw * 0.34), materials.darkPlastic, false);
        bar.position.set(side * noseHw * 0.34, grilleY, grilleZ + 0.02);
      }
      addShellMesh(capsule("y", 0.016, 0.12), materials.glossBlack, false).position.set(0, grilleY, grilleZ + 0.01);
    } else if (ds.grille === "scoop") {
      addShellMesh(ownGeometry(roundedRectGeometry(noseHw * 1.1, 0.2, 0.05)), materials.glossBlack, false).position.set(0, grilleY - 0.02, grilleZ);
      const barGeom = capsule("x", 0.01, noseHw * 0.95);
      for (let i = 0; i < Math.max(2, ds.grilleBars); i++) {
        const bar = addShellMesh(barGeom, materials.darkPlastic, false);
        bar.position.set(0, grilleY - 0.05 + i * 0.05, grilleZ + 0.02);
      }
      addShellMesh(ownGeometry(roundedRectGeometry(noseHw * 0.42, 0.08, 0.02)), materials.glossBlack, false).position.set(0, noseYTop - 0.02, grilleZ - 0.01);
    } else if (ds.grille === "mesh") {
      const frame = addShellMesh(ownGeometry(roundedRectGeometry(noseHw * 0.95, 0.17, 0.04)), materials.glossBlack, false);
      frame.position.set(0, grilleY, grilleZ);
      const barGeom = capsule("x", 0.006, noseHw * 0.82);
      for (let i = 0; i < 4; i++) {
        const bar = addShellMesh(barGeom, materials.chrome, false);
        bar.position.set(0, grilleY - 0.05 + i * 0.035, grilleZ + 0.02);
        bar.scale.set(1, 0.7, 1);
      }
    } else {
      // minimal
      addShellMesh(ownGeometry(roundedRectGeometry(noseHw * 0.5, 0.1, 0.035)), materials.glossBlack, false).position.set(0, grilleY + 0.02, grilleZ);
      for (const side of [-1, 1]) {
        const intake = addShellMesh(ownGeometry(roundedRectGeometry(0.26, 0.08, 0.03)), materials.glossBlack, false);
        intake.position.set(side * noseHw * 0.62, grilleY - 0.02, grilleZ - 0.015);
        intake.rotation.y = side * 0.18;
      }
    }

    addEllipsoid(materials.emblem, 0, grilleY + 0.1, noseZ + 0.01, 0.036, 0.014, 0.012, false);

    if (ds.fogLamps) {
      for (const side of [-1, 1]) {
        const fog = addShellMesh(ownGeometry(new THREE.CylinderGeometry(0.042, 0.042, 0.02, 16)), materials.drlLens, false);
        fog.position.set(side * noseHw * 0.52, grilleY - 0.02, noseZ - 0.01);
        fog.rotation.x = Math.PI / 2;
        fog.rotation.y = side * 0.18;
        addShellMesh(ownGeometry(new THREE.TorusGeometry(0.045, 0.006, 8, 18)), materials.chrome, false).position.set(side * noseHw * 0.52, grilleY - 0.02, noseZ);
        (shell.children[shell.children.length - 1] as THREE.Mesh).rotation.y = side * 0.18;
      }
    }

    if (ds.splitter) {
      const splitter = addShellMesh(capsule("x", 0.028, tailHw * 1.55), materials.satinBlack, false);
      splitter.position.set(0, noseYBottom + 0.04, noseZ - 0.13);
      splitter.scale.set(1, 0.72, 2.1);
    }
  };
  buildFront();
  // ------------------------------------------------------------------- Hood
  const hoodFrontZ = noseZ - 0.28;
  const hoodRearZ = cabinFrontZ + 0.06;
  const hoodMidZ = (hoodFrontZ + hoodRearZ) * 0.5;
  if (ds.vents === "twin") {
    for (const side of [-1, 1]) {
      const vent = addShellMesh(
        ownGeometry(buildHoodVentGeometry(bodyStations, side * halfW * 0.32, hoodFrontZ, hoodMidZ, 0.04 * hScale, 6, 0.008)),
        materials.glossBlack,
        false,
      );
      vent.name = "HoodVent";
      const seam = addShellMesh(
        ownGeometry(buildHoodSeamGeometry(bodyStations, side * halfW * 0.72, hoodFrontZ + 0.02, hoodRearZ)),
        materials.glossBlack,
        false,
      );
      seam.name = "HoodShutLine";
    }
  } else if (ds.vents === "center") {
    const vent = addShellMesh(
      ownGeometry(buildHoodVentGeometry(bodyStations, 0, hoodFrontZ - 0.05, hoodMidZ + 0.05, 0.06 * hScale, 7, 0.009)),
      materials.glossBlack,
      false,
    );
    vent.name = "HoodVent";
    for (const side of [-1, 1]) {
      const seam = addShellMesh(
        ownGeometry(buildHoodSeamGeometry(bodyStations, side * halfW * 0.72, hoodFrontZ + 0.02, hoodRearZ)),
        materials.glossBlack,
        false,
      );
      seam.name = "HoodShutLine";
    }
  } else if (ds.vents === "scoop") {
    const scoop = addShellMesh(
      ownGeometry(buildHoodScoopGeometry(bodyStations, 0, halfW * 0.24, hoodFrontZ - 0.02, hoodRearZ + 0.12, 0.055 * hScale)),
      materials.paint,
      false,
    );
    scoop.name = "HoodScoop";
    // dark intake mouth
    const mouthY = bodyTopYAt(bodyStations, hoodFrontZ - 0.03, 0) + 0.03;
    const mouth = addShellMesh(ownGeometry(roundedRectGeometry(halfW * 0.38, 0.05 * hScale, 0.015)), materials.glossBlack, false);
    mouth.position.set(0, mouthY, hoodFrontZ - 0.03);
    mouth.rotation.x = -0.28;
    for (const side of [-1, 1]) {
      const seam = addShellMesh(
        ownGeometry(buildHoodSeamGeometry(bodyStations, side * halfW * 0.72, hoodFrontZ + 0.02, hoodRearZ)),
        materials.glossBlack,
        false,
      );
      seam.name = "HoodShutLine";
    }
  } else {
    for (const side of [-1, 1]) {
      const seam = addShellMesh(
        ownGeometry(buildHoodSeamGeometry(bodyStations, side * halfW * 0.72, hoodFrontZ + 0.02, hoodRearZ)),
        materials.glossBlack,
        false,
      );
      seam.name = "HoodShutLine";
    }
  }

  // Racing stripes
  if (ds.stripes) {
    const stripeZFront = noseZ - 0.18;
    const stripeZRear = tailZ + 0.18;
    for (const side of [-1, 1]) {
      const stripe = addShellMesh(
        ownGeometry(buildTopStripeGeometry(bodyStations, side * halfW * 0.16, 0.055, stripeZFront, stripeZRear, 0.0026)),
        materials.glossBlack,
        false,
      );
      stripe.name = "RacingStripe";
    }
  }

  // Twin wiper blades parked along the base of the windscreen.
  const wiperGeometry = capsule("x", 0.0075, 0.36);
  const wiperY = bodyTopYAt(bodyStations, cabinFrontZ + 0.05, 0) + 0.02;
  for (const side of [-1, 1]) {
    const wiper = addShellMesh(wiperGeometry, materials.satinBlack, false);
    wiper.position.set(side * halfW * 0.28, wiperY, cabinFrontZ + 0.05);
    wiper.rotation.set(0.32, side * -0.06, side * 0.1);
  }

  // Underbody pan closes the gap between the axles at low viewing angles.
  addEllipsoid(materials.underbody, 0, tailYBottom - 0.04, 0, halfW * 0.86, 0.038, halfL * 0.82);

  // ------------------------------------------------------------------- Wheels
  const frontSet = createWheelGeometries(spec.wheelRadius, spec.wheelWidthFront, ds.wheel);
  const rearSet = createWheelGeometries(spec.wheelRadius, spec.wheelWidthRear, ds.wheel);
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
    for (const mat of tailGlowMaterials) mat.opacity = braking ? 0.86 : 0.24;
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