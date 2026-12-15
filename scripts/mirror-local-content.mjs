/**
 * Mirror the hosted Turbotrack content this build needs into public/ so the game runs as a
 * self-contained local build instead of redirecting to turbotrack.org.
 *
 * Only the unsealed (CC / permission-granted) car models are mirrored. Circuit GLBs are
 * sealed on the host, so each circuit's track_data.json is mirrored with its `mesh` block
 * removed: the game then builds its procedural 3D circuit (road, kerbs, run-off, barriers,
 * ground, start gantry) from the real centreline, elevation and banking data.
 *
 * Usage: node scripts/mirror-local-content.mjs [--force]
 */
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = process.env.TURBOTRACK_ORIGIN || "https://turbotrack.org";
const FORCE = process.argv.includes("--force");

/** Circuits to mirror (their track_data.json only; the mesh is sealed on the host). */
const TRACKS = ["rwanda_official_short", "rwanda_official"];

/**
 * Cars to mirror. `dir` is the public/ folder; `model` the GLB path; `audio` the sound bank
 * folder; `thumb` the browser picture.
 */
const CARS = [
  { id: "lc26", dir: "cars/f12026", model: "cars/f12026/model/f12026.glb", audio: "cars/f12026/audio", thumb: "lc26/thumb.webp" },
  { id: "lc25", dir: "cars/lc25", model: "cars/lc25/model/lc25.glb", audio: "cars/lc25/audio", thumb: "cars/lc25/thumb.webp" },
  { id: "amg-gt3", dir: "cars/amg-gt3-evo", model: "cars/amg-gt3-evo/model/amg-gt3-evo.glb", audio: "gt3/audio", thumb: "cars/amg-gt3-evo/thumb.webp" },
  { id: "bmw-m4-gt3", dir: "cars/bmw-m4-gt3", model: "cars/bmw-m4-gt3/model/bmw-m4-gt3.glb", audio: "cars/bmw-m4-gt3/audio", thumb: "cars/bmw-m4-gt3/thumb.webp" },
  { id: "bmw-m6-gt3", dir: "cars/bmw-m6-gt3", model: "cars/bmw-m6-gt3/model/bmw-m6-gt3.glb", audio: "cars/bmw-m6-gt3/audio", thumb: "cars/bmw-m6-gt3/thumb.webp" },
  { id: "porsche-934-rsr", dir: "cars/porsche-934-rsr", model: "cars/porsche-934-rsr/model/porsche-934-rsr.glb", audio: "cars/porsche-934-rsr/audio", thumb: "cars/porsche-934-rsr/thumb.webp" },
  { id: "lc-lmdh", dir: "cars/lc-lmdh", model: "cars/lc-lmdh/model/lc-lmdh.glb", audio: "cars/lc-lmdh/audio", thumb: "cars/lc-lmdh/thumb.webp" },
];

/** Shared one-shot samples the engine audio reads directly from /audio/ */
const SHARED_AUDIO = [
  "audio/f1_real_v6_low.wav",
  "audio/f1_real_mid_bark.wav",
  "audio/f1_real_high_roar.wav",
  "audio/f1_real_top_scream.wav",
  "audio/f1_real_overrun.wav",
];

async function exists(path) {
  try {
    const s = await stat(path);
    return s.size > 0;
  } catch {
    return false;
  }
}

async function download(relPath, { force = false } = {}) {
  const dest = join(ROOT, "public", relPath);
  if (!force && (await exists(dest))) {
    return { relPath, skipped: true, bytes: (await stat(dest)).size };
  }
  const res = await fetch(`${ORIGIN}/${relPath}`, { redirect: "follow" });
  if (!res.ok) return { relPath, skipped: false, status: res.status };
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) return { relPath, skipped: false, status: "empty" };
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  return { relPath, skipped: false, bytes: buf.length };
}

/** Every audio file a sound bank's manifest names. */
function audioFiles(manifest) {
  const files = new Set();
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node.file === "string") files.add(node.file);
    for (const value of Object.values(node)) walk(value);
  };
  walk(manifest);
  return [...files];
}

/** Strip the sealed mesh block so the game renders its procedural circuit from the data. */
async function mirrorTrack(id) {
  const relPath = `tracks/${id}/track_data.json`;
  const dest = join(ROOT, "public", relPath);
  const res = await fetch(`${ORIGIN}/${relPath}`);
  if (!res.ok) {
    console.warn(`  ! ${relPath}: HTTP ${res.status}`);
    return;
  }
  const raw = JSON.parse(await res.text());
  if (raw.metadata?.mesh) {
    delete raw.metadata.mesh;
    console.log(`  · ${relPath}: mesh block removed (procedural circuit)`);
  }
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, JSON.stringify(raw));
  console.log(`  ✓ ${relPath}`);

  // Optional card art: a 404 here is fine.
  for (const art of [`tracks/${id}/thumb.webp`, `tracks/${id}/outline.webp`]) {
    const artRes = await fetch(`${ORIGIN}/${art}`);
    if (artRes.ok) {
      const buf = Buffer.from(await artRes.arrayBuffer());
      await mkdir(dirname(join(ROOT, "public", art)), { recursive: true });
      await writeFile(join(ROOT, "public", art), buf);
    }
  }
}

async function mirrorCar(car) {
  console.log(`  ${car.id}`);
  const jobs = [car.model, car.thumb];
  for (const rel of jobs) {
    const result = await download(rel);
    console.log(result.skipped ? `    · ${rel} (already present)` : result.status ? `    ! ${rel}: ${result.status}` : `    ✓ ${rel}`);
  }

  // Sound bank: manifest + every sample it lists.
  const manifestRel = `${car.audio}/manifest.json`;
  const manifestRes = await fetch(`${ORIGIN}/${manifestRel}`);
  if (manifestRes.ok) {
    const manifestText = await manifestRes.text();
    const manifestDest = join(ROOT, "public", manifestRel);
    await mkdir(dirname(manifestDest), { recursive: true });
    await writeFile(manifestDest, manifestText);
    const files = audioFiles(JSON.parse(manifestText));
    let ok = 0;
    for (const file of files) {
      const result = await download(`${car.audio}/${file}`);
      if (result.status) console.warn(`    ! ${car.audio}/${file}: ${result.status}`);
      else ok++;
    }
    console.log(`    ✓ ${car.audio}: ${ok}/${files.length} samples`);
  } else {
    console.warn(`    ! ${manifestRel}: HTTP ${manifestRes.status}`);
  }
}

console.log(`Mirroring Turbotrack content from ${ORIGIN} into public/ …`);
console.log("Circuits:");
for (const id of TRACKS) await mirrorTrack(id);
console.log("Cars:");
for (const car of CARS) await mirrorCar(car);
console.log("Shared audio:");
for (const rel of SHARED_AUDIO) {
  const result = await download(rel);
  console.log(result.skipped ? `  · ${rel} (already present)` : result.status ? `  ! ${rel}: ${result.status}` : `  ✓ ${rel}`);
}

// The menu/race soundtrack: every track the catalog names.
console.log("Music:");
const catalog = await readFile(join(ROOT, "src/lib/audio/music-catalog.ts"), "utf8");
const musicIds = [...catalog.matchAll(/\{\s*id:\s*"([a-z0-9-]+)"/g)].map((m) => m[1]);
for (const id of new Set(musicIds)) {
  const result = await download(`music/${id}.mp3`);
  console.log(result.skipped ? `  · music/${id}.mp3 (already present)` : result.status ? `  ! music/${id}.mp3: ${result.status}` : `  ✓ music/${id}.mp3`);
}

// An empty folder-of-packages index: a clone without mods answers instead of 404ing.
const modsIndex = join(ROOT, "public/mods/_index.json");
if (!(await exists(modsIndex))) {
  await mkdir(dirname(modsIndex), { recursive: true });
  await writeFile(modsIndex, JSON.stringify({ packages: [] }, null, 2) + "\n");
  console.log("  ✓ public/mods/_index.json (empty)");
}
console.log("Done.");
