import { B, BLOCK_DEFS, type BlockDef, blockByKey } from '../../../content/blocks';
import { GOLD_KEY, type ItemDef, type Rarity } from '../types';

/** Raw materials, intermediates, herbs, and the item form of every block that can be picked up. */

interface MatOpts {
  description?: string;
  rarity?: Rarity;
  tier?: number;
  stack?: number;
  tags?: string[];
  model?: string;
}

const mat = (key: string, name: string, icon: string, color: number, value: number, o: MatOpts = {}): ItemDef => ({
  key, name, kind: 'material', icon, color, value, stack: o.stack ?? 99,
  ...(o.description ? { description: o.description } : {}), ...(o.rarity ? { rarity: o.rarity } : {}),
  ...(o.tier !== undefined ? { tier: o.tier } : {}), ...(o.tags ? { tags: o.tags } : {}), ...(o.model ? { model: o.model } : {}),
});

const CREATURE_MATERIALS: ItemDef[] = [
  mat('hide', 'Rough Hide', 'leather', 0x9a6f45, 4, { description: 'Skinned from a beast. Tanned into leather at a loom.' }),
  mat('fang', 'Fang', 'bone', 0xe8e0c8, 5, { description: 'A predator\'s tooth, sharp enough to keep its edge.' }),
  mat('feather', 'Feather', 'feather', 0xd8dce8, 3, { description: 'Light and stiff. Fletching, quills and trimmings.' }),
  mat('chitin', 'Chitin Plate', 'shield', 0x5a4a3a, 5, { description: 'A segment of insect shell, hard as horn.' }),
  mat('scale', 'Scale', 'shield', 0x4f8a6a, 5, { description: 'Overlapping scales from a reptile or a fish.' }),
  mat('slime_gel', 'Slime Gel', 'drop', 0x7fd66a, 4, { description: 'Clings to everything. Alchemists swear by it.' }),
  mat('bone', 'Bone', 'bone', 0xe0dccb, 3, { description: 'Clean bone. Carved, ground, or thrown to something that likes to chew.', tags: ['treat'] }),
  mat('ember_core', 'Ember Core', 'fire', 0xff7a2a, 22, { rarity: 'uncommon', description: 'The still-warm heart of a fire elemental.' }),
  mat('frost_core', 'Frost Core', 'frost', 0x9fe0ff, 22, { rarity: 'uncommon', description: 'A knot of cold that never melts.' }),
  mat('storm_core', 'Storm Core', 'shock', 0xf0e05a, 22, { rarity: 'uncommon', description: 'It hums, and lifts the hair on your arms.' }),
  mat('spirit_essence', 'Spirit Essence', 'essence', 0xb0a0ff, 18, { rarity: 'uncommon', description: 'What a spirit leaves behind when it lets go.' }),
  mat('sap', 'Amber Sap', 'drop', 0xd99a2a, 4, { description: 'Thick tree sap. Sets hard and burns slow.' }),
  mat('spore', 'Spore Cluster', 'essence', 0xc08ae0, 5, { description: 'Dust-fine spores from the sporewood.' }),
  mat('crystal_shard', 'Crystal Shard', 'gem', 0x9fd6ff, 12, { description: 'A splinter of living crystal.', model: 'item:gem' }),
  mat('drake_scale', 'Drake Scale', 'shield', 0xc23b3b, 40, { rarity: 'rare', description: 'A palm-sized scale that shrugs off flame.' }),
  mat('venom_sac', 'Venom Sac', 'poison', 0x8fd03a, 10, { description: 'Handle with care, and with gloves.' }),
  mat('silk', 'Silk Strand', 'cloth', 0xf0ece0, 8, { description: 'Spun by something with too many legs. Finer than flax.' }),
];

const GATHERED: ItemDef[] = [
  mat('coal', 'Coal', 'ore', 0x2f2f36, 3, { description: 'Fuel for forges and torches.' }),
  mat('rough_gem', 'Rough Gem', 'gem', 0xe04a6a, 30, { rarity: 'uncommon', description: 'An uncut stone. A workbench can bring out its shine.', model: 'item:gem' }),
  mat('stick', 'Stick', 'wood', 0x9a7a4a, 1, { description: 'Handles, shafts and kindling.' }),
  mat('flint', 'Flint', 'stone', 0x55555f, 2, { description: 'Knapped from gravel. Holds an edge, for a while.' }),
  mat('flax', 'Flax', 'herb', 0xb0c0f0, 2, { description: 'Blue-flowered stalks. Spun into cloth at a loom.' }),
  mat('wheat', 'Wheat Sheaf', 'herb', 0xe0c060, 2, { description: 'A bundle of ripe wheat: grain for the pot, straw for the roof.' }),
  mat('grain', 'Grain', 'food', 0xe6cf7a, 2, { description: 'Threshed wheat. Bakes into bread; grazers love it.', tags: ['treat'] }),
  mat('seed_mix', 'Seed Mix', 'food', 0xb89a5a, 2, { description: 'A handful of seeds that birds cannot resist.', tags: ['treat'] }),
  mat('sunleaf', 'Sunleaf', 'herb', 0x9fd85a, 4, { description: 'A warm, peppery leaf. The base of every healing draught.', tags: ['herb', 'treat'] }),
  mat('firebloom', 'Firebloom', 'herb', 0xff7a2a, 9, { description: 'Petals that are hot to the touch.', tags: ['herb', 'treat'] }),
  mat('frostcap', 'Frostcap', 'herb', 0xa0e0ff, 9, { description: 'A pale mushroom that numbs the tongue.', tags: ['herb', 'treat'] }),
  mat('moonpetal', 'Moonpetal', 'herb', 0xd0c0ff, 12, { description: 'Opens at night and glows faintly. Steeped for clarity.', tags: ['herb', 'treat'] }),
  mat('spore_bloom', 'Spore Bloom', 'herb', 0xd08ae0, 9, { description: 'A puffball flower heavy with spores.', tags: ['herb', 'treat'] }),
];

const INGOT_COLORS: Array<[string, string, number, number, number]> = [
  ['copper_ingot', 'Copper Ingot', 0xc27a4a, 10, 1], ['iron_ingot', 'Iron Ingot', 0xb8bcc4, 18, 2], ['silver_ingot', 'Silver Ingot', 0xd5dde6, 32, 3],
  ['gold_ingot', 'Gold Ingot', 0xf0c23c, 45, 3], ['starmetal_ingot', 'Starmetal Ingot', 0x5ad1e6, 70, 4], ['sunstone_ingot', 'Sunstone Ingot', 0xffa23a, 110, 5],
  ['voidglass_ingot', 'Voidglass Ingot', 0x8a5ae0, 170, 6],
];

const REFINED: ItemDef[] = [
  ...INGOT_COLORS.map(([key, name, color, value, tier]) => mat(key, name, 'ingot', color, value, { tier, description: 'Smelted at a forge. The stuff of tools, arms and armour.' })),
  mat('leather', 'Leather', 'leather', 0x8a5a2b, 10, { description: 'Tanned hide, ready to cut and stitch.' }),
  mat('cloth', 'Cloth', 'cloth', 0xe8e4d8, 6, { description: 'A bolt of woven flax.' }),
  mat('paper', 'Paper', 'scroll', 0xf0e8d0, 3, { description: 'Pressed reed pulp. Takes ink well.' }),
  mat('glass_vial', 'Glass Vial', 'potion', 0xcfeaf5, 3, { description: 'An empty vial waiting for something worth bottling.' }),
  mat('polished_gem', 'Polished Gem', 'gem', 0xff6a8a, 75, { rarity: 'rare', description: 'A cut and polished stone. Set into jewellery and the finest upgrades.', model: 'item:gem' }),
  mat('aether_dust', 'Aether Dust', 'essence', 0xb07cff, 14, { description: 'Ground aether crystal. It makes workings hold.' }),
];

const CURRENCY: ItemDef = {
  key: GOLD_KEY, name: 'Gold', description: 'Coin of the realm. Goes straight to your purse.', kind: 'material', icon: 'coin', color: 0xf0c23c,
  model: 'item:coin', stack: 999999, value: 1, tags: ['currency'],
};

/** Keys defined by hand in this module's item files, which the generated block items must not replace. */
const HANDMADE_KEYS = new Set<string>([
  ...CREATURE_MATERIALS, ...GATHERED, ...REFINED, CURRENCY,
].map((d) => d.key).concat(['berries']));

const BLOCK_ITEM_OVERRIDES: Record<string, Partial<ItemDef>> = {
  torch: { icon: 'torch', model: 'item:torch', description: 'Lights the dark. Place it on any surface.' },
  lantern: { icon: 'torch', description: 'A steady light that never gutters.' },
  crystal_lamp: { icon: 'gem' },
  ladder: { icon: 'wood', description: 'Climbable by anyone, no skill required.' },
  workbench: { description: 'The first station: tools, furniture and every other station start here.' },
  forge: { description: 'Smelts ore into ingots and upgrades gear.' },
  anvil: { description: 'Where ingots become weapons, armour and tools.' },
  alchemy_table: { description: 'Brews potions and elixirs from herbs.' },
  cooking_pot: { description: 'Turns raw food into meals with lasting benefits.' },
  loom: { description: 'Weaves cloth, tans leather and tailors light armour.' },
  chest: { icon: 'treasure', description: 'Stores what you cannot carry.' },
  bed: { icon: 'home', description: 'Sleep through the night and set your return point.' },
  campfire: { icon: 'fire' },
  hearthstone: { icon: 'home' },
  door_closed: { icon: 'home' },
  aether_crystal: { icon: 'gem', description: 'A glowing crystal cluster. Grinds down to aether dust.' },
  crystal_blue: { icon: 'gem' },
  crystal_violet: { icon: 'gem' },
  // The snack picked from small glowshrooms already goes by "Glowcap".
  shroom_cap_blue: { name: 'Giant Glowcap' },
};

function blockIcon(b: BlockDef): string {
  if (b.tags.includes('ore')) return 'ore';
  if (b.tags.includes('station')) return 'hammer';
  if (b.tags.includes('light')) return 'torch';
  if (b.tags.includes('wood')) return 'wood';
  if (b.tags.includes('plant') || b.tags.includes('leaves') || b.sound === 'plant') return 'herb';
  if (b.sound === 'cloth') return 'cloth';
  return b.tool === 'pick' ? 'stone' : 'cube';
}

function blockValue(b: BlockDef): number {
  if (b.tags.includes('ore')) return 4 * (b.toolTier + 1) * (b.toolTier + 1);
  if (b.tags.includes('station')) return 25;
  const hardness = Number.isFinite(b.hardness) ? b.hardness : 4;
  return Math.max(1, Math.round(hardness * (1 + b.toolTier)));
}

/** One placeable item per block that drops itself (or drops another block, like grass dropping dirt). */
function blockItems(): ItemDef[] {
  const out: ItemDef[] = [];
  const seen = new Set<string>();
  for (const source of BLOCK_DEFS) {
    if (source.drop === null || source.id === B.AIR || source.id === B.BARRIER) continue;
    const key = source.drop ?? source.key;
    if (seen.has(key) || HANDMADE_KEYS.has(key)) continue;
    seen.add(key);
    const b = blockByKey(key);
    if (!b) throw new Error(`block "${source.key}" drops "${key}", which is neither a block nor a hand-made item`);
    out.push({
      key, name: b.name, kind: 'block', icon: blockIcon(b), color: b.colorTop ?? b.color, stack: 99, value: blockValue(b), placesBlock: b.id,
      ...(b.tags.includes('ore') ? { tier: b.toolTier, tags: ['ore'] } : {}), ...BLOCK_ITEM_OVERRIDES[key],
    });
  }
  return out;
}

export const MATERIAL_ITEMS: ItemDef[] = [...CREATURE_MATERIALS, ...GATHERED, ...REFINED, CURRENCY, ...blockItems()];
