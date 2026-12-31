/** The window of quest offers: what a settlement's elder asks for, and its notice board. */
import type { OfferSource, QuestInstance } from '../../../../sim/quests/types';
import { h } from '../../dom';
import type { PanelContext, PanelDef } from '../../types';
import { emptyNote, smallButton } from '../common';
import { questCard } from './card';

const OFFERS_PANEL = 'quest-offers';

export function offersPanel(): PanelDef {
  return {
    id: OFFERS_PANEL,
    title: 'Work to be done',
    icon: 'quest',
    blocking: true,
    width: 'normal',
    onOpen: (ctx) => ctx.game?.events.emit('sfx', { name: 'ui_open' }),
    render(container: HTMLElement, ctx: PanelContext): void {
      const { client, game, data } = ctx;
      const player = game?.player;
      const poiId = data?.poiId;
      if (!game || !player || typeof poiId !== 'string') {
        container.append(emptyNote('There is nobody here to ask.'));
        return;
      }
      const source: OfferSource = data?.source === 'giver' ? 'giver' : 'board';
      const npcId = typeof data?.npcId === 'string' ? data.npcId : null;
      const town = game.world.generator.poiDetail(poiId)?.poi.name ?? '';
      const npc = npcId ? game.npcs.find(npcId) : undefined;
      const speaker = npc?.name ?? (npcId ? game.npcs.nameOf(npcId) : '');
      ctx.setTitle(source === 'board' ? 'Notice board' : speaker && speaker !== npcId ? speaker : `Elder of ${town}`);
      const quests = game.quests;
      const box = h('div', 'qt-list');
      container.append(box);

      const finished = source === 'board' ? quests.handInsAtBoard(player, poiId) : npc ? quests.handInsFor(player, npc) : [];
      if (finished.length) {
        box.append(h('h3', 'ra-heading', 'Finished'));
        for (const q of finished) {
          const claim = smallButton('Hand in', () => {
            quests.handIn(player, q.id);
            ctx.rerender();
          }, { icon: 'check', variant: 'primary' });
          box.append(questCard(client, game, player, q, { actions: [claim] }));
        }
      }

      const offers = quests.offers(player, poiId, source);
      const blocker = quests.acceptBlocker(player);
      const intro = source === 'board' ? `Bounties posted in ${town} today. They are taken down at the next dawn.` : `People of ${town} could use a hand. Take what suits you.`;
      box.append(h('p', 'ra-note', intro));
      if (blocker) box.append(h('p', 'ra-note ra-warn', blocker));
      const accept = (q: QuestInstance): HTMLButtonElement => {
        const b = smallButton('Accept', () => {
          quests.accept(player, q.id);
          ctx.rerender();
        }, { icon: 'quest', variant: 'primary' });
        b.disabled = blocker !== null;
        return b;
      };
      for (const q of offers) box.append(questCard(client, game, player, q, { offer: true, actions: [accept(q)] }));
      if (!offers.length) box.append(emptyNote(source === 'board' ? 'The board is bare. New notices go up at dawn.' : 'Nothing more today. Come back after the next dawn.'));
    },
  };
}
