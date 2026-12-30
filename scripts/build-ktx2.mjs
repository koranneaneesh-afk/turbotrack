/**
 * Converts source textures to KTX2 when an encoder is available.
 * Requires `toktx` (KTX-Software) or `basisu` in PATH.
 *
 * Usage:
 *   node scripts/build-ktx2.mjs --in public/assets/textures/pbr --out public/assets/textures/ktx2
 */
import { readdir, mkdir } from "node:fs/promises";
import { resolve, extname, basename, join, dirname } from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const get = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const inputDir = resolve(get("--in", "public/assets/textures/pbr"));
const outputDir = resolve(get("--out", "public/assets/textures/ktx2"));

function has(cmd) {
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [cmd], { stdio: "ignore" });
  return r.status === 0;
}

async function* walk(dir) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else yield full;
  }
}

async function main() {
  const tool = has("toktx") ? "toktx" : has("basisu") ? "basisu" : null;
  if (!tool) {
    console.log("No KTX2 encoder found (toktx or basisu). Skipping conversion.");
    console.log("Install KTX-Software to enable: https://github.com/KhronosGroup/KTX-Software");
    return;
  }
  await mkdir(outputDir, { recursive: true });
  let count = 0;
  for await (const file of walk(inputDir)) {
    const ext = extname(file).toLowerCase();
    if (![".png", ".jpg", ".jpeg"].includes(ext)) continue;
    const out = resolve(outputDir, basename(file, ext) + ".ktx2");
    await mkdir(dirname(out), { recursive: true });
    const r = tool === "toktx"
      ? spawnSync("toktx", ["--t2", "--encode", "uastc", "--uastc_quality", "2", out, file], { stdio: "inherit" })
      : spawnSync("basisu", ["-ktx2", "-uastc", "-file", file, "-output_file", out], { stdio: "inherit" });
    if (r.status !== 0) throw new Error(`Encoder failed for ${file}`);
    count++;
  }
  console.log(`Converted ${count} texture(s) to KTX2.`);
}

main().catch((err) => { console.error(err); process.exit(1); });
