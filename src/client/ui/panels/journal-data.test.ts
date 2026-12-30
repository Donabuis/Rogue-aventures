import { describe, expect, it } from 'vitest';
import type { CreatureDef } from '../../../sim/creatures/types';
import type { Poi, ZoneInfo } from '../../../sim/world/types';
import { TAME_HINT_KILLS, buildBestiary, buildStatistics, groupDiscoveries } from './journal-data';
import { createJournalTabs } from './journal';

const creature = (key: string, biomes: Record<string, number>, tame?: string): CreatureDef => ({
  key, name: key[0]!.toUpperCase() + key.slice(1), family: 'beast', temperament: 'neutral', model: 'x', scale: 1, body: { radius: 0.4, height: 1 },
  locomotion: 'ground', stats: {}, speed: 5, abilities: [], behavior: 'melee', aggroRange: 8, leashRange: 30, loot: 'none', xp: 1, biomes, group: [1, 1],
  ...(tame ? { tame: { food: tame, difficulty: 1 } } : {}),
});

describe('buildBestiary', () => {
  const all = [creature('hare', { meadow: 5 }, 'berries'), creature('wolf', { forest: 3 }, 'raw_meat'), creature('boar', { meadow: 2 }), creature('newt', { bog: 1 }), creature('lynx', { meadow: 1 }, 'fish')];

  it('lists defeated creatures, most defeated first, and reveals the taming food after enough kills', () => {
    const book = buildBestiary({ hare: TAME_HINT_KILLS, wolf: 2, boar: 9 }, all, 'meadow');
    expect(book.known.map((e) => e.def.key)).toEqual(['boar', 'hare', 'wolf']);
    expect(book.known[0]).toMatchObject({ kills: 9, tameFood: null, killsToHint: 0 });
    expect(book.known[1]).toMatchObject({ tameFood: 'berries', killsToHint: 0 });
    expect(book.known[2]).toMatchObject({ tameFood: null, killsToHint: TAME_HINT_KILLS - 2 });
  });

  it('shows only the current biome as unknown silhouettes', () => {
    const book = buildBestiary({ hare: 1 }, all, 'meadow');
    expect(book.unknown.map((d) => d.key)).toEqual(['boar', 'lynx']);
    expect(buildBestiary({}, all, null).unknown).toEqual([]);
  });
});

describe('buildStatistics', () => {
  it('labels and formats the lifetime counters', () => {
    const groups = buildStatistics({ kills: 1234, playtime: 3 * 3600 + 12 * 60, distance: 15250, distanceWalked: 640.7, highestFall: 18.6, questsDone: 4 });
    const rows = Object.fromEntries(groups.flatMap((g) => g.rows).map((r) => [r.key, r]));
    expect(rows.kills).toMatchObject({ label: 'Enemies defeated', value: '1,234' });
    expect(rows.playtime?.value).toBe('3h 12m');
    expect(rows.distance?.value).toBe('15.2 km');
    expect(rows.distanceWalked?.value).toBe('640 m');
    expect(rows.highestFall?.value).toBe('18 m');
    expect(rows.deaths?.value).toBe('0');
    expect(groups[groups.length - 1]).toMatchObject({ title: 'Other', rows: [{ key: 'questsDone', label: 'Quests Done', value: '4' }] });
    expect(buildStatistics({}).map((g) => g.title)).toEqual(['Battle', 'Travel', 'Craft']);
  });
});

describe('groupDiscoveries', () => {
  const zone = (id: string, name: string, level: number): ZoneInfo => ({ id, name, biome: 'meadow', level, center: { x: 0, z: 0 }, radius: 200, safe: false });
  const zones: Record<string, ZoneInfo> = { 'z:0:0': zone('z:0:0', 'Home', 1), 'z:1:0': zone('z:1:0', 'Far', 8), 'z:2:0': zone('z:2:0', 'Unseen', 4) };
  const poi = (id: string, name: string, zoneId: string): Poi => ({ id, name, type: 'camp', x: 0, y: 0, z: 0, radius: 5, zoneId, level: 1 });
  const pois: Record<string, Poi> = { 'poi:a': poi('poi:a', 'Zeta Camp', 'z:0:0'), 'poi:b': poi('poi:b', 'Alpha Camp', 'z:0:0'), 'poi:c': poi('poi:c', 'Lone Tower', 'z:2:0') };

  it('groups places under their land, ordered by level, with places by name', () => {
    const lands = groupDiscoveries({ 'z:1:0': 1, 'poi:a': 1, 'z:0:0': 1, 'poi:b': 1, 'poi:c': 1, 'poi:gone': 1 }, (id) => zones[id], (id) => pois[id]);
    expect(lands.map((l) => l.zone.name)).toEqual(['Home', 'Unseen', 'Far']);
    expect(lands[0]!.places.map((p) => p.name)).toEqual(['Alpha Camp', 'Zeta Camp']);
    expect(lands[1]!.places.map((p) => p.name)).toEqual(['Lone Tower']);
    expect(lands[2]!.places).toEqual([]);
  });
});

describe('journal tabs', () => {
  it('orders tabs and replaces a tab registered again under the same id', () => {
    const tabs = createJournalTabs();
    const render = (): void => {};
    tabs.add({ id: 'bestiary', title: 'Bestiary', order: 10, render });
    tabs.add({ id: 'notes', title: 'Notes', render });
    tabs.add({ id: 'quests', title: 'Quests', order: 5, render });
    expect(tabs.list().map((t) => t.id)).toEqual(['quests', 'bestiary', 'notes']);
    tabs.add({ id: 'notes', title: 'Field Notes', order: 1, render });
    expect(tabs.list().map((t) => t.title)).toEqual(['Field Notes', 'Quests', 'Bestiary']);
  });
});
