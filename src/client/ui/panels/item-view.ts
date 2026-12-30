/** DOM for items: the slot cell (icon, rarity border, count, markers) and the rich tooltip. */
import type { Entity } from '../../../core/entity';
import type { Game } from '../../../core/game';
import { items as itemDefs } from '../../../content';
import { type ItemStack, RARITY_COLORS } from '../../../sim/items/types';
import { h, icon, setIcon } from '../dom';
import { formatNumber } from '../format';
import { type ItemInfo, buildItemInfo } from './item-info';

/** Render the tooltip model. `actions` (buttons) are appended for detail panes. */
export function itemInfoNode(info: ItemInfo): HTMLElement {
  const name = h('div', 'ra-tooltip-title ra-item-name', info.name);
  name.style.color = info.color;
  const root = h('div', 'ra-tooltip-body ra-iteminfo', name);
  for (const line of info.meta) root.append(h('div', 'ra-iteminfo-meta', line));
  if (info.stats.length) {
    const stats = h('div', 'ra-iteminfo-stats');
    for (const s of info.stats) {
      stats.append(h('div', `ra-iteminfo-stat${s.value === 0 ? ' ra-lost' : ''}`, h('span', null, s.text),
        s.deltaText ? h('span', `ra-delta ra-delta-${s.tone}`, s.deltaText) : null));
    }
    root.append(stats);
    if (info.comparedWith) root.append(h('div', 'ra-tooltip-note', `Compared with ${info.comparedWith}`));
  }
  if (info.affixes.length) root.append(h('div', 'ra-iteminfo-affixes', `Affixes: ${info.affixes.join(', ')}`));
  if (info.upgrade) root.append(h('div', 'ra-iteminfo-meta', info.upgrade));
  if (info.use) root.append(h('div', 'ra-iteminfo-use', `Use: ${info.use}`));
  if (info.description) root.append(h('div', 'ra-iteminfo-desc', info.description));
  if (info.blocker) root.append(h('div', 'ra-iteminfo-blocker', info.blocker));
  if (info.sell) root.append(h('div', 'ra-tooltip-note', info.sell));
  return root;
}

/** Tooltip model of a stack as the player sees it: compared with what they wear and with the reason it cannot be worn. */
export function playerItemInfo(game: Game, player: Entity, stack: ItemStack, compare = true): ItemInfo {
  const def = itemDefs.find(stack.key);
  const equipped = compare && def?.slot ? player.inventory?.equipment[def.slot] ?? null : null;
  return buildItemInfo(stack, game.items, { equipped, blocker: stack.gear ? game.items.equipBlocker(player, stack) : null });
}

export interface ItemCell {
  el: HTMLElement;
  /** Draw a stack (or the empty state). `blocked` marks gear the character cannot use; `tag` is a small corner label. */
  set(stack: ItemStack | null | undefined, blocked?: boolean, tag?: string): void;
}

/** A square item slot. Redraws only when what it shows changed. */
export function createItemCell(className = '', emptyIcon?: string): ItemCell {
  const iconEl = h('span', 'ra-item-icon');
  const countEl = h('span', 'ra-item-count');
  const levelEl = h('span', 'ra-item-level');
  const tagEl = h('span', 'ra-item-tag');
  const badEl = icon('cross', '#ef5a47', undefined, 'ra-item-bad');
  badEl.hidden = true;
  const el = h('div', `ra-item${className ? ` ${className}` : ''}`, iconEl, levelEl, countEl, tagEl, badEl);
  let shown: string | null = null;
  return {
    el,
    set(stack, blocked = false, tag = ''): void {
      const gear = stack?.gear;
      const signature = stack ? `${stack.key}|${stack.count}|${gear ? `${gear.rarity}|${gear.level}|${gear.upgrade}` : ''}|${blocked ? 1 : 0}|${tag}` : `|${tag}`;
      if (signature === shown) return;
      shown = signature;
      tagEl.textContent = tag;
      if (!stack) {
        el.classList.add('ra-item-empty');
        el.classList.remove('ra-item-blocked');
        el.style.removeProperty('--ra-edge');
        if (emptyIcon) setIcon(iconEl, emptyIcon, '#3d4861');
        else iconEl.replaceChildren();
        countEl.textContent = '';
        levelEl.textContent = '';
        badEl.hidden = true;
        return;
      }
      const def = itemDefs.find(stack.key);
      const rarity = gear?.rarity ?? def?.rarity ?? 'common';
      el.classList.remove('ra-item-empty');
      el.classList.toggle('ra-item-blocked', blocked);
      if (rarity === 'common') el.style.removeProperty('--ra-edge');
      else el.style.setProperty('--ra-edge', RARITY_COLORS[rarity]);
      setIcon(iconEl, def?.icon ?? 'cube', def?.color ?? 0xf0e4c8);
      countEl.textContent = stack.count > 1 ? formatNumber(stack.count) : '';
      levelEl.textContent = gear ? (gear.upgrade > 0 ? `${gear.level}+${gear.upgrade}` : String(gear.level)) : '';
      badEl.hidden = !blocked;
    },
  };
}

/** An item icon tinted by its definition colour, for lists. */
export function itemIcon(key: string, size?: number): HTMLSpanElement {
  const def = itemDefs.find(key);
  return icon(def?.icon ?? 'cube', def?.color ?? 0xf0e4c8, size);
}
