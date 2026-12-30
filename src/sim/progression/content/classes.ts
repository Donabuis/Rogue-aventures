import type { ItemStack } from '../../items/types';
import type { ClassDef } from '../types';
import { RUNEWEAVER_TREE, SHADE_TREE, VANGUARD_TREE, WAYFARER_TREE } from './skills';

/** Supplies every new character carries besides the class weapon. */
const SUPPLIES: ItemStack[] = [
  { key: 'minor_health_potion', count: 3 },
  { key: 'travel_ration', count: 2 },
  { key: 'torch', count: 8 },
];

const kit = (...gear: string[]): ItemStack[] => [...gear.map((key) => ({ key, count: 1 })), ...SUPPLIES.map((s) => ({ ...s }))];

/**
 * The four starting classes. Names, kits and fantasy are original to this game.
 *
 * Growth is tuned against balance.ts: class power is 8 + ~1.8 per level, about half of
 * expectedPlayerPower (a common weapon of the same level supplies the rest), and class health is
 * ~105 + ~16.5 per level: two thirds of expectedPlayerHp early on and a little over half at the cap,
 * where the armour budget has grown to supply the rest. Identity
 * comes from the extra stats: block strength and stagger for the Vanguard, ranged physical damage
 * and stamina for the Wayfarer, mana for the Runeweaver, crits and backstabs for the Shade.
 */
export const CLASSES: ClassDef[] = [
  {
    key: 'vanguard', name: 'Vanguard', color: 0xd9a441, icon: 'shield',
    description: 'Front-line fighter. Blocks and staggers with sword and shield, or trades safety for reach with a greatsword.',
    baseStats: { maxHp: 122, maxMp: 40, maxStamina: 110, power: 8, armor: 8, resist: 4, hpRegen: 1, blockPower: 0.7, poisePower: 0.3 },
    perLevel: { maxHp: 18.5, maxMp: 2, maxStamina: 0.5, power: 1.75, armor: 1.2, resist: 0.4, hpRegen: 0.04 },
    weaponTypes: ['sword', 'greatsword', 'axe', 'mace', 'shield'],
    basicAbility: 'vanguard_slash1', specialAbility: 'vanguard_guard',
    starterAbility: 'vanguard_bash', ultimateAbility: 'vanguard_earthsplitter',
    startingItems: kit('worn_sword', 'worn_shield'), startingLoadout: ['vanguard_bash', null, null, null], skillTree: VANGUARD_TREE,
    outfit: { primary: 0x8a8f98, secondary: 0xd9a441 },
  },
  {
    key: 'wayfarer', name: 'Wayfarer', color: 0x6fb04a, icon: 'bow',
    description: 'Ranged hunter. Charged shots, traps and the strongest bond with animal companions.',
    baseStats: { maxHp: 104, maxMp: 60, maxStamina: 125, power: 8, armor: 4, resist: 4, staminaRegen: 25, blockPower: 0.5, physicalPower: 0.1, tamePower: 0.1 },
    perLevel: { maxHp: 16.5, maxMp: 3.5, maxStamina: 0.8, power: 1.8, armor: 0.7, resist: 0.5 },
    weaponTypes: ['bow', 'crossbow', 'dagger', 'spear'],
    basicAbility: 'wayfarer_shot1', specialAbility: 'wayfarer_aimed',
    starterAbility: 'wayfarer_volley', ultimateAbility: 'wayfarer_stormfall',
    startingItems: kit('worn_bow'), startingLoadout: ['wayfarer_volley', null, null, null], skillTree: WAYFARER_TREE,
    outfit: { primary: 0x4f7a3a, secondary: 0x7a5536 },
  },
  {
    key: 'runeweaver', name: 'Runeweaver', color: 0x7f9dff, icon: 'staff',
    description: 'Elemental caster. Burns, freezes and chains lightning, and blinks out of danger.',
    baseStats: { maxHp: 92, maxMp: 120, maxStamina: 90, power: 8.5, armor: 2, resist: 8, mpRegen: 4, blockPower: 0.5 },
    perLevel: { maxHp: 15, maxMp: 9, maxStamina: 0.3, power: 1.9, armor: 0.4, resist: 0.9, mpRegen: 0.1 },
    weaponTypes: ['staff', 'wand', 'tome'],
    basicAbility: 'runeweaver_bolt1', specialAbility: 'runeweaver_blink',
    starterAbility: 'runeweaver_fireball', ultimateAbility: 'runeweaver_cataclysm',
    startingItems: kit('worn_staff'), startingLoadout: ['runeweaver_fireball', null, null, null], skillTree: RUNEWEAVER_TREE,
    outfit: { primary: 0x3f4f9a, secondary: 0xc9b458 },
  },
  {
    key: 'shade', name: 'Shade', color: 0xb76bff, icon: 'dagger',
    description: 'Fast skirmisher. Twin blades, poisons and vanishing acts reward attacking from behind.',
    baseStats: { maxHp: 98, maxMp: 60, maxStamina: 130, power: 8, armor: 3, resist: 3, critChance: 0.12, critDamage: 1.6, blockPower: 0.5, backstab: 0.35 },
    perLevel: { maxHp: 16, maxMp: 3, maxStamina: 0.7, power: 1.85, armor: 0.6, resist: 0.4 },
    weaponTypes: ['dagger', 'sword', 'fists'],
    basicAbility: 'shade_stab1', specialAbility: 'shade_shadowstep',
    starterAbility: 'shade_rend', ultimateAbility: 'shade_bladestorm',
    startingItems: kit('worn_dagger'), startingLoadout: ['shade_rend', null, null, null], skillTree: SHADE_TREE,
    outfit: { primary: 0x2f2a3a, secondary: 0xb76bff },
  },
];
