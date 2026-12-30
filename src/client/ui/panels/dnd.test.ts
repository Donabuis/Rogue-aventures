import { describe, expect, it } from 'vitest';
import type { EquipSlot, ItemStack, Rarity } from '../../../sim/items/types';
import { type DragView, needsDropConfirm, primaryAction, resolveDrop } from './dnd';

const gearStack = (key: string, rarity: Rarity = 'common'): ItemStack => ({ key, count: 1, gear: { level: 1, rarity, affixes: [], seed: 1, upgrade: 0 } });
const SLOTS: Record<string, EquipSlot> = { sword: 'mainhand', axe: 'mainhand', helm: 'head', robe: 'chest' };

function makeView(opts: { bag?: Array<ItemStack | null>; worn?: Partial<Record<EquipSlot, ItemStack>>; quick?: Array<number | null>; blocked?: string[] } = {}): DragView {
  const bag = opts.bag ?? [];
  return {
    bag: (i) => bag[i] ?? null,
    equipped: (slot) => opts.worn?.[slot] ?? null,
    quick: (i) => opts.quick?.[i] ?? null,
    slotOf: (stack) => (stack.gear ? SLOTS[stack.key] ?? null : null),
    usable: (stack) => stack.key === 'potion',
    rarityOf: (stack) => stack.gear?.rarity ?? 'common',
    blocker: (stack) => (opts.blocked?.includes(stack.key) ? 'Your class cannot wear this.' : null),
  };
}

describe('resolveDrop from the pack', () => {
  const view = makeView({ bag: [gearStack('sword'), { key: 'potion', count: 3 }, { key: 'log', count: 5 }, gearStack('robe'), null], quick: [1, null], blocked: ['robe'] });

  it('moves between pack slots and ignores a drop on itself or on nothing', () => {
    expect(resolveDrop({ kind: 'bag', index: 2 }, { kind: 'bag', index: 4 }, view)).toEqual({ type: 'move', from: 2, to: 4 });
    expect(resolveDrop({ kind: 'bag', index: 2 }, { kind: 'bag', index: 2 }, view)).toEqual({ type: 'none' });
    expect(resolveDrop({ kind: 'bag', index: 2 }, { kind: 'none' }, view)).toEqual({ type: 'none' });
    expect(resolveDrop({ kind: 'bag', index: 4 }, { kind: 'bag', index: 0 }, view)).toEqual({ type: 'none' });
  });

  it('equips gear on its own slot only', () => {
    expect(resolveDrop({ kind: 'bag', index: 0 }, { kind: 'equip', slot: 'mainhand' }, view)).toEqual({ type: 'equip', index: 0 });
    expect(resolveDrop({ kind: 'bag', index: 0 }, { kind: 'equip', slot: 'head' }, view)).toMatchObject({ type: 'reject' });
    expect(resolveDrop({ kind: 'bag', index: 2 }, { kind: 'equip', slot: 'head' }, view)).toEqual({ type: 'reject', reason: 'That cannot be equipped.' });
    expect(resolveDrop({ kind: 'bag', index: 3 }, { kind: 'equip', slot: 'chest' }, view)).toEqual({ type: 'reject', reason: 'Your class cannot wear this.' });
  });

  it('binds usable items to quick slots', () => {
    expect(resolveDrop({ kind: 'bag', index: 1 }, { kind: 'quick', index: 1 }, view)).toEqual({ type: 'bindQuick', quick: 1, index: 1 });
    expect(resolveDrop({ kind: 'bag', index: 1 }, { kind: 'quick', index: 0 }, view)).toEqual({ type: 'none' });
    expect(resolveDrop({ kind: 'bag', index: 2 }, { kind: 'quick', index: 1 }, view)).toMatchObject({ type: 'reject' });
  });

  it('drops outside the window, asking first for rare or better gear', () => {
    const rich = makeView({ bag: [gearStack('sword', 'rare'), gearStack('axe', 'uncommon'), { key: 'log', count: 5 }] });
    expect(resolveDrop({ kind: 'bag', index: 0 }, { kind: 'outside' }, rich)).toEqual({ type: 'drop', index: 0, confirm: true });
    expect(resolveDrop({ kind: 'bag', index: 1 }, { kind: 'outside' }, rich)).toEqual({ type: 'drop', index: 1, confirm: false });
    expect(resolveDrop({ kind: 'bag', index: 2 }, { kind: 'outside' }, rich)).toEqual({ type: 'drop', index: 2, confirm: false });
    expect(needsDropConfirm(gearStack('sword', 'mythic'), 'mythic')).toBe(true);
    expect(needsDropConfirm({ key: 'gem', count: 1 }, 'legendary')).toBe(false);
  });
});

describe('resolveDrop from equipment and quick slots', () => {
  const view = makeView({ bag: [null, gearStack('axe'), { key: 'log', count: 2 }, gearStack('helm')], worn: { mainhand: gearStack('sword', 'epic') }, quick: [2, 5] });

  it('unequips into a free slot, swaps with fitting gear, and falls back to any free slot', () => {
    expect(resolveDrop({ kind: 'equip', slot: 'mainhand' }, { kind: 'bag', index: 0 }, view)).toEqual({ type: 'unequip', slot: 'mainhand', to: 0 });
    expect(resolveDrop({ kind: 'equip', slot: 'mainhand' }, { kind: 'bag', index: 1 }, view)).toEqual({ type: 'equip', index: 1 });
    expect(resolveDrop({ kind: 'equip', slot: 'mainhand' }, { kind: 'bag', index: 2 }, view)).toEqual({ type: 'unequip', slot: 'mainhand', to: null });
    expect(resolveDrop({ kind: 'equip', slot: 'mainhand' }, { kind: 'bag', index: 3 }, view)).toEqual({ type: 'unequip', slot: 'mainhand', to: null });
  });

  it('drops worn gear with a confirmation and rejects nonsense targets', () => {
    expect(resolveDrop({ kind: 'equip', slot: 'mainhand' }, { kind: 'outside' }, view)).toEqual({ type: 'dropEquipped', slot: 'mainhand', confirm: true });
    expect(resolveDrop({ kind: 'equip', slot: 'mainhand' }, { kind: 'equip', slot: 'head' }, view)).toMatchObject({ type: 'reject' });
    expect(resolveDrop({ kind: 'equip', slot: 'mainhand' }, { kind: 'quick', index: 0 }, view)).toMatchObject({ type: 'reject' });
    expect(resolveDrop({ kind: 'equip', slot: 'head' }, { kind: 'bag', index: 0 }, view)).toEqual({ type: 'none' });
  });

  it('swaps or clears quick bindings', () => {
    expect(resolveDrop({ kind: 'quick', index: 0 }, { kind: 'quick', index: 1 }, view)).toEqual({ type: 'swapQuick', a: 0, b: 1 });
    expect(resolveDrop({ kind: 'quick', index: 0 }, { kind: 'quick', index: 0 }, view)).toEqual({ type: 'none' });
    expect(resolveDrop({ kind: 'quick', index: 0 }, { kind: 'outside' }, view)).toEqual({ type: 'clearQuick', quick: 0 });
    expect(resolveDrop({ kind: 'quick', index: 0 }, { kind: 'bag', index: 3 }, view)).toEqual({ type: 'clearQuick', quick: 0 });
    expect(resolveDrop({ kind: 'quick', index: 3 }, { kind: 'outside' }, view)).toEqual({ type: 'none' });
  });
});

describe('primaryAction', () => {
  const view = makeView({ bag: [gearStack('sword'), { key: 'potion', count: 1 }, { key: 'log', count: 1 }, gearStack('robe')], worn: { head: gearStack('helm') }, quick: [1], blocked: ['robe'] });

  it('equips gear, uses consumables and leaves the rest alone', () => {
    expect(primaryAction({ kind: 'bag', index: 0 }, view)).toEqual({ type: 'equip', index: 0 });
    expect(primaryAction({ kind: 'bag', index: 1 }, view)).toEqual({ type: 'use', index: 1 });
    expect(primaryAction({ kind: 'bag', index: 2 }, view)).toEqual({ type: 'none' });
    expect(primaryAction({ kind: 'bag', index: 3 }, view)).toEqual({ type: 'reject', reason: 'Your class cannot wear this.' });
  });

  it('unequips worn gear and clears quick bindings', () => {
    expect(primaryAction({ kind: 'equip', slot: 'head' }, view)).toEqual({ type: 'unequip', slot: 'head', to: null });
    expect(primaryAction({ kind: 'equip', slot: 'ring' }, view)).toEqual({ type: 'none' });
    expect(primaryAction({ kind: 'quick', index: 0 }, view)).toEqual({ type: 'clearQuick', quick: 0 });
    expect(primaryAction({ kind: 'quick', index: 2 }, view)).toEqual({ type: 'none' });
  });
});
