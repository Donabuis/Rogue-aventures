/**
 * Inventory window: the pack grid, the equipment slots around a character summary, quick slots, the stats sheet
 * and a detail pane with actions for the selected item (the touch path for everything a mouse does by dragging,
 * double-clicking or right-clicking). It redraws when the inventory or the equipment changed, never per frame.
 */
import type { Entity } from '../../../core/entity';
import type { Game } from '../../../core/game';
import { classes, items as itemDefs } from '../../../content';
import { EQUIP_SLOTS, type EquipSlot, INVENTORY_SIZE, type InventoryComponent, type ItemStack } from '../../../sim/items/types';
import type { PlayerComponent } from '../../../sim/progression/types';
import type { UiContext } from '../context';
import { h, icon, setIcon, textBinding } from '../dom';
import { cssColor, formatNumber, keyLabel, titleCase } from '../format';
import { attachTooltip, hideTooltip, tooltipBody } from '../tooltip';
import type { PanelContext, PanelDef } from '../types';
import { confirmDialog, emptyNote, smallButton } from './common';
import { type DragSource, type DragView, type DropAction, type DropTarget, primaryAction, resolveDrop } from './dnd';
import { SLOT_LABELS } from './item-info';
import { type ItemCell, createItemCell, itemInfoNode, playerItemInfo } from './item-view';
import { buildStatSheet } from './stat-sheet';

const QUICK_ACTIONS = ['quick1', 'quick2', 'quick3', 'quick4'];
const LEFT_SLOTS: EquipSlot[] = ['head', 'chest', 'legs', 'feet'];
const RIGHT_SLOTS: EquipSlot[] = ['mainhand', 'offhand', 'ring', 'amulet'];
const DRAG_START_PX = 6;
const TOUCH_SLOP_PX = 10;
const LONG_PRESS_MS = 320;

const sourceId = (s: DragSource): string => (s.kind === 'equip' ? `equip:${s.slot}` : `${s.kind}:${s.index}`);

function parseSource(id: string | undefined): DragSource | null {
  if (!id) return null;
  const [kind, value] = id.split(':');
  if (kind === 'bag' || kind === 'quick') return { kind, index: Number(value) };
  if (kind === 'equip' && EQUIP_SLOTS.includes(value as EquipSlot)) return { kind, slot: value as EquipSlot };
  return null;
}

const firstFree = (slots: Array<ItemStack | null>): number => slots.findIndex((s) => !s);

interface Pending {
  source: DragSource;
  pointerId: number;
  touch: boolean;
  x: number;
  y: number;
  timer: number;
  dragging: boolean;
}

export function inventoryPanel(ui: UiContext): PanelDef {
  let subs: Array<() => void> = [];
  let dirty = false;
  let refresh: (() => void) | null = null;
  let cancelDrag: (() => void) | null = null;

  function cleanup(): void {
    for (const off of subs) off();
    subs = [];
    cancelDrag?.();
    cancelDrag = null;
    refresh = null;
  }

  function build(container: HTMLElement, game: Game, player: Entity): void {
    if (!player.inventory || !player.player) {
      container.append(emptyNote('There is nothing to carry yet.'));
      return;
    }
    const inv: InventoryComponent = player.inventory;
    const pc: PlayerComponent = player.player;
    const itemsApi = game.items;
    let selected: DragSource | null = null;

    const stackAt = (s: DragSource): ItemStack | null => {
      if (s.kind === 'bag') return inv.slots[s.index] ?? null;
      if (s.kind === 'equip') return inv.equipment[s.slot] ?? null;
      const at = inv.quick[s.index];
      return at != null ? inv.slots[at] ?? null : null;
    };
    const view: DragView = {
      bag: (index) => inv.slots[index] ?? null,
      equipped: (slot) => inv.equipment[slot] ?? null,
      quick: (index) => inv.quick[index] ?? null,
      slotOf: (stack) => (stack.gear ? itemDefs.find(stack.key)?.slot ?? null : null),
      usable: (stack) => !!itemDefs.find(stack.key)?.use,
      rarityOf: (stack) => itemsApi.rarityOf(stack),
      blocker: (stack) => itemsApi.equipBlocker(player, stack),
    };

    let pending: Pending | null = null;

    // --- cells -----------------------------------------------------------------------------------
    const cellEls = new Map<string, HTMLElement>();
    function slotCell(source: DragSource, className: string, emptyIcon?: string): ItemCell {
      const cell = createItemCell(className, emptyIcon);
      const id = sourceId(source);
      cell.el.dataset.slot = id;
      cell.el.tabIndex = 0;
      cellEls.set(id, cell.el);
      attachTooltip(cell.el, () => {
        if (pending?.dragging) return null;
        const stack = stackAt(source);
        if (stack) return itemInfoNode(playerItemInfo(game, player, stack, source.kind !== 'equip'));
        if (source.kind === 'equip') return tooltipBody(SLOT_LABELS[source.slot], 'Nothing equipped.');
        if (source.kind === 'quick') return tooltipBody(`Quick slot ${source.index + 1}`, 'Drag a potion, a meal or another usable item here.');
        return null;
      });
      return cell;
    }

    const bagCells: ItemCell[] = [];
    const grid = h('div', 'ra-inv-grid');
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      const cell = slotCell({ kind: 'bag', index: i }, 'ra-inv-slot');
      bagCells.push(cell);
      grid.append(cell.el);
    }

    const equipCells = new Map<EquipSlot, ItemCell>();
    const equipColumn = (slots: EquipSlot[]): HTMLElement => {
      const col = h('div', 'ra-inv-equipcol');
      for (const slot of slots) {
        const cell = slotCell({ kind: 'equip', slot }, 'ra-inv-equip', slot);
        cell.el.setAttribute('aria-label', SLOT_LABELS[slot]);
        equipCells.set(slot, cell);
        col.append(h('div', 'ra-inv-equipslot', cell.el, h('span', 'ra-inv-equipname', SLOT_LABELS[slot])));
      }
      return col;
    };

    const quickCells: ItemCell[] = [];
    const quickKeys: Array<(v: string) => void> = [];
    const quickRow = h('div', 'ra-inv-quickrow');
    for (let q = 0; q < inv.quick.length; q++) {
      const cell = slotCell({ kind: 'quick', index: q }, 'ra-inv-quick', 'potion');
      const key = h('span', 'ra-key');
      quickKeys.push(textBinding(key));
      quickCells.push(cell);
      quickRow.append(h('div', 'ra-inv-quickslot', cell.el, key));
    }

    // --- character summary ---------------------------------------------------------------------------
    const classIcon = h('span', 'ra-inv-classicon');
    const nameEl = h('div', 'ra-inv-name');
    const classEl = h('div', 'ra-inv-class');
    const summaryStats = h('div', 'ra-inv-keystats');
    const summary = h('div', 'ra-inv-summary', classIcon, nameEl, classEl, summaryStats);
    const setName = textBinding(nameEl);
    const setClass = textBinding(classEl);
    let summaryShown = '';

    const goldText = h('span', 'ra-inv-goldtext');
    const setGold = textBinding(goldText);
    const packText = h('span', 'ra-inv-pack');
    const setPack = textBinding(packText);
    const sort = smallButton('Sort', () => {
      ui.sfx('ui_click');
      itemsApi.sortInventory(player);
      select(null);
    }, { icon: 'check', title: 'Stack and sort the pack' });
    sort.dataset.act = 'sort';
    const bar = h('div', 'ra-inv-bar', h('span', 'ra-inv-gold', icon('coin', '#ecbb4c', 18), goldText), packText, sort);

    const sheet = h('div', 'ra-inv-sheet');
    let sheetShown = '';

    const detail = h('div', 'ra-inv-detail');
    let detailShown = '';

    // --- drawing ----------------------------------------------------------------------------------
    function drawSummary(): void {
      const final = player.stats?.final ?? {};
      const active = classes.find(pc.classKey);
      setName(pc.name);
      setClass(`Level ${pc.level} ${active?.name ?? titleCase(pc.classKey)}`);
      const sig = `${pc.classKey}|${Math.round(final.maxHp ?? 0)}|${Math.round((final.power ?? 0) * 10)}|${Math.round((final.armor ?? 0) * 10)}`;
      if (sig === summaryShown) return;
      summaryShown = sig;
      setIcon(classIcon, active?.icon ?? 'helmet', active?.color ?? 0xff8b3d, 56);
      summary.style.setProperty('--ra-class', cssColor(active?.color ?? 0xff8b3d));
      const stat = (iconId: string, color: string, label: string, value: number): HTMLElement =>
        h('div', 'ra-inv-keystat', icon(iconId, color, 16), h('span', 'ra-inv-keyvalue', formatNumber(value)), h('span', 'ra-inv-keylabel', label));
      summaryStats.replaceChildren(
        stat('heart', '#e0503f', 'Health', final.maxHp ?? 0), stat('sword', '#c5ccd8', 'Power', final.power ?? 0), stat('shield', '#7fc8ff', 'Armour', final.armor ?? 0),
      );
    }

    function drawSheet(): void {
      const groups = buildStatSheet(player.stats?.final ?? {});
      let sig = '';
      for (const g of groups) for (const r of g.rows) sig += `${r.stat}=${r.value};`;
      if (sig === sheetShown) return;
      sheetShown = sig;
      sheet.replaceChildren();
      for (const group of groups) {
        const rows = h('div', 'ra-inv-sheetrows');
        for (const r of group.rows) {
          const el = h('div', 'ra-pair ra-inv-stat', h('span', 'ra-pair-label', r.label), h('span', 'ra-pair-value', r.value));
          el.tabIndex = 0;
          el.dataset.stat = r.stat;
          attachTooltip(el, () => tooltipBody(r.label, r.help));
          rows.append(el);
        }
        sheet.append(h('h3', 'ra-heading', group.title), rows);
      }
    }

    function actionButton(label: string, act: string, run: () => void, variant?: 'primary' | 'danger'): HTMLButtonElement {
      const b = smallButton(label, run, variant ? { variant } : {});
      b.dataset.act = act;
      return b;
    }

    function drawDetail(): void {
      const stack = selected ? stackAt(selected) : null;
      const source = selected;
      const gear = stack?.gear;
      const bound = source?.kind === 'bag' ? inv.quick.indexOf(source.index) : -1;
      const slot = stack && source?.kind === 'bag' ? view.slotOf(stack) : null;
      const worn = slot ? inv.equipment[slot]?.gear : undefined;
      const sig = stack && source
        ? `${sourceId(source)}|${stack.key}|${stack.count}|${gear ? `${gear.seed}|${gear.upgrade}` : ''}|${bound}|${pc.level}|${pc.classKey}|${worn ? `${worn.seed}|${worn.upgrade}` : ''}`
        : 'none';
      if (sig === detailShown) return;
      detailShown = sig;
      if (!stack || !source) {
        detail.replaceChildren(h('p', 'ra-note', 'Select an item to see what it does. Drag items between slots, onto your equipment or onto a quick slot; drag one out of the window to drop it. Double-click or right-click to equip or use.'));
        return;
      }
      const actions = h('div', 'ra-inv-actions');
      if (source.kind === 'equip') {
        actions.append(actionButton('Unequip', 'unequip', () => perform(primaryAction(source, view)), 'primary'));
        actions.append(actionButton('Drop', 'drop', () => perform(resolveDrop(source, { kind: 'outside' }, view)), 'danger'));
      } else if (source.kind === 'quick') {
        actions.append(actionButton('Use', 'use', () => perform({ type: 'use', index: inv.quick[source.index] as number }), 'primary'));
        actions.append(actionButton('Clear slot', 'clear', () => perform({ type: 'clearQuick', quick: source.index })));
      } else {
        const def = itemDefs.find(stack.key);
        if (view.slotOf(stack)) actions.append(actionButton('Equip', 'equip', () => perform(primaryAction(source, view)), 'primary'));
        if (def?.use) {
          actions.append(actionButton('Use', 'use', () => perform({ type: 'use', index: source.index }), 'primary'));
          const quick = h('div', 'ra-inv-quickpick', h('span', 'ra-inv-quicklabel', 'Quick slot'));
          for (let q = 0; q < inv.quick.length; q++) {
            const b = h('button', `ra-segment-btn${inv.quick[q] === source.index ? ' ra-selected' : ''}`, String(q + 1));
            b.type = 'button';
            b.dataset.act = `quick${q}`;
            b.addEventListener('click', () => {
              ui.sfx('ui_click');
              perform(inv.quick[q] === source.index ? { type: 'clearQuick', quick: q } : { type: 'bindQuick', quick: q, index: source.index });
            });
            quick.append(b);
          }
          actions.append(quick);
        }
        actions.append(actionButton('Drop', 'drop', () => perform(resolveDrop(source, { kind: 'outside' }, view)), 'danger'));
      }
      detail.replaceChildren(itemInfoNode(playerItemInfo(game, player, stack, source.kind !== 'equip')), actions);
    }

    function draw(): void {
      const quickTags = new Map<number, string>();
      for (let q = 0; q < inv.quick.length; q++) {
        const at = inv.quick[q];
        const code = ui.client.input.bindingsFor(QUICK_ACTIONS[q] ?? '')[0];
        const label = code ? keyLabel(code) : String(q + 1);
        quickKeys[q]?.(label);
        if (at != null) quickTags.set(at, label);
        const stack = at != null ? inv.slots[at] : null;
        quickCells[q]?.set(stack);
      }
      let used = 0;
      for (let i = 0; i < bagCells.length; i++) {
        const stack = inv.slots[i];
        if (stack) used++;
        (bagCells[i] as ItemCell).set(stack, !!stack?.gear && itemsApi.equipBlocker(player, stack) !== null, quickTags.get(i) ?? '');
      }
      for (const [slot, cell] of equipCells) {
        const stack = inv.equipment[slot];
        cell.set(stack, !!stack && itemsApi.equipBlocker(player, stack) !== null);
      }
      setGold(formatNumber(inv.gold));
      setPack(`${used} / ${inv.slots.length} slots`);
      if (selected && !stackAt(selected)) selected = null;
      for (const [id, el] of cellEls) el.classList.toggle('ra-item-selected', !!selected && sourceId(selected) === id);
      drawSummary();
      drawSheet();
      drawDetail();
    }

    function select(source: DragSource | null): void {
      selected = source && stackAt(source) ? source : null;
      draw();
    }

    // --- actions ----------------------------------------------------------------------------------
    function dropWithConfirm(stack: ItemStack, confirm: boolean, run: () => void): void {
      if (!confirm) return run();
      const name = itemsApi.displayName(stack);
      confirmDialog(ui, container, {
        title: 'Drop this item?', text: `${name} will be thrown on the ground. Anything left lying there is lost after a while.`,
        confirm: 'Drop it', cancel: 'Keep it', danger: true, onConfirm: run,
      });
    }

    function perform(action: DropAction | { type: 'use'; index: number }): void {
      switch (action.type) {
        case 'none':
          return;
        case 'reject':
          ui.sfx('ui_error');
          ui.api.toast(action.reason, 'warn');
          return;
        case 'move':
          itemsApi.moveSlot(player, action.from, action.to);
          ui.sfx('ui_click');
          if (selected?.kind === 'bag' && selected.index === action.from) selected = { kind: 'bag', index: action.to };
          break;
        case 'equip':
          if (itemsApi.equip(player, action.index)) selected = null;
          break;
        case 'unequip': {
          const free = firstFree(inv.slots);
          if (itemsApi.unequip(player, action.slot)) {
            if (action.to !== null && free >= 0 && free !== action.to && !inv.slots[action.to]) itemsApi.moveSlot(player, free, action.to);
            selected = null;
          }
          break;
        }
        case 'bindQuick':
          itemsApi.setQuick(player, action.quick, action.index);
          ui.sfx('ui_equip');
          break;
        case 'clearQuick':
          itemsApi.setQuick(player, action.quick, null);
          ui.sfx('ui_click');
          break;
        case 'swapQuick': {
          const a = inv.quick[action.a] ?? null;
          const b = inv.quick[action.b] ?? null;
          itemsApi.setQuick(player, action.a, b);
          itemsApi.setQuick(player, action.b, a);
          ui.sfx('ui_click');
          break;
        }
        case 'drop': {
          const stack = inv.slots[action.index];
          if (!stack) return;
          dropWithConfirm(stack, action.confirm, () => {
            if (inv.slots[action.index] !== stack) return;
            itemsApi.dropFromSlot(player, action.index);
            ui.sfx('ui_click');
          });
          return;
        }
        case 'dropEquipped': {
          const stack = inv.equipment[action.slot];
          if (!stack) return;
          dropWithConfirm(stack, action.confirm, () => {
            const free = firstFree(inv.slots);
            if (inv.equipment[action.slot] !== stack || !itemsApi.unequip(player, action.slot)) return;
            if (free >= 0 && inv.slots[free] === stack) itemsApi.dropFromSlot(player, free);
          });
          return;
        }
        case 'use':
          if (!itemsApi.use(player, action.index)) ui.sfx('ui_error');
          break;
      }
      draw();
    }

    // --- pointer handling: click to select, drag to move ------------------------------------------------
    let ghost: HTMLElement | null = null;
    let hoverEl: Element | null = null;

    const slotUnder = (x: number, y: number): { el: Element | null; target: DropTarget } => {
      const hit = document.elementFromPoint(x, y);
      const el = hit?.closest('[data-slot]') ?? null;
      const source = parseSource((el as HTMLElement | null)?.dataset.slot);
      if (source) return { el, target: source };
      return { el: null, target: hit?.closest('.ra-window') ? { kind: 'none' } : { kind: 'outside' } };
    };

    function setHover(el: Element | null): void {
      if (el === hoverEl) return;
      hoverEl?.classList.remove('ra-drop-hover');
      hoverEl = el;
      hoverEl?.classList.add('ra-drop-hover');
    }

    function startDrag(): void {
      if (!pending || pending.dragging) return;
      const stack = stackAt(pending.source);
      if (!stack) return;
      pending.dragging = true;
      hideTooltip();
      const def = itemDefs.find(stack.key);
      ghost = h('div', 'ra-drag-ghost', icon(def?.icon ?? 'cube', def?.color ?? 0xf0e4c8, 44));
      ui.root.append(ghost);
      ui.root.classList.add('ra-dragging');
      cellEls.get(sourceId(pending.source))?.classList.add('ra-drag-origin');
      moveGhost(pending.x, pending.y);
    }

    function moveGhost(x: number, y: number): void {
      if (ghost) ghost.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }

    function endDrag(): void {
      if (pending) {
        clearTimeout(pending.timer);
        cellEls.get(sourceId(pending.source))?.classList.remove('ra-drag-origin');
      }
      pending = null;
      ghost?.remove();
      ghost = null;
      setHover(null);
      ui.root.classList.remove('ra-dragging');
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', endDrag);
    }

    function onMove(ev: PointerEvent): void {
      if (!pending || ev.pointerId !== pending.pointerId) return;
      if (!pending.dragging) {
        const moved = Math.hypot(ev.clientX - pending.x, ev.clientY - pending.y);
        if (pending.touch) {
          // A finger that moves before the long press completes is scrolling, not dragging.
          if (moved > TOUCH_SLOP_PX) endDrag();
          return;
        }
        if (moved < DRAG_START_PX) return;
        startDrag();
      }
      moveGhost(ev.clientX, ev.clientY);
      setHover(slotUnder(ev.clientX, ev.clientY).el);
    }

    function onUp(ev: PointerEvent): void {
      if (!pending || ev.pointerId !== pending.pointerId) return;
      const { source, dragging } = pending;
      endDrag();
      if (dragging) perform(resolveDrop(source, slotUnder(ev.clientX, ev.clientY).target, view));
      else select(source);
    }

    container.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || pending) return;
      const el = (ev.target as Element).closest<HTMLElement>('[data-slot]');
      const source = parseSource(el?.dataset.slot);
      if (!source || !stackAt(source)) {
        if (el) select(null);
        return;
      }
      const touch = ev.pointerType !== 'mouse';
      pending = {
        source, pointerId: ev.pointerId, touch, x: ev.clientX, y: ev.clientY, dragging: false,
        timer: touch ? window.setTimeout(startDrag, LONG_PRESS_MS) : 0,
      };
      addEventListener('pointermove', onMove);
      addEventListener('pointerup', onUp);
      addEventListener('pointercancel', endDrag);
    });
    // Once a touch drag is under way the page must not scroll under the finger.
    container.addEventListener('touchmove', (ev) => {
      if (pending?.dragging) ev.preventDefault();
    }, { passive: false });
    container.addEventListener('dblclick', (ev) => {
      const source = parseSource((ev.target as Element).closest<HTMLElement>('[data-slot]')?.dataset.slot);
      if (source) perform(primaryAction(source, view));
    });
    container.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      if (pending) return;
      const source = parseSource((ev.target as Element).closest<HTMLElement>('[data-slot]')?.dataset.slot);
      if (source) perform(primaryAction(source, view));
    });
    container.addEventListener('keydown', (ev) => {
      if (ev.code !== 'Enter' && ev.code !== 'Space') return;
      const source = parseSource((ev.target as HTMLElement).dataset?.slot);
      if (!source) return;
      ev.preventDefault();
      if (selected && sourceId(selected) === sourceId(source)) perform(primaryAction(source, view));
      else select(source);
    });
    cancelDrag = endDrag;

    container.append(
      h('div', 'ra-inv',
        h('div', 'ra-inv-left', h('div', 'ra-inv-doll', equipColumn(LEFT_SLOTS), summary, equipColumn(RIGHT_SLOTS)), sheet),
        h('div', 'ra-inv-right', bar, grid, h('div', 'ra-inv-quickwrap', h('h3', 'ra-heading', 'Quick slots'), quickRow), detail)),
    );
    refresh = draw;
    draw();
  }

  return {
    id: 'inventory',
    title: 'Inventory',
    icon: 'bag',
    hotkey: 'KeyI',
    hotkeys: ['Tab'],
    blocking: true,
    width: 'wide',
    render(container: HTMLElement, ctx: PanelContext): void {
      cleanup();
      const game = ctx.game;
      const player = game?.player;
      if (!game || !player) {
        container.append(emptyNote('No character is in the world.'));
        return;
      }
      const mark = (ev: { entity?: Entity; player?: Entity }): void => {
        if ((ev.entity ?? ev.player) === player) dirty = true;
      };
      subs = [
        game.events.on('inventory:changed', mark),
        game.events.on('item:equipped', mark),
        game.events.on('player:levelUp', mark),
        game.events.on('player:skill', mark),
        game.events.on('player:respec', mark),
        game.events.on('player:boon', mark),
        game.events.on('player:classChanged', mark),
      ];
      dirty = false;
      build(container, game, player);
    },
    update(): void {
      if (!dirty) return;
      dirty = false;
      refresh?.();
    },
    onClose(): void {
      cleanup();
    },
  };
}
