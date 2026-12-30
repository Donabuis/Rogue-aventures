import type { Entity } from '../../core/entity';
import type { VfxCue } from '../../core/event-types';
import type { Game } from '../../core/game';
import type { Vec3 } from '../../core/math';
import type { CreatureRank } from '../creatures/types';
import { getStat } from '../stats/stats';
import type {
  AbilityDef, AbilityKind, ActiveAction, CombatApi, CombatComponent, DamageType, ProjectileComponent, Scaling, StatusApply, StatusBonus, StatusDef, Team,
} from './types';

/** Seconds without dealing or taking damage before an entity counts as out of combat. */
export const IN_COMBAT_TIME = 6;
/** Seconds a dead non-player entity stays before it is removed, the last CORPSE_FADE of them fading out. */
export const CORPSE_TIME = 2.5;
export const CORPSE_FADE = 1;
/** A block raised at most this long before a hit parries it. */
export const PARRY_WINDOW = 0.2;
export const PARRY_STAGGER = 1.2;
export const GUARD_BREAK_STAGGER = 0.8;
/** Share of damage a guard stops when the blockPower stat adds nothing, and the most it can ever stop. */
export const BLOCK_BASE = 0.5;
export const BLOCK_CAP = 0.9;
/** Stamina a blocked hit costs: a flat part plus a part for the share of maximum health the hit would have removed. */
export const BLOCK_STAMINA_FLAT = 8;
export const BLOCK_STAMINA_PER_HP = 60;
export const HP_REGEN_DELAY = 5;
export const POISE_MAX = 100;
/** Poise regained per second once out of combat. */
export const POISE_REFILL = 50;
export const STAGGER_TIME = 0.6;
export const HIT_FLASH = 0.12;
/** Direct hits from within this distance are reflected by thorns. */
export const THORNS_RANGE = 4;
/** Dot product limits between the target's facing and the direction to the attacker. */
export const BACKSTAB_DOT = -0.5;
export const FRONTAL_DOT = 0.2;
/** Cues further than this from the local player are not emitted. */
export const CUE_RANGE = 48;
export const RESPAWN_IFRAMES = 2;
export const DEATH_GOLD_LOSS = 0.1;
/** Fallback radius for ally-targeted effects that give none. */
export const ALLY_RADIUS = 8;
/** "No limit" for area target caps. Finite, so zones stay JSON-serializable. */
export const ALL_TARGETS = 999;

export const DTYPE_COLOR: Record<DamageType, number> = {
  physical: 0xf2efe6, fire: 0xff7a2a, frost: 0x8fd8ff, shock: 0xfff27a, nature: 0x7bd44a, shadow: 0x9a5cff, radiant: 0xfff0b0, true: 0xffffff,
};
/** Burst effect cue for an explosion or area of each damage type. */
export const BURST_VFX: Record<DamageType, string> = {
  physical: 'dust', fire: 'explosion_fire', frost: 'explosion_frost', shock: 'shock_burst', nature: 'nature_burst', shadow: 'shadow_burst',
  radiant: 'radiant_burst', true: 'magic_ring',
};
const TYPE_POWER: Record<DamageType, string | null> = {
  physical: 'physicalPower', fire: 'firePower', frost: 'frostPower', shock: 'shockPower', nature: 'naturePower',
  shadow: 'shadowPower', radiant: 'radiantPower', true: null,
};
/** Knockback kept by each creature rank. */
const RANK_KNOCKBACK: Record<CreatureRank, number> = { normal: 1, elite: 0.6, champion: 0.3, boss: 0 };
/** Duration multiplier of stuns, roots and freezes per rank. Bosses are immune. */
export const RANK_CONTROL: Record<CreatureRank, number> = { normal: 1, elite: 0.75, champion: 0.5, boss: 0 };

export type StatusFlag = NonNullable<StatusDef['flags']>[number];

export const levelOf = (e: Entity): number => e.player?.level ?? e.creature?.level ?? 1;
export const rankOf = (e: Entity): CreatureRank => e.creature?.rank ?? 'normal';
export const radiusOf = (e: Entity): number => (e.body ? e.body.radius : 0.4);
export const heightOf = (e: Entity): number => (e.body ? e.body.height : 1);
export const centerY = (e: Entity): number => e.pos.y + heightOf(e) * 0.5;
export const chestY = (e: Entity): number => e.pos.y + heightOf(e) * 0.72;
export const living = (e: Entity): boolean => !e.removed && e.vitals !== undefined && e.vitals.hp > 0;

const side = (team: Team): number => (team === 'player' || team === 'friendly' ? 1 : team === 'hostile' ? -1 : 0);
export const hostileTeams = (a: Team, b: Team): boolean => side(a) * side(b) < 0;
export const alliedTeams = (a: Team, b: Team): boolean => side(a) * side(b) > 0;

/**
 * Whether an attack by `team` (from `attacker`, when it still exists) may damage `target`. Hostile sides always
 * can; the player can also hit neutral wild creatures; an explicit target is fair game unless it is an ally.
 * Destructible objects (vitals but no combat component) can be hit by anyone except neutrals.
 */
export function canHitTarget(attacker: Entity | null, team: Team, target: Entity, targetId: number | null | undefined): boolean {
  if (target === attacker || !living(target)) return false;
  const other = target.combat?.team;
  if (other === undefined) return target.kind === 'object' && team !== 'neutral';
  if (hostileTeams(team, other)) return true;
  if (alliedTeams(team, other)) return false;
  if (targetId != null && target.id === targetId) return true;
  return team === 'player' && other === 'neutral' && target.kind === 'creature' && !target.creature?.ownerId;
}

export const scaled = (s: Scaling, user: Entity | null): number => s.base + (s.power ? s.power * (user ? getStat(user, 'power') : 0) : 0);
/** Speed-up factor for windups, recoveries and cooldowns. */
export const hasteMul = (e: Entity): number => Math.max(0.4, 1 + getStat(e, 'haste'));
export const typePower = (e: Entity, dtype: DamageType): number => {
  const key = TYPE_POWER[dtype];
  return key ? getStat(e, key) : 0;
};

/** Fraction of knockback a target keeps: big bodies, high ranks and steady stances resist. */
export function knockbackScale(target: Entity): number {
  const size = Math.min(1, Math.max(0.3, 0.45 / Math.max(0.2, radiusOf(target))));
  return RANK_KNOCKBACK[rankOf(target)] * size * Math.max(0, 1 - getStat(target, 'stability'));
}

let sortX = 0;
let sortZ = 0;
const byDistance = (a: Entity, b: Entity): number =>
  (a.pos.x - sortX) ** 2 + (a.pos.z - sortZ) ** 2 - ((b.pos.x - sortX) ** 2 + (b.pos.z - sortZ) ** 2) || a.id - b.id;
/** Sort entities in place by horizontal distance to a point, nearest first (ties by id, so the order is deterministic). */
export function sortByDistance(list: Entity[], x: number, z: number): Entity[] {
  sortX = x;
  sortZ = z;
  return list.sort(byDistance);
}

export function statusBonus(target: Entity, bonus: StatusBonus | undefined): number {
  const list = target.combat?.statuses;
  if (!bonus || !list) return 1;
  for (let i = 0; i < list.length; i++) if (bonus.statuses.includes((list[i] as { key: string }).key)) return bonus.mul;
  return 1;
}

/** A circle, or (with `length`) a line from the centre along (dirX, dirZ) with half-width `radius`. */
export interface Area {
  x: number;
  y: number;
  z: number;
  radius: number;
  length: number;
  dirX: number;
  dirZ: number;
}

/** What an area does to the entities inside it. */
export interface AreaHit {
  ability: string;
  affects: 'enemies' | 'allies' | 'all';
  damage: number;
  dtype: DamageType;
  /** Lingering ground ticks count as damage over time and apply their statuses directly. */
  dot: boolean;
  knockback: number;
  lift: number;
  poise: number;
  heal: number;
  statuses?: StatusApply[];
  maxTargets: number;
  /** The attacker's explicit target, which may be hit even when it is not on a hostile team. */
  targetId: number | null;
  /** An entity the area skips (the direct-hit target of an exploding projectile). */
  excludeId: number | null;
}

/** A delayed and/or lingering area. Plain data: it is stored in the save file. */
export interface Zone extends Area, AreaHit {
  ownerId: number | null;
  team: Team;
  /** Seconds until the first application. */
  delay: number;
  /** Seconds it lingers after the delay; 0 for a single burst. */
  ttl: number;
  interval: number;
  timer: number;
  /** Effect cue played on each burst. */
  visual: string | null;
}

export interface ProjectileSpec {
  ability: string;
  visual: string;
  damage: number;
  dtype: DamageType;
  speed: number;
  gravity: number;
  radius: number;
  lifetime: number;
  pierce: number;
  knockback: number;
  poise: number;
  homing: number;
  chain: number;
  critBonus: number;
  bonusVs?: StatusBonus;
  statuses?: StatusApply[];
  explode?: { radius: number; damage: number };
  targetId: number | null;
}

/**
 * Internal wiring between the parts of the combat module. Each part installs its functions here, so the
 * parts can call each other without importing one another's closures.
 */
export interface Ctx {
  game: Game;
  api: CombatApi;
  sfx(name: string, pos: Vec3, volume?: number, pitch?: number): void;
  vfx(cue: VfxCue): void;

  flag(e: Entity, flag: StatusFlag): boolean;
  updateStatuses(e: Entity, c: CombatComponent, dt: number): void;
  clearStatuses(e: Entity): void;
  /** Consume the attacker's next-hit statuses. Returns the damage multiplier; `forceCrit` is set on the context. */
  takeNextHit(source: Entity): number;
  nextHitCrit: boolean;
  /** Statuses the attacker's own buffs add to a direct hit. */
  applyOnHit(source: Entity, target: Entity, kind: AbilityKind | undefined): void;
  /** Let shields soak up damage. Returns what is left. */
  absorb(target: Entity, amount: number): number;
  applyList(source: Entity | null, target: Entity, list: StatusApply[] | undefined): void;

  startAbility(user: Entity, def: AbilityDef, aim: Vec3, targetId: number | null, point: Vec3 | null, held: boolean | undefined): boolean;
  /** Why an ability cannot start right now, or null. */
  useBlocker(user: Entity, def: AbilityDef): UseBlocker | null;
  updateAction(e: Entity, c: CombatComponent, a: ActiveAction, dt: number): void;
  endAction(e: Entity): void;

  spawnProjectile(owner: Entity, origin: Vec3, dir: Vec3, spec: ProjectileSpec): Entity;
  updateProjectile(e: Entity, p: ProjectileComponent, dt: number): void;

  /** Apply an area once. Returns the number of entities affected. */
  resolveArea(source: Entity | null, team: Team, area: Area, hit: AreaHit): number;
  /** Entities an attack by `team` can hit inside an area, nearest to the centre first. The array is reused. */
  collectArea(source: Entity | null, team: Team, area: Area, affects: 'enemies' | 'allies' | 'all', targetId: number | null): Entity[];
  addZone(zone: Zone): void;
  updateZones(dt: number): void;
  /** Register a summoned creature that disappears after `duration` seconds. */
  summoned(e: Entity, duration: number): void;
  /** Ground level under a point, for placing area effects. */
  groundY(x: number, y: number, z: number): number;
}

export type UseBlocker = 'busy' | 'cooldown' | 'mana' | 'stamina' | 'disabled';
