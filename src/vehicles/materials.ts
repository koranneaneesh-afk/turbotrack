import * as THREE from "three";
import { TUNING } from "../config/tuning";
import type { CarSpec } from "./types";
import {
  createCarbonTexture,
  createFlakeNormalTexture,
  createPlateTexture,
  createTyreTextures,
} from "../render/proceduralTextures";

export interface CarMaterials {
  readonly paint: THREE.MeshPhysicalMaterial;
  readonly glass: THREE.MeshPhysicalMaterial;
  readonly trim: THREE.MeshStandardMaterial;
  readonly glossBlack: THREE.MeshStandardMaterial;
  readonly satinBlack: THREE.MeshStandardMaterial;
  readonly darkPlastic: THREE.MeshStandardMaterial;
  readonly underbody: THREE.MeshStandardMaterial;
  readonly interior: THREE.MeshStandardMaterial;
  readonly leather: THREE.MeshStandardMaterial;
  readonly chrome: THREE.MeshStandardMaterial;
  readonly exhaust: THREE.MeshStandardMaterial;
  readonly rubber: THREE.MeshStandardMaterial;
  readonly rim: THREE.MeshStandardMaterial;
  readonly disc: THREE.MeshStandardMaterial;
  readonly caliper: THREE.MeshPhysicalMaterial;
  readonly mirrorGlass: THREE.MeshStandardMaterial;
  readonly headLens: THREE.MeshStandardMaterial;
  readonly drlLens: THREE.MeshStandardMaterial;
  readonly tailLens: THREE.MeshStandardMaterial;
  readonly reverseLens: THREE.MeshStandardMaterial;
  readonly amberLens: THREE.MeshStandardMaterial;
  readonly plate: THREE.MeshStandardMaterial;
  readonly emblem: THREE.MeshStandardMaterial;
  dispose(): void;
}

export interface CarMaterialSet {
  materials: CarMaterials;
  readonly flakeNormal: THREE.Texture;
  readonly carbon: THREE.Texture;
  readonly plateTexture: THREE.Texture;
}

/** PBR material palette for the procedural Kestrel Vanta R. */
export function createCarMaterials(spec: CarSpec, anisotropy = TUNING.render.anisotropy): CarMaterialSet {
  const flakeNormal = createFlakeNormalTexture(anisotropy);
  const carbon = createCarbonTexture(anisotropy);
  const plateTexture = createPlateTexture();
  const tyre = createTyreTextures(anisotropy);
  const textures: THREE.Texture[] = [flakeNormal, carbon, plateTexture, tyre.map];
  if (tyre.roughnessMap) textures.push(tyre.roughnessMap);
  if (tyre.normalMap) textures.push(tyre.normalMap);

  const paint = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(spec.visual.paint),
    metalness: 0.46,
    roughness: 0.31,
    clearcoat: 1.0,
    clearcoatRoughness: 0.038,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.11, 0.11),
    envMapIntensity: 1.28,
  });

  // Dark privacy glass with strong sky reflection. An interior is modelled
  // behind it, so it reads as glazing rather than a painted shell.
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x050a11,
    metalness: 0.55,
    roughness: 0.035,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    envMapIntensity: 2.7,
    side: THREE.FrontSide,
  });

  const trim = new THREE.MeshStandardMaterial({
    map: carbon,
    color: 0xb8b8c0,
    roughness: 0.4,
    metalness: 0.35,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.08, 0.08),
    envMapIntensity: 0.9,
  });

  const glossBlack = new THREE.MeshStandardMaterial({
    color: 0x0a0c10,
    metalness: 0.4,
    roughness: 0.24,
    envMapIntensity: 1.15,
  });

  const satinBlack = new THREE.MeshStandardMaterial({
    color: 0x0a0b0e,
    metalness: 0.1,
    roughness: 0.64,
    envMapIntensity: 0.28,
  });

  const darkPlastic = new THREE.MeshStandardMaterial({
    map: carbon,
    color: 0x3c3f47,
    roughness: 0.68,
    metalness: 0.14,
    envMapIntensity: 0.55,
  });

  const underbody = new THREE.MeshStandardMaterial({
    color: 0x07080a,
    metalness: 0.08,
    roughness: 0.9,
    envMapIntensity: 0.3,
    side: THREE.DoubleSide,
  });

  const interior = new THREE.MeshStandardMaterial({
    color: 0x101116,
    metalness: 0.04,
    roughness: 0.86,
    envMapIntensity: 0.35,
    side: THREE.DoubleSide,
  });

  const leather = new THREE.MeshStandardMaterial({
    color: 0x20222a,
    metalness: 0.03,
    roughness: 0.64,
    envMapIntensity: 0.4,
  });

  const chrome = new THREE.MeshStandardMaterial({
    color: 0xdfe4ee,
    metalness: 1.0,
    roughness: 0.14,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.04, 0.04),
    envMapIntensity: 1.55,
  });

  const exhaust = new THREE.MeshStandardMaterial({
    color: 0x8f949e,
    metalness: 1.0,
    roughness: 0.26,
    envMapIntensity: 1.4,
    side: THREE.DoubleSide,
  });

  const rubber = new THREE.MeshStandardMaterial({
    map: tyre.map,
    roughnessMap: tyre.roughnessMap ?? null,
    normalMap: tyre.normalMap ?? null,
    normalScale: new THREE.Vector2(1.25, 1.25),
    color: 0xffffff,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  const rim = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.visual.wheelColor),
    metalness: 0.9,
    roughness: 0.22,
    envMapIntensity: 1.45,
    side: THREE.DoubleSide,
  });

  const disc = new THREE.MeshStandardMaterial({
    color: 0xa9afba,
    metalness: 0.95,
    roughness: 0.34,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.14, 0.14),
    envMapIntensity: 1.15,
  });

  const caliper = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(spec.visual.caliperColor),
    metalness: 0.32,
    roughness: 0.32,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.05, 0.05),
    envMapIntensity: 1.0,
  });

  const mirrorGlass = new THREE.MeshStandardMaterial({
    color: 0x9aa7ba,
    metalness: 1.0,
    roughness: 0.05,
    envMapIntensity: 1.8,
  });

  // Smoked glassy lamp cover over the black housing; the warm DRL and
  // projector cores sit in front of it so the lens reads as glass, not paint.
  const headLens = new THREE.MeshPhysicalMaterial({
    color: 0x7386a0,
    metalness: 0.5,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    emissive: new THREE.Color(0xffe2b4),
    emissiveIntensity: 0.26,
    envMapIntensity: 2.6,
  });

  const drlLens = new THREE.MeshStandardMaterial({
    color: 0xfff8ec,
    emissive: new THREE.Color(TUNING.render.headlights.color),
    emissiveIntensity: 3.1,
    roughness: 0.18,
    metalness: 0.1,
  });

  const tailLens = new THREE.MeshStandardMaterial({
    color: 0x240004,
    emissive: new THREE.Color(0xff0818),
    emissiveIntensity: 1.3,
    roughness: 0.14,
    metalness: 0.2,
    envMapIntensity: 1.3,
  });

  const reverseLens = new THREE.MeshStandardMaterial({
    color: 0xd9d4c8,
    emissive: new THREE.Color(0xfff2d8),
    emissiveIntensity: 0.18,
    roughness: 0.18,
    metalness: 0.15,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.06, 0.06),
  });

  const amberLens = new THREE.MeshStandardMaterial({
    color: 0x3c1a00,
    emissive: new THREE.Color(0xff8412),
    emissiveIntensity: 1.7,
    roughness: 0.22,
    metalness: 0.15,
  });

  const plate = new THREE.MeshStandardMaterial({
    map: plateTexture,
    color: 0xf2f0e8,
    roughness: 0.48,
    metalness: 0.12,
    envMapIntensity: 0.8,
  });

  const emblem = new THREE.MeshStandardMaterial({
    color: 0xe9eaf0,
    metalness: 1.0,
    roughness: 0.18,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.04, 0.04),
    envMapIntensity: 1.5,
  });

  const allMaterials: THREE.Material[] = [
    paint,
    glass,
    trim,
    glossBlack,
    satinBlack,
    darkPlastic,
    underbody,
    interior,
    leather,
    chrome,
    exhaust,
    rubber,
    rim,
    disc,
    caliper,
    mirrorGlass,
    headLens,
    drlLens,
    tailLens,
    reverseLens,
    amberLens,
    plate,
    emblem,
  ];

  const materials: CarMaterials = {
    paint,
    glass,
    trim,
    glossBlack,
    satinBlack,
    darkPlastic,
    underbody,
    interior,
    leather,
    chrome,
    exhaust,
    rubber,
    rim,
    disc,
    caliper,
    mirrorGlass,
    headLens,
    drlLens,
    tailLens,
    reverseLens,
    amberLens,
    plate,
    emblem,
    dispose(): void {
      for (const material of allMaterials) material.dispose();
      for (const texture of textures) texture.dispose();
    },
  };

  return { materials, flakeNormal, carbon, plateTexture };
}
