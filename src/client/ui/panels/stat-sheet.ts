/** The character sheet: which stats are listed, in what groups, and what each one means. Pure data and formatting. */
import { STAT_LABELS } from '../../../sim/progression/describe';
import { formatStatTotal, statLabel } from './item-info';

export interface SheetRow {
  stat: string;
  label: string;
  value: string;
  help: string;
}

export interface SheetGroup {
  title: string;
  rows: SheetRow[];
}

const GROUPS: Array<[title: string, stats: string[]]> = [
  ['Vitals', ['maxHp', 'maxMp', 'maxStamina', 'hpRegen', 'mpRegen', 'staminaRegen']],
  ['Offence', ['power', 'critChance', 'critDamage', 'haste', 'lifesteal', 'poisePower']],
  ['Defence', ['armor', 'resist', 'blockPower', 'thorns']],
  ['Travel and fortune', ['moveSpeed', 'jumpPower', 'climbSpeed', 'swimSpeed', 'glideSpeed', 'gatherSpeed', 'luck', 'goldFind', 'xpGain', 'tamePower']],
];

/** Stats that only appear on the sheet once the character has some. */
const SITUATIONAL = [
  'physicalPower', 'firePower', 'frostPower', 'shockPower', 'naturePower', 'shadowPower', 'radiantPower', 'dotPower', 'healPower', 'backstab',
];

export const STAT_HELP: Record<string, string> = {
  maxHp: 'How much damage you can take before you fall.',
  maxMp: 'Fuel for spells and most class abilities.',
  maxStamina: 'Spent on sprinting, dodge rolls, climbing, gliding and physical abilities.',
  hpRegen: 'Health restored each second while you are out of combat.',
  mpRegen: 'Mana restored each second.',
  staminaRegen: 'Stamina restored each second once you stop spending it.',
  power: 'Scales all the damage you deal. Weapons are the main source.',
  critChance: 'Chance for a direct hit to strike critically.',
  critDamage: 'How hard a critical hit lands, as a share of normal damage.',
  haste: 'Faster attacks and casts, and cooldowns that recover sooner.',
  lifesteal: 'Share of the damage you deal that returns to you as health.',
  poisePower: 'Extra stagger pressure: enemies lose their footing sooner.',
  armor: 'Reduces physical damage taken.',
  resist: 'Reduces fire, frost, shock, nature, shadow and radiant damage taken.',
  blockPower: 'Extra share of a blocked hit that your guard absorbs.',
  thorns: 'Share of the damage you take in melee that is thrown back at the attacker.',
  moveSpeed: 'Walking and sprinting speed, compared with normal.',
  jumpPower: 'Jump height, compared with normal.',
  climbSpeed: 'Climbing speed, compared with normal.',
  swimSpeed: 'Swimming speed, compared with normal.',
  glideSpeed: 'Glider speed, compared with normal.',
  gatherSpeed: 'How fast you break blocks and harvest, compared with normal.',
  luck: 'Better and more plentiful loot.',
  goldFind: 'Extra gold from everything that drops it.',
  xpGain: 'Extra experience from every source.',
  tamePower: 'Bonus to winning the trust of wild creatures.',
  physicalPower: 'Bonus to physical damage dealt.',
  firePower: 'Bonus to fire damage dealt.',
  frostPower: 'Bonus to frost damage dealt.',
  shockPower: 'Bonus to shock damage dealt.',
  naturePower: 'Bonus to nature damage dealt.',
  shadowPower: 'Bonus to shadow damage dealt.',
  radiantPower: 'Bonus to radiant damage dealt.',
  dotPower: 'Bonus to bleeds, burns, poisons and other damage over time.',
  healPower: 'Bonus to the healing you give.',
  backstab: 'Bonus damage when striking an enemy from behind.',
};

const row = (stat: string, value: number): SheetRow => ({
  stat, label: statLabel(stat), value: formatStatTotal(stat, value), help: STAT_HELP[stat] ?? `Your ${STAT_LABELS[stat] ?? stat}.`,
});

/** The sheet for a set of final stats. Situational stats are listed under "Specialities" when they are not zero. */
export function buildStatSheet(final: Readonly<Record<string, number>>): SheetGroup[] {
  const groups: SheetGroup[] = GROUPS.map(([title, stats]) => ({ title, rows: stats.map((stat) => row(stat, final[stat] ?? 0)) }));
  const special = SITUATIONAL.filter((stat) => Math.abs(final[stat] ?? 0) > 1e-6).map((stat) => row(stat, final[stat] as number));
  if (special.length) groups.push({ title: 'Specialities', rows: special });
  return groups;
}
