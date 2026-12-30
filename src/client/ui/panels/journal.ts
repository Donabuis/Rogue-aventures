/**
 * Journal window: a tabbed book of what the character has met, earned, done and found.
 *
 * EXTENSION POINT: other modules add their own tab with `client.ui.registerJournalTab({ id, title, order, render })`
 * (see JournalTabDef in ../types). A quests module registers "Quests" this way; `openPanel('journal', { tab: 'quests' })`
 * opens the journal on a given tab.
 */
import type { Entity } from '../../../core/entity';
import type { Game } from '../../../core/game';
import { biomes, boons, creatures, items as itemDefs } from '../../../content';
import { describeMods, scaleMods } from '../../../sim/progression/describe';
import type { PlayerComponent } from '../../../sim/progression/types';
import type { UiContext } from '../context';
import { h, icon } from '../dom';
import { cssColor, levelTone, titleCase } from '../format';
import { POI_ICONS } from '../minimap';
import type { JournalTabDef, PanelContext, PanelDef } from '../types';
import { emptyNote, pair, tabRow } from './common';
import { FAMILY_ICONS, TAME_HINT_KILLS, buildBestiary, buildStatistics, groupDiscoveries } from './journal-data';

/** The journal's tabs. Shared with the UI shell, which exposes `add` as UiApi.registerJournalTab. */
export interface JournalTabs {
  list(): JournalTabDef[];
  /** Add a tab or replace the one with the same id. */
  add(tab: JournalTabDef): void;
}

export function createJournalTabs(): JournalTabs {
  const tabs: JournalTabDef[] = [];
  return {
    list: () => [...tabs].sort((a, b) => (a.order ?? 100) - (b.order ?? 100)),
    add(tab: JournalTabDef): void {
      const at = tabs.findIndex((t) => t.id === tab.id);
      if (at >= 0) tabs[at] = tab;
      else tabs.push(tab);
    },
  };
}

const SILHOUETTE = '#2c3549';

function living(ctx: PanelContext): { game: Game; player: Entity; pc: PlayerComponent } | null {
  const game = ctx.game;
  const player = game?.player;
  const pc = player?.player;
  return game && player && pc ? { game, player, pc } : null;
}

function bestiaryTab(container: HTMLElement, ctx: PanelContext): void {
  const s = living(ctx);
  if (!s) return;
  const zone = s.game.world.generator.zoneAt(s.player.pos.x, s.player.pos.z);
  const book = buildBestiary(s.pc.bestiary, creatures.all(), zone.biome);
  const biomeName = biomes.find(zone.biome)?.name ?? titleCase(zone.biome);
  container.append(h('p', 'ra-note', `${book.known.length} of ${creatures.size} creatures recorded. Defeat a creature to add it; defeat it ${TAME_HINT_KILLS} times to learn what it eats.`));
  if (book.known.length) {
    const grid = h('div', 'ra-jr-grid');
    for (const entry of book.known) {
      const def = entry.def;
      const [iconId, fallback] = FAMILY_ICONS[def.family] ?? FAMILY_ICONS.beast;
      const tint = def.colors ? Object.values(def.colors)[0] : undefined;
      const food = entry.tameFood ? itemDefs.find(entry.tameFood)?.name ?? titleCase(entry.tameFood) : null;
      const rank = def.rank && def.rank !== 'normal' ? ` · ${titleCase(def.rank)}` : '';
      const card = h('div', 'ra-jr-card',
        icon(iconId, tint !== undefined ? cssColor(tint) : fallback, 38),
        h('div', 'ra-jr-cardtext',
          h('div', 'ra-jr-name', def.name),
          h('div', 'ra-jr-meta', `${titleCase(def.family)}${rank} · defeated ${entry.kills}`),
          def.description ? h('div', 'ra-jr-desc', def.description) : null,
          food ? h('div', 'ra-jr-tame', icon('paw', '#74d268', 14), `Can be tamed with ${food}.`) : null,
          entry.killsToHint > 0 ? h('div', 'ra-jr-hint', `Defeat ${entry.killsToHint} more to learn how to tame it.`) : null));
      card.dataset.creature = def.key;
      grid.append(card);
    }
    container.append(h('h3', 'ra-heading', 'Recorded'), grid);
  }
  if (book.unknown.length) {
    const grid = h('div', 'ra-jr-grid');
    for (const def of book.unknown) {
      const [iconId] = FAMILY_ICONS[def.family] ?? FAMILY_ICONS.beast;
      const card = h('div', 'ra-jr-card ra-jr-unknown', icon(iconId, SILHOUETTE, 38),
        h('div', 'ra-jr-cardtext', h('div', 'ra-jr-name', '???'), h('div', 'ra-jr-meta', `Unknown ${def.family}`), h('div', 'ra-jr-desc', `Something that lives in the ${biomeName.toLowerCase()}.`)));
      card.dataset.unknown = def.key;
      grid.append(card);
    }
    container.append(h('h3', 'ra-heading', `Not yet met in ${zone.name}`), grid);
  }
  if (!book.known.length && !book.unknown.length) container.append(emptyNote('Nothing recorded yet.'));
}

function boonsTab(container: HTMLElement, ctx: PanelContext): void {
  const s = living(ctx);
  if (!s) return;
  const owned = boons.all().filter((b) => s.game.progression.boonStacks(s.player, b.key) > 0);
  if (!owned.length) {
    container.append(emptyNote('No boons yet. Free a land from its Warden and its beacon will grant you one, for good.'));
    return;
  }
  container.append(h('p', 'ra-note', 'Boons are permanent. They work in every land and with every class.'));
  const grid = h('div', 'ra-jr-grid');
  for (const boon of owned) {
    const stacks = s.game.progression.boonStacks(s.player, boon.key);
    const max = boon.maxStacks ?? 1;
    const card = h('div', 'ra-jr-card', icon(boon.icon, '#ffc27a', 38),
      h('div', 'ra-jr-cardtext',
        h('div', 'ra-jr-name', boon.name, max > 1 ? h('span', 'ra-chip', `${stacks} / ${max}`) : null),
        h('div', 'ra-jr-effect', describeMods(scaleMods(boon.mods, stacks))),
        h('div', 'ra-jr-desc', boon.description)));
    card.dataset.boon = boon.key;
    grid.append(card);
  }
  container.append(grid);
}

function statisticsTab(container: HTMLElement, ctx: PanelContext): void {
  const s = living(ctx);
  if (!s) return;
  const cols = h('div', 'ra-jr-stats');
  for (const group of buildStatistics(s.pc.counters)) {
    const box = h('div', 'ra-jr-statgroup', h('h3', 'ra-heading', group.title));
    for (const row of group.rows) {
      const el = pair(row.label, row.value);
      el.dataset.counter = row.key;
      box.append(el);
    }
    cols.append(box);
  }
  container.append(cols);
}

function discoveriesTab(container: HTMLElement, ctx: PanelContext): void {
  const s = living(ctx);
  if (!s) return;
  const gen = s.game.world.generator;
  const lands = groupDiscoveries(s.pc.discovered, (id) => gen.zoneById(id), (id) => gen.poiDetail(id)?.poi);
  if (!lands.length) {
    container.append(emptyNote('The map is still blank. Walk, and it fills in.'));
    return;
  }
  let places = 0;
  for (const land of lands) places += land.places.length;
  container.append(h('p', 'ra-note', `${lands.length} land${lands.length === 1 ? '' : 's'} and ${places} place${places === 1 ? '' : 's'} found.`));
  const list = h('div', 'ra-jr-lands');
  for (const land of lands) {
    const zone = land.zone;
    const known = s.pc.discovered[zone.id] === 1;
    const level = s.game.progression.effectiveZoneLevel(zone.level, s.player);
    const tone = h('span', 'ra-tone', `Level ${level}`);
    tone.style.setProperty('--tone', `var(--ra-tone-${levelTone(level, s.pc.level)})`);
    const freed = s.pc.liberated[zone.id] === 1;
    const head = h('div', 'ra-jr-landhead',
      icon(freed ? 'torch' : 'flag', freed ? '#ffd24a' : cssColor(biomes.find(zone.biome)?.mapColor ?? 0xf0e4c8), 22),
      h('span', 'ra-jr-name', known ? zone.name : 'Uncharted land'),
      h('span', 'ra-jr-meta', `${biomes.find(zone.biome)?.name ?? titleCase(zone.biome)} · `, tone, freed ? ' · Freed' : ''));
    const box = h('div', 'ra-jr-land', head);
    box.dataset.zone = zone.id;
    if (land.places.length) {
      const row = h('div', 'ra-jr-places');
      for (const poi of land.places) {
        const [iconId, color] = POI_ICONS[poi.type] ?? POI_ICONS.landmark;
        row.append(h('span', 'ra-jr-place', icon(iconId, color, 16), poi.name));
      }
      box.append(row);
    } else box.append(h('div', 'ra-jr-hint', 'No places found here yet.'));
    list.append(box);
  }
  container.append(list);
}

/** The four built-in tabs. */
export function registerBuiltInJournalTabs(tabs: JournalTabs): void {
  tabs.add({ id: 'bestiary', title: 'Bestiary', order: 10, render: bestiaryTab });
  tabs.add({ id: 'boons', title: 'Boons', order: 20, render: boonsTab });
  tabs.add({ id: 'statistics', title: 'Statistics', order: 30, render: statisticsTab });
  tabs.add({ id: 'discoveries', title: 'Discoveries', order: 40, render: discoveriesTab });
}

export function journalPanel(ui: UiContext, tabs: JournalTabs): PanelDef {
  let current = 'bestiary';
  return {
    id: 'journal',
    title: 'Journal',
    icon: 'book',
    hotkey: 'KeyJ',
    blocking: true,
    width: 'wide',
    render(container: HTMLElement, ctx: PanelContext): void {
      if (!living(ctx)) {
        container.append(emptyNote('No character is in the world.'));
        return;
      }
      const list = tabs.list();
      const asked = ctx.data?.tab;
      if (typeof asked === 'string' && list.some((t) => t.id === asked)) current = asked;
      if (!list.some((t) => t.id === current)) current = list[0]?.id ?? '';
      const body = h('div', 'ra-jr-body');
      const show = (id: string): void => {
        current = id;
        body.replaceChildren();
        body.dataset.tab = id;
        try {
          list.find((t) => t.id === id)?.render(body, ctx);
        } catch (err) {
          console.error(`[ui] journal tab "${id}" failed to render`, err);
          body.replaceChildren(h('p', 'ra-note ra-bad', 'This page could not be shown.'));
        }
      };
      container.append(h('div', 'ra-journal', tabRow(ui, list.map((t) => [t.id, t.title] as const), current, show).el, body));
      show(current);
    },
  };
}
