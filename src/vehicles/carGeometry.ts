import * as THREE from "three";
import { catmullRom, lerp } from "../core/math";

const TWO_PI = Math.PI * 2;

export interface BodyStation {
  /** Longitudinal position, rear (-z) to front (+z). */
  z: number;
  /** Maximum half width at the waist. */
  hw: number;
  yBottom: number;
  ySide: number;
  yTop: number;
  eTop: number;
  eBottom: number;
  /** Lower rocker tuck as a fraction of half width. */
  tuck: number;
}

export interface CabinStation {
  z: number;
  yBase: number;
  hwBase: number;
  yTop: number;
  hwTop: number;
  exponent: number;
}

function smoothSeries<T extends { z: number }>(
  source: readonly T[],
  subdivisions: number,
  interpolate: (a: T, b: T, c: T, d: T, t: number) => T,
): T[] {
  const n = source.length;
  const out: T[] = [];
  const pick = (i: number): T => source[Math.max(0, Math.min(n - 1, i))]!;
  for (let i = 0; i < n - 1; i++) {
    const a = pick(i - 1);
    const b = pick(i);
    const c = pick(i + 1);
    const d = pick(i + 2);
    for (let j = 0; j < subdivisions; j++) out.push(interpolate(a, b, c, d, j / subdivisions));
  }
  out.push({ ...source[n - 1]! });
  return out;
}

/** Catmull-Rom smooths body stations so the loft has continuous curvature. */
export function smoothBodyStations(source: readonly BodyStation[], subdivisions = 3): BodyStation[] {
  return smoothSeries(source, subdivisions, (a, b, c, d, t) => {
    const z = lerp(b.z, c.z, t);
    const hw = Math.max(0.2, catmullRom(a.hw, b.hw, c.hw, d.hw, t));
    const yBottom = Math.max(0.12, catmullRom(a.yBottom, b.yBottom, c.yBottom, d.yBottom, t));
    const yTop = Math.max(yBottom + 0.1, catmullRom(a.yTop, b.yTop, c.yTop, d.yTop, t));
    const ySide = Math.min(yTop - 0.06, Math.max(yBottom + 0.06, catmullRom(a.ySide, b.ySide, c.ySide, d.ySide, t)));
    return {
      z,
      hw,
      yBottom,
      ySide,
      yTop,
      eTop: Math.max(2.2, catmullRom(a.eTop, b.eTop, c.eTop, d.eTop, t)),
      eBottom: Math.max(2.2, catmullRom(a.eBottom, b.eBottom, c.eBottom, d.eBottom, t)),
      tuck: Math.min(0.22, Math.max(0.02, catmullRom(a.tuck, b.tuck, c.tuck, d.tuck, t))),
    };
  });
}

export function smoothCabinStations(source: readonly CabinStation[], subdivisions = 2): CabinStation[] {
  return smoothSeries(source, subdivisions, (a, b, c, d, t) => {
    const z = lerp(b.z, c.z, t);
    const yBase = catmullRom(a.yBase, b.yBase, c.yBase, d.yBase, t);
    const yTop = Math.max(yBase + 0.05, catmullRom(a.yTop, b.yTop, c.yTop, d.yTop, t));
    const hwTop = Math.max(0.24, catmullRom(a.hwTop, b.hwTop, c.hwTop, d.hwTop, t));
    const hwBase = Math.max(hwTop + 0.05, catmullRom(a.hwBase, b.hwBase, c.hwBase, d.hwBase, t));
    return {
      z,
      yBase,
      hwBase,
      yTop,
      hwTop,
      exponent: Math.max(2.2, catmullRom(a.exponent, b.exponent, c.exponent, d.exponent, t)),
    };
  });
}

/**
 * Cross-section of the lower body. Two superellipse halves meet at the waist:
 * the upper half is flat-topped (hood/deck/shoulders), the lower half tucks
 * under towards the rocker. theta 0 = +x waist, PI/2 = top centre.
 */
export function bodySectionPoint(st: BodyStation, theta: number): [number, number] {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  if (s >= 0) {
    const p = 2 / st.eTop;
    const x = st.hw * Math.sign(c) * Math.pow(Math.abs(c), p);
    const y = st.ySide + (st.yTop - st.ySide) * Math.pow(s, p);
    return [x, y];
  }
  const p = 2 / st.eBottom;
  const low = Math.pow(-s, p);
  const x = st.hw * Math.sign(c) * Math.pow(Math.abs(c), p) * (1 - st.tuck * Math.pow(-s, 1.5));
  const y = st.ySide - (st.ySide - st.yBottom) * low;
  return [x, y];
}

/** Sample a smoothed station table at a longitudinal position. */
export function bodySampleAt(stations: readonly BodyStation[], z: number): BodyStation {
  if (z <= stations[0]!.z) return stations[0]!;
  const last = stations[stations.length - 1]!;
  if (z >= last.z) return last;
  let lo = 0;
  let hi = stations.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (stations[mid]!.z <= z) lo = mid;
    else hi = mid;
  }
  const a = stations[lo]!;
  const b = stations[hi]!;
  const t = (z - a.z) / Math.max(1e-6, b.z - a.z);
  return {
    z,
    hw: lerp(a.hw, b.hw, t),
    yBottom: lerp(a.yBottom, b.yBottom, t),
    ySide: lerp(a.ySide, b.ySide, t),
    yTop: lerp(a.yTop, b.yTop, t),
    eTop: lerp(a.eTop, b.eTop, t),
    eBottom: lerp(a.eBottom, b.eBottom, t),
    tuck: lerp(a.tuck, b.tuck, t),
  };
}

/** Half width of the body's outer skin at a given height (upper or lower half). */
export function bodySideXAt(stations: readonly BodyStation[], z: number, y: number): number {
  const st = bodySampleAt(stations, z);
  if (y >= st.ySide) {
    const span = Math.max(1e-5, st.yTop - st.ySide);
    const u = Math.min(1, Math.max(0, (y - st.ySide) / span));
    const p = 2 / st.eTop;
    const s = Math.pow(u, 1 / p);
    const c = Math.sqrt(Math.max(0, 1 - s * s));
    return Math.max(0.02, st.hw * Math.pow(c, p));
  }
  const span = Math.max(1e-5, st.ySide - st.yBottom);
  const u = Math.min(1, Math.max(0, (st.ySide - y) / span));
  const p = 2 / st.eBottom;
  const s = Math.pow(u, 1 / p);
  const c = Math.sqrt(Math.max(0, 1 - s * s));
  return Math.max(0.02, st.hw * Math.pow(c, p) * (1 - st.tuck * Math.pow(u, 1.5)));
}

function pushQuad(indices: number[], a: number, b: number, c: number, d: number): void {
  indices.push(a, b, c, b, d, c);
}

/** Closed lofted lower body shell with end caps. */
export function buildBodyGeometry(stations: readonly BodyStation[], ringK: number): THREE.BufferGeometry {
  const rows = stations.length;
  const positions = new Float32Array((rows * ringK + 2) * 3);
  const uvs = new Float32Array((rows * ringK + 2) * 2);
  for (let i = 0; i < rows; i++) {
    const st = stations[i]!;
    for (let k = 0; k < ringK; k++) {
      const theta = (k / ringK) * TWO_PI;
      const [x, y] = bodySectionPoint(st, theta);
      const o = (i * ringK + k) * 3;
      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = st.z;
      const uv = (i * ringK + k) * 2;
      uvs[uv] = k / ringK;
      uvs[uv + 1] = st.z * 0.35;
    }
  }
  const rearCenter = rows * ringK;
  const frontCenter = rearCenter + 1;
  const first = stations[0]!;
  const last = stations[rows - 1]!;
  positions[rearCenter * 3] = 0;
  positions[rearCenter * 3 + 1] = (first.yBottom + first.yTop) * 0.5;
  positions[rearCenter * 3 + 2] = first.z;
  positions[frontCenter * 3] = 0;
  positions[frontCenter * 3 + 1] = (last.yBottom + last.yTop) * 0.5;
  positions[frontCenter * 3 + 2] = last.z;
  uvs[rearCenter * 2] = 0.5;
  uvs[rearCenter * 2 + 1] = 0;
  uvs[frontCenter * 2] = 0.5;
  uvs[frontCenter * 2 + 1] = 1;

  const indices: number[] = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let k = 0; k < ringK; k++) {
      const kNext = (k + 1) % ringK;
      pushQuad(indices, i * ringK + k, i * ringK + kNext, (i + 1) * ringK + k, (i + 1) * ringK + kNext);
    }
  }
  for (let k = 0; k < ringK; k++) {
    const kNext = (k + 1) % ringK;
    indices.push(frontCenter, (rows - 1) * ringK + k, (rows - 1) * ringK + kNext);
    indices.push(rearCenter, kNext, k);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function cabinSectionPoint(st: CabinStation, theta: number): [number, number] {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const p = 2 / st.exponent;
  const u = Math.sign(c) * Math.pow(Math.abs(c), p);
  const v = Math.sign(s) * Math.pow(Math.abs(s), p);
  const h = (v + 1) * 0.5;
  const hw = lerp(st.hwBase, st.hwTop, Math.pow(h, 0.85));
  const x = u * hw;
  const y = st.yTop - (st.yTop - st.yBase) * (1 - h);
  return [x, y];
}

function cabinAt(stations: readonly CabinStation[], z: number): CabinStation {
  if (z <= stations[0]!.z) return stations[0]!;
  const last = stations[stations.length - 1]!;
  if (z >= last.z) return last;
  let lo = 0;
  let hi = stations.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (stations[mid]!.z <= z) lo = mid;
    else hi = mid;
  }
  const a = stations[lo]!;
  const b = stations[hi]!;
  const t = (z - a.z) / Math.max(1e-6, b.z - a.z);
  return {
    z,
    yBase: lerp(a.yBase, b.yBase, t),
    hwBase: lerp(a.hwBase, b.hwBase, t),
    yTop: lerp(a.yTop, b.yTop, t),
    hwTop: lerp(a.hwTop, b.hwTop, t),
    exponent: lerp(a.exponent, b.exponent, t),
  };
}

export interface CabinMaterialBands {
  /** Roof / C-pillar / A-pillar span. */
  readonly roofRearZ: number;
  readonly roofFrontZ: number;
  readonly pillarRearShare: number;
  readonly pillarFrontShare: number;
  readonly roofRailDepth: number;
  readonly bPillarZ: number;
  readonly bPillarHalfWidth: number;
}

export const CABIN_GROUPS = { glass: 0, paint: 1, trim: 2 } as const;

/**
 * Greenhouse shell split into three material groups: tinted glass (0), painted
 * roof and pillars (1), and satin black trim for the B-pillar (2). The shell's
 * lower edge is buried in the body so it meets the shoulder cleanly.
 */
export function buildCabinGeometry(
  stations: readonly CabinStation[],
  ringK: number,
  bands: CabinMaterialBands,
): THREE.BufferGeometry {
  const rows = stations.length;
  const positions = new Float32Array((rows * ringK + 2) * 3);
  const uvs = new Float32Array((rows * ringK + 2) * 2);
  for (let i = 0; i < rows; i++) {
    const st = stations[i]!;
    for (let k = 0; k < ringK; k++) {
      const theta = (k / ringK) * TWO_PI;
      const [x, y] = cabinSectionPoint(st, theta);
      const o = (i * ringK + k) * 3;
      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = st.z;
      const uv = (i * ringK + k) * 2;
      uvs[uv] = k / ringK;
      uvs[uv + 1] = st.z * 0.35;
    }
  }
  const rearCenter = rows * ringK;
  const frontCenter = rearCenter + 1;
  const first = stations[0]!;
  const last = stations[rows - 1]!;
  positions[rearCenter * 3] = 0;
  positions[rearCenter * 3 + 1] = (first.yBase + first.yTop) * 0.5;
  positions[rearCenter * 3 + 2] = first.z;
  positions[frontCenter * 3] = 0;
  positions[frontCenter * 3 + 1] = (last.yBase + last.yTop) * 0.5;
  positions[frontCenter * 3 + 2] = last.z;
  uvs[rearCenter * 2] = 0.5;
  uvs[frontCenter * 2] = 0.5;

  const glass: number[] = [];
  const paint: number[] = [];
  const trim: number[] = [];

  const vertexX = (i: number, k: number): number => positions[(i * ringK + (k % ringK)) * 3]!;
  const vertexY = (i: number, k: number): number => positions[(i * ringK + (k % ringK)) * 3 + 1]!;
  const vertexZ = (i: number, k: number): number => positions[(i * ringK + (k % ringK)) * 3 + 2]!;

  for (let i = 0; i < rows - 1; i++) {
    for (let k = 0; k < ringK; k++) {
      const a = i * ringK + k;
      const b = i * ringK + ((k + 1) % ringK);
      const c = (i + 1) * ringK + k;
      const d = (i + 1) * ringK + ((k + 1) % ringK);
      const cx = (vertexX(i, k) + vertexX(i, k + 1) + vertexX(i + 1, k) + vertexX(i + 1, k + 1)) * 0.25;
      const cy = (vertexY(i, k) + vertexY(i, k + 1) + vertexY(i + 1, k) + vertexY(i + 1, k + 1)) * 0.25;
      const cz = (vertexZ(i, k) + vertexZ(i, k + 1) + vertexZ(i + 1, k) + vertexZ(i + 1, k + 1)) * 0.25;
      const st = cabinAt(stations, cz);
      // Faces below the beltline are buried inside the body shell.
      const buried = cy < st.yBase + 0.12;
      let target = glass;
      if (!buried) {
        if (cz > bands.roofFrontZ) {
          // Windshield: outer strips become the A-pillars.
          const outer = Math.abs(cx) > st.hwBase * bands.pillarFrontShare;
          if (outer) target = paint;
        } else if (cz < bands.roofRearZ) {
          // Backlight: wide outer strips become the C-pillars.
          const outer = Math.abs(cx) > st.hwBase * bands.pillarRearShare;
          if (outer) target = paint;
        } else {
          const nearTop = cy > st.yTop - bands.roofRailDepth;
          if (nearTop) target = paint;
          else if (Math.abs(cz - bands.bPillarZ) < bands.bPillarHalfWidth) target = trim;
        }
      }
      pushQuad(target, a, b, c, d);
    }
  }
  for (let k = 0; k < ringK; k++) {
    const kNext = (k + 1) % ringK;
    paint.push(frontCenter, (rows - 1) * ringK + k, (rows - 1) * ringK + kNext);
    paint.push(rearCenter, kNext, k);
  }

  const indices = [...glass, ...paint, ...trim];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.addGroup(0, glass.length, CABIN_GROUPS.glass);
  geometry.addGroup(glass.length, paint.length, CABIN_GROUPS.paint);
  geometry.addGroup(glass.length + paint.length, trim.length, CABIN_GROUPS.trim);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export interface ArchSpan {
  readonly zMin: number;
  readonly zMax: number;
  readonly angleMin: number;
  readonly angleMax: number;
}

/**
 * Analytic evaluation of a single cross-section polygon at height y: the
 * half width of the straight chord the rendered mesh actually draws there.
 */
function rowPolyX(row: { x: number[]; y: number[] }, y: number): number {
  const n = row.x.length;
  let best = 0;
  for (let k = 0; k < n; k++) {
    const kNext = (k + 1) % n;
    const y0 = row.y[k]!;
    const y1 = row.y[kNext]!;
    if (y < Math.min(y0, y1) || y > Math.max(y0, y1) || Math.abs(y1 - y0) < 1e-9) continue;
    const f = (y - y0) / (y1 - y0);
    const x = row.x[k]! + (row.x[kNext]! - row.x[k]!) * f;
    if (Math.abs(x) > Math.abs(best)) best = x;
  }
  return Math.abs(best);
}

export interface BodySkin {
  readonly stations: readonly BodyStation[];
  /** Outer half width of the rendered loft, padded slightly so trim clears it. */
  sideXAt(z: number, y: number): number;
  /** Height of the rendered top skin. */
  topYAt(z: number, x: number): number;
}

/**
 * Samples the body loft the same way the mesh is built (row vertices joined by
 * straight chords) so applied parts such as arch trim track the drawn skin
 * without sinking underneath it between vertices.
 */
export function createBodySkin(stations: readonly BodyStation[], ringK: number): BodySkin {
  const rows = stations.map((st) => {
    const x: number[] = [];
    const y: number[] = [];
    for (let k = 0; k < ringK; k++) {
      const [px, py] = bodySectionPoint(st, (k / ringK) * TWO_PI);
      x.push(px);
      y.push(py);
    }
    return { x, y };
  });
  const rowAt = (i: number): { x: number[]; y: number[] } => rows[Math.max(0, Math.min(rows.length - 1, i))]!;
  const sideXAt = (z: number, y: number): number => {
    let lo = 0;
    let hi = rows.length - 1;
    if (z <= stations[0]!.z) hi = 0;
    else if (z >= stations[rows.length - 1]!.z) lo = rows.length - 1;
    else {
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (stations[mid]!.z <= z) lo = mid;
        else hi = mid;
      }
    }
    const a = rowAt(lo);
    const b = rowAt(hi);
    let best = 0;
    for (const dy of [-0.02, 0, 0.02]) {
      best = Math.max(best, rowPolyX(a, y + dy), rowPolyX(b, y + dy));
    }
    return best;
  };
  return { stations, sideXAt, topYAt: (z, x) => bodyTopYAt(stations, z, x) };
}

/** Satin-black wheel-well backing that follows the body skin around a wheel. */
export function buildArchFanGeometry(
  skin: BodySkin,
  wheelZ: number,
  wheelY: number,
  radius: number,
  side: 1 | -1,
  span: ArchSpan,
  offset = 0.005,
): THREE.BufferGeometry {
  const angular = 34;
  const radial = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const place = (angle: number, r: number): number => {
    const z = wheelZ + Math.cos(angle) * r;
    const y = wheelY + Math.sin(angle) * r;
    const x = side * (skin.sideXAt(z, y) + offset);
    positions.push(x, y, z);
    uvs.push(angle / Math.PI, r / radius);
    return positions.length / 3 - 1;
  };
  // Centre vertex and outer rings.
  const center = place(0, 0.02);
  const rings: number[][] = [];
  for (let j = 1; j <= radial; j++) {
    const r = radius * (j / radial);
    const ring: number[] = [];
    for (let i = 0; i <= angular; i++) {
      const angle = lerp(span.angleMin, span.angleMax, i / angular);
      ring.push(place(angle, r));
    }
    rings.push(ring);
  }
  for (let i = 0; i < angular; i++) {
    indices.push(center, rings[0]![i + 1]!, rings[0]![i]!);
  }
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < angular; i++) {
      const a = rings[j]![i]!;
      const b = rings[j]![i + 1]!;
      const c = rings[j + 1]![i]!;
      const d = rings[j + 1]![i + 1]!;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Painted fender blister that wraps the wheel arch. Its bulge fades to the
 * body surface at both radial edges and at each end of the arch so it reads
 * as a stamped flare rather than a raised ring.
 */
export function buildArchLipGeometry(
  skin: BodySkin,
  wheelZ: number,
  wheelY: number,
  radius: number,
  side: 1 | -1,
  span: ArchSpan,
  bulgeScale = 1,
): THREE.BufferGeometry {
  const angular = 44;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const aMin = span.angleMin - 0.07;
  const aMax = span.angleMax + 0.07;
  const radialSamples = 5;
  for (let i = 0; i <= angular; i++) {
    const at = i / angular;
    const angle = lerp(aMin, aMax, at);
    const endFade = smoothStep(0, 0.16, at) * smoothStep(0, 0.16, 1 - at);
    for (let j = 0; j < radialSamples; j++) {
      const t = j / (radialSamples - 1);
      const r = radius - 0.007 + t * 0.05;
      const z = wheelZ + Math.cos(angle) * r;
      const y = wheelY + Math.sin(angle) * r;
      const profile = Math.pow(Math.sin(Math.PI * t), 1.15);
      const bulge = 0.0018 + 0.021 * bulgeScale * profile * (0.25 + 0.75 * endFade);
      const x = side * (skin.sideXAt(z, y) + bulge);
      positions.push(x, y, z);
      uvs.push(at * 2.6, t + z * 0.35);
    }
  }
  for (let i = 0; i < angular; i++) {
    for (let j = 0; j < radialSamples - 1; j++) {
      const a = i * radialSamples + j;
      const b = (i + 1) * radialSamples + j;
      const c = a + 1;
      const d = b + 1;
      if (side === 1) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Conforming strip along the lower body side (side skirt / lower valance). */
export function buildSideSkirtGeometry(
  skin: BodySkin,
  zStart: number,
  zEnd: number,
  yBottom: number,
  yTop: number,
  side: 1 | -1,
): THREE.BufferGeometry {
  const rows = 26;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const z = lerp(zStart, zEnd, t);
    const envelope = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.02) / 0.96))), 0.25);
    for (let j = 0; j < 3; j++) {
      const v = j / 2;
      const y = lerp(yBottom, yTop, v);
      const bulge = (0.004 + 0.02 * Math.pow(Math.sin(Math.PI * v), 0.8)) * (0.3 + 0.7 * envelope);
      const x = side * (skin.sideXAt(z, y) + bulge);
      positions.push(x, y, z);
      uvs.push(t * 3, v);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < 2; j++) {
      const a = i * 3 + j;
      const b = (i + 1) * 3 + j;
      const c = i * 3 + j + 1;
      const d = (i + 1) * 3 + j + 1;
      if (side === 1) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Thin panel-gap line that follows the body side at a fixed z. */
export function buildPanelSeamGeometry(
  skin: BodySkin,
  z: number,
  yMin: number,
  yMax: number,
  side: 1 | -1,
  halfWidth = 0.005,
): THREE.BufferGeometry {
  const rows = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const y = lerp(yMin, yMax, t);
    for (let j = 0; j < 2; j++) {
      const zz = z + (j === 0 ? -halfWidth : halfWidth);
      const x = side * (skin.sideXAt(zz, y) + 0.0025);
      positions.push(x, y, zz);
      uvs.push(j, t * 4);
    }
  }
  for (let i = 0; i < rows; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    if (side === 1) indices.push(a, c, b, b, c, d);
    else indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Height of the upper body skin at a lateral offset x (|x| <= half width). */
export function bodyTopYAt(stations: readonly BodyStation[], z: number, x: number): number {
  const st = bodySampleAt(stations, z);
  const u = Math.min(1, Math.abs(x) / st.hw);
  const y = st.ySide + (st.yTop - st.ySide) * Math.pow(Math.max(0, 1 - Math.pow(u, st.eTop)), 1 / st.eTop);
  return y;
}

/**
 * Ducktail lip lofted directly onto the boot lid skin: flush at the front edge
 * and rising to a crisp trailing lip, tapering to nothing at either flank.
 */
export function buildDucktailGeometry(
  stations: readonly BodyStation[],
  halfSpan: number,
  zFront: number,
  zRear: number,
  rise: number,
): THREE.BufferGeometry {
  const nx = 48;
  const nz = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const envelope = (x: number): number => {
    const u = Math.min(1, Math.abs(x) / halfSpan);
    return Math.pow(1 - Math.pow(u, 5), 1.15);
  };
  const lift = (x: number, t: number): number => rise * envelope(x) * Math.pow(t, 1.75);
  for (let i = 0; i <= nx; i++) {
    const x = lerp(-halfSpan, halfSpan, i / nx);
    for (let j = 0; j <= nz; j++) {
      const t = j / nz;
      const z = lerp(zFront, zRear, t);
      const y = bodyTopYAt(stations, z, x) + 0.0015 + lift(x, t);
      positions.push(x, y, z);
      uvs.push(x * 0.5, z * 0.35);
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const a = i * (nz + 1) + j;
      const b = (i + 1) * (nz + 1) + j;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  // Trailing closure drops from the lip back into the boot lid skin.
  const trailingStart = positions.length / 3;
  for (let i = 0; i <= nx; i++) {
    const x = lerp(-halfSpan, halfSpan, i / nx);
    const deck = bodyTopYAt(stations, zRear, x);
    const yTop = deck + 0.0015 + lift(x, 1);
    const yBottom = deck - 0.014;
    positions.push(x, yTop, zRear, x, yBottom, zRear);
    uvs.push(x * 0.5, zRear * 0.35, x * 0.5, zRear * 0.35);
  }
  for (let i = 0; i < nx; i++) {
    const a = trailingStart + i * 2;
    const b = a + 2;
    const c = a + 1;
    const d = b + 1;
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function smoothStep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Louvered hood vent that hugs the hood skin: an oval-ended dark panel with
 * embossed transverse slats. Requires zStart > zEnd (front to rear).
 */
export function buildHoodVentGeometry(
  stations: readonly BodyStation[],
  xCenter: number,
  zStart: number,
  zEnd: number,
  halfWidth: number,
  louverCount: number,
  depth: number,
): THREE.BufferGeometry {
  const nx = 10;
  const nz = louverCount * 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= nz; j++) {
    const t = j / nz;
    const z = lerp(zStart, zEnd, t);
    const et = smoothStep(0, 0.16, t) * smoothStep(0, 0.16, 1 - t);
    const ridge = 0.5 - 0.5 * Math.cos(t * louverCount * Math.PI * 2);
    for (let i = 0; i <= nx; i++) {
      const u = (i / nx) * 2 - 1;
      const x = xCenter + u * halfWidth * (0.72 + 0.28 * et);
      const ex = smoothStep(0, 0.42, 1 - Math.abs(u));
      const y = bodyTopYAt(stations, z, x) + 0.0014 + depth * ex * et * (0.25 + 0.75 * ridge);
      positions.push(x, y, z);
      uvs.push((x - xCenter) * 5, t * 2.2);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Thin shut-line that follows the hood skin along z. Requires zStart > zEnd. */
export function buildHoodSeamGeometry(
  stations: readonly BodyStation[],
  x: number,
  zStart: number,
  zEnd: number,
  halfWidth = 0.004,
  offset = 0.0035,
): THREE.BufferGeometry {
  const rows = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const z = lerp(zStart, zEnd, t);
    for (let j = 0; j < 2; j++) {
      const xx = x + (j === 0 ? -halfWidth : halfWidth);
      positions.push(xx, bodyTopYAt(stations, z, xx) + offset, z);
      uvs.push(j, t * 6);
    }
  }
  for (let i = 0; i < rows; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = (i + 1) * 2;
    const d = c + 1;
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Flat rounded-rectangle panel in the XY plane facing +Z. */
export function roundedRectGeometry(width: number, height: number, radius: number, curveSegments = 6): THREE.ExtrudeGeometry {
  const r = Math.min(radius, width * 0.5, height * 0.5);
  const x = -width * 0.5;
  const y = -height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + r);
  shape.lineTo(x + width, y + height - r);
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  shape.lineTo(x + r, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  // A shallow extrusion gives the panel a rolled edge that catches highlights.
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.007,
    bevelSegments: 2,
    curveSegments,
  });
  geometry.translate(0, 0, -0.009);
  geometry.computeVertexNormals();
  return geometry;
}

/** Flat stripe decal that conforms to the upper body skin. Requires zFront > zRear. */
export function buildTopStripeGeometry(
  stations: readonly BodyStation[],
  xCenter: number,
  halfWidth: number,
  zFront: number,
  zRear: number,
  offset = 0.0024,
): THREE.BufferGeometry {
  const nx = 2;
  const nz = 26;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= nz; j++) {
    const z = lerp(zFront, zRear, j / nz);
    for (let i = 0; i <= nx; i++) {
      const x = xCenter + ((i / nx) * 2 - 1) * halfWidth;
      positions.push(x, bodyTopYAt(stations, z, x) + offset, z);
      uvs.push(i / nx, j / nz);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Raised bonnet scoop lofted onto the hood skin: it opens at the front edge
 * and tapers flush into the bonnet towards the rear. Requires zFront > zRear.
 */
export function buildHoodScoopGeometry(
  stations: readonly BodyStation[],
  xCenter: number,
  halfWidth: number,
  zFront: number,
  zRear: number,
  height: number,
): THREE.BufferGeometry {
  const nx = 14;
  const nz = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= nz; j++) {
    const t = j / nz;
    const z = lerp(zFront, zRear, t);
    const ramp = Math.pow(Math.cos(t * Math.PI * 0.5), 1.25);
    const plan = 1 - 0.18 * Math.pow(t, 1.6);
    for (let i = 0; i <= nx; i++) {
      const u = (i / nx) * 2 - 1;
      const x = xCenter + u * halfWidth * plan;
      const side = smoothStep(0, 0.38, 1 - Math.abs(u));
      const y = bodyTopYAt(stations, z, x) + 0.0016 + height * side * ramp;
      positions.push(x, y, z);
      uvs.push(u * 0.5 + 0.5, t);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Aerofoil blade for rear wings. The rounded leading edge points towards +Z
 * and the span runs along X, centred on the origin.
 */
export function buildAirfoilGeometry(chord: number, thickness: number, span: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const samples = 18;
  const halfT = thickness * 0.5;
  shape.moveTo(0, 0);
  for (let i = 1; i <= samples; i++) {
    const t = i / samples;
    const f = Math.pow(t, 0.55) * Math.pow(1 - t, 0.85) * 2.1;
    shape.lineTo(t * chord, f * halfT * 1.35);
  }
  for (let i = samples - 1; i >= 1; i--) {
    const t = i / samples;
    const f = Math.pow(t, 0.55) * Math.pow(1 - t, 0.85) * 2.1;
    shape.lineTo(t * chord, -f * halfT * 1.1);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: span,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geometry.rotateY(Math.PI / 2);
  geometry.translate(-span * 0.5, 0, chord * 0.5);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
