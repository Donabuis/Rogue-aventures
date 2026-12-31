/** What a land holds, as quests need it: its places, neighbours, native creatures and the materials it yields. */
import type { Game } from '../../core/game';
import { creatures, items, lootTables, recipes } from '../../content';
import { tierForLevel } from '../balance';
import type { CreatureDef } from '../creatures/types';
import type { RecipeDef } from '../items/types';
import { landPlaces } from '../world/structures';
import type { Poi, PoiMarker, WorldGenerator } from '../world/types';
import type { QuestArea, QuestLand } from './types';

/** Things picked, chopped or dug up on the surface of each biome. */
const BIOME_YIELDS: Record<string, readonly string[]> = {
  meadow: ['sunleaf', 'flax', 'wheat', 'berries', 'oak_log'],
  forest: ['oak_log', 'berries', 'mushroom_red', 'flax'],
  pinewood: ['pine_log', 'berries', 'mushroom_red'],
  tundra: ['frostcap', 'pine_log'],
  alpine: ['berries', 'pine_log', 'stone'],
  desert: ['sand', 'sandstone', 'bone', 'cactus'],
  savanna: ['wheat', 'oak_log', 'bone'],
  jungle: ['jungle_log', 'berries', 'mushroom_red'],
  bog: ['reeds', 'flax', 'mushroom_red', 'dead_log'],
  ashlands: ['firebloom', 'ashen_log', 'basalt', 'bone'],
  sporewood: ['glowshroom', 'mushroom_red', 'spore_bloom'],
  shardlands: ['crystal_shard', 'glowshroom'],
};
/** Found under every land. Ores join as the land's tier allows. */
const COMMON_YIELDS: readonly string[] = ['stone', 'coal', 'gravel', 'copper_ore', 'stick', 'clay', 'sand'];

export const WOODS: readonly string[] = ['oak_log', 'pine_log', 'birch_log', 'palm_log', 'jungle_log', 'dead_log', 'ashen_log'];
export const HERBS: readonly string[] = [
  'sunleaf', 'flax', 'wheat', 'berries', 'reeds', 'mushroom_red', 'firebloom', 'frostcap', 'moonpetal', 'spore_bloom', 'glowshroom', 'glowcap',
];

export const areaOf = (p: { x: number; z: number }, r: number): QuestArea => ({ x: p.x, z: p.z, r });
export const inArea = (a: QuestArea, x: number, z: number): boolean => (x - a.x) * (x - a.x) + (z - a.z) * (z - a.z) <= a.r * a.r;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Places of a list sorted by distance from a point. */
export function nearestFirst<T extends { x: number; z: number }>(list: readonly T[], from: { x: number; z: number }): T[] {
  return [...list].sort((a, b) => dist(a, from) - dist(b, from) || a.x - b.x || a.z - b.z);
}

const PROBE_RINGS = [300, 430, 560] as const;
const PROBE_ANGLES = 16;
/** How far from a settlement a board or an NPC still belongs to it. */
const SETTLEMENT_SLACK = 6;

/** Per-world lookups, cached because planning a land samples terrain. */
export class LandBook {
  private readonly gen: WorldGenerator;
  private readonly lands = new Map<string, QuestLand | null>();
  private readonly around = new Map<string, QuestLand[]>();
  private homeLand: QuestLand | null | undefined;

  constructor(game: Game) {
    this.gen = game.world.generator;
  }

  /** A land with a settlement, or null for oceans and malformed ids. */
  land(zoneId: string): QuestLand | null {
    const known = this.lands.get(zoneId);
    if (known !== undefined) return known;
    const zone = this.gen.zoneById(zoneId);
    const places = zone ? landPlaces(this.gen, zone) : null;
    const land = zone && places?.settlement ? { zone, places, settlement: places.settlement } : null;
    this.lands.set(zoneId, land);
    return land;
  }

  /** The land a settlement stands in. */
  landOf(settlementId: string): QuestLand | null {
    const zoneId = this.gen.poiDetail(settlementId)?.poi.zoneId;
    const land = zoneId ? this.land(zoneId) : null;
    return land?.settlement.id === settlementId ? land : null;
  }

  /** The land new characters start in. */
  home(): QuestLand | null {
    if (this.homeLand === undefined) {
      const spawn = this.gen.findSpawn();
      this.homeLand = this.land(this.gen.zoneAt(spawn.x, spawn.z).id);
    }
    return this.homeLand;
  }

  /** The lands around one, nearest settlement first. */
  neighbours(land: QuestLand): QuestLand[] {
    const known = this.around.get(land.zone.id);
    if (known) return known;
    const { x, z } = land.zone.center;
    const found = new Map<string, QuestLand>();
    for (const r of PROBE_RINGS) {
      for (let k = 0; k < PROBE_ANGLES; k++) {
        const a = (k / PROBE_ANGLES) * Math.PI * 2;
        const id = this.gen.zoneAt(Math.round(x + Math.cos(a) * r), Math.round(z + Math.sin(a) * r)).id;
        if (id === land.zone.id || found.has(id)) continue;
        const other = this.land(id);
        if (other) found.set(id, other);
      }
    }
    const list = [...found.values()].sort((a, b) =>
      dist(a.settlement, land.settlement) - dist(b.settlement, land.settlement) || (a.zone.id < b.zone.id ? -1 : 1));
    this.around.set(land.zone.id, list);
    return list;
  }

  /** The settlement whose ground a point lies on. */
  settlementAt(x: number, z: number): Poi | null {
    const settlement = this.land(this.gen.zoneAt(x, z).id)?.settlement;
    return settlement && dist(settlement, { x, z }) <= settlement.radius + SETTLEMENT_SLACK ? settlement : null;
  }

  markers(poiId: string): PoiMarker[] {
    return this.gen.poiDetail(poiId)?.markers ?? [];
  }

  /** Where the first NPC of a role stands in a settlement. */
  npcSpot(settlement: Poi, role: string): PoiMarker | undefined {
    return this.markers(settlement.id).find((m) => m.type === 'npc' && m.key === role);
  }

  boardSpot(settlement: Poi): { x: number; z: number } {
    return this.markers(settlement.id).find((m) => m.type === 'questboard') ?? settlement;
  }

  stationSpot(settlement: Poi, station: string): PoiMarker | undefined {
    return this.markers(settlement.id).find((m) => m.type === 'station' && m.key === station);
  }
}

const roams = (d: CreatureDef, biome: string): boolean =>
  (d.biomes[biome] ?? 0) > 0 && (d.habitat ?? 'surface') === 'surface' && (d.rank ?? 'normal') === 'normal';

/** Creatures worth sending someone after: they fight back, live on the surface and are common enough to find. */
export function huntable(biome: string, level: number): CreatureDef[] {
  return creatures.all().filter((d) => roams(d, biome) && (d.biomes[biome] as number) >= 2 && (d.minLevel ?? 1) <= level &&
    (d.temperament === 'aggressive' || d.temperament === 'neutral'));
}

export function tameable(biome: string, level: number): CreatureDef[] {
  return creatures.all().filter((d) => roams(d, biome) && d.tame !== undefined && d.tame.difficulty <= 3 && (d.minLevel ?? 1) <= level);
}

/** The named champions of a biome that are not far beyond the land's level. */
export function champions(biome: string, level: number): CreatureDef[] {
  return creatures.all().filter((d) => d.rank === 'champion' && (d.biomes[biome] ?? 0) > 0 && (d.habitat ?? 'surface') === 'surface' && (d.minLevel ?? 1) <= level + 2);
}

export interface CreatureYield {
  item: string;
  creature: CreatureDef;
}

/** Materials dropped often enough by common natives to be asked for. */
export function creatureYields(biome: string, level: number): CreatureYield[] {
  const out: CreatureYield[] = [];
  const seen = new Set<string>();
  for (const creature of huntable(biome, level)) {
    for (const entry of lootTables.find(creature.loot)?.always ?? []) {
      if ((entry.chance ?? 1) < 0.5 || seen.has(entry.item) || items.find(entry.item)?.kind !== 'material' || entry.item === 'gold') continue;
      seen.add(entry.item);
      out.push({ item: entry.item, creature });
    }
  }
  return out;
}

export const plantYields = (biome: string): readonly string[] => BIOME_YIELDS[biome] ?? [];

/** Everything a crafter can end up with using only what this land yields. */
export function obtainable(biome: string, level: number): Set<string> {
  const have = new Set<string>([...COMMON_YIELDS, ...plantYields(biome)]);
  const tier = tierForLevel(level);
  if (tier >= 2) have.add('iron_ore');
  if (tier >= 3) have.add('silver_ore');
  for (const creature of huntable(biome, level)) {
    for (const entry of lootTables.find(creature.loot)?.always ?? []) if ((entry.chance ?? 1) >= 0.25 && items.has(entry.item)) have.add(entry.item);
  }
  for (let grown = true; grown; ) {
    grown = false;
    for (const r of recipes.all()) {
      if (r.locked || have.has(r.output.item) || !r.inputs.every((i) => have.has(i.item))) continue;
      have.add(r.output.item);
      grown = true;
    }
  }
  return have;
}

/** Useful, stackable things that can be made here from local materials, at a station the settlement has. */
export function commissions(biome: string, level: number, stations: ReadonlySet<string>): RecipeDef[] {
  const have = obtainable(biome, level);
  return recipes.all().filter((r) => {
    const def = items.find(r.output.item);
    if (!def || r.locked || !stations.has(r.station) || r.tier > tierForLevel(level) + 1 || def.stack < 5) return false;
    if (def.kind !== 'food' && def.kind !== 'consumable' && !(def.kind === 'material' && r.station !== 'workbench')) return false;
    return def.value >= 5 && r.inputs.every((i) => have.has(i.item));
  });
}
