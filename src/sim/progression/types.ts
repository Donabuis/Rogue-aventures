import type { Vec3 } from '../../core/math';
import type { Entity } from '../../core/entity';
import type { StatKey, StatMod } from '../stats/types';
import type { ItemStack, WeaponType } from '../items/types';

/** Per-class progress. A character keeps separate progress for every class it has played. */
export interface ClassProgress {
  level: number;
  xp: number;
  skillPoints: number;
  /** Skill node key -> rank. */
  skills: Record<string, number>;
  /** Ability keys in the action slots: [ability1, ability2, ability3, ultimate]. */
  loadout: Array<string | null>;
}

export interface Appearance {
  skin: number;
  hair: number;
  hairStyle: number;
  primary: number;
  secondary: number;
  /** Body proportions variant. */
  build: number;
}

/**
 * Everything that makes an entity a player character. All of it persists and none of it is ever
 * reset by travelling: level, skills, gear, traversal unlocks and boons work everywhere.
 */
export interface PlayerComponent {
  name: string;
  classKey: string;
  /** Mirror of the active class's progress for convenient reads. */
  level: number;
  xp: number;
  skillPoints: number;
  skills: Record<string, number>;
  loadout: Array<string | null>;
  /** Progress of every class played, including the active one. */
  classes: Record<string, ClassProgress>;
  /**
   * Permanent unlock tiers: 'glider', 'climbing', 'boat', 'mount', 'doubleJump', 'lantern', ...
   * 0 or missing = locked. Higher tiers are upgrades. Unlocks are account-style: never per zone.
   */
  unlocks: Record<string, number>;
  /** Permanent boons earned by liberating zones and beating wardens. Each grants stat modifiers forever. */
  boons: string[];
  appearance: Appearance;
  respawn: Vec3 | null;
  /** World tier chosen for scaling: 0 normal, each tier raises enemy level and loot quality. */
  worldTier: number;
  /** Highest world tier unlocked. */
  maxWorldTier: number;
  /** Lifetime counters: kills, deaths, blocksPlaced, distance, playtime, ... */
  counters: Record<string, number>;
  /** Ids of discovered points of interest and zones. */
  discovered: Record<string, 1>;
  /** Creature key -> kill count. */
  bestiary: Record<string, number>;
  /** Learned locked recipes. */
  recipes: Record<string, 1>;
  /** Liberated zone ids. */
  liberated: Record<string, 1>;
  /** Entity ids of owned companions; the active one follows the player. */
  activePetId: number | null;
  /** Free-form flags for tutorials and one-time events. */
  flags: Record<string, number>;
  hardcore: boolean;
  /** Zone and point-of-interest ids whose discovery XP has been paid, so a place rewards only once. */
  explored?: Record<string, 1>;
}

export interface ClassDef {
  key: string;
  name: string;
  /** One-line fantasy and playstyle. */
  description: string;
  color: number;
  icon: string;
  /** Stats at level 1 and growth per level. */
  baseStats: Partial<Record<StatKey, number>>;
  perLevel: Partial<Record<StatKey, number>>;
  weaponTypes: WeaponType[];
  /** Basic attack chain start used when no weapon overrides it. */
  basicAbility: string;
  /** Ability bound to the special button (right mouse). */
  specialAbility: string;
  startingItems: ItemStack[];
  /** Loadout a new character starts with. */
  startingLoadout: Array<string | null>;
  skillTree: SkillNodeDef[];
  /** Player model appearance defaults. */
  outfit: { primary: number; secondary: number };
  /** Active ability known from level 1 without a skill node. */
  starterAbility?: string;
  /** The class ultimate: the only ability that fits loadout slot 3. */
  ultimateAbility?: string;
}

export type SkillEffect =
  | { type: 'stat'; mods: StatMod[] }
  | { type: 'ability'; ability: string }
  | { type: 'unlock'; key: string; tier: number }
  | { type: 'perk'; perk: string; value?: number };

export interface SkillNodeDef {
  key: string;
  name: string;
  description: string;
  icon: string;
  /** Branch name inside the class tree (three branches per class). */
  branch: string;
  /** Layout position inside the branch. */
  row: number;
  col: number;
  maxRank: number;
  /** Nodes that must have at least one rank first. */
  requires?: string[];
  requiresLevel?: number;
  /** Effect per rank. */
  effect: SkillEffect;
  /** Further effects per rank, applied together with `effect` (capstones pair a stat package with a perk). */
  extraEffects?: SkillEffect[];
}

/** A permanent, world-independent reward. */
export interface BoonDef {
  key: string;
  name: string;
  description: string;
  icon: string;
  mods: StatMod[];
  /** How many times the boon can be granted to one character; the modifiers scale with the count. Default 1. */
  maxStacks?: number;
}

/** The parts of the mastery number, for the character sheet. */
export interface MasteryBreakdown {
  /** Sum of the levels of every class played. */
  classLevels: number;
  /** One point per 10 bestiary entries, and the entry count behind it. */
  bestiary: number;
  bestiaryEntries: number;
  /** One point per 5 discovered points of interest, and the count behind it. */
  discoveries: number;
  discoveredPois: number;
  /** One point per liberated zone. */
  liberated: number;
  total: number;
  /** Bonus steps earned: one per 10 mastery points, each +1% power and +1% max health. */
  bonusSteps: number;
  /** Mastery total at which the next bonus step is earned. */
  nextBonusAt: number;
}

export interface ProgressionApi {
  addXp(player: Entity, amount: number, source?: string): void;
  /** XP needed to go from `level` to `level + 1`. */
  xpToNext(level: number): number;
  canUnlockSkill(player: Entity, nodeKey: string): boolean;
  unlockSkill(player: Entity, nodeKey: string): boolean;
  /** Refund all skill points of the active class. */
  respec(player: Entity): void;
  setLoadout(player: Entity, slot: number, abilityKey: string | null): boolean;
  /** Abilities the player has learned for the active class. */
  knownAbilities(player: Entity): string[];
  /** Rank of a perk granted by skills (0 when not owned). */
  perk(player: Entity, perk: string): number;
  grantUnlock(player: Entity, key: string, tier: number): void;
  unlockTier(player: Entity, key: string): number;
  grantBoon(player: Entity, boonKey: string): boolean;
  switchClass(player: Entity, classKey: string): boolean;
  /** Recompute base stats and skill/boon modifiers after any change. */
  refresh(player: Entity): void;
  /** Sum of all class levels plus collection bonuses: the account-wide progress number. */
  mastery(player: Entity): number;
  setWorldTier(player: Entity, tier: number): boolean;
  /** The parts of `mastery`, for the UI. */
  masteryBreakdown(player: Entity): MasteryBreakdown;
  /** Enemy level of a zone for a player: zone level + WORLD_TIER_LEVELS x the player's world tier. */
  effectiveZoneLevel(zoneLevel: number, player?: Entity | null): number;
  /** Raise the highest selectable world tier (never lowers it). False when nothing changed. */
  unlockWorldTier(player: Entity, tier: number): boolean;
  /** How many times the player holds a boon. */
  boonStacks(player: Entity, boonKey: string): number;
  /** Known abilities that may go into a loadout slot: actives for slots 0 to 2, the ultimate for slot 3. */
  loadoutChoices(player: Entity, slot: number): string[];
}

declare module '../../core/events' {
  interface GameEvents {
    /** A skill node gained a rank. */
    'player:skill': { player: Entity; node: string; rank: number };
    /** All skill points of the active class were refunded. */
    'player:respec': { player: Entity };
    'player:classChanged': { player: Entity; classKey: string; previous: string };
    'player:worldTier': { player: Entity; tier: number; maxTier: number };
  }
}
