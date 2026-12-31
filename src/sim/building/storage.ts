import { canStackWith, maxStack } from '../items/inventory';
import type { ItemStack } from '../items/types';

/** Slot arithmetic shared by both sides of a chest window. */

export type Slots = Array<ItemStack | null>;

/** Put as much of `stack` as fits into `slots`, topping up stacks before using empty slots. Returns what is left over. */
export function stow(slots: Slots, stack: ItemStack): number {
  const cap = maxStack(stack);
  let left = stack.count;
  if (cap > 1) {
    for (const s of slots) {
      if (left <= 0) return 0;
      if (!s || s.count >= cap || !canStackWith(s, stack)) continue;
      const moved = Math.min(cap - s.count, left);
      s.count += moved;
      left -= moved;
    }
  }
  for (let i = 0; i < slots.length && left > 0; i++) {
    if (slots[i]) continue;
    const moved = Math.min(cap, left);
    slots[i] = stack.gear ? stack : { key: stack.key, count: moved };
    left -= moved;
  }
  return left;
}

/** Drop the stack in one slot onto another: merge when they stack, otherwise swap. False when nothing changed. */
export function moveOnto(from: Slots, i: number, to: Slots, j: number): boolean {
  const a = from[i];
  if (!a || (from === to && i === j) || j < 0 || j >= to.length) return false;
  const b = to[j];
  if (b && canStackWith(a, b)) {
    const moved = Math.min(maxStack(b) - b.count, a.count);
    if (moved > 0) {
      b.count += moved;
      a.count -= moved;
      if (a.count <= 0) from[i] = null;
      return true;
    }
  }
  from[i] = b ?? null;
  to[j] = a;
  return true;
}
