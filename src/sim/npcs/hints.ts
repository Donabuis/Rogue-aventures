import type { Game } from '../../core/game';
import { biomes, creatures } from '../../content';
import type { CreatureDef } from '../creatures/types';
import { landPlaces } from '../world/structures';
import type { Poi, ZoneInfo } from '../world/types';

/** Directions and advice about a land, generated from what really stands and lives in it. */

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

/** Compass word for the way from one column to another (-Z is north, +X is east). */
export function compassWord(fromX: number, fromZ: number, toX: number, toZ: number): string {
  const bearing = Math.atan2(toX - fromX, fromZ - toZ);
  return COMPASS[((Math.round(bearing / (Math.PI / 4)) % 8) + 8) % 8] as string;
}

/** "to the north-east, about 180 paces from here". */
export function wayTo(from: { x: number; z: number }, to: { x: number; z: number }): string {
  const paces = Math.max(10, Math.round(Math.hypot(to.x - from.x, to.z - from.z) / 10) * 10);
  return `to the ${compassWord(from.x, from.z, to.x, to.z)}, about ${paces} paces from here`;
}

const listWords = (words: readonly string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1] as string}`);

const PLACE_REMARK: Partial<Record<Poi['type'], string>> = {
  camp: 'Something ill-tempered has made its camp there.',
  ruin: 'Old walls, older secrets, and usually a chest somebody forgot.',
  shrine: 'Travellers leave it a moment of quiet and come away stronger.',
  tower: 'Climb it once and you will understand the whole land.',
  landmark: 'Nobody knows who raised the stones. Nobody likes to ask them, either.',
  treasure: 'Rumour has it something was buried there. Rumour also has a shovel to sell you.',
  mine: 'Good ore, if you bring a pick and do not mind the dark.',
  grove: 'The herbs grow thick there, and so do the things that eat them.',
  waystone: 'Lay a hand on it and it will know you ever after.',
};

export type LandTopic = 'overview' | 'dungeons' | 'warden' | 'places' | 'wildlife';

export interface Hint {
  text: string;
  /** The points of interest the text speaks of. */
  places: Poi[];
}

/** `round` steps through the smaller places when the player asks again. */
export function landHint(game: Game, settlement: Poi, topic: LandTopic, round = 0): Hint {
  const gen = game.world.generator;
  const zone = gen.zoneById(settlement.zoneId) ?? gen.zoneAt(settlement.x, settlement.z);
  switch (topic) {
    case 'overview': return overview(game, zone);
    case 'dungeons': return dungeons(game, zone, settlement);
    case 'warden': return warden(game, zone, settlement);
    case 'places': return places(game, zone, settlement, round);
    case 'wildlife': return wildlife(game, zone);
  }
}

function overview(game: Game, zone: ZoneInfo): Hint {
  const level = game.progression.effectiveZoneLevel(zone.level, game.player);
  const mine = game.player?.player?.level ?? 1;
  const biome = biomes.find(zone.biome)?.name.toLowerCase() ?? zone.biome;
  const advice = level >= mine + 4 ? 'You are not ready for its worst corners. Tread carefully.'
    : level <= mine - 4 ? 'Little out there should trouble you any more.' : 'About right for the likes of you, I would say.';
  const state = game.wardens.isLiberated(zone.id) ? ' The beacon is lit again, and you can feel it in the air.' : '';
  return { text: `You are in ${zone.name}, ${/^[aeiou]/.test(biome) ? 'an' : 'a'} ${biome} land. Folk of level ${level} hold their own here. ${advice}${state} What would you know?`, places: [] };
}

function dungeons(game: Game, zone: ZoneInfo, here: Poi): Hint {
  const list = landPlaces(game.world.generator, zone).dungeons.slice().sort((a, b) => near(here, a) - near(here, b)).slice(0, 3);
  if (!list.length) return { text: 'No old halls under this land that I ever heard of. Count yourself lucky.', places: [] };
  const parts = list.map((d) => {
    const quiet = game.flags[`cleared:${d.id}`] ? ' It has been quiet since you went down there.' : '';
    return `${d.name} lies ${wayTo(here, d)}, trouble enough for level ${game.progression.effectiveZoneLevel(d.level, game.player)}.${quiet}`;
  });
  return { text: `${parts.join(' ')} The way to the deepest door is always locked, but the key is never far.`, places: list };
}

function warden(game: Game, zone: ZoneInfo, here: Poi): Hint {
  const land = landPlaces(game.world.generator, zone);
  if (!land.lair) return { text: 'No Warden holds this land, and we are grateful for it.', places: [] };
  const name = creatures.find(game.wardens.wardenOf(zone.id))?.name;
  const way = `${land.lair.name} lies ${wayTo(here, land.lair)}.`;
  if (game.wardens.isLiberated(zone.id)) return { text: `${way} ${name ?? 'The Warden'} is gone from it, thanks to you. Only the beacon keeps watch there now.`, places: [land.lair] };
  const woken = land.dungeons.some((d) => game.flags[`cleared:${d.id}`]);
  const altar = woken ? 'They say its altar has begun to glow. It is waiting for you.' : 'Its altar sleeps until someone clears one of the dungeons of this land.';
  return { text: `${way} That is where ${name ?? 'the Warden'} keeps our beacon cold. ${altar}`, places: [land.lair] };
}

function places(game: Game, zone: ZoneInfo, here: Poi, round: number): Hint {
  const land = landPlaces(game.world.generator, zone);
  const seen = game.player?.player?.discovered ?? {};
  const fresh = [...land.minor, ...land.waystones].sort((a, b) => (seen[a.id] ?? 0) - (seen[b.id] ?? 0) || near(here, a) - near(here, b));
  if (!fresh.length) return { text: 'Grass, sky, and a good deal of walking. That is all there is out there.', places: [] };
  const at = (round * 2) % fresh.length;
  const told = fresh.slice(at, at + 2);
  return { text: told.map((p) => `${p.name} is ${wayTo(here, p)}. ${PLACE_REMARK[p.type] ?? ''}`.trim()).join(' '), places: told };
}

function wildlife(game: Game, zone: ZoneInfo): Hint {
  const level = game.progression.effectiveZoneLevel(zone.level, game.player);
  const local = creatures.all()
    .filter((c) => (c.biomes[zone.biome] ?? 0) > 0 && (c.habitat ?? 'surface') === 'surface' && (c.minLevel ?? 0) <= level && c.rank !== 'boss')
    .sort((a, b) => (b.biomes[zone.biome] as number) - (a.biomes[zone.biome] as number));
  const names = (list: CreatureDef[]): string => listWords(list.map((c) => `the ${c.name}`));
  const calm = local.filter((c) => c.temperament === 'passive' || c.temperament === 'skittish').slice(0, 2);
  const fierce = local.filter((c) => c.temperament === 'aggressive' && c.rank !== 'champion' && c.time !== 'night').slice(0, 2);
  const nightly = local.find((c) => c.temperament === 'aggressive' && c.time === 'night');
  const legend = local.find((c) => c.rank === 'champion');
  const parts: string[] = [];
  if (calm.length) parts.push(`You will meet ${names(calm)}; ${calm.length > 1 ? 'they mean' : 'it means'} no harm.`);
  if (fierce.length) parts.push(`Be ready for ${names(fierce)}, though. ${fierce.length > 1 ? 'Those come' : 'That one comes'} for you on sight.`);
  if (nightly) parts.push(`After dark, listen for the ${nightly.name}.`);
  if (legend) parts.push(`And if you ever cross ${legend.name}, either be very good or be very fast.`);
  return { text: parts.length ? parts.join(' ') : 'Hardly a creature stirs here. That worries me more than teeth would.', places: [] };
}

const near = (a: Poi, b: Poi): number => Math.hypot(a.x - b.x, a.z - b.z);
