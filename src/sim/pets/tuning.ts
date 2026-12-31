import { clamp } from '../../core/math';
import { creatureArmorPerLevel, creatureHpMul, creaturePowerMul, expectedPlayerHp, expectedPlayerPower } from '../balance';
import type { CreatureDef } from '../creatures/types';
import { MOVE } from '../physics/tuning';

export type PetRole = NonNullable<NonNullable<CreatureDef['tame']>['role']>;

export const MAX_PETS = 12;
export const PET_NAME_MAX = 16;
/** Kills after which the bestiary reveals what a creature eats (the journal's rule). */
export const TAME_HINT_KILLS = 5;

export const TAMING = {
  /** Ticks between refreshes of the offers and moods of nearby creatures. */
  refreshTicks: 12,
  /** Creatures this close are looked at, and react to their favourite food in the player's pack. */
  noticeRange: 16,
  /** Reach of an offer, from the player's eyes to the middle of the creature. */
  offerRange: 4,
  /** An aggressive creature takes food only below this share of its health (or while it is still calm from the last bite). */
  weakened: 0.35,
  /** First bite of a difficulty 1 creature; harder ones trust more slowly. */
  baseGain: 0.42,
  difficultyPower: 0.65,
  spread: 0.1,
  /** Seconds it chews before it takes more, and seconds it stays put after a bite. */
  eatTime: 2,
  calmTime: 12,
  /** Trust lost per second once it is no longer calm or the player has walked off. */
  decay: 0.02,
  walkAwayRange: 10,
  /** Trust lost when the player hurts it. */
  hurtLoss: 0.35,
  /** Seconds after being hurt in which a creature will not be coaxed. */
  waryTime: 6,
} as const;

/** Trust won by one offering, before the random spread. */
export const tameGain = (difficulty: number, tamePower: number): number =>
  (TAMING.baseGain / Math.pow(Math.max(1, difficulty), TAMING.difficultyPower)) * (1 + Math.max(0, tamePower));

export const PET = {
  thinkTicks: 4,
  /** Left farther behind than this, a pet appears next to its owner; one told to stay holds out longer. */
  teleportRange: 40,
  stayRange: 60,
  /** Seconds without getting closer before a pet that is behind gives up on walking. */
  lagTime: 5,
  /** A pet picks fights only this close to its owner, and breaks off beyond the second distance. */
  engageRange: 22,
  breakRange: 28,
  /** Fighters go for hostile creatures this close on their own; a waiting pet guards this radius around its post. */
  fighterRange: 8,
  guardRange: 8,
  /** Seconds an attack by or on the owner is remembered. */
  grudge: 6,
  /** Seconds a target the pet could not reach is left alone. */
  ignoreTime: 8,
  recover: 90,
  xpShare: 0.6,
  /** Multiplier on earned XP for each level a pet is behind its owner. */
  catchUpPerLevel: 0.15,
  tauntRange: 7,
  tauntInterval: 5,
  healInterval: 7,
  healBelow: 0.85,
  healShare: 0.05,
  /** How far behind its owner a healer stays while there is an enemy about. */
  healerDistance: 5,
  fetchRange: 10,
  /** Seconds the pet button is held to open the companions window instead of changing the order. */
  holdTime: 0.45,
} as const;

/**
 * Companion multipliers on the creature scaling of balance.ts, by role, and the band around the
 * expected player of the same level that the result is held in. Small animals are lifted into the
 * band so every companion is worth its food; big ones never outgrow the player.
 */
const ROLE_SCALE: Record<PetRole, { hp: number; power: number; hpMin: number; hpMax: number; powerMin: number; powerMax: number }> = {
  fighter: { hp: 1.5, power: 1.1, hpMin: 0.5, hpMax: 0.8, powerMin: 0.55, powerMax: 0.85 },
  guardian: { hp: 1.9, power: 0.85, hpMin: 0.75, hpMax: 0.95, powerMin: 0.4, powerMax: 0.65 },
  healer: { hp: 1.4, power: 0.8, hpMin: 0.45, hpMax: 0.7, powerMin: 0.35, powerMax: 0.6 },
  gatherer: { hp: 1.4, power: 0.9, hpMin: 0.45, hpMax: 0.7, powerMin: 0.35, powerMax: 0.6 },
  mount: { hp: 1.5, power: 0.9, hpMin: 0.6, hpMax: 0.85, powerMin: 0.45, powerMax: 0.7 },
};

export const roleOf = (def: CreatureDef): PetRole => def.tame?.role ?? 'fighter';

export interface PetStats {
  maxHp: number;
  power: number;
  armor: number;
}

export function petStats(def: CreatureDef, level: number): PetStats {
  const r = ROLE_SCALE[roleOf(def)];
  const hp = expectedPlayerHp(level);
  const power = expectedPlayerPower(level);
  return {
    maxHp: Math.round(clamp((def.stats.maxHp ?? 55) * creatureHpMul(level) * r.hp, hp * r.hpMin, hp * r.hpMax)),
    power: clamp((def.stats.power ?? 10) * creaturePowerMul(level) * r.power, power * r.powerMin, power * r.powerMax),
    armor: (def.stats.armor ?? 0) + creatureArmorPerLevel * (level - 1),
  };
}

export const RIDE = {
  /** Blocks per second of a player sprinting on foot. */
  sprint: 5.4 * MOVE.sprintMul,
  /** Even the slowest mount gallops this much faster than its rider could run. */
  minOverSprint: 1.15,
  /** Bonus a rider's guidance gives over the speed the creature runs at on its own. */
  bonus: 1.35,
  maxSpeed: 13.5,
  jumpSpeed: 14.2,
  /** A direct hit for this share of the rider's health throws them off. */
  hardHit: 0.12,
  /** The active pet can be mounted from this far; farther away it is whistled over first. */
  reach: 6,
  /** Height of a rider's hips above their feet, less how deep they sit. */
  hips: 0.58,
} as const;

/** Gallop speed under a rider, blocks per second. Trotting (without the sprint button) is 1/1.55 of it. */
export const rideSpeed = (def: CreatureDef): number =>
  Math.min(RIDE.maxSpeed, Math.max(RIDE.sprint * RIDE.minOverSprint, def.speed * RIDE.bonus));

/** Height of the back of each rideable model at scale 1, in blocks. */
const BACK_HEIGHT: Record<string, number> = { stag: 1.37, boar: 1.08, bear: 1.6, ram: 1.14, tortoise: 1.13, lizard: 0.42, crystalback: 1.02 };

/** Height of the rider's feet above the mount's feet that puts them on its back. */
export function seatHeight(def: CreatureDef): number {
  return (BACK_HEIGHT[def.model] ?? def.body.height / def.scale * 0.8) * def.scale - RIDE.hips;
}
