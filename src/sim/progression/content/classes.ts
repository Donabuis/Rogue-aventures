import type { ClassDef } from '../types';

/**
 * The four starting classes. Each has three skill branches (filled in by the progression module).
 * Names, kits and fantasy are original to this game.
 */
export const CLASSES: ClassDef[] = [
  {
    key: 'vanguard', name: 'Vanguard', color: 0xd9a441, icon: 'shield',
    description: 'Front-line fighter. Blocks and staggers with sword and shield, or trades safety for reach with a greatsword.',
    baseStats: { maxHp: 140, maxMp: 40, maxStamina: 110, power: 12, armor: 8 },
    perLevel: { maxHp: 16, maxMp: 2, power: 1.6, armor: 1.2 },
    weaponTypes: ['sword', 'greatsword', 'axe', 'mace', 'shield'],
    basicAbility: 'vanguard_slash1', specialAbility: 'vanguard_guard',
    startingItems: [], startingLoadout: [null, null, null, null], skillTree: [],
    outfit: { primary: 0x8a8f98, secondary: 0xd9a441 },
  },
  {
    key: 'wayfarer', name: 'Wayfarer', color: 0x6fb04a, icon: 'bow',
    description: 'Ranged hunter. Charged shots, traps and the strongest bond with animal companions.',
    baseStats: { maxHp: 105, maxMp: 60, maxStamina: 120, power: 13, armor: 4 },
    perLevel: { maxHp: 11, maxMp: 4, power: 1.8, armor: 0.7 },
    weaponTypes: ['bow', 'crossbow', 'dagger', 'spear'],
    basicAbility: 'wayfarer_shot', specialAbility: 'wayfarer_aimed',
    startingItems: [], startingLoadout: [null, null, null, null], skillTree: [],
    outfit: { primary: 0x4f7a3a, secondary: 0x7a5536 },
  },
  {
    key: 'runeweaver', name: 'Runeweaver', color: 0x7f9dff, icon: 'staff',
    description: 'Elemental caster. Burns, freezes and chains lightning, and blinks out of danger.',
    baseStats: { maxHp: 90, maxMp: 120, maxStamina: 90, power: 14, armor: 2 },
    perLevel: { maxHp: 9, maxMp: 9, power: 2, armor: 0.4 },
    weaponTypes: ['staff', 'wand', 'tome'],
    basicAbility: 'runeweaver_bolt', specialAbility: 'runeweaver_blink',
    startingItems: [], startingLoadout: [null, null, null, null], skillTree: [],
    outfit: { primary: 0x3f4f9a, secondary: 0xc9b458 },
  },
  {
    key: 'shade', name: 'Shade', color: 0xb76bff, icon: 'dagger',
    description: 'Fast skirmisher. Twin blades, poisons and vanishing acts reward attacking from behind.',
    baseStats: { maxHp: 100, maxMp: 60, maxStamina: 130, power: 13, armor: 3, critChance: 0.1 },
    perLevel: { maxHp: 10, maxMp: 3, power: 1.9, armor: 0.6 },
    weaponTypes: ['dagger', 'sword', 'fists'],
    basicAbility: 'shade_stab1', specialAbility: 'shade_shadowstep',
    startingItems: [], startingLoadout: [null, null, null, null], skillTree: [],
    outfit: { primary: 0x2f2a3a, secondary: 0xb76bff },
  },
];
