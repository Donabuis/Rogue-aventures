/**
 * STATS. Every combatant has a StatsComponent. `final` is what gameplay reads. It is derived:
 *   final[k] = (base[k] + sum of flat mods) * (1 + sum of pct mods)
 * Modules contribute modifiers under their own source id (e.g. "gear:head", "skill:tough_hide",
 * "status:chilled", "boon:ember_3") and never write `final` directly.
 */
export type StatKey =
  | 'maxHp' | 'maxMp' | 'maxStamina'
  /** Scales all damage dealt. */
  | 'power'
  /** Reduces physical damage taken. */
  | 'armor'
  /** Reduces non-physical damage taken. */
  | 'resist'
  /** 0..1 */
  | 'critChance'
  /** Critical damage multiplier, e.g. 1.5. */
  | 'critDamage'
  /** Attack/cast speed and cooldown recovery bonus, 0 = none, 0.2 = 20% faster. */
  | 'haste'
  /** Movement speed multiplier, 1 = normal. */
  | 'moveSpeed'
  /** Per second. */
  | 'hpRegen' | 'mpRegen' | 'staminaRegen'
  /** Fraction of damage dealt returned as health. */
  | 'lifesteal'
  /** Loot quality/quantity bonus, 0 = none. */
  | 'luck'
  /** XP and gold gain bonuses, 0 = none. */
  | 'xpGain' | 'goldFind'
  /** Traversal multipliers, 1 = normal. Permanent upgrades raise these everywhere in the world. */
  | 'jumpPower' | 'glideSpeed' | 'climbSpeed' | 'swimSpeed'
  /** Block breaking / harvesting speed multiplier, 1 = normal. */
  | 'gatherSpeed'
  /** Bonus to taming success, 0 = none. */
  | 'tamePower'
  // eslint-disable-next-line @typescript-eslint/ban-types
  | (string & {});

export interface StatMod {
  stat: StatKey;
  /** Flat amount added before percentages. */
  add?: number;
  /** Fractional bonus: 0.1 = +10%. Percentages from all sources add together. */
  pct?: number;
}

export interface StatsComponent {
  base: Record<string, number>;
  /** Modifier lists keyed by source id. */
  mods: Record<string, StatMod[]>;
  final: Record<string, number>;
  dirty: boolean;
}

/** Vital resources. Maximums come from stats (maxHp, maxMp, maxStamina). */
export interface Vitals {
  hp: number;
  mp: number;
  stamina: number;
  /** Seconds until natural regeneration resumes for each resource. */
  hpDelay: number;
  mpDelay: number;
  staminaDelay: number;
}
