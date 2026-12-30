import type { StatMod } from '../stats/types';

/** Display names of every stat that skills, boons and class growth can touch. */
export const STAT_LABELS: Record<string, string> = {
  maxHp: 'Max Health', maxMp: 'Max Mana', maxStamina: 'Max Stamina', power: 'Power', armor: 'Armour', resist: 'Resistance',
  critChance: 'Critical Chance', critDamage: 'Critical Damage', haste: 'Haste', moveSpeed: 'Move Speed',
  hpRegen: 'Health Regen', mpRegen: 'Mana Regen', staminaRegen: 'Stamina Regen', lifesteal: 'Lifesteal', luck: 'Luck',
  xpGain: 'XP Gain', goldFind: 'Gold Find', jumpPower: 'Jump Power', glideSpeed: 'Glide Speed', climbSpeed: 'Climb Speed',
  swimSpeed: 'Swim Speed', gatherSpeed: 'Gather Speed', tamePower: 'Taming', backstab: 'Backstab Damage',
  blockPower: 'Block Strength', physicalPower: 'Physical Damage', firePower: 'Fire Damage', frostPower: 'Frost Damage',
  shockPower: 'Shock Damage', naturePower: 'Nature Damage', shadowPower: 'Shadow Damage', radiantPower: 'Radiant Damage',
  dotPower: 'Damage over Time', healPower: 'Healing', poisePower: 'Stagger Power', thorns: 'Thorns',
};

/** Stats measured in plain points, where a flat modifier reads "+4" instead of "+4%". */
const FLAT_STATS: Record<string, 1> = {
  maxHp: 1, maxMp: 1, maxStamina: 1, power: 1, armor: 1, resist: 1, hpRegen: 1, mpRegen: 1, staminaRegen: 1,
};

/** True when a flat modifier to this stat is a fraction (0.05 = 5%) rather than a number of points. */
export const isFractionStat = (stat: string): boolean => !(stat in FLAT_STATS);

const trim = (v: number): string => String(Math.round(v * 100) / 100);
const signed = (v: number, suffix: string): string => `${v < 0 ? '-' : '+'}${trim(Math.abs(v))}${suffix}`;

/** "+4% Armour, +2 Health Regen" for a modifier list at a rank. */
export function describeMods(mods: readonly StatMod[], rank = 1): string {
  const parts: string[] = [];
  for (const m of mods) {
    const label = STAT_LABELS[m.stat] ?? m.stat;
    if (m.add) parts.push(`${isFractionStat(m.stat) ? signed(m.add * rank * 100, '%') : signed(m.add * rank, '')} ${label}`);
    if (m.pct) parts.push(`${signed(m.pct * rank * 100, '%')} ${label}`);
  }
  return parts.join(', ');
}

/** A modifier list multiplied by a rank or stack count. */
export function scaleMods(mods: readonly StatMod[], times: number): StatMod[] {
  const out: StatMod[] = [];
  for (const m of mods) {
    const scaled: StatMod = { stat: m.stat };
    if (m.add) scaled.add = m.add * times;
    if (m.pct) scaled.pct = m.pct * times;
    out.push(scaled);
  }
  return out;
}
