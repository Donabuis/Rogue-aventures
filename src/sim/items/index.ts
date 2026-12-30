import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { Vec3 } from '../../core/math';
import type { ItemStack, ItemsApi } from './types';

/** PLACEHOLDER items module: every operation is a no-op. The items module owns and replaces this file. */
export function createItemsSystem(game: Game): System & ItemsApi {
  return {
    name: 'items',
    update(): void {},
    give: (_e: Entity, stack: ItemStack) => stack.count,
    giveKey: (_e: Entity, _key: string, count = 1) => count,
    take: () => false,
    count: () => 0,
    equip: () => false,
    unequip: () => false,
    use: () => false,
    moveSlot: () => {},
    dropFromSlot: () => {},
    sortInventory: () => {},
    spawnDrop: (pos: Vec3, stack: ItemStack) => game.entities.create('drop', stack.key, pos, { drop: { stack, pickupDelay: 0.5, ownerId: null, ttl: 300 } }),
    rollLoot: () => [],
    createGear: (key: string, level: number) => ({ key, count: 1, gear: { level, rarity: 'common', affixes: [], seed: 0, upgrade: 0 } }),
    gearMods: () => [],
    displayName: (stack: ItemStack) => stack.key,
    rarityOf: (stack: ItemStack) => stack.gear?.rarity ?? 'common',
    sellValue: () => 0,
    buyValue: () => 0,
    canCraft: () => false,
    craft: () => false,
    toolPower: () => ({ tier: 0, speed: 1 }),
  };
}
