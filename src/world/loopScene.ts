import * as THREE from "three";
import { TUNING } from "../config/tuning";
import { Rng, hashSeed } from "../core/rng";
import { CollisionWorld } from "../physics/collision";
import {
  createAsphaltPatchTexture,
  createAsphaltRoughnessTexture,
  createBannerTexture,
  createCheckerTexture,
  createGlowTexture,
  createGroundTexture,
  createGuardrailTextures,
  createLightPoolTexture,
  createRoadTextures,
  type TextureSet,
} from "../render/proceduralTextures";
import { MeridianLoop, createLoopSample } from "./testLoop";

const WORLD = TUNING.world;
const LOOP = WORLD.testLoop;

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
  /** When true, texture U runs along the path (s * vPerMetre) and V across. */
  uvSwap?: boolean;
}

function buildRibbonGeometry(path: MeridianLoop, options: RibbonOptions): THREE.BufferGeometry {
  const segments = Math.max(1, Math.round(options.span / options.step));
  const rows = segments + 1;
  const cols = options.across.length;
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const indices: number[] = [];
  const sample = createLoopSample();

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
  castShadow = false,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = receiveShadow;
  mesh.castShadow = castShadow;
  mesh.matrixAutoUpdate = false;
  parent.add(mesh);
  return mesh;
}

export interface LoopSceneBuild {
  readonly group: THREE.Group;
  readonly collision: CollisionWorld;
  readonly path: MeridianLoop;
  /** Sample a reset pose on a lane centre at the loop start. */
  getStartPose(lateralOffset?: number): { x: number; z: number; heading: number };
  dispose(): void;
}

/** Builds the textured Meridian Proving Loop and its static barrier colliders. */
export function buildLoopScene(path: MeridianLoop): LoopSceneBuild {
  const group = new THREE.Group();
  group.name = "MeridianProvingLoop";
  const collision = new CollisionWorld(16);
  const anisotropy = TUNING.render.anisotropy;
  const disposableTextures: THREE.Texture[] = [];
  const disposableMaterials: THREE.Material[] = [];
  const disposableGeometries: THREE.BufferGeometry[] = [];

  const registerMaterial = <T extends THREE.Material>(material: T): T => {
    disposableMaterials.push(material);
    return material;
  };
  const registerGeometry = <T extends THREE.BufferGeometry>(geometry: T): T => {
    disposableGeometries.push(geometry);
    return geometry;
  };

  // ---------------------------------------------------------------- Textures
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
  const checkerTex = createCheckerTexture();
  for (const set of [roadTex, grassTex, gravelTex, concreteTex, railTex]) {
    registerGroundTextures(set, disposableTextures);
  }
  disposableTextures.push(asphaltMap, asphaltRough, glowTex, poolTex, bannerTex, checkerTex);

  // ------------------------------------------------------------- Materials
  const roadMaterial = registerMaterial(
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

  const grassMaterial = registerMaterial(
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

  const gravelMaterial = registerMaterial(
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

  const railMaterial = registerMaterial(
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

  const darkMetalMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      map: asphaltMap,
      roughnessMap: asphaltRough,
      roughness: 0.85,
      metalness: 0.65,
      color: 0x6d7386,
      envMapIntensity: 1.0,
    }),
  );

  const paintlessConcreteMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      map: concreteTex.map,
      roughnessMap: concreteTex.roughnessMap ?? null,
      roughness: 0.95,
      metalness: 0.05,
      color: 0x7c7a80,
    }),
  );

  // ------------------------------------------------------------- Road ribbon
  const halfRoad = WORLD.roadHalfWidth;
  const roadAcross: AcrossPoint[] = [-halfRoad, -7.2, -3.6, 0, 3.6, 7.2, halfRoad].map((offset) => ({
    offset,
    y: 0,
    u: (offset + halfRoad) / (halfRoad * 2),
  }));
  const roadGeometry = registerGeometry(
    buildRibbonGeometry(path, {
      sStart: 0,
      span: path.length,
      step: 4,
      across: roadAcross,
      vPerMetre: 1 / WORLD.roadTileLength,
    }),
  );
  roadGeometry.setAttribute("uv2", (roadGeometry.getAttribute("uv") as THREE.BufferAttribute).clone());
  addMesh(group, roadGeometry, roadMaterial, true, false);

  // ----------------------------------------------------------- Gravel strips
  const gravelInner = WORLD.roadHalfWidth;
  const gravelOuter = gravelInner + WORLD.gravelWidth;
  for (const side of [-1, 1]) {
    const across: AcrossPoint[] =
      side > 0
        ? [
            { offset: gravelInner, y: -0.008, u: gravelInner / 2.5 },
            { offset: gravelOuter, y: -0.035, u: gravelOuter / 2.5 },
          ]
        : [
            { offset: -gravelOuter, y: -0.035, u: -gravelOuter / 2.5 },
            { offset: -gravelInner, y: -0.008, u: -gravelInner / 2.5 },
          ];
    const geometry = registerGeometry(
      buildRibbonGeometry(path, {
        sStart: 0,
        span: path.length,
        step: 4,
        across,
        vPerMetre: 1 / 2.5,
      }),
    );
    addMesh(group, geometry, gravelMaterial, true, false);
  }

  // ------------------------------------------------------------ Grass field
  const groundGeometry = registerGeometry(new THREE.CircleGeometry(LOOP.groundRadius, 96));
  groundGeometry.rotateX(-Math.PI / 2);
  const groundUv = groundGeometry.getAttribute("uv") as THREE.BufferAttribute;
  const groundTiles = (LOOP.groundRadius * 2) / 22;
  for (let i = 0; i < groundUv.count; i++) {
    groundUv.setXY(i, groundUv.getX(i) * groundTiles, groundUv.getY(i) * groundTiles);
  }
  groundUv.needsUpdate = true;
  const groundMesh = addMesh(group, groundGeometry, grassMaterial, true, false);
  groundMesh.position.y = -0.07;
  groundMesh.updateMatrix();

  // Dark infield patch to add depth variation.
  const infieldMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      map: grassTex.map,
      roughnessMap: grassTex.roughnessMap ?? null,
      normalMap: grassTex.normalMap ?? null,
      roughness: 1.0,
      color: 0x7d8f7a,
      envMapIntensity: 0.3,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
  );
  const infieldGeometry = registerGeometry(new THREE.CircleGeometry(700, 64));
  infieldGeometry.rotateX(-Math.PI / 2);
  const infUv = infieldGeometry.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < infUv.count; i++) infUv.setXY(i, infUv.getX(i) * 70, infUv.getY(i) * 70);
  infUv.needsUpdate = true;
  const infield = addMesh(group, infieldGeometry, infieldMaterial, false, false);
  infield.position.set(0, -0.06, 0);
  infield.scale.set(1, 1, 2.05);
  infield.updateMatrix();

  // ----------------------------------------------------------- Guardrails
  const railOffset = WORLD.visualRailOffset;
  const postCount = Math.round(path.length / 4);
  const postGeometry = registerGeometry(new THREE.CylinderGeometry(0.055, 0.07, 0.74, 8));
  const postMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      map: asphaltMap,
      roughness: 0.55,
      metalness: 0.7,
      color: 0x8a92a6,
      envMapIntensity: 1.0,
    }),
  );
  const postMesh = new THREE.InstancedMesh(postGeometry, postMaterial, postCount * 2);
  postMesh.castShadow = false;
  postMesh.receiveShadow = false;
  postMesh.name = "GuardrailPosts";
  const dummy = new THREE.Object3D();
  const sample = createLoopSample();
  let postIndex = 0;
  for (const side of [-1, 1]) {
    const wallAcross: AcrossPoint[] = [
      { offset: side * railOffset, y: 0.26, u: 0.0 },
      { offset: side * (railOffset + 0.07), y: 0.66, u: 0.5 },
      { offset: side * railOffset, y: 1.08, u: 1.0 },
    ];
    const wallGeometry = registerGeometry(
      buildRibbonGeometry(path, {
        sStart: 0,
        span: path.length,
        step: 4,
        across: wallAcross,
        vPerMetre: 1 / 4,
        uvSwap: true,
      }),
    );
    addMesh(group, wallGeometry, railMaterial, true, false);

    // Low concrete kerb under the steel rail.
    const kerbAcross: AcrossPoint[] = [
      { offset: side * (railOffset - 0.02), y: 0.04, u: 0.0 },
      { offset: side * (railOffset - 0.02), y: 0.3, u: 1.0 },
    ];
    const kerbGeometry = registerGeometry(
      buildRibbonGeometry(path, {
        sStart: 0,
        span: path.length,
        step: 4,
        across: kerbAcross,
        vPerMetre: 1 / 2.5,
        uvSwap: true,
      }),
    );
    const kerbMaterial = registerMaterial(
      new THREE.MeshStandardMaterial({
        map: concreteTex.map,
        roughnessMap: concreteTex.roughnessMap ?? null,
        normalMap: concreteTex.normalMap ?? null,
        roughness: 0.95,
        metalness: 0.03,
        color: 0x8c8a8e,
        side: THREE.DoubleSide,
      }),
    );
    addMesh(group, kerbGeometry, kerbMaterial, true, false);

    // Instanced posts (every 4 m per side) and collision segments at barrier offset.
    const collisionPoints: [number, number][] = [];
    const collisionCount = Math.round(path.length / 8);
    for (let k = 0; k < collisionCount; k++) {
      path.sample((k * path.length) / collisionCount, sample);
      collisionPoints.push([
        sample.x + sample.leftX * side * WORLD.barrierOffset,
        sample.z + sample.leftZ * side * WORLD.barrierOffset,
      ]);
    }
    collision.addPolyline(collisionPoints, true);

    for (let k = 0; k < postCount; k++) {
      path.sample((k * path.length) / postCount + 1.5, sample);
      dummy.position.set(
        sample.x + sample.leftX * side * (railOffset + 0.12),
        0.37,
        sample.z + sample.leftZ * side * (railOffset + 0.12),
      );
      dummy.rotation.set(0, sample.heading, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postMesh.setMatrixAt(postIndex++, dummy.matrix);
    }
  }
  postMesh.instanceMatrix.needsUpdate = true;
  postMesh.computeBoundingSphere();
  group.add(postMesh);

  // ---------------------------------------------------------- Start banner line
  const startS = LOOP.startS;
  const startLineS = startS + 22;
  const checkerAcross: AcrossPoint[] = [
    { offset: -7.3, y: 0.016, u: 0 },
    { offset: 7.3, y: 0.016, u: 1 },
  ];
  const checkerGeometry = registerGeometry(
    buildRibbonGeometry(path, {
      sStart: startLineS - 0.8,
      span: 1.6,
      step: 0.8,
      across: checkerAcross,
      vPerMetre: 1 / 1.6,
    }),
  );
  const checkerMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      map: checkerTex,
      roughness: 0.7,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  addMesh(group, checkerGeometry, checkerMaterial, true, false);

  // ------------------------------------------------------------- Start gantry
  const gantrySample = path.sample(LOOP.gantryS, createLoopSample());
  const gantry = new THREE.Group();
  gantry.name = "StartGantry";
  gantry.position.set(gantrySample.x, 0, gantrySample.z);
  gantry.rotation.y = gantrySample.heading;

  const columnGeometry = registerGeometry(new THREE.CylinderGeometry(0.3, 0.36, 7.8, 16));
  const plinthGeometry = registerGeometry(new THREE.CylinderGeometry(0.62, 0.74, 0.85, 16));
  const columnX = WORLD.roadHalfWidth + 2.3;
  for (const side of [-1, 1]) {
    const column = new THREE.Mesh(columnGeometry, darkMetalMaterial);
    column.position.set(side * columnX, 4.3, 0);
    column.castShadow = true;
    column.receiveShadow = true;
    gantry.add(column);
    const plinth = new THREE.Mesh(plinthGeometry, paintlessConcreteMaterial);
    plinth.position.set(side * columnX, 0.42, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    gantry.add(plinth);
  }
  const beamSpan = columnX * 2 + 1.2;
  const beamGeometry = registerGeometry(new THREE.CylinderGeometry(0.17, 0.17, beamSpan, 14));
  for (const [y, mat] of [
    [6.3, darkMetalMaterial],
    [8.1, darkMetalMaterial],
  ] as const) {
    const beam = new THREE.Mesh(beamGeometry, mat);
    beam.rotation.z = Math.PI / 2;
    beam.position.set(0, y, 0);
    beam.castShadow = true;
    gantry.add(beam);
  }
  // Neon accent tubes hugging the truss.
  const neonCyan = registerMaterial(new THREE.MeshBasicMaterial({ color: 0x55e0ff }));
  const neonPink = registerMaterial(new THREE.MeshBasicMaterial({ color: 0xff4f8b }));
  const neonGeometry = registerGeometry(new THREE.CylinderGeometry(0.055, 0.055, beamSpan - 0.8, 10));
  // Placed on the approach (camera-facing) side of the truss so the lower
  // beam never occludes the banner lettering.
  const neonTop = new THREE.Mesh(neonGeometry, neonCyan);
  neonTop.rotation.z = Math.PI / 2;
  neonTop.position.set(0, 8.37, -0.36);
  gantry.add(neonTop);
  const neonBottom = new THREE.Mesh(neonGeometry, neonPink);
  neonBottom.rotation.z = Math.PI / 2;
  neonBottom.position.set(0, 6.03, -0.36);
  gantry.add(neonBottom);

  // Vertical truss struts between the beams.
  const strutCount = 9;
  const strutGeometry = registerGeometry(new THREE.CylinderGeometry(0.075, 0.075, 1.8, 8));
  const struts = new THREE.InstancedMesh(strutGeometry, darkMetalMaterial, strutCount);
  struts.name = "GantryStruts";
  for (let i = 0; i < strutCount; i++) {
    dummy.position.set((-1 + (2 * i) / (strutCount - 1)) * (beamSpan * 0.5 - 1.1), 7.2, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    struts.setMatrixAt(i, dummy.matrix);
  }
  struts.instanceMatrix.needsUpdate = true;
  struts.castShadow = true;
  gantry.add(struts);

  const bannerGeometry = registerGeometry(new THREE.PlaneGeometry(19.6, 2.45));
  const bannerMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      map: bannerTex,
      emissiveMap: bannerTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.92,
      roughness: 0.58,
      metalness: 0.15,
      side: THREE.DoubleSide,
      envMapIntensity: 0.5,
    }),
  );
  const banner = new THREE.Mesh(bannerGeometry, bannerMaterial);
  banner.position.set(0, 7.2, -0.28);
  banner.rotation.y = Math.PI;
  gantry.add(banner);
  group.add(gantry);

  // Small warm glows under the gantry edges.
  const gantryGlowPositions: number[] = [];
  for (const x of [-8.5, -3.2, 3.2, 8.5]) {
    gantryGlowPositions.push(gantrySample.x + x * Math.cos(gantrySample.heading), 6.0, gantrySample.z - x * Math.sin(gantrySample.heading));
  }

  // -------------------------------------------------------------- Streetlights
  const lampCount = Math.floor(path.length / LOOP.lightSpacing);
  const poleOffset = WORLD.barrierOffset + 0.95;
  const armLength = 3.25;
  const poleHeight = 8.9;
  const poleGeometry = registerGeometry(new THREE.CylinderGeometry(0.095, 0.16, poleHeight, 10));
  const armGeometry = registerGeometry(new THREE.CylinderGeometry(0.062, 0.075, armLength, 8));
  const headGeometry = registerGeometry(new THREE.SphereGeometry(0.28, 12, 8));
  const lampMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      map: asphaltMap,
      roughness: 0.42,
      metalness: 0.75,
      color: 0x7e869c,
      envMapIntensity: 1.0,
    }),
  );
  const headMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xffe0b5,
      emissive: new THREE.Color(0xffc68a),
      emissiveIntensity: 3.2,
      roughness: 0.35,
      metalness: 0.1,
    }),
  );
  const poleMesh = new THREE.InstancedMesh(poleGeometry, lampMaterial, lampCount);
  const armMesh = new THREE.InstancedMesh(armGeometry, lampMaterial, lampCount);
  const headMesh = new THREE.InstancedMesh(headGeometry, headMaterial, lampCount);
  poleMesh.name = "StreetlightPoles";
  armMesh.name = "StreetlightArms";
  headMesh.name = "StreetlightHeads";
  poleMesh.castShadow = true;
  armMesh.castShadow = false;
  headMesh.castShadow = false;

  const glowPositions = new Float32Array((lampCount + gantryGlowPositions.length / 3) * 3);
  const poolGeometry = registerGeometry(new THREE.PlaneGeometry(15, 26));
  poolGeometry.rotateX(-Math.PI / 2);
  const poolMaterial = registerMaterial(
    new THREE.MeshBasicMaterial({
      map: poolTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      toneMapped: false,
    }),
  );
  const poolMesh = new THREE.InstancedMesh(poolGeometry, poolMaterial, lampCount);
  poolMesh.name = "StreetlightPools";
  poolMesh.renderOrder = 2;

  const color = new THREE.Color();
  for (let k = 0; k < lampCount; k++) {
    const s = k * LOOP.lightSpacing + 30;
    path.sample(s, sample);
    const side = k % 2 === 0 ? 1 : -1;
    const baseOff = side * poleOffset;
    const baseX = sample.x + sample.leftX * baseOff;
    const baseZ = sample.z + sample.leftZ * baseOff;

    // Pole.
    dummy.position.set(baseX, poleHeight * 0.5, baseZ);
    dummy.rotation.set(0, sample.heading, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleMesh.setMatrixAt(k, dummy.matrix);

    // Arm reaching over the road.
    const armCenterOffset = side * (poleOffset - armLength * 0.5);
    dummy.position.set(
      sample.x + sample.leftX * armCenterOffset,
      poleHeight - 0.12,
      sample.z + sample.leftZ * armCenterOffset,
    );
    dummy.rotation.set(0, sample.heading, side * (Math.PI / 2));
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    armMesh.setMatrixAt(k, dummy.matrix);

    // Lamp head.
    const headOffset = side * (poleOffset - armLength);
    const headX = sample.x + sample.leftX * headOffset;
    const headZ = sample.z + sample.leftZ * headOffset;
    dummy.position.set(headX, poleHeight - 0.28, headZ);
    dummy.rotation.set(0, sample.heading, 0);
    dummy.scale.set(1.45, 0.42, 0.72);
    dummy.updateMatrix();
    headMesh.setMatrixAt(k, dummy.matrix);

    // Glow point.
    glowPositions[k * 3] = headX;
    glowPositions[k * 3 + 1] = poleHeight - 0.42;
    glowPositions[k * 3 + 2] = headZ;

    // Warm pool on the road surface.
    const poolOffset = side * 4.4;
    dummy.position.set(
      sample.x + sample.leftX * poolOffset,
      0.03,
      sample.z + sample.leftZ * poolOffset,
    );
    dummy.rotation.set(0, sample.heading, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poolMesh.setMatrixAt(k, dummy.matrix);
    const warmth = 0.75 + ((k * 37) % 10) * 0.025;
    color.setRGB(warmth, warmth * 0.94, warmth * 0.86);
    headMesh.setColorAt(k, color);
  }
  for (let i = 0; i < gantryGlowPositions.length; i += 3) {
    const base = lampCount * 3 + i;
    glowPositions[base] = gantryGlowPositions[i]!;
    glowPositions[base + 1] = gantryGlowPositions[i + 1]!;
    glowPositions[base + 2] = gantryGlowPositions[i + 2]!;
  }
  poleMesh.instanceMatrix.needsUpdate = true;
  armMesh.instanceMatrix.needsUpdate = true;
  headMesh.instanceMatrix.needsUpdate = true;
  if (headMesh.instanceColor) headMesh.instanceColor.needsUpdate = true;
  poolMesh.instanceMatrix.needsUpdate = true;
  poleMesh.computeBoundingSphere();
  armMesh.computeBoundingSphere();
  headMesh.computeBoundingSphere();
  poolMesh.computeBoundingSphere();
  group.add(poleMesh, armMesh, headMesh, poolMesh);

  const glowGeometry = registerGeometry(new THREE.BufferGeometry());
  glowGeometry.setAttribute("position", new THREE.BufferAttribute(glowPositions, 3));
  const glowMaterial = registerMaterial(
    new THREE.PointsMaterial({
      map: glowTex,
      color: 0xffc38a,
      size: 2.5,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  const glowPoints = new THREE.Points(glowGeometry, glowMaterial);
  glowPoints.name = "StreetlightGlows";
  glowPoints.frustumCulled = false;
  group.add(glowPoints);

  // ------------------------------------------------------------ Trees / hills
  const treeRng = new Rng(hashSeed("meridian-scenery"));
  const treeCount = 900;
  const treeGeometry = registerGeometry(new THREE.IcosahedronGeometry(1, 1));
  const treeMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.0,
      flatShading: false,
      envMapIntensity: 0.25,
    }),
  );
  const trunkMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      map: concreteTex.map,
      color: 0x4a352c,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.2,
    }),
  );
  const treeMesh = new THREE.InstancedMesh(treeGeometry, treeMaterial, treeCount);
  treeMesh.name = "SceneryTreeCanopies";
  treeMesh.castShadow = false;
  treeMesh.receiveShadow = false;
  const treeTopMesh = new THREE.InstancedMesh(treeGeometry, treeMaterial, treeCount);
  treeTopMesh.name = "SceneryTreeCrowns";
  treeTopMesh.castShadow = false;
  treeTopMesh.receiveShadow = false;
  const trunkGeometry = registerGeometry(new THREE.CylinderGeometry(0.1, 0.17, 1, 7));
  const trunkMesh = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, treeCount);
  trunkMesh.name = "SceneryTreeTrunks";
  trunkMesh.castShadow = false;
  trunkMesh.receiveShadow = false;

  // Stadium clearance: the loop is the set of points at distance R from the
  // central segment x = 0, z in [-H, H].
  const clearance = (x: number, z: number): number => {
    const clampedZ = Math.max(-path.straightHalfLength, Math.min(path.straightHalfLength, z));
    return Math.abs(Math.hypot(x, z - clampedZ) - path.turnRadius);
  };

  const placeTree = (index: number, x: number, z: number, scale: number, height: number): void => {
    const yaw = treeRng.range(0, Math.PI * 2);
    const leanX = treeRng.range(-0.16, 0.16);
    const leanZ = treeRng.range(-0.16, 0.16);

    // Main canopy.
    dummy.position.set(x, height * 0.66 - 0.07, z);
    dummy.rotation.set(leanX, yaw, leanZ);
    dummy.scale.set(scale, height * 0.4, scale * treeRng.range(0.86, 1.1));
    dummy.updateMatrix();
    treeMesh.setMatrixAt(index, dummy.matrix);
    const tint = treeRng.range(0.55, 1.0);
    color.setRGB(0.19 * tint, 0.28 * tint, 0.15 * tint);
    treeMesh.setColorAt(index, color);

    // Smaller crown lump offset to break the lollipop silhouette.
    const crownAngle = yaw + treeRng.range(0, Math.PI * 2);
    const crownDist = scale * treeRng.range(0.2, 0.38);
    dummy.position.set(
      x + Math.cos(crownAngle) * crownDist,
      height * 0.93 - 0.07,
      z + Math.sin(crownAngle) * crownDist,
    );
    dummy.rotation.set(treeRng.range(-0.4, 0.4), yaw * 1.7, treeRng.range(-0.4, 0.4));
    dummy.scale.set(scale * 0.68, height * 0.28, scale * 0.64);
    dummy.updateMatrix();
    treeTopMesh.setMatrixAt(index, dummy.matrix);
    color.setRGB(0.23 * tint, 0.32 * tint, 0.17 * tint);
    treeTopMesh.setColorAt(index, color);

    // Trunk from the ground up into the canopy.
    const trunkHeight = height * 0.55;
    dummy.position.set(x, trunkHeight * 0.5 - 0.07, z);
    dummy.rotation.set(leanX * 0.5, yaw, leanZ * 0.5);
    dummy.scale.set(scale * 0.72, trunkHeight, scale * 0.72);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(index, dummy.matrix);
  };

  for (let i = 0; i < treeCount; i++) {
    let placed = false;
    for (let attempt = 0; attempt < 24 && !placed; attempt++) {
      let x: number;
      let z: number;
      if (treeRng.next() < 0.62) {
        // Scatter outside the rails, following the loop shape.
        const s = treeRng.next() * path.length;
        path.sample(s, sample);
        const side = treeRng.next() < 0.5 ? -1 : 1;
        const dist = 15 + treeRng.next() * 95;
        x = sample.x + sample.leftX * side * dist;
        z = sample.z + sample.leftZ * side * dist;
      } else {
        // Outer field / infield.
        const angle = treeRng.next() * Math.PI * 2;
        const radius = 300 + treeRng.next() * 2900;
        x = Math.cos(angle) * radius;
        z = Math.sin(angle) * radius;
      }
      if (Math.abs(clearance(x, z)) < 15) continue;
      if (Math.hypot(x, z) > LOOP.groundRadius - 80) continue;
      const size = treeRng.range(2.2, 4.6);
      const height = treeRng.range(3.4, 7.4);
      placeTree(i, x, z, size, height);
      placed = true;
    }
    if (!placed) {
      placeTree(i, 0, 3000, 1, 1);
    }
  }
  for (const mesh of [treeMesh, treeTopMesh, trunkMesh]) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // Distant hills — smooth dome ridges softened by fog (no cone/pyramid silhouettes).
  const hillMaterial = registerMaterial(
    new THREE.MeshStandardMaterial({
      map: grassTex.map,
      color: 0x59577c,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.22,
    }),
  );
  const hillRng = new Rng(hashSeed("meridian-hills"));
  const hillGroup = new THREE.Group();
  hillGroup.name = "DistantHills";
  const hillGeometry = registerGeometry(
    new THREE.SphereGeometry(1, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2),
  );
  // Three rings of overlapping ridges: a far backstop that closes every sky gap,
  // a high back ridge and lower rolling foothills in front.
  for (const ring of [
    { count: 24, minRadius: 3200, maxRadius: 3380, minHill: 780, maxHill: 980, minHeight: 380, maxHeight: 520 },
    { count: 20, minRadius: 2700, maxRadius: 3050, minHill: 560, maxHill: 860, minHeight: 260, maxHeight: 470 },
    { count: 26, minRadius: 2320, maxRadius: 2620, minHill: 330, maxHill: 560, minHeight: 90, maxHeight: 220 },
  ]) {
    for (let i = 0; i < ring.count; i++) {
      const angle = (i / ring.count) * Math.PI * 2 + hillRng.range(-0.11, 0.11);
      const radius = hillRng.range(ring.minRadius, ring.maxRadius);
      const hillRadius = hillRng.range(ring.minHill, ring.maxHill);
      const hillHeight = hillRng.range(ring.minHeight, ring.maxHeight);
      const hill = new THREE.Mesh(hillGeometry, hillMaterial);
      hill.position.set(Math.cos(angle) * radius, -8, Math.sin(angle) * radius);
      hill.scale.set(hillRadius, hillHeight, hillRadius * hillRng.range(0.55, 0.92));
      hill.rotation.y = angle + Math.PI / 2 + hillRng.range(-0.5, 0.5);
      hill.updateMatrix();
      hill.matrixAutoUpdate = false;
      hillGroup.add(hill);
    }
  }
  group.add(hillGroup);

  // --------------------------------------------------------------- Colliders
  collision.build();

  const startOffset = LOOP.startOffset;

  return {
    group,
    collision,
    path,
    getStartPose(lateralOffset = startOffset) {
      const pose = { x: 0, z: 0, heading: 0 };
      path.pointAt(startS, lateralOffset, pose);
      return pose;
    },
    dispose() {
      for (const geometry of disposableGeometries) geometry.dispose();
      for (const material of disposableMaterials) material.dispose();
      for (const texture of disposableTextures) texture.dispose();
      collision.clear();
    },
  };
}

function registerGroundTextures(set: TextureSet, list: THREE.Texture[]): void {
  list.push(set.map);
  if (set.roughnessMap) list.push(set.roughnessMap);
  if (set.normalMap) list.push(set.normalMap);
}
