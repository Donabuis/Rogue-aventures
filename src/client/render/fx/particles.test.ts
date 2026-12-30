import { describe, expect, it } from 'vitest';
import { Emitter, ST } from './emitters';
import { INSTANCE_STRIDE, P_AXIS, P_COLLIDE, P_STRETCH, ParticlePool, particleStyle } from './particles';
import { FxRandom, linB, linG, linR, mixHex } from './util';

const still = particleStyle({ lifeMin: 1, lifeMax: 1, size0: 0.2, size1: 0.2, sizeJitter: 0 });

/** The x of every packed particle, in pack order. */
function packedX(pool: ParticlePool): number[] {
  const out = new Float32Array(pool.capacity * INSTANCE_STRIDE);
  const n = pool.pack(out, 0);
  return Array.from({ length: n }, (_, i) => out[i * INSTANCE_STRIDE] as number);
}

describe('particle pool', () => {
  it('never holds more than its capacity', () => {
    const pool = new ParticlePool(64, new FxRandom(1));
    for (let i = 0; i < 300; i++) {
      pool.spawn(still, i, 0, 0, 0, 0, 0, 1, 1, 1);
      expect(pool.count).toBeLessThanOrEqual(64);
    }
    expect(pool.count).toBe(64);
    expect(packedX(pool)).toHaveLength(64);
  });

  it('recycles the oldest particle first', () => {
    const pool = new ParticlePool(4, new FxRandom(1));
    for (let i = 0; i < 4; i++) pool.spawn(still, i, 0, 0, 0, 0, 0, 1, 1, 1);
    pool.spawn(still, 4, 0, 0, 0, 0, 0, 1, 1, 1);
    expect(packedX(pool)).toEqual([1, 2, 3, 4]);
    pool.spawn(still, 5, 0, 0, 0, 0, 0, 1, 1, 1);
    pool.spawn(still, 6, 0, 0, 0, 0, 0, 1, 1, 1);
    expect(packedX(pool)).toEqual([3, 4, 5, 6]);
  });

  it('frees particles when their life runs out and reuses the slots', () => {
    const pool = new ParticlePool(8, new FxRandom(1));
    const brief = particleStyle({ lifeMin: 0.2, lifeMax: 0.2 });
    for (let i = 0; i < 5; i++) pool.spawn(brief, i, 0, 0, 0, 0, 0, 1, 1, 1);
    pool.spawn(still, 9, 0, 0, 0, 0, 0, 1, 1, 1);
    pool.update(0.25, null, 0, 0);
    expect(pool.count).toBe(1);
    expect(packedX(pool)).toEqual([9]);
    for (let i = 0; i < 7; i++) pool.spawn(still, 20 + i, 0, 0, 0, 0, 0, 1, 1, 1);
    expect(pool.count).toBe(8);
    pool.update(2, null, 0, 0);
    expect(pool.count).toBe(0);
    expect(packedX(pool)).toEqual([]);
  });

  it('moves with velocity, gravity and drag, and bounces on solid ground', () => {
    const pool = new ParticlePool(4, new FxRandom(1));
    const stone = particleStyle({ lifeMin: 5, lifeMax: 5, size0: 0.2, size1: 0.2, sizeJitter: 0, gravity: 20, bounce: 0.5, flags: P_COLLIDE });
    pool.spawn(stone, 0.5, 3, 0.5, 1, 0, 0, 1, 1, 1);
    const out = new Float32Array(4 * INSTANCE_STRIDE);
    let lowest = Infinity;
    let rose = false;
    let last = 3;
    for (let i = 0; i < 240; i++) {
      pool.update(1 / 60, (_x, y) => y < 1, 0, 0);
      pool.pack(out, 0);
      const y = out[1] as number;
      lowest = Math.min(lowest, y);
      if (y > last + 1e-4 && i > 10) rose = true;
      last = y;
    }
    // The ground is the top of the block at y = 0; the particle rests half its size above it and never sinks in.
    expect(lowest).toBeGreaterThanOrEqual(1.1 - 1e-4);
    expect(rose).toBe(true);
    expect(last).toBeCloseTo(1.1, 2);
    expect(out[0]).toBeGreaterThan(0.5);
  });

  it('keeps world positions when the origin moves', () => {
    const pool = new ParticlePool(4, new FxRandom(1));
    pool.spawn(still, 100000.5, 70, -40000.25, 0, 0, 0, 1, 1, 1);
    pool.rebase(100000, 0, -40000);
    const out = new Float32Array(4 * INSTANCE_STRIDE);
    pool.pack(out, 0);
    expect((out[0] as number) + pool.originX).toBeCloseTo(100000.5, 3);
    expect((out[2] as number) + pool.originZ).toBeCloseTo(-40000.25, 3);
    pool.spawn(still, 100001.125, 70, -40000, 0, 0, 0, 1, 1, 1);
    pool.pack(out, 0);
    expect(out[INSTANCE_STRIDE]).toBeCloseTo(1.125, 5);
  });

  it('writes streaks along the velocity and boxes along their axis', () => {
    const pool = new ParticlePool(4, new FxRandom(1));
    pool.spawn(particleStyle({ stretch: 0.1, flags: P_STRETCH }), 0, 0, 0, 10, 0, 0, 1, 1, 1);
    pool.setAxis(pool.spawn(particleStyle({ flags: P_AXIS }), 0, 0, 0, 0, 0, 0, 1, 1, 1), 0, 3, 0);
    const out = new Float32Array(4 * INSTANCE_STRIDE);
    expect(pool.pack(out, 0)).toBe(2);
    expect(out[8]).toBeCloseTo(1);
    expect(out[INSTANCE_STRIDE + 9]).toBeCloseTo(3);
  });
});

describe('emitter recipes', () => {
  it('produce finite positions, sizes and colours through their whole life', () => {
    const rng = new FxRandom(7);
    const pool = new ParticlePool(4000, rng);
    const emit = new Emitter(pool, rng);
    const styles = Object.values(ST);
    for (let round = 0; round < 12; round++) {
      const st = styles[round % styles.length] as (typeof styles)[number];
      emit.sphere(st, 5, 70, -3, 12, 0, 8, 2, 0.4, 1, 0.5, 0.2, 1.5);
      emit.ring(st, 5, 70, -3, 12, 0, 4, 2, 1, 1, 1);
      emit.ring(st, 5, 70, -3, 12, 3, -2, 0, 1, 1, 1);
      emit.disc(st, 5, 70, -3, 12, 0, 0, 0, 0, 1, 1, 1);
      emit.cone(st, 5, 70, -3, 0, 0, 0, 6, 1, 4, 0, 1, 1, 1);
      emit.cone(st, 5, 70, -3, 0, 1, 0, 6, 1, 4, 0.8, 1, 1, 1);
      emit.line(st, 5, 70, -3, 5, 70, -3, 6, 0.1, 1, 1, 1, 1);
      emit.segment(st, 5, 70, -3, 5, 70, -3, 1, 1, 1);
      emit.bolt(st, 5, 70, -3, 9, 71, -3, 4, 0.5, 1, 1, 1);
      emit.plus(ST.plus, 5, 70, -3, 0, 1, 0, 0.2, 0, 1, 0);
      emit.hex(st, 5, 70, -3, 0, 0, 0, 0xff8800);
    }
    expect(pool.count).toBeGreaterThan(500);
    const out = new Float32Array(pool.capacity * INSTANCE_STRIDE);
    for (let step = 0; step < 40; step++) {
      pool.update(step === 0 ? 0 : 0.05, (_x, y) => y < 69, 0.6, 0.2);
      const n = pool.pack(out, 0);
      for (let i = 0; i < n * INSTANCE_STRIDE; i++) {
        if (!Number.isFinite(out[i] as number)) throw new Error(`non-finite instance value at step ${step}, float ${i % INSTANCE_STRIDE}`);
      }
      if (n > 0) for (const v of [pool.minX, pool.minY, pool.minZ, pool.maxX, pool.maxY, pool.maxZ]) expect(Number.isFinite(v)).toBe(true);
      // Sizes and opacity never go negative.
      for (let i = 0; i < n; i++) {
        expect(out[i * INSTANCE_STRIDE + 3]).toBeGreaterThanOrEqual(0);
        expect(out[i * INSTANCE_STRIDE + 7]).toBeGreaterThanOrEqual(-1e-6);
      }
    }
    expect(pool.count).toBe(0);
  });

  it('spreads a ring evenly and a bolt from end to end', () => {
    const rng = new FxRandom(3);
    const pool = new ParticlePool(64, rng);
    const emit = new Emitter(pool, rng);
    emit.ring(still, 10, 5, 10, 16, 2, 0, 0, 1, 1, 1);
    const out = new Float32Array(64 * INSTANCE_STRIDE);
    let n = pool.pack(out, 0);
    expect(n).toBe(16);
    for (let i = 0; i < n; i++) expect(Math.hypot((out[i * INSTANCE_STRIDE] as number) - 10, (out[i * INSTANCE_STRIDE + 2] as number) - 10)).toBeCloseTo(2, 4);
    pool.clear();
    emit.bolt(particleStyle({ flags: P_AXIS }), 0, 0, 0, 8, 0, 0, 4, 0.3, 1, 1, 1);
    n = pool.pack(out, 0);
    expect(n).toBe(4);
    // The pieces join up: their axes add up to the whole span.
    let sum = 0;
    for (let i = 0; i < n; i++) sum += out[i * INSTANCE_STRIDE + 8] as number;
    expect(sum).toBeCloseTo(8, 4);
  });
});

describe('fx utilities', () => {
  it('converts sRGB colours to linear light', () => {
    expect(linR(0xff0000)).toBe(1);
    expect(linG(0xff0000)).toBe(0);
    expect(linB(0x0000ff)).toBe(1);
    expect(linG(0x008000)).toBeCloseTo(0.2158, 3);
    expect(mixHex(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(mixHex(0x102030, 0x405060, 0)).toBe(0x102030);
  });

  it('turns fractional rates into whole counts with the right average', () => {
    const rng = new FxRandom(11);
    let total = 0;
    for (let i = 0; i < 20000; i++) {
      const n = rng.count(0.3);
      expect(n === 0 || n === 1).toBe(true);
      total += n;
    }
    expect(total / 20000).toBeCloseTo(0.3, 1);
    expect(rng.count(2)).toBe(2);
    for (let i = 0; i < 1000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
