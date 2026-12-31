/**
 * Shop window: the merchant's goods on one side, the player's pack on the other. A click trades the chosen
 * amount, shift-click the whole lot. On touch screens a piece of gear first shows its details, since
 * there is no pointer to hover with.
 */
import type { Entity } from '../../../../core/entity';
import type { Game } from '../../../../core/game';
import { INVENTORY_SIZE, type ItemStack, RARITY_COLORS } from '../../../../sim/items/types';
import type { ShopEntry } from '../../../../sim/npcs/types';
import { button, h, icon, textBinding } from '../../dom';
import { formatNumber } from '../../format';
import { attachTooltip, hideTooltip } from '../../tooltip';
import type { PanelContext, PanelDef } from '../../types';
import { emptyNote } from '../common';
import { type ItemCell, createItemCell, itemInfoNode, playerItemInfo } from '../item-view';
import { rolePortrait, standingBar } from './parts';

type Amount = 1 | 5 | 'all';
const AMOUNTS: ReadonlyArray<[Amount, string]> = [[1, '1'], [5, '5'], ['all', 'All']];

interface StockRow {
  el: HTMLButtonElement;
  update(entry: ShopEntry, gold: number, blocked: boolean): void;
}

const coin = (): HTMLElement => icon('coin', '#f0c23c', 13);

export function shopPanel(): PanelDef {
  let subs: Array<() => void> = [];
  let dirty = false;
  let refresh: (() => void) | null = null;

  function build(container: HTMLElement, ctx: PanelContext, game: Game, player: Entity, npcId: string): void {
    const inv = player.inventory;
    const npc = game.npcs.find(npcId);
    if (!inv || !npc?.npc) {
      container.append(emptyNote('The merchant has left.'));
      return;
    }
    const npcs = game.npcs;
    const poiId = npc.npc.poiId ?? '';
    const place = game.world.generator.poiDetail(poiId)?.poi.name ?? '';
    ctx.setTitle(npc.name);
    let amount: Amount = 1;
    let entries: ShopEntry[] = [];

    const root = h('div', 'ra-shop');
    root.dataset.tab = 'buy';

    // --- header ---------------------------------------------------------------------------------------
    const goldText = h('span', 'ra-shop-gold-value');
    const setGold = textBinding(goldText);
    const standing = standingBar(game, player, poiId, place);
    const segment = h('div', 'ra-segment ra-shop-amounts');
    for (const [value, label] of AMOUNTS) {
      const b = h('button', `ra-segment-btn${value === amount ? ' ra-selected' : ''}`, label);
      b.type = 'button';
      b.dataset.amount = String(value);
      b.addEventListener('click', () => {
        game.events.emit('sfx', { name: 'ui_click' });
        amount = value;
        for (const el of segment.children) el.classList.toggle('ra-selected', el === b);
      });
      segment.append(b);
    }
    const tabs = h('div', 'ra-tabs ra-shop-tabs');
    for (const [id, label] of [['buy', 'Buy'], ['sell', 'Sell']] as const) {
      const b = h('button', `ra-tab${id === 'buy' ? ' ra-selected' : ''}`, label);
      b.type = 'button';
      b.dataset.tab = id;
      b.addEventListener('click', () => {
        game.events.emit('sfx', { name: 'ui_tab' });
        root.dataset.tab = id;
        for (const el of tabs.children) el.classList.toggle('ra-selected', el === b);
      });
      tabs.append(b);
    }
    const head = h('div', 'ra-shop-head', rolePortrait(npc.npc.role), standing.el,
      h('div', 'ra-shop-amount', h('span', 'ra-shop-amount-label', 'Amount'), segment), h('div', 'ra-shop-gold', icon('coin', '#f0c23c', 18), goldText));

    // --- details for touch ----------------------------------------------------------------------------
    const sheet = h('div', 'ra-shop-sheet ra-frame');
    sheet.hidden = true;
    function showSheet(stack: ItemStack, label: string, act: () => void): void {
      sheet.replaceChildren(itemInfoNode(playerItemInfo(game, player, stack)), h('div', 'ra-shop-sheet-actions',
        button('Back', () => { sheet.hidden = true; }),
        button(label, () => {
          sheet.hidden = true;
          act();
        }, { variant: 'primary', icon: 'coin' })));
      sheet.hidden = false;
    }
    const byTouch = (ev: MouseEvent): boolean => (ev as PointerEvent).pointerType === 'touch';

    // --- buying ---------------------------------------------------------------------------------------
    /** Units a click buys: never more than are left or can be paid for, but at least one, so a refusal is explained. */
    function buyCount(e: ShopEntry, all: boolean): number {
      const limit = Math.max(1, Math.min(e.left, Math.floor((inv as { gold: number }).gold / e.price)));
      return all || amount === 'all' ? limit : Math.min(amount, limit);
    }

    function stockRow(index: number, entry: ShopEntry): StockRow {
      const cell = createItemCell('ra-shop-cell');
      const note = h('span', 'ra-shop-note');
      const price = h('span', 'ra-shop-price-value');
      const setNote = textBinding(note);
      const setPrice = textBinding(price);
      const name = h('span', 'ra-shop-name', game.items.displayName(entry.stack));
      const rarity = game.items.rarityOf(entry.stack);
      if (rarity !== 'common') name.style.color = RARITY_COLORS[rarity];
      const el = h('button', 'ra-shop-row', cell.el, h('span', 'ra-shop-rowtext', name, note), h('span', 'ra-shop-price', coin(), price));
      el.type = 'button';
      el.dataset.entry = entry.id;
      el.dataset.item = entry.stack.key;
      attachTooltip(el, () => {
        const info = playerItemInfo(game, player, entry.stack);
        info.sell = null;
        return itemInfoNode(info);
      });
      el.addEventListener('click', (ev) => {
        const now = entries[index];
        if (!now) return;
        const trade = (): void => void npcs.buy(player, npcId, now.id, buyCount(now, ev.shiftKey));
        if (byTouch(ev) && now.stack.gear) showSheet(now.stack, `Buy for ${formatNumber(now.price)}`, trade);
        else trade();
      });
      return {
        el,
        update(e, gold, blocked): void {
          cell.set(e.stack, blocked);
          setPrice(formatNumber(e.price));
          setNote(e.locked ?? (e.left > 0 ? (e.stack.gear ? 'One of a kind' : `${e.left} left`) : 'Sold out until sunrise'));
          el.classList.toggle('ra-shop-off', e.locked !== null || e.left === 0);
          el.classList.toggle('ra-shop-poor', e.locked === null && e.left > 0 && gold < e.price);
        },
      };
    }

    const stockList = h('div', 'ra-shop-list');
    let rows: StockRow[] = [];
    let shownStock = '';

    // --- selling --------------------------------------------------------------------------------------
    const grid = h('div', 'ra-shop-grid');
    const slots: Array<{ el: HTMLElement; cell: ItemCell; setPrice(v: string): void }> = [];
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      const cell = createItemCell();
      const price = h('span', 'ra-shop-slotprice');
      const el = h('div', 'ra-shop-slot', cell.el, price);
      cell.el.tabIndex = 0;
      cell.el.dataset.slot = String(i);
      cell.el.setAttribute('role', 'button');
      const at = i;
      attachTooltip(cell.el, () => {
        const stack = inv.slots[at];
        if (!stack) return null;
        const info = playerItemInfo(game, player, stack);
        const pays = npcs.sellPrice(player, npcId, stack);
        info.sell = pays > 0 ? `Sells here for ${formatNumber(pays)} gold${stack.count > 1 ? ' (whole stack)' : ''}` : 'Nobody here would take that.';
        return itemInfoNode(info);
      });
      const act = (ev: MouseEvent | KeyboardEvent): void => {
        const stack = inv.slots[at];
        if (!stack) return;
        const count = ev.shiftKey || amount === 'all' ? stack.count : Math.min(amount, stack.count);
        const trade = (): void => {
          // The slot may hold something else by the time the details are confirmed.
          if (inv.slots[at] === stack) npcs.sell(player, npcId, at, count);
        };
        if (ev instanceof MouseEvent && byTouch(ev) && stack.gear) showSheet(stack, `Sell for ${formatNumber(npcs.sellPrice(player, npcId, stack))}`, trade);
        else trade();
      };
      cell.el.addEventListener('click', act);
      cell.el.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        act(ev);
      });
      grid.append(el);
      slots.push({ el, cell, setPrice: textBinding(price) });
    }

    // --- buying back ----------------------------------------------------------------------------------
    const backRow = h('div', 'ra-shop-back');
    const backBox = h('div', 'ra-shop-backbox', h('h3', 'ra-heading', 'Buy back'), backRow);
    let shownBack = '';
    function drawBack(): void {
      const list = npcs.buyBackList(npcId);
      const key = list.map((b) => `${b.stack.key}:${b.stack.count}:${b.price}`).join('|');
      if (key === shownBack) return;
      shownBack = key;
      backBox.hidden = list.length === 0;
      hideTooltip();
      backRow.replaceChildren(...list.map((b, i) => {
        const cell = createItemCell();
        cell.set(b.stack);
        const el = h('button', 'ra-shop-backitem', cell.el, h('span', 'ra-shop-slotprice', formatNumber(b.price)));
        el.type = 'button';
        el.dataset.back = String(i);
        el.setAttribute('aria-label', `Buy back ${game.items.displayName(b.stack)} for ${b.price} gold`);
        attachTooltip(el, () => itemInfoNode(playerItemInfo(game, player, b.stack)));
        el.addEventListener('click', () => void npcs.buyBack(player, npcId, i));
        return el;
      }));
    }

    const unusable = (stack: ItemStack | null | undefined): boolean => !!stack?.gear && game.items.equipBlocker(player, stack) !== null;
    /** What the character can use comes first, what they are not offered yet last. */
    const rank = (e: ShopEntry): number => (e.locked ? 2 : unusable(e.stack) ? 1 : 0);

    refresh = (): void => {
      entries = npcs.stock(player, npcId).sort((a, b) => rank(a) - rank(b));
      const key = entries.map((e) => e.id).join('|');
      if (key !== shownStock) {
        shownStock = key;
        hideTooltip();
        rows = entries.map((e, i) => stockRow(i, e));
        stockList.replaceChildren(...rows.map((r) => r.el));
      }
      entries.forEach((e, i) => rows[i]?.update(e, inv.gold, unusable(e.stack)));
      slots.forEach((s, i) => {
        const stack = inv.slots[i];
        s.cell.set(stack, unusable(stack));
        const pays = stack ? npcs.sellPrice(player, npcId, stack) : 0;
        s.setPrice(pays > 0 ? formatNumber(pays) : '');
        s.el.classList.toggle('ra-shop-worthless', !!stack && pays === 0);
      });
      setGold(formatNumber(inv.gold));
      standing.update();
      drawBack();
    };
    backBox.hidden = true;
    root.append(head, tabs, h('div', 'ra-shop-cols',
      h('section', 'ra-shop-left', h('h3', 'ra-heading', 'For sale'), stockList),
      h('section', 'ra-shop-right', h('h3', 'ra-heading', 'Your pack'), grid, backBox, h('p', 'ra-note ra-shop-help', 'Click or tap to trade the chosen amount. Hold Shift for the whole stack. New goods arrive at sunrise.'))), sheet);
    container.append(root);
    refresh();
  }

  return {
    id: 'shop',
    title: 'Shop',
    icon: 'coin',
    blocking: true,
    width: 'wide',
    onOpen(ctx): void {
      const events = ctx.game?.events;
      if (!events) return;
      const mark = (): void => {
        dirty = true;
      };
      subs = [events.on('npc:shop', mark), events.on('inventory:changed', mark), events.on('npc:reputation', mark), events.on('time:dayStart', mark)];
    },
    render(container, ctx): void {
      refresh = null;
      const game = ctx.game;
      const npcId = ctx.data?.npcId;
      if (!game?.player || typeof npcId !== 'string') container.append(emptyNote('There is no merchant here.'));
      else build(container, ctx, game, game.player, npcId);
    },
    update(_dt, ctx): void {
      const npcId = ctx.data?.npcId;
      if (typeof npcId === 'string' && !ctx.game?.npcs.find(npcId)) return ctx.close();
      if (!dirty) return;
      dirty = false;
      refresh?.();
    },
    onClose(): void {
      for (const off of subs) off();
      subs = [];
      refresh = null;
      dirty = false;
      hideTooltip();
    },
  };
}
