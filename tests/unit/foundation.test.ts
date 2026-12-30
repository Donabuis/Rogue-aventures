import { describe, expect, it } from 'vitest';
import { CHUNK_VOLUME, SEA_LEVEL, TICK_RATE } from '../../src/core/constants';
import { Game } from '../../src/core/game';
import { forwardFromYaw, yawFromDir } from '../../src/core/math';
import { Noise } from '../../src/core/noise';
import { Rng, hash2 } from '../../src/core/rng';
import { B, BLOCK_DEFS, blockDef } from '../../src/content/blocks';
import { getStat, setStatMods } from '../../src/sim/stats/stats';

describe('core', () => {
  it('rng is deterministic and uniform enough', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    let sum = 0;
    for (let i = 0; i < 2000; i++) {
      const v = a.next();
      expect(v).toBe(b.next());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 2000).toBeGreaterThan(0.45);
    expect(sum / 2000).toBeLessThan(0.55);
    expect(hash2(1, 5, 9)).toBe(hash2(1, 5, 9));
    expect(hash2(1, 5, 9)).not.toBe(hash2(1, 9, 5));
  });

  it('noise is seeded, bounded and continuous', () => {
    const n = new Noise(7);
    const m = new Noise(7);
    let lo = 1;
    let hi = -1;
    for (let i = 0; i < 3000; i++) {
      const x = i * 0.137;
      const z = i * 0.071;
      const v = n.noise2(x, z);
      expect(v).toBe(m.noise2(x, z));
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      expect(Math.abs(n.noise3(x, z, 1.5))).toBeLessThanOrEqual(1.001);
      expect(Math.abs(v - n.noise2(x + 0.001, z))).toBeLessThan(0.02);
    }
    expect(lo).toBeLessThan(-0.6);
    expect(hi).toBeGreaterThan(0.6);
    expect(lo).toBeGreaterThanOrEqual(-1.001);
    expect(hi).toBeLessThanOrEqual(1.001);
  });

  it('yaw helpers agree with each other', () => {
    for (const yaw of [0, 0.7, -1.9, 3.0]) {
      const f = forwardFromYaw(yaw);
      expect(Math.cos(yawFromDir(f.x, f.z) - yaw)).toBeCloseTo(1, 6);
    }
    expect(forwardFromYaw(0).z).toBeCloseTo(-1);
  });

  it('block table has unique ids and keys', () => {
    const ids = new Set(BLOCK_DEFS.map((d) => d.id));
    const keys = new Set(BLOCK_DEFS.map((d) => d.key));
    expect(ids.size).toBe(BLOCK_DEFS.length);
    expect(keys.size).toBe(BLOCK_DEFS.length);
    expect(blockDef(B.WATER).liquid).toBe(true);
    expect(blockDef(B.BARRIER).solid).toBe(true);
    expect(blockDef(200).key).toBe('unknown');
  });
});

describe('world', () => {
  it('generates deterministic chunks and supports edits, raycasts and reloads', () => {
    const g1 = new Game({ seed: 99 });
    const g2 = new Game({ seed: 99 });
    const a = g1.world.generator.generateChunk(1, -2);
    const b = g2.world.generator.generateChunk(1, -2);
    expect(a.length).toBe(CHUNK_VOLUME);
    let same = a.length === b.length;
    for (let i = 0; same && i < a.length; i++) same = a[i] === b[i];
    expect(same).toBe(true);

    const w = g1.world;
    w.ensureArea(0, 0, 40);
    const spawn = w.generator.findSpawn();
    const gx = Math.floor(spawn.x);
    const gz = Math.floor(spawn.z);
    const top = w.topSolidY(gx, gz);
    expect(top).toBeGreaterThanOrEqual(SEA_LEVEL);
    expect(w.isSolid(gx, top, gz)).toBe(true);
    expect(w.getBlock(gx, top + 1, gz)).toBe(B.AIR);
    expect(w.getBlock(100000, 10, 100000)).toBe(B.BARRIER);

    const hit = w.raycast({ x: gx + 0.5, y: top + 10, z: gz + 0.5 }, { x: 0, y: -1, z: 0 }, 50);
    expect(hit).not.toBeNull();
    expect(hit?.y).toBe(top);
    expect(hit?.ny).toBe(1);
    expect(hit?.dist).toBeCloseTo(9, 5);

    let changed = 0;
    g1.events.on('world:blockChanged', () => changed++);
    expect(w.setBlock(gx, top + 1, gz, B.STONE_BRICKS)).toBe(true);
    expect(changed).toBe(1);
    expect(w.topSolidY(gx, gz)).toBe(top + 1);
    expect(w.setBlock(gx, top + 1, gz, B.AIR)).toBe(true);
    expect(w.topSolidY(gx, gz)).toBe(top);
    w.setBlock(gx, top + 1, gz, B.PLANKS_OAK);
    const edits = w.serializeEdits();
    g2.world.loadEdits(edits);
    g2.world.ensureArea(0, 0, 40);
    expect(g2.world.getBlock(gx, top + 1, gz)).toBe(B.PLANKS_OAK);
  });
});

describe('game', () => {
  it('spawns a player, simulates headlessly and round-trips a save', () => {
    const game = new Game({ seed: 1234 });
    game.world.ensureArea(0, 0, 96);
    const p = game.spawnPlayer({ name: 'Tester', classKey: 'vanguard' });
    expect(game.player).toBe(p);
    expect(p.vitals?.hp).toBe(getStat(p, 'maxHp'));

    const start = { ...p.pos };
    game.input.moveZ = 1;
    game.run(TICK_RATE * 2);
    const moved = Math.hypot(p.pos.x - start.x, p.pos.z - start.z);
    expect(moved).toBeGreaterThan(5);
    expect(p.pos.y).toBe(game.world.surfaceY(p.pos.x, p.pos.z));

    const hpBefore = getStat(p, 'maxHp');
    setStatMods(p, 'test', [{ stat: 'maxHp', add: 50 }, { stat: 'maxHp', pct: 0.1 }]);
    expect(getStat(p, 'maxHp')).toBe(Math.round((hpBefore + 50) * 1.1));

    game.combat.dealDamage(null, p, { amount: 30, type: 'physical' });
    const save = game.save();
    const again = new Game({ seed: 1234 });
    again.load(JSON.parse(JSON.stringify(save)));
    expect(again.player?.player?.name).toBe('Tester');
    expect(again.player?.vitals?.hp).toBeCloseTo(p.vitals?.hp ?? -1, 5);
    expect(again.player?.pos.x).toBeCloseTo(p.pos.x, 6);
    expect(again.time.tick).toBe(game.time.tick);
  });
});
