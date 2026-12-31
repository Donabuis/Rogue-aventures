/** The "Quests" tab of the journal: the log, grouped by kind, and the story so far. */
import type { QuestInstance } from '../../../../sim/quests/types';
import { MAX_ACTIVE } from '../../../../sim/quests';
import { h, icon } from '../../dom';
import type { JournalTabDef, PanelContext } from '../../types';
import { emptyNote, smallButton } from '../common';
import { KIND_LOOK, questCard } from './card';

const KINDS: ReadonlyArray<QuestInstance['kind']> = ['main', 'side', 'bounty', 'errand'];

export interface QuestTab {
  def: JournalTabDef;
  /** Draw the tab again if it is on screen. */
  refresh(): void;
}

export function questTab(): QuestTab {
  let shown: { container: HTMLElement; ctx: PanelContext } | null = null;

  function render(container: HTMLElement, ctx: PanelContext): void {
    shown = { container, ctx };
    const { client, game } = ctx;
    const player = game?.player;
    if (!game || !player) return;
    const quests = game.quests;
    const active = quests.active(player);
    const tracked = quests.tracked(player)?.id;
    const side = active.filter((q) => q.kind !== 'main').length;
    container.append(h('p', 'ra-note', `${side} of ${MAX_ACTIVE} quests taken. Elders and notice boards have new work every day.`));

    for (const kind of KINDS) {
      const list = active.filter((q) => q.kind === kind);
      if (!list.length) continue;
      container.append(h('h3', 'ra-heading', KIND_LOOK[kind][2]));
      const box = h('div', 'qt-list');
      for (const q of list) {
        const on = q.id === tracked;
        const actions = [smallButton(on ? 'Untrack' : 'Track', () => quests.track(player, on ? null : q.id), { icon: 'compass', variant: on ? undefined : 'primary' })];
        if (kind !== 'main') {
          // The first press asks, the second one means it.
          let armed = false;
          const drop = smallButton('Abandon', () => {
            if (armed) quests.abandon(player, q.id);
            armed = true;
            drop.classList.replace('ra-btn-ghost', 'ra-btn-danger');
            const label = drop.querySelector('.ra-btn-label');
            if (label) label.textContent = 'Really abandon?';
          }, { variant: 'ghost' });
          actions.unshift(drop);
        }
        box.append(questCard(client, game, player, q, { tracked: on, actions }));
      }
      container.append(box);
    }
    if (!active.length) container.append(emptyNote('No quests. Ask an elder for work, or read a notice board.'));

    const chronicle = quests.chronicle(player);
    if (chronicle.length) {
      container.append(h('h3', 'ra-heading', 'Chronicle'));
      const list = h('ol', 'qt-chronicle');
      for (const e of [...chronicle].reverse()) {
        const item = h('li', e.skipped ? 'qt-skipped' : null,
          icon(e.skipped ? 'feather' : 'check', e.skipped ? '#857d6b' : '#74d268', 16),
          h('span', 'qt-chron-day', `Day ${e.day}`),
          h('span', 'qt-chron-text', h('strong', null, e.title), e.skipped ? ' You knew this part of the way.' : ` ${e.text}`));
        item.dataset.step = e.key;
        list.append(item);
      }
      container.append(list);
    }
  }

  return {
    def: { id: 'quests', title: 'Quests', order: 5, render },
    refresh(): void {
      if (!shown) return;
      const { container, ctx } = shown;
      if (!container.isConnected || container.dataset.tab !== 'quests') {
        shown = null;
        return;
      }
      container.replaceChildren();
      render(container, ctx);
    },
  };
}
