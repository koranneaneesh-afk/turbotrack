import { describe, expect, it } from "vitest";
import { HighwayPath } from "../src/world/highwayPath";
import { TrafficManager } from "../src/traffic/trafficManager";
import { idmAcceleration, findLead, mobilDecision } from "../src/traffic/idm";
import type { TrafficVehicle, TrafficSpec } from "../src/traffic/types";

function mkSpec(): TrafficSpec {
  return { kind: "sedan", length: 4.5, width: 1.8, height: 1.4, mass: 1500, maxSpeed: 40, accel: 1.8, decel: 3.2, color: 0x888888, accent: 0xffffff };
}

function mkVehicle(overrides: Partial<TrafficVehicle> = {}): TrafficVehicle {
  return {
    id: 1,
    spec: mkSpec(),
    s: 0,
    laneOffset: -7.0,
    targetLaneOffset: -7.0,
    laneIndex: 1,
    speed: 20,
    desiredSpeed: 25,
    accel: 0,
    heading: 0,
    x: 0, z: 0, y: 0,
    prevX: 0, prevZ: 0,
    laneChangeT: 0,
    laneChangeDir: 0,
    laneChangeCooldown: 0,
    laneChangeFromOffset: -7.0,
    erratic: false,
    indicator: 0,
    brakeLight: 0,
    hornReaction: 0,
    seed: 1,
    paintJitter: 0,
    dirt: 0,
    radius: 2.2,
    alive: true,
    ...overrides,
  };
}

describe("IDM / MOBIL traffic logic", () => {
  it("free road acceleration approaches desired speed without overshoot", () => {
    const v = mkVehicle({ speed: 0, desiredSpeed: 25 });
    let t = 0;
    let maxSpeed = 0;
    for (let i = 0; i < 600; i++) {
      const a = idmAcceleration(v.speed, v.desiredSpeed, null);
      v.speed = Math.max(0, v.speed + a * 0.1);
      t += 0.1;
      maxSpeed = Math.max(maxSpeed, v.speed);
    }
    expect(v.speed).toBeGreaterThan(20);
    expect(v.speed).toBeLessThanOrEqual(25.2);
    expect(maxSpeed).toBeLessThan(25.5);
    // should settle near desired speed
    expect(Math.abs(v.speed - 25)).toBeLessThan(1.0);
    expect(t).toBeGreaterThan(0);
  });

  it("following a slower leader settles to a stable non-colliding gap", () => {
    const leader = mkVehicle({ id: 1, s: 40, speed: 18, desiredSpeed: 18 });
    const follower = mkVehicle({ id: 2, s: 0, speed: 24, desiredSpeed: 28 });
    let minGap = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 800; i++) {
      const leadInfo = findLead([leader, follower], follower, follower.laneOffset, 1.8);
      const aFollower = idmAcceleration(follower.speed, follower.desiredSpeed, leadInfo);
      const aLeader = idmAcceleration(leader.speed, leader.desiredSpeed, null);
      follower.speed = Math.max(0, follower.speed + aFollower * 0.1);
      leader.speed = Math.max(0, leader.speed + aLeader * 0.1);
      follower.s += follower.speed * 0.1;
      leader.s += leader.speed * 0.1;
      const gap = (leader.s - follower.s) - (leader.spec.length * 0.5 + follower.spec.length * 0.5);
      minGap = Math.min(minGap, gap);
    }
    const finalGap = (leader.s - follower.s) - (leader.spec.length * 0.5 + follower.spec.length * 0.5);
    expect(minGap).toBeGreaterThan(0.5);
    expect(finalGap).toBeGreaterThan(2);
    expect(finalGap).toBeLessThan(80);
    // follower should have slowed near leader speed
    expect(Math.abs(follower.speed - leader.speed)).toBeLessThan(3);
  });

  it("MOBIL refuses unsafe lane changes into a small gap", () => {
    const self = mkVehicle({ id: 1, s: 100, laneIndex: 1, laneOffset: -7, speed: 20, desiredSpeed: 30 });
    const slowLeader = mkVehicle({ id: 2, s: 118, laneIndex: 1, laneOffset: -7, speed: 10, desiredSpeed: 10 });
    // Block both adjacent lanes with close cars.
    const blockerLeft = mkVehicle({ id: 3, s: 102, laneIndex: 0, laneOffset: -3.4, speed: 20, desiredSpeed: 20 });
    const blockerRight = mkVehicle({ id: 4, s: 101, laneIndex: 2, laneOffset: -10.6, speed: 20, desiredSpeed: 20 });
    const offsets = [-3.4, -7.0, -10.6, -14.2];
    const dir = mobilDecision([self, slowLeader, blockerLeft, blockerRight], self, offsets, 1, 1.8);
    expect(dir).toBe(0);
  });

  it("MOBIL allows a lane change when target lane is clear and advantageous", () => {
    const self = mkVehicle({ id: 1, s: 100, laneIndex: 1, laneOffset: -7, speed: 18, desiredSpeed: 30 });
    const slowLeader = mkVehicle({ id: 2, s: 120, laneIndex: 1, laneOffset: -7, speed: 10, desiredSpeed: 10 });
    // left lane clear
    const offsets = [-3.4, -7.0, -10.6, -14.2];
    const dir = mobilDecision([self, slowLeader], self, offsets, 1, 1.8);
    expect(dir === -1 || dir === 1).toBe(true);
  });
});

describe("TrafficManager", () => {
  it("spawns forward traffic and keeps a passable route near the player", () => {
    const path = new HighwayPath(1337);
    const mgr = new TrafficManager(path, 1337);
    mgr.reset(120);
    expect(mgr.vehicles.length).toBeGreaterThan(0);

    // Simulate updates while player moves forward.
    const worldOffsetX = 0;
    const worldOffsetZ = 0;
    let playerS = 120;
    for (let i = 0; i < 600; i++) {
      playerS += 0.8; // ~48 m/s forward
      mgr.update({
        playerX: 0,
        playerZ: 0,
        playerS,
        playerSpeed: 48,
        playerHeading: 0,
        playerRadius: 1.15,
        worldOffsetX,
        worldOffsetZ,
        dt: 1 / 30,
        horn: false,
      });
    }
    mgr.syncVisuals(worldOffsetX, worldOffsetZ);

    const forwardOffsets = [path.forwardLaneOffset(0), path.forwardLaneOffset(1), path.forwardLaneOffset(2), path.forwardLaneOffset(3)];
    const windowAhead = 70;
    const windowBehind = 20;
    const blocked = (offset: number): boolean => {
      for (const v of mgr.vehicles) {
        if (!v.alive) continue;
        if (Math.abs(v.laneOffset - offset) > 1.0) continue;
        const rel = v.s - playerS;
        if (rel > -windowBehind && rel < windowAhead) return true;
      }
      return false;
    };
    const passable = forwardOffsets.filter((o) => !blocked(o)).length;
    expect(passable).toBeGreaterThanOrEqual(1);
    // Some traffic should still exist around player.
    expect(mgr.vehicles.length).toBeGreaterThan(5);
    mgr.dispose();
  });
});
