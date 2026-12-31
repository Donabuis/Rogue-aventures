/** Chest window: the chest beside the player's pack. Click a stack to move it across, or drag it to a slot of choice. */
import type { Entity } from '../../../../core/entity';
import type { Game } from '../../../../core/game';
import { items as itemDefs } from '../../../../content';
import { CHEST_SLOTS, type StorageSlot } from '../../../../sim/building/types';
import { INVENTORY_SIZE, type ItemStack } from '../../../../sim/items/types';
import type { Client } from '../../../app';
import { h, icon, textBinding } from '../../dom';
import { attachTooltip, hideTooltip } from '../../tooltip';
import type { PanelContext, PanelDef } from '../../types';
import { emptyNote, smallButton } from '../common';
import { type ItemCell, createItemCell, itemInfoNode, playerItemInfo } from '../item-view';

const DRAG_START_PX = 6;
/** Seconds between checks that the chest is still there and in reach. */
const CHECK_EVERY = 0.25;

export interface BlockData {
  x: number;
  y: number;
  z: number;
}

/** Block position handed to a window through its data, or null when it was opened without one. */
export function blockData(data: Record<string, unknown> | undefined): BlockData | null {
  const { x, y, z } = (data ?? {}) as Partial<BlockData>;
  return typeof x === 'number' && typeof y === 'number' && typeof z === 'number' ? { x, y, z } : null;
}

/** The player is alive and still close enough to the block a window belongs to. */
export function inReach(p: Entity, at: BlockData, range = 7): boolean {
  return (p.vitals?.hp ?? 1) > 0 && Math.hypot(at.x + 0.5 - p.pos.x, at.y + 0.5 - p.pos.y - 1, at.z + 0.5 - p.pos.z) <= range;
}

function parseSlot(el: Element | null | undefined): StorageSlot | null {
  const id = el?.closest<HTMLElement>('[data-store]')?.dataset.store;
  if (!id) return null;
  const [side, index] = id.split(':');
  return side === 'chest' || side === 'pack' ? { side, index: Number(index) } : null;
}

export function chestPanel(client: Client): PanelDef {
  let subs: Array<() => void> = [];
  let refresh: (() => void) | null = null;
  let cancelDrag: (() => void) | null = null;
  let dirty = false;
  let timer = 0;

  function cleanup(): void {
    for (const off of subs) off();
    subs = [];
    cancelDrag?.();
    cancelDrag = null;
    refresh = null;
  }

  function build(container: HTMLElement, game: Game, p: Entity, at: BlockData): void {
    const { x, y, z } = at;
    const stackAt = (s: StorageSlot): ItemStack | null =>
      (s.side === 'chest' ? game.building.container(x, y, z)?.[s.index] : p.inventory?.slots[s.index]) ?? null;
    let drag: { from: StorageSlot; pointerId: number; x: number; y: number; ghost: HTMLElement | null } | null = null;
    let hover: Element | null = null;

    function grid(side: StorageSlot['side'], count: number): { el: HTMLElement; cells: ItemCell[] } {
      const cells: ItemCell[] = [];
      const el = h('div', `ra-chest-grid ra-chest-${side}`);
      for (let index = 0; index < count; index++) {
        const cell = createItemCell();
        const slot: StorageSlot = { side, index };
        cell.el.dataset.store = `${side}:${index}`;
        cell.el.tabIndex = 0;
        attachTooltip(cell.el, () => {
          const stack = drag?.ghost ? null : stackAt(slot);
          return stack ? itemInfoNode(playerItemInfo(game, p, stack)) : null;
        });
        cells.push(cell);
        el.append(cell.el);
      }
      return { el, cells };
    }
    const chest = grid('chest', CHEST_SLOTS);
    const pack = grid('pack', INVENTORY_SIZE);
    const chestCount = h('span', 'ra-chest-count');
    const packCount = h('span', 'ra-chest-count');
    const setChestCount = textBinding(chestCount);
    const setPackCount = textBinding(packCount);

    function draw(): void {
      const slots = game.building.container(x, y, z);
      const bag = p.inventory?.slots;
      if (!slots || !bag) return;
      let used = 0;
      for (let i = 0; i < chest.cells.length; i++) {
        if (slots[i]) used++;
        chest.cells[i]?.set(slots[i]);
      }
      setChestCount(`${used} / ${CHEST_SLOTS}`);
      used = 0;
      for (let i = 0; i < pack.cells.length; i++) {
        const stack = bag[i];
        if (stack) used++;
        const quick = stack ? p.inventory?.quick.indexOf(i) ?? -1 : -1;
        pack.cells[i]?.set(stack, false, quick >= 0 ? `Q${quick + 1}` : '');
      }
      setPackCount(`${used} / ${bag.length}`);
    }

    function move(from: StorageSlot, to: StorageSlot | null): boolean {
      return game.building.moveStored(p, x, y, z, from, to);
    }
    function moveOne(from: StorageSlot, to: StorageSlot | null): void {
      if (!stackAt(from)) return;
      hideTooltip();
      const moved = move(from, to);
      client.audio.play(moved ? 'ui_click' : 'ui_error');
      if (!moved && !to) client.ui.toast(from.side === 'pack' ? 'The chest is full.' : 'Your pack is full.', 'warn');
      draw();
    }
    function moveMany(side: StorageSlot['side'], count: number, wanted: (stack: ItemStack) => boolean): void {
      let moved = false;
      for (let index = 0; index < count; index++) {
        const stack = stackAt({ side, index });
        if (stack && wanted(stack)) moved = move({ side, index }, null) || moved;
      }
      client.audio.play(moved ? 'ui_equip' : 'ui_error');
      draw();
    }

    function setHover(el: Element | null): void {
      if (el === hover) return;
      hover?.classList.remove('ra-drop-hover');
      hover = el;
      hover?.classList.add('ra-drop-hover');
    }
    const cellUnder = (ev: PointerEvent): Element | null => document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-store]') ?? null;

    function endDrag(): void {
      drag?.ghost?.remove();
      drag = null;
      setHover(null);
      container.classList.remove('ra-dragging');
      for (const el of container.querySelectorAll('.ra-drag-origin')) el.classList.remove('ra-drag-origin');
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', endDrag);
    }
    function onMove(ev: PointerEvent): void {
      if (!drag || ev.pointerId !== drag.pointerId) return;
      if (!drag.ghost) {
        const stack = stackAt(drag.from);
        // A finger scrolls the window; tapping is its way of moving things.
        if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < DRAG_START_PX) return;
        if (!stack || ev.pointerType === 'touch') return endDrag();
        hideTooltip();
        const def = itemDefs.find(stack.key);
        drag.ghost = h('div', 'ra-drag-ghost', icon(def?.icon ?? 'cube', def?.color ?? 0xf0e4c8, 44));
        container.closest('.ra-ui')?.append(drag.ghost);
        container.classList.add('ra-dragging');
        container.querySelector(`[data-store="${drag.from.side}:${drag.from.index}"]`)?.classList.add('ra-drag-origin');
      }
      drag.ghost.style.transform = `translate(${Math.round(ev.clientX)}px, ${Math.round(ev.clientY)}px)`;
      setHover(cellUnder(ev));
    }
    function onUp(ev: PointerEvent): void {
      if (!drag || ev.pointerId !== drag.pointerId) return;
      const { from, ghost } = drag;
      const to = parseSlot(cellUnder(ev));
      endDrag();
      if (!ghost) moveOne(from, null);
      else if (to && (to.side !== from.side || to.index !== from.index)) moveOne(from, to);
    }
    container.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || drag) return;
      const from = parseSlot(ev.target as Element);
      if (!from || !stackAt(from)) return;
      drag = { from, pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY, ghost: null };
      addEventListener('pointermove', onMove);
      addEventListener('pointerup', onUp);
      addEventListener('pointercancel', endDrag);
    });
    container.addEventListener('contextmenu', (ev) => ev.preventDefault());
    container.addEventListener('keydown', (ev) => {
      const from = parseSlot(ev.target as Element);
      if (!from || (ev.code !== 'Enter' && ev.code !== 'Space')) return;
      ev.preventDefault();
      moveOne(from, null);
    });
    cancelDrag = endDrag;

    const takeAll = smallButton('Take all', () => moveMany('chest', CHEST_SLOTS, () => true), { title: 'Move everything into your pack' });
    takeAll.dataset.act = 'take-all';
    const storeSame = smallButton('Store matching', () => {
      const kinds = new Set((game.building.container(x, y, z) ?? []).map((s) => s?.key));
      moveMany('pack', INVENTORY_SIZE, (s) => !s.gear && kinds.has(s.key));
    }, { title: 'Move everything this chest already holds some of' });
    storeSame.dataset.act = 'store-same';
    container.append(
      h('div', 'ra-chest',
        h('section', 'ra-chest-side', h('div', 'ra-chest-head', h('h3', 'ra-heading', 'Chest'), chestCount, takeAll), chest.el,
          h('p', 'ra-note', 'Click a stack to move it across, or drag it to the slot you want. What a chest holds spills out when you break it.')),
        h('section', 'ra-chest-side', h('div', 'ra-chest-head', h('h3', 'ra-heading', 'Your pack'), packCount, storeSame), pack.el)),
    );
    refresh = draw;
    draw();
  }

  return {
    id: 'chest',
    title: 'Chest',
    icon: 'treasure',
    blocking: true,
    width: 'wide',
    render(container: HTMLElement, ctx: PanelContext): void {
      cleanup();
      const { game } = ctx;
      const p = game?.player;
      const at = blockData(ctx.data);
      if (!game || !p || !at || !game.building.container(at.x, at.y, at.z)) {
        container.append(emptyNote('There is no chest here.'));
        return;
      }
      const mark = (): void => {
        dirty = true;
      };
      subs = [game.events.on('inventory:changed', mark), game.events.on('build:stored', mark)];
      dirty = false;
      timer = 0;
      build(container, game, p, at);
    },
    update(dt: number, ctx: PanelContext): void {
      timer += dt;
      if (timer >= CHECK_EVERY) {
        timer = 0;
        const p = ctx.game?.player;
        const at = blockData(ctx.data);
        if (!p || !at || !inReach(p, at) || !ctx.game?.building.container(at.x, at.y, at.z)) return ctx.close();
      }
      if (!dirty) return;
      dirty = false;
      refresh?.();
    },
    onClose: cleanup,
  };
}
