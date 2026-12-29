import { clamp } from "../core/math";
import { TUNING } from "../config/tuning";
import type { TrafficVehicle } from "./types";

const IDM = TUNING.traffic.idm;
const MOBIL = TUNING.traffic.mobil;

export interface LeadInfo {
  distance: number; // bumper-to-bumper gap (m), positive if lead is ahead
  approachRate: number; // own speed - lead speed (m/s), positive when closing
  leadSpeed: number;
}

export function idmAcceleration(speed: number, desiredSpeed: number, lead: LeadInfo | null): number {
  const v = Math.max(0, speed);
  const v0 = Math.max(1, desiredSpeed);
  const delta = IDM.delta;
  const aMax = IDM.maxAccel;
  const b = IDM.comfortableDecel;
  const s0 = IDM.minGap;
  const T = IDM.desiredTimeHeadway;

  const freeTerm = 1 - Math.pow(v / v0, delta);
  let interaction = 0;
  if (lead) {
    const s = Math.max(0.5, lead.distance);
    const dv = v - lead.leadSpeed; // positive when closing
    const sStar = s0 + Math.max(0, v * T + (v * dv) / (2 * Math.sqrt(aMax * b)));
    interaction = (sStar / s) * (sStar / s);
  }
  const accel = aMax * (freeTerm - interaction);
  return clamp(accel, -IDM.maxDecel, aMax);
}

export function findLead(
  vehicles: readonly TrafficVehicle[],
  self: TrafficVehicle,
  laneOffset: number,
  laneHalfWidth: number,
): LeadInfo | null {
  let bestDist = Number.POSITIVE_INFINITY;
  let bestSpeed = 0;
  for (const other of vehicles) {
    if (other === self || !other.alive) continue;
    if (Math.abs(other.laneOffset - laneOffset) > laneHalfWidth) continue;
    const dist = other.s - self.s;
    // lead is ahead (positive dist). account for vehicle lengths as gap.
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

export function findFollower(
  vehicles: readonly TrafficVehicle[],
  self: TrafficVehicle,
  laneOffset: number,
  laneHalfWidth: number,
): TrafficVehicle | null {
  let bestDist = Number.POSITIVE_INFINITY;
  let best: TrafficVehicle | null = null;
  for (const other of vehicles) {
    if (other === self || !other.alive) continue;
    if (Math.abs(other.laneOffset - laneOffset) > laneHalfWidth) continue;
    const dist = self.s - other.s;
    const gap = dist - (self.spec.length * 0.5 + other.spec.length * 0.5);
    if (gap < 0) continue;
    if (gap < bestDist) {
      bestDist = gap;
      best = other;
    }
  }
  return best;
}

export function laneIsSafe(
  vehicles: readonly TrafficVehicle[],
  self: TrafficVehicle,
  laneOffset: number,
  laneHalfWidth: number,
): boolean {
  for (const other of vehicles) {
    if (other === self || !other.alive) continue;
    if (Math.abs(other.laneOffset - laneOffset) > laneHalfWidth) continue;
    const gapAhead = (other.s - self.s) - (self.spec.length * 0.5 + other.spec.length * 0.5);
    const gapBehind = (self.s - other.s) - (self.spec.length * 0.5 + other.spec.length * 0.5);
    if (gapAhead >= 0 && gapAhead < MOBIL.minGap) return false;
    if (gapBehind >= 0 && gapBehind < MOBIL.minGap) return false;
    // also block if overlapping in s
    if (gapAhead < 0 && gapBehind < 0) return false;
  }
  return true;
}

/**
 * MOBIL decision: returns -1, 0, or 1 lane delta.
 * Uses simplified symmetric incentives (no separate right-lane bias beyond speeds).
 */
export function mobilDecision(
  vehicles: readonly TrafficVehicle[],
  self: TrafficVehicle,
  laneOffsets: readonly number[],
  laneIndex: number,
  laneHalfWidth: number,
): -1 | 0 | 1 {
  if (self.laneChangeT > 0 || self.laneChangeCooldown > 0) return 0;
  const currentOffset = laneOffsets[laneIndex] ?? self.laneOffset;
  const currentLead = findLead(vehicles, self, currentOffset, laneHalfWidth);
  const accCurrent = idmAcceleration(self.speed, self.desiredSpeed, currentLead);
  // Do not lane change if free road ahead.
  if (!currentLead || currentLead.distance > 40) return 0;

  let bestDir: -1 | 0 | 1 = 0;
  let bestAdvantage: number = MOBIL.advantageThreshold;

  const tryDir = (dir: -1 | 1): void => {
    const nextIndex = laneIndex + dir;
    if (nextIndex < 0 || nextIndex >= laneOffsets.length) return;
    const nextOffset = laneOffsets[nextIndex]!;
    if (!laneIsSafe(vehicles, self, nextOffset, laneHalfWidth)) return;

    const newLead = findLead(vehicles, self, nextOffset, laneHalfWidth);
    const accNew = idmAcceleration(self.speed, self.desiredSpeed, newLead);

    // Check new follower safety (the vehicle behind in target lane).
    const newFollower = findFollower(vehicles, self, nextOffset, laneHalfWidth);
    if (newFollower) {
      const followerLeadNow: LeadInfo | null = findLead(vehicles, newFollower, nextOffset, laneHalfWidth);
      const followerAccNow = idmAcceleration(newFollower.speed, newFollower.desiredSpeed, followerLeadNow);
      // After self moves in, follower's lead becomes self.
      const gapAfter = (self.s - newFollower.s) - (self.spec.length * 0.5 + newFollower.spec.length * 0.5);
      const followerLeadAfter: LeadInfo = { distance: Math.max(0.5, gapAfter), approachRate: newFollower.speed - self.speed, leadSpeed: self.speed };
      const followerAccAfter = idmAcceleration(newFollower.speed, newFollower.desiredSpeed, followerLeadAfter);
      if (followerAccAfter < -MOBIL.safeBraking) return;
      // politeness: don't hurt follower too much
      const followerDisadv = followerAccNow - followerAccAfter;
      const advantage = (accNew - accCurrent) - MOBIL.politeness * followerDisadv;
      if (advantage > bestAdvantage) {
        bestAdvantage = advantage;
        bestDir = dir;
      }
      return;
    }

    const advantage = accNew - accCurrent;
    if (advantage > bestAdvantage) {
      bestAdvantage = advantage;
      bestDir = dir;
    }
  };

  // Prefer passing left (dir -1 in our lane indexing? depends). We'll evaluate both.
  // In our convention: laneIndex 0 = inner forward lane (closest to median, leftmost in forward direction) which is faster.
  // So "left" pass means lower index (toward median) = -1. Try faster lane first.
  tryDir(-1);
  tryDir(1);
  // If neither gave advantage, consider moving right when clear (keep-left etiquette mild)
  if (bestDir === 0 && laneIndex < laneOffsets.length - 1) {
    const rightOffset = laneOffsets[laneIndex + 1]!;
    if (laneIsSafe(vehicles, self, rightOffset, laneHalfWidth)) {
      const rightLead = findLead(vehicles, self, rightOffset, laneHalfWidth);
      const accRight = idmAcceleration(self.speed, self.desiredSpeed, rightLead);
      if (accRight >= accCurrent - 0.15 && (!currentLead || currentLead.distance > 25)) {
        // drift right gently when not constrained
        // but only if not much slower
        // skip to avoid pointless weaving
      }
    }
  }
  return bestDir;
}
