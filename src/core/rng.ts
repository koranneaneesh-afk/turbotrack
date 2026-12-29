export type SeedInput = number | string;

/** Deterministic 32-bit FNV-1a hash for string seeds. */
export function hashSeed(seed: SeedInput): number {
  if (typeof seed === "number") {
    if (!Number.isFinite(seed)) return 0x9e3779b9;
    return seed >>> 0;
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Seeded PRNG with small, fast, allocation-free helpers. */
export class Rng {
  private state: number;

  constructor(seed: SeedInput) {
    this.state = hashSeed(seed) || 0x6d2b79f5;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  int(minInclusive: number, maxInclusive: number): number {
    return Math.floor(this.range(minInclusive, maxInclusive + 1));
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    const index = Math.floor(this.next() * items.length);
    return items[Math.min(index, items.length - 1)]!;
  }

  /** Symmetric jitter in [-amount, amount). */
  jitter(amount: number): number {
    return (this.next() * 2 - 1) * amount;
  }

  fork(salt: string | number): Rng {
    return new Rng(`${this.state}:${salt}`);
  }
}

export function createRng(seed: SeedInput): Rng {
  return new Rng(seed);
}
