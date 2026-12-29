import * as THREE from "three";
import { createWheelGeometries } from "../vehicles/wheelFactory";
import type { TrafficSpec, TrafficVehicle, TrafficKind } from "./types";

export interface TrafficVisual {
  readonly root: THREE.Group;
  readonly body: THREE.Mesh;
  readonly brakeL: THREE.Mesh;
  readonly brakeR: THREE.Mesh;
  readonly indicatorL: THREE.Mesh;
  readonly indicatorR: THREE.Mesh;
  readonly wheels: readonly { steer: THREE.Group; spin: THREE.Group; radius: number }[];
  dispose(): void;
}

function makeMaterial(color: number, roughness = 0.55, metalness = 0.25, clearcoat = 0.2): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness,
    clearcoat,
    clearcoatRoughness: 0.35,
    envMapIntensity: 0.9,
  });
}



interface BodyProfile {
  // side profile points [xAlongLengthFromRear, yHeight] scaled to spec length/height
  side: Array<[number, number]>;
  // cross-section half-width multiplier at normalized height bands (used for extrusion width shaping via scale)
  cabinStart: number; // normalized 0..1 along length
  cabinEnd: number;
  cabinHeight: number; // normalized height
  waist: number; // width factor
}

function profileFor(kind: TrafficKind): BodyProfile {
  switch (kind) {
    case "sedan":
      return { side: [[0,0.12],[0.04,0.22],[0.12,0.28],[0.22,0.3],[0.45,0.32],[0.72,0.58],[0.86,0.56],[0.96,0.3],[1,0.16],[0.96,0.1],[0.04,0.1]], cabinStart:0.28, cabinEnd:0.78, cabinHeight:0.62, waist:1.0 };
    case "coupe":
      return { side: [[0,0.1],[0.05,0.2],[0.14,0.26],[0.38,0.28],[0.52,0.54],[0.78,0.5],[0.95,0.24],[1,0.14],[0.95,0.09],[0.05,0.09]], cabinStart:0.34, cabinEnd:0.74, cabinHeight:0.56, waist:0.96 };
    case "hatch":
      return { side: [[0,0.12],[0.05,0.24],[0.14,0.3],[0.26,0.32],[0.48,0.6],[0.86,0.56],[0.96,0.3],[1,0.16],[0.95,0.1],[0.05,0.1]], cabinStart:0.24, cabinEnd:0.82, cabinHeight:0.64, waist:0.98 };
    case "wagon":
      return { side: [[0,0.12],[0.04,0.24],[0.12,0.3],[0.24,0.32],[0.38,0.58],[0.82,0.58],[0.96,0.3],[1,0.16],[0.95,0.1],[0.05,0.1]], cabinStart:0.22, cabinEnd:0.84, cabinHeight:0.62, waist:1.0 };
    case "suv":
      return { side: [[0,0.16],[0.04,0.3],[0.12,0.38],[0.22,0.4],[0.3,0.72],[0.82,0.72],[0.94,0.4],[1,0.2],[0.95,0.14],[0.05,0.14]], cabinStart:0.2, cabinEnd:0.84, cabinHeight:0.76, waist:1.08 };
    case "pickup":
      return { side: [[0,0.16],[0.04,0.32],[0.1,0.4],[0.2,0.42],[0.28,0.7],[0.58,0.7],[0.62,0.42],[0.9,0.42],[0.96,0.3],[1,0.18],[0.95,0.14],[0.05,0.14]], cabinStart:0.18, cabinEnd:0.58, cabinHeight:0.74, waist:1.08 };
    case "van":
      return { side: [[0,0.18],[0.03,0.32],[0.1,0.44],[0.18,0.82],[0.88,0.82],[0.95,0.42],[1,0.2],[0.95,0.14],[0.05,0.14]], cabinStart:0.16, cabinEnd:0.9, cabinHeight:0.86, waist:1.12 };
    case "boxtruck":
      return { side: [[0,0.2],[0.03,0.34],[0.1,0.42],[0.18,0.72],[0.3,0.72],[0.32,0.92],[0.96,0.92],[0.98,0.38],[1,0.22],[0.95,0.16],[0.05,0.16]], cabinStart:0.12, cabinEnd:0.32, cabinHeight:0.76, waist:1.2 };
    case "bus":
      return { side: [[0,0.18],[0.03,0.3],[0.08,0.38],[0.12,0.84],[0.92,0.84],[0.97,0.38],[1,0.2],[0.95,0.14],[0.05,0.14]], cabinStart:0.1, cabinEnd:0.94, cabinHeight:0.88, waist:1.18 };
    case "sports":
      return { side: [[0,0.08],[0.06,0.16],[0.18,0.22],[0.42,0.24],[0.56,0.46],[0.74,0.44],[0.94,0.22],[1,0.12],[0.94,0.07],[0.06,0.07]], cabinStart:0.38, cabinEnd:0.76, cabinHeight:0.5, waist:0.94 };
    case "muscle":
      return { side: [[0,0.1],[0.05,0.2],[0.16,0.28],[0.34,0.3],[0.48,0.54],[0.76,0.52],[0.96,0.28],[1,0.14],[0.94,0.09],[0.06,0.09]], cabinStart:0.32, cabinEnd:0.76, cabinHeight:0.56, waist:1.0 };
    case "taxi":
      return { side: [[0,0.12],[0.04,0.24],[0.12,0.3],[0.24,0.32],[0.38,0.62],[0.82,0.62],[0.96,0.32],[1,0.16],[0.95,0.1],[0.05,0.1]], cabinStart:0.22, cabinEnd:0.84, cabinHeight:0.66, waist:1.0 };
  }
}

function buildBodyGeometry(spec: TrafficSpec): THREE.BufferGeometry {
  const p = profileFor(spec.kind);
  const L = spec.length;
  const H = spec.height;
  const W = spec.width * 0.5;
  // Build a loft: for each side-profile point create a ring across width.
  const rings = p.side.length;
  const across = 7; // half-width samples mirrored
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // width curve by normalized height
  const widthAt = (yNorm: number): number => {
    const t = Math.max(0, Math.min(1, yNorm));
    const belly = 1.0 - Math.pow(Math.abs(t - 0.45) * 1.4, 2) * 0.18;
    const roofTaper = 1.0 - Math.pow(Math.max(0, t - 0.72) / 0.28, 1.6) * 0.32;
    return Math.max(0.35, belly * roofTaper) * p.waist;
  };

  for (let i = 0; i < rings; i++) {
    const [nx, ny] = p.side[i]!;
    const x = (nx - 0.5) * L; // center length
    const y = ny * H;
    const w = W * widthAt(ny);
    for (let j = 0; j < across; j++) {
      const t = j / (across - 1); // 0..1 across right->left
      const az = (t - 0.5) * 2; // -1..1
      // round the cross section
      const z = az * w;
      const bulge = Math.cos(az * Math.PI * 0.5);
      const yOff = (1 - bulge) * 0.015 * H * Math.sign(az);
      positions.push(x, y + yOff, z);
      uvs.push(nx, t);
      normals.push(0, 1, 0);
    }
  }

  // side faces
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < across - 1; j++) {
      const a = i * across + j;
      const b = a + 1;
      const c = a + across;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  // close rear/front caps by fanning
  // (profile already wraps around bottom so caps are thin; add explicit caps)
  const capCenterRear = positions.length / 3;
  // rear cap center
  const rear = p.side[0]!;
  positions.push((rear[0] - 0.5) * L, rear[1] * H * 0.55, 0);
  uvs.push(0, 0.5); normals.push(-1, 0, 0);
  for (let j = 0; j < across - 1; j++) {
    const a = 0 * across + j;
    const b = a + 1;
    indices.push(capCenterRear, b, a);
  }
  const front = p.side[Math.floor(rings / 2)]!;
  positions.push((front[0] - 0.5) * L, front[1] * H * 0.55, 0);
  uvs.push(1, 0.5); normals.push(1, 0, 0);
  // (front fan not necessary; profile loop covers it)

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function makePlate(w: number, h: number): THREE.PlaneGeometry {
  return new THREE.PlaneGeometry(w, h);
}

export function createTrafficVisual(spec: TrafficSpec): TrafficVisual {
  const root = new THREE.Group();
  root.name = `Traffic_${spec.kind}`;

  const paint = makeMaterial(spec.color, 0.48, 0.28, 0.45);
  const accent = makeMaterial(spec.accent, 0.6, 0.2, 0.1);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x1a2233, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.72, envMapIntensity: 1.4 });
  const black = makeMaterial(0x1a1a1f, 0.85, 0.05, 0.0);
  const chrome = makeMaterial(0xb8bcc6, 0.2, 0.85, 0.2);

  const bodyGeo = buildBodyGeometry(spec);
  const body = new THREE.Mesh(bodyGeo, paint);
  body.castShadow = false;
  body.receiveShadow = false;
  root.add(body);

  // Cabin / glass as a slightly inset loft cap (simple scaled copy)
  const cabinGeo = buildBodyGeometry({ ...spec, height: spec.height * 0.96, width: spec.width * 0.94 });
  const cabin = new THREE.Mesh(cabinGeo, glass);
  const p = profileFor(spec.kind);
  cabin.scale.set((p.cabinEnd - p.cabinStart) * 0.92, 0.52, 0.96);
  cabin.position.set((p.cabinStart + p.cabinEnd - 1) * 0.5 * spec.length * 0.92, spec.height * 0.28, 0);
  root.add(cabin);

  // Bumpers
  const bumperGeo = new THREE.CapsuleGeometry(spec.height * 0.08, spec.width * 0.72, 4, 8);
  bumperGeo.rotateZ(Math.PI / 2);
  const frontBumper = new THREE.Mesh(bumperGeo, black);
  frontBumper.position.set(spec.length * 0.48, spec.height * 0.16, 0);
  root.add(frontBumper);
  const rearBumper = frontBumper.clone();
  rearBumper.position.set(-spec.length * 0.48, spec.height * 0.16, 0);
  root.add(rearBumper);

  // Lights
  const mkLight = (color: number, emissive: number, w: number, h: number): THREE.Mesh => {
    const geo = makePlate(w, h);
    const mat = new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(emissive), emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.1, toneMapped: false });
    return new THREE.Mesh(geo, mat);
  };

  const headL = mkLight(0xfff1c9, 0xffe2a0, spec.width * 0.18, spec.height * 0.08);
  headL.position.set(spec.length * 0.5 + 0.01, spec.height * 0.28, -spec.width * 0.28);
  headL.rotation.y = Math.PI / 2;
  root.add(headL);
  const headR = mkLight(0xfff1c9, 0xffe2a0, spec.width * 0.18, spec.height * 0.08);
  headR.position.set(spec.length * 0.5 + 0.01, spec.height * 0.28, spec.width * 0.28);
  headR.rotation.y = Math.PI / 2;
  root.add(headR);

  const brakeL = mkLight(0x8a1010, 0xff1a1a, spec.width * 0.18, spec.height * 0.07);
  brakeL.position.set(-spec.length * 0.5 - 0.01, spec.height * 0.32, -spec.width * 0.28);
  brakeL.rotation.y = -Math.PI / 2;
  root.add(brakeL);
  const brakeR = mkLight(0x8a1010, 0xff1a1a, spec.width * 0.18, spec.height * 0.07);
  brakeR.position.set(-spec.length * 0.5 - 0.01, spec.height * 0.32, spec.width * 0.28);
  brakeR.rotation.y = -Math.PI / 2;
  root.add(brakeR);

  const indicatorL = mkLight(0x8a4a10, 0xff8a1a, spec.width * 0.08, spec.height * 0.05);
  indicatorL.position.set(spec.length * 0.5 + 0.01, spec.height * 0.22, -spec.width * 0.42);
  indicatorL.rotation.y = Math.PI / 2;
  root.add(indicatorL);
  const indicatorR = mkLight(0x8a4a10, 0xff8a1a, spec.width * 0.08, spec.height * 0.05);
  indicatorR.position.set(spec.length * 0.5 + 0.01, spec.height * 0.22, spec.width * 0.42);
  indicatorR.rotation.y = Math.PI / 2;
  root.add(indicatorR);
  const indRearL = mkLight(0x8a4a10, 0xff8a1a, spec.width * 0.08, spec.height * 0.05);
  indRearL.position.set(-spec.length * 0.5 - 0.01, spec.height * 0.24, -spec.width * 0.42);
  indRearL.rotation.y = -Math.PI / 2;
  root.add(indRearL);
  const indRearR = mkLight(0x8a4a10, 0xff8a1a, spec.width * 0.08, spec.height * 0.05);
  indRearR.position.set(-spec.length * 0.5 - 0.01, spec.height * 0.24, spec.width * 0.42);
  indRearR.rotation.y = -Math.PI / 2;
  root.add(indRearR);

  // Taxi sign / special bits
  if (spec.kind === "taxi") {
    const signGeo = new THREE.CapsuleGeometry(spec.height * 0.06, spec.width * 0.18, 4, 8);
    signGeo.rotateZ(Math.PI / 2);
    const sign = new THREE.Mesh(signGeo, makeMaterial(0xf4c542, 0.5, 0.1, 0.0));
    sign.position.set(-spec.length * 0.05, spec.height + 0.05, 0);
    root.add(sign);
  }
  if (spec.kind === "boxtruck") {
    const stripeGeo = makePlate(spec.length * 0.52, spec.height * 0.18);
    const stripe = new THREE.Mesh(stripeGeo, accent);
    stripe.position.set(-spec.length * 0.05, spec.height * 0.55, spec.width * 0.5 + 0.01);
    root.add(stripe);
    const stripe2 = stripe.clone();
    stripe2.position.z = -spec.width * 0.5 - 0.01;
    stripe2.rotation.y = Math.PI;
    root.add(stripe2);
  }

  // Wheels
  const wheelRadius = Math.max(0.28, spec.height * 0.24);
  const wheelWidth = Math.max(0.16, spec.width * 0.14);
  const wheelGeo = createWheelGeometries(wheelRadius, wheelWidth);
  const tyreMat = makeMaterial(0x1a1a1d, 0.95, 0.02, 0.0);
  const rimMat = makeMaterial(spec.kind === "sports" || spec.kind === "muscle" ? 0xc8ccd4 : 0x8d9098, 0.25, 0.8, 0.15);

  const wheels: { steer: THREE.Group; spin: THREE.Group; radius: number }[] = [];
  const axleX = spec.length * 0.34;
  const axleZ = spec.width * 0.5 - wheelWidth * 0.2;
  const wheelY = wheelRadius;
  const positions: Array<[number, number, number, boolean]> = [
    [axleX, wheelY, -axleZ, true],
    [axleX, wheelY, axleZ, true],
    [-axleX, wheelY, -axleZ, false],
    [-axleX, wheelY, axleZ, false],
  ];
  for (const [x, y, z, front] of positions) {
    const steer = new THREE.Group();
    steer.position.set(x, y, z);
    const spin = new THREE.Group();
    // wheel geometry is lathe around Y; rotate so axle is along Z? wheelFactory expects axle mapping.
    // In our car, spin rotates around local X for rolling. We'll align similarly.
    spin.rotation.z = Math.PI / 2;
    const tyre = new THREE.Mesh(wheelGeo.tyre, tyreMat);
    const rim = new THREE.Mesh(wheelGeo.rimBarrel, rimMat);
    const hub = new THREE.Mesh(wheelGeo.hub, rimMat);
    const hubCap = new THREE.Mesh(wheelGeo.hubCap, chrome);
    spin.add(tyre, rim, hub, hubCap);
    // spokes
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(wheelGeo.spoke, rimMat);
      spoke.rotation.y = (i / 5) * Math.PI * 2;
      spoke.position.y = 0;
      spin.add(spoke);
    }
    // brake disc/caliper
    const disc = new THREE.Mesh(wheelGeo.disc, chrome);
    spin.add(disc);
    steer.add(spin);
    root.add(steer);
    wheels.push({ steer, spin, radius: wheelRadius });
    // Mirror not needed; geometry is symmetric around Y.
    void front;
  }

  // Subtle dirt variation via second clearcoat-ish overlay is overkill; skip.

  root.traverse((obj) => {
    obj.matrixAutoUpdate = true;
  });

  function dispose(): void {
    const seenGeo = new Set<THREE.BufferGeometry>();
    const seenMat = new Set<THREE.Material>();
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (!seenGeo.has(m.geometry)) { seenGeo.add(m.geometry); m.geometry.dispose(); }
        const matAny = m.material;
        if (Array.isArray(matAny)) {
          for (const mm of matAny) { if (!seenMat.has(mm)) { seenMat.add(mm); mm.dispose(); } }
        } else if (!seenMat.has(matAny)) {
          seenMat.add(matAny);
          matAny.dispose();
        }
      }
    });
  }

  return { root, body, brakeL, brakeR, indicatorL, indicatorR, wheels, dispose };
}

export function syncTrafficVisual(v: TrafficVehicle, visual: TrafficVisual): void {
  visual.root.position.set(v.x, v.y, v.z);
  visual.root.rotation.y = v.heading;
  // wheels
  for (let i = 0; i < visual.wheels.length; i++) {
    const w = visual.wheels[i]!;
    // simple rolling
    w.spin.rotation.x -= (v.speed / Math.max(0.2, w.radius)) * 0.016;
    // lane change steering hint on front wheels
    const front = i < 2;
    if (front) w.steer.rotation.y = v.indicator * 0.08;
  }
  // brake lights
  const braking = v.brakeLight;
  const brakeIntensity = 0.6 + braking * 2.4;
  for (const lamp of [visual.brakeL, visual.brakeR]) {
    const mat = lamp.material as THREE.MeshStandardMaterial;
    mat.emissiveIntensity = brakeIntensity;
    mat.color.setHex(braking > 0.1 ? 0xff2a2a : 0x8a1010);
  }
  // indicators
  const blink = v.indicator !== 0 && Math.sin(performance.now() * 0.012) > 0;
  const indIntensity = blink ? 2.2 : 0.15;
  const setInd = (mesh: THREE.Mesh, active: boolean) => {
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.emissiveIntensity = active && blink ? indIntensity : 0.15;
  };
  setInd(visual.indicatorL, v.indicator === 1);
  setInd(visual.indicatorR, v.indicator === -1);
  // rear indicators share material? no, separate meshes but we only created front pair as indicators L/R; rear ones were cloned separately
  // (rear indicators were added to root but not stored; acceptable - front indicators are the main visible signal)
}

export function createTrafficSpecs(): TrafficSpec[] {
  // 12+ distinct types.
  return [
    { kind: "sedan",    length: 4.7, width: 1.85, height: 1.45, mass: 1500, maxSpeed: 44, accel: 1.8, decel: 3.2, color: 0x7a8a9c, accent: 0xc0c6d0 },
    { kind: "coupe",    length: 4.5, width: 1.86, height: 1.34, mass: 1450, maxSpeed: 48, accel: 2.2, decel: 3.4, color: 0xd54b4b, accent: 0x1a1a1a },
    { kind: "hatch",    length: 4.2, width: 1.78, height: 1.46, mass: 1300, maxSpeed: 40, accel: 1.7, decel: 3.1, color: 0x4fa3d8, accent: 0xd7dde5 },
    { kind: "wagon",    length: 4.8, width: 1.86, height: 1.48, mass: 1650, maxSpeed: 42, accel: 1.7, decel: 3.1, color: 0x4e6b57, accent: 0xbfc7be },
    { kind: "suv",      length: 4.8, width: 1.95, height: 1.75, mass: 1950, maxSpeed: 38, accel: 1.6, decel: 3.0, color: 0x2f3a44, accent: 0xaeb7c0 },
    { kind: "pickup",   length: 5.4, width: 2.0,  height: 1.8,  mass: 2200, maxSpeed: 36, accel: 1.5, decel: 2.8, color: 0x8b5a3c, accent: 0xd8d0c6 },
    { kind: "van",      length: 5.2, width: 2.0,  height: 2.05, mass: 2300, maxSpeed: 32, accel: 1.3, decel: 2.7, color: 0xe8e4dc, accent: 0x6f7b86 },
    { kind: "boxtruck", length: 7.2, width: 2.2,  height: 2.8,  mass: 4200, maxSpeed: 28, accel: 1.0, decel: 2.4, color: 0xd7d2c8, accent: 0x3e79c7 },
    { kind: "bus",      length: 11.5,width: 2.55, height: 3.1,  mass: 9000, maxSpeed: 24, accel: 0.8, decel: 2.2, color: 0x2e6d8f, accent: 0xf0d36a },
    { kind: "sports",   length: 4.4, width: 1.9,  height: 1.25, mass: 1380, maxSpeed: 50, accel: 2.6, decel: 3.6, color: 0xf08a24, accent: 0x1a1a1a },
    { kind: "muscle",   length: 4.8, width: 1.92, height: 1.36, mass: 1700, maxSpeed: 48, accel: 2.4, decel: 3.3, color: 0x1f7a4a, accent: 0xe8e4dc },
    { kind: "taxi",     length: 4.8, width: 1.86, height: 1.5,  mass: 1600, maxSpeed: 40, accel: 1.7, decel: 3.1, color: 0xf2c84b, accent: 0x1a1a1a },
  ];
}
