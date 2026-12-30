import { TUNING } from "../config/tuning";

export interface ScoreConfig {
  readonly minSpeedKmh: number;
  readonly basePointsPerMeter: number;
  readonly speedScale: number;
  readonly comboDecayPerSecond: number;
  readonly comboDecayBelowFloor: number;
  readonly comboFloorKmh: number;
  readonly nearMissGap: number;
  readonly nearMissMinClosingSpeed: number;
  readonly nearMissBase: number;
  readonly nearMissTightGap: number;
  readonly nearMissTightBonus: number;
  readonly splitWindowSeconds: number;
  readonly splitBonus: number;
  readonly oncomingBonus: number;
  readonly maxMultiplier: number;
  readonly multiplierPerNearMiss: number;
  readonly lightContactMultiplierFactor: number;
  readonly hardCrashNormalImpulse: number;
  readonly maxCrashes: number;
  readonly comboMaxTime: number;
}

export const DEFAULT_SCORE_CONFIG: ScoreConfig = TUNING.scoring;

export interface ScoreSnapshot {
  readonly score: number;
  readonly bankedScore: number;
  readonly multiplier: number;
  readonly comboTime: number;
  readonly comboMaxTime: number;
  readonly crashes: number;
  readonly maxCrashes: number;
  readonly nearMisses: number;
  readonly splits: number;
  readonly oncomingPasses: number;
  readonly topSpeedKmh: number;
  readonly distanceM: number;
  readonly runEnded: boolean;
  readonly lastEvent: string | null;
  readonly lastEventAge: number;
}

export interface TrafficPassCandidate {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly width: number;
  readonly speed: number;
  readonly heading: number;
  readonly oncoming: boolean;
}

export interface ScoreUpdateInput {
  readonly dt: number;
  readonly speedKmh: number;
  readonly playerX: number;
  readonly playerZ: number;
  readonly playerHeading: number;
  readonly playerForwardX: number;
  readonly playerForwardZ: number;
  readonly playerRadius: number;
  readonly distanceDelta: number;
  readonly traffic: readonly TrafficPassCandidate[];
}

function lateralGap(playerRadius: number, trafficWidth: number, lateralDistance: number): number {
  return lateralDistance - playerRadius - trafficWidth * 0.5;
}

export class ScoreSystem {
  readonly config: ScoreConfig;
  private score = 0;
  private bankedScore = 0;
  private multiplier = 1;
  private comboTime = 0;
  private crashes = 0;
  private nearMisses = 0;
  private splits = 0;
  private oncomingPasses = 0;
  private topSpeedKmh = 0;
  private distanceM = 0;
  private runEnded = false;
  private lastEvent: string | null = null;
  private lastEventAge = 999;
  private readonly passed = new Set<number>();
  private lastNearMissSide: -1 | 0 | 1 = 0;
  private lastNearMissTime = -999;
  private elapsed = 0;

  constructor(config: ScoreConfig = DEFAULT_SCORE_CONFIG) {
    this.config = config;
  }

  resetRun(): void {
    this.score = 0;
    this.multiplier = 1;
    this.comboTime = 0;
    this.crashes = 0;
    this.nearMisses = 0;
    this.splits = 0;
    this.oncomingPasses = 0;
    this.topSpeedKmh = 0;
    this.distanceM = 0;
    this.runEnded = false;
    this.lastEvent = null;
    this.lastEventAge = 999;
    this.passed.clear();
    this.lastNearMissSide = 0;
    this.lastNearMissTime = -999;
    this.elapsed = 0;
  }

  getSnapshot(): ScoreSnapshot {
    return {
      score: Math.floor(this.score),
      bankedScore: Math.floor(this.bankedScore),
      multiplier: this.multiplier,
      comboTime: this.comboTime,
      comboMaxTime: this.config.comboMaxTime,
      crashes: this.crashes,
      maxCrashes: this.config.maxCrashes,
      nearMisses: this.nearMisses,
      splits: this.splits,
      oncomingPasses: this.oncomingPasses,
      topSpeedKmh: this.topSpeedKmh,
      distanceM: this.distanceM,
      runEnded: this.runEnded,
      lastEvent: this.lastEvent,
      lastEventAge: this.lastEventAge,
    };
  }

  private announce(message: string): void {
    this.lastEvent = message;
    this.lastEventAge = 0;
  }

  private addScore(points: number): void {
    if (this.runEnded) return;
    this.score += points * this.multiplier;
  }

  private bumpMultiplier(amount: number): void {
    this.multiplier = Math.min(this.config.maxMultiplier, Math.round((this.multiplier + amount) * 100) / 100);
    this.comboTime = this.config.comboMaxTime;
  }

  registerNearMiss(gap: number, oncoming: boolean, side: -1 | 0 | 1): void {
    if (this.runEnded) return;
    this.nearMisses += 1;
    const tight = gap <= this.config.nearMissTightGap;
    let points = this.config.nearMissBase + (tight ? this.config.nearMissTightBonus : 0);
    let label = tight ? "CLOSE CALL" : "NEAR MISS";
    if (oncoming) {
      points += this.config.oncomingBonus;
      this.oncomingPasses += 1;
      label = "ONCOMING PASS";
    }
    this.addScore(points);
    this.bumpMultiplier(this.config.multiplierPerNearMiss + (tight ? 0.1 : 0));

    const now = this.elapsed;
    if (side !== 0 && this.lastNearMissSide !== 0 && side !== this.lastNearMissSide && (now - this.lastNearMissTime) <= this.config.splitWindowSeconds) {
      this.splits += 1;
      this.addScore(this.config.splitBonus);
      this.bumpMultiplier(0.25);
      this.announce("SPLIT!");
    } else {
      this.announce(label);
    }
    this.lastNearMissSide = side;
    this.lastNearMissTime = now;
  }

  registerContact(severity: "light" | "hard", impactSpeedMps: number): void {
    if (this.runEnded) return;
    if (severity === "hard" || impactSpeedMps >= this.config.hardCrashNormalImpulse) {
      this.crashes += 1;
      this.score = 0;
      this.multiplier = 1;
      this.comboTime = 0;
      this.lastNearMissSide = 0;
      this.announce(this.crashes >= this.config.maxCrashes ? "RUN WRECKED" : `CRASH ${this.crashes}/${this.config.maxCrashes}`);
      if (this.crashes >= this.config.maxCrashes) {
        this.runEnded = true;
      }
      return;
    }
    this.multiplier = Math.max(1, Math.round(this.multiplier * this.config.lightContactMultiplierFactor * 100) / 100);
    this.comboTime = Math.min(this.comboTime, 1.2);
    this.announce("CONTACT");
  }

  bankRun(reason = "BANKED"): boolean {
    if (this.runEnded && this.score <= 0) return false;
    if (this.score > 0) {
      this.bankedScore = Math.max(this.bankedScore, Math.floor(this.score));
      this.score = 0;
      this.multiplier = 1;
      this.comboTime = 0;
      this.runEnded = true;
      this.announce(reason);
      return true;
    }
    this.runEnded = true;
    this.announce(reason);
    return false;
  }

  update(input: ScoreUpdateInput): void {
    this.elapsed += input.dt;
    this.lastEventAge += input.dt;
    if (input.speedKmh > this.topSpeedKmh) this.topSpeedKmh = input.speedKmh;
    if (!this.runEnded) this.distanceM += Math.max(0, input.distanceDelta);

    if (this.runEnded) return;

    if (input.speedKmh >= this.config.minSpeedKmh && input.distanceDelta > 0) {
      const speedFactor = 1 + Math.max(0, (input.speedKmh - this.config.minSpeedKmh) * 0.001) * (this.config.speedScale * 100);
      this.addScore(input.distanceDelta * this.config.basePointsPerMeter * speedFactor);
    }

    if (this.comboTime > 0) {
      const decay = input.speedKmh < this.config.comboFloorKmh ? this.config.comboDecayBelowFloor : this.config.comboDecayPerSecond;
      this.comboTime = Math.max(0, this.comboTime - decay * input.dt);
      if (this.comboTime === 0) {
        this.multiplier = Math.max(1, Math.round((this.multiplier - 0.35) * 100) / 100);
        if (this.multiplier > 1) this.comboTime = 1.2;
        else this.lastNearMissSide = 0;
      }
    } else {
      this.multiplier = Math.max(1, this.multiplier);
    }

    const fx = input.playerForwardX;
    const fz = input.playerForwardZ;
    const rx = -fz;
    const rz = fx;
    for (const t of input.traffic) {
      if (this.passed.has(t.id)) continue;
      const dx = t.x - input.playerX;
      const dz = t.z - input.playerZ;
      const longitudinal = dx * fx + dz * fz;
      const lateral = dx * rx + dz * rz;
      const aheadWindow = t.length * 0.5 + 2.5;
      const behindWindow = -(t.length * 0.5 + input.playerRadius + 0.8);
      if (longitudinal < -120) {
        this.passed.add(t.id);
        continue;
      }
      if (longitudinal > aheadWindow) continue;

      const gap = lateralGap(input.playerRadius, t.width, Math.abs(lateral));
      const closing = t.oncoming ? (input.speedKmh / 3.6 + t.speed) : Math.abs(input.speedKmh / 3.6 - t.speed);
      const inPassWindow = longitudinal <= aheadWindow && longitudinal >= behindWindow;
      if (inPassWindow && gap >= -0.01 && gap <= this.config.nearMissGap && closing >= this.config.nearMissMinClosingSpeed && input.speedKmh >= this.config.minSpeedKmh) {
        this.passed.add(t.id);
        const side: -1 | 0 | 1 = lateral < 0 ? -1 : 1;
        this.registerNearMiss(gap, t.oncoming, side);
      } else if (longitudinal < behindWindow) {
        this.passed.add(t.id);
      } else if (inPassWindow && gap < -0.05) {
        this.passed.add(t.id);
      }
    }
  }
}
