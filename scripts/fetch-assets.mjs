/**
 * Fetches CC0/CC-BY assets listed in scripts/assets.manifest.json.
 * Only assets explicitly listed in the manifest are downloaded.
 * No URLs are invented by this script.
 *
 * Usage:
 *   node scripts/fetch-assets.mjs
 *   node scripts/fetch-assets.mjs --manifest scripts/assets.manifest.json --dry-run
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import https from "node:https";
import http from "node:http";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = new Map();
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === "--dry-run") args.set("dryRun", "1");
  else if (a.startsWith("--") && process.argv[i + 1]) { args.set(a.slice(2), process.argv[i + 1]); i++; }
}
const manifestPath = resolve(ROOT, args.get("manifest") ?? "scripts/assets.manifest.json");
const dryRun = args.get("dryRun") === "1";

function fetchBuffer(url) {
  return new Promise((resolvePromise, reject) => {
    const lib = url.startsWith("https:") ? https : http;
    lib.get(url, { headers: { "User-Agent": "midnight-vector-asset-fetch/1.0" } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        fetchBuffer(res.headers.location).then(resolvePromise, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} for ${url}`));
        return;
      }
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolvePromise(Buffer.concat(chunks)));
    }).on("error", reject);
  });
}

async function download(url, dest) {
  await mkdir(dirname(dest), { recursive: true });
  const buf = await fetchBuffer(url);
  await writeFile(dest, buf);
  return buf.length;
}

async function main() {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const assets = Array.isArray(manifest.assets) ? manifest.assets : [];
  if (assets.length === 0) {
    console.log("No assets listed in manifest. Nothing to download.");
    console.log("Add verified CC0/CC-BY entries to scripts/assets.manifest.json to fetch assets.");
    return;
  }
  let ok = 0;
  for (const asset of assets) {
    const license = String(asset.license ?? "").toUpperCase();
    if (!license.includes("CC0") && !license.includes("CC-BY")) {
      throw new Error(`Refusing non-CC0/CC-BY asset: ${asset.id ?? asset.url}`);
    }
    const dest = resolve(ROOT, String(asset.dest));
    if (dryRun) {
      console.log(`[dry-run] ${asset.id ?? dest} <- ${asset.url}`);
      continue;
    }
    const bytes = await download(String(asset.url), dest);
    ok += 1;
    console.log(`downloaded ${asset.id ?? dest} (${bytes} bytes)`);
  }
  console.log(`Done. ${ok} asset(s) downloaded.`);
  console.log("Record/confirm licenses in CREDITS.md.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
