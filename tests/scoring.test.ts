import { describe, expect, it } from "vitest";
import { ScoreSystem } from "../src/scoring/scoreSystem";

function baseInput(overrides: Partial<Parameters<ScoreSystem["update"]>[0]> = {}): Parameters<ScoreSystem["update"]>[0] {
  return {
    dt: 0.1,
    speedKmh: 120,
    playerX: 0,
    playerZ: 0,
    playerHeading: 0,
    playerForwardX: 0,
    playerForwardZ: 1,
    playerRadius: 1.1,
    distanceDelta: 3.333,
    traffic: [],
    ...overrides,
  };
}

describe("ScoreSystem", () => {
  it("scores distance only above the speed floor", () => {
    const score = new ScoreSystem();
    score.update(baseInput({ speedKmh: 60, distanceDelta: 10 }));
    expect(score.getSnapshot().score).toBe(0);
    score.update(baseInput({ speedKmh: 120, distanceDelta: 10 }));
    expect(score.getSnapshot().score).toBeGreaterThan(0);
  });

  it("awards a near miss and increases multiplier", () => {
    const score = new ScoreSystem();
    // Traffic to the side, player moving past it this frame (lateral gap ~0.9m).
    score.update(baseInput({
      dt: 0.05,
      playerZ: 0,
      traffic: [{
        id: 1, x: 2.9, z: -0.2, length: 4.5, width: 1.8, speed: 20, heading: 0, oncoming: false,
      }],
    }));
    const snap = score.getSnapshot();
    expect(snap.nearMisses).toBe(1);
    expect(snap.multiplier).toBeGreaterThan(1);
    expect(snap.score).toBeGreaterThan(0);
    expect(snap.lastEvent).toBe("NEAR MISS");
  });

  it("awards a tighter close call with more score", () => {
    const loose = new ScoreSystem();
    loose.registerNearMiss(1.0, false, 1);
    const looseScore = loose.getSnapshot().score;

    const tight = new ScoreSystem();
    tight.registerNearMiss(0.5, false, 1);
    const tightScore = tight.getSnapshot().score;

    expect(tightScore).toBeGreaterThan(looseScore);
    expect(tight.getSnapshot().lastEvent).toBe("CLOSE CALL");
  });

  it("awards split bonus for left+right near misses within window", () => {
    const score = new ScoreSystem();
    score.registerNearMiss(0.9, false, -1);
    const afterFirst = score.getSnapshot().score;
    score.registerNearMiss(0.9, false, 1);
    const snap = score.getSnapshot();
    expect(snap.splits).toBe(1);
    expect(snap.lastEvent).toBe("SPLIT!");
    expect(snap.score).toBeGreaterThan(afterFirst + 100);
  });

  it("awards oncoming pass bonus", () => {
    const same = new ScoreSystem();
    same.registerNearMiss(0.9, false, 1);
    const oncoming = new ScoreSystem();
    oncoming.registerNearMiss(0.9, true, 1);
    expect(oncoming.getSnapshot().score).toBeGreaterThan(same.getSnapshot().score);
    expect(oncoming.getSnapshot().oncomingPasses).toBe(1);
    expect(oncoming.getSnapshot().lastEvent).toBe("ONCOMING PASS");
  });

  it("light contact halves multiplier but keeps run alive", () => {
    const score = new ScoreSystem();
    score.update(baseInput());
    score.registerNearMiss(0.9, false, 1);
    const before = score.getSnapshot().multiplier;
    score.registerContact("light", 1.0);
    const snap = score.getSnapshot();
    expect(snap.multiplier).toBeCloseTo(Math.max(1, before * 0.5), 2);
    expect(snap.crashes).toBe(0);
    expect(snap.runEnded).toBe(false);
  });

  it("hard crash banks nothing and third crash ends run", () => {
    const score = new ScoreSystem();
    score.update(baseInput({ distanceDelta: 20 }));
    score.registerNearMiss(0.8, false, 1);
    expect(score.getSnapshot().score).toBeGreaterThan(0);

    score.registerContact("hard", 8);
    expect(score.getSnapshot().score).toBe(0);
    expect(score.getSnapshot().crashes).toBe(1);
    expect(score.getSnapshot().runEnded).toBe(false);

    score.registerContact("hard", 8);
    expect(score.getSnapshot().crashes).toBe(2);
    expect(score.getSnapshot().runEnded).toBe(false);

    score.registerContact("hard", 8);
    const snap = score.getSnapshot();
    expect(snap.crashes).toBe(3);
    expect(snap.runEnded).toBe(true);
    expect(snap.score).toBe(0);
  });

  it("combo decays when no near miss happens", () => {
    const score = new ScoreSystem();
    score.registerNearMiss(0.9, false, 1);
    const start = score.getSnapshot().multiplier;
    for (let i = 0; i < 80; i++) score.update(baseInput({ dt: 0.1, speedKmh: 120, distanceDelta: 0, traffic: [] }));
    expect(score.getSnapshot().multiplier).toBeLessThan(start);
  });

  it("does not score while run has ended", () => {
    const score = new ScoreSystem();
    score.registerContact("hard", 8);
    score.registerContact("hard", 8);
    score.registerContact("hard", 8);
    const ended = score.getSnapshot();
    score.update(baseInput({ distanceDelta: 100 }));
    expect(score.getSnapshot().score).toBe(ended.score);
    expect(score.getSnapshot().distanceM).toBe(ended.distanceM);
  });
});
