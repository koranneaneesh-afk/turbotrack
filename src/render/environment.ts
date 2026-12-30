import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { TUNING } from "../config/tuning";
import { degToRad } from "../core/math";
import { createSkyEquirectTexture } from "./proceduralTextures";

const RENDER = TUNING.render;

export type LightingPreset = "night" | "dusk" | "day";

export interface EnvironmentRig {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly rim: THREE.DirectionalLight;
  readonly ambient: THREE.AmbientLight;
  /** Unit vector pointing from the scene toward the sun. */
  readonly sunDirection: THREE.Vector3;
  /** Keep the shadow-casting sun frustum centred on the player. */
  update(focusX: number, focusZ: number): void;
  setPreset(preset: LightingPreset, wet: boolean): void;
  dispose(): void;
}

const SUN_DIRECTION = (() => {
  const azimuth = degToRad(RENDER.sun.azimuthDeg);
  const elevation = degToRad(RENDER.sun.elevationDeg);
  return new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation),
  ).normalize();
})();

/** Dusk sky dome, PMREM environment lighting, fog and the three-point light rig. */
export function createEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene): EnvironmentRig {
  const skyTexture = createSkyEquirectTexture();
  scene.background = skyTexture;
  scene.backgroundIntensity = 1.0;
  scene.backgroundBlurriness = 0.0;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  let envTarget = pmrem.fromEquirectangular(skyTexture);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = RENDER.environmentIntensity;

  scene.fog = new THREE.FogExp2(RENDER.fogColor, RENDER.fogDensity);

  // Load verified CC0 HDRI (Poly Haven Moonless Golf) when available; keep procedural fallback.
  let hdriTexture: THREE.DataTexture | null = null;
  let disposed = false;
  new RGBELoader().load(
    "/assets/hdri/moonless_golf_1k.hdr",
    (texture) => {
      if (disposed) {
        texture.dispose();
        pmrem.dispose();
        return;
      }
      hdriTexture = texture;
      const hdriTarget = pmrem.fromEquirectangular(texture);
      const oldTarget = envTarget;
      envTarget = hdriTarget;
      scene.environment = hdriTarget.texture;
      scene.background = texture;
      scene.backgroundIntensity = 0.72;
      scene.backgroundBlurriness = 0.02;
      oldTarget.dispose();
      pmrem.dispose();
    },
    undefined,
    () => {
      pmrem.dispose();
      // Missing/failed HDRI is non-fatal; procedural sky remains.
    },
  );

  const sun = new THREE.DirectionalLight(RENDER.sun.color, RENDER.sun.intensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(RENDER.shadowMapSize, RENDER.shadowMapSize);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 220;
  const range = RENDER.shadowRange;
  sun.shadow.camera.left = -range;
  sun.shadow.camera.right = range;
  sun.shadow.camera.top = range;
  sun.shadow.camera.bottom = -range;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 2.2;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(RENDER.hemisphere.skyColor, RENDER.hemisphere.groundColor, RENDER.hemisphere.intensity);
  scene.add(hemi);

  const ambient = new THREE.AmbientLight(RENDER.ambient.color, RENDER.ambient.intensity);
  scene.add(ambient);

  // Cool opposing rim light for dusk silhouette separation.
  const rim = new THREE.DirectionalLight(0x6f8cff, 0.55);
  rim.position.set(-SUN_DIRECTION.x * 40, 24, -SUN_DIRECTION.z * 40);
  rim.target.position.set(0, 0.7, 0);
  scene.add(rim);
  scene.add(rim.target);

  const update = (focusX: number, focusZ: number): void => {
    sun.target.position.set(focusX, 0, focusZ);
    sun.position.set(
      focusX + SUN_DIRECTION.x * RENDER.sun.offset,
      SUN_DIRECTION.y * RENDER.sun.offset,
      focusZ + SUN_DIRECTION.z * RENDER.sun.offset,
    );
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
  };
  update(0, 0);

  const setPreset = (preset: LightingPreset, wet: boolean): void => {
    if (preset === "day") {
      sun.color.setHex(0xfff2d8);
      sun.intensity = 2.6;
      hemi.color.setHex(0xcfe3ff);
      hemi.groundColor.setHex(0x6a6a62);
      hemi.intensity = 0.9;
      ambient.color.setHex(0xffffff);
      ambient.intensity = 0.16;
      rim.color.setHex(0xaec6ff);
      rim.intensity = 0.35;
      scene.fog = new THREE.FogExp2(wet ? 0x8a98a8 : 0xb7c8dd, wet ? 0.0016 : 0.00055);
      scene.environmentIntensity = 1.1;
      renderer.toneMappingExposure = 1.05;
    } else if (preset === "dusk") {
      sun.color.setHex(0xffb27a);
      sun.intensity = 1.8;
      hemi.color.setHex(0x8da4e8);
      hemi.groundColor.setHex(0x3a2c2c);
      hemi.intensity = 0.7;
      ambient.color.setHex(0x5f5a86);
      ambient.intensity = 0.22;
      rim.color.setHex(0x7c90ff);
      rim.intensity = 0.6;
      scene.fog = new THREE.FogExp2(wet ? 0x2a2f3a : 0x4a3f54, wet ? 0.0022 : 0.0011);
      scene.environmentIntensity = 0.95;
      renderer.toneMappingExposure = 1.0;
    } else {
      sun.color.setHex(RENDER.sun.color);
      sun.intensity = RENDER.sun.intensity;
      hemi.color.setHex(RENDER.hemisphere.skyColor);
      hemi.groundColor.setHex(RENDER.hemisphere.groundColor);
      hemi.intensity = RENDER.hemisphere.intensity;
      ambient.color.setHex(RENDER.ambient.color);
      ambient.intensity = RENDER.ambient.intensity;
      rim.color.setHex(0x6f8cff);
      rim.intensity = 0.55;
      scene.fog = new THREE.FogExp2(wet ? 0x070b12 : RENDER.fogColor, wet ? 0.0028 : RENDER.fogDensity);
      scene.environmentIntensity = RENDER.environmentIntensity;
      renderer.toneMappingExposure = RENDER.exposure;
    }
  };

  setPreset("night", false);

  return {
    sun,
    hemi,
    rim,
    ambient,
    sunDirection: SUN_DIRECTION,
    update,
    setPreset,
    dispose(): void {
      disposed = true;
      envTarget.dispose();
      skyTexture.dispose();
      if (hdriTexture) hdriTexture.dispose();
    },
  };
}
