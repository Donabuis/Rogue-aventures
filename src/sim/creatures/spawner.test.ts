import { describe, expect, it } from 'vitest';
import { TICK_DT } from '../../core/constants';
import type { Entity } from '../../core/entity';
import { Game } from '../../core/game';
import { creatures } from '../../content';
import { RANK_MUL, WORLD_TIER_LEVELS, creatureArmorPerLevel, creatureHpMul, creaturePowerMul } from '../balance';
import { isNight } from '../core-systems';
import { MOVE } from '../physics/tuning';
import { AI_TUNING } from './ai';
import { CREATURES } from './content/creatures';
import { ELITE_PREFIXES, SPAWN_TUNING } from './spawner';
import type { CreatureDef, CreatureRank } from './types';

const SEED = 1337;
const T = SPAWN_TUNING;
const NOON = 0.5;
const MIDNIGHT = 0;
/** Zone centres of world 1337: the safe starting meadow, a level 4 meadow, a pinewood, an ocean and the shardlands. */
const START = { x: 0, z: 0 };
const WILD_MEADOW = { x: -179, z: -289 };
const PINEWOOD = { x: 318, z: 61 };
const OCEAN = { x: 267, z: -748 };

interface Spawned {
  e: Entity;
  def: CreatureDef;
  /** Horizontal distance from the player and bearing cosine against the camera when it appeared. */
  dist: number;
  facing: number;
  time: number;
}

interface Scene {
  game: Game;
  player: Entity;
  spawned: Spawned[];
  /** Advance only the ambient spawner, so creatures stay where they were put. */
  run(seconds: number, each?: () => void): void;
  alive(): Entity[];
}

function scene(at: { x: number; z: number }, dayTime = NOON, radius = 92, seed = SEED): Scene {
  const game = new Game({ seed });
  game.world.ensureArea(at.x, at.z, radius);
  const player = game.spawnPlayer({ name: 'Tester', classKey: 'vanguard' }, { x: at.x + 0.5, y: game.world.surfaceY(at.x, at.z), z: at.z + 0.5 });
  game.time.dayTime = dayTime;
  game.input.aimDir.x = 1;
  game.input.aimDir.y = 0;
  game.input.aimDir.z = 0;
  const spawned: Spawned[] = [];
  game.events.on('entity:added', ({ entity: e }) => {
    const def = creatures.find(e.def);
    if (e.kind !== 'creature' || !def) return;
    const dx = e.pos.x - player.pos.x;
    const dz = e.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dz);
    spawned.push({ e, def, dist, facing: dist > 0 ? dx / dist : 0, time: game.time.elapsed });
  });
  const spawner = game.getSystem('spawner');
  if (!spawner) throw new Error('spawner is not installed');
  return {
    game, player, spawned,
    run(seconds, each): void {
      for (let i = Math.round(seconds / TICK_DT); i > 0; i--) {
        game.entities.beginTick(TICK_DT);
        spawner.update(TICK_DT);
        game.entities.endTick();
        game.time.tick++;
        game.time.elapsed += TICK_DT;
        each?.();
      }
    },
    alive: () => game.entities.ofKind('creature'),
  };
}

const isHostile = (e: Entity): boolean => e.combat?.team === 'hostile';
const cellOf = (e: Entity): string => `cell:${Math.floor(e.pos.x / T.cell)}:${Math.floor(e.pos.z / T.cell)}`;

describe('spawnCreature', () => {
  it('builds a complete creature from its definition', () => {
    const { game } = scene(START);
    const def = creatures.find('hedgeprowler')!;
    const at = game.physics.findStandable(12.5, 3.5)!;
    const e = game.spawner.spawnCreature('hedgeprowler', at, { level: 1, yaw: 1.25, spawnId: 'camp:7' })!;
    expect(e.kind).toBe('creature');
    expect(e.def).toBe('hedgeprowler');
    expect(e.name).toBe('Hedge Prowler');
    expect(e.persistent).toBe(false);
    expect(e.pos).toEqual(at);
    expect(e.yaw).toBe(1.25);
    expect(e.body).toMatchObject({ radius: def.body.radius, height: def.body.height, gravityScale: 1, canFly: false, pushable: true });
    expect(e.body!.walkSpeed * MOVE.sprintMul).toBeCloseTo(def.speed, 5);
    expect(e.intent).toMatchObject({ x: 0, z: 0, jump: false, faceYaw: null });
    expect(e.stats!.final.maxHp).toBe(55);
    expect(e.stats!.final.power).toBeCloseTo(10, 5);
    expect(e.stats!.final.maxMp).toBe(0);
    expect(e.vitals!.hp).toBe(55);
    expect(e.combat).toMatchObject({ team: 'hostile', poise: 100, action: null, targetId: null });
    expect(e.ai).toMatchObject({ archetype: 'melee', state: 'idle', home: at, targetId: null, aggroRange: def.aggroRange, leashRange: def.leashRange });
    expect(e.creature).toEqual({ level: 1, rank: 'normal', spawnId: 'camp:7', ownerId: null, petXp: 0, petName: null, idleTime: 0 });
    expect(e.visual).toMatchObject({ model: 'hound', scale: 1, colors: def.colors, opacity: 1, hidden: false, locomotion: 'idle' });
    expect(e.visual!.colors).not.toBe(def.colors);
    expect(JSON.parse(JSON.stringify(e))).toEqual(e);
  });

  it('sets team by temperament and the body by locomotion', () => {
    const { game, player } = scene(START);
    const at = game.physics.findStandable(10.5, 6.5)!;
    const air = { x: at.x, y: at.y + 8, z: at.z };
    const make = (key: string, pos = at, ownerId?: number): Entity => game.spawner.spawnCreature(key, pos, { level: 1, ownerId })!;
    for (const def of CREATURES) {
      const e = make(def.key, def.locomotion === 'ground' || def.locomotion === 'hopping' || def.locomotion === 'amphibious' ? at : air);
      expect(e.combat?.team, def.key).toBe(def.temperament === 'aggressive' ? 'hostile' : 'neutral');
      expect(e.body?.canFly, def.key).toBe(def.locomotion === 'flying');
      expect(e.body?.gravityScale, def.key).toBe(def.locomotion === 'flying' || def.locomotion === 'swimming' ? 0 : 1);
      expect(e.ai?.state, def.key).toBe(def.behavior === 'ambusher' ? 'dormant' : 'idle');
      expect(e.visual?.opacity, def.key).toBe(def.behavior === 'ambusher' ? AI_TUNING.dormantOpacity : 1);
      expect(e.creature?.rank, def.key).toBe(def.rank ?? 'normal');
      expect(e.body!.radius, def.key).toBeCloseTo(def.body.radius, 5);
      expect(e.body!.height, def.key).toBeCloseTo(def.body.height, 5);
    }
    // Pets fight for the player; a champion's summons fight for the champion.
    expect(make('hedgeprowler', at, player.id).combat?.team).toBe('friendly');
    const boss = make('grandbough');
    const minion = make('cloudfleece', at, boss.id);
    expect(minion.combat?.team).toBe('hostile');
    expect(minion.creature?.ownerId).toBe(boss.id);
  });

  it('returns null for unknown kinds and unloaded positions, and stands a buried spawn on the ground', () => {
    const { game } = scene(START);
    const at = game.physics.findStandable(8.5, 8.5)!;
    expect(game.spawner.spawnCreature('no_such_creature', at)).toBeNull();
    expect(game.spawner.spawnCreature('hedgeprowler', { x: 5000.5, y: 80, z: 5000.5 })).toBeNull();
    const buried = game.spawner.spawnCreature('hedgeprowler', { x: at.x, y: at.y - 2, z: at.z }, { level: 1 })!;
    expect(buried.pos.y).toBe(at.y);
    expect(game.physics.isBoxFree(buried.pos, buried.body!.radius, buried.body!.height)).toBe(true);
  });

  it('scales health, power and armour by level and rank as balance.ts says', () => {
    const { game } = scene(START);
    const at = game.physics.findStandable(6.5, 10.5)!;
    const ranks: CreatureRank[] = ['normal', 'elite', 'champion', 'boss'];
    for (const key of ['hedgeprowler', 'basalthulk', 'dewblob', 'thornhide', 'dunedome']) {
      const def = creatures.find(key)!;
      for (const level of [1, 10, 30]) {
        for (const rank of ranks) {
          const e = game.spawner.spawnCreature(key, at, { level, rank })!;
          const mul = RANK_MUL[rank];
          const label = `${key} L${level} ${rank}`;
          expect(e.stats!.final.maxHp, label).toBe(Math.round(def.stats.maxHp! * creatureHpMul(level) * mul.hp));
          expect(e.vitals!.hp, label).toBe(e.stats!.final.maxHp);
          expect(e.stats!.final.power, label).toBeCloseTo(def.stats.power! * creaturePowerMul(level) * mul.power, 6);
          expect(e.stats!.final.armor, label).toBeCloseTo((def.stats.armor ?? 0) + creatureArmorPerLevel * (level - 1), 6);
          // Rank toughens the pool when poise damage is taken (combat/damage.ts), not a second time here.
          expect(e.combat!.poise, label).toBe(100);
          expect(e.creature, label).toMatchObject({ level, rank });
          game.entities.remove(e);
        }
      }
    }
    // The spine itself: a standard enemy at levels 1, 10 and 30.
    const hp = (level: number): number => game.spawner.spawnCreature('hedgeprowler', at, { level })!.stats!.final.maxHp as number;
    expect([hp(1), hp(10), hp(30)]).toEqual([55, 243, 661]);
  });

  it('marks elites with a name prefix and a larger body, and champions by their definition', () => {
    const { game } = scene(START);
    const at = game.physics.findStandable(6.5, 12.5)!;
    const def = creatures.find('hedgeprowler')!;
    const elite = game.spawner.spawnCreature('hedgeprowler', at, { level: 5, rank: 'elite' })!;
    const [prefix, ...rest] = elite.name.split(' ');
    expect(ELITE_PREFIXES as readonly string[]).toContain(prefix);
    expect(rest.join(' ')).toBe(def.name);
    expect(elite.visual!.scale).toBeCloseTo(def.scale * T.eliteScale, 6);
    expect(elite.body!.height).toBeCloseTo(def.body.height * T.eliteScale, 6);
    const champion = game.spawner.spawnCreature('thornhide', at, { level: 5 })!;
    expect(champion.creature?.rank).toBe('champion');
    expect(champion.name).toBe('Old Thornhide');
    expect(champion.combat?.poise).toBe(100);
  });
});

describe('levelAt', () => {
  it('is the zone level with a spread of -1 to +2, never below 1, and follows the world tier', () => {
    const { game, player } = scene(WILD_MEADOW, NOON, 40);
    const zone = game.world.generator.zoneAt(WILD_MEADOW.x, WILD_MEADOW.z);
    expect(zone.level).toBe(4);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) seen.add(game.spawner.levelAt(WILD_MEADOW.x, WILD_MEADOW.z));
    expect([...seen].sort((a, b) => a - b)).toEqual([3, 4, 5, 6]);
    const start = new Set<number>();
    for (let i = 0; i < 200; i++) start.add(game.spawner.levelAt(0, 0));
    expect([...start].sort((a, b) => a - b)).toEqual([1, 2, 3]);

    player.player!.worldTier = 2;
    const tiered = new Set<number>();
    for (let i = 0; i < 200; i++) tiered.add(game.spawner.levelAt(WILD_MEADOW.x, WILD_MEADOW.z));
    expect(Math.min(...tiered)).toBe(3 + 2 * WORLD_TIER_LEVELS);
    expect(Math.max(...tiered)).toBe(6 + 2 * WORLD_TIER_LEVELS);
    const e = game.spawner.spawnCreature('hedgeprowler', game.physics.findStandable(WILD_MEADOW.x + 5.5, WILD_MEADOW.z + 0.5)!)!;
    expect(e.creature!.level).toBeGreaterThanOrEqual(3 + 2 * WORLD_TIER_LEVELS);
  });
});

describe('ambient spawner', () => {
  it('fills the land around the player within seconds, in a ring, out of the camera, on valid ground', () => {
    const s = scene(WILD_MEADOW);
    let peak = 0;
    s.run(12, () => {
      peak = Math.max(peak, s.alive().length);
    });
    expect(s.alive().length).toBeGreaterThanOrEqual(24);
    s.run(18, () => {
      peak = Math.max(peak, s.alive().length);
    });
    expect(peak).toBeLessThanOrEqual(T.cap);
    expect(s.alive().length).toBeGreaterThanOrEqual(30);

    const { world, physics } = s.game;
    for (const sp of s.spawned) {
      const { e, def } = sp;
      // Group members scatter up to four blocks around the spot that was picked.
      const underground = def.habitat === 'cave';
      expect(sp.dist, def.key).toBeGreaterThan((underground ? T.caveRingMin : T.ringMin) - 4.6);
      expect(sp.dist, def.key).toBeLessThan(T.ringMax + 4.6);
      if (!underground && sp.dist < T.viewRange - 5) expect(sp.facing, `${def.key} in view`).toBeLessThan(0.45);
      expect(world.isLoaded(e.pos.x, e.pos.z)).toBe(true);
      expect(physics.isBoxFree(e.pos, e.body!.radius, e.body!.height), `${def.key} inside terrain`).toBe(true);
      const fx = Math.floor(e.pos.x);
      const fz = Math.floor(e.pos.z);
      const surface = world.generator.surfaceHeight(fx, fz);
      if (def.locomotion === 'swimming') {
        expect(world.isLiquid(fx, Math.floor(e.pos.y + e.body!.height * 0.5), fz), `${def.key} out of water`).toBe(true);
        expect(world.isLiquid(fx, Math.floor(e.pos.y + e.body!.height + 0.2), fz), `${def.key} at the surface`).toBe(true);
      } else if (def.locomotion === 'flying') {
        if (def.behavior === 'flyer' && !underground) expect(e.pos.y, def.key).toBeGreaterThan(surface + 5);
      } else {
        expect(world.isSolid(fx, Math.floor(e.pos.y) - 1, fz), `${def.key} in the air`).toBe(true);
        if (!underground) expect(e.pos.y, `${def.key} under ground`).toBeGreaterThanOrEqual(surface);
        if (def.locomotion !== 'amphibious') expect(world.isLiquid(fx, Math.floor(e.pos.y), fz), `${def.key} in water`).toBe(false);
      }
      if (underground) expect(e.pos.y, `${def.key} cave`).toBeLessThan(surface - 2);
      // Every member carries the id of the cell its group was placed in.
      const [, cx, cz] = e.creature!.spawnId!.split(':').map(Number) as [number, number, number];
      expect(e.pos.x, def.key).toBeGreaterThan(cx * T.cell - 4.6);
      expect(e.pos.x, def.key).toBeLessThan((cx + 1) * T.cell + 4.6);
      expect(e.pos.z, def.key).toBeGreaterThan(cz * T.cell - 4.6);
      expect(e.pos.z, def.key).toBeLessThan((cz + 1) * T.cell + 4.6);
    }
  });

  it('picks natives of the land, for the hour, the habitat and the zone level, in their group sizes', () => {
    for (const [at, dayTime] of [[WILD_MEADOW, NOON], [WILD_MEADOW, MIDNIGHT], [PINEWOOD, NOON], [OCEAN, NOON]] as const) {
      const s = scene(at, dayTime);
      for (let cycle = 0; cycle < 4; cycle++) {
        s.run(15);
        s.game.spawner.clearCreatures();
      }
      const night = isNight(dayTime);
      expect(s.spawned.length).toBeGreaterThan(80);
      const kinds = new Set<string>();
      for (const { e, def } of s.spawned) {
        const zone = s.game.world.generator.zoneAt(e.pos.x, e.pos.z);
        kinds.add(def.key);
        expect(def.biomes[zone.biome] ?? 0, `${def.key} in ${zone.biome}`).toBeGreaterThan(0);
        expect(def.time === (night ? 'day' : 'night'), `${def.key} at the wrong hour`).toBe(false);
        expect(def.minLevel ?? 1, def.key).toBeLessThanOrEqual(zone.level);
        const spread = night && def.temperament === 'aggressive' ? 1 : 0;
        expect(e.creature!.level, def.key).toBeGreaterThanOrEqual(Math.max(1, zone.level - 1 + spread));
        expect(e.creature!.level, def.key).toBeLessThanOrEqual(zone.level + 2 + spread);
      }
      expect(kinds.size, `${at.x},${at.z}`).toBeGreaterThanOrEqual(5);
      // Groups: creatures that arrive together share a kind, and no group outgrows its definition (plus one at night).
      const groups = new Map<string, number>();
      for (const sp of s.spawned) groups.set(`${sp.time}|${sp.def.key}`, (groups.get(`${sp.time}|${sp.def.key}`) ?? 0) + 1);
      for (const [id, n] of groups) {
        const def = creatures.find(id.split('|')[1] as string)!;
        expect(n, id).toBeLessThanOrEqual(def.group[1] + (night ? 1 : 0));
      }
      if (at === OCEAN) {
        expect(s.spawned.some((sp) => sp.def.locomotion === 'swimming')).toBe(true);
        expect(s.spawned.every((sp) => sp.def.habitat !== 'surface' || sp.def.locomotion === 'flying' || sp.def.locomotion === 'amphibious')).toBe(true);
      }
    }
  });

  it('respects the global cap and the density of each spawn cell', () => {
    const s = scene(WILD_MEADOW, MIDNIGHT);
    let peak = 0;
    let densest = 0;
    s.run(40, () => {
      if (s.game.time.tick % 30 !== 0) return;
      const alive = s.alive();
      peak = Math.max(peak, alive.length);
      const cells = new Map<string, number>();
      for (const e of alive) cells.set(cellOf(e), (cells.get(cellOf(e)) ?? 0) + 1);
      densest = Math.max(densest, ...cells.values());
    });
    expect(peak).toBeGreaterThan(T.cap);
    expect(peak).toBeLessThanOrEqual(T.nightCap);
    // A group may straddle a cell border, so one or two members can land next door.
    expect(densest).toBeLessThanOrEqual(T.cellCap + 2);
    expect(s.alive().filter((e) => e.creature!.rank === 'champion').length).toBeLessThanOrEqual(T.maxChampions);
  });

  it('keeps the starting zone gentle: nothing hostile near its centre, few hostiles elsewhere, no elites', () => {
    const zone = new Game({ seed: SEED }).world.generator.zoneAt(0, 0);
    expect(zone.safe).toBe(true);
    for (const dayTime of [NOON, MIDNIGHT]) {
      const home = scene(START, dayTime);
      for (let cycle = 0; cycle < 3; cycle++) {
        home.run(15);
        expect(home.alive().length).toBeGreaterThanOrEqual(20);
        expect(home.alive().filter(isHostile)).toEqual([]);
        home.game.spawner.clearCreatures();
      }
      expect(home.spawned.every((sp) => sp.def.temperament !== 'aggressive')).toBe(true);
    }

    // Out towards the edge of the starting zone a few hostile creatures appear, but only a few.
    const edge = scene({ x: 150, z: 0 }, MIDNIGHT);
    const gen = edge.game.world.generator;
    // Members of a group placed just across the border may stand a few blocks inside the safe zone.
    const wellInside = (e: Entity): boolean => [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]].every(([dx, dz]) => gen.zoneAt(e.pos.x + (dx as number), e.pos.z + (dz as number)).safe);
    let mostHostile = 0;
    for (let cycle = 0; cycle < 5; cycle++) {
      edge.run(15, () => {
        if (edge.game.time.tick % 30 === 0) mostHostile = Math.max(mostHostile, edge.alive().filter((e) => isHostile(e) && wellInside(e)).length);
      });
      edge.game.spawner.clearCreatures();
    }
    const inSafe = edge.spawned.filter((sp) => wellInside(sp.e));
    expect(inSafe.length).toBeGreaterThan(40);
    expect(inSafe.some((sp) => sp.def.temperament === 'aggressive')).toBe(true);
    expect(mostHostile).toBeGreaterThan(0);
    expect(mostHostile).toBeLessThanOrEqual(T.safeHostileCap);
    for (const sp of inSafe) {
      expect(sp.e.creature!.rank, sp.def.key).toBe('normal');
      if (sp.def.temperament === 'aggressive') expect(Math.hypot(sp.e.pos.x - zone.center.x, sp.e.pos.z - zone.center.z), sp.def.key).toBeGreaterThan(T.safeRadius);
    }
  });

  it('promotes about six percent of eligible spawns to elite, more at night, and spawns the odd champion', () => {
    const rate = (dayTime: number): { elite: number; champions: number; eligible: Spawned[] } => {
      const s = scene(WILD_MEADOW, dayTime);
      for (let cycle = 0; cycle < 22; cycle++) {
        s.run(12);
        s.game.spawner.clearCreatures();
      }
      const eligible = s.spawned.filter((sp) => !sp.def.rank && (sp.def.temperament === 'neutral' || sp.def.temperament === 'aggressive'));
      for (const sp of s.spawned) {
        if (sp.e.creature!.rank === 'elite') {
          expect(eligible).toContain(sp);
          expect(ELITE_PREFIXES.some((p) => sp.e.name === `${p} ${sp.def.name}`), sp.e.name).toBe(true);
          expect(sp.e.stats!.final.maxHp).toBe(Math.round(sp.def.stats.maxHp! * creatureHpMul(sp.e.creature!.level) * RANK_MUL.elite.hp));
        } else if (sp.def.rank === 'champion') expect(sp.e.creature!.rank).toBe('champion');
        else expect(sp.e.creature!.rank).toBe('normal');
      }
      return {
        elite: eligible.filter((sp) => sp.e.creature!.rank === 'elite').length / eligible.length,
        champions: s.spawned.filter((sp) => sp.e.creature!.rank === 'champion').length,
        eligible,
      };
    };
    const day = rate(NOON);
    const night = rate(MIDNIGHT);
    expect(day.eligible.length).toBeGreaterThan(250);
    expect(day.elite).toBeGreaterThan(0.025);
    expect(day.elite).toBeLessThan(0.11);
    expect(night.elite).toBeGreaterThan(0.05);
    expect(night.elite).toBeLessThan(0.15);
    expect(day.champions + night.champions).toBeGreaterThanOrEqual(1);
    expect(day.champions + night.champions).toBeLessThan(12);
  });

  it('spawns more, and more dangerous, creatures at night', () => {
    const census = (dayTime: number): { count: number; hostile: number } => {
      const s = scene(WILD_MEADOW, dayTime);
      s.run(30);
      return { count: s.alive().length, hostile: s.alive().filter(isHostile).length };
    };
    const day = census(NOON);
    const night = census(MIDNIGHT);
    expect(day.count).toBeLessThanOrEqual(T.cap);
    expect(night.count).toBeGreaterThan(day.count);
    expect(night.hostile).toBeGreaterThan(day.hostile);
  });

  it('is deterministic for a fixed seed', () => {
    const run = (seed: number): string => {
      const s = scene(WILD_MEADOW, NOON, 92, seed);
      s.run(20);
      return JSON.stringify(s.spawned.map((sp) => [sp.def.key, sp.e.pos, sp.e.yaw, sp.e.creature, sp.e.name, sp.time]));
    };
    const first = run(SEED);
    expect(first.length).toBeGreaterThan(500);
    expect(run(SEED)).toBe(first);
  });
});

describe('cleared areas', () => {
  it('keeps a spawn cell empty for a while after kills there, longer for more kills, and forgets in time', () => {
    const s = scene(WILD_MEADOW);
    s.run(15);
    const byCell = new Map<string, Entity[]>();
    for (const e of s.alive()) byCell.set(e.creature!.spawnId!, [...(byCell.get(e.creature!.spawnId!) ?? []), e]);
    const [cell, victims] = [...byCell].sort((a, b) => b[1].length - a[1].length)[0] as [string, Entity[]];
    expect(victims.length).toBeGreaterThanOrEqual(2);
    expect(s.game.spawner.isCleared(cell)).toBe(false);

    const killedAt = s.game.time.elapsed;
    for (const v of victims.slice(0, 2)) s.game.combat.kill(v, s.player);
    for (const v of victims.slice(2)) s.game.entities.remove(v);
    expect(s.game.spawner.isCleared(cell)).toBe(true);
    expect(s.game.spawner.isCleared('cell:999:999')).toBe(false);

    const mark = s.spawned.length;
    s.run(2 * T.clearedPerKill - 5);
    expect(s.game.spawner.isCleared(cell)).toBe(true);
    expect(s.spawned.slice(mark).filter((sp) => sp.e.creature!.spawnId === cell)).toEqual([]);
    // The rest of the land keeps refilling meanwhile.
    expect(s.spawned.length).toBeGreaterThan(mark);

    s.run(10);
    expect(s.game.time.elapsed - killedAt).toBeGreaterThan(2 * T.clearedPerKill);
    expect(s.game.spawner.isCleared(cell)).toBe(false);
    // With room in the world again, the cell is repopulated.
    s.game.spawner.clearCreatures();
    const repopulated = (): boolean => s.spawned.slice(mark).some((sp) => sp.e.creature!.spawnId === cell);
    // Which cell the spawner picks next is random, so give it time rather than a fixed window.
    for (let waited = 0; waited < 300 && !repopulated(); waited += 20) s.run(20);
    expect(repopulated()).toBe(true);
  });

  it('caps the memory, ignores pets, and survives a save and load', () => {
    const s = scene(WILD_MEADOW);
    const at = s.game.physics.findStandable(WILD_MEADOW.x + 8.5, WILD_MEADOW.z + 0.5)!;
    const spawn = (opts: { spawnId: string; ownerId?: number }): Entity => s.game.spawner.spawnCreature('dewblob', at, { level: 1, ...opts })!;
    for (let i = 0; i < 8; i++) s.game.combat.kill(spawn({ spawnId: 'camp:big' }), s.player);
    s.game.combat.kill(spawn({ spawnId: 'camp:small' }), s.player);
    s.game.combat.kill(spawn({ spawnId: 'camp:pet', ownerId: s.player.id }), null);
    expect(s.game.spawner.isCleared('camp:big')).toBe(true);
    expect(s.game.spawner.isCleared('camp:small')).toBe(true);
    expect(s.game.spawner.isCleared('camp:pet')).toBe(false);

    s.run(5);
    const save = s.game.save();
    expect(save.entities.some((e) => e.kind === 'creature')).toBe(false);
    expect(JSON.parse(JSON.stringify(save.systems.spawner))).toEqual(save.systems.spawner);

    const again = new Game({ seed: SEED });
    again.world.ensureArea(WILD_MEADOW.x, WILD_MEADOW.z, 92);
    again.load(save);
    expect(again.entities.ofKind('creature')).toEqual([]);
    expect(again.spawner.isCleared('camp:big')).toBe(true);
    expect(again.spawner.isCleared('camp:small')).toBe(true);
    expect(again.spawner.isCleared('camp:pet')).toBe(false);
    // Wild creatures simply respawn around the loaded player.
    const spawner = again.getSystem('spawner')!;
    for (let i = 0; i < 20 * 60; i++) {
      again.entities.beginTick(TICK_DT);
      spawner.update(TICK_DT);
      again.entities.endTick();
      again.time.tick++;
      again.time.elapsed += TICK_DT;
    }
    expect(again.entities.ofKind('creature').length).toBeGreaterThanOrEqual(24);

    s.run(T.clearedPerKill);
    expect(s.game.spawner.isCleared('camp:small')).toBe(false);
    expect(s.game.spawner.isCleared('camp:big')).toBe(true);
    s.run(T.clearedMax - T.clearedPerKill);
    expect(s.game.spawner.isCleared('camp:big')).toBe(false);
  });
});

describe('despawning', () => {
  it('removes creatures that are far away or idle and unseen for long, but never pets or persistent ones', () => {
    const s = scene(WILD_MEADOW, NOON, 130);
    const { game, player } = s;
    const put = (key: string, distance: number, opts: { ownerId?: number } = {}): Entity => {
      const at = game.physics.findStandable(player.pos.x - distance, player.pos.z)!;
      return game.spawner.spawnCreature(key, key === 'gloamflit' ? { x: at.x, y: at.y + 6, z: at.z } : at, { level: 1, ...opts })!;
    };
    const near = put('cloudfleece', 30);
    const far = put('cloudfleece', T.despawnRange + 8);
    const farPet = put('cloudfleece', T.despawnRange + 8, { ownerId: player.id });
    const farKeeper = put('cloudfleece', T.despawnRange + 8);
    farKeeper.persistent = true;
    const loiterer = put('cloudfleece', T.idleRange + 8);
    const hunter = put('hedgeprowler', T.idleRange + 8);
    hunter.ai!.targetId = player.id;
    const nightOwl = put('gloamflit', T.idleRange + 8);

    s.run(2);
    expect(far.removed).toBe(true);
    expect([near, farPet, farKeeper, loiterer, hunter, nightOwl].map((e) => e.removed)).toEqual([false, false, false, false, false, false]);

    // Out of its hours, a night creature is cleared away four times as fast.
    s.run(T.idleTime / 4 + 2);
    expect(nightOwl.removed).toBe(true);
    expect(loiterer.removed).toBe(false);

    s.run(T.idleTime * 0.75 + 2);
    expect(loiterer.removed).toBe(true);
    expect([near, farPet, farKeeper, hunter].map((e) => e.removed)).toEqual([false, false, false, false]);
    expect(near.creature!.idleTime).toBe(0);
  });

  it('clearCreatures removes every creature that is not persistent', () => {
    const s = scene(WILD_MEADOW);
    s.run(10);
    const keeper = s.alive()[0] as Entity;
    keeper.persistent = true;
    expect(s.alive().length).toBeGreaterThan(10);
    s.game.spawner.clearCreatures();
    s.game.entities.endTick();
    expect(s.alive()).toEqual([keeper]);
    expect(s.game.entities.get(s.player.id)).toBe(s.player);
    // And the land fills up again afterwards.
    s.run(15);
    expect(s.alive().length).toBeGreaterThanOrEqual(24);
  });
});
