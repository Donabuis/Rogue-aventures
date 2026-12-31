/** Rune stones: the reading window and the "Inscriptions" tab of the journal. */
import type { Inscription } from '../../../../sim/places/types';
import { h, icon } from '../../dom';
import type { JournalTabDef, PanelContext, PanelDef } from '../../types';
import { emptyNote } from '../common';
import { groupLore } from './data';
import { landHead } from './travel';

const coordinate = (v: unknown): number => (typeof v === 'number' ? v : 0);
const textOf = (ins: Inscription): HTMLElement[] => ins.lines.map((line) => h('p', 'ra-pl-line', line));

export function readingPanel(): PanelDef {
  return {
    id: 'inscription',
    title: 'Rune Stone',
    icon: 'book',
    blocking: true,
    width: 'narrow',
    render(container: HTMLElement, ctx: PanelContext): void {
      const { game, data } = ctx;
      if (!game || !data) {
        container.append(emptyNote('The carving is worn smooth.'));
        return;
      }
      const x = coordinate(data.x);
      const y = coordinate(data.y);
      const z = coordinate(data.z);
      const zone = game.world.generator.zoneAt(x, z);
      const read = game.places.lore().filter((e) => e.zoneId === zone.id).length;
      const text = game.places.inscriptionAt(x, y, z);
      container.append(
        h('div', 'ra-pl-stone', h('div', 'ra-pl-runes', icon('star', '#7fd6ff', 14), icon('sun', '#7fd6ff', 18), icon('star', '#7fd6ff', 14)),
          h('h3', 'ra-pl-stonetitle', text.title), ...textOf(text)),
        h('p', 'ra-note ra-center', `${zone.name} · ${read} of ${game.places.loreTotal(zone.id)} stones read`),
      );
    },
  };
}

export const inscriptionsTab: JournalTabDef = {
  id: 'inscriptions',
  title: 'Inscriptions',
  order: 50,
  render(container, ctx): void {
    const { game } = ctx;
    const player = game?.player;
    if (!game || !player) return;
    const { places, world } = game;
    const lands = groupLore(places.lore(), (id) => world.generator.zoneById(id));
    if (!lands.length) {
      container.append(emptyNote('No inscriptions yet. Look for rune stones among ruins and standing stones.'));
      return;
    }
    const list = h('div', 'ra-jr-lands');
    for (const { zone, rows } of lands) {
      const box = h('div', 'ra-jr-land', landHead(game, player, zone, `${rows.length} of ${places.loreTotal(zone.id)} stones`));
      box.dataset.zone = zone.id;
      for (const e of rows) {
        const text = places.inscriptionAt(e.x, e.y, e.z);
        box.append(h('div', 'ra-pl-entry', h('div', 'ra-pl-entryhead', h('span', 'ra-pl-entrytitle', text.title), h('span', 'ra-note', `Day ${e.day}`)), ...textOf(text)));
      }
      list.append(box);
    }
    container.append(list);
  },
};
