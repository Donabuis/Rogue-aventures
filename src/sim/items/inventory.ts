import { items } from '../../content';
import type { InventoryComponent, ItemStack } from './types';

/** Slot arithmetic on an InventoryComponent. No events, no entities: the items system wraps these. */

export const maxStack = (stack: ItemStack): number => (stack.gear ? 1 : Math.max(1, items.find(stack.key)?.stack ?? 1));

export const canStackWith = (a: ItemStack, b: ItemStack): boolean => a.key === b.key && !a.gear && !b.gear;

/** How many of `stack` would not fit. Does not change the inventory. */
export function overflow(inv: InventoryComponent, stack: ItemStack): number {
  const cap = maxStack(stack);
  let left = stack.count;
  for (let i = 0; i < inv.slots.length && left > 0; i++) {
    const s = inv.slots[i];
    if (!s) left -= cap;
    else if (cap > 1 && canStackWith(s, stack)) left -= cap - s.count;
  }
  return Math.max(0, left);
}

/**
 * Add a stack: top up existing stacks first, then fill empty slots. Returns how many did not fit.
 * `onNewSlot` is told about every slot that went from empty to holding the item.
 */
export function addStack(inv: InventoryComponent, stack: ItemStack, onNewSlot?: (index: number) => void): number {
  const cap = maxStack(stack);
  let left = stack.count;
  if (cap > 1) {
    for (let i = 0; i < inv.slots.length && left > 0; i++) {
      const s = inv.slots[i];
      if (!s || !canStackWith(s, stack) || s.count >= cap) continue;
      const moved = Math.min(cap - s.count, left);
      s.count += moved;
      left -= moved;
    }
  }
  for (let i = 0; i < inv.slots.length && left > 0; i++) {
    if (inv.slots[i]) continue;
    const moved = Math.min(cap, left);
    inv.slots[i] = stack.gear ? { key: stack.key, count: 1, gear: stack.gear } : { key: stack.key, count: moved };
    left -= moved;
    onNewSlot?.(i);
  }
  return left;
}

export function countItem(inv: InventoryComponent, key: string): number {
  let n = 0;
  for (const s of inv.slots) if (s && s.key === key) n += s.count;
  return n;
}

/** Remove `count` of an item, emptying later slots first so the first stack (often quick-bound) lasts longest. */
export function removeItem(inv: InventoryComponent, key: string, count: number): boolean {
  if (count <= 0) return true;
  if (countItem(inv, key) < count) return false;
  let left = count;
  for (let i = inv.slots.length - 1; i >= 0 && left > 0; i--) {
    const s = inv.slots[i];
    if (!s || s.key !== key) continue;
    const taken = Math.min(s.count, left);
    s.count -= taken;
    left -= taken;
    if (s.count <= 0) inv.slots[i] = null;
  }
  return true;
}

export function firstFreeSlot(inv: InventoryComponent): number {
  for (let i = 0; i < inv.slots.length; i++) if (!inv.slots[i]) return i;
  return -1;
}

export function isEmpty(inv: InventoryComponent): boolean {
  for (const s of inv.slots) if (s) return false;
  for (const slot in inv.equipment) if (inv.equipment[slot as keyof typeof inv.equipment]) return false;
  return true;
}
