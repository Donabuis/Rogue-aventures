import { describe, expect, it } from 'vitest';
import { creatures, items, recipes } from '../../content';
import { B } from '../../content/blocks';
import type { Entity } from '../../core/entity';
import { Game } from '../../core/game';
import { tierForLevel, xpToNext } from '../balance';
import type { CreatureRank } from '../creatures/types';
import { FLOOR, createArena } from '../physics/test-world';
import { getStat } from '../stats/stats';
import { EQUIP_LEVEL_LEEWAY } from './index';
import { TIER_INGOT, TIER_MAX_LEVEL } from './tiers';
import { EQUIP_SLOTS, GOLD_KEY, INVENTORY_SIZE, type InventoryComponent, type ItemStack, type ItemsApi, RARITIES, type Rarity } from './types';

const TICKS_PER_SECOND = 60;
const HOME = { x: 0.5, y: FLOOR, z: 0.5 };

interface Rig {
  game: Game;
  p: Entity;
  inv: InventoryComponent;
  api: ItemsApi;
  sounds: string[];
  toasts: string[];
}

/** A player standing on a flat arena. `bare` removes the class starting kit. */
function setup(classKey = 'vanguard', bare = true, seed = 21): Rig {
  const game = createArena(seed);
  const p = game.spawnPlayer({ name: 'Tester', classKey }, HOME);
  const rig: Rig = { game, p, inv: p.inventory!, api: game.items, sounds: [], toasts: [] };
  if (bare) strip(rig);
  game.events.on('sfx', (e) => rig.sounds.push(e.name));
  game.events.on('ui:toast', (e) => rig.toasts.push(e.text));
  return rig;
}

function strip({ api, p, inv }: Rig): void {
  for (const slot of EQUIP_SLOTS) if (inv.equipment[slot]) api.unequip(p, slot);
  inv.slots.fill(null);
  inv.quick.fill(null);
  inv.gold = 0;
}

const seconds = (game: Game, s: number): void => game.run(Math.round(s * TICKS_PER_SECOND));
const slotOf = (inv: InventoryComponent, key: string): number => inv.slots.findIndex((s) => s?.key === key);
const used = (inv: InventoryComponent): number => inv.slots.filter(Boolean).length;
const drops = (game: Game): Entity[] => game.entities.ofKind('drop');
const dropCount = (game: Game, key: string): number => drops(game).reduce((n, d) => n + (d.drop!.stack.key === key ? d.drop!.stack.count : 0), 0);

/** Give a gear instance of a fixed level and rarity and return its inventory slot. */
function giveGear({ api, p, inv }: Rig, key: string, level = 1, rarity: Rarity = 'common'): number {
  const stack = api.createGear(key, level, rarity, 77);
  expect(api.give(p, stack)).toBe(0);
  return inv.slots.findIndex((s) => s?.gear === stack.gear);
}

function interact(game: Game, p: Entity, x: number, y: number, z: number, kind: string): void {
  game.events.emit('interact', { player: p, focus: { type: 'block', kind, prompt: '', block: { x, y, z, id: game.world.getBlock(x, y, z) } } });
}

function placeBlock(game: Game, x: number, z: number, id: number): { x: number; y: number; z: number } {
  game.world.setBlock(x, FLOOR, z, id, { transient: true });
  return { x, y: FLOOR, z };
}

describe('inventory', () => {
  it('stacks items up to the stack size and reports what does not fit', () => {
    const { api, p, inv } = setup();
    expect(api.giveKey(p, 'stick', 250)).toBe(0);
    expect(inv.slots.slice(0, 4)).toEqual([{ key: 'stick', count: 99 }, { key: 'stick', count: 99 }, { key: 'stick', count: 52 }, null]);
    expect(api.giveKey(p, 'stick', 10)).toBe(0);
    expect(inv.slots[2]).toEqual({ key: 'stick', count: 62 });
    expect(api.count(p, 'stick')).toBe(260);

    expect(api.giveKey(p, 'stick', INVENTORY_SIZE * 99)).toBe(260);
    expect(used(inv)).toBe(INVENTORY_SIZE);
    expect(api.giveKey(p, 'sunleaf', 1)).toBe(1);
    expect(api.giveKey(p, 'no_such_item', 3)).toBe(3);

    inv.slots[5] = { key: 'stick', count: 90 };
    expect(api.giveKey(p, 'stick', 20)).toBe(11);
    expect(inv.slots[5]).toEqual({ key: 'stick', count: 99 });
  });

  it('keeps every piece of gear in its own slot', () => {
    const { api, p, inv } = setup();
    expect(api.giveKey(p, 'worn_sword', 2)).toBe(0);
    expect(used(inv)).toBe(2);
    expect(inv.slots[0]!.gear).toMatchObject({ level: 1, rarity: 'common', upgrade: 0 });
    expect(inv.slots[1]!.gear).toBeDefined();
    expect(inv.slots[0]!.gear).not.toBe(inv.slots[1]!.gear);
    expect(api.count(p, 'worn_sword')).toBe(2);
  });

  it('takes items only when there are enough, and treats gold as a number', () => {
    const { api, p, inv } = setup();
    api.giveKey(p, 'coal', 120);
    expect(api.take(p, 'coal', 121)).toBe(false);
    expect(api.count(p, 'coal')).toBe(120);
    expect(api.take(p, 'coal', 30)).toBe(true);
    expect(api.count(p, 'coal')).toBe(90);
    expect(inv.slots[0]).toEqual({ key: 'coal', count: 90 });
    expect(inv.slots[1]).toBeNull();

    expect(api.give(p, { key: GOLD_KEY, count: 50 })).toBe(0);
    expect(inv.gold).toBe(50);
    expect(used(inv)).toBe(1);
    expect(api.count(p, GOLD_KEY)).toBe(50);
    expect(api.take(p, GOLD_KEY, 60)).toBe(false);
    expect(api.take(p, GOLD_KEY, 20)).toBe(true);
    expect(inv.gold).toBe(30);
  });

  it('announces changes, pickups and notable finds', () => {
    const rig = setup();
    const { game, api, p } = rig;
    let changes = 0;
    const pickups: ItemStack[] = [];
    game.events.on('inventory:changed', (e) => { if (e.entity === p) changes++; });
    game.events.on('item:pickup', (e) => pickups.push(e.stack));
    api.giveKey(p, 'stick', 5);
    expect(changes).toBe(1);
    expect(pickups).toEqual([{ key: 'stick', count: 5 }]);
    expect(rig.toasts).toHaveLength(0);
    const epic = api.createGear('worn_sword', 1, 'epic', 3);
    api.give(p, epic);
    expect(rig.toasts).toEqual([api.displayName(epic)]);
    expect(pickups[1]!.gear).toBe(epic.gear);
  });

  it('swaps, merges and moves slots, and quick bindings follow their items', () => {
    const { api, p, inv } = setup();
    api.giveKey(p, 'minor_health_potion', 5);
    api.giveKey(p, 'stick', 30);
    expect(inv.quick[0]).toBe(0);
    api.moveSlot(p, 0, 7);
    expect(inv.slots[0]).toBeNull();
    expect(inv.slots[7]).toEqual({ key: 'minor_health_potion', count: 5 });
    expect(inv.quick[0]).toBe(7);
    api.moveSlot(p, 1, 7);
    expect(inv.slots[1]).toEqual({ key: 'minor_health_potion', count: 5 });
    expect(inv.slots[7]).toEqual({ key: 'stick', count: 30 });
    expect(inv.quick[0]).toBe(1);

    inv.slots[10] = { key: 'stick', count: 80 };
    api.moveSlot(p, 7, 10);
    expect(inv.slots[10]).toEqual({ key: 'stick', count: 99 });
    expect(inv.slots[7]).toEqual({ key: 'stick', count: 11 });
    api.moveSlot(p, 7, 12);
    inv.slots[10]!.count = 50;
    api.moveSlot(p, 12, 10);
    expect(inv.slots[10]).toEqual({ key: 'stick', count: 61 });
    expect(inv.slots[12]).toBeNull();

    api.moveSlot(p, 3, 4);
    api.moveSlot(p, 1, 99);
    expect(inv.slots[1]!.key).toBe('minor_health_potion');
  });

  it('sorts by kind, then rarity, then name, merging split stacks', () => {
    const rig = setup();
    const { api, p, inv } = rig;
    api.giveKey(p, 'dirt', 10);
    api.giveKey(p, 'stick', 40);
    giveGear(rig, 'worn_plate_chest');
    api.giveKey(p, 'travel_ration', 2);
    api.giveKey(p, 'polished_gem', 1);
    giveGear(rig, 'worn_sword', 1, 'common');
    api.giveKey(p, 'minor_health_potion', 3);
    giveGear(rig, 'worn_axe', 1, 'rare');
    inv.slots[30] = { key: 'stick', count: 20 };
    inv.slots[31] = { key: 'coal', count: 4 };
    api.setQuick(p, 2, slotOf(inv, 'travel_ration'));
    const potionQuick = inv.quick.indexOf(slotOf(inv, 'minor_health_potion'));
    expect(potionQuick).toBeGreaterThanOrEqual(0);

    api.sortInventory(p);
    expect(inv.slots.slice(0, 9).map((s) => s!.key)).toEqual([
      'worn_axe', 'worn_sword', 'worn_plate_chest', 'minor_health_potion', 'travel_ration', 'polished_gem', 'coal', 'stick', 'dirt',
    ]);
    expect(inv.slots[7]).toEqual({ key: 'stick', count: 60 });
    expect(inv.slots.slice(9).every((s) => s === null)).toBe(true);
    expect(inv.quick[potionQuick]).toBe(3);
    expect(inv.quick[2]).toBe(4);
  });

  it('drops items from a slot into the world without taking them straight back', () => {
    const { game, api, p, inv } = setup();
    api.giveKey(p, 'coal', 10);
    api.dropFromSlot(p, 0, 4);
    expect(inv.slots[0]).toEqual({ key: 'coal', count: 6 });
    expect(drops(game)).toHaveLength(1);
    expect(drops(game)[0]!.drop!.stack).toEqual({ key: 'coal', count: 4 });
    seconds(game, 6);
    expect(api.count(p, 'coal')).toBe(6);
    expect(dropCount(game, 'coal')).toBe(4);
    api.dropFromSlot(p, 0);
    expect(inv.slots[0]).toBeNull();
  });
});

describe('equipment', () => {
  it('applies gear stats, shows held items and plays the equip sound', () => {
    const rig = setup();
    const { game, api, p, inv } = rig;
    const events: Array<[string, string | null]> = [];
    game.events.on('item:equipped', (e) => events.push([e.slot, e.stack?.key ?? null]));
    const basePower = getStat(p, 'power');
    const baseHp = getStat(p, 'maxHp');
    const sword = giveGear(rig, 'worn_sword', 3, 'rare');
    const stack = inv.slots[sword]!;
    const mods = api.gearMods(stack);
    const power = mods.find((m) => m.stat === 'power')!.add!;

    expect(api.equip(p, sword)).toBe(true);
    expect(inv.slots[sword]).toBeNull();
    expect(inv.equipment.mainhand).toBe(stack);
    expect(p.stats!.mods['gear:mainhand']).toEqual(mods);
    expect(getStat(p, 'power')).toBeCloseTo(basePower + power, 5);
    expect(p.visual!.heldMain).toBe('worn_sword');
    expect(rig.sounds).toContain('ui_equip');
    expect(events).toEqual([['mainhand', 'worn_sword']]);

    const chest = giveGear(rig, 'worn_plate_chest', 2);
    expect(api.equip(p, chest)).toBe(true);
    expect(getStat(p, 'maxHp')).toBeGreaterThan(baseHp);
    expect(getStat(p, 'armor')).toBeGreaterThan(0);

    expect(api.unequip(p, 'mainhand')).toBe(true);
    expect(inv.equipment.mainhand).toBeNull();
    expect(p.stats!.mods['gear:mainhand']).toBeUndefined();
    expect(getStat(p, 'power')).toBeCloseTo(basePower, 5);
    expect(p.visual!.heldMain).toBeNull();
    expect(slotOf(inv, 'worn_sword')).toBeGreaterThanOrEqual(0);
    expect(api.unequip(p, 'mainhand')).toBe(false);
  });

  it('swaps a worn item with the one being equipped', () => {
    const rig = setup();
    const { api, p, inv } = rig;
    expect(api.equip(p, giveGear(rig, 'worn_sword'))).toBe(true);
    const axe = giveGear(rig, 'worn_axe');
    expect(api.equip(p, axe)).toBe(true);
    expect(inv.equipment.mainhand!.key).toBe('worn_axe');
    expect(inv.slots[axe]!.key).toBe('worn_sword');
    expect(used(inv)).toBe(1);
    expect(p.visual!.heldMain).toBe('worn_axe');
  });

  it('enforces class weapon types, armour lines and the level requirement', () => {
    const rig = setup('vanguard');
    const { api, p, inv } = rig;
    const bow = giveGear(rig, 'worn_bow');
    expect(api.equipBlocker(p, inv.slots[bow]!)).toMatch(/cannot wield/);
    expect(api.equip(p, bow)).toBe(false);
    expect(rig.sounds).toContain('ui_error');
    const robe = giveGear(rig, 'worn_cloth_chest');
    expect(api.equipBlocker(p, inv.slots[robe]!)).toMatch(/cannot wear/);
    expect(api.equip(p, robe)).toBe(false);
    expect(inv.equipment.chest ?? null).toBeNull();

    const tooHigh = giveGear(rig, 'worn_sword', 1 + EQUIP_LEVEL_LEEWAY + 1);
    expect(api.equipBlocker(p, inv.slots[tooHigh]!)).toMatch(/Requires level 2/);
    expect(api.equip(p, tooHigh)).toBe(false);
    const justRight = giveGear(rig, 'worn_sword', 1 + EQUIP_LEVEL_LEEWAY);
    expect(api.equipBlocker(p, inv.slots[justRight]!)).toBeNull();
    expect(api.equip(p, justRight)).toBe(true);

    api.giveKey(p, 'stick', 1);
    expect(api.equip(p, slotOf(inv, 'stick'))).toBe(false);
    expect(api.equip(p, 39)).toBe(false);

    const mage = setup('runeweaver');
    expect(mage.api.equip(mage.p, giveGear(mage, 'worn_cloth_chest'))).toBe(true);
    expect(mage.api.equip(mage.p, giveGear(mage, 'worn_staff'))).toBe(true);
    expect(mage.api.equip(mage.p, giveGear(mage, 'worn_plate_head'))).toBe(false);
    expect(mage.api.equip(mage.p, giveGear(mage, 'worn_sword'))).toBe(false);
  });

  it('empties the off hand for a two-handed weapon, and the main hand for a shield', () => {
    const rig = setup('vanguard');
    const { api, p, inv } = rig;
    expect(api.equip(p, giveGear(rig, 'worn_sword'))).toBe(true);
    expect(api.equip(p, giveGear(rig, 'worn_shield'))).toBe(true);
    expect(p.visual!.heldOff).toBe('worn_shield');
    expect(p.stats!.mods['gear:offhand']).toBeDefined();
    expect(used(inv)).toBe(0);

    expect(api.equip(p, giveGear(rig, 'worn_greatsword'))).toBe(true);
    expect(inv.equipment.mainhand!.key).toBe('worn_greatsword');
    expect(inv.equipment.offhand).toBeNull();
    expect(p.visual!.heldOff).toBeNull();
    expect(p.stats!.mods['gear:offhand']).toBeUndefined();
    expect(inv.slots.filter(Boolean).map((s) => s!.key).sort()).toEqual(['worn_shield', 'worn_sword']);

    expect(api.equip(p, slotOf(inv, 'worn_shield'))).toBe(true);
    expect(inv.equipment.offhand!.key).toBe('worn_shield');
    expect(inv.equipment.mainhand).toBeNull();
    expect(p.visual!.heldMain).toBeNull();
    expect(inv.slots.filter(Boolean).map((s) => s!.key).sort()).toEqual(['worn_greatsword', 'worn_sword']);
  });

  it('refuses a swap that the pack has no room for', () => {
    const rig = setup('vanguard');
    const { api, p, inv } = rig;
    api.equip(p, giveGear(rig, 'worn_sword'));
    api.equip(p, giveGear(rig, 'worn_shield'));
    const great = giveGear(rig, 'worn_greatsword');
    for (let i = 0; i < inv.slots.length; i++) if (!inv.slots[i]) inv.slots[i] = { key: 'stick', count: 99 };
    expect(api.equip(p, great)).toBe(false);
    expect(inv.equipment.mainhand!.key).toBe('worn_sword');
    expect(inv.equipment.offhand!.key).toBe('worn_shield');
    expect(inv.slots[great]!.key).toBe('worn_greatsword');
    expect(api.unequip(p, 'offhand')).toBe(false);
    expect(rig.toasts).toContain('Your pack is full.');
  });

  it('lets gear the current class cannot use lie dormant in its slot until it qualifies again', () => {
    const rig = setup('vanguard');
    const { game, api, p, inv } = rig;
    game.progression.addXp(p, xpToNext(1) + xpToNext(2) + xpToNext(3));
    expect(p.player!.level).toBe(4);
    api.equip(p, giveGear(rig, 'worn_sword', 4));
    api.equip(p, giveGear(rig, 'worn_shield', 1));
    api.equip(p, giveGear(rig, 'worn_plate_chest', 1));
    api.equip(p, giveGear(rig, 'worn_ring', 6));
    const worn = JSON.stringify(inv.equipment);
    const armor = getStat(p, 'armor');
    const active = (): string[] => Object.keys(p.stats!.mods).filter((k) => k.startsWith('gear:')).sort();
    expect(active()).toEqual(['gear:chest', 'gear:mainhand', 'gear:offhand', 'gear:ring']);

    // A level 1 shade can swing the sword, but not carry the shield, wear plate or use a level 6 ring.
    expect(game.progression.switchClass(p, 'shade')).toBe(true);
    expect(JSON.stringify(inv.equipment)).toBe(worn);
    expect(active()).toEqual(['gear:mainhand']);
    expect(p.visual!.heldMain).toBe('worn_sword');
    expect(p.visual!.heldOff).toBeNull();
    expect(getStat(p, 'armor')).toBe(p.stats!.base.armor);

    game.progression.addXp(p, xpToNext(1) + xpToNext(2));
    expect(p.player!.level).toBe(3);
    expect(active()).toEqual(['gear:mainhand', 'gear:ring']);

    expect(game.progression.switchClass(p, 'vanguard')).toBe(true);
    expect(active()).toEqual(['gear:chest', 'gear:mainhand', 'gear:offhand', 'gear:ring']);
    expect(p.visual!.heldOff).toBe('worn_shield');
    expect(getStat(p, 'armor')).toBeCloseTo(armor, 9);
    expect(JSON.stringify(inv.equipment)).toBe(worn);
  });

  it('creates gear through the api, rolling from the game rng when no seed is given', () => {
    const { api } = setup();
    expect(api.createGear('iron_sword', 14, 'rare', 5)).toEqual(api.createGear('iron_sword', 14, 'rare', 5));
    const rolled = api.createGear('iron_sword', 14);
    expect(rolled.gear!.level).toBe(14);
    expect(RARITIES).toContain(api.rarityOf(rolled));
    expect(api.createGear('stick', 5)).toEqual({ key: 'stick', count: 1 });
    expect(api.sellValue(rolled)).toBeLessThan(api.buyValue(rolled));
  });

  it('pays for forge upgrades and refreshes the stats of worn gear', () => {
    const rig = setup();
    const { game, api, p, inv } = rig;
    api.equip(p, giveGear(rig, 'worn_sword'));
    const sword = inv.equipment.mainhand!;
    const cost = api.upgradeCost(sword)!;
    expect(api.upgradeItem(p, 'mainhand')).toBe(false);
    inv.gold = cost.gold + 5;
    expect(api.upgradeItem(p, 'mainhand')).toBe(false);
    for (const need of cost.items) api.giveKey(p, need.item, need.count);
    const before = getStat(p, 'power');
    let upgraded: ItemStack | null = null;
    game.events.on('item:upgraded', (e) => { upgraded = e.stack; });
    expect(api.upgradeItem(p, 'mainhand')).toBe(true);
    expect(sword.gear!.upgrade).toBe(1);
    expect(inv.gold).toBe(5);
    for (const need of cost.items) expect(api.count(p, need.item)).toBe(0);
    expect(getStat(p, 'power')).toBeGreaterThan(before);
    expect(upgraded).toBe(sword);
    expect(api.displayName(sword)).toBe('Worn Sword +1');
    expect(api.upgrade({ key: 'stick', count: 1 })).toBe(false);
  });
});

describe('using items', () => {
  it('heals by a share of maximum health and starts a cooldown shared by the potion family', () => {
    const rig = setup();
    const { game, api, p, inv } = rig;
    api.giveKey(p, 'minor_health_potion', 2);
    api.giveKey(p, 'health_potion', 1);
    api.giveKey(p, 'minor_mana_potion', 1);
    const maxHp = getStat(p, 'maxHp');
    const usedKeys: string[] = [];
    game.events.on('item:used', (e) => usedKeys.push(e.key));

    expect(api.use(p, 0)).toBe(false);
    expect(inv.slots[0]!.count).toBe(2);

    p.vitals!.hp = 10;
    p.vitals!.hpDelay = 999;
    expect(api.use(p, 0)).toBe(true);
    expect(p.vitals!.hp).toBeCloseTo(10 + maxHp * 0.3, 5);
    expect(inv.slots[0]!.count).toBe(1);
    expect(usedKeys).toEqual(['minor_health_potion']);
    expect(rig.sounds).toContain('drink');
    expect(p.visual!.action?.name).toBe('eat');

    const cooldown = items.get('minor_health_potion').useCooldown!;
    expect(p.combat!.cooldowns['item:minor_health_potion']).toBeCloseTo(cooldown, 5);
    expect(p.combat!.cooldowns['item:health_potion']).toBeCloseTo(cooldown, 5);
    expect(p.combat!.cooldowns['item:minor_mana_potion']).toBeUndefined();
    expect(api.use(p, 0)).toBe(false);
    expect(api.use(p, slotOf(inv, 'health_potion'))).toBe(false);

    p.vitals!.mp = 0;
    expect(api.use(p, slotOf(inv, 'minor_mana_potion'))).toBe(true);
    expect(p.vitals!.mp).toBeCloseTo(getStat(p, 'maxMp') * 0.35, 5);

    seconds(game, cooldown / 2);
    expect(p.combat!.cooldowns['item:health_potion']).toBeCloseTo(cooldown / 2, 1);
    expect(api.use(p, 0)).toBe(false);
    seconds(game, cooldown / 2 + 0.1);
    expect(p.combat!.cooldowns['item:minor_health_potion']).toBeUndefined();
    expect(p.combat!.cooldowns['item:health_potion']).toBeUndefined();
    expect(api.use(p, slotOf(inv, 'health_potion'))).toBe(true);
    expect(slotOf(inv, 'health_potion')).toBe(-1);
  });

  it('spreads healing over time for salves', () => {
    const { game, api, p } = setup();
    api.giveKey(p, 'sunleaf_salve', 1);
    const maxHp = getStat(p, 'maxHp');
    p.vitals!.hp = 1;
    p.vitals!.hpDelay = 999;
    expect(api.use(p, 0)).toBe(true);
    expect(p.vitals!.hp).toBe(1);
    seconds(game, 5);
    expect(p.vitals!.hp).toBeGreaterThan(1 + maxHp * 0.2);
    expect(p.vitals!.hp).toBeLessThan(1 + maxHp * 0.3);
    seconds(game, 5.5);
    expect(p.vitals!.hp).toBeCloseTo(1 + maxHp * 0.5, 3);
    expect(p.inventory!.effects!.hots).toHaveLength(0);
  });

  it('applies a meal as a timed buff, one at a time, and removes it when it runs out', () => {
    const rig = setup();
    const { game, api, p, inv } = rig;
    api.giveKey(p, 'travel_ration', 1);
    api.giveKey(p, 'roast_haunch', 1);
    api.giveKey(p, 'berries', 2);
    const baseRegen = getStat(p, 'staminaRegen');
    const baseHp = getStat(p, 'maxHp');

    expect(api.use(p, slotOf(inv, 'berries'))).toBe(false);
    expect(api.count(p, 'berries')).toBe(2);

    expect(api.use(p, slotOf(inv, 'travel_ration'))).toBe(true);
    expect(rig.sounds).toContain('eat');
    expect(inv.effects!.food).toMatchObject({ key: 'travel_ration' });
    expect(p.stats!.mods.food).toEqual([{ stat: 'staminaRegen', add: 2 }]);
    expect(getStat(p, 'staminaRegen')).toBeCloseTo(baseRegen + 2, 5);
    expect(api.count(p, 'travel_ration')).toBe(0);

    seconds(game, 3);
    expect(api.use(p, slotOf(inv, 'roast_haunch'))).toBe(true);
    expect(inv.effects!.food).toMatchObject({ key: 'roast_haunch' });
    expect(getStat(p, 'staminaRegen')).toBeCloseTo(baseRegen, 5);
    expect(getStat(p, 'maxHp')).toBe(Math.round(baseHp * 1.06));

    p.vitals!.hp = 5;
    p.vitals!.hpDelay = 999;
    seconds(game, 3);
    expect(api.use(p, slotOf(inv, 'berries'))).toBe(true);
    expect(inv.effects!.food).toMatchObject({ key: 'roast_haunch' });

    const duration = (items.get('roast_haunch').use as { duration: number }).duration;
    seconds(game, duration - 4);
    expect(inv.effects!.food).not.toBeNull();
    seconds(game, 2);
    expect(inv.effects!.food).toBeNull();
    expect(p.stats!.mods.food).toBeUndefined();
    expect(getStat(p, 'maxHp')).toBe(baseHp);
  });

  it('recalls to the resting place after an undisturbed channel', () => {
    const { game, api, p, inv } = setup();
    api.giveKey(p, 'recall_scroll', 2);
    p.player!.respawn = { x: 10.5, y: FLOOR, z: -8.5 };

    expect(api.use(p, 0)).toBe(true);
    expect(inv.effects!.recall).not.toBeNull();
    expect(api.count(p, 'recall_scroll')).toBe(2);
    seconds(game, 1);
    game.physics.teleport(p, { x: 4.5, y: FLOOR, z: 4.5 });
    seconds(game, 0.1);
    expect(inv.effects!.recall).toBeNull();
    seconds(game, 4);
    expect(p.pos.x).toBeCloseTo(4.5, 1);
    expect(api.count(p, 'recall_scroll')).toBe(2);

    inv.effects!.cooldowns = {};
    expect(api.use(p, 0)).toBe(true);
    seconds(game, 2.5);
    expect(p.pos.x).toBeCloseTo(4.5, 1);
    seconds(game, 1);
    expect(p.pos.x).toBeCloseTo(10.5, 1);
    expect(p.pos.z).toBeCloseTo(-8.5, 1);
    expect(api.count(p, 'recall_scroll')).toBe(1);
    expect(inv.effects!.recall).toBeNull();
  });

  it('teaches traversal unlocks and recipes once', () => {
    const { game, api, p, inv } = setup();
    api.giveKey(p, 'windsail_kit', 1);
    expect(game.progression.unlockTier(p, 'glider')).toBe(0);
    expect(api.use(p, 0)).toBe(true);
    expect(game.progression.unlockTier(p, 'glider')).toBe(1);
    expect(inv.slots[0]).toBeNull();
    api.giveKey(p, 'windsail_kit', 1);
    seconds(game, 2);
    expect(api.use(p, 0)).toBe(false);
    expect(api.count(p, 'windsail_kit')).toBe(1);

    const locked = recipes.all().find((r) => r.locked)!;
    api.giveKey(p, `recipe_${locked.key}`, 2);
    const at = slotOf(inv, `recipe_${locked.key}`);
    expect(p.player!.recipes[locked.key]).toBeUndefined();
    expect(api.use(p, at)).toBe(true);
    expect(p.player!.recipes[locked.key]).toBe(1);
    expect(api.use(p, at)).toBe(false);
    expect(inv.slots[at]!.count).toBe(1);
  });

  it('uses quick slots from input and keeps bindings on the right stack', () => {
    const { game, api, p, inv } = setup();
    api.giveKey(p, 'stick', 3);
    api.giveKey(p, 'minor_health_potion', 1);
    api.giveKey(p, 'travel_ration', 1);
    expect(inv.quick).toEqual([1, 2, null, null]);
    inv.slots[20] = { key: 'minor_health_potion', count: 4 };

    p.vitals!.hp = 20;
    game.input.pressed.quick1 = true;
    game.tick();
    expect(p.vitals!.hp).toBeGreaterThan(20);
    expect(inv.slots[1]).toBeNull();
    expect(inv.quick[0]).toBe(20);

    game.input.blocked = true;
    game.input.pressed.quick2 = true;
    game.tick();
    expect(api.count(p, 'travel_ration')).toBe(1);
    game.input.blocked = false;

    api.setQuick(p, 3, 2);
    expect(inv.quick).toEqual([20, null, null, 2]);
    api.setQuick(p, 3, null);
    expect(inv.quick[3]).toBeNull();
    api.setQuick(p, 9, 2);
    expect(inv.quick).toEqual([20, null, null, null]);
  });

  it('reports the best tool of each kind in the pack', () => {
    const { api, p } = setup();
    expect(api.toolPower(p, 'pick')).toEqual({ tier: 0, speed: 1 });
    api.giveKey(p, 'flint_pickaxe');
    expect(api.toolPower(p, 'pick')).toEqual({ tier: 0, speed: items.get('flint_pickaxe').tool!.speed });
    api.giveKey(p, 'iron_pickaxe');
    api.giveKey(p, 'copper_pickaxe');
    api.giveKey(p, 'copper_hatchet');
    expect(api.toolPower(p, 'pick')).toEqual({ tier: 2, speed: items.get('iron_pickaxe').tool!.speed });
    expect(api.toolPower(p, 'axe')).toEqual({ tier: 1, speed: items.get('copper_hatchet').tool!.speed });
    expect(api.toolPower(p, 'shovel')).toEqual({ tier: 0, speed: 1 });
  });
});

describe('harvesting and containers', () => {
  it('harvests herbs and crops into the pack and clears the plant', () => {
    const rig = setup();
    const { game, api, p } = rig;
    const harvested: number[] = [];
    game.events.on('item:harvested', (e) => harvested.push(e.block));
    const plants: Array<[number, string]> = [[B.SUNLEAF, 'sunleaf'], [B.FLAX, 'flax'], [B.WHEAT, 'grain'], [B.FIREBLOOM, 'firebloom'], [B.MOONPETAL, 'moonpetal']];
    plants.forEach(([id, item], i) => {
      const at = placeBlock(game, 3 + i, 3, id);
      interact(game, p, at.x, at.y, at.z, 'harvest');
      expect(game.world.getBlock(at.x, at.y, at.z), item).toBe(B.AIR);
      expect(api.count(p, item), item).toBeGreaterThanOrEqual(1);
    });
    expect(api.count(p, 'wheat')).toBe(1);
    expect(harvested).toEqual(plants.map(([id]) => id));
    expect(rig.sounds.filter((s) => s === 'pickup')).toHaveLength(plants.length);
  });

  it('leaves berry bushes standing and lets them regrow', () => {
    const rig = setup();
    const { game, api, p } = rig;
    const at = placeBlock(game, 4, -3, B.BERRY_BUSH);
    interact(game, p, at.x, at.y, at.z, 'harvest');
    const picked = api.count(p, 'berries');
    expect(picked).toBeGreaterThanOrEqual(2);
    expect(game.world.getBlock(at.x, at.y, at.z)).toBe(B.BERRY_BUSH);
    interact(game, p, at.x, at.y, at.z, 'harvest');
    expect(api.count(p, 'berries')).toBe(picked);
    expect(rig.toasts.some((t) => /picked clean/.test(t))).toBe(true);
    game.time.elapsed += 181;
    interact(game, p, at.x, at.y, at.z, 'harvest');
    expect(api.count(p, 'berries')).toBeGreaterThan(picked);
  });

  it('ignores an interaction whose block has already changed', () => {
    const { game, api, p } = setup();
    const at = placeBlock(game, 3, 3, B.SUNLEAF);
    const focus = { type: 'block' as const, kind: 'harvest', prompt: '', block: { ...at, id: B.SUNLEAF } };
    game.world.setBlock(at.x, at.y, at.z, B.AIR, { transient: true });
    game.events.emit('interact', { player: p, focus });
    expect(api.count(p, 'sunleaf')).toBe(0);
  });

  it('breaks crates open for their contents', () => {
    const rig = setup();
    const { game, p, inv } = rig;
    let broken = 0;
    game.events.on('item:crateBroken', () => broken++);
    for (let i = 0; i < 30; i++) {
      const at = placeBlock(game, -20 + i, 12, B.CRATE);
      interact(game, p, at.x, at.y, at.z, 'crate');
      expect(game.world.getBlock(at.x, at.y, at.z)).toBe(B.AIR);
    }
    expect(broken).toBe(30);
    expect(rig.sounds).toContain('block_break');
    expect(drops(game).length).toBeGreaterThan(8);
    expect(inv.gold).toBeGreaterThan(0);
    for (const d of drops(game)) expect(items.has(d.drop!.stack.key)).toBe(true);
  });

  it('opens treasure chests once, with quality fixed by position, and announces epic finds', () => {
    const rig = setup();
    const { game, p, inv } = rig;
    const opened: string[] = [];
    const banners: string[] = [];
    game.events.on('item:chestOpened', (e) => opened.push(e.tier));
    game.events.on('ui:banner', (e) => banners.push(e.title));

    const first = placeBlock(game, 6, 6, B.TREASURE_CHEST);
    interact(game, p, first.x, first.y, first.z, 'treasure');
    expect(game.world.getBlock(first.x, first.y, first.z)).toBe(B.TREASURE_CHEST_OPEN);
    expect(rig.sounds).toContain('chest_open');
    expect(rig.sounds).toContain('coin');
    expect(inv.gold).toBeGreaterThan(0);
    expect(drops(game).length).toBeGreaterThanOrEqual(2);
    expect(opened).toHaveLength(1);
    const gold = inv.gold;
    interact(game, p, first.x, first.y, first.z, 'treasure');
    expect(opened).toHaveLength(1);
    expect(inv.gold).toBe(gold);

    const tiers = new Map<string, string>();
    for (let x = -20; x <= 20; x++) {
      for (let z = -20; z <= -14; z++) {
        placeBlock(game, x, z, B.TREASURE_CHEST);
        const before = banners.length;
        interact(game, p, x, FLOOR, z, 'treasure');
        const tier = opened[opened.length - 1]!;
        tiers.set(`${x},${z}`, tier);
        expect(banners.length - before, `${tier} chest`).toBe(tier === 'epic' ? 1 : 0);
      }
    }
    const count = (tier: string): number => [...tiers.values()].filter((t) => t === tier).length;
    expect(count('epic')).toBeGreaterThan(0);
    expect(count('rare')).toBeGreaterThan(count('epic'));
    expect(count('common')).toBeGreaterThan(count('rare'));

    const again = setup('vanguard', true, 21);
    const second: string[] = [];
    again.game.events.on('item:chestOpened', (e) => second.push(e.tier));
    for (const where of ['-20,-20', '0,-17', '13,-14']) {
      const [x, z] = where.split(',').map(Number) as [number, number];
      placeBlock(again.game, x, z, B.TREASURE_CHEST);
      interact(again.game, again.p, x, FLOOR, z, 'treasure');
      expect(second[second.length - 1]).toBe(tiers.get(where));
    }
  });

  it('records an opened chest as a world edit that survives saving', () => {
    const { game, p } = setup();
    game.world.setBlock(6, FLOOR, 6, B.TREASURE_CHEST);
    interact(game, p, 6, FLOOR, 6, 'treasure');
    const data = game.save();
    const next = new Game({ seed: game.seed });
    next.load(data);
    next.world.ensureArea(0, 0, 16);
    expect(next.world.getBlock(6, FLOOR, 6)).toBe(B.TREASURE_CHEST_OPEN);
  });
});

describe('creature loot', () => {
  creatures.register({
    key: 'test_loot_beast', name: 'Test Beast', family: 'beast', temperament: 'aggressive', model: 'creature:test', scale: 1,
    body: { radius: 0.4, height: 1 }, locomotion: 'ground', stats: {}, speed: 3, abilities: [], behavior: 'melee', aggroRange: 8, leashRange: 20,
    loot: 'creature:beast', xp: 1, biomes: {}, group: [1, 1],
  });

  const corpse = (game: Game, level: number, rank: CreatureRank = 'normal', ownerId: number | null = null): Entity =>
    game.entities.create('creature', 'test_loot_beast', { x: 12.5, y: FLOOR, z: 12.5 }, {
      creature: { level, rank, spawnId: null, ownerId, petXp: 0, petName: null, idleTime: 0 },
    });
  const kill = (game: Game, victim: Entity, killer: Entity | null): void => game.events.emit('combat:death', { entity: victim, killer });

  it('drops family materials at the corpse and pays gold straight to the killer', () => {
    const rig = setup();
    const { game, p, inv } = rig;
    for (let i = 0; i < 40; i++) kill(game, corpse(game, 3), p);
    const keys = new Set(drops(game).map((d) => d.drop!.stack.key));
    expect(keys.has('hide')).toBe(true);
    expect(keys.has('raw_meat')).toBe(true);
    expect(keys.has(GOLD_KEY)).toBe(false);
    for (const d of drops(game)) expect(Math.hypot(d.pos.x - 12.5, d.pos.z - 12.5)).toBeLessThan(1);
    expect(inv.gold).toBeGreaterThan(40);
    expect(rig.sounds).toContain('coin');
    expect(rig.toasts.some((t) => /^\+\d+ gold$/.test(t))).toBe(true);
  });

  it('adds the rank table for bosses and scales their gold', () => {
    const normal = setup();
    for (let i = 0; i < 20; i++) kill(normal.game, corpse(normal.game, 20), normal.p);
    const boss = setup();
    for (let i = 0; i < 20; i++) kill(boss.game, corpse(boss.game, 20, 'boss'), boss.p);
    expect(boss.inv.gold).toBeGreaterThan(normal.inv.gold * 10);
    const gear = drops(boss.game).filter((d) => d.drop!.stack.gear);
    expect(gear.length).toBeGreaterThanOrEqual(60);
    expect(gear.filter((d) => RARITIES.indexOf(d.drop!.stack.gear!.rarity) >= RARITIES.indexOf('epic')).length).toBeGreaterThanOrEqual(40);
    for (const d of gear) expect(Math.abs(d.drop!.stack.gear!.level - 20)).toBeLessThanOrEqual(1);
    expect(dropCount(boss.game, TIER_INGOT[tierForLevel(20)] as string)).toBeGreaterThanOrEqual(60);
  });

  it('credits the owner of a pet that makes the kill, and tamed creatures leave nothing', () => {
    const { game, p, inv } = setup();
    const pet = corpse(game, 5, 'normal', p.id);
    for (let i = 0; i < 30; i++) kill(game, corpse(game, 5, 'elite'), pet);
    expect(inv.gold).toBeGreaterThan(0);
    const before = drops(game).length;
    const gold = inv.gold;
    kill(game, pet, null);
    expect(drops(game).length).toBe(before);
    expect(inv.gold).toBe(gold);
  });

  it('leaves gold on the ground when nobody is credited', () => {
    const { game } = setup();
    for (let i = 0; i < 20; i++) kill(game, corpse(game, 10, 'elite'), null);
    expect(dropCount(game, GOLD_KEY)).toBeGreaterThan(0);
    expect(drops(game).find((d) => d.drop!.stack.key === GOLD_KEY)!.visual!.model).toBe('item:coin');
  });
});

describe('drops', () => {
  it('spawns a drop entity with the item model that settles on the ground', () => {
    const { game, api } = setup();
    const sword = api.createGear('iron_sword', 14, 'rare', 9);
    const e = api.spawnDrop({ x: 14.5, y: FLOOR + 1, z: 0.5 }, sword);
    expect(e.kind).toBe('drop');
    expect(e.def).toBe('iron_sword');
    expect(e.name).toBe(api.displayName(sword));
    expect(e.visual!.model).toBe('item:sword');
    expect(e.drop).toMatchObject({ stack: sword, ownerId: null });
    expect(e.drop!.ttl).toBeGreaterThan(0);
    expect(e.body).toBeDefined();
    expect(api.spawnDrop({ x: 14.5, y: FLOOR + 1, z: 3.5 }, { key: 'minor_health_potion', count: 2 }).visual!.model).toBe('item:potion');
    expect(api.spawnDrop({ x: 14.5, y: FLOOR + 1, z: 6.5 }, { key: 'stone', count: 2 }).visual!.model).toBe('item:block');
    expect(api.spawnDrop({ x: 14.5, y: FLOOR + 1, z: 9.5 }, { key: 'iron_pickaxe', count: 1 }).visual!.model).toBe('item:pickaxe');
    seconds(game, 3);
    expect(e.removed).toBe(false);
    expect(e.pos.y).toBeCloseTo(FLOOR, 1);
    expect(Math.hypot(e.vel.x, e.vel.y, e.vel.z)).toBeLessThan(0.05);
    expect(Math.hypot(e.pos.x - 14.5, e.pos.z - 0.5)).toBeLessThan(2);
  });

  it('is pulled in and collected by a nearby player after the pickup delay', () => {
    const rig = setup();
    const { game, api, p } = rig;
    const pickups: string[] = [];
    game.events.on('item:pickup', (e) => pickups.push(e.stack.key));
    const near = api.spawnDrop({ x: 1.6, y: FLOOR + 0.5, z: 0.5 }, { key: 'sunleaf', count: 3 });
    const far = api.spawnDrop({ x: 9.5, y: FLOOR + 0.5, z: 0.5 }, { key: 'sunleaf', count: 2 });
    game.tick();
    expect(api.count(p, 'sunleaf')).toBe(0);
    seconds(game, 2);
    expect(api.count(p, 'sunleaf')).toBe(3);
    expect(near.removed).toBe(true);
    expect(far.removed).toBe(false);
    expect(pickups).toEqual(['sunleaf']);
    expect(rig.sounds).toContain('pickup');

    game.physics.teleport(p, { x: far.pos.x + 1, y: FLOOR, z: far.pos.z });
    seconds(game, 1);
    expect(api.count(p, 'sunleaf')).toBe(5);
    expect(drops(game)).toHaveLength(0);
  });

  it('stays on the ground when the pack is full, tops up partial stacks, and always takes gold', () => {
    const rig = setup();
    const { game, api, p, inv } = rig;
    for (let i = 0; i < inv.slots.length; i++) inv.slots[i] = { key: 'stick', count: 99 };
    inv.slots[0]!.count = 95;
    const herbs = api.spawnDrop({ x: 1.5, y: FLOOR + 0.2, z: 0.5 }, { key: 'sunleaf', count: 3 });
    const sticks = api.spawnDrop({ x: -0.5, y: FLOOR + 0.2, z: 0.5 }, { key: 'stick', count: 10 });
    const coins = api.spawnDrop({ x: 0.5, y: FLOOR + 0.2, z: 1.5 }, { key: GOLD_KEY, count: 25 });
    seconds(game, 3);
    expect(herbs.removed).toBe(false);
    expect(Math.hypot(herbs.pos.x - p.pos.x, herbs.pos.z - p.pos.z)).toBeGreaterThan(0.3);
    expect(rig.toasts).toContain('Your pack is full.');
    expect(inv.slots[0]!.count).toBe(99);
    expect(sticks.removed).toBe(false);
    expect(sticks.drop!.stack.count).toBe(6);
    expect(coins.removed).toBe(true);
    expect(inv.gold).toBe(25);
  });

  it('respects ownership and expires after its time to live', () => {
    const { game, api, p } = setup();
    const theirs = api.spawnDrop({ x: 1.5, y: FLOOR + 0.2, z: 0.5 }, { key: 'coal', count: 1 }, p.id + 1000);
    const mine = api.spawnDrop({ x: -0.5, y: FLOOR + 0.2, z: 0.5 }, { key: 'flint', count: 1 }, p.id);
    seconds(game, 2);
    expect(theirs.removed).toBe(false);
    expect(mine.removed).toBe(true);
    expect(api.count(p, 'flint')).toBe(1);
    theirs.drop!.ttl = 0.5;
    seconds(game, 1);
    expect(theirs.removed).toBe(true);
    expect(drops(game)).toHaveLength(0);
  });

  it('merges identical stacks lying close together, but never gear', () => {
    const { game, api } = setup();
    const rest = (e: Entity): Entity => {
      e.vel.x = e.vel.y = e.vel.z = 0;
      return e;
    };
    const a = rest(api.spawnDrop({ x: 15.5, y: FLOOR, z: 5.5 }, { key: 'coal', count: 5 }));
    const b = rest(api.spawnDrop({ x: 15.9, y: FLOOR, z: 5.5 }, { key: 'coal', count: 7 }));
    const other = rest(api.spawnDrop({ x: 15.5, y: FLOOR, z: 5.9 }, { key: 'flint', count: 2 }));
    const distant = rest(api.spawnDrop({ x: 15.5, y: FLOOR, z: 12.5 }, { key: 'coal', count: 1 }));
    const swordA = rest(api.spawnDrop({ x: 18.5, y: FLOOR, z: 5.5 }, api.createGear('worn_sword', 1, 'common', 1)));
    const swordB = rest(api.spawnDrop({ x: 18.7, y: FLOOR, z: 5.5 }, api.createGear('worn_sword', 1, 'common', 1)));
    seconds(game, 1.5);
    expect(a.removed).toBe(false);
    expect(a.drop!.stack.count).toBe(12);
    expect(b.removed).toBe(true);
    expect(other.removed).toBe(false);
    expect(distant.drop!.stack.count).toBe(1);
    expect(swordA.removed || swordB.removed).toBe(false);
  });
});

describe('crafting', () => {
  it('consumes exact inputs and produces the output for every recipe', () => {
    const rig = setup();
    const { game, api, p, inv } = rig;
    const crafted: string[] = [];
    game.events.on('item:crafted', (e) => crafted.push(e.recipe));
    for (const r of recipes.all()) {
      strip(rig);
      expect(api.canCraft(p, r.key), `${r.key} with nothing`).toBe(false);
      for (const input of r.inputs) expect(api.giveKey(p, input.item, input.count), `${r.key} input ${input.item}`).toBe(0);
      if (r.locked) {
        delete p.player!.recipes[r.key];
        expect(api.canCraft(p, r.key), `${r.key} locked`).toBe(false);
        expect(api.craft(p, r.key), `${r.key} locked`).toBe(false);
        p.player!.recipes[r.key] = 1;
      }
      expect(api.canCraft(p, r.key), r.key).toBe(true);
      expect(api.craft(p, r.key), r.key).toBe(true);
      for (const input of r.inputs) expect(api.count(p, input.item), `${r.key} leftover ${input.item}`).toBe(0);
      expect(api.count(p, r.output.item), `${r.key} output`).toBe(r.output.count);
      const out = items.get(r.output.item);
      if (out.slot) {
        const made = inv.slots.find((s) => s?.key === out.key)!;
        expect(made.gear, r.key).toBeDefined();
        expect(made.gear!.level, r.key).toBe(1);
      }
      expect(api.canCraft(p, r.key), `${r.key} twice`).toBe(false);
      expect(crafted[crafted.length - 1]).toBe(r.key);
    }
    expect(crafted).toHaveLength(recipes.size);
    expect(rig.sounds).toContain('craft');
    expect(drops(game)).toHaveLength(0);
  });

  it('makes gear at the level of the crafter, capped by the tier of the gear', () => {
    const rig = setup();
    const { api, p, inv } = rig;
    const makeOne = (key: string): ItemStack => {
      strip(rig);
      for (const input of recipes.get(key).inputs) api.giveKey(p, input.item, input.count);
      expect(api.craft(p, key)).toBe(true);
      return inv.slots.find((s) => s?.key === key)!;
    };
    p.player!.level = 16;
    expect(makeOne('iron_sword').gear!.level).toBe(16);
    expect(makeOne('copper_sword').gear!.level).toBe(TIER_MAX_LEVEL[1]);
  });

  it('drops what does not fit and fails cleanly without the inputs', () => {
    const rig = setup();
    const { game, api, p, inv } = rig;
    expect(api.craft(p, 'no_such_recipe')).toBe(false);
    api.giveKey(p, 'oak_log', 1);
    for (let i = 1; i < inv.slots.length; i++) inv.slots[i] = { key: 'stone', count: 99 };
    inv.slots[0]!.count = 2;
    expect(api.craft(p, 'planks_oak')).toBe(true);
    expect(inv.slots[0]).toEqual({ key: 'oak_log', count: 1 });
    expect(dropCount(game, 'planks_oak')).toBe(4);
  });

  it('lists the recipes of each station in catalogue order', () => {
    const { api } = setup();
    let total = 0;
    for (const station of ['hand', 'workbench', 'forge', 'anvil', 'alchemy', 'cooking', 'loom']) {
      const list = api.recipesFor(station);
      expect(list.length, station).toBeGreaterThan(0);
      expect(list.every((r) => r.station === station)).toBe(true);
      expect(list).toEqual(recipes.all().filter((r) => r.station === station));
      total += list.length;
    }
    expect(total).toBe(recipes.size);
    expect(api.recipesFor('nowhere')).toEqual([]);
  });
});

describe('save and load', () => {
  it('restores inventories, equipment, drops, quick bindings and item effects', () => {
    const rig = setup('vanguard', false);
    const { game, api, p, inv } = rig;
    expect(inv.equipment.mainhand!.key).toBe('worn_sword');
    expect(inv.equipment.offhand!.key).toBe('worn_shield');
    api.equip(p, giveGear(rig, 'worn_plate_chest', 2, 'rare'));
    api.giveKey(p, 'iron_ingot', 12);
    api.giveKey(p, 'recall_scroll', 1);
    api.setQuick(p, 3, slotOf(inv, 'recall_scroll'));
    inv.gold = 321;
    api.use(p, slotOf(inv, 'travel_ration'));
    p.vitals!.hp = 30;
    api.use(p, slotOf(inv, 'minor_health_potion'));
    const loot = api.createGear('iron_axe', 15, 'epic', 4);
    api.spawnDrop({ x: 12.5, y: FLOOR + 0.5, z: 3.5 }, loot);
    api.spawnDrop({ x: 14.5, y: FLOOR + 0.5, z: 3.5 }, { key: 'sunleaf', count: 4 });
    const bush = placeBlock(game, 5, 5, B.BERRY_BUSH);
    interact(game, p, bush.x, bush.y, bush.z, 'harvest');
    seconds(game, 1);

    const power = getStat(p, 'power');
    const maxHp = getStat(p, 'maxHp');
    const data = game.save();
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);

    // The saved modifiers and held items are derived state: wipe them to prove loading rebuilds them.
    const saved = data.entities.find((e) => e.id === data.playerId)!;
    for (const source of Object.keys(saved.stats!.mods)) if (source.startsWith('gear:')) delete saved.stats!.mods[source];
    saved.visual!.heldMain = saved.visual!.heldOff = null;

    const next = createArena(21);
    next.load(data);
    const q = next.player!;
    expect(q.inventory!.slots).toEqual(inv.slots);
    expect(q.inventory!.equipment).toEqual(inv.equipment);
    expect(q.inventory!.quick).toEqual(inv.quick);
    expect(q.inventory!.gold).toBe(321);
    expect(q.inventory!.effects).toEqual(inv.effects);
    expect(q.stats!.mods['gear:mainhand']).toEqual(next.items.gearMods(inv.equipment.mainhand!));
    expect(q.stats!.mods['gear:chest']).toEqual(next.items.gearMods(inv.equipment.chest!));
    expect(q.stats!.mods.food).toEqual(p.stats!.mods.food);
    expect(getStat(q, 'power')).toBeCloseTo(power, 5);
    expect(getStat(q, 'maxHp')).toBe(maxHp);
    expect(q.visual!.heldMain).toBe('worn_sword');
    expect(q.visual!.heldOff).toBe('worn_shield');
    expect(q.combat!.cooldowns['item:minor_health_potion']).toBeGreaterThan(0);

    const restored = drops(next);
    expect(restored).toHaveLength(2);
    expect(restored.find((d) => d.def === 'iron_axe')!.drop!.stack).toEqual(loot);
    expect(restored.find((d) => d.def === 'sunleaf')!.drop!.stack).toEqual({ key: 'sunleaf', count: 4 });

    // The game carries on: cooldowns run out, the drop can be picked up, the bush is still bare.
    placeBlock(next, 5, 5, B.BERRY_BUSH);
    const berries = next.items.count(q, 'berries');
    interact(next, q, 5, FLOOR, 5, 'harvest');
    expect(next.items.count(q, 'berries')).toBe(berries);
    next.physics.teleport(q, { x: 13.5, y: FLOOR, z: 3.5 });
    seconds(next, 13);
    expect(q.combat!.cooldowns['item:minor_health_potion']).toBeUndefined();
    expect(next.items.count(q, 'sunleaf')).toBe(4);
    expect(next.items.count(q, 'iron_axe')).toBe(1);
    expect(drops(next)).toHaveLength(0);
  });
});
