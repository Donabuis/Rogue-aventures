/** The quest card shown in the journal and in the offer window. */
import type { Entity } from '../../../../core/entity';
import type { Game } from '../../../../core/game';
import type { QuestInstance, QuestRewardItem } from '../../../../sim/quests/types';
import type { ItemStack } from '../../../../sim/items/types';
import type { Client } from '../../../app';
import { h, icon } from '../../dom';
import { actionLabel, formatNumber, keyLabel, levelTone } from '../../format';
import { attachTooltip } from '../../tooltip';
import { createItemCell, itemInfoNode, playerItemInfo } from '../item-view';
import { describeWay, questTarget, resolveHint, turnInLine } from './guide';

export const KIND_LOOK: Record<QuestInstance['kind'], [icon: string, color: string, name: string]> = {
  main: ['fire', '#ff8b3d', 'The Kindler\'s path'],
  side: ['quest', '#7fc8ff', 'Quests'],
  bounty: ['paw', '#ef5a47', 'Bounties'],
  errand: ['bag', '#ecbb4c', 'Errands'],
};

const PANEL_KEYS: Record<string, string> = { inventory: 'KeyI', skills: 'KeyK', map: 'KeyM', journal: 'KeyJ', crafting: 'KeyC' };
const PANEL_NAMES: Record<string, string> = { inventory: 'the inventory', skills: 'the skills window', map: 'the map', journal: 'the journal', crafting: 'the crafting window' };

/** A hint with the controls the player is using right now: keys, pad buttons or touch buttons. */
export function hintText(client: Client, hint: string): string {
  const { input, settings } = client;
  return resolveHint(hint, (kind, id) => {
    if (kind === 'panel') {
      const code = settings.keybinds[`panel:${id}`]?.[0] ?? PANEL_KEYS[id];
      return input.touchActive || !code ? `the menu (${PANEL_NAMES[id] ?? id})` : `[${keyLabel(code)}]`;
    }
    const code = input.touchActive ? undefined : (input.gamepadActive ? input.gamepadBindingsFor(id) : input.bindingsFor(id))[0];
    return code ? `[${keyLabel(code)}]` : `the ${actionLabel(id).toLowerCase()} button`;
  });
}

function rewardStack(game: Game, r: QuestRewardItem): ItemStack {
  return r.gear ? game.items.createGear(r.key, r.gear.level, r.gear.rarity, r.gear.seed) : { key: r.key, count: r.count };
}

function rewardRow(game: Game, player: Entity, q: QuestInstance): HTMLElement {
  const r = q.rewards;
  const row = h('div', 'qt-rewards');
  const amount = (iconId: string, color: string, text: string, title: string): void => {
    const el = h('span', 'qt-amount', icon(iconId, color, 15), text);
    el.title = title;
    row.append(el);
  };
  if (r.xp > 0) amount('star', '#ff8b3d', `${formatNumber(r.xp)} XP`, 'Experience');
  if (r.gold > 0) amount('coin', '#ecbb4c', formatNumber(r.gold), 'Gold');
  if (r.reputation > 0) amount('heart', '#74d268', `+${r.reputation}`, 'Standing with the settlement');
  for (const u of r.unlocks ?? []) amount('feather', '#7fc8ff', u.label, 'Permanent unlock');
  for (const item of r.items) {
    const stack = rewardStack(game, item);
    const cell = createItemCell('qt-item');
    cell.set(stack);
    cell.el.tabIndex = 0;
    cell.el.setAttribute('aria-label', `${game.items.displayName(stack)}${item.count > 1 ? `, ${item.count}` : ''}`);
    attachTooltip(cell.el, () => itemInfoNode(playerItemInfo(game, player, stack)));
    row.append(cell.el);
  }
  return row;
}

/** One line of the objective list: a tick box, what to do, and how far along it is. */
export function objectiveLine(label: string, done: boolean, count = '', way = ''): HTMLElement {
  return h('div', `qt-obj${done ? ' qt-done' : ''}`,
    h('span', 'qt-tick', done ? icon('check', '#74d268', 12) : null),
    h('span', 'qt-obj-label', label, way ? h('span', 'qt-obj-way', way) : null),
    count ? h('span', 'qt-obj-count', count) : null);
}

/** Numbers only where there is something to count. */
export const countText = (o: { progress: number; goal: number }): string => (o.goal > 1 ? `${formatNumber(o.progress)} / ${formatNumber(o.goal)}` : '');

export interface CardOptions {
  /** An offer that has not been taken: goals without progress. */
  offer?: boolean;
  tracked?: boolean;
  actions?: HTMLElement[];
}

export function questCard(client: Client, game: Game, player: Entity, q: QuestInstance, opts: CardOptions = {}): HTMLElement {
  const [iconId, color] = KIND_LOOK[q.kind];
  const level = h('span', 'ra-tone qt-level', `Level ${q.level}`);
  level.style.setProperty('--tone', `var(--ra-tone-${levelTone(q.level, player.player?.level ?? 1)})`);
  const list = h('div', 'qt-objs');
  const next = questTarget(q);
  for (const o of q.objectives) {
    const done = !opts.offer && o.progress >= o.goal;
    const way = o.target && !done && (opts.offer ? o === q.objectives[0] : o.target === next) ? describeWay(player.pos, o.target) : '';
    list.append(objectiveLine(o.label, done, opts.offer ? (o.goal > 1 ? formatNumber(o.goal) : '') : countText(o), way));
  }
  if (q.ready && next) list.append(objectiveLine(turnInLine(q), false, '', describeWay(player.pos, next)));
  const card = h('article', `qt-card qt-${q.kind}${opts.tracked ? ' qt-tracked' : ''}${q.ready ? ' qt-ready' : ''}`,
    h('header', 'qt-head', icon(iconId, color, 22), h('h4', 'qt-title', q.title), opts.tracked ? h('span', 'ra-chip', 'Tracked') : null, level),
    h('p', 'qt-summary', q.summary),
    list,
    q.hint ? h('p', 'qt-hint', icon('info', '#7fc8ff', 14), h('span', null, hintText(client, q.hint))) : null,
    h('footer', 'qt-foot', rewardRow(game, player, q), opts.actions?.length ? h('div', 'qt-actions', ...opts.actions) : null));
  card.dataset.quest = q.id;
  return card;
}
