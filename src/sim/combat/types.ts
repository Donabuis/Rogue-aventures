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
  /** Remaining absorb pool of a shield status. */
  value?: number;
}

/** A follow-up scheduled inside an action's active phase. Owned by combat. */
export interface ActionStep {
  /** 'effect' re-runs an effect, 'strike' hits one target of a sequenced area, 'dash' sweeps for dash damage, 'land' resolves a leap. */
  kind: 'effect' | 'strike' | 'dash' | 'land';
  /** Index into AbilityDef.effects. */
  effect: number;
  /** Seconds into the active phase at which the step runs (for 'dash' and 'land': when it ends at the latest). */
  at: number;
  targetId?: number;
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
  /**
   * The button is still held (charged attacks and held stances). Undefined when nothing is holding it:
   * a charge then runs to full and a stance lasts its default time. See CombatApi.releaseAbility.
   */
  held?: boolean;
  /** World point the ability is aimed at (area abilities, leaps, projectiles), when the user supplied one. */
  point?: Vec3;
  /** Remaining follow-ups of the active phase. Owned by combat. */
  steps?: ActionStep[];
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
  /** Seconds since `blocking` became true. A hit taken within the parry window of raising the block is parried. */
  blockTime?: number;
  /** Seconds since death, while the corpse fades. Undefined while alive. */
  deadTime?: number;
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
  /** Added to the source's critical chance for this hit. */
  critBonus?: number;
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

/** Extra damage against targets that carry any of the listed statuses. */
export interface StatusBonus {
  statuses: string[];
  mul: number;
}

/** Run an effect several times: `count` executions in total, `interval` seconds apart. */
export interface EffectRepeat {
  count: number;
  interval: number;
}

export type AbilityEffect =
  /**
   * Hit everything hostile in an arc in front of the user. `arc` is the full angle in radians.
   * `delay` postpones the swing after the ability fires (e.g. to land at the end of a lunge); `repeat` swings several times.
   */
  | { type: 'melee'; range: number; arc: number; damage: Scaling; dtype?: DamageType; knockback?: number; poise?: number; statuses?: StatusApply[]; maxTargets?: number; delay?: number; repeat?: EffectRepeat; critBonus?: number; bonusVs?: StatusBonus }
  /**
   * Launch one or more projectiles along the aim direction. `spread` is the full fan angle in radians across `count`
   * projectiles (random scatter for a single one). `pierce` is the number of extra targets it passes through. An explosion
   * also applies `statuses` to everything it hits. `chain` makes it jump to the nearest unhit enemy within that many blocks
   * after each hit, spending one `pierce` per jump.
   */
  | { type: 'projectile'; visual: string; speed: number; damage: Scaling; dtype?: DamageType; gravity?: number; radius?: number; count?: number; spread?: number; pierce?: number; lifetime?: number; knockback?: number; statuses?: StatusApply[]; explode?: { radius: number; damage: Scaling } ; homing?: number; poise?: number; delay?: number; repeat?: EffectRepeat; critBonus?: number; bonusVs?: StatusBonus; chain?: number }
  /**
   * Damage or affect an area after an optional telegraphed delay. With `length` the area is a line of half-width `radius`
   * starting at the centre and running along the aim (`across`: centred on the point, perpendicular to the aim).
   * With `duration` it lingers and applies its damage (as damage over time) and statuses every `interval` seconds.
   * `maxTargets` caps the targets (nearest first). `sequence` strikes the targets one after another, that many seconds
   * apart, `strikes` times in total (cycling through them), and with `follow` the user appears beside each target.
   * `lift` (0..1) turns that share of the knockback upwards.
   */
  | { type: 'aoe'; at: 'self' | 'aim' | 'target'; range?: number; radius: number; damage?: Scaling; dtype?: DamageType; delay?: number; knockback?: number; statuses?: StatusApply[]; heal?: Scaling; affects?: 'enemies' | 'allies' | 'all'; visual?: string; length?: number; across?: boolean; duration?: number; interval?: number; maxTargets?: number; sequence?: number; strikes?: number; follow?: boolean; lift?: number; poise?: number }
  /**
   * Move the user quickly along the aim direction (backwards for a negative distance), damaging what it passes through.
   * With `stop` the dash ends on reaching the first enemy in its way instead of passing through (lunges, charges).
   */
  | { type: 'dash'; distance: number; duration: number; iframes?: number; damage?: Scaling; width?: number; dtype?: DamageType; knockback?: number; poise?: number; statuses?: StatusApply[]; stop?: boolean }
  /** Instantly relocate along the aim direction, stopping at walls. */
  | { type: 'blink'; distance: number }
  | { type: 'status'; target: 'self' | 'allies' | 'target'; status: string; duration?: number; stacks?: number; radius?: number }
  | { type: 'heal'; target: 'self' | 'allies'; amount: Scaling; radius?: number }
  | { type: 'summon'; creature: string; count: number; duration: number }
  /** Jump in an arc to the aimed point (at most `distance` away) and strike the landing area. */
  | { type: 'leap'; distance: number; height: number; landing?: { radius: number; damage: Scaling; knockback?: number; poise?: number; statuses?: StatusApply[] } };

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
  /** 'target': the player needs something under the crosshair to use it. 'spell': blocked by silence when used by a creature. */
  tags?: string[];
  /**
   * Hold to charge: the windup lasts while the button is held, up to `time` seconds (full charge), and the ability fires on
   * release. Damage is multiplied by minMul..maxMul and projectile speed by speedMin..speedMax according to the charge.
   */
  charge?: { time: number; minMul: number; maxMul: number; speedMin?: number; speedMax?: number };
  /**
   * Held stance: the active phase lasts while the button is held (`duration` seconds when nothing holds it).
   * `block` raises a guard (CombatComponent.blocking); `moveMul` scales movement speed meanwhile.
   */
  hold?: { block?: boolean; moveMul?: number; duration?: number };
  /** The user cannot be hit from the moment the ability starts until it ends. */
  invulnerable?: boolean;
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
  /** Statuses removed from the target when this one is applied (fire thaws, frost douses). */
  removes?: string[];
  /** Statuses that cannot be applied while this one is active. */
  blocks?: string[];
  /** On reaching `stacks`, the status is replaced by `into`. */
  convert?: { stacks: number; into: string };
  /** The bearer's next direct hit is a guaranteed critical and/or multiplied, and consumes the status. */
  nextHit?: { crit?: boolean; damageMul?: number };
  /** The bearer's direct hits apply these statuses, optionally only for abilities of the listed kinds. */
  onHit?: { kinds?: AbilityKind[]; statuses: StatusApply[] };
  /** With the 'shielded' flag: damage absorbed before the status breaks, as a fraction of the bearer's maximum health. */
  absorb?: number;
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
  /** Downward acceleration in blocks/s^2. */
  gravity?: number;
  poise?: number;
  critBonus?: number;
  bonusVs?: StatusBonus;
  /** Jump radius of a chaining projectile. */
  chain?: number;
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
  /** Living, unstealthed entities hostile to `e` within `radius`, nearest first. `los` keeps only those in line of sight. */
  findTargets(e: Entity, radius: number, opts?: { los?: boolean }): Entity[];
  inCombat(e: Entity): boolean;
  /** Bring a dead player back at their respawn point with full vitals. Does nothing for hardcore characters. */
  respawnPlayer(player: Entity): void;
  /** Like useAbility, aimed at a world point: area abilities land there (clamped to their range), leaps jump there. */
  useAbilityAt(user: Entity, abilityKey: string, point: Vec3, targetId?: number | null): boolean;
  /** Let go of a charged attack (it fires) or a held stance (it ends). */
  releaseAbility(user: Entity): void;
  /** Abort the action in progress without firing it. */
  cancelAction(user: Entity): void;
  /** Stagger an entity for `seconds`: its action is cancelled and it cannot act or move meanwhile. */
  stagger(target: Entity, seconds: number): void;
  /**
   * True when `attacker`'s abilities may damage `target`: hostile teams, the player against neutral wild creatures,
   * or anything not on the attacker's side that the attacker explicitly targets (`targetId`).
   */
  canHit(attacker: Entity, target: Entity, targetId?: number | null): boolean;
}
