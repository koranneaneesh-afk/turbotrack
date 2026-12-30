export interface LeaderboardEntry {
  readonly score: number;
  readonly topSpeedKmh: number;
  readonly nearMisses: number;
  readonly distanceM: number;
  readonly date: string;
}

const MAX_ENTRIES = 10;

function key(carId: string): string {
  return `mv.leaderboard.${carId}`;
}

function safeParse(raw: string | null): LeaderboardEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is LeaderboardEntry =>
        !!v && typeof v === "object"
          && typeof (v as LeaderboardEntry).score === "number"
          && typeof (v as LeaderboardEntry).topSpeedKmh === "number"
          && typeof (v as LeaderboardEntry).nearMisses === "number"
          && typeof (v as LeaderboardEntry).distanceM === "number"
          && typeof (v as LeaderboardEntry).date === "string")
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

export function loadLeaderboard(carId: string): LeaderboardEntry[] {
  try {
    return safeParse(localStorage.getItem(key(carId)));
  } catch {
    return [];
  }
}

export function saveScore(carId: string, entry: LeaderboardEntry): LeaderboardEntry[] {
  const entries = [...loadLeaderboard(carId), entry]
    .sort((a, b) => b.score - a.score || b.topSpeedKmh - a.topSpeedKmh)
    .slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(key(carId), JSON.stringify(entries));
  } catch {
    // ignore storage failures
  }
  return entries;
}

export function bestScore(entries: readonly LeaderboardEntry[]): number {
  return entries.length > 0 ? entries[0]!.score : 0;
}
