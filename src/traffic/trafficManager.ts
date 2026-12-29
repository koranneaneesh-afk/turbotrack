import * as THREE from "three";
import { TUNING } from "../config/tuning";
import { clamp, lerp } from "../core/math";
import { Rng, hashSeed } from "../core/rng";
import { createCircleHit, sweepCircleVsCircle } from "../physics/collision";
import { HighwayPath, createRoadSample } from "../world/highwayPath";
import { findLead, idmAcceleration, mobilDecision, type LeadInfo } from "./idm";

function findLeadOncoming(vehicles: readonly TrafficVehicle[], self: TrafficVehicle, laneOffset: number, laneHalfWidth: number): LeadInfo | null {
  let bestDist = Number.POSITIVE_INFINITY;
  let bestSpeed = 0;
  for (const other of vehicles) {
    if (other === self || !other.alive) continue;
    if (Math.abs(other.laneOffset - laneOffset) > laneHalfWidth) continue;
    // Oncoming travels in -s direction, so lead is the vehicle with smaller s.
    const dist = self.s - other.s;
    const gap = dist - (self.spec.length * 0.5 + other.spec.length * 0.5);
    if (gap < 0) continue;
    if (gap < bestDist) {
      bestDist = gap;
      bestSpeed = other.speed;
    }
  }
  if (!Number.isFinite(bestDist)) return null;
  return { distance: bestDist, approachRate: self.speed - bestSpeed, leadSpeed: bestSpeed };
}
import { createTrafficSpecs, createTrafficVisual, syncTrafficVisual, type TrafficVisual } from "./trafficVisuals";
import type { TrafficSpec, TrafficVehicle } from "./types";

const TR = TUNING.traffic;
const HW = TUNING.world.highway;

interface TrafficRecord {
  vehicle: TrafficVehicle;
  visual: TrafficVisual;
}

export interface TrafficUpdateContext {
  playerX: number;
  playerZ: number;
  playerS: number;
  playerSpeed: number;
  playerHeading: number;
  playerRadius: number;
  worldOffsetX: number;
  worldOffsetZ: number;
  dt: number;
  horn: boolean;
}

export interface PlayerTrafficHit {
  hit: boolean;
  speed: number;
  nx: number;
  nz: number;
}

export class TrafficManager {
  readonly group = new THREE.Group();
  readonly vehicles: TrafficVehicle[] = [];
  private readonly records: TrafficRecord[] = [];
  private readonly specs: TrafficSpec[];
  private readonly path: HighwayPath;
  private readonly rng: Rng;
  private readonly sample = createRoadSample();
  private readonly circleHit = createCircleHit();
  private nextId = 1;
  private spawnCooldown = 0;
  private worldOffsetX = 0;
  private worldOffsetZ = 0;

  constructor(path: HighwayPath, seed = HW.seed) {
    this.path = path;
    this.specs = createTrafficSpecs();
    this.rng = new Rng(hashSeed(`traffic:${seed}`));
    this.group.name = "Traffic";
  }

  reset(playerS: number): void {
    for (const rec of this.records) {
      this.group.remove(rec.visual.root);
      rec.visual.dispose();
    }
    this.records.length = 0;
    this.vehicles.length = 0;
    this.nextId = 1;
    this.spawnCooldown = 0;
    this.worldOffsetX = 0;
    this.worldOffsetZ = 0;
    this.prewarm(playerS);
    this.clearSpawnCorridor(playerS);
  }

  private laneOffsetsForward(): number[] {
    const offsets: number[] = [];
    for (let i = 0; i < HW.lanesPerDirection; i++) offsets.push(this.path.forwardLaneOffset(i));
    return offsets;
  }

  private laneOffsetsOncoming(): number[] {
    const offsets: number[] = [];
    for (let i = 0; i < HW.lanesPerDirection; i++) offsets.push(this.path.oncomingLaneOffset(i));
    return offsets;
  }

  private pickSpec(): TrafficSpec {
    // Weighted: common cars more frequent than trucks/bus.
    const weights = [1.2, 0.9, 1.0, 0.8, 1.1, 0.7, 0.6, 0.25, 0.15, 0.45, 0.45, 0.7];
    let total = 0;
    for (let i = 0; i < this.specs.length; i++) total += weights[i] ?? 0.5;
    let r = this.rng.next() * total;
    for (let i = 0; i < this.specs.length; i++) {
      r -= weights[i] ?? 0.5;
      if (r <= 0) return this.specs[i]!;
    }
    return this.specs[0]!;
  }

  private makeVehicle(spec: TrafficSpec, s: number, laneIndex: number, laneOffset: number, dir: 1 | -1): TrafficVehicle {
    const base = lerp(TR.speedMin, TR.speedMax, this.rng.next());
    const laneBias = TR.laneSpeedBias[Math.min(TR.laneSpeedBias.length - 1, laneIndex)] ?? 0;
    const erratic = this.rng.next() < TR.erraticChance;
    const erraticMul = erratic ? 1 + (this.rng.next() * 2 - 1) * TR.erraticSpeedVariance : 1;
    const desired = clamp((base + laneBias) * erraticMul, 10, spec.maxSpeed) * (dir === -1 ? 1 : 1);
    const speed = desired * lerp(0.75, 1.0, this.rng.next());
    return {
      id: this.nextId++,
      spec,
      s,
      laneOffset,
      targetLaneOffset: laneOffset,
      laneIndex,
      speed,
      desiredSpeed: desired,
      accel: 0,
      heading: 0,
      x: 0, z: 0, y: 0,
      prevX: 0, prevZ: 0,
      laneChangeT: 0,
      laneChangeDir: 0,
      laneChangeCooldown: this.rng.range(0.5, 2.5),
      laneChangeFromOffset: laneOffset,
      erratic,
      indicator: 0,
      brakeLight: 0,
      hornReaction: 0,
      seed: this.rng.int(0, 1_000_000),
      paintJitter: this.rng.range(-0.08, 0.08),
      dirt: this.rng.range(0, 0.35),
      radius: Math.max(spec.width * 0.55, spec.length * TR.collisionRadiusScale),
      alive: true,
    };
  }

  private spawnOne(s: number, laneIndex: number, dir: 1 | -1): TrafficVehicle | null {
    const offsets = dir === 1 ? this.laneOffsetsForward() : this.laneOffsetsOncoming();
    const laneOffset = offsets[laneIndex];
    if (laneOffset === undefined) return null;
    if (!this.canSpawnAt(s, laneOffset)) return null;
    const spec = this.pickSpec();
    const v = this.makeVehicle(spec, s, laneIndex, laneOffset, dir);
    // oncoming vehicles use same speed magnitude but move in -s
    if (dir === -1) {
      v.speed = v.desiredSpeed * lerp(0.75, 1.0, this.rng.next());
    }
    const visual = createTrafficVisual(spec);
    this.syncVisual(v, this.worldOffsetX, this.worldOffsetZ);
    // set prev after initial sync
    v.prevX = v.x;
    v.prevZ = v.z;
    this.group.add(visual.root);
    const rec = { vehicle: v, visual };
    this.records.push(rec);
    this.vehicles.push(v);
    return v;
  }

  private canSpawnAt(s: number, laneOffset: number): boolean {
    for (const v of this.vehicles) {
      if (!v.alive) continue;
      if (Math.abs(v.laneOffset - laneOffset) > 1.0) continue;
      const gap = Math.abs(v.s - s) - (v.spec.length * 0.5);
      if (gap < TR.minSpawnGap) return false;
    }
    return true;
  }

  private prewarm(playerS: number): void {
    const forward = this.laneOffsetsForward();
    const oncoming = this.laneOffsetsOncoming();
    // Forward traffic ahead and behind.
    for (let lane = 0; lane < forward.length; lane++) {
      for (let s = playerS - 60; s < playerS + TR.spawnAheadMax; s += 55 + this.rng.range(0, 35)) {
        if (Math.abs(s - playerS) < 35) continue;
        if (this.vehicles.length >= TR.maxVehicles) break;
        this.spawnOne(s, lane, 1);
      }
    }
    // Some oncoming traffic.
    for (let lane = 0; lane < oncoming.length; lane++) {
      for (let s = playerS - 80; s < playerS + TR.spawnAheadMax; s += 90 + this.rng.range(0, 60)) {
        if (this.vehicles.length >= TR.maxVehicles) break;
        this.spawnOne(s, lane, -1);
      }
    }
    this.ensurePassability(playerS);
  }

  /** Keep the player's starting corridor clear so reset/spawn is safe. */
  private clearSpawnCorridor(playerS: number): void {
    const forward = this.laneOffsetsForward();
    const startLane = Math.max(0, Math.min(forward.length - 1, HW.startLane));
    const clearOffsets = new Set<number>([startLane, Math.max(0, startLane - 1), Math.min(forward.length - 1, startLane + 1)]);
    for (const lane of clearOffsets) {
      const offset = forward[lane]!;
      for (const v of this.vehicles) {
        if (!v.alive) continue;
        if (Math.abs(v.laneOffset - offset) > 1.0) continue;
        const rel = v.s - playerS;
        if (rel > -30 && rel < 160) {
          // Push far ahead so player has a clean run.
          v.s = playerS + 180 + this.rng.range(0, 80);
          this.syncVisual(v, this.worldOffsetX, this.worldOffsetZ);
          v.prevX = v.x; v.prevZ = v.z;
        }
      }
    }
  }

  /** Ensure there is at least one forward lane passable near the player. */
  ensurePassability(playerS: number): void {
    const forward = this.laneOffsetsForward();
    const windowAhead = 70;
    const windowBehind = 20;
    const blocked = (laneIndex: number): boolean => {
      const offset = forward[laneIndex]!;
      for (const v of this.vehicles) {
        if (!v.alive) continue;
        if (Math.abs(v.laneOffset - offset) > 1.0) continue;
        const rel = v.s - playerS;
        if (rel > -windowBehind && rel < windowAhead) return true;
      }
      return false;
    };
    let passable = 0;
    for (let lane = 0; lane < forward.length; lane++) if (!blocked(lane)) passable++;
    if (passable > 0) return;
    // Clear the lane closest to player's likely lane (lane 1 default) by nudging vehicles away.
    const targetLane = 1;
    const offset = forward[targetLane]!;
    for (const v of this.vehicles) {
      if (!v.alive) continue;
      if (Math.abs(v.laneOffset - offset) > 1.0) continue;
      const rel = v.s - playerS;
      if (rel > -windowBehind && rel < windowAhead) {
        // move it ahead or behind out of the window
        if (rel >= 0) v.s = playerS + windowAhead + 15 + this.rng.range(0, 20);
        else v.s = playerS - windowBehind - 15 - this.rng.range(0, 20);
        this.syncVisual(v, this.worldOffsetX, this.worldOffsetZ);
        v.prevX = v.x;
        v.prevZ = v.z;
      }
    }
  }

  update(ctx: TrafficUpdateContext): void {
    if (!TR.enabled) return;
    this.worldOffsetX = ctx.worldOffsetX;
    this.worldOffsetZ = ctx.worldOffsetZ;
    this.spawnCooldown -= ctx.dt;
    const forward = this.laneOffsetsForward();
    const oncoming = this.laneOffsetsOncoming();

    // Despawn
    for (let i = this.records.length - 1; i >= 0; i--) {
      const rec = this.records[i]!;
      const v = rec.vehicle;
      const rel = v.s - ctx.playerS;
      if (rel < -TR.despawnBehind || rel > TR.despawnAhead) {
        this.group.remove(rec.visual.root);
        rec.visual.dispose();
        this.records.splice(i, 1);
        const vi = this.vehicles.indexOf(v);
        if (vi >= 0) this.vehicles.splice(vi, 1);
      }
    }

    // Spawn
    if (this.spawnCooldown <= 0 && this.vehicles.length < TR.maxVehicles) {
      this.spawnCooldown = 0.35;
      const playerLaneOffset = this.estimatePlayerLaneOffset(ctx.playerX + ctx.worldOffsetX, ctx.playerZ + ctx.worldOffsetZ, ctx.playerS);
      // try spawn ahead in forward lane
      const lane = this.rng.int(0, forward.length - 1);
      const laneOffset = forward[lane] ?? 0;
      let sAhead = ctx.playerS + lerp(TR.spawnAheadMin, TR.spawnAheadMax, this.rng.next());
      // Don't pop a slow car right in front of the player in their lane.
      if (Math.abs(laneOffset - playerLaneOffset) < HW.laneWidth * 0.6 && sAhead < ctx.playerS + 160) {
        sAhead = ctx.playerS + 180 + this.rng.range(0, 120);
      }
      this.spawnOne(sAhead, lane, 1);
      // occasional oncoming
      if (this.vehicles.length < TR.maxVehicles && this.rng.next() < 0.35) {
        const ol = this.rng.int(0, oncoming.length - 1);
        const os = ctx.playerS + lerp(40, TR.spawnAheadMax, this.rng.next());
        this.spawnOne(os, ol, -1);
      }
    }

    // Update vehicles
    for (const v of this.vehicles) {
      if (!v.alive) continue;
      v.prevX = v.x;
      v.prevZ = v.z;
      v.laneChangeCooldown = Math.max(0, v.laneChangeCooldown - ctx.dt);
      v.hornReaction = Math.max(0, v.hornReaction - ctx.dt);

      const dir: 1 | -1 = v.laneOffset < 0 ? 1 : -1; // forward lanes are negative offsets
      const offsets = dir === 1 ? forward : oncoming;
      const laneHalfWidth = HW.laneWidth * 0.5;

      // Horn reaction: if player honks nearby, bias toward slowing / moving right.
      if (ctx.horn) {
        const dx = v.x - ctx.playerX;
        const dz = v.z - ctx.playerZ;
        const dist = Math.hypot(dx, dz);
        if (dist < TR.hornReactDistance) {
          v.hornReaction = 1.2;
        }
      }
      let desiredSpeed = v.desiredSpeed;
      if (v.hornReaction > 0) desiredSpeed += TR.hornBrakeBias;
      if (v.erratic) {
        // small wobble in desired speed
        desiredSpeed += Math.sin((ctx.playerS * 0.01) + v.seed) * 1.5;
      }

      // Lane change (forward traffic only)
      if (dir === 1) {
        if (v.laneChangeT > 0) {
          v.laneChangeT += ctx.dt / TR.mobil.laneChangeDuration;
          if (v.laneChangeT >= 1) {
            v.laneChangeT = 0;
            v.laneOffset = v.targetLaneOffset;
            v.laneChangeDir = 0;
            v.indicator = 0;
            v.laneChangeCooldown = TR.mobil.cooldown;
          } else {
            const t = v.laneChangeT;
            const smooth = t * t * (3 - 2 * t);
            v.laneOffset = lerp(v.laneChangeFromOffset, v.targetLaneOffset, smooth);
          }
        } else {
          const decision = mobilDecision(this.vehicles, v, offsets, v.laneIndex, laneHalfWidth);
          if (decision !== 0) {
            const nextIndex = v.laneIndex + decision;
            if (nextIndex >= 0 && nextIndex < offsets.length) {
              v.laneIndex = nextIndex;
              v.laneChangeFromOffset = v.laneOffset;
              v.targetLaneOffset = offsets[nextIndex]!;
              v.laneChangeT = 0.0001;
              v.laneChangeDir = decision;
              // indicator: moving to lower index (more negative offset, toward median/left) = left indicator
              // in our coordinates left is +X lateral, but forward lane offsets are negative.
              // lower index => closer to median => less negative (toward center) => left side of vehicle? 
              // Simpler: use decision sign directly for visual.
              v.indicator = decision === -1 ? 1 : -1;
            }
          } else {
            v.indicator = 0;
          }
        }
      } else {
        // oncoming: no lane changes, just follow
        v.indicator = 0;
      }

      // Find lead (other traffic only; player handled separately by manager collision/passability)
      let effectiveLead = dir === 1
        ? findLead(this.vehicles, v, v.laneOffset, laneHalfWidth)
        : findLeadOncoming(this.vehicles, v, v.laneOffset, laneHalfWidth);
      // Also consider player as lead for forward traffic in same lane.
      if (dir === 1) {
        const playerLaneOffset = this.estimatePlayerLaneOffset(ctx.playerX + ctx.worldOffsetX, ctx.playerZ + ctx.worldOffsetZ, ctx.playerS);
        if (Math.abs(playerLaneOffset - v.laneOffset) < HW.laneWidth * 0.6) {
          const gap = (ctx.playerS - v.s) - (v.spec.length * 0.5 + 2.2);
          if (gap > 0 && (!effectiveLead || gap < effectiveLead.distance)) {
            effectiveLead = { distance: gap, approachRate: v.speed - ctx.playerSpeed, leadSpeed: ctx.playerSpeed };
          }
        }
      }

      const accel = idmAcceleration(v.speed, desiredSpeed, effectiveLead);
      v.accel = accel;
      const prevSpeed = v.speed;
      v.speed = clamp(v.speed + accel * ctx.dt, 0, v.spec.maxSpeed);
      v.s += dir * v.speed * ctx.dt;
      v.brakeLight = clamp((prevSpeed - v.speed) / Math.max(0.001, ctx.dt * 4.0), 0, 1);

      // Place in world (render space)
      this.syncVisual(v, ctx.worldOffsetX, ctx.worldOffsetZ);
    }

    // Keep at least one lane passable near player.
    this.ensurePassability(ctx.playerS);
  }



  estimatePlayerLaneOffset(playerWorldX: number, playerWorldZ: number, playerS: number): number {
    this.path.sample(playerS, this.sample);
    const dx = playerWorldX - this.sample.x;
    const dz = playerWorldZ - this.sample.z;
    return dx * this.sample.leftX + dz * this.sample.leftZ;
  }

  private syncVisual(v: TrafficVehicle, worldOffsetX: number, worldOffsetZ: number): void {
    this.path.sample(v.s, this.sample);
    const lateral = v.laneOffset;
    const wx = this.sample.x + this.sample.leftX * lateral;
    const wz = this.sample.z + this.sample.leftZ * lateral;
    v.x = wx - worldOffsetX;
    v.z = wz - worldOffsetZ;
    v.y = 0;
    // Heading: road heading, flipped for oncoming.
    const oncoming = v.laneOffset > 0;
    v.heading = oncoming ? (this.sample.heading + Math.PI) : this.sample.heading;
  }

  syncVisuals(worldOffsetX: number, worldOffsetZ: number): void {
    for (const rec of this.records) {
      this.syncVisual(rec.vehicle, worldOffsetX, worldOffsetZ);
      syncTrafficVisual(rec.vehicle, rec.visual);
    }
  }

  /** Check and resolve player collision against traffic. Returns impact info. */
  resolvePlayerCollision(
    playerX: number,
    playerZ: number,
    playerPrevX: number,
    playerPrevZ: number,
    playerRadius: number,
  ): PlayerTrafficHit {
    const dx = playerX - playerPrevX;
    const dz = playerZ - playerPrevZ;
    let best: { t: number; nx: number; nz: number; v: TrafficVehicle } | null = null;
    for (const v of this.vehicles) {
      if (!v.alive) continue;
      // quick AABB reject
      const minX = Math.min(playerPrevX, playerX) - playerRadius - v.radius - 1;
      const maxX = Math.max(playerPrevX, playerX) + playerRadius + v.radius + 1;
      if (v.x < minX || v.x > maxX) continue;
      const minZ = Math.min(playerPrevZ, playerZ) - playerRadius - v.radius - 1;
      const maxZ = Math.max(playerPrevZ, playerZ) + playerRadius + v.radius + 1;
      if (v.z < minZ || v.z > maxZ) continue;

      // Relative motion (traffic also moves; approximate with its displacement this step)
      const tdx = dx - (v.x - v.prevX);
      const tdz = dz - (v.z - v.prevZ);
      if (sweepCircleVsCircle(playerPrevX, playerPrevZ, tdx, tdz, playerRadius, v.prevX, v.prevZ, v.radius, this.circleHit)) {
        if (!best || this.circleHit.t < best.t) {
          best = { t: this.circleHit.t, nx: this.circleHit.nx, nz: this.circleHit.nz, v };
        }
      }
    }
    if (!best) return { hit: false, speed: 0, nx: 0, nz: 0 };

    // Push player out of overlap along normal.
    const separation = (playerRadius + best.v.radius) - Math.hypot(playerX - best.v.x, playerZ - best.v.z);
    if (separation > 0) {
      // caller will apply position/velocity response
    }
    const relSpeed = Math.hypot(dx - (best.v.x - best.v.prevX), dz - (best.v.z - best.v.prevZ)) / Math.max(1e-6, 1 / 60);
    // Nudge the traffic vehicle slightly (arcade-safe) so it doesn't glue.
    best.v.s += best.v.laneOffset < 0 ? 0.4 : -0.4;
    best.v.speed = Math.max(0, best.v.speed * 0.85);
    return { hit: true, speed: relSpeed, nx: best.nx, nz: best.nz };
  }

  /** Shift all world-space cached positions (floating origin). */
  shiftOrigin(dx: number, dz: number): void {
    for (const v of this.vehicles) {
      v.x -= dx;
      v.z -= dz;
      v.prevX -= dx;
      v.prevZ -= dz;
    }
    for (const rec of this.records) {
      rec.visual.root.position.x -= dx;
      rec.visual.root.position.z -= dz;
    }
  }

  dispose(): void {
    for (const rec of this.records) {
      this.group.remove(rec.visual.root);
      rec.visual.dispose();
    }
    this.records.length = 0;
    this.vehicles.length = 0;
  }
}
