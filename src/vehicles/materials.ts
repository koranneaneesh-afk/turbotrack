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
  readonly darkPlastic: THREE.MeshStandardMaterial;
  readonly chrome: THREE.MeshStandardMaterial;
  readonly rubber: THREE.MeshStandardMaterial;
  readonly rim: THREE.MeshStandardMaterial;
  readonly disc: THREE.MeshStandardMaterial;
  readonly caliper: THREE.MeshPhysicalMaterial;
  readonly headLens: THREE.MeshStandardMaterial;
  readonly tailLens: THREE.MeshStandardMaterial;
  readonly reverseLens: THREE.MeshStandardMaterial;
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
    metalness: 0.52,
    roughness: 0.3,
    clearcoat: 1.0,
    clearcoatRoughness: 0.055,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.18, 0.18),
    envMapIntensity: 1.35,
  });

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0a1018,
    metalness: 0.4,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
    envMapIntensity: 2.2,
    side: THREE.FrontSide,
  });

  const trim = new THREE.MeshStandardMaterial({
    map: carbon,
    color: 0xd0d0d6,
    roughness: 0.42,
    metalness: 0.32,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.1, 0.1),
    envMapIntensity: 0.9,
  });

  const darkPlastic = new THREE.MeshStandardMaterial({
    map: carbon,
    color: 0x55585f,
    roughness: 0.72,
    metalness: 0.12,
    envMapIntensity: 0.55,
  });

  const chrome = new THREE.MeshStandardMaterial({
    color: 0xdfe4ee,
    metalness: 1.0,
    roughness: 0.16,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.06, 0.06),
    envMapIntensity: 1.5,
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
    map: carbon,
    color: new THREE.Color(spec.visual.wheelColor),
    metalness: 0.9,
    roughness: 0.26,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.1, 0.1),
    envMapIntensity: 1.35,
    side: THREE.DoubleSide,
  });

  const disc = new THREE.MeshStandardMaterial({
    color: 0xb6bcc8,
    metalness: 0.95,
    roughness: 0.32,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.16, 0.16),
    envMapIntensity: 1.2,
  });

  const caliper = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(spec.visual.caliperColor),
    metalness: 0.35,
    roughness: 0.34,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.06, 0.06),
    envMapIntensity: 1.0,
  });

  const headLens = new THREE.MeshStandardMaterial({
    color: 0xfff6e2,
    emissive: new THREE.Color(TUNING.render.headlights.color),
    emissiveIntensity: 3.2,
    roughness: 0.14,
    metalness: 0.2,
    envMapIntensity: 1.4,
  });

  const tailLens = new THREE.MeshStandardMaterial({
    color: 0x4a020a,
    emissive: new THREE.Color(0xff1636),
    emissiveIntensity: 1.9,
    roughness: 0.2,
    metalness: 0.25,
    envMapIntensity: 1.1,
  });

  const reverseLens = new THREE.MeshStandardMaterial({
    color: 0xd8d2c4,
    emissive: new THREE.Color(0xfff2d8),
    emissiveIntensity: 0.25,
    roughness: 0.2,
    metalness: 0.15,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.08, 0.08),
  });

  const plate = new THREE.MeshStandardMaterial({
    map: plateTexture,
    color: 0xf2f0e8,
    roughness: 0.5,
    metalness: 0.12,
    envMapIntensity: 0.8,
  });

  const emblem = new THREE.MeshStandardMaterial({
    color: 0xe9eaf0,
    metalness: 1.0,
    roughness: 0.2,
    normalMap: flakeNormal,
    normalScale: new THREE.Vector2(0.05, 0.05),
    envMapIntensity: 1.5,
  });

  const allMaterials: THREE.Material[] = [
    paint,
    glass,
    trim,
    darkPlastic,
    chrome,
    rubber,
    rim,
    disc,
    caliper,
    headLens,
    tailLens,
    reverseLens,
    plate,
    emblem,
  ];

  const materials: CarMaterials = {
    paint,
    glass,
    trim,
    darkPlastic,
    chrome,
    rubber,
    rim,
    disc,
    caliper,
    headLens,
    tailLens,
    reverseLens,
    plate,
    emblem,
    dispose(): void {
      for (const material of allMaterials) material.dispose();
      for (const texture of textures) texture.dispose();
    },
  };

  return { materials, flakeNormal, carbon, plateTexture };
}
