import { biomes } from '../../../../content';
import { WARDENS } from '../../../../sim/wardens/roster';
import { h, icon } from '../../dom';
import { cssColor } from '../../format';
import type { JournalTabDef, PanelContext } from '../../types';
import { emptyNote } from '../common';
import { LADDER, landsToNextTier } from './read';

const SILHOUETTE = '#2c3549';

function ladder(freed: number): HTMLElement {
  const row = h('div', 'ra-wd-ladder');
  for (const rung of LADDER) {
    const done = freed >= rung.at;
    row.append(h('div', `ra-wd-rung ra-frame${done ? ' ra-wd-done' : ''}`,
      icon(rung.icon, done ? '#ffd24a' : '#857d6b', 26),
      h('div', 'ra-jr-cardtext', h('div', 'ra-jr-name', rung.name), h('div', 'ra-jr-meta', done ? 'Yours' : `${rung.at} land${rung.at === 1 ? '' : 's'}`))));
  }
  return row;
}

/** Journal tab: every Warden, what the character knows about it, and the lands taken from it. */
export const wardenJournal: JournalTabDef = {
  id: 'wardens',
  title: 'Wardens',
  order: 15,
  render(container: HTMLElement, ctx: PanelContext): void {
    const game = ctx.game;
    const pc = game?.player?.player;
    if (!game || !pc) {
      container.append(emptyNote('No character is in the world.'));
      return;
    }
    const lands = new Map<string, string[]>();
    for (const id of Object.keys(pc.liberated)) {
      const zone = game.world.generator.zoneById(id);
      if (zone) lands.set(zone.biome, [...(lands.get(zone.biome) ?? []), zone.name]);
    }
    const freed = game.wardens.liberatedCount();
    const next = landsToNextTier(freed);
    container.append(
      h('p', 'ra-note', `${freed} land${freed === 1 ? '' : 's'} freed. Clear a dungeon to wake the altar of its land, then defeat the Warden there. ${next} more for the next world tier.`),
      ladder(freed));
    const grid = h('div', 'ra-jr-grid');
    for (const info of WARDENS) {
      const known = game.wardens.knowledge(info.key);
      const biome = biomes.find(info.biome)?.name ?? info.biome;
      const names = lands.get(info.biome) ?? [];
      const card = known === 'unknown'
        ? h('div', 'ra-jr-card ra-jr-unknown', icon(info.icon, SILHOUETTE, 38),
          h('div', 'ra-jr-cardtext', h('div', 'ra-jr-name', '???'), h('div', 'ra-jr-meta', biome), h('div', 'ra-jr-desc', 'You have not met the Warden of these lands.')))
        : h('div', 'ra-jr-card', icon(info.icon, cssColor(info.color), 38),
          h('div', 'ra-jr-cardtext',
            h('div', 'ra-jr-name', `${info.name}, ${info.title}`),
            h('div', 'ra-jr-meta', `${biome} · ${known === 'defeated' ? 'Defeated' : 'Undefeated'}`),
            h('div', 'ra-jr-desc', info.description),
            names.length ? h('div', 'ra-jr-tame', icon('torch', '#ffd24a', 14), `Freed: ${names.join(', ')}`) : null));
      card.dataset.warden = info.key;
      card.dataset.known = known;
      grid.append(card);
    }
    container.append(grid);
  },
};
