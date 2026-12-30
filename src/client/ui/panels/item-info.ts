/**
 * Item tooltip model: everything an item tooltip says, as plain data. No DOM, so the stat comparison and the
 * line building are unit tested; item-view.ts turns the model into elements.
 */
import { abilities, items as itemDefs, recipes, statuses } from '../../../content';
import { TIER_NAMES } from '../../../sim/balance';
import { type EquipSlot, FOOD_HEAL_SECONDS, type ItemDef, type ItemStack, type ItemsApi, MAX_UPGRADE, RARITY_COLORS, type Rarity, type UseEffect } from '../../../sim/items/types';
import { STAT_LABELS, describeMods, isFractionStat } from '../../../sim/progression/describe';
import type { StatMod } from '../../../sim/stats/types';
import { formatDuration, formatNumber, titleCase } from '../format';

/** The part of the items API a tooltip needs. `game.items` satisfies it. */
export type ItemSource = Pick<ItemsApi, 'gearMods' | 'displayName' | 'rarityOf' | 'sellValue'>;

export type Tone = 'good' | 'bad' | 'same';

export interface StatLine {
  stat: string;
  /** "+12 Power", "+4.5% Critical Chance". */
  text: string;
  value: number;
  /** Difference against the compared item, or null when nothing is compared. */
  delta: number | null;
  /** "+3", "-1.5%", or '' when there is no difference to show. */
  deltaText: string;
  tone: Tone;
}

export interface ItemInfo {
  name: string;
  rarity: Rarity;
  color: string;
  /** Lines under the name: rarity and kind, item level and tier, slot and type. */
  meta: string[];
  stats: StatLine[];
  /** Name of the equipped item the stats are compared with, when there is one. */
  comparedWith: string | null;
  affixes: string[];
  upgrade: string | null;
  description: string | null;
  use: string | null;
  sell: string | null;
  /** Why the character cannot equip it. */
  blocker: string | null;
}

export const SLOT_LABELS: Record<EquipSlot, string> = {
  mainhand: 'Main Hand', offhand: 'Off Hand', head: 'Head', chest: 'Chest', legs: 'Legs', feet: 'Feet', ring: 'Ring', amulet: 'Amulet',
};

const KIND_LABELS: Record<string, string> = {
  weapon: 'Weapon', armor: 'Armour', accessory: 'Accessory', tool: 'Tool', consumable: 'Consumable', food: 'Food', material: 'Material',
  block: 'Placeable block', key: 'Key item', quest: 'Quest item',
};

const trim = (v: number, digits: number): string => String(Math.round(v * 10 ** digits) / 10 ** digits);

/** A stat amount without its label: "+12", "-3.5%". Fractions (critical chance, haste, ...) read as percentages. */
export function formatStatAmount(stat: string, value: number): string {
  const sign = value < 0 ? '-' : '+';
  const abs = Math.abs(value);
  return isFractionStat(stat) ? `${sign}${trim(abs * 100, 1)}%` : `${sign}${trim(abs, 1)}`;
}

/** A character-sheet value: "128", "12.5%", "150%". */
export function formatStatTotal(stat: string, value: number): string {
  if (isFractionStat(stat)) return `${trim(value * 100, 1)}%`;
  return Math.abs(value) >= 100 ? formatNumber(value) : trim(value, 1);
}

export const statLabel = (stat: string): string => STAT_LABELS[stat] ?? titleCase(stat);

const EPSILON = 1e-6;

/**
 * Stat lines of an item, each with its difference against `current` (the equipped item of the same slot).
 * Stats only the current item has are listed last as losses. Pass null to list without comparing.
 */
export function compareMods(next: readonly StatMod[], current: readonly StatMod[] | null): StatLine[] {
  const have = new Map<string, number>();
  if (current) for (const m of current) have.set(m.stat, (have.get(m.stat) ?? 0) + (m.add ?? 0));
  const lines: StatLine[] = [];
  const line = (stat: string, value: number): void => {
    const delta = current ? value - (have.get(stat) ?? 0) : null;
    const differs = delta !== null && Math.abs(delta) > EPSILON;
    lines.push({
      stat, value, delta, text: `${formatStatAmount(stat, value)} ${statLabel(stat)}`,
      deltaText: differs ? formatStatAmount(stat, delta as number) : '',
      tone: !differs ? 'same' : (delta as number) > 0 ? 'good' : 'bad',
    });
  };
  const listed = new Set<string>();
  for (const m of next) {
    line(m.stat, m.add ?? 0);
    listed.add(m.stat);
  }
  for (const [stat, value] of have) if (!listed.has(stat) && Math.abs(value) > EPSILON) line(stat, 0);
  return lines;
}

/** Net change of a comparison as one number per direction, for a quick "better or worse" hint. */
export function comparisonScore(lines: readonly StatLine[]): { better: number; worse: number } {
  let better = 0;
  let worse = 0;
  for (const l of lines) {
    if (l.tone === 'good') better++;
    else if (l.tone === 'bad') worse++;
  }
  return { better, worse };
}

const percent = (v: number): string => `${trim(v * 100, 1)}%`;

/** One sentence for what using an item does. */
export function describeUse(effect: UseEffect): string {
  switch (effect.type) {
    case 'heal': {
      const parts: string[] = [];
      const amount = (v: number): string => (effect.pct ? percent(v) : formatNumber(v));
      if (effect.hp) parts.push(`${amount(effect.hp)}${effect.pct ? ' of your' : ''} health`);
      if (effect.mp) parts.push(`${amount(effect.mp)}${effect.pct ? ' of your' : ''} mana`);
      if (effect.stamina) parts.push(`${amount(effect.stamina)}${effect.pct ? ' of your' : ''} stamina`);
      let text = parts.length ? `Restores ${parts.join(' and ')}` : 'Soothes';
      if (effect.over) text += ` over ${formatDuration(effect.over)}`;
      if (effect.cure?.length) text += `${parts.length ? ' and cures ' : ' '}${effect.cure.map((k) => statuses.find(k)?.name ?? titleCase(k)).join(', ')}`;
      return `${text}.`;
    }
    case 'status': {
      const def = statuses.find(effect.status);
      const seconds = effect.duration ?? def?.duration ?? 0;
      return `Grants ${def?.name ?? titleCase(effect.status)}${seconds > 0 ? ` for ${formatDuration(seconds)}` : ''}.`;
    }
    case 'food': {
      const heal = effect.hp <= 1 ? `${percent(effect.hp)} of your health` : `${formatNumber(effect.hp)} health`;
      const buff = effect.mods?.length ? ` Well fed for ${formatDuration(effect.duration)}: ${describeMods(effect.mods)}.` : '';
      return `Restores ${heal} over ${FOOD_HEAL_SECONDS}s.${buff}`;
    }
    case 'tame':
      return 'Offer it to a wild creature to win its trust.';
    case 'recall':
      return 'Read to return to your resting place.';
    case 'unlock':
      return `Grants ${titleCase(effect.key)}${effect.tier > 1 ? ` (tier ${effect.tier})` : ''}, for good.`;
    case 'learnRecipe': {
      const recipe = recipes.find(effect.recipe);
      const output = recipe ? itemDefs.find(recipe.output.item)?.name : undefined;
      return `Teaches the recipe for ${output ?? titleCase(effect.recipe)}.`;
    }
  }
}

function typeLine(def: ItemDef): string {
  if (def.slot) {
    const parts = [SLOT_LABELS[def.slot]];
    if (def.weaponType) parts.push(titleCase(def.weaponType));
    else if (def.armorClass) parts.push(`${titleCase(def.armorClass)} armour`);
    if (def.twoHanded) parts.push('Two-handed');
    return parts.join(' · ');
  }
  if (def.tool) return `${titleCase(def.tool.kind)} · tool tier ${def.tool.tier}`;
  return KIND_LABELS[def.kind] ?? titleCase(def.kind);
}

export interface ItemInfoOptions {
  /** The equipped item of the same slot, to compare stats against. */
  equipped?: ItemStack | null;
  /** Result of items.equipBlocker for the viewing character. */
  blocker?: string | null;
}

/** Build the tooltip model of a stack. */
export function buildItemInfo(stack: ItemStack, api: ItemSource, opts: ItemInfoOptions = {}): ItemInfo {
  const def = itemDefs.find(stack.key);
  const rarity = api.rarityOf(stack);
  const gear = stack.gear;
  const meta: string[] = [];
  if (def) {
    const tier = def.tier !== undefined ? TIER_NAMES[def.tier] : undefined;
    if (gear) meta.push(`${titleCase(rarity)} · Item level ${gear.level}${tier ? ` · ${tier} tier` : ''}`);
    else if (tier && def.tier) meta.push(`${titleCase(rarity)} · ${tier} tier`);
    else meta.push(titleCase(rarity));
    meta.push(typeLine(def));
    if (def.basicAbility && gear) {
      const basic = abilities.find(def.basicAbility);
      if (basic) meta.push(`Attack: ${basic.name}`);
    }
  }
  const equipped = opts.equipped && opts.equipped !== stack ? opts.equipped : null;
  const stats = gear ? compareMods(api.gearMods(stack), equipped ? api.gearMods(equipped) : null) : [];
  const affixes = gear ? gear.affixes.map((a) => `${formatStatAmount(a.stat, a.value)} ${statLabel(a.stat)}`) : [];
  const sell = def && def.kind !== 'quest' && def.kind !== 'key' ? api.sellValue(stack) : 0;
  return {
    name: stack.count > 1 ? `${api.displayName(stack)} x${stack.count}` : api.displayName(stack),
    rarity,
    color: RARITY_COLORS[rarity],
    meta,
    stats,
    comparedWith: equipped && stats.length ? api.displayName(equipped) : null,
    affixes,
    upgrade: gear ? `Upgrade ${gear.upgrade} / ${MAX_UPGRADE}` : null,
    description: def?.description ?? null,
    use: def?.use ? describeUse(def.use) : null,
    sell: sell > 0 ? `Sells for ${formatNumber(sell)} gold` : null,
    blocker: gear ? opts.blocker ?? null : null,
  };
}
