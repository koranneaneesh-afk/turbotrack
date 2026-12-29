import * as THREE from "three";
import { TUNING } from "../config/tuning";
import { degToRad } from "../core/math";
import { createSkyEquirectTexture } from "./proceduralTextures";

const RENDER = TUNING.render;

export interface EnvironmentRig {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly rim: THREE.DirectionalLight;
  readonly ambient: THREE.AmbientLight;
  /** Unit vector pointing from the scene toward the sun. */
  readonly sunDirection: THREE.Vector3;
  /** Keep the shadow-casting sun frustum centred on the player. */
  update(focusX: number, focusZ: number): void;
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
  const envTarget = pmrem.fromEquirectangular(skyTexture);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = RENDER.environmentIntensity;
  pmrem.dispose();

  scene.fog = new THREE.FogExp2(RENDER.fogColor, RENDER.fogDensity);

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

  return {
    sun,
    hemi,
    rim,
    ambient,
    sunDirection: SUN_DIRECTION,
    update,
    dispose(): void {
      envTarget.dispose();
      skyTexture.dispose();
    },
  };
}
