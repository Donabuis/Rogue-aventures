/** Deterministic hashing and seeded random numbers. Never use Math.random() in the simulation. */

/** 32-bit integer mix (murmur3 finalizer). Returns an unsigned 32-bit integer. */
export function hash32(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return (n ^ (n >>> 16)) >>> 0;
}

/** Hash of (seed, x, z) to an unsigned 32-bit integer. Order-independent world features use this. */
export function hash2(seed: number, x: number, z: number): number {
  let h = seed | 0;
  h = Math.imul(h ^ (x | 0), 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15) ^ (z | 0), 0x85ebca77);
  return hash32(h);
}

export function hash3(seed: number, x: number, y: number, z: number): number {
  let h = seed | 0;
  h = Math.imul(h ^ (x | 0), 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15) ^ (y | 0), 0x85ebca77);
  h = Math.imul(h ^ (h >>> 13) ^ (z | 0), 0xc2b2ae3d);
  return hash32(h);
}

/** FNV-1a string hash to an unsigned 32-bit integer. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Map an unsigned 32-bit hash to [0, 1). */
export const hashToFloat = (h: number): number => (h >>> 0) / 4294967296;

/** [0, 1) pseudo-random value that depends only on (seed, x, z). */
export const rand2 = (seed: number, x: number, z: number): number => hashToFloat(hash2(seed, x, z));
export const rand3 = (seed: number, x: number, y: number, z: number): number => hashToFloat(hash3(seed, x, y, z));

/** Small fast seeded generator (mulberry32). State is a single integer, so it serializes trivially. */
export class Rng {
  state: number;

  constructor(seed: number | string) {
    this.state = (typeof seed === 'string' ? hashString(seed) : seed) >>> 0;
    if (this.state === 0) this.state = 0x6d2b79f5;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return Math.floor(min + (max - min + 1) * this.next());
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick on empty array');
    return items[Math.floor(this.next() * items.length)] as T;
  }

  /** Weighted pick. Items with weight <= 0 are never chosen. */
  weighted<T>(items: readonly T[], weight: (item: T) => number): T {
    let total = 0;
    for (const it of items) total += Math.max(0, weight(it));
    if (total <= 0) return this.pick(items);
    let r = this.next() * total;
    for (const it of items) {
      r -= Math.max(0, weight(it));
      if (r < 0) return it;
    }
    return items[items.length - 1] as T;
  }

  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = items[i] as T;
      items[i] = items[j] as T;
      items[j] = tmp;
    }
    return items;
  }

  /** Approximately normal value (mean 0, sd 1) from three uniforms. */
  gauss(): number {
    return (this.next() + this.next() + this.next() - 1.5) * 2;
  }

  /** Independent child generator derived from this seed state and a label. Does not advance this generator. */
  fork(label: string | number): Rng {
    const h = typeof label === 'string' ? hashString(label) : label >>> 0;
    return new Rng(hash32(this.state ^ h));
  }
}
