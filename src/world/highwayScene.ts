import * as THREE from "three";
import { TUNING } from "../config/tuning";
import { Rng, hashSeed } from "../core/rng";
import { CollisionWorld } from "../physics/collision";
import {
  createAsphaltPatchTexture,
  createAsphaltRoughnessTexture,
  createBannerTexture,
  createGlowTexture,
  createGroundTexture,
  createGuardrailTextures,
  createLightPoolTexture,
  createRoadTextures,
  type TextureSet,
} from "../render/proceduralTextures";
import { HighwayPath, createRoadSample } from "./highwayPath";

const WORLD = TUNING.world;
const HW = WORLD.highway;

interface AcrossPoint {
  offset: number;
  y: number;
  u: number;
}

interface RibbonOptions {
  sStart: number;
  span: number;
  step: number;
  across: readonly AcrossPoint[];
  vPerMetre: number;
  uvSwap?: boolean;
}

function buildRibbonGeometry(path: HighwayPath, options: RibbonOptions): THREE.BufferGeometry {
  const segments = Math.max(1, Math.round(options.span / options.step));
  const rows = segments + 1;
  const cols = options.across.length;
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const indices: number[] = [];
  const sample = createRoadSample();

  for (let i = 0; i < rows; i++) {
    const localS = (i / segments) * options.span;
    path.sample(options.sStart + localS, sample);
    for (let j = 0; j < cols; j++) {
      const point = options.across[j]!;
      const vi = i * cols + j;
      positions[vi * 3] = sample.x + sample.leftX * point.offset;
      positions[vi * 3 + 1] = point.y;
      positions[vi * 3 + 2] = sample.z + sample.leftZ * point.offset;
      if (options.uvSwap) {
        uvs[vi * 2] = localS * options.vPerMetre;
        uvs[vi * 2 + 1] = point.u;
      } else {
        uvs[vi * 2] = point.u;
        uvs[vi * 2 + 1] = localS * options.vPerMetre;
      }
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function addMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  receiveShadow = false,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = receiveShadow;
  mesh.castShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  parent.add(mesh);
  return mesh;
}

function registerGroundTextures(set: TextureSet, list: THREE.Texture[]): void {
  list.push(set.map);
  if (set.roughnessMap) list.push(set.roughnessMap);
  if (set.normalMap) list.push(set.normalMap);
}

interface ChunkRecord {
  index: number;
  group: THREE.Group;
  segmentIndices: number[];
  geometries: THREE.BufferGeometry[];
}

export interface HighwaySceneBuild {
  readonly group: THREE.Group;
  readonly collision: CollisionWorld;
  readonly path: HighwayPath;
  update(playerX: number, playerZ: number, playerS: number): void;
  getStartPose(lateralOffset?: number): { x: number; z: number; heading: number };
  shiftOrigin(dx: number, dz: number): void;
  dispose(): void;
}

export function buildHighwayScene(path: HighwayPath): HighwaySceneBuild {
  const group = new THREE.Group();
  group.name = "MidnightHighway";
  const collision = new CollisionWorld(4096);
  const anisotropy = TUNING.render.anisotropy;
  const disposableTextures: THREE.Texture[] = [];
  const disposableMaterials: THREE.Material[] = [];

  const roadTex = createRoadTextures(anisotropy);
  const grassTex = createGroundTexture("grass", anisotropy);
  const gravelTex = createGroundTexture("gravel", anisotropy);
  const concreteTex = createGroundTexture("concrete", anisotropy);
  const railTex = createGuardrailTextures(anisotropy);
  const asphaltMap = createAsphaltPatchTexture(anisotropy);
  const asphaltRough = createAsphaltRoughnessTexture(anisotropy);
  const glowTex = createGlowTexture();
  const poolTex = createLightPoolTexture();
  const bannerTex = createBannerTexture();
  for (const set of [roadTex, grassTex, gravelTex, concreteTex, railTex]) registerGroundTextures(set, disposableTextures);
  disposableTextures.push(asphaltMap, asphaltRough, glowTex, poolTex, bannerTex);

  const mat = <T extends THREE.Material>(material: T): T => {
    disposableMaterials.push(material);
    return material;
  };

  const roadMaterial = mat(
    new THREE.MeshStandardMaterial({
      map: roadTex.map,
      roughnessMap: roadTex.roughnessMap ?? null,
      normalMap: roadTex.normalMap ?? null,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.75,
    }),
  );
  // Upgrade road with verified CC0 Poly Haven asphalt PBR when available.
  {
    const tl = new THREE.TextureLoader();
    const base = "/assets/textures/asphalt_04/";
    const applyRepeat = (t: THREE.Texture): void => {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = anisotropy;
      t.repeat.copy(roadTex.map.repeat);
    };
    tl.load(`${base}asphalt_04_diff_1k.jpg`, (t) => {
      applyRepeat(t);
      t.colorSpace = THREE.SRGBColorSpace;
      roadMaterial.map = t;
      roadMaterial.needsUpdate = true;
      disposableTextures.push(t);
    });
    tl.load(`${base}asphalt_04_nor_gl_1k.jpg`, (t) => {
      applyRepeat(t);
      t.colorSpace = THREE.NoColorSpace;
      roadMaterial.normalMap = t;
      roadMaterial.normalScale.set(0.7, 0.7);
      roadMaterial.needsUpdate = true;
      disposableTextures.push(t);
    });
    tl.load(`${base}asphalt_04_arm_1k.jpg`, (t) => {
      applyRepeat(t);
      t.colorSpace = THREE.NoColorSpace;
      roadMaterial.aoMap = t;
      roadMaterial.roughnessMap = t;
      roadMaterial.metalnessMap = t;
      roadMaterial.roughness = 1.0;
      roadMaterial.metalness = 1.0;
      roadMaterial.aoMapIntensity = 0.9;
      roadMaterial.needsUpdate = true;
      disposableTextures.push(t);
    });
  }
  const grassMaterial = mat(
    new THREE.MeshStandardMaterial({
      map: grassTex.map,
      roughnessMap: grassTex.roughnessMap ?? null,
      normalMap: grassTex.normalMap ?? null,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 1.0,
      metalness: 0.0,
      color: 0xb8c2b2,
      envMapIntensity: 0.35,
    }),
  );
  const gravelMaterial = mat(
    new THREE.MeshStandardMaterial({
      map: gravelTex.map,
      roughnessMap: gravelTex.roughnessMap ?? null,
      normalMap: gravelTex.normalMap ?? null,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.5,
    }),
  );
  const railMaterial = mat(
    new THREE.MeshStandardMaterial({
      map: railTex.map,
      roughnessMap: railTex.roughnessMap ?? null,
      normalMap: railTex.normalMap ?? null,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 1.0,
      metalness: 0.72,
      side: THREE.DoubleSide,
      envMapIntensity: 1.1,
    }),
  );
  const darkMetalMaterial = mat(
    new THREE.MeshStandardMaterial({
      map: asphaltMap,
      roughnessMap: asphaltRough,
      roughness: 0.85,
      metalness: 0.65,
      color: 0x6d7386,
      envMapIntensity: 1.0,
    }),
  );
  const concreteMaterial = mat(
    new THREE.MeshStandardMaterial({
      map: concreteTex.map,
      roughnessMap: concreteTex.roughnessMap ?? null,
      normalMap: concreteTex.normalMap ?? null,
      roughness: 0.95,
      metalness: 0.03,
      color: 0x8c8a8e,
      envMapIntensity: 0.45,
    }),
  );
  const tunnelMaterial = mat(
    new THREE.MeshStandardMaterial({
      map: concreteTex.map,
      roughnessMap: concreteTex.roughnessMap ?? null,
      normalMap: concreteTex.normalMap ?? null,
      roughness: 0.98,
      metalness: 0.04,
      color: 0x64636d,
      side: THREE.DoubleSide,
      envMapIntensity: 0.2,
    }),
  );

  const laneW = HW.laneWidth;
  const lanes = HW.lanesPerDirection;
  const half = HW.medianHalfWidth + laneW * lanes + HW.shoulderWidth;
  const outerEdge = half;
  const innerEdge = HW.medianHalfWidth;
  const roadTotalWidth = half * 2;

  const roadAcross: AcrossPoint[] = [];
  for (let i = 0; i <= 16; i++) {
    const offset = -half + (i / 16) * roadTotalWidth;
    roadAcross.push({ offset, y: 0, u: (offset + half) / roadTotalWidth });
  }

  const chunkLength = HW.chunkLength;
  const chunks = new Map<number, ChunkRecord>();
  let originX = 0;
  let originZ = 0;

  function addRibbon(parent: THREE.Group, geometries: THREE.BufferGeometry[], options: RibbonOptions, material: THREE.Material, receiveShadow = true): THREE.Mesh {
    const geometry = buildRibbonGeometry(path, options);
    geometries.push(geometry);
    return addMesh(parent, geometry, material, receiveShadow);
  }

  function addBarrierPolyline(points: Array<[number, number]>): number[] {
    const indices: number[] = [];
    if (points.length < 2) return indices;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      indices.push(collision.addSegment(a[0] - originX, a[1] - originZ, b[0] - originX, b[1] - originZ));
    }
    return indices;
  }

  function disposeChunk(record: ChunkRecord): void {
    group.remove(record.group);
    for (const geometry of record.geometries) geometry.dispose();
    for (const idx of record.segmentIndices) collision.invalidateSegment(idx);
  }

  function buildChunk(index: number): ChunkRecord {
    const sStart = index * chunkLength;
    const geometries: THREE.BufferGeometry[] = [];
    const segmentIndices: number[] = [];
    const chunkGroup = new THREE.Group();
    chunkGroup.name = `HighwayChunk_${index}`;
    chunkGroup.position.set(-originX, 0, -originZ);

    const roadMesh = addRibbon(chunkGroup, geometries, { sStart, span: chunkLength, step: WORLD.roadStep, across: roadAcross, vPerMetre: 1 / WORLD.roadTileLength }, roadMaterial, true);
    roadMesh.geometry.setAttribute("uv2", (roadMesh.geometry.getAttribute("uv") as THREE.BufferAttribute).clone());

    // Outer shoulder gravel.
    for (const side of [-1, 1]) {
      const inner = side * (outerEdge - HW.shoulderWidth);
      const outer = side * outerEdge;
      const across: AcrossPoint[] = side > 0
        ? [{ offset: inner, y: -0.01, u: 0 }, { offset: outer, y: -0.04, u: 1 }]
        : [{ offset: outer, y: -0.04, u: 0 }, { offset: inner, y: -0.01, u: 1 }];
      addRibbon(chunkGroup, geometries, { sStart, span: chunkLength, step: WORLD.roadStep, across, vPerMetre: 1 / 2.5 }, gravelMaterial, true);
    }

    // Median.
    const medianAcross: AcrossPoint[] = [
      { offset: -innerEdge, y: 0.02, u: 0 },
      { offset: -innerEdge * 0.25, y: 0.08, u: 0.4 },
      { offset: 0, y: 0.1, u: 0.5 },
      { offset: innerEdge * 0.25, y: 0.08, u: 0.6 },
      { offset: innerEdge, y: 0.02, u: 1 },
    ];
    addRibbon(chunkGroup, geometries, { sStart, span: chunkLength, step: WORLD.roadStep, across: medianAcross, vPerMetre: 1 / 3.5 }, concreteMaterial, true);

    // Grass strips beyond shoulders.
    for (const side of [-1, 1]) {
      const inner = side * outerEdge;
      const outer = side * (outerEdge + 18);
      const across: AcrossPoint[] = side > 0
        ? [{ offset: inner, y: -0.05, u: 0 }, { offset: outer, y: -0.18, u: 1 }]
        : [{ offset: outer, y: -0.18, u: 0 }, { offset: inner, y: -0.05, u: 1 }];
      addRibbon(chunkGroup, geometries, { sStart, span: chunkLength, step: WORLD.roadStep, across, vPerMetre: 1 / 8 }, grassMaterial, true);
    }

    const sample = createRoadSample();
    const collStep = HW.colliderStep;
    const collCount = Math.max(2, Math.round(chunkLength / collStep));
    const makePolyline = (offset: number): Array<[number, number]> => {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= collCount; i++) {
        const s = sStart + (i / collCount) * chunkLength;
        path.sample(s, sample);
        pts.push([sample.x + sample.leftX * offset, sample.z + sample.leftZ * offset]);
      }
      return pts;
    };

    // Outer guardrails (visual + collision).
    for (const side of [-1, 1]) {
      const railOffset = side * (outerEdge - HW.barrierInset);
      const wallAcross: AcrossPoint[] = [
        { offset: railOffset, y: 0.26, u: 0.0 },
        { offset: railOffset + side * 0.07, y: 0.66, u: 0.5 },
        { offset: railOffset, y: 1.08, u: 1.0 },
      ];
      addRibbon(chunkGroup, geometries, { sStart, span: chunkLength, step: WORLD.roadStep, across: wallAcross, vPerMetre: 1 / 4, uvSwap: true }, railMaterial, true);
      segmentIndices.push(...addBarrierPolyline(makePolyline(railOffset)));
    }

    // Median barriers.
    for (const side of [-1, 1]) {
      const railOffset = side * (innerEdge - 0.15);
      const wallAcross: AcrossPoint[] = [
        { offset: railOffset, y: 0.02, u: 0.0 },
        { offset: railOffset, y: 0.62, u: 0.7 },
        { offset: railOffset + side * 0.05, y: 0.72, u: 1.0 },
      ];
      addRibbon(chunkGroup, geometries, { sStart, span: chunkLength, step: WORLD.roadStep, across: wallAcross, vPerMetre: 1 / 3, uvSwap: true }, concreteMaterial, true);
      segmentIndices.push(...addBarrierPolyline(makePolyline(railOffset)));
    }

    // Streetlights + pools.
    const lightEvery = HW.lightSpacing;
    const firstLight = Math.ceil(sStart / lightEvery) * lightEvery;
    const lightPositions: number[] = [];
    for (let s = firstLight; s < sStart + chunkLength; s += lightEvery) {
      path.sample(s, sample);
      const side = (Math.round(s / lightEvery) % 2 === 0) ? 1 : -1;
      const poleBase = side * (outerEdge + 0.8);
      const armLen = 3.0;
      const poleH = 8.6;

      const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, poleH, 8);
      geometries.push(poleGeo);
      const pole = new THREE.Mesh(poleGeo, darkMetalMaterial);
      pole.position.set(sample.x + sample.leftX * poleBase, poleH * 0.5, sample.z + sample.leftZ * poleBase);
      pole.rotation.y = sample.heading;
      pole.updateMatrix();
      pole.matrixAutoUpdate = false;
      chunkGroup.add(pole);

      const armGeo = new THREE.CylinderGeometry(0.06, 0.07, armLen, 8);
      geometries.push(armGeo);
      const arm = new THREE.Mesh(armGeo, darkMetalMaterial);
      const armCenter = side * (outerEdge + 0.8 - armLen * 0.5);
      arm.position.set(sample.x + sample.leftX * armCenter, poleH - 0.12, sample.z + sample.leftZ * armCenter);
      arm.rotation.set(0, sample.heading, side * (Math.PI / 2));
      arm.updateMatrix();
      arm.matrixAutoUpdate = false;
      chunkGroup.add(arm);

      const headGeo = new THREE.SphereGeometry(0.24, 10, 8);
      geometries.push(headGeo);
      const headMat = mat(new THREE.MeshStandardMaterial({ color: 0xffe0b5, emissive: new THREE.Color(0xffc68a), emissiveIntensity: 3.2, roughness: 0.35, metalness: 0.1 }));
      const head = new THREE.Mesh(headGeo, headMat);
      const headOff = side * (outerEdge + 0.8 - armLen);
      head.position.set(sample.x + sample.leftX * headOff, poleH - 0.28, sample.z + sample.leftZ * headOff);
      head.scale.set(1.4, 0.4, 0.7);
      head.rotation.y = sample.heading;
      head.updateMatrix();
      head.matrixAutoUpdate = false;
      chunkGroup.add(head);
      lightPositions.push(head.position.x, poleH - 0.4, head.position.z);

      const poolGeo = new THREE.PlaneGeometry(15, 24);
      poolGeo.rotateX(-Math.PI / 2);
      geometries.push(poolGeo);
      const poolMat = mat(new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, toneMapped: false }));
      const pool = new THREE.Mesh(poolGeo, poolMat);
      const poolOff = side * (outerEdge - 5.5);
      pool.position.set(sample.x + sample.leftX * poolOff, 0.03, sample.z + sample.leftZ * poolOff);
      pool.rotation.y = sample.heading;
      pool.updateMatrix();
      pool.matrixAutoUpdate = false;
      pool.renderOrder = 2;
      chunkGroup.add(pool);
    }
    if (lightPositions.length > 0) {
      const glowGeometry = new THREE.BufferGeometry();
      geometries.push(glowGeometry);
      glowGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(lightPositions), 3));
      const glowMaterial = mat(new THREE.PointsMaterial({ map: glowTex, color: 0xffc38a, size: 2.3, sizeAttenuation: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      const points = new THREE.Points(glowGeometry, glowMaterial);
      points.frustumCulled = false;
      chunkGroup.add(points);
    }

    // Gantries.
    const gantryEvery = HW.gantrySpacing;
    const firstGantry = Math.ceil((sStart + 1) / gantryEvery) * gantryEvery;
    for (let s = firstGantry; s < sStart + chunkLength; s += gantryEvery) {
      buildGantry(chunkGroup, geometries, path, s, outerEdge, darkMetalMaterial, concreteMaterial, bannerTex);
    }

    // Overpasses.
    const overEvery = HW.overpassSpacing;
    const firstOver = Math.ceil((sStart + 1) / overEvery) * overEvery;
    for (let s = firstOver; s < sStart + chunkLength; s += overEvery) {
      buildOverpass(chunkGroup, geometries, path, s, outerEdge, darkMetalMaterial, concreteMaterial);
    }

    // Tunnels.
    buildTunnelIfNeeded(chunkGroup, geometries, path, sStart, chunkLength, outerEdge, tunnelMaterial);

    // Scenery.
    buildChunkScenery(chunkGroup, geometries, path, index, sStart, chunkLength, outerEdge);

    group.add(chunkGroup);
    return { index, group: chunkGroup, segmentIndices, geometries };
  }

  function buildGantry(parent: THREE.Group, geometries: THREE.BufferGeometry[], p: HighwayPath, s: number, outer: number, metal: THREE.Material, concrete: THREE.Material, banner: THREE.Texture): void {
    const sample = p.sample(s, createRoadSample());
    const g = new THREE.Group();
    g.position.set(sample.x, 0, sample.z);
    g.rotation.y = sample.heading;
    const columnX = outer + 1.2;
    const colGeo = new THREE.CylinderGeometry(0.28, 0.34, 7.6, 12);
    const plinthGeo = new THREE.CylinderGeometry(0.58, 0.7, 0.8, 12);
    geometries.push(colGeo, plinthGeo);
    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(colGeo, metal);
      col.position.set(side * columnX, 4.2, 0);
      col.updateMatrix(); col.matrixAutoUpdate = false; g.add(col);
      const pl = new THREE.Mesh(plinthGeo, concrete);
      pl.position.set(side * columnX, 0.4, 0);
      pl.updateMatrix(); pl.matrixAutoUpdate = false; g.add(pl);
    }
    const beamSpan = columnX * 2 + 1.2;
    const beamGeo = new THREE.CylinderGeometry(0.16, 0.16, beamSpan, 12);
    geometries.push(beamGeo);
    for (const y of [6.1, 7.8]) {
      const beam = new THREE.Mesh(beamGeo, metal);
      beam.rotation.z = Math.PI / 2;
      beam.position.set(0, y, 0);
      beam.updateMatrix(); beam.matrixAutoUpdate = false; g.add(beam);
    }
    const bannerGeo = new THREE.PlaneGeometry(12, 2.0);
    geometries.push(bannerGeo);
    const bannerMat = mat(new THREE.MeshStandardMaterial({ map: banner, emissiveMap: banner, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.7, roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide }));
    const b = new THREE.Mesh(bannerGeo, bannerMat);
    b.position.set(0, 6.95, -0.24);
    b.rotation.y = Math.PI;
    b.updateMatrix(); b.matrixAutoUpdate = false; g.add(b);
    g.updateMatrix(); g.matrixAutoUpdate = false;
    parent.add(g);
  }

  function buildOverpass(parent: THREE.Group, geometries: THREE.BufferGeometry[], p: HighwayPath, s: number, outer: number, metal: THREE.Material, concrete: THREE.Material): void {
    const sample = p.sample(s, createRoadSample());
    const g = new THREE.Group();
    g.position.set(sample.x, 0, sample.z);
    g.rotation.y = sample.heading;
    const span = outer * 2 + 6;
    // Deck: a row of thick planks (cylinders scaled flat) to avoid box geometry.
    const plankGeo = new THREE.CylinderGeometry(0.55, 0.55, span, 8);
    geometries.push(plankGeo);
    for (let i = 0; i < 5; i++) {
      const zOff = -4 + i * 2;
      const plank = new THREE.Mesh(plankGeo, concrete);
      plank.rotation.z = Math.PI / 2;
      plank.position.set(0, 7.0, zOff);
      plank.scale.set(1.2, 1, 8.5);
      plank.updateMatrix(); plank.matrixAutoUpdate = false; g.add(plank);
    }
    // Pillars.
    const pillarGeo = new THREE.CylinderGeometry(0.7, 0.9, 7.0, 12);
    geometries.push(pillarGeo);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, concrete);
      pillar.position.set(side * (outer + 2.2), 3.5, 0);
      pillar.updateMatrix(); pillar.matrixAutoUpdate = false; g.add(pillar);
    }
    // Side rails.
    const railGeo = new THREE.CylinderGeometry(0.12, 0.12, span, 8);
    geometries.push(railGeo);
    for (const zOff of [-5.0, 5.0]) {
      const rail = new THREE.Mesh(railGeo, metal);
      rail.rotation.z = Math.PI / 2;
      rail.position.set(0, 7.9, zOff);
      rail.updateMatrix(); rail.matrixAutoUpdate = false; g.add(rail);
    }
    g.updateMatrix(); g.matrixAutoUpdate = false;
    parent.add(g);
  }

  function buildTunnelIfNeeded(parent: THREE.Group, geometries: THREE.BufferGeometry[], p: HighwayPath, sStart: number, span: number, outer: number, material: THREE.Material): void {
    const every = HW.tunnelSpacing;
    const tLen = HW.tunnelLength;
    const first = Math.floor((sStart - tLen) / every) * every;
    for (let center = first; center < sStart + span + tLen; center += every) {
      if (center < every) continue;
      const tStart = center - tLen * 0.5;
      const tEnd = center + tLen * 0.5;
      const from = Math.max(sStart, tStart);
      const to = Math.min(sStart + span, tEnd);
      if (to <= from) continue;
      const w = outer + 1.8;
      const h = 7.2;
      const ceilAcross: AcrossPoint[] = [
        { offset: -w, y: h, u: 0 },
        { offset: 0, y: h + 0.4, u: 0.5 },
        { offset: w, y: h, u: 1 },
      ];
      addRibbon(parent, geometries, { sStart: from, span: to - from, step: WORLD.roadStep, across: ceilAcross, vPerMetre: 1 / 6 }, material, false);
      for (const side of [-1, 1]) {
        const wallAcross: AcrossPoint[] = [
          { offset: side * w, y: 0.0, u: 0 },
          { offset: side * w, y: h, u: 1 },
        ];
        addRibbon(parent, geometries, { sStart: from, span: to - from, step: WORLD.roadStep, across: wallAcross, vPerMetre: 1 / 6, uvSwap: true }, material, false);
      }
      const sample = createRoadSample();
      const firstLight = Math.ceil(from / 18) * 18;
      for (let s = firstLight; s < to; s += 18) {
        p.sample(s, sample);
        const lightGeo = new THREE.SphereGeometry(0.18, 8, 6);
        geometries.push(lightGeo);
        const lm = mat(new THREE.MeshBasicMaterial({ color: 0xffe8c8, toneMapped: false }));
        const lmesh = new THREE.Mesh(lightGeo, lm);
        lmesh.position.set(sample.x, h - 0.3, sample.z);
        lmesh.updateMatrix(); lmesh.matrixAutoUpdate = false; parent.add(lmesh);
      }
    }
  }

  function buildChunkScenery(parent: THREE.Group, geometries: THREE.BufferGeometry[], p: HighwayPath, index: number, sStart: number, span: number, outer: number): void {
    const rng = new Rng(hashSeed(`highway-scenery:${p.seed}:${index}`));
    const sample = createRoadSample();
    const treeGeo = new THREE.IcosahedronGeometry(1, 1);
    const trunkGeo = new THREE.CylinderGeometry(0.1, 0.17, 1, 7);
    geometries.push(treeGeo, trunkGeo);
    const treeMat = mat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.25 }));
    const trunkMat = mat(new THREE.MeshStandardMaterial({ color: 0x4a352c, roughness: 0.95, metalness: 0.0 }));
    const count = 28;
    const canopy = new THREE.InstancedMesh(treeGeo, treeMat, count);
    const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let placed = 0;
    for (let i = 0; i < count; i++) {
      const s = sStart + rng.next() * span;
      p.sample(s, sample);
      const side = rng.next() < 0.5 ? -1 : 1;
      const dist = outer + 6 + rng.next() * 55;
      const x = sample.x + sample.leftX * side * dist;
      const z = sample.z + sample.leftZ * side * dist;
      const scale = rng.range(2.0, 4.5);
      const height = rng.range(3.2, 7.0);
      dummy.position.set(x, height * 0.65 - 0.07, z);
      dummy.rotation.set(rng.range(-0.15, 0.15), rng.range(0, Math.PI * 2), rng.range(-0.15, 0.15));
      dummy.scale.set(scale, height * 0.4, scale * rng.range(0.85, 1.1));
      dummy.updateMatrix();
      canopy.setMatrixAt(placed, dummy.matrix);
      const tint = rng.range(0.55, 1.0);
      color.setRGB(0.18 * tint, 0.28 * tint, 0.15 * tint);
      canopy.setColorAt(placed, color);
      const th = height * 0.55;
      dummy.position.set(x, th * 0.5 - 0.07, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(scale * 0.7, th, scale * 0.7);
      dummy.updateMatrix();
      trunk.setMatrixAt(placed, dummy.matrix);
      placed++;
    }
    canopy.count = placed;
    trunk.count = placed;
    canopy.instanceMatrix.needsUpdate = true;
    trunk.instanceMatrix.needsUpdate = true;
    if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
    parent.add(trunk, canopy);
  }

  function syncChunks(playerS: number): void {
    const center = Math.floor(playerS / chunkLength);
    const min = Math.max(0, center - HW.activeChunksBehind);
    const max = center + HW.activeChunksAhead;
    let changed = false;
    for (const [index, record] of chunks) {
      if (index < min || index > max) {
        disposeChunk(record);
        chunks.delete(index);
        changed = true;
      }
    }
    for (let i = min; i <= max; i++) {
      if (!chunks.has(i)) {
        chunks.set(i, buildChunk(i));
        changed = true;
      }
    }
    if (changed) collision.build();
  }

  // Distant skyline ring (simple towers/mounds) - recentered with the ground.
  const skylineGroup = new THREE.Group();
  skylineGroup.name = "Skyline";
  skylineGroup.matrixAutoUpdate = false;
  const skylineMat = mat(new THREE.MeshStandardMaterial({ color: 0x3f3a52, roughness: 0.95, metalness: 0.05, envMapIntensity: 0.15 }));
  const skylineGlowMat = mat(new THREE.MeshBasicMaterial({ color: 0xff9a5a, transparent: true, opacity: 0.12, toneMapped: false }));
  const towerGeo = new THREE.CylinderGeometry(0.7, 1, 1, 7);
  const capGeo = new THREE.SphereGeometry(1, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const rngSky = new Rng(hashSeed(`highway-skyline:${path.seed}`));
  for (let i = 0; i < 70; i++) {
    const angle = (i / 70) * Math.PI * 2 + rngSky.range(-0.04, 0.04);
    const radius = rngSky.range(900, 1700);
    const w = rngSky.range(18, 55);
    const h = rngSky.range(20, 90);
    const tower = new THREE.Mesh(towerGeo, skylineMat);
    tower.position.set(Math.cos(angle) * radius, h * 0.5 - 10, Math.sin(angle) * radius);
    tower.scale.set(w, h, w);
    tower.rotation.y = rngSky.range(0, Math.PI);
    tower.updateMatrix(); tower.matrixAutoUpdate = false;
    skylineGroup.add(tower);
    if (i % 4 === 0) {
      const cap = new THREE.Mesh(capGeo, skylineGlowMat);
      cap.position.set(tower.position.x, h - 10, tower.position.z);
      cap.scale.set(w * 0.6, h * 0.15, w * 0.6);
      cap.updateMatrix(); cap.matrixAutoUpdate = false;
      skylineGroup.add(cap);
    }
  }
  group.add(skylineGroup);

  syncChunks(HW.startS);

  const groundGeo = new THREE.CircleGeometry(2200, 80);
  groundGeo.rotateX(-Math.PI / 2);
  const gUv = groundGeo.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < gUv.count; i++) gUv.setXY(i, gUv.getX(i) * 180, gUv.getY(i) * 180);
  gUv.needsUpdate = true;
  const ground = new THREE.Mesh(groundGeo, grassMaterial);
  ground.position.y = -0.28;
  ground.receiveShadow = true;
  ground.matrixAutoUpdate = false;
  ground.updateMatrix();
  group.add(ground);

  function update(playerX: number, playerZ: number, playerS: number): void {
    syncChunks(playerS);
    ground.position.x = playerX;
    ground.position.z = playerZ;
    ground.updateMatrix();
    skylineGroup.position.x = playerX;
    skylineGroup.position.z = playerZ;
    skylineGroup.updateMatrix();
  }

  function shiftOrigin(dx: number, dz: number): void {
    // dx,dz are the delta subtracted from world objects (i.e. world moves by -dx,-dz).
    originX += dx;
    originZ += dz;
    for (const record of chunks.values()) {
      record.group.position.x -= dx;
      record.group.position.z -= dz;
      record.group.updateMatrix();
    }
    ground.position.x -= dx;
    ground.position.z -= dz;
    ground.updateMatrix();
    skylineGroup.position.x -= dx;
    skylineGroup.position.z -= dz;
    skylineGroup.updateMatrix();
    collision.shift(-dx, -dz);
  }

  function getStartPose(lateralOffset = path.forwardLaneOffset(HW.startLane)): { x: number; z: number; heading: number } {
    const pose = { x: 0, z: 0, heading: 0 };
    path.pointAt(HW.startS, lateralOffset, pose);
    pose.x -= originX;
    pose.z -= originZ;
    return pose;
  }

  return {
    group,
    collision,
    path,
    update,
    getStartPose,
    shiftOrigin,
    dispose() {
      for (const record of chunks.values()) disposeChunk(record);
      chunks.clear();
      groundGeo.dispose();
      for (const material of disposableMaterials) material.dispose();
      for (const texture of disposableTextures) texture.dispose();
      collision.clear();
    },
  };
}
