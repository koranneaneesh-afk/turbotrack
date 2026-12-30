import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CarSpec } from "./types";
import { createProceduralCar, type CarVisual } from "./proceduralCar";

function findNode(root: THREE.Object3D, candidates: readonly string[]): THREE.Object3D | null {
  const wanted = candidates.map((c) => c.toLowerCase());
  let found: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (found) return;
    const name = obj.name.toLowerCase();
    if (wanted.some((w) => name === w || name.includes(w))) found = obj;
  });
  return found;
}

function wrapWheel(node: THREE.Object3D | null, fallbackPos: THREE.Vector3): { steer: THREE.Group; spin: THREE.Group } {
  const steer = new THREE.Group();
  steer.name = "WheelSteer";
  const spin = new THREE.Group();
  spin.name = "WheelSpin";
  steer.add(spin);
  steer.position.copy(fallbackPos);
  if (node) {
    const world = new THREE.Vector3();
    node.getWorldPosition(world);
    steer.position.copy(world);
    const parent = node.parent;
    if (parent) parent.remove(node);
    node.position.set(0, 0, 0);
    node.quaternion.identity();
    spin.add(node);
  }
  return { steer, spin };
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) for (const m of mat) m.dispose();
    else mat?.dispose?.();
  });
}

/**
 * Loads a GLB car and normalizes it to the game's coordinate convention:
 * +Z forward, +X left, +Y up, metres, wheels as steer/spin pivots.
 * Falls back to procedural car when URL is missing or load fails.
 */
export async function loadCarVisual(spec: CarSpec): Promise<CarVisual> {
  if (!spec.glb) return createProceduralCar(spec);
  const url = spec.glb.startsWith("http") ? spec.glb : `${import.meta.env.BASE_URL}${spec.glb.replace(/^\//, "")}`;
  try {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    const root = gltf.scene;
    root.name = `${spec.manufacturer} ${spec.name}`;

    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z);
    let scale = 1;
    if (maxDim > 100) scale = 0.001;
    else if (maxDim > 20) scale = 0.01;
    root.scale.setScalar(scale);
    box.setFromObject(root);
    box.getCenter(center);
    root.position.sub(center);
    box.setFromObject(root);
    root.position.y -= box.min.y;

    root.traverse((obj) => {
      obj.castShadow = true;
      obj.receiveShadow = true;
    });

    const a = spec.wheelbase * (1 - spec.weightDistributionFront);
    const b = spec.wheelbase - a;
    const halfTrackF = spec.trackFront * 0.5;
    const halfTrackR = spec.trackRear * 0.5;
    const fallback = [
      new THREE.Vector3(halfTrackF, spec.wheelRadius, a),
      new THREE.Vector3(-halfTrackF, spec.wheelRadius, a),
      new THREE.Vector3(halfTrackR, spec.wheelRadius, -b),
      new THREE.Vector3(-halfTrackR, spec.wheelRadius, -b),
    ];
    const names = [
      ["wheel_fl", "front_left", "fl_wheel", "wheel.frontleft"],
      ["wheel_fr", "front_right", "fr_wheel", "wheel.frontright"],
      ["wheel_rl", "rear_left", "rl_wheel", "wheel.rearleft"],
      ["wheel_rr", "rear_right", "rr_wheel", "wheel.rearright"],
    ] as const;

    const wheels = names.map((n, i) => {
      const node = findNode(root, n);
      const w = wrapWheel(node, fallback[i]!);
      return { steer: w.steer, spin: w.spin };
    });

    const container = new THREE.Group();
    container.name = root.name;
    const body = new THREE.Group();
    body.name = "SprungBody";
    body.position.y = spec.cgHeight;
    const shell = new THREE.Group();
    shell.position.y = -spec.cgHeight;
    shell.add(root);
    body.add(shell);
    container.add(body);
    for (const w of wheels) container.add(w.steer);

    return {
      root: container,
      body,
      wheels,
      update(pose, wheelStates) {
        container.position.set(pose.x, 0, pose.z);
        container.rotation.y = pose.heading;
        body.position.y = spec.cgHeight + pose.heave;
        body.rotation.x = -pose.pitch;
        body.rotation.z = pose.roll;
        for (let i = 0; i < wheels.length; i++) {
          const w = wheels[i]!;
          const st = wheelStates[i];
          w.steer.rotation.y = st ? st.steerAngle : 0;
          w.spin.rotation.x = pose.wheelSpin[i] ?? 0;
        }
      },
      dispose() {
        disposeObject(container);
      },
    };
  } catch (err) {
    console.warn(`[MIDNIGHT VECTOR] GLB load failed for ${spec.id}, using procedural car`, err);
    return createProceduralCar(spec);
  }
}
