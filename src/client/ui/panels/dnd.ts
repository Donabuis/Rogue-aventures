/**
 * Inventory drag-and-drop rules, free of DOM: given where a drag started and where it ended, decide what
 * should happen. The inventory window performs the returned action through the items API.
 */
import { type EquipSlot, type ItemStack, RARITIES, type Rarity } from '../../../sim/items/types';

export type DragSource =
  | { kind: 'bag'; index: number }
  | { kind: 'equip'; slot: EquipSlot }
  | { kind: 'quick'; index: number };

export type DropTarget =
  | { kind: 'bag'; index: number }
  | { kind: 'equip'; slot: EquipSlot }
  | { kind: 'quick'; index: number }
  /** Released outside the window: throw it on the ground. */
  | { kind: 'outside' }
  /** Released on the window but on no slot. */
  | { kind: 'none' };

export type DropAction =
  | { type: 'none' }
  | { type: 'reject'; reason: string }
  | { type: 'move'; from: number; to: number }
  | { type: 'equip'; index: number }
  /** Take off the item; `to` is the bag slot it should end up in when that slot is free. */
  | { type: 'unequip'; slot: EquipSlot; to: number | null }
  | { type: 'bindQuick'; quick: number; index: number }
  | { type: 'clearQuick'; quick: number }
  | { type: 'swapQuick'; a: number; b: number }
  | { type: 'drop'; index: number; confirm: boolean }
  | { type: 'dropEquipped'; slot: EquipSlot; confirm: boolean };

/** What the rules need to know about the inventory. */
export interface DragView {
  bag(index: number): ItemStack | null;
  equipped(slot: EquipSlot): ItemStack | null;
  /** Bag index a quick slot points at, or null. */
  quick(index: number): number | null;
  /** Equipment slot an item goes into, or null when it is not gear. */
  slotOf(stack: ItemStack): EquipSlot | null;
  usable(stack: ItemStack): boolean;
  rarityOf(stack: ItemStack): Rarity;
  /** Why the character cannot equip the stack, or null. */
  blocker(stack: ItemStack): string | null;
}

const RARE = RARITIES.indexOf('rare');

/** Throwing away rare or better gear asks first. */
export function needsDropConfirm(stack: ItemStack, rarity: Rarity): boolean {
  return !!stack.gear && RARITIES.indexOf(rarity) >= RARE;
}

const NONE: DropAction = { type: 'none' };

export function resolveDrop(source: DragSource, target: DropTarget, view: DragView): DropAction {
  if (target.kind === 'none') return NONE;

  if (source.kind === 'quick') {
    const bound = view.quick(source.index);
    if (bound === null) return NONE;
    if (target.kind === 'quick') return target.index === source.index ? NONE : { type: 'swapQuick', a: source.index, b: target.index };
    // Dragging a binding anywhere else removes it; the item itself stays in the pack.
    return { type: 'clearQuick', quick: source.index };
  }

  if (source.kind === 'bag') {
    const stack = view.bag(source.index);
    if (!stack) return NONE;
    switch (target.kind) {
      case 'bag':
        return target.index === source.index ? NONE : { type: 'move', from: source.index, to: target.index };
      case 'equip': {
        const slot = view.slotOf(stack);
        if (!slot) return { type: 'reject', reason: 'That cannot be equipped.' };
        const reason = view.blocker(stack);
        if (reason) return { type: 'reject', reason };
        if (slot !== target.slot) return { type: 'reject', reason: 'That belongs in a different slot.' };
        return { type: 'equip', index: source.index };
      }
      case 'quick':
        if (!view.usable(stack)) return { type: 'reject', reason: 'Only items you can use fit a quick slot.' };
        return view.quick(target.index) === source.index ? NONE : { type: 'bindQuick', quick: target.index, index: source.index };
      case 'outside':
        return { type: 'drop', index: source.index, confirm: needsDropConfirm(stack, view.rarityOf(stack)) };
    }
  }

  const worn = view.equipped(source.slot);
  if (!worn) return NONE;
  switch (target.kind) {
    case 'bag': {
      const there = view.bag(target.index);
      if (!there) return { type: 'unequip', slot: source.slot, to: target.index };
      // Dropping worn gear onto a fitting piece in the pack swaps the two.
      if (view.slotOf(there) === source.slot && view.blocker(there) === null) return { type: 'equip', index: target.index };
      return { type: 'unequip', slot: source.slot, to: null };
    }
    case 'equip':
      return target.slot === source.slot ? NONE : { type: 'reject', reason: 'That belongs in a different slot.' };
    case 'quick':
      return { type: 'reject', reason: 'Only items you can use fit a quick slot.' };
    case 'outside':
      return { type: 'dropEquipped', slot: source.slot, confirm: needsDropConfirm(worn, view.rarityOf(worn)) };
  }
}

/** What double-clicking (or the context action on) a slot does. */
export function primaryAction(source: DragSource, view: DragView): DropAction | { type: 'use'; index: number } {
  if (source.kind === 'equip') return view.equipped(source.slot) ? { type: 'unequip', slot: source.slot, to: null } : NONE;
  if (source.kind === 'quick') return view.quick(source.index) === null ? NONE : { type: 'clearQuick', quick: source.index };
  const stack = view.bag(source.index);
  if (!stack) return NONE;
  if (view.slotOf(stack)) {
    const reason = view.blocker(stack);
    return reason ? { type: 'reject', reason } : { type: 'equip', index: source.index };
  }
  return view.usable(stack) ? { type: 'use', index: source.index } : NONE;
}
