import type { Poi, PoiType, WorldGenerator, ZoneInfo } from '../types';
import type { StructureField } from './field';
import { PLAN_REACH } from './plan';

export { NPC_ROLES, STATION_KINDS } from './settlement';
export { SETTLEMENTS, type SettlementSpec } from './plan';
export type { SettlementSize } from './types';

export const SETTLEMENT_TYPES: readonly PoiType[] = ['town', 'village', 'outpost'];
export const MINOR_PLACE_TYPES: readonly PoiType[] = ['camp', 'ruin', 'shrine', 'tower', 'landmark', 'treasure', 'mine', 'grove'];

/** The points of interest of one land, sorted by what they are. */
export interface LandPlaces {
  /** The town, village or outpost on the zone anchor; null in ocean zones. */
  settlement: Poi | null;
  /** The Warden's lair. */
  lair: Poi | null;
  dungeons: Poi[];
  /** Standalone waystones (the settlement has its own on the plaza). */
  waystones: Poi[];
  /** Camps, ruins, shrines, towers, standing stones, caches, mines and groves. */
  minor: Poi[];
  all: Poi[];
}

/** Everything that stands in a zone, from the public generator API alone. */
export function landPlaces(gen: WorldGenerator, zone: ZoneInfo): LandPlaces {
  const { x, z } = zone.center;
  const all = gen.poisInArea(x - PLAN_REACH, z - PLAN_REACH, x + PLAN_REACH, z + PLAN_REACH).filter((p) => p.zoneId === zone.id);
  return {
    settlement: all.find((p) => SETTLEMENT_TYPES.includes(p.type)) ?? null,
    lair: all.find((p) => p.type === 'boss_lair') ?? null,
    dungeons: all.filter((p) => p.type === 'dungeon'),
    waystones: all.filter((p) => p.type === 'waystone'),
    minor: all.filter((p) => MINOR_PLACE_TYPES.includes(p.type)),
    all,
  };
}

/** The structure layer of a generator made by createWorldGenerator, for tests and debug tools that need the built blocks. */
export function structuresOf(gen: WorldGenerator): StructureField {
  const field = (gen as { structures?: StructureField }).structures;
  if (!field) throw new Error('this world generator has no structure layer');
  return field;
}
