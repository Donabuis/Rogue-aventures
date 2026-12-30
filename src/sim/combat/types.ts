import type { Vec3 } from '../../core/math';
import type { Entity } from '../../core/entity';
import type { StatMod } from '../stats/types';

export type DamageType = 'physical' | 'fire' | 'frost' | 'shock' | 'nature' | 'shadow' | 'radiant' | 'true';
export type Team = 'player' | 'hostile' | 'neutral' | 'friendly';

export interface StatusInstance {
  key: string;
  /** Seconds remaining. */
  t: number;
  stacks: number;
  sourceId: number | null;
  /** Strength captured from the source when applied (scales damage-over-time). */
  power: number;
  tickTimer: number;
}

export interface ActiveAction {
  ability: string;
  phase: 'windup' | 'active' | 'recovery';
  /** Seconds into the current phase. */
  t: number;
  /** Unit aim direction captured when the action started. */
  aim: Vec3;
  targetId: number | null;
  /** Entities already hit by this action (a swing hits each target once). */
  hitIds: number[];
  /** 0..1 for charged attacks. */
  charge: number;
}

export interface CombatComponent {
  team: Team;
  targetId: number | null;
  /** Ability key -> seconds until usable. */
  cooldowns: Record<string, number>;
  action: ActiveAction | null;
  /** Seconds of invulnerability remaining (dodge roll, respawn). */
  iframes: number;
  /** Seconds remaining unable to act (staggered, stunned). */
  stagger: number;
  /** Stagger resistance pool. Reaching 0 staggers; refills out of combat. */
  poise: number;
  blocking: boolean;
  /** Seconds since last dealing or taking damage. In combat while below ~6. */
  combatTimer: number;
  /** Position in the basic attack chain and time left to continue it. */
  combo: number;
  comboTimer: number;
  statuses: StatusInstance[];
  lastHitBy: number | null;
}

/** Damage scaling: base + power * (attacker power stat). */
export interface Scaling {
  base: number;
  power?: number;
}

export interface StatusApply {
  key: string;
  /** 0..1, default 1. */
  chance?: number;
  duration?: number;
  stacks?: number;
}

export interface DamageSpec {
  amount: number;
  type: DamageType;
  /** Roll a critical hit using the source's crit stats (default true for direct hits). */
  canCrit?: boolean;
  /** Knockback speed in blocks/s, applied away from the source or along `dir`. */
  knockback?: number;
  dir?: Vec3;
  /** Stagger damage against poise. */
  poise?: number;
  ability?: string;
  /** Damage over time ticks do not trigger on-hit effects, knockback or hit flashes. */
  dot?: boolean;
  statuses?: StatusApply[];
}

export interface DamageResult {
  /** Health actually removed. */
  dealt: number;
  crit: boolean;
  killed: boolean;
  blocked: boolean;
  /** Target was invulnerable (i-frames) or the hit was otherwise negated. */
  evaded: boolean;
}

export type AbilityKind = 'basic' | 'special' | 'active' | 'ultimate' | 'creature';

export type AbilityEffect =
  /** Hit everything hostile in an arc in front of the user. */
  | { type: 'melee'; range: number; arc: number; damage: Scaling; dtype?: DamageType; knockback?: number; poise?: number; statuses?: StatusApply[]; maxTargets?: number }
  /** Launch one or more projectiles along the aim direction. */
  | { type: 'projectile'; visual: string; speed: number; damage: Scaling; dtype?: DamageType; gravity?: number; radius?: number; count?: number; spread?: number; pierce?: number; lifetime?: number; knockback?: number; statuses?: StatusApply[]; explode?: { radius: number; damage: Scaling } ; homing?: number }
  /** Damage or affect an area after an optional telegraphed delay. */
  | { type: 'aoe'; at: 'self' | 'aim' | 'target'; range?: number; radius: number; damage?: Scaling; dtype?: DamageType; delay?: number; knockback?: number; statuses?: StatusApply[]; heal?: Scaling; affects?: 'enemies' | 'allies' | 'all'; visual?: string }
  /** Move the user quickly along the aim direction. */
  | { type: 'dash'; distance: number; duration: number; iframes?: number; damage?: Scaling; width?: number }
  /** Instantly relocate along the aim direction, stopping at walls. */
  | { type: 'blink'; distance: number }
  | { type: 'status'; target: 'self' | 'allies' | 'target'; status: string; duration?: number; stacks?: number; radius?: number }
  | { type: 'heal'; target: 'self' | 'allies'; amount: Scaling; radius?: number }
  | { type: 'summon'; creature: string; count: number; duration: number }
  | { type: 'leap'; distance: number; height: number; landing?: { radius: number; damage: Scaling; knockback?: number } };

export interface AbilityDef {
  key: string;
  name: string;
  description: string;
  /** Icon id understood by the UI icon renderer. */
  icon: string;
  kind: AbilityKind;
  /** Class key this ability belongs to, if any. */
  classKey?: string;
  cooldown: number;
  mpCost?: number;
  staminaCost?: number;
  /** Seconds before the effects fire. Enemies use long windups so attacks can be read and dodged. */
  windup: number;
  /** Seconds after the effects during which the user cannot act. */
  recovery: number;
  /** Range hint for AI and auto-targeting. */
  range: number;
  /** Animation action name shown on the user (see VisualComponent.action). */
  anim: string;
  /** User can keep moving during windup and recovery. */
  mobile?: boolean;
  effects: AbilityEffect[];
  /** Follow-up ability when used again inside the combo window (basic attack chains). */
  next?: string;
  sfx?: string;
  vfx?: string;
  tags?: string[];
}

export interface StatusDef {
  key: string;
  name: string;
  description: string;
  icon: string;
  kind: 'buff' | 'debuff';
  duration: number;
  maxStacks: number;
  /** Periodic effect per stack. */
  tick?: { interval: number; damage?: Scaling; dtype?: DamageType; heal?: Scaling };
  /** Stat modifiers per stack while active. */
  mods?: StatMod[];
  flags?: Array<'stun' | 'root' | 'silence' | 'invulnerable' | 'stealth' | 'burning' | 'frozen' | 'shielded'>;
  vfx?: string;
}

export interface ProjectileComponent {
  ownerId: number | null;
  team: Team;
  ability: string;
  damage: number;
  dtype: DamageType;
  radius: number;
  /** Seconds until it expires. */
  ttl: number;
  pierce: number;
  knockback: number;
  hitIds: number[];
  statuses?: StatusApply[];
  explode?: { radius: number; damage: number };
  homing: number;
  targetId: number | null;
}

export interface CombatApi {
  dealDamage(source: Entity | null, target: Entity, spec: DamageSpec): DamageResult;
  heal(source: Entity | null, target: Entity, amount: number): number;
  kill(target: Entity, killer?: Entity | null): void;
  applyStatus(source: Entity | null, target: Entity, key: string, opts?: { duration?: number; stacks?: number }): boolean;
  removeStatus(target: Entity, key: string): void;
  hasStatus(target: Entity, key: string): boolean;
  /** Try to start an ability. `aim` is a unit direction. False when it cannot start (cooldown, resources, staggered). */
  useAbility(user: Entity, abilityKey: string, aim: Vec3, targetId?: number | null): boolean;
  canUseAbility(user: Entity, abilityKey: string): boolean;
  isHostile(a: Entity, b: Entity): boolean;
  /** Living entities hostile to `e` within `radius`, nearest first. */
  findTargets(e: Entity, radius: number): Entity[];
  inCombat(e: Entity): boolean;
  /** Bring a dead player back at their respawn point with full vitals. */
  respawnPlayer(player: Entity): void;
}
