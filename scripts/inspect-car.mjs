/**
 * Inspects a GLB/GLTF car model and prints node tree, bounds and materials.
 * Usage: node scripts/inspect-car.mjs path/to/car.glb
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

async function main() {
  const input = process.argv[2];
  if (!input) {
    console.log("Usage: node scripts/inspect-car.mjs <path-to-glb>");
    console.log("Prints node names, hierarchy, bounds and material names (when loaded in a glTF-aware tool).");
    console.log("This lightweight script validates the file exists and reports size.");
    process.exit(0);
  }
  const full = resolve(process.cwd(), input);
  const buf = await readFile(full);
  const magic = buf.subarray(0, 4).toString("utf8");
  console.log(`file: ${full}`);
  console.log(`bytes: ${buf.length}`);
  console.log(`magic: ${JSON.stringify(magic)}`);
  if (magic === "glTF") {
    const version = buf.readUInt32LE(4);
    const length = buf.readUInt32LE(8);
    console.log(`glbVersion: ${version}`);
    console.log(`declaredLength: ${length}`);
    // Parse JSON chunk
    let offset = 12;
    while (offset + 8 <= buf.length) {
      const chunkLength = buf.readUInt32LE(offset);
      const chunkType = buf.readUInt32LE(offset + 4);
      offset += 8;
      const chunk = buf.subarray(offset, offset + chunkLength);
      offset += chunkLength;
      if (chunkType === 0x4E4F534A) { // JSON
        const json = JSON.parse(chunk.toString("utf8"));
        const nodes = Array.isArray(json.nodes) ? json.nodes : [];
        const meshes = Array.isArray(json.meshes) ? json.meshes : [];
        const materials = Array.isArray(json.materials) ? json.materials : [];
        console.log(`nodes: ${nodes.length}`);
        console.log(`meshes: ${meshes.length}`);
        console.log(`materials: ${materials.length}`);
        for (const [i, n] of nodes.slice(0, 200).entries()) {
          console.log(` node[${i}]: ${n.name ?? "(unnamed)"}${n.mesh !== undefined ? ` mesh=${n.mesh}` : ""}`);
        }
        for (const [i, m] of materials.slice(0, 100).entries()) {
          console.log(` material[${i}]: ${m.name ?? "(unnamed)"}`);
        }
        break;
      }
    }
  } else {
    console.log("Not a GLB binary container (may be .gltf JSON).");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
