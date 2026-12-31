import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { type Vec3, TAU } from '../../core/math';
import type { System } from '../../core/system';
import { creatures } from '../../content';
import { BLOCK_LIQUID, blockDef } from '../../content/blocks';
import { RANK_MUL, creatureArmorPerLevel, creatureHpMul, creaturePowerMul } from '../balance';
import type { Team } from '../combat/types';
import { isNight } from '../core-systems';
import { MOVE } from '../physics/tuning';
import type { BodyComponent } from '../physics/types';
import { createBody, createCombat, createIntent } from '../player/factory';
import { createStats, createVitals } from '../stats/stats';
import type { ZoneInfo } from '../world/types';
import { AI_TUNING, createAIComponent } from './ai';
import { type CreatureDef, type CreatureRank, PLACE_SPAWN_PREFIX, type SpawnApi, type SpawnOptions } from './types';

/**
 * SPAWNING. `spawnCreature` builds a complete creature entity from its definition; the ambient
 * spawner keeps the land around the player populated from each biome's weighted table.
 *
 * Wild creatures are never saved: they are regenerated around the player after a load. The only
 * spawner state that persists is the memory of recently cleared spawn cells.
 */
export const SPAWN_TUNING = {
  /** Creatures appear in a ring around the player, in blocks. */
  ringMin: 28,
  ringMax: 70,
  /** Underground the ring is tighter, and spawns must be out of the player's sight instead. */
  caveRingMin: 14,
  caveRingMax: 40,
  /** Closer than this, nothing spawns in front of the camera. */
  viewRange: 46,
  /** Active wild creatures around the player, by day and at night. */
  cap: 36,
  nightCap: 42,
  /** Hostile creatures allowed while spawning inside a safe zone, and the hostile-free radius around its centre. */
  safeHostileCap: 6,
  safeRadius: 70,
  /** Spawn cells: the unit of density and of the cleared-area memory. */
  cell: 32,
  cellCap: 6,
  /** Seconds between spawn attempts. Each attempt places at most one group. */
  interval: 0.4,
  eliteChance: 0.06,
  nightEliteChance: 0.09,
  /** Elites are a little larger than their kin. */
  eliteScale: 1.15,
  maxChampions: 1,
  /** Farther than this from the player a wild creature is removed at once. */
  despawnRange: 110,
  /** Farther than `idleRange` with no target, a creature is removed after `idleTime` seconds. */
  idleRange: 56,
  idleTime: 75,
  /** Each kill keeps its spawn cell empty for this much longer, up to the maximum. */
  clearedPerKill: 75,
  clearedMax: 300,
  /** Share of spawn attempts that look for a cave, on the surface and underground. */
  caveShare: 0.12,
  caveShareUnderground: 0.8,
} as const;

export const ELITE_PREFIXES = ['Dire', 'Savage', 'Elder', 'Grim', 'Fell', 'Ancient'] as const;

type Habitat = 'surface' | 'cave' | 'water';

interface SpawnerSave {
  cleared: Array<[string, number]>;
}

const cellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
const isHostileKind = (def: CreatureDef): boolean => def.temperament === 'aggressive';

function bodyFor(def: CreatureDef, sizeMul: number): BodyComponent {
  const radius = def.body.radius * sizeMul;
  const height = def.body.height * sizeMul;
  // `def.speed` is the creature's full speed: a run on land, a sprint in the air, a swim in water.
  switch (def.locomotion) {
    case 'flying': return createBody(radius, height, def.speed / MOVE.sprintMul, { canFly: true, gravityScale: 0, canSwim: false });
    case 'swimming': return createBody(radius, height, def.speed / MOVE.swimMul, { gravityScale: 0 });
    case 'hopping': return createBody(radius, height, def.speed / MOVE.sprintMul, { jumpSpeed: 6.5 });
    default: return createBody(radius, height, def.speed / MOVE.sprintMul);
  }
}

export function createSpawnSystem(game: Game): System & SpawnApi {
  const world = game.world;
  const rng = game.rng;
  const gen = world.generator;
  const T = SPAWN_TUNING;

  /** Spawn id -> simulated time until which nothing spawns there. */
  const cleared = new Map<string, number>();
  /** Creatures per spawn cell, rebuilt by every sweep. */
  const density = new Map<number, number>();
  /** Spawn tables: the definitions native to each biome. */
  const tables = new Map<string, CreatureDef[]>();
  let population = 0;
  let hostiles = 0;
  let champions = 0;
  let spawnTimer = 0;
  let sweepTimer = 0;
  let offDeath: (() => void) | null = null;
  const probe: Vec3 = { x: 0, y: 0, z: 0 };
  const eye: Vec3 = { x: 0, y: 0, z: 0 };

  function tableFor(biome: string): CreatureDef[] {
    let table = tables.get(biome);
    if (!table) {
      table = creatures.all().filter((d) => (d.biomes[biome] ?? 0) > 0);
      tables.set(biome, table);
    }
    return table;
  }

  /** Zone level for the local player's world tier, without the per-creature spread. */
  function zoneLevel(zone: ZoneInfo): number {
    return game.progression.effectiveZoneLevel(zone.level, game.player);
  }

  function levelAt(x: number, z: number): number {
    return Math.max(1, Math.round(zoneLevel(gen.zoneAt(x, z))) + rng.int(-1, 2));
  }

  function spawnCreature(key: string, at: Vec3, opts: SpawnOptions = {}): Entity | null {
    const def = creatures.find(key);
    if (!def || !world.isLoaded(at.x, at.z)) return null;
    const rank: CreatureRank = opts.rank ?? def.rank ?? 'normal';
    const level = Math.max(1, Math.round(opts.level ?? levelAt(at.x, at.z)));
    const mul = RANK_MUL[rank];
    const elite = rank === 'elite';
    const body = bodyFor(def, elite ? T.eliteScale : 1);

    // A summon or a scripted spawn may ask for a spot inside the terrain: stand it on the nearest ground instead.
    let pos = at;
    if (body.gravityScale > 0 && !game.physics.isBoxFree(at, body.radius, body.height)) {
      const ground = game.physics.findStandable(at.x, at.z, at.y + 3, body.radius, body.height);
      if (ground && Math.abs(ground.y - at.y) <= 4) pos = ground;
    }

    const maxHp = Math.round((def.stats.maxHp ?? 55) * creatureHpMul(level) * mul.hp);
    const stats = createStats({
      ...def.stats,
      maxHp,
      power: (def.stats.power ?? 10) * creaturePowerMul(level) * mul.power,
      armor: (def.stats.armor ?? 0) + creatureArmorPerLevel * (level - 1),
      maxMp: 0,
      mpRegen: 0,
      // Wounded creatures recover fully within a minute once they are left alone.
      hpRegen: maxHp * 0.02,
    });

    const owner = game.entities.get(opts.ownerId);
    let team: Team = isHostileKind(def) ? 'hostile' : 'neutral';
    if (owner && owner.combat) team = owner.combat.team === 'player' ? 'friendly' : owner.combat.team;
    const combat = createCombat(team);

    const dormant = def.behavior === 'ambusher';
    return game.entities.create('creature', def.key, pos, {
      name: elite ? `${rng.pick(ELITE_PREFIXES)} ${def.name}` : def.name,
      yaw: opts.yaw ?? 0,
      body,
      intent: createIntent(),
      stats,
      vitals: createVitals(stats),
      combat,
      ai: createAIComponent(def, pos, rng.next()),
      creature: { level, rank, spawnId: opts.spawnId ?? null, ownerId: opts.ownerId ?? null, petXp: 0, petName: null, idleTime: 0 },
      visual: {
        model: def.model, scale: def.scale * (elite ? T.eliteScale : 1), ...(def.colors ? { colors: { ...def.colors } } : {}),
        locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: dormant ? AI_TUNING.dormantOpacity : 1,
        heldMain: null, heldOff: null, attachment: null,
      },
    });
  }

  // ---------------------------------------------------------------- population bookkeeping

  /** A creature the ambient spawner is responsible for: not saved, not part of a place, and not a pet or a living summoner's minion. */
  function isWild(e: Entity): boolean {
    const c = e.creature;
    if (!c || e.persistent) return false;
    // Camps and dungeons keep their own population and put it away themselves.
    if (c.spawnId !== null && c.spawnId.startsWith(PLACE_SPAWN_PREFIX)) return false;
    return c.ownerId === null || !game.entities.get(c.ownerId);
  }

  /** Count the wild population and remove creatures that are far away or have idled unseen for too long. */
  function sweep(player: Entity, seconds: number): void {
    population = 0;
    hostiles = 0;
    champions = 0;
    density.clear();
    const night = isNight(game.time.dayTime);
    const list = game.entities.all();
    for (let i = 0; i < list.length; i++) {
      const e = list[i] as Entity;
      const c = e.creature;
      if (!c || e.removed || e.kind !== 'creature' || !isWild(e)) continue;
      if (e.vitals && e.vitals.hp <= 0) continue;
      const def = creatures.find(e.def);
      const dx = e.pos.x - player.pos.x;
      const dz = e.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      const busy = e.ai !== undefined && e.ai.targetId !== null;
      if (d > T.idleRange && !busy) {
        // Creatures out past their hours (night hunters at noon) are cleared away faster.
        const offHours = def !== undefined && ((def.time === 'night' && !night) || (def.time === 'day' && night));
        c.idleTime += seconds * (offHours ? 4 : 1);
      } else c.idleTime = 0;
      if (d > T.despawnRange || c.idleTime > T.idleTime || !world.isLoaded(e.pos.x, e.pos.z)) {
        game.entities.remove(e);
        continue;
      }
      population++;
      if (e.combat && e.combat.team === 'hostile') hostiles++;
      if (c.rank === 'champion') champions++;
      const key = cellKey(Math.floor(e.pos.x / T.cell), Math.floor(e.pos.z / T.cell));
      density.set(key, (density.get(key) ?? 0) + 1);
    }
  }

  // ---------------------------------------------------------------- choosing what and where

  function fits(def: CreatureDef, habitat: Habitat): boolean {
    const home = def.habitat ?? 'surface';
    if (habitat === 'water') {
      // Birds fly over open water and crabs walk under it.
      return home === 'water' || (home === 'surface' && (def.locomotion === 'amphibious' || (def.locomotion === 'flying' && def.behavior === 'flyer')));
    }
    return home === habitat;
  }

  function weightOf(def: CreatureDef, biome: string, habitat: Habitat, night: boolean, level: number, safe: boolean, hostileOk: boolean): number {
    if (!fits(def, habitat)) return 0;
    if ((def.time === 'day' && night) || (def.time === 'night' && !night)) return 0;
    if ((def.minLevel ?? 1) > level) return 0;
    const hostile = isHostileKind(def);
    if (hostile && !hostileOk) return 0;
    let w = def.biomes[biome] ?? 0;
    if (def.rank === 'champion') {
      if (safe || champions >= T.maxChampions) return 0;
      if (night) w *= 1.5;
    } else if (hostile) {
      if (night) w *= 1.5;
      if (safe) w *= 0.5;
    }
    return w;
  }

  function pickDef(biome: string, habitat: Habitat, night: boolean, level: number, safe: boolean, hostileOk: boolean): CreatureDef | null {
    const table = tableFor(biome);
    let total = 0;
    for (let i = 0; i < table.length; i++) total += weightOf(table[i] as CreatureDef, biome, habitat, night, level, safe, hostileOk);
    if (total <= 0) return null;
    let r = rng.next() * total;
    for (let i = 0; i < table.length; i++) {
      const def = table[i] as CreatureDef;
      r -= weightOf(def, biome, habitat, night, level, safe, hostileOk);
      if (r < 0) return def;
    }
    return null;
  }

  /** Y just above the water in a column whose terrain top is `ground`, or `ground + 1` when it is dry. */
  function waterTop(fx: number, ground: number, fz: number): number {
    let y = ground + 1;
    while (y < ground + 48 && BLOCK_LIQUID[world.getBlock(fx, y, fz)] === 1) y++;
    return y;
  }

  /** Where one creature of a kind can appear in column (x, z), or null when the column does not suit it. */
  function place(def: CreatureDef, habitat: Habitat, x: number, z: number, player: Entity, sizeMul: number): Vec3 | null {
    const fx = Math.floor(x);
    const fz = Math.floor(z);
    if (!world.isLoaded(x, z)) return null;
    const radius = def.body.radius * sizeMul;
    const height = def.body.height * sizeMul;
    const ground = gen.surfaceHeight(fx, fz);
    const flying = def.locomotion === 'flying';

    if (habitat === 'cave') {
      const from = Math.min(ground - 5, Math.round(player.pos.y) + rng.int(-8, 10));
      const spot = game.physics.findStandable(x, z, from, radius, height);
      if (!spot || spot.y < 4 || Math.abs(spot.y - player.pos.y) > 28) return null;
      if (world.isLiquid(fx, Math.floor(spot.y), fz)) return null;
      if (flying) {
        spot.y += 1.2;
        if (!game.physics.isBoxFree(spot, radius, height)) spot.y -= 1.2;
      }
      return spot;
    }

    const top = waterTop(fx, ground, fz);
    const depth = top - (ground + 1);
    if (flying) {
      probe.x = fx + 0.5;
      probe.z = fz + 0.5;
      probe.y = top + (def.behavior === 'flyer' ? 6 + rng.next() * 3 : 1.2);
      return game.physics.isBoxFree(probe, radius, height) ? { x: probe.x, y: probe.y, z: probe.z } : null;
    }
    if (def.locomotion === 'swimming') {
      if (depth < height + 1.2) return null;
      probe.x = fx + 0.5;
      probe.z = fz + 0.5;
      probe.y = ground + 1 + 0.3 + rng.next() * (depth - height - 1);
      return game.physics.isBoxFree(probe, radius, height) ? { x: probe.x, y: probe.y, z: probe.z } : null;
    }
    if (depth > 0 && def.locomotion !== 'amphibious') return null;
    // Stand on the natural surface: not on a treetop, and not in a cave that happens to lie below.
    const spot = game.physics.findStandable(x, z, ground + 3, radius, height);
    return spot && spot.y >= ground ? spot : null;
  }

  function seenByPlayer(player: Entity, pos: Vec3, height: number): boolean {
    eye.x = player.pos.x;
    eye.y = player.pos.y + (player.body ? player.body.eyeHeight : 1.6);
    eye.z = player.pos.z;
    probe.x = pos.x;
    probe.y = pos.y + height * 0.5;
    probe.z = pos.z;
    return world.lineOfSight(eye, probe);
  }

  /** One spawn attempt: pick a spot in the ring, a kind that lives there, and place a group of it. */
  function attempt(player: Entity): void {
    const night = isNight(game.time.dayTime);
    const cap = night ? T.nightCap : T.cap;
    if (population >= cap) return;

    const px = player.pos.x;
    const pz = player.pos.z;
    const playerTop = world.topSolidY(px, pz);
    const underground = playerTop >= 0 && player.pos.y < playerTop - 4;
    const cave = rng.chance(underground ? T.caveShareUnderground : T.caveShare);
    const angle = rng.next() * TAU;
    const d = cave && underground ? rng.range(T.caveRingMin, T.caveRingMax) : rng.range(T.ringMin, T.ringMax);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const x = px + cos * d;
    const z = pz + sin * d;
    if (!world.isLoaded(x, z)) return;
    if (!cave && d < T.viewRange) {
      const aim = game.input.aimDir;
      if (cos * aim.x + sin * aim.z > 0.2 * Math.hypot(aim.x, aim.z)) return;
    }

    const cx = Math.floor(x / T.cell);
    const cz = Math.floor(z / T.cell);
    const spawnId = `cell:${cx}:${cz}`;
    const until = cleared.get(spawnId);
    if (until !== undefined) {
      if (until > game.time.elapsed) return;
      cleared.delete(spawnId);
    }
    const key = cellKey(cx, cz);
    const inCell = density.get(key) ?? 0;
    if (inCell >= T.cellCap) return;

    const fx = Math.floor(x);
    const fz = Math.floor(z);
    const zone = gen.zoneAt(x, z);
    let habitat: Habitat = 'cave';
    if (!cave) {
      const above = world.getBlock(fx, gen.surfaceHeight(fx, fz) + 1, fz);
      if (BLOCK_LIQUID[above] === 1 && blockDef(above).contactDamage > 0) return;
      habitat = BLOCK_LIQUID[above] === 1 ? 'water' : 'surface';
    }
    const hostileOk = !zone.safe || (hostiles < T.safeHostileCap && Math.hypot(x - zone.center.x, z - zone.center.z) > T.safeRadius + 6);
    const baseLevel = Math.round(zoneLevel(zone));
    const def = pickDef(zone.biome, habitat, night, baseLevel, zone.safe, hostileOk);
    if (!def) return;

    const hostile = isHostileKind(def);
    let count = rng.int(def.group[0], def.group[1]);
    if (night && hostile && def.group[1] > 1) count++;
    count = Math.min(count, cap - population, T.cellCap - inCell);
    if (hostile && zone.safe) count = Math.min(count, T.safeHostileCap - hostiles);
    const canPromote = !def.rank && !zone.safe && def.temperament !== 'passive' && def.temperament !== 'skittish';
    let placed = 0;
    for (let i = 0; i < count; i++) {
      const spread = i === 0 ? 0 : 1.5 + rng.next() * 2.5;
      const a = rng.next() * TAU;
      const rank: CreatureRank = def.rank ?? (canPromote && rng.chance(night ? T.nightEliteChance : T.eliteChance) ? 'elite' : 'normal');
      const pos = place(def, habitat, x + Math.cos(a) * spread, z + Math.sin(a) * spread, player, rank === 'elite' ? T.eliteScale : 1);
      if (!pos) {
        if (i === 0) return;
        continue;
      }
      if (cave && seenByPlayer(player, pos, def.body.height)) {
        if (i === 0) return;
        continue;
      }
      const level = Math.max(1, baseLevel + rng.int(-1, 2) + (night && hostile ? 1 : 0));
      const e = spawnCreature(def.key, pos, { level, rank, spawnId, yaw: rng.next() * TAU });
      if (!e) continue;
      placed++;
      population++;
      if (e.combat && e.combat.team === 'hostile') hostiles++;
      if (rank === 'champion') champions++;
    }
    if (placed > 0) density.set(key, inCell + placed);
  }

  function onDeath(ev: { entity: Entity }): void {
    const c = ev.entity.creature;
    if (!c || !c.spawnId || c.ownerId !== null) return;
    const now = game.time.elapsed;
    const until = Math.max(now, cleared.get(c.spawnId) ?? 0) + T.clearedPerKill;
    cleared.set(c.spawnId, Math.min(now + T.clearedMax, until));
  }

  return {
    name: 'spawner',
    init(): void {
      offDeath = game.events.on('combat:death', onDeath);
    },
    update(dt: number): void {
      const player = game.player;
      if (!player) return;
      sweepTimer -= dt;
      if (sweepTimer <= 0) {
        sweepTimer = 1;
        sweep(player, 1);
      }
      // World flag for tests, cinematic moments and peaceful play: no new ambient spawns while set.
      if (game.flags.ambientSpawnsOff) return;
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnTimer = T.interval;
        attempt(player);
      }
    },
    save(): SpawnerSave {
      const now = game.time.elapsed;
      return { cleared: [...cleared].filter(([, until]) => until > now) };
    },
    load(data: unknown): void {
      cleared.clear();
      const saved = (data as Partial<SpawnerSave> | null)?.cleared;
      if (Array.isArray(saved)) for (const [id, until] of saved) if (typeof id === 'string' && typeof until === 'number') cleared.set(id, until);
      sweepTimer = 0;
      spawnTimer = 0;
    },
    dispose(): void {
      offDeath?.();
      offDeath = null;
    },
    spawnCreature,
    levelAt,
    clearCreatures(): void {
      for (const e of game.entities.ofKind('creature')) if (!e.persistent) game.entities.remove(e);
      population = 0;
      hostiles = 0;
      champions = 0;
      density.clear();
    },
    isCleared(spawnId: string): boolean {
      return (cleared.get(spawnId) ?? 0) > game.time.elapsed;
    },
  };
}
