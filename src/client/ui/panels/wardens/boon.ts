import { boons } from '../../../../content';
import { describeMods, scaleMods } from '../../../../sim/progression/describe';
import type { BoonDef } from '../../../../sim/progression/types';
import { wardenInfo } from '../../../../sim/wardens/roster';
import { h, icon, setChildren } from '../../dom';
import type { PanelContext, PanelDef } from '../../types';
import { emptyNote } from '../common';

export const BOON_PANEL = 'warden-boon';

/** The sentence of a boon's description that comes before its numbers. */
function flavour(def: BoonDef): string {
  const at = def.description.indexOf(describeMods(def.mods));
  return at > 0 ? def.description.slice(0, at).trim() : def.description;
}

/** Three boons, one of them forever. The window has no way out but choosing (see ext/wardens.ts). */
export function boonPanel(): PanelDef {
  return {
    id: BOON_PANEL,
    title: 'Choose a boon',
    icon: 'torch',
    blocking: true,
    // The world waits: nobody should lose a fight to a reward.
    pauses: true,
    width: 'wide',
    render(container: HTMLElement, ctx: PanelContext): void {
      const game = ctx.game;
      const player = game?.player;
      const offer = game?.wardens.pendingBoon();
      if (!game || !player || !offer) {
        container.append(emptyNote('Nothing is being offered.'));
        return;
      }
      const land = game.world.generator.zoneById(offer.zoneId)?.name ?? 'the land';
      const cards = h('div', 'ra-wd-boons');
      offer.options.forEach((key, i) => {
        const def = boons.find(key);
        if (!def) return;
        const held = game.progression.boonStacks(player, key);
        const max = def.maxStacks ?? 1;
        const card = h('button', 'ra-wd-boon ra-frame',
          h('span', 'ra-wd-boonkey ra-key', String(i + 1)),
          icon(def.icon, '#ffc27a', 64, 'ra-ico ra-wd-boonicon'),
          h('span', 'ra-wd-boonname', def.name),
          h('span', 'ra-wd-booneffect', describeMods(def.mods)),
          h('span', 'ra-wd-boontext', flavour(def)),
          h('span', 'ra-wd-boonheld', held > 0 ? `You hold ${held} of ${max}. Together: ${describeMods(scaleMods(def.mods, held + 1))}` : max > 1 ? `New to you. Can be held ${max} times` : 'New to you. One of a kind'));
        card.type = 'button';
        card.dataset.boon = key;
        card.addEventListener('click', () => {
          if (game.wardens.chooseBoon(key)) ctx.close();
        });
        cards.append(card);
      });
      setChildren(container,
        h('p', 'ra-note ra-center ra-wd-boonintro', `${wardenInfo(offer.wardenKey)?.name ?? 'The Warden'} has fallen. The beacon of ${land} offers you one of its lights. It is yours for good, in every land and with every class.`),
        cards,
        offer.unlock ? h('p', 'ra-note ra-center ra-wd-unlock', icon('key', '#ffd24a', 18), h('span', null, `Also unlocked. ${offer.unlock.title}: ${offer.unlock.text}`)) : null);
    },
  };
}
