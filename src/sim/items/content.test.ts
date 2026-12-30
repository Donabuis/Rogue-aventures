import { describe, expect, it } from 'vitest';
import { classes, items, lootTables, recipes } from '../../content';
import { BLOCK_DEFS, blockByKey } from '../../content/blocks';
import { loadContent } from '../../content/load';
import { TIER_NAMES } from '../balance';
import type { CreatureFamily } from '../creatures/types';
import { ITEMS } from './content/items';
import { LOOT_TABLES } from './content/loot';
import { RECIPES } from './content/recipes';
import { dropModel } from './index';
import { TIER_KEYS, TOOL_TIER_KEYS } from './tiers';
import { GOLD_KEY, RARITIES, type LootEntry } from './types';

loadContent();

const ICONS = new Set((
  'sword greatsword axe mace dagger spear bow crossbow staff wand shield tome fists head chest legs feet ring amulet potion food scroll herb ore ingot '
  + 'wood stone gem cloth leather bone essence pickaxe hatchet shovel sickle torch hammer slash thrust spin guard arrow trap fire frost shock nature '
  + 'shadow radiant heal speed poison bleed stun stealth roar leap blink heart star skull coin map bag book gear paw key home flag lock check cross '
  + 'compass quest sun moon alert info dice cube drop treasure tent tower cave pillar portal waystone crown feather'
).split(' '));

const ITEM_MODELS = new Set((
  'sword greatsword axe mace dagger spear bow crossbow staff wand shield tome pickaxe hatchet shovel sickle torch generic potion food material block '
  + 'coin gem key scroll ring armor'
).split(' ').map((n) => `item:${n}`));

const WEAPON_TYPES = ['sword', 'greatsword', 'axe', 'mace', 'dagger', 'spear', 'bow', 'crossbow', 'staff', 'wand', 'shield', 'tome'];
const ARMOR_LINES = ['plate', 'leather', 'cloth'];
const ARMOR_SLOTS = ['head', 'chest', 'legs', 'feet'];
const STATIONS = ['hand', 'workbench', 'forge', 'anvil', 'alchemy', 'cooking', 'loom'];
const FAMILIES: CreatureFamily[] = ['beast', 'bird', 'insect', 'reptile', 'aquatic', 'plant', 'undead', 'elemental', 'construct', 'humanoid', 'spirit', 'aberration', 'drake'];

const SHARED_ITEM_KEYS = [
  'worn_sword', 'worn_shield', 'worn_bow', 'worn_staff', 'worn_dagger', 'minor_health_potion', 'minor_mana_potion', 'travel_ration', 'torch',
  'health_potion', 'greater_health_potion', 'mana_potion', 'stamina_tonic', 'antidote',
  'hide', 'fang', 'feather', 'chitin', 'scale', 'slime_gel', 'bone', 'ember_core', 'frost_core', 'storm_core', 'spirit_essence', 'sap', 'spore',
  'crystal_shard', 'drake_scale', 'venom_sac', 'silk', 'raw_meat', 'raw_fish',
  'berries', 'honeycomb', 'sweetroot', 'grain', 'seed_mix', 'glowcap', 'sunleaf', 'firebloom', 'frostcap', 'moonpetal', 'spore_bloom',
  'coal', 'rough_gem', 'stick', 'dirt',
  'copper_ingot', 'iron_ingot', 'silver_ingot', 'gold_ingot', 'starmetal_ingot', 'sunstone_ingot', 'voidglass_ingot',
];

const SHARED_TABLE_KEYS = [
  ...FAMILIES.map((f) => `creature:${f}`), 'creature:elite', 'creature:champion', 'creature:boss', 'chest:common', 'chest:rare', 'chest:epic', 'crate',
];

/** True when a loot entry or recipe line names something that exists. */
function resolvable(item: string): boolean {
  if (item === GOLD_KEY || item === 'nothing') return true;
  if (item.startsWith('table:')) return lootTables.has(item.slice(6));
  if (item.startsWith('gear:')) {
    const spec = item.slice(5);
    return spec === 'any' || spec === 'weapon' || spec === 'armor' || spec === 'accessory' || items.all().some((d) => d.slot === spec || d.weaponType === spec);
  }
  if (item.startsWith('tier:')) return ['ingot', 'health_potion', 'mana_potion'].includes(item.slice(5));
  return items.has(item);
}

describe('item catalogue', () => {
  it('has unique keys and every item is fully described', () => {
    expect(new Set(ITEMS.map((d) => d.key)).size).toBe(ITEMS.length);
    for (const d of ITEMS) {
      expect(d.name.length, d.key).toBeGreaterThan(0);
      expect(ICONS.has(d.icon), `${d.key} icon "${d.icon}"`).toBe(true);
      expect(Number.isInteger(d.color) && d.color >= 0 && d.color <= 0xffffff, `${d.key} colour`).toBe(true);
      expect(d.value, `${d.key} value`).toBeGreaterThan(0);
      expect(Number.isInteger(d.stack) && d.stack >= 1, `${d.key} stack`).toBe(true);
      if (d.slot) expect(d.stack, `${d.key} gear stack`).toBe(1);
      if (d.rarity) expect(RARITIES).toContain(d.rarity);
      expect(ITEM_MODELS.has(dropModel(d)), `${d.key} model "${dropModel(d)}"`).toBe(true);
    }
  });

  it('has no two items with the same name', () => {
    const seen = new Map<string, string>();
    for (const d of ITEMS) {
      expect(seen.get(d.name), `"${d.name}" is used by ${seen.get(d.name)} and ${d.key}`).toBeUndefined();
      seen.set(d.name, d.key);
    }
  });

  it('defines every weapon, armour piece and accessory in all seven tiers', () => {
    expect(TIER_KEYS).toEqual(TIER_NAMES.map((n) => n.toLowerCase()));
    for (const tier of TIER_KEYS) {
      for (const type of WEAPON_TYPES) {
        const def = items.get(`${tier}_${type}`);
        expect(def.weaponType).toBe(type);
        expect(def.kind).toBe('weapon');
        expect(def.slot).toBe(type === 'shield' || type === 'tome' ? 'offhand' : 'mainhand');
        expect(def.tier).toBe(TIER_KEYS.indexOf(tier));
      }
      for (const line of ARMOR_LINES) {
        for (const slot of ARMOR_SLOTS) {
          const def = items.get(`${tier}_${line}_${slot}`);
          expect(def.slot).toBe(slot);
          expect(def.armorClass).toBe(line);
          expect(def.kind).toBe('armor');
        }
      }
      expect(items.get(`${tier}_ring`).slot).toBe('ring');
      expect(items.get(`${tier}_amulet`).slot).toBe('amulet');
    }
  });

  it('gives each class weapons it can wield and an armour line it can wear', () => {
    for (const cls of classes.all()) {
      const weapons = ITEMS.filter((d) => d.kind === 'weapon' && d.tier === 3 && d.weaponType && cls.weaponTypes.includes(d.weaponType));
      expect(weapons.some((d) => d.slot === 'mainhand'), cls.key).toBe(true);
      for (const slot of ARMOR_SLOTS) {
        expect(ITEMS.some((d) => d.tier === 3 && d.slot === slot && (!d.classes || d.classes.includes(cls.key))), `${cls.key} ${slot}`).toBe(true);
      }
    }
  });

  it('defines four tools for each of the six tool tiers', () => {
    const kinds = { pickaxe: 'pick', hatchet: 'axe', shovel: 'shovel', sickle: 'sickle' };
    expect(TOOL_TIER_KEYS).toEqual(['flint', 'copper', 'iron', 'silver', 'starmetal', 'sunstone']);
    TOOL_TIER_KEYS.forEach((prefix, tier) => {
      for (const [suffix, kind] of Object.entries(kinds)) {
        const def = items.get(`${prefix}_${suffix}`);
        expect(def.kind).toBe('tool');
        expect(def.tool).toMatchObject({ kind, tier });
        if (tier > 0) expect(def.tool!.speed).toBeGreaterThan(items.get(`${TOOL_TIER_KEYS[tier - 1]}_${suffix}`).tool!.speed);
      }
    });
  });

  it('defines every item key the other modules rely on', () => {
    for (const key of SHARED_ITEM_KEYS) expect(items.has(key), key).toBe(true);
  });

  it('has an item for every block drop, and block items place their block', () => {
    for (const b of BLOCK_DEFS) {
      if (b.drop === null) continue;
      const key = b.drop ?? b.key;
      const def = items.find(key);
      expect(def, `${b.key} drops ${key}`).toBeDefined();
      const placed = blockByKey(key);
      if (def?.kind === 'block') expect(def.placesBlock, key).toBe(placed?.id);
    }
    for (const key of ['dirt', 'stone', 'planks_oak', 'torch', 'copper_ore', 'voidglass_ore', 'workbench', 'forge', 'chest', 'bed']) {
      const def = items.get(key);
      expect(def.kind, key).toBe('block');
      expect(def.placesBlock, key).toBe(blockByKey(key)!.id);
    }
  });

  it('has potions sharing cooldowns by family, timed meals and a recall scroll', () => {
    const health = ['minor_health_potion', 'health_potion', 'greater_health_potion'].map((k) => items.get(k));
    for (const d of health) {
      expect(d.cooldownGroup).toBe(health[0]!.cooldownGroup);
      expect(d.useCooldown).toBeGreaterThan(0);
      expect(d.use).toMatchObject({ type: 'heal', pct: true });
    }
    expect(items.get('minor_mana_potion').cooldownGroup).not.toBe(health[0]!.cooldownGroup);
    const meals = ITEMS.filter((d) => d.use?.type === 'food' && d.use.duration > 0);
    expect(meals.length).toBeGreaterThanOrEqual(10);
    expect(meals.filter((d) => d.use?.type === 'food' && (d.use.mods?.length ?? 0) > 0).length).toBe(meals.length);
    expect(ITEMS.some((d) => d.use?.type === 'recall')).toBe(true);
  });

  it('has at least twelve unique legendaries with four fixed affixes each', () => {
    const uniques = ITEMS.filter((d) => d.uniqueAffixes);
    expect(uniques.length).toBeGreaterThanOrEqual(12);
    for (const d of uniques) {
      expect(d.rarity, d.key).toBe('legendary');
      expect(d.slot, d.key).toBeDefined();
      expect(d.uniqueAffixes, d.key).toHaveLength(4);
      expect(new Set(d.uniqueAffixes).size, d.key).toBe(4);
    }
  });

  it('only changes the basic attack chain on weapons that need it', () => {
    for (const d of ITEMS) {
      if (!d.basicAbility) continue;
      expect(d.kind, d.key).toBe('weapon');
      expect(d.slot, d.key).toBe('mainhand');
    }
    for (const type of ['sword', 'greatsword', 'axe', 'mace', 'bow', 'crossbow', 'staff', 'wand']) {
      expect(items.get(`iron_${type}`).basicAbility, type).toBeUndefined();
    }
  });
});

describe('loot tables', () => {
  it('defines every table the other modules rely on', () => {
    expect(new Set(LOOT_TABLES.map((t) => t.key)).size).toBe(LOOT_TABLES.length);
    for (const key of SHARED_TABLE_KEYS) expect(lootTables.has(key), key).toBe(true);
  });

  it('only references items and tables that exist', () => {
    const check = (table: string, e: LootEntry): void => {
      expect(resolvable(e.item), `${table}: ${e.item}`).toBe(true);
      if (e.item !== GOLD_KEY) expect(e.max ?? e.min ?? 1, `${table}: ${e.item}`).toBeGreaterThanOrEqual(e.min ?? 1);
      if (e.chance !== undefined) expect(e.chance > 0 && e.chance <= 1, `${table}: ${e.item} chance`).toBe(true);
    };
    for (const t of LOOT_TABLES) {
      expect((t.always?.length ?? 0) + (t.pool?.length ?? 0), t.key).toBeGreaterThan(0);
      for (const e of t.always ?? []) check(t.key, e);
      for (const e of t.pool ?? []) check(t.key, e);
    }
  });

  it('gives each creature family its own materials', () => {
    const signature = (family: string): string =>
      (lootTables.get(`creature:${family}`).always ?? []).map((e) => e.item).filter((i) => i !== GOLD_KEY).sort().join(',');
    expect(new Set(FAMILIES.map(signature)).size).toBe(FAMILIES.length);
    expect(signature('beast')).toContain('hide');
    expect(signature('bird')).toContain('feather');
    expect(signature('drake')).toContain('drake_scale');
  });

  it('drops unique items only from champions and bosses', () => {
    const uniqueKeys = new Set(ITEMS.filter((d) => d.uniqueAffixes).map((d) => d.key));
    const direct = LOOT_TABLES.filter((t) => [...(t.always ?? []), ...(t.pool ?? [])].some((e) => uniqueKeys.has(e.item))).map((t) => t.key);
    expect(direct).toEqual(['uniques']);
    const users = LOOT_TABLES.filter((t) => [...(t.always ?? []), ...(t.pool ?? [])].some((e) => e.item === 'table:uniques')).map((t) => t.key);
    expect(users.sort()).toEqual(['creature:boss', 'creature:champion']);
    expect(new Set((lootTables.get('uniques').pool ?? []).map((e) => e.item))).toEqual(uniqueKeys);
  });
});

describe('recipe catalogue', () => {
  it('has at least 120 recipes with unique keys across all seven stations', () => {
    expect(RECIPES.length).toBeGreaterThanOrEqual(120);
    expect(new Set(RECIPES.map((r) => r.key)).size).toBe(RECIPES.length);
    expect(new Set(RECIPES.map((r) => r.station))).toEqual(new Set(STATIONS));
    for (const station of STATIONS) expect(RECIPES.filter((r) => r.station === station).length, station).toBeGreaterThanOrEqual(5);
  });

  it('only uses items that exist, in sensible amounts', () => {
    for (const r of RECIPES) {
      const out = items.find(r.output.item);
      expect(out, `${r.key} output ${r.output.item}`).toBeDefined();
      expect(r.output.count, r.key).toBeGreaterThanOrEqual(1);
      if (out && !out.slot) expect(r.output.count, r.key).toBeLessThanOrEqual(out.stack);
      expect(r.inputs.length, r.key).toBeGreaterThan(0);
      expect(new Set(r.inputs.map((i) => i.item)).size, `${r.key} repeats an input`).toBe(r.inputs.length);
      for (const input of r.inputs) {
        expect(items.has(input.item), `${r.key} input ${input.item}`).toBe(true);
        expect(input.count, r.key).toBeGreaterThanOrEqual(1);
        expect(input.item, `${r.key} consumes its own output`).not.toBe(r.output.item);
      }
    }
  });

  it('covers smelting, every craftable tier of gear and tools, stations, light, potions and meals', () => {
    const by = (key: string): { station: string } => recipes.get(key);
    for (const ingot of ['copper', 'iron', 'silver', 'gold', 'starmetal', 'sunstone', 'voidglass']) {
      const r = recipes.get(`${ingot}_ingot`);
      expect(r.station).toBe('forge');
      expect(r.inputs.some((i) => i.item === `${ingot}_ore`)).toBe(true);
    }
    for (const tier of TIER_KEYS.slice(1)) {
      for (const type of WEAPON_TYPES) expect(recipes.has(`${tier}_${type}`), `${tier}_${type}`).toBe(true);
      for (const line of ARMOR_LINES) for (const slot of ARMOR_SLOTS) expect(recipes.has(`${tier}_${line}_${slot}`), `${tier}_${line}_${slot}`).toBe(true);
      expect(recipes.get(`${tier}_sword`).inputs.some((i) => i.item.endsWith('_ingot'))).toBe(true);
    }
    for (const prefix of TOOL_TIER_KEYS) for (const tool of ['pickaxe', 'hatchet', 'shovel', 'sickle']) expect(recipes.has(`${prefix}_${tool}`)).toBe(true);
    expect(by('workbench').station).toBe('hand');
    for (const station of ['forge', 'anvil', 'alchemy_table', 'cooking_pot', 'loom', 'chest', 'bed']) expect(by(station).station, station).toBe('workbench');
    expect(by('torch').station).toBe('hand');
    expect(recipes.has('lantern')).toBe(true);
    expect(by('minor_health_potion').station).toBe('alchemy');
    expect(by('roast_haunch').station).toBe('cooking');
    expect(by('cloth').station).toBe('loom');
    expect(by('leather').station).toBe('loom');
  });

  it('has a scroll that teaches each locked recipe', () => {
    const locked = RECIPES.filter((r) => r.locked);
    expect(locked.length).toBeGreaterThan(0);
    for (const r of locked) {
      const scroll = items.get(`recipe_${r.key}`);
      expect(scroll.use).toEqual({ type: 'learnRecipe', recipe: r.key });
    }
    expect((lootTables.get('recipes').pool ?? []).length).toBe(locked.length);
  });
});

describe('starting kits', () => {
  it('only contain items that exist and gear the class can use', () => {
    for (const cls of classes.all()) {
      expect(cls.startingItems.length, cls.key).toBeGreaterThan(0);
      for (const stack of cls.startingItems) {
        const def = items.find(stack.key);
        expect(def, `${cls.key}: ${stack.key}`).toBeDefined();
        if (def?.weaponType) expect(cls.weaponTypes, `${cls.key}: ${stack.key}`).toContain(def.weaponType);
      }
    }
  });
});
