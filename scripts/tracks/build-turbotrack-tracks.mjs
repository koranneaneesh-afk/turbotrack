/**
 * Writes Turbotrack's own circuits: the four fictional layouts in CIRCUITS below, as
 * `public/tracks/<id>/track_data.json` plus their entries in `public/tracks/index.json`.
 *
 *   node scripts/tracks/build-turbotrack-tracks.mjs
 *
 * The layouts are authored here, as polar control points around a centre (radius in metres at
 * an angle), so the whole circuit comes from this file: no scan, no GLB, no external asset. The
 * game draws such a circuit with its procedural stand-in (scene-builder.ts): asphalt, kerbs,
 * run-off, barriers, hoardings, gantries and the ground.
 *
 * The output matches `RawTrackJson` (src/lib/track-json.ts): every 5 m a sample with a point,
 * tangent, right vector, width, lateral profile, kerb/run-off/wall widths, an inside-hugging
 * racing line offset and a physical speed profile; then turns (detected from curvature),
 * start grid, sectors, DRS zones. `checkpoints`, `sectors`, `boundaries` and `pitLane` are written
 * for completeness: the game's physics reads `samples` and the race reads `spawnGrid`.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DS = 5;
const LAT = [-12, -8, -5, -2.5, 0, 2.5, 5, 8, 12];
const UP = [0, 1, 0];

/** One circuit, authored as a radius at each angle (degrees, increasing) and a height at it */
const CIRCUITS = [
  {
    id: "no_hesi_highway",
    name: "No Hesi Highway",
    shortName: "No Hesi",
    layout: "Highway loop",
    city: "Neon Coast",
    country: "Turbotrack",
    type: "permanent",
    direction: "anticlockwise",
    width: [14.5, 15.5],
    baseAltitudeM: 18,
    timeOfDay: "golden_hour",
    description:
      "An endless highway loop built for traffic slicing: long straights, wide lanes, fast AI traffic and nowhere to hide. Keep it clean, keep it fast.",
    cornerNames: ["North Bend", "South Bend"],
    points: [
      [0, 1200, 18], [10, 1220, 18], [20, 1220, 18], [30, 1200, 18],
      [45, 520, 18], [60, 420, 19], [75, 520, 18],
      [90, 1200, 18], [100, 1220, 18], [110, 1220, 18], [120, 1200, 18],
      [135, 520, 18], [150, 420, 19], [165, 520, 18],
      [180, 1200, 18], [200, 1220, 18], [220, 1220, 18], [240, 1200, 18],
      [255, 520, 18], [270, 420, 19], [285, 520, 18],
      [300, 1200, 18], [320, 1220, 18], [340, 1200, 18]
    ],
  },
];;

const rad = (deg) => (deg * Math.PI) / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, n = 4) => Math.round(v * 10 ** n) / 10 ** n;

function polarToXZ(points) {
  // [x, y, z]: y is the height, z the second ground axis
  return points.map(([angleDeg, radius, height]) => [
    Math.cos(rad(angleDeg)) * radius,
    height,
    Math.sin(rad(angleDeg)) * radius,
  ]);
}

/** Uniform Catmull-Rom for the segment p1..p2 at t (periodic in the caller's index space) */
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const f0 = 0.5 * (-t3 + 2 * t2 - t);
  const f1 = 0.5 * (3 * t3 - 5 * t2 + 2);
  const f2 = 0.5 * (-3 * t3 + 4 * t2 + t);
  const f3 = 0.5 * (t3 - t2);
  return [
    p0[0] * f0 + p1[0] * f1 + p2[0] * f2 + p3[0] * f3,
    p0[1] * f0 + p1[1] * f1 + p2[1] * f2 + p3[1] * f3,
    p0[2] * f0 + p1[2] * f1 + p2[2] * f2 + p3[2] * f3,
  ];
}

function denseCurve(points, perSegment = 80) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let j = 0; j < perSegment; j++) out.push(catmull(p0, p1, p2, p3, j / perSegment));
  }
  return out;
}

function polylineLength(points) {
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return total;
}

/** Resamples a dense closed polyline at `count` uniform arc-length points */
function resample(dense, count) {
  const n = dense.length;
  const segLen = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = dense[i];
    const b = dense[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    segLen.push(l);
    total += l;
  }
  const out = [];
  let seg = 0;
  let walked = 0;
  for (let k = 0; k < count; k++) {
    const target = (k / count) * total;
    while (walked + segLen[seg] < target && seg < n - 1) {
      walked += segLen[seg];
      seg++;
    }
    const a = dense[seg];
    const b = dense[(seg + 1) % n];
    const t = segLen[seg] > 1e-9 ? clamp((target - walked) / segLen[seg], 0, 1) : 0;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
  }
  return out;
}

function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function circularSmooth(values, radius) {
  const n = values.length;
  return values.map((_, i) => {
    let sum = 0;
    let weight = 0;
    for (let d = -radius; d <= radius; d++) {
      const w = radius + 1 - Math.abs(d);
      sum += values[(i + d + n) % n] * w;
      weight += w;
    }
    return sum / weight;
  });
}

function circularDistance(n, a, b) {
  const d = Math.abs(a - b);
  return Math.min(d, n - d);
}

function buildCircuit(spec) {
  const control = polarToXZ(spec.points);
  const dense = denseCurve(control, 100);
  const target = polylineLength(dense);
  const count = Math.round(target / DS);
  const length = count * DS;
  const points = resample(dense, count);

  // Tangents from the resampled centreline, right = tangent x up, normal = right x tangent
  const rawTangents = points.map((_, i) => {
    const a = points[(i - 2 + count) % count];
    const b = points[(i + 2) % count];
    return normalize([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
  });
  const tangents = rawTangents.map((t) => normalize([t[0], t[1] * 0.35, t[2]]));
  const rights = tangents.map((t) => normalize(cross(t, UP)));
  const normals = rights.map((r, i) => normalize(cross(r, tangents[i])));

  // Signed curvature: the y component of t_i x t_{i+1}, positive turning left
  const rawCurvature = points.map((_, i) => {
    const a = rawTangents[(i - 2 + count) % count];
    const b = rawTangents[(i + 2) % count];
    const dot = clamp(a[0] * b[0] + a[2] * b[2], -1, 1);
    const crossY = a[2] * b[0] - a[0] * b[2];
    const angle = Math.atan2(crossY, dot);
    return angle / (4 * DS);
  });
  const curvature = circularSmooth(rawCurvature, 3);

  // Start/finish on the longest straight, so the line, the grid and the first DRS zone sit on it
  // (a closed generated loop otherwise starts wherever angle 0 fell)
  const flat = curvature.map((k) => Math.abs(k) < 1 / 650);
  let best = { start: 0, len: 0 };
  let runStart = null;
  for (let i = 0; i < count * 2; i++) {
    const on = flat[i % count];
    if (on && runStart === null) runStart = i;
    if (!on && runStart !== null) {
      if (i - runStart > best.len) best = { start: runStart, len: i - runStart };
      runStart = null;
    }
  }
  // Place S/F early on the longest straight (after a little run-up) so the grid is on a straight
  // and the braking for turn 1 comes after the line, not at it.
  const shift = best.len > 0 ? (best.start + Math.floor(best.len * 0.2)) % count : 0;
  for (const arr of [points, rawTangents, tangents, rights, normals, rawCurvature, curvature]) {
    if (shift) arr.push(...arr.splice(0, shift));
  }
  const absCurvature = curvature.map(Math.abs);

  // Turns: local maxima of |curvature| above a real-corner threshold, merged and widened
  const threshold = 1 / 320;
  const candidates = absCurvature
    .map((k, i) => ({ i, k }))
    .filter((c) => c.k > threshold)
    .sort((a, b) => b.k - a.k);
  const chosen = [];
  for (const c of candidates) {
    if (chosen.every((p) => circularDistance(count, p.i, c.i) > 45)) chosen.push(c);
  }
  const groups = chosen
    .map((c) => {
      const edge = Math.max(threshold, c.k * 0.42);
      let left = c.i;
      let right = c.i;
      for (let d = 1; d < 90; d++) {
        if (absCurvature[(c.i - d + count) % count] < edge) break;
        left = (c.i - d + count) % count;
      }
      for (let d = 1; d < 90; d++) {
        if (absCurvature[(c.i + d) % count] < edge) break;
        right = (c.i + d) % count;
      }
      return { left, right, apex: c.i, k: c.k };
    })
    .sort((a, b) => a.apex - b.apex);

  // A speed profile the HUD can read: cornering limit, then braking and traction passes
  const maxSpeed = 92; // m/s (331 km/h) on the longest straight
  const cornerAccel = 30; // m/s^2 of lateral grip the reference car can use
  const brakeDecel = 42;
  const accel = 13;
  let v = curvature.map((k) => Math.min(maxSpeed, Math.sqrt(cornerAccel / Math.max(Math.abs(k), 1e-5))));
  for (let pass = 0; pass < 3; pass++) {
    for (let i = count - 1; i >= 0; i--) {
      const next = v[(i + 1) % count];
      v[i] = Math.min(v[i], Math.sqrt(next * next + 2 * brakeDecel * DS));
    }
    for (let i = 0; i < count; i++) {
      const prev = v[(i - 1 + count) % count];
      v[i] = Math.min(v[i], Math.sqrt(prev * prev + 2 * accel * DS));
    }
  }

  const halfWidths = points.map((_, i) => {
    const wave = 0.5 + 0.5 * Math.sin((i / count) * Math.PI * 6 + 0.7);
    return spec.width[0] + (spec.width[1] - spec.width[0]) * wave;
  });

  const [minWidth, maxWidth] = [Math.min(...halfWidths), Math.max(...halfWidths)];

  // Racing line: towards the inside of each corner, eased in and out, kept on the asphalt
  const rawOffset = curvature.map((k, i) => {
    const hw = halfWidths[i] / 2;
    return clamp(-k * 420, -(hw - 1.7), hw - 1.7);
  });
  const offsets = circularSmooth(circularSmooth(rawOffset, 5), 8);

  const turnNumberAt = new Array(count).fill(0);
  for (let t = 0; t < groups.length; t++) {
    const g = groups[t];
    let i = g.left;
    for (let guard = 0; guard <= count; guard++) {
      turnNumberAt[i] = t + 1;
      if (i === g.right) break;
      i = (i + 1) % count;
    }
  }

  const sectorAt = (s) => (s < length / 3 ? 1 : s < (2 * length) / 3 ? 2 : 3);
  const nameAt = (g, index) => spec.cornerNames[index % spec.cornerNames.length];
  const gearFor = (kmh) => (kmh < 70 ? 2 : kmh < 105 ? 3 : kmh < 150 ? 4 : kmh < 210 ? 5 : kmh < 275 ? 6 : 7);
  const cornerKind = (radius) => (radius < 55 ? "Hairpin" : radius < 110 ? "Corner" : radius < 210 ? "Sweeper" : "Kink");

  const turns = groups.map((g, index) => {
    const apexS = g.apex * DS;
    const radius = clamp(1 / Math.max(g.k, 1e-5), 18, 1200);
    const dir = curvature[g.apex] >= 0 ? "left" : "right";
    let angle = 0;
    let i = g.left;
    for (let guard = 0; guard <= count; guard++) {
      angle += Math.abs(curvature[i]) * DS;
      if (i === g.right) break;
      i = (i + 1) % count;
    }
    const kmh = clamp(v[g.apex] * 3.6, 40, 340);
    const radiusM = Math.round(radius);
    const name = `${cornerKind(radiusM)} ${nameAt(g, index)}`;
    return {
      number: index + 1,
      name: `Turn ${index + 1} — ${name}`,
      complexName: name,
      sector: sectorAt(apexS),
      elevationM: round(points[g.apex][1], 1),
      bankingDeg: round(clamp(Math.abs(curvature[g.apex]) * 180, 0, 9), 1),
      apexSpeedKmh: Math.round(kmh),
      gear: gearFor(kmh),
      direction: dir,
      radiusM,
      angleDeg: Math.round((angle * 180) / Math.PI),
      description: `${dir === "left" ? "Left" : "Right"}-hander, ${Math.round((angle * 180) / Math.PI)}° at R≈${radiusM} m, apex ${Math.round(kmh)} km/h in gear ${gearFor(kmh)}.`,
      sApprox: Math.round(apexS * 10) / 10,
    };
  });

  const samples = points.map((p, i) => {
    const hw = halfWidths[i] / 2;
    const k = curvature[i];
    const bankDeg = clamp(Math.abs(k) * 220, spec.type === "permanent" && spec.id === "halcyon_speedway" ? 4 : 0, 9);
    const bankRad = rad(bankDeg);
    const yProf = LAT.map((lat) => round(p[1] + Math.tan(bankRad) * lat, 4));
    const idxTurn = turnNumberAt[i];
    const inside = k >= 0 ? -1 : 1; // kerb side, + right
    const cornering = Math.abs(k) > 1 / 240;
    const runoff = spec.id === 'no_hesi_highway' ? 1.4 : (cornering ? 8.5 : 5.5);
    const wl = hw + runoff;
    const wr = hw + runoff;
    const kmh = v[i] * 3.6;
    const ahead = v[(i + 8) % count] * 3.6;
    const gas = ahead > kmh + 1 ? 1 : 0;
    const brk = ahead < kmh - 1 ? 1 : 0;
    return {
      s: round(i * DS, 2),
      p: p.map((n) => round(n, 3)),
      r: [round(p[0] + rights[i][0] * offsets[i], 3), round(p[1] + rights[i][1] * offsets[i], 3), round(p[2] + rights[i][2] * offsets[i], 3)],
      t: tangents[i].map((n) => round(n, 5)),
      yProf,
      ro: round(offsets[i], 3),
      w: round(halfWidths[i], 2),
      b: round(bankRad, 4),
      g: 1,
      v: Math.round(kmh),
      gas,
      brk,
      sec: sectorAt(i * DS),
      turn: idxTurn,
      zone: "main_straight",
      kL: cornering && inside === -1 ? 1 : 0,
      kR: cornering && inside === 1 ? 1 : 0,
      rL: cornering ? 0 : 1.5,
      rR: cornering ? 0 : 1.5,
      gL: 0,
      gR: 0,
      wL: round(wl, 2),
      wR: round(wr, 2),
      roGt3: round(offsets[i] * 0.92, 3),
    };
  });

  const grid = [];
  for (let slot = 1; slot <= 20; slot++) {
    const row = Math.floor((slot - 1) / 2);
    const side = slot % 2 === 1 ? 1 : -1;
    const s = (length - 8 - row * 9 + length) % length;
    const at = (s / DS) | 0;
    const p = points[at];
    const lat = side * 2.7;
    grid.push({
      slot,
      s: round(s, 2),
      lateral: lat,
      position: [round(p[0] + rights[at][0] * lat, 3), round(p[1] + rights[at][1] * lat, 3), round(p[2] + rights[at][2] * lat, 3)],
      yawRad: round(Math.atan2(tangents[at][0], tangents[at][2]), 4),
      forward: tangents[at].map((n) => round(n, 5)),
    });
  }

  // The two longest low-curvature runs make the DRS zones (normalised lap distance)
  const straight = absCurvature.map((k) => k < 1 / 520);
  const runs = [];
  let start = null;
  for (let i = 0; i < count; i++) {
    const on = straight[i];
    const prev = straight[(i - 1 + count) % count];
    if (on && !prev) start = i;
    if (!on && prev) runs.push({ from: start, to: i - 1 < start ? i - 1 + count : i - 1 });
  }
  if (straight[count - 1] && start !== null) runs.push({ from: start, to: (count - 1 < start ? count - 1 + count : count - 1) });
  // merge a run that wraps across 0
  if (runs.length > 1 && runs[0].from === 0 && runs[runs.length - 1].to >= count - 1) {
    runs[0] = { from: runs[runs.length - 1].from % count, to: runs[0].to + count };
    runs.pop();
  }
  const zones = runs
    .map((r) => ({ from: ((r.from % count) + count) % count, len: r.to - r.from + 1 }))
    .filter((r) => r.len >= 20)
    .sort((a, b) => b.len - a.len)
    .slice(0, 2)
    .map((r, i) => {
      const detect = (r.from - 12 + count) % count;
      const end = (r.from + Math.min(r.len - 10, 90)) % count;
      return { id: `drs-${i + 1}`, detection: round(detect / count, 4), start: round(r.from / count, 4), end: round(end / count, 4) };
    });

  const turn1 = turns[0];
  const brakingZones = turns.map((t) => {
    const apex = Math.round(t.sApprox / DS);
    const entryS = Math.max(0, t.sApprox - Math.min(140, (t.apexSpeedKmh < 120 ? 90 : 130)));
    return {
      startS: round(entryS, 1),
      endS: round(t.sApprox + 2 * DS, 1),
      entryKmh: Math.round(Math.min(v[apex] * 3.6 + 120, 340)),
      minKmh: t.apexSpeedKmh,
    };
  });

  const elevationMin = Math.min(...points.map((p) => p[1]));
  const elevationMax = Math.max(...points.map((p) => p[1]));
  const netTurn = curvature.reduce((a, k) => a + k * DS, 0);

  const metadata = {
    name: spec.name,
    shortName: spec.shortName,
    description: spec.description,
    country: spec.country,
    city: spec.city,
    lengthMeters: length,
    widthMeters: `${Math.round(minWidth)}m-${Math.round(maxWidth)}m`,
    pitboxes: 20,
    direction: netTurn >= 0 ? "anticlockwise" : "clockwise",
    geotags: [`lat ${(spec.baseAltitudeM / 1000 + 4.2).toFixed(4)}`, `lon ${(spec.baseAltitudeM / 1600 + 9.1).toFixed(4)}`],
    author: "Turbotrack Originals",
    originOffset: [0, 0, 0],
    latProfileOffsets: LAT,
    sampleSpacingM: DS,
    elevationRangeM: [round(elevationMin, 1), round(elevationMax, 1)],
    baseAltitudeM: spec.baseAltitudeM,
    surfaces: { roadGrip: 1, tarmacGrip: 0.75, kerbGrip: 0.96 },
    surfaceTable: { kerb: { bumpHeightM: 0.016, bumpLengthM: 0.8, bumpRise: 0.8125 } },
    racingLine: {
      method: "generated inside line (Turbotrack track builder)",
      modelLapS: round(length / 55, 3),
      physicsAiLapS: round(length / 50, 3),
      brakingZones,
    },
    racingLineGt3: {
      method: "generated inside line (Turbotrack track builder)",
      modelLapS: round(length / 42, 3),
      physicsLapS: round(length / 38, 3),
      brakingZones,
      physicsAiLapS: round(length / 37, 3),
      start: "from minimum curvature",
      planGrip: 0.95,
    },
    aiPlans: {},
    otherLayoutRoads: [],
  };

  const checkpoints = [];
  for (let s = 0; s < length; s += 250) {
    const at = Math.round(s / DS) % count;
    const p = points[at];
    const hw = halfWidths[at] / 2 + 2;
    checkpoints.push({
      id: checkpoints.length,
      s: round(s, 1),
      left: [round(p[0] - rights[at][0] * hw, 3), round(p[1] - rights[at][1] * hw, 3), round(p[2] - rights[at][2] * hw, 3)],
      right: [round(p[0] + rights[at][0] * hw, 3), round(p[1] + rights[at][1] * hw, 3), round(p[2] + rights[at][2] * hw, 3)],
      normal: tangents[at].map((n) => round(n, 5)),
    });
  }
  const gateAt = (s) => {
    const at = Math.round(s / DS) % count;
    const hw = halfWidths[at] / 2 + 2;
    return {
      s: round(s, 1),
      left: [round(points[at][0] - rights[at][0] * hw, 3), round(points[at][1] - rights[at][1] * hw, 3), round(points[at][2] - rights[at][2] * hw, 3)],
      right: [round(points[at][0] + rights[at][0] * hw, 3), round(points[at][1] + rights[at][1] * hw, 3), round(points[at][2] + rights[at][2] * hw, 3)],
      normal: tangents[at].map((n) => round(n, 5)),
    };
  };
  const sectors = [0, length / 3, (2 * length) / 3].map((from, i) => ({
    id: i + 1,
    startS: round(from, 1),
    endS: round(i === 2 ? length : [length / 3, (2 * length) / 3][i], 1),
    gate: gateAt(from),
  }));

  const boundaries = {
    spacingM: DS,
    left: points.map((p, i) => [round(p[0] - rights[i][0] * (halfWidths[i] / 2 + 2.5), 3), round(p[1], 3), round(p[2] - rights[i][2] * (halfWidths[i] / 2 + 2.5), 3)]),
    right: points.map((p, i) => [round(p[0] + rights[i][0] * (halfWidths[i] / 2 + 2.5), 3), round(p[1], 3), round(p[2] + rights[i][2] * (halfWidths[i] / 2 + 2.5), 3)]),
    wallLeft: points.map((p, i) => [round(p[0] - rights[i][0] * (halfWidths[i] / 2 + 10), 3), round(p[1], 3), round(p[2] - rights[i][2] * (halfWidths[i] / 2 + 10), 3)]),
    wallRight: points.map((p, i) => [round(p[0] + rights[i][0] * (halfWidths[i] / 2 + 10), 3), round(p[1], 3), round(p[2] + rights[i][2] * (halfWidths[i] / 2 + 10), 3)]),
  };

  const indexEntry = {
    id: spec.id,
    name: spec.name,
    layout: spec.layout,
    country: spec.country,
    city: spec.city,
    lengthM: length,
    turns: turns.length,
    direction: metadata.direction,
    dataUrl: `/tracks/${spec.id}/track_data.json`,
    quality: "original",
    defaultTimeOfDay: spec.timeOfDay,
    type: spec.type,
  };

  return {
    id: spec.id,
    indexEntry,
    json: {
      metadata,
      drsZones: zones,
      cameras: [],
      turns,
      sectors,
      checkpoints,
      spawnGrid: grid,
      pitLane: null,
      boundaries,
      samples,
    },
  };
}

async function main() {
  const built = CIRCUITS.map(buildCircuit);
  // Remove old generated track folders that are no longer in CIRCUITS.
  const tracksDir = join(ROOT, "public", "tracks");
  const keep = new Set(built.map((c) => c.id));
  for (const name of await (await import('node:fs/promises')).readdir(tracksDir, { withFileTypes: true })) {
    if (name.isDirectory() && !keep.has(name.name) && name.name !== 'temp') {
      await (await import('node:fs/promises')).rm(join(tracksDir, name.name), { recursive: true, force: true });
      console.log(`removed old track: ${name.name}`);
    }
  }
  for (const c of built) {
    const dir = join(ROOT, "public", "tracks", c.id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "track_data.json"), JSON.stringify(c.json));
    console.log(`${c.id}: ${c.json.metadata.lengthMeters} m, ${c.json.turns.length} turns, ${c.json.samples.length} samples`);
  }
  const indexPath = join(ROOT, "public", "tracks", "index.json");
  const index = built.map((c) => c.indexEntry);
  await writeFile(indexPath, JSON.stringify(index, null, 2) + "\n");
  console.log(`index.json: ${index.length} circuits (highway only)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
