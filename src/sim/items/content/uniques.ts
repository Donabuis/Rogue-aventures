import { itemValueScale } from '../../balance';
import type { StatKey } from '../../stats/types';
import type { ArmorClass, ItemDef, WeaponType } from '../types';
import { armorChassis, weaponChassis } from './gear';

/**
 * Named legendary items. Each is built on the chassis of an ordinary weapon or armour piece, is
 * always legendary and always carries the same four affixes. They scale with the level they drop
 * at, are never part of random gear rolls, and only appear in the 'uniques' loot table, which only
 * champions and bosses roll.
 */

const UNIQUE_WORTH = 9;
const value = Math.round(itemValueScale(1) * UNIQUE_WORTH);

const weapon = (key: string, name: string, type: WeaponType, color: number, affixes: StatKey[], description: string): ItemDef => ({
  ...weaponChassis(type), key: `unique_${key}`, name, description, kind: 'weapon', color, stack: 1, value, rarity: 'legendary',
  uniqueAffixes: affixes, tags: ['unique'],
});

const armor = (key: string, name: string, line: ArmorClass, slot: 'head' | 'chest' | 'legs' | 'feet', color: number, affixes: StatKey[], description: string): ItemDef => ({
  ...armorChassis(line, slot), key: `unique_${key}`, name, description, kind: 'armor', color, stack: 1, value, rarity: 'legendary',
  uniqueAffixes: affixes, tags: ['unique'],
});

const accessory = (key: string, name: string, slot: 'ring' | 'amulet', color: number, affixes: StatKey[], description: string): ItemDef => ({
  key: `unique_${key}`, name, description, kind: 'accessory', icon: slot, color, stack: 1, value, rarity: 'legendary', slot,
  baseStats: slot === 'ring' ? { critChance: 0.02 } : { maxMp: 6 }, uniqueAffixes: affixes, tags: ['unique'],
});

export const UNIQUE_ITEMS: ItemDef[] = [
  weapon('dawnsplitter', 'Dawnsplitter', 'greatsword', 0xffe08a, ['radiantPower', 'critDamage', 'power', 'poisePower'], 'Forged at first light on the highest forge in the alpine. It has not cooled since.'),
  weapon('oathkeepers_edge', 'Oathkeeper\'s Edge', 'sword', 0xc8d8f0, ['power', 'lifesteal', 'critChance', 'physicalPower'], 'Sworn to one promise and carried through three wars to keep it.'),
  weapon('gravetide', 'Gravetide', 'axe', 0x6a8a7a, ['shadowPower', 'lifesteal', 'dotPower', 'critDamage'], 'Dredged from a bog that gives nothing back. It still drips.'),
  weapon('stormgavel', 'Stormgavel', 'mace', 0xf0e05a, ['poisePower', 'critDamage', 'power', 'haste'], 'Every verdict it passes is followed by thunder.'),
  weapon('whisperfang', 'Whisperfang', 'dagger', 0x8a6ad0, ['backstab', 'critChance', 'shadowPower', 'haste'], 'You hear it only once, and only from behind.'),
  weapon('skyreach_pike', 'Skyreach Pike', 'spear', 0x9fd6ff, ['haste', 'physicalPower', 'critChance', 'power'], 'Long enough, the shardland herders say, to hook a cloud.'),
  weapon('thornwake', 'Thornwake', 'bow', 0x5fae3a, ['naturePower', 'critChance', 'dotPower', 'haste'], 'Brambles sprout along the path of every arrow it looses.'),
  weapon('longwatch', 'Longwatch', 'crossbow', 0x9a7a4a, ['critDamage', 'physicalPower', 'power', 'critChance'], 'Built for a tower sentry who never once had to fire twice.'),
  weapon('rimeheart_stave', 'Rimeheart Stave', 'staff', 0xa0e0ff, ['frostPower', 'maxMp', 'power', 'mpRegen'], 'Cut from a tree that froze through in a single night and never thawed.'),
  weapon('emberquill', 'Emberquill', 'wand', 0xff7a2a, ['firePower', 'haste', 'critChance', 'dotPower'], 'A feather from something that nests in the ashlands. It writes in scorch marks.'),
  weapon('cinderwall', 'Cinderwall', 'shield', 0xc24a2a, ['blockPower', 'thorns', 'armor', 'maxHp'], 'A furnace door, by the look of it. Whatever it held in, it holds out.'),
  weapon('codex_of_hollow_stars', 'Codex of Hollow Stars', 'tome', 0x4a3a8a, ['healPower', 'maxMp', 'radiantPower', 'resist'], 'A star chart of a sky nobody has seen. The gaps are the interesting part.'),
  armor('heart_of_the_mountain', 'Heart of the Mountain', 'plate', 'chest', 0x8a8f98, ['maxHp', 'armor', 'hpRegen', 'thorns'], 'A breastplate hammered from a single vein of ore. Wearing it, you feel very hard to move.'),
  armor('galestriders', 'Galestriders', 'leather', 'feet', 0x7ad0c0, ['moveSpeed', 'haste', 'staminaRegen', 'maxStamina'], 'Boots that have outrun every storm they were ever caught in.'),
  armor('crown_of_the_lost_road', 'Crown of the Lost Road', 'cloth', 'head', 0xd0c0ff, ['xpGain', 'luck', 'maxMp', 'critChance'], 'A circlet woven by someone who walked a long way and remembered all of it.'),
  accessory('loop_of_nine_tides', 'Loop of Nine Tides', 'ring', 0x5ad1e6, ['luck', 'goldFind', 'critChance', 'power'], 'Nine times lost at sea, nine times washed back to the same shore.'),
  accessory('lantern_of_morrowmere', 'Lantern of Morrowmere', 'amulet', 0xffd98a, ['maxHp', 'healPower', 'xpGain', 'resist'], 'A thumb-sized lantern on a chain. Its flame leans towards whoever needs it most.'),
];
