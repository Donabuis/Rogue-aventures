import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VfxCue } from '../../../core/event-types';
import { ambientRates, MOTE_BUBBLE, MOTE_EMBER, MOTE_FIREFLY, MOTE_GLINT, MOTE_KINDS, MOTE_MIST, MOTE_PETAL, MOTE_SEED, MOTE_SPORE } from './ambient';
import { AURA_BURN, AURA_MARKED, AURA_NONE, AURA_SHIELDED, AURA_STUN, auraOf } from './auras';
import { CUE_NAMES, type CueSink, type KnownVfxName, TELEGRAPH_COLOR, playCue } from './cues';
import { Emitter } from './emitters';
import { INSTANCE_STRIDE, ParticlePool } from './particles';
import { STREAM_COLUMN, STREAM_FIRE, STREAM_HEAL, STREAM_TRAIL } from './streams';
import { SHAPE_CIRCLE, SHAPE_CONE, SHAPE_LINE } from './telegraph-shape';
import { DECAL_RING, DECAL_TELEGRAPH, DECAL_ZONE } from './telegraphs';
import { FxRandom } from './util';

/** Every cue name of the VfxName type, written out: the two checks below fail to compile when the type and the table drift apart. */
const EXPECTED = [
  'hit_spark', 'hit_crit', 'hit_puff', 'dust', 'footstep_dust', 'splash', 'block_break', 'levelup', 'heal', 'pickup', 'spawn_poof', 'death_poof',
  'slash_arc', 'sparkle', 'ember', 'smoke', 'explosion_fire', 'explosion_frost', 'shock_burst', 'nature_burst', 'shadow_burst', 'radiant_burst',
  'magic_ring', 'telegraph_circle', 'telegraph_cone', 'telegraph_line', 'trail', 'float_text', 'beam',
] as const satisfies readonly KnownVfxName[];
const allListed: [Exclude<KnownVfxName, (typeof EXPECTED)[number]>] extends [never] ? true : false = true;
// @ts-expect-error a name outside the type is not a known cue
const notAName: KnownVfxName = 'no_such_cue';

interface Call {
  kind: 'decal' | 'arc' | 'label' | 'stream';
  args: unknown[];
}

function makeSink(): { sink: CueSink; pool: ParticlePool; calls: Call[] } {
  const rng = new FxRandom(5);
  const pool = new ParticlePool(4000, rng);
  const calls: Call[] = [];
  const sink: CueSink = {
    emit: new Emitter(pool, rng),
    decal: (...args) => void calls.push({ kind: 'decal', args }),
    arc: (...args) => void calls.push({ kind: 'arc', args }),
    label: (...args) => void calls.push({ kind: 'label', args }),
    stream: (...args) => void calls.push({ kind: 'stream', args }),
    blockColor: (id, top) => (id === 3 ? (top ? 0x55aa33 : 0x8a5a2b) : -1),
    groundColor: () => 0x6fb04a,
  };
  return { sink, pool, calls };
}

function allFinite(pool: ParticlePool): boolean {
  const out = new Float32Array(pool.capacity * INSTANCE_STRIDE);
  const n = pool.pack(out, 0);
  for (let i = 0; i < n * INSTANCE_STRIDE; i++) if (!Number.isFinite(out[i] as number)) return false;
  return true;
}

const at = { x: 12.5, y: 70, z: -8.5 };

afterEach(() => vi.restoreAllMocks());

describe('vfx cue table', () => {
  it('has an effect for every name in the VfxName type', () => {
    expect(allListed).toBe(true);
    expect(notAName).toBeTypeOf('string');
    expect([...CUE_NAMES].sort()).toEqual([...EXPECTED].sort());
  });

  it('plays every cue with only a name and a position, without warnings', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const name of CUE_NAMES) {
      const { sink, pool, calls } = makeSink();
      playCue(sink, { name, pos: at, text: name === 'float_text' ? 'Hello' : undefined });
      expect(pool.count + calls.length, name).toBeGreaterThan(0);
      expect(allFinite(pool), name).toBe(true);
      for (const call of calls) for (const arg of call.args) if (typeof arg === 'number') expect(Number.isFinite(arg), `${name} ${call.kind}`).toBe(true);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('plays every cue with every field set, with finite results', () => {
    for (const name of CUE_NAMES) {
      const { sink, pool, calls } = makeSink();
      const cue: VfxCue = {
        name, pos: at, dir: { x: 0.6, y: 0, z: 0.8 }, color: 0x33ccff, scale: 2, radius: 4, angle: 1.2, length: 9, duration: 2, text: 'Text', entityId: 4,
        blockId: 3,
      };
      playCue(sink, cue);
      expect(pool.count + calls.length, name).toBeGreaterThan(0);
      expect(pool.count, name).toBeLessThan(700);
      expect(allFinite(pool), name).toBe(true);
    }
  });

  it('survives degenerate fields', () => {
    for (const name of CUE_NAMES) {
      const { sink, pool } = makeSink();
      playCue(sink, { name, pos: at, dir: { x: 0, y: 0, z: 0 }, scale: 0, radius: 0, angle: 0, length: 0, duration: 0, text: '' });
      playCue(sink, { name, pos: at, scale: 1000, radius: 1000, length: 1000, duration: 1000, angle: 100 });
      expect(allFinite(pool), name).toBe(true);
    }
  });

  it('gives an unknown name a small puff and warns once per name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sink, pool, calls } = makeSink();
    playCue(sink, { name: 'made_up_effect', pos: at });
    const first = pool.count;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(12);
    playCue(sink, { name: 'made_up_effect', pos: at });
    expect(pool.count).toBe(first * 2);
    playCue(sink, { name: 'another_made_up_effect', pos: at });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).toContain('made_up_effect');
    expect(calls).toHaveLength(0);
  });
});

describe('vfx cue fields', () => {
  it('draws telegraphs as decals with the cue shape, duration, colour and entity', () => {
    const { sink, calls } = makeSink();
    playCue(sink, { name: 'telegraph_circle', pos: at, radius: 3, duration: 0.8 });
    playCue(sink, { name: 'telegraph_cone', pos: at, dir: { x: 2, y: 0, z: 0 }, radius: 2.6, angle: 1.6, duration: 0.5, color: 0x6cc8ff, entityId: 9 });
    playCue(sink, { name: 'telegraph_line', pos: at, dir: { x: 0, y: 0, z: 1 }, radius: 0.85, length: 11, duration: 0.8 });
    expect(calls.map((c) => c.kind)).toEqual(['decal', 'decal', 'decal']);
    // decal(mode, shape, x, y, z, dx, dz, radius, halfAngle, length, duration, color, entityId)
    expect(calls[0]?.args).toEqual([DECAL_TELEGRAPH, SHAPE_CIRCLE, at.x, at.y, at.z, 0, -1, 3, Math.PI, 0, 0.8, TELEGRAPH_COLOR, -1]);
    expect(calls[1]?.args).toEqual([DECAL_TELEGRAPH, SHAPE_CONE, at.x, at.y, at.z, 1, 0, 2.6, 0.8, 0, 0.5, 0x6cc8ff, 9]);
    expect(calls[2]?.args).toEqual([DECAL_TELEGRAPH, SHAPE_LINE, at.x, at.y, at.z, 0, 1, 0.85, 0, 11, 0.8, TELEGRAPH_COLOR, -1]);
  });

  it('sizes a slash by radius and angle and sweeps it along the direction', () => {
    const { sink, calls } = makeSink();
    playCue(sink, { name: 'slash_arc', pos: at, dir: { x: 0, y: 0, z: -3 }, radius: 3, angle: 2.5, color: 0xff7a2a });
    const arc = calls.find((c) => c.kind === 'arc');
    // arc(x, y, z, dx, dz, radius, angle, color, duration)
    expect(arc?.args.slice(0, 5)).toEqual([at.x, at.y, at.z, 0, -1]);
    expect(arc?.args[5]).toBeGreaterThan(2.5);
    expect(arc?.args[5]).toBeLessThanOrEqual(3);
    expect(arc?.args[6]).toBe(2.5);
    expect(arc?.args[7]).toBe(0xff7a2a);
  });

  it('shows float_text with its text, colour and scale', () => {
    const { sink, calls } = makeSink();
    playCue(sink, { name: 'float_text', pos: at, text: 'Resisted', color: 0x88ccff, scale: 1.5 });
    playCue(sink, { name: 'float_text', pos: at });
    expect(calls).toEqual([{ kind: 'label', args: [at.x, at.y, at.z, 'Resisted', 0x88ccff, 1.5] }]);
  });

  it('makes trails follow their entity and level-ups raise a column and a ring', () => {
    const { sink, calls } = makeSink();
    playCue(sink, { name: 'trail', pos: at, entityId: 3, duration: 0.6 });
    expect(calls[0]?.kind).toBe('stream');
    expect(calls[0]?.args[0]).toBe(STREAM_TRAIL);
    expect(calls[0]?.args[8]).toBe(0.6);
    expect(calls[0]?.args[11]).toBe(3);
    calls.length = 0;
    playCue(sink, { name: 'levelup', pos: at, entityId: 3 });
    expect(calls.some((c) => c.kind === 'stream' && c.args[0] === STREAM_COLUMN && c.args[11] === 3)).toBe(true);
    expect(calls.some((c) => c.kind === 'decal' && c.args[0] === DECAL_RING && c.args[12] === 3)).toBe(true);
    calls.length = 0;
    playCue(sink, { name: 'heal', pos: at, entityId: 5 });
    expect(calls.some((c) => c.kind === 'stream' && c.args[0] === STREAM_HEAL && c.args[11] === 5)).toBe(true);
  });

  it('scales bursts with the cue scale and radius', () => {
    const small = makeSink();
    const big = makeSink();
    playCue(small.sink, { name: 'hit_spark', pos: at, scale: 1 });
    playCue(big.sink, { name: 'hit_spark', pos: at, scale: 3 });
    expect(big.pool.count).toBeGreaterThan(small.pool.count * 2);
    const near = makeSink();
    const wide = makeSink();
    playCue(near.sink, { name: 'explosion_fire', pos: at, radius: 1 });
    playCue(wide.sink, { name: 'explosion_fire', pos: at, radius: 6 });
    expect(wide.pool.count).toBeGreaterThan(near.pool.count);
    // The blast ring on the ground has the cue's radius.
    expect(wide.calls.find((c) => c.kind === 'decal')?.args[7]).toBe(6);
  });

  it('keeps an area with a duration burning and marks it on the ground', () => {
    const { sink, calls } = makeSink();
    playCue(sink, { name: 'explosion_fire', pos: at, radius: 3, duration: 6, color: 0xff7a2a });
    const stream = calls.find((c) => c.kind === 'stream');
    expect(stream?.args[0]).toBe(STREAM_FIRE);
    expect(stream?.args[6]).toBe(3);
    expect(stream?.args[8]).toBe(6);
    const zone = calls.find((c) => c.kind === 'decal' && c.args[0] === DECAL_ZONE);
    expect(zone?.args[1]).toBe(SHAPE_CIRCLE);
    expect(zone?.args[10]).toBe(6);
    // Without a duration it is a single burst.
    calls.length = 0;
    playCue(sink, { name: 'explosion_fire', pos: at, radius: 3 });
    expect(calls.some((c) => c.kind === 'stream')).toBe(false);
    expect(calls.some((c) => c.kind === 'decal' && c.args[0] === DECAL_ZONE)).toBe(false);
  });

  it('follows the entity instead of marking the ground for a status cue', () => {
    const { sink, calls } = makeSink();
    playCue(sink, { name: 'ember', pos: at, entityId: 8, duration: 1.5 });
    expect(calls.find((c) => c.kind === 'stream')?.args[11]).toBe(8);
    expect(calls.some((c) => c.kind === 'decal')).toBe(false);
  });

  it('lays a strip of bursts and a line zone for an area with a length', () => {
    const { sink, pool, calls } = makeSink();
    const single = makeSink();
    playCue(single.sink, { name: 'explosion_frost', pos: at, radius: 1 });
    playCue(sink, { name: 'explosion_frost', pos: at, dir: { x: 1, y: 0, z: 0 }, radius: 1, length: 8, duration: 4 });
    expect(pool.count).toBeGreaterThan(single.pool.count * 3);
    const zone = calls.find((c) => c.kind === 'decal' && c.args[0] === DECAL_ZONE);
    expect(zone?.args[1]).toBe(SHAPE_LINE);
    expect(zone?.args.slice(2, 5)).toEqual([at.x, at.y, at.z]);
    expect(zone?.args[9]).toBe(8);
  });

  it('colours block debris from the block and dust from the ground', () => {
    const { sink, pool } = makeSink();
    playCue(sink, { name: 'block_break', pos: at, blockId: 3 });
    const out = new Float32Array(pool.capacity * INSTANCE_STRIDE);
    const n = pool.pack(out, 0);
    expect(n).toBeGreaterThan(10);
    // Brown sides (0x8a5a2b) and green tops (0x55aa33): red-dominant and green-dominant pieces both appear.
    let brown = 0;
    let green = 0;
    for (let i = 0; i < n; i++) {
      const r = out[i * INSTANCE_STRIDE + 4] as number;
      const g = out[i * INSTANCE_STRIDE + 5] as number;
      if (r > g * 1.5) brown++;
      else if (g > r * 1.5) green++;
    }
    expect(brown).toBeGreaterThan(5);
    expect(green).toBeGreaterThan(0);
  });
});

describe('status auras', () => {
  it('maps the built-in statuses to their auras', () => {
    expect(auraOf('burn')).toBe(AURA_BURN);
    expect(auraOf('stun')).toBe(AURA_STUN);
    expect(auraOf('shielded')).toBe(AURA_SHIELDED);
    expect(auraOf('marked')).toBe(AURA_MARKED);
    expect(auraOf('wellfed')).toBe(AURA_NONE);
    for (const key of ['burn', 'bleed', 'poison', 'chill', 'frozen', 'shock', 'stun', 'root', 'stealth', 'fortified', 'shielded', 'haste', 'regen', 'enraged', 'marked']) {
      expect(auraOf(key), key).not.toBe(AURA_NONE);
    }
  });
});

describe('ambient motes', () => {
  const rates = new Float32Array(MOTE_KINDS);
  const total = (): number => rates.reduce((a, b) => a + b, 0);

  it('brings fireflies out at night and seeds and petals by day in the meadow', () => {
    ambientRates('meadow', 1, false, 0, rates);
    expect(rates[MOTE_FIREFLY]).toBe(0);
    expect(rates[MOTE_SEED]).toBeGreaterThan(0);
    expect(rates[MOTE_PETAL]).toBeGreaterThan(0);
    ambientRates('meadow', 0, false, 0, rates);
    expect(rates[MOTE_FIREFLY]).toBeGreaterThan(0);
    expect(rates[MOTE_PETAL]).toBe(0);
    ambientRates('forest', 0, false, 0, rates);
    expect(rates[MOTE_FIREFLY]).toBeGreaterThan(0);
  });

  it('gives each mood its own motes', () => {
    ambientRates('volcanic', 0.5, false, 0, rates);
    expect(rates[MOTE_EMBER]).toBeGreaterThan(0);
    ambientRates('fey', 0.5, false, 0, rates);
    expect(rates[MOTE_SPORE]).toBeGreaterThan(0);
    ambientRates('snow', 1, false, 0, rates);
    expect(rates[MOTE_GLINT]).toBeGreaterThan(0);
    ambientRates('swamp', 1, false, 0, rates);
    expect(rates[MOTE_MIST]).toBeGreaterThan(0);
    ambientRates('somewhere new', 1, false, 0, rates);
    expect(total()).toBe(0);
  });

  it('shows only bubbles under water and leaves the air to the weather', () => {
    ambientRates('meadow', 1, true, 0, rates);
    expect(rates[MOTE_BUBBLE]).toBeGreaterThan(0);
    expect(total()).toBe(rates[MOTE_BUBBLE]);
    ambientRates('meadow', 1, false, 1, rates);
    expect(total()).toBe(0);
    ambientRates('meadow', 1, false, 0.5, rates);
    const half = total();
    ambientRates('meadow', 1, false, 0, rates);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(total() * 0.5);
    for (const v of rates) expect(Number.isFinite(v)).toBe(true);
  });
});
