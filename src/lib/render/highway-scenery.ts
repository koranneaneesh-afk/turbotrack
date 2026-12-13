/**
 * The No Hesi Highway's own roadside: a lit city skyline, sodium street lights, barriers' reflectors and the
 * green sign gantries of a real motorway. Built once with the procedural road (scene-builder.ts) and dropped
 * into the fallback group, so it costs a handful of draw calls (instanced buildings and lights) rather than a
 * model per block.
 */
import * as THREE from "three";
import type { BuiltTrackData } from "@/lib/track-data";
import type { TrackSamplePoint } from "@/types/f1";

const seeded = (seed: number): (() => number) => {
  let t = seed >>> 0;
  return () => {
    t = (t * 1664525 + 1013904223) >>> 0;
    return t / 4294967296;
  };
};

/** Four-lane motorway asphalt: solid edge lines, dashed lane dividers and the darker wear bands of each lane. */
export function createHighwayAsphaltTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#20242b";
    ctx.fillRect(0, 0, size, size);

    // Aggregate
    for (let i = 0; i < 42000; i++) {
      const x = (i * 1973) % size;
      const y = (i * 7919 + 311) % size;
      const v = 27 + ((i * 31) % 24);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Darker polished wheel tracks in each lane (4 lanes)
    for (const centre of [0.125, 0.375, 0.625, 0.875]) {
      const x = centre * size;
      const grad = ctx.createLinearGradient(x - 60, 0, x + 60, 0);
      grad.addColorStop(0, "rgba(10,12,16,0)");
      grad.addColorStop(0.35, "rgba(10,12,16,0.28)");
      grad.addColorStop(0.65, "rgba(10,12,16,0.28)");
      grad.addColorStop(1, "rgba(10,12,16,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(x - 60, 0, 120, size);
    }

    // Solid edge lines, just inside the asphalt
    ctx.fillStyle = "#d9dde3";
    ctx.fillRect(14, 0, 10, size);
    ctx.fillRect(size - 24, 0, 10, size);

    // Dashed lane dividers (3 dividers = 4 lanes)
    for (const centre of [0.25, 0.5, 0.75]) {
      const x = centre * size;
      ctx.fillStyle = "#d6dbe2";
      for (let y = 0; y < size; y += 300) ctx.fillRect(x - 4, y, 8, 110);
    }

    // A little rubbered-in dirt along the dashes and edge lines
    for (let i = 0; i < 900; i++) {
      const x = (i * 613) % size;
      const y = (i * 3571) % size;
      ctx.fillStyle = "rgba(14,16,20,0.25)";
      ctx.fillRect(x, y, 5, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 16;
  return tex;
}

/** The hard shoulder either side of the motorway: plain tarmac, one white edge line and a rumble strip at the wall. */
export function createHighwayShoulderTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    for (let band = 0; band < 2; band++) {
      const bx = band * 512;
      ctx.fillStyle = "#2b2f36";
      ctx.fillRect(bx, 0, 512, size);
      for (let i = 0; i < 9000; i++) {
        const x = bx + ((i * 3571) % 512);
        const y = (i * 7919 + 17) % size;
        const v = 36 + ((i * 17) % 22);
        ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
        ctx.fillRect(x, y, 2, 2);
      }
      // Inner edge line: the road boundary is at x = 512 for both bands
      const lineX = band === 0 ? bx + 486 : bx + 12;
      ctx.fillStyle = "#d5dae1";
      ctx.fillRect(lineX, 0, 14, size);
      // Rumble strip by the barrier
      const rumbleX = band === 0 ? bx : bx + 512 - 26;
      ctx.fillStyle = "#1a1d22";
      ctx.fillRect(rumbleX, 0, 26, size);
      ctx.fillStyle = "#dfe4ea";
      for (let y = 0; y < size; y += 46) ctx.fillRect(rumbleX + 6, y, 14, 22);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 16;
  return tex;
}

/** The ground beyond the hard shoulder: dark urban verge, with the faint tile of paving and gravel rather than grass. */
export function createHighwayGroundTexture(groundSpanM = 96): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#23262b";
    ctx.fillRect(0, 0, size, size);
    // Gravel and cracked paving
    for (let i = 0; i < 9000; i++) {
      const x = (i * 3571) % size;
      const y = (i * 1973 + 91) % size;
      const v = 28 + ((i * 29) % 26);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
      ctx.fillRect(x, y, 2 + (i % 2), 2);
    }
    // Block paving joints, on a 64 px grid
    ctx.strokeStyle = "rgba(12,13,16,0.5)";
    ctx.lineWidth = 2;
    for (let p = 0; p <= size; p += 64) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
    // A few darker patches of old tarmac
    const rand = seeded(0x9e3779b9);
    for (let i = 0; i < 24; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 16 + rand() * 54;
      ctx.fillStyle = `rgba(10,11,14,${0.12 + rand() * 0.18})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  // One tile every ~12 m, as the grass ground uses
  tex.repeat.set(Math.max(8, Math.round(groundSpanM / 12)), Math.max(8, Math.round(groundSpanM / 12)));
  tex.anisotropy = 8;
  return tex;
}

/** Poured concrete safety barrier: pale panels, expansion joints, and the reflective stripe a night motorway has. */
export function createHighwayBarrierTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    for (let panel = 0; panel < 2; panel++) {
      const px = panel * 1024;
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, panel === 0 ? "#b9b7b0" : "#b2b0a9");
      grad.addColorStop(0.55, panel === 0 ? "#9b9a94" : "#96958f");
      grad.addColorStop(1, "#6e6e6a");
      ctx.fillStyle = grad;
      ctx.fillRect(px, 0, 1024, 256);

      // Concrete mottling and water streaks
      for (let i = 0; i < 2400; i++) {
        const x = px + ((i * 2459) % 1024);
        const y = (i * 4513) % 256;
        const v = 120 + ((i * 13) % 46);
        ctx.fillStyle = `rgba(${v},${v},${v - 3},0.18)`;
        ctx.fillRect(x, y, 3 + ((i * 7) % 5), 2);
      }
      for (let i = 0; i < 40; i++) {
        const x = px + ((i * 829) % 1024);
        ctx.fillStyle = "rgba(58,58,55,0.16)";
        ctx.fillRect(x, 60 + ((i * 37) % 90), 6, 90);
      }

      // Reflective band and its small amber reflector squares
      ctx.fillStyle = "#e8ecf1";
      ctx.fillRect(px, 28, 1024, 16);
      ctx.fillStyle = "#d7dde4";
      ctx.fillRect(px, 48, 1024, 5);
      ctx.fillStyle = "#e08a2a";
      for (let x = 44; x < 1024; x += 170) ctx.fillRect(px + x, 32, 26, 10);

      // Panel joints, dark base and a top shadow line
      ctx.fillStyle = "rgba(36,36,34,0.55)";
      ctx.fillRect(px, 0, 516, 4);
      ctx.fillRect(px + 512, 0, 4, 256);
      ctx.fillRect(px, 246, 1024, 10);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(px, 76, 1024, 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 16;
  return tex;
}

/** A green motorway direction sign. */
export function createHighwaySignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#0f6b3f";
    ctx.fillRect(0, 0, 1024, 320);
    ctx.strokeStyle = "#eef4ef";
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, 996, 292);

    ctx.fillStyle = "#f4f8f4";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = "800 74px Bahnschrift, system-ui, sans-serif";
    ctx.fillText("NEON COAST", 54, 108);
    ctx.font = "700 54px Bahnschrift, system-ui, sans-serif";
    ctx.fillText("NORTH 3", 54, 214);
    ctx.font = "600 40px Bahnschrift, system-ui, sans-serif";
    ctx.fillText("EXIT 12", 660, 214);

    // Straight-ahead arrow
    ctx.fillStyle = "#f4f8f4";
    ctx.beginPath();
    ctx.moveTo(880, 70);
    ctx.lineTo(932, 152);
    ctx.lineTo(902, 152);
    ctx.lineTo(902, 238);
    ctx.lineTo(858, 238);
    ctx.lineTo(858, 152);
    ctx.lineTo(828, 152);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Facade colour and window-light maps for the city blocks. */
function createWindowTextures(): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const size = 256;
  const colour = document.createElement("canvas");
  colour.width = size;
  colour.height = size;
  const emissive = document.createElement("canvas");
  emissive.width = size;
  emissive.height = size;
  const c = colour.getContext("2d");
  const e = emissive.getContext("2d");
  if (c && e) {
    c.fillStyle = "#565b63";
    c.fillRect(0, 0, size, size);
    e.fillStyle = "#000000";
    e.fillRect(0, 0, size, size);
    const cols = 7;
    const rows = 11;
    const cw = size / cols;
    const ch = size / rows;
    const rand = seeded(0x51a7f00d);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = col * cw + cw * 0.22;
        const y = row * ch + ch * 0.2;
        const w = cw * 0.56;
        const h = ch * 0.58;
        const lit = rand() < 0.46;
        c.fillStyle = lit ? (rand() < 0.6 ? "#ffe3ad" : "#c5e2ff") : "#2b3038";
        c.fillRect(x, y, w, h);
        if (lit) {
          e.fillStyle = rand() < 0.6 ? "#ffd28a" : "#a9d4ff";
          e.fillRect(x, y, w, h);
        }
      }
    }
    // Floor bands
    c.fillStyle = "rgba(28,31,37,0.5)";
    for (let row = 0; row < rows; row++) c.fillRect(0, row * ch, size, 3);
  }
  const map = new THREE.CanvasTexture(colour);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  const emissiveMap = new THREE.CanvasTexture(emissive);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = 8;
  return { map, emissiveMap };
}

export interface HighwaySceneryOptions {
  samples: readonly TrackSamplePoint[];
  totalLengthM: number;
  /** Outer edge of the barrier on this side at a sample (m from the centreline) */
  wallOuterAt: (sample: TrackSamplePoint, side: number) => number;
}

/**
 * Adds the city, the lights, the reflectors and the sign gantries. All deterministic: the same highway gives the
 * same skyline on every load.
 */
export function addHighwayScenery(group: THREE.Group, track: BuiltTrackData, opts: HighwaySceneryOptions): void {
  const { samples } = opts;
  const rand = seeded(0xc0a57a11);
  const L = opts.totalLengthM;

  // ---- City blocks --------------------------------------------------------------------------
  const palette = [0x39414f, 0x4a3f38, 0x2d3b42, 0x54505a, 0x3c4a44, 0x5a4a3e, 0x30343c].map((hex) => new THREE.Color(hex));
  const { map, emissiveMap } = createWindowTextures();
  const maxBuildings = 300;
  const buildingGeom = new THREE.BoxGeometry(1, 1, 1);
  const buildingMat = new THREE.MeshStandardMaterial({
    map,
    emissiveMap,
    emissive: 0xffffff,
    emissiveIntensity: 0.62,
    roughness: 0.88,
    metalness: 0.06,
  });
  const buildings = new THREE.InstancedMesh(buildingGeom, buildingMat, maxBuildings);
  buildings.name = "HighwayCity";
  buildings.castShadow = false;
  buildings.receiveShadow = false;
  const dummy = new THREE.Object3D();
  let built = 0;
  for (let i = 0; i < samples.length && built < maxBuildings; i += 6) {
    const sample = samples[i];
    for (const side of [-1, 1]) {
      if (built >= maxBuildings) break;
      if (rand() > 0.58) continue;
      const wall = opts.wallOuterAt(sample, side);
      const across = side * (wall + 17 + rand() * 96) + (rand() - 0.5) * 26;
      const along = (rand() - 0.5) * 34;
      const x = sample.position.x + sample.binormal.x * across + sample.tangent.x * along;
      const z = sample.position.z + sample.binormal.z * across + sample.tangent.z * along;
      const proj = track.projectWorldToTrack(x, z);
      // Never on the road, its shoulder or another arm of the loop
      if (Math.abs(proj.lateralOffset) < proj.sample.width * 0.5 + 22) continue;
      const w = 11 + rand() * 22;
      const d = 11 + rand() * 22;
      const h = 12 + rand() * (rand() < 0.18 ? 82 : 46);
      dummy.position.set(x, sample.position.y - 4.2 + h * 0.5 - 1.5, z);
      dummy.rotation.set(0, Math.atan2(sample.tangent.x, sample.tangent.z) + (rand() - 0.5) * 0.35, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      buildings.setMatrixAt(built, dummy.matrix);
      buildings.setColorAt(built, palette[Math.floor(rand() * palette.length)]);
      built++;
    }
  }
  buildings.count = built;
  buildings.instanceMatrix.needsUpdate = true;
  if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true;
  group.add(buildings);

  // ---- Street lights along both shoulders ---------------------------------------------------
  const poleCount = 40;
  const poleGeom = new THREE.CylinderGeometry(0.09, 0.15, 11, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x353b43, roughness: 0.55, metalness: 0.7 });
  const poles = new THREE.InstancedMesh(poleGeom, poleMat, poleCount);
  poles.name = "HighwayLampPoles";
  const armGeom = new THREE.BoxGeometry(1.9, 0.1, 0.12);
  const arms = new THREE.InstancedMesh(armGeom, poleMat, poleCount);
  const headGeom = new THREE.BoxGeometry(1.15, 0.2, 0.42);
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffe6b8,
    emissive: 0xffc36b,
    emissiveIntensity: 2.4,
    roughness: 0.35,
  });
  headMat.toneMapped = false;
  const heads = new THREE.InstancedMesh(headGeom, headMat, poleCount);
  heads.name = "HighwayLampHeads";
  let lamps = 0;
  const spacing = 220;
  for (let s = 24; s < L && lamps < poleCount; s += spacing) {
    const sample = track.getSampleAtDistance(s);
    const side = lamps % 2 === 0 ? -1 : 1;
    const across = side * (opts.wallOuterAt(sample, side) + 1.15);
    const baseX = sample.position.x + sample.binormal.x * across;
    const baseZ = sample.position.z + sample.binormal.z * across;
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
    dummy.position.set(baseX, sample.position.y + 5.2, baseZ);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poles.setMatrixAt(lamps, dummy.matrix);
    // Arm reaches across the shoulder toward the road
    dummy.position.set(baseX - side * sample.binormal.x * 0.95, sample.position.y + 10.6, baseZ - side * sample.binormal.z * 0.95);
    dummy.rotation.set(0, yaw + Math.PI * 0.5, 0);
    dummy.updateMatrix();
    arms.setMatrixAt(lamps, dummy.matrix);
    dummy.position.set(baseX - side * sample.binormal.x * 1.85, sample.position.y + 10.55, baseZ - side * sample.binormal.z * 1.85);
    dummy.rotation.set(0, yaw + Math.PI * 0.5, 0);
    dummy.updateMatrix();
    heads.setMatrixAt(lamps, dummy.matrix);
    lamps++;
  }
  poles.count = arms.count = heads.count = lamps;
  poles.instanceMatrix.needsUpdate = true;
  arms.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  group.add(poles, arms, heads);

  // ---- Reflectors on the barrier tops -------------------------------------------------------
  const reflectorGeom = new THREE.BoxGeometry(0.18, 0.32, 0.05);
  const reflectorMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d0,
    emissive: 0xffdf8f,
    emissiveIntensity: 0.9,
    roughness: 0.4,
  });
  const reflectors = new THREE.InstancedMesh(reflectorGeom, reflectorMat, 1400);
  reflectors.name = "HighwayReflectors";
  let reflect = 0;
  for (let i = 0; i < samples.length; i += 4) {
    const sample = samples[i];
    for (const side of [-1, 1]) {
      if (reflect >= reflectors.count) break;
      const across = side * (opts.wallOuterAt(sample, side) + 0.05);
      dummy.position.set(
        sample.position.x + sample.binormal.x * across,
        sample.position.y + 0.92,
        sample.position.z + sample.binormal.z * across
      );
      dummy.rotation.set(0, Math.atan2(sample.tangent.x, sample.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      reflectors.setMatrixAt(reflect, dummy.matrix);
      reflect++;
    }
  }
  reflectors.count = reflect;
  reflectors.instanceMatrix.needsUpdate = true;
  group.add(reflectors);

  // ---- Overhead direction signs -------------------------------------------------------------
  const signTex = createHighwaySignTexture();
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.62, metalness: 0.05, side: THREE.DoubleSide });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x8d949c, roughness: 0.5, metalness: 0.65 });
  const gantryAt = [L * 0.16, L * 0.47, L * 0.78];
  for (const gs of gantryAt) {
    const sample = track.getSampleAtDistance(gs);
    const span = sample.width * 0.5 + 5.4;
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
    const gantry = new THREE.Group();
    gantry.position.copy(sample.position);
    gantry.rotation.set(0, yaw, 0);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2, 0.42, 0.42), steelMat);
    beam.position.y = 7.2;
    gantry.add(beam);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, 7.4, 0.42), steelMat);
      post.position.set(side * span, 3.6, 0);
      gantry.add(post);
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 3.0), signMat);
    sign.position.set(0, 5.45, 0.26);
    // The plane's own +Z faces oncoming traffic
    sign.rotation.y = Math.PI;
    gantry.add(sign);
    const signBack = new THREE.Mesh(new THREE.BoxGeometry(9.8, 3.2, 0.18), steelMat);
    signBack.position.set(0, 5.45, 0.12);
    gantry.add(signBack);
    group.add(gantry);
  }
}
