/** Journal content without DOM: bestiary entries, readable statistics and discoveries grouped by land. */
import type { CreatureDef, CreatureFamily } from '../../../sim/creatures/types';
import { COUNTERS } from '../../../sim/progression/counters';
import type { Poi, ZoneInfo } from '../../../sim/world/types';
import { formatNumber, formatPlaytime, titleCase } from '../format';

/** Kills after which the bestiary reveals what a tameable creature eats. */
export const TAME_HINT_KILLS = 5;

export const FAMILY_ICONS: Record<CreatureFamily, [icon: string, color: string]> = {
  beast: ['paw', '#c9a06a'], bird: ['feather', '#9fd0ff'], insect: ['poison', '#b5d24a'], reptile: ['leather', '#6fb04a'],
  aquatic: ['drop', '#4c8fff'], plant: ['herb', '#74d268'], undead: ['skull', '#c5ccd8'], elemental: ['essence', '#ff9d4d'],
  construct: ['cube', '#9aa3b5'], humanoid: ['helmet', '#e8d5a8'], spirit: ['radiant', '#b9a6ff'], aberration: ['shadow', '#b76bff'],
  drake: ['fire', '#ef5a47'],
};

export interface BestiaryEntry {
  def: CreatureDef;
  kills: number;
  /** Item key of the taming food once it is revealed; null when not tameable or not yet known. */
  tameFood: string | null;
  /** Kills still needed before the taming food is revealed (0 when revealed or not tameable). */
  killsToHint: number;
}

export interface Bestiary {
  known: BestiaryEntry[];
  /** Creatures of the current biome the character has not defeated yet. */
  unknown: CreatureDef[];
}

/** Known creatures (most defeated first, then by name) and the still unknown natives of `biome`. */
export function buildBestiary(kills: Readonly<Record<string, number>>, all: readonly CreatureDef[], biome: string | null): Bestiary {
  const known: BestiaryEntry[] = [];
  const unknown: CreatureDef[] = [];
  for (const def of all) {
    const count = kills[def.key] ?? 0;
    if (count > 0) {
      const revealed = !!def.tame && count >= TAME_HINT_KILLS;
      known.push({ def, kills: count, tameFood: revealed ? (def.tame as { food: string }).food : null, killsToHint: def.tame && !revealed ? TAME_HINT_KILLS - count : 0 });
    } else if (biome && (def.biomes[biome] ?? 0) > 0) unknown.push(def);
  }
  known.sort((a, b) => b.kills - a.kills || a.def.name.localeCompare(b.def.name));
  return { known, unknown };
}

export interface CounterRow {
  key: string;
  label: string;
  value: string;
}

export interface CounterGroup {
  title: string;
  rows: CounterRow[];
}

const distance = (blocks: number): string => (blocks >= 1000 ? `${(Math.floor(blocks / 100) / 10).toFixed(1)} km` : `${Math.floor(blocks)} m`);

type Format = (value: number) => string;
const COUNTER_GROUPS: Array<[title: string, rows: Array<[key: string, label: string, format: Format]>]> = [
  ['Battle', [
    [COUNTERS.kills, 'Enemies defeated', formatNumber], [COUNTERS.killsElite, 'Elites defeated', formatNumber],
    [COUNTERS.killsChampion, 'Champions defeated', formatNumber], [COUNTERS.killsBoss, 'Wardens defeated', formatNumber],
    [COUNTERS.damageDealt, 'Damage dealt', formatNumber], [COUNTERS.damageTaken, 'Damage taken', formatNumber], [COUNTERS.deaths, 'Deaths', formatNumber],
  ]],
  ['Travel', [
    [COUNTERS.playtime, 'Time played', formatPlaytime], [COUNTERS.distance, 'Distance travelled', distance], ['distanceWalked', 'On foot', distance],
    ['distanceSwum', 'Swimming', distance], ['distanceClimbed', 'Climbing', distance], ['distanceGlided', 'Gliding', distance],
    ['distanceRidden', 'Riding', distance], ['distanceSailed', 'Sailing', distance], ['distanceFlown', 'Flying', distance],
    [COUNTERS.jumps, 'Jumps', formatNumber], [COUNTERS.highestFall, 'Highest fall survived', distance],
  ]],
  ['Craft', [
    [COUNTERS.itemsCrafted, 'Items crafted', formatNumber], [COUNTERS.blocksPlaced, 'Blocks placed', formatNumber],
    [COUNTERS.blocksRemoved, 'Blocks removed', formatNumber],
  ]],
];

/** Lifetime counters with readable labels. Counters no group knows are listed under "Other" by their key. */
export function buildStatistics(counters: Readonly<Record<string, number>>): CounterGroup[] {
  const seen = new Set<string>();
  const groups: CounterGroup[] = COUNTER_GROUPS.map(([title, rows]) => ({
    title,
    rows: rows.map(([key, label, format]) => {
      seen.add(key);
      return { key, label, value: format(counters[key] ?? 0) };
    }),
  }));
  const other = Object.keys(counters).filter((key) => !seen.has(key)).sort();
  if (other.length) groups.push({ title: 'Other', rows: other.map((key) => ({ key, label: titleCase(key), value: formatNumber(counters[key] ?? 0) })) });
  return groups;
}

export interface LandDiscoveries {
  zone: ZoneInfo;
  places: Poi[];
}

/**
 * Discovered ids grouped by land: every discovered zone, with the discovered places that lie in it. Places whose
 * land is not itself discovered still list under that land. Lands are ordered by level, then by name.
 */
export function groupDiscoveries(
  discovered: Readonly<Record<string, 1>>, zoneById: (id: string) => ZoneInfo | undefined, poiById: (id: string) => Poi | undefined,
): LandDiscoveries[] {
  const lands = new Map<string, LandDiscoveries>();
  const land = (zone: ZoneInfo): LandDiscoveries => {
    let entry = lands.get(zone.id);
    if (!entry) {
      entry = { zone, places: [] };
      lands.set(zone.id, entry);
    }
    return entry;
  };
  for (const id in discovered) {
    const zone = zoneById(id);
    if (zone) {
      land(zone);
      continue;
    }
    const poi = poiById(id);
    const home = poi ? zoneById(poi.zoneId) : undefined;
    if (poi && home) land(home).places.push(poi);
  }
  const out = [...lands.values()];
  for (const entry of out) entry.places.sort((a, b) => a.name.localeCompare(b.name));
  return out.sort((a, b) => a.zone.level - b.zone.level || a.zone.name.localeCompare(b.zone.name));
}
