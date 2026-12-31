import type { Vec3 } from '../../core/math';
import type { Entity } from '../../core/entity';
import type { StatKey } from '../stats/types';

export type CreatureFamily =
  | 'beast' | 'bird' | 'insect' | 'reptile' | 'aquatic' | 'plant' | 'undead' | 'elemental' | 'construct'
  | 'humanoid' | 'spirit' | 'aberration' | 'drake';
export type Temperament = 'passive' | 'skittish' | 'neutral' | 'aggressive';
export type CreatureRank = 'normal' | 'elite' | 'champion' | 'boss';
/** Spawn ids of the creatures that belong to a camp, ruin, mine or dungeon begin with this (see places/populations.ts). */
export const PLACE_SPAWN_PREFIX = 'place:';
export type Locomotion = 'ground' | 'flying' | 'swimming' | 'amphibious' | 'hopping';

export interface CreatureDef {
  key: string;
  name: string;
  description?: string;
  family: CreatureFamily;
  temperament: Temperament;
  /** Voxel model key and render scale. */
  model: string;
  scale: number;
  /** Optional colour overrides passed to the model builder. */
  colors?: Record<string, number>;
  body: { radius: number; height: number };
  locomotion: Locomotion;
  /** Stats at level 1. Level scaling is applied by the spawner. */
  stats: Partial<Record<StatKey, number>>;
  /** Ground/air speed in blocks per second. */
  speed: number;
  /** Ability keys it can use. The first is its default attack. */
  abilities: string[];
  /** AI archetype key: 'melee', 'ranged', 'charger', 'skirmisher', 'caster', 'ambusher', 'swarm', 'guardian', 'flee', 'boss', ... */
  behavior: string;
  aggroRange: number;
  leashRange: number;
  loot: string;
  /** XP multiplier relative to a standard enemy of its level. */
  xp: number;
  /** Biome keys it spawns in, with relative weight. */
  biomes: Record<string, number>;
  /** Spawns only at night / only by day / any. */
  time?: 'day' | 'night' | 'any';
  /** Where it spawns: surface, cave (underground air pockets), water. */
  habitat?: 'surface' | 'cave' | 'water';
  group: [number, number];
  /** Lowest zone level it appears in. */
  minLevel?: number;
  rank?: CreatureRank;
  tame?: { food: string; difficulty: number; mountable?: boolean; role?: 'fighter' | 'guardian' | 'healer' | 'gatherer' | 'mount' };
  tags?: string[];
}

export interface CreatureComponent {
  level: number;
  rank: CreatureRank;
  /** Stable id of the spawn point or marker that produced it, so cleared camps stay cleared for a while. */
  spawnId: string | null;
  /** Set when tamed. */
  ownerId: number | null;
  /** Pet progress when tamed. */
  petXp: number;
  petName: string | null;
  /** Seconds without a player nearby before despawning. */
  idleTime: number;
}

export interface AIComponent {
  archetype: string;
  state: string;
  /** Seconds in the current state. */
  timer: number;
  home: Vec3;
  targetId: number | null;
  aggroRange: number;
  leashRange: number;
  /** Current movement goal, if any. */
  goal: Vec3 | null;
  /** Scratch space for behaviours. Keep values JSON-serializable. */
  data: Record<string, number | string | boolean | null>;
}

export interface SpawnOptions {
  level?: number;
  rank?: CreatureRank;
  spawnId?: string;
  ownerId?: number;
  yaw?: number;
}

export interface SpawnApi {
  /** Create a creature at a position, scaled to a level (default: the zone level at that position). */
  spawnCreature(key: string, pos: Vec3, opts?: SpawnOptions): Entity | null;
  /** Level a creature would have at a position for the current world tier. */
  levelAt(x: number, z: number): number;
  /** Remove every non-persistent creature (used by tests and by sleeping). */
  clearCreatures(): void;
  /**
   * True while a spawn id is remembered as recently cleared: kills of creatures carrying that
   * `creature.spawnId` keep it empty for a few minutes. Ambient spawns use ids of the form "cell:<cx>:<cz>".
   */
  isCleared(spawnId: string): boolean;
}
