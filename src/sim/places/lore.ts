import type { Game } from '../../core/game';
import { hash32, hash3 } from '../../core/rng';
import { landPlaces } from '../world/structures';
import type { Poi, ZoneInfo } from '../world/types';
import type { PlacesContext, Reward } from './shared';
import type { Inscription, LoreEntry, PlacesApi } from './types';

/**
 * RUNE STONES. Each carries a short inscription built from its position: an opening, a middle and
 * sometimes a close, on one of four subjects (the beacons going dark, the Wardens, the first
 * Kindlers, the land's own past). Names of real places in the land are worked in.
 *
 * Slots: {land} {town} {lair} {delve} are places; {who} {year} {thing} are drawn from the lists below.
 */
interface Subject {
  titles: readonly string[];
  open: readonly string[];
  middle: readonly string[];
  close: readonly string[];
}

const WHO = ['Ansa', 'Torvik', 'Old Merrin', 'the ferryman\'s twins', 'Ilse of the Ropes', 'Captain Doun', 'a smith named Hob', 'Yevane', 'the bell-ringer', 'Pell the Younger'] as const;
const YEAR = ['the ninth winter', 'the year of two harvests', 'the long autumn', 'the night of the red moon', 'the spring without birds', 'the third year of smoke'] as const;
const THING = ['a cup of lamp oil', 'one glove', 'a candle stub', 'the last dry matches', 'a coil of rope', 'three names', 'a cracked bell', 'a child\'s lantern'] as const;

const SUBJECTS: readonly Subject[] = [
  {
    titles: ['On the Dark', 'The Last Watch', 'When the Beacon Failed', 'A Tally of Nights'],
    open: [
      'In {year} the beacon of {land} burned blue, then low, then not at all.',
      'We thought the wind had put the beacon out. We climbed up with {thing} and found no wind.',
      'The beacon did not die. It was drunk, slowly, like water through sand.',
      'From {town} we counted eleven fires on the horizon. By morning we counted four.',
      '{who} kept the last watch over {land}, and wrote down each light as it went.',
    ],
    middle: [
      'After that the paths moved at night, and nobody would say so aloud.',
      'The dark does not chase you. It waits where you were going to rest.',
      'The animals knew before we did. The dogs of {town} would not face the hill.',
      'We burned the doors, then the carts, then the good chairs. It is not the same light.',
      'Those who slept near {lair} woke speaking of a door under the world.',
    ],
    close: [
      'If you can read this, there is light enough to begin again.',
      'Leave something burning for whoever comes after.',
      'Count the fires when you pass. Tell someone the number.',
      'It can be lit. We were too few, that is all.',
    ],
  },
  {
    titles: ['Of the Warden', 'Do Not Bargain', 'What Sits at the Altar', 'A Warning in Haste'],
    open: [
      'The Warden of {land} was set to guard the flame. Nobody told it when to stop.',
      '{who} went up to {lair} with {thing} and an apology. The Warden took both.',
      'It was not always cruel. My grandmother brought it bread at {lair}.',
      'Before the dark, the Wardens bowed to whoever carried a lit torch.',
      'A Warden does not sleep. It only faces the other way, and in {year} it turned round.',
    ],
    middle: [
      'It keeps the light it swallowed. You can see it between the plates when it is angry.',
      'Watch its feet and not its eyes. The ground tells the truth first.',
      'It will not leave its ring of stones. We have tried running, and that much is so.',
      'Down in {delve} they still wear its mark, and they are proud of it.',
      'It fears nothing but an answer. Call it by its altar and stand your ground.',
    ],
    close: [
      'Strike when it is tired of you.',
      'When it falls, do not cheer. Light the beacon first.',
      'Forgive it afterwards, if you have time.',
      'Go fed, go rested, go twice if you must.',
    ],
  },
  {
    titles: ['The First Kindlers', 'Seven Went Out', 'A Kindler\'s Oath', 'Embers Carried'],
    open: [
      'The first Kindlers were not heroes. They were lamplighters who had run out of street.',
      'Seven set out from {town} with one flame between them, passed from hand to hand.',
      '{who} was the first of us in {land}, and carried {thing} and nothing else of use.',
      'A Kindler owns no land and owes no lord. A Kindler owes one fire to every hill.',
      'They asked {who} why. The answer is carved here: because it was my turn.',
    ],
    middle: [
      'They slept in a ring, feet to the fire, and whoever woke cold fed it.',
      'What they learned in one land they carried into the next. That was the whole secret.',
      'Two of them lie below {delve}. The key was left where a friend would look.',
      'They touched each waystone as you would a neighbour\'s shoulder, so that it would know them again.',
      'In {year} they lit three beacons in one night, and the frost drew back a mile.',
    ],
    close: [
      'The flame remembers every hand.',
      'You are not late. You are next.',
      'Walk toward the dark places. Someone has to be seen there.',
      'If your light goes out, borrow. If you have light, lend.',
    ],
  },
  {
    titles: ['A Local Matter', 'Boundary Stone', 'Of {land}', 'Set Down in Plain Words'],
    open: [
      'This land was called {land} before there was anyone to call it so.',
      'Here {who} and {who2} settled their quarrel, in {year}, over {thing}.',
      '{town} was built where a cart broke. The cart was going somewhere better, they say.',
      'These stones were raised in {year}, and it rained the entire time.',
      'We dug {delve} for the stone, then for the silver, and then we should have stopped.',
    ],
    middle: [
      'The well at {town} was dug by {who}, who struck water on the last day of a wager.',
      'Lost travellers may follow the lanterns to {town}. Lost lanterns are to be returned.',
      'Every midsummer the young people race from here to {lair} and back. Fewer run it now.',
      'What {who} buried beneath the third stone is nobody\'s business and is not worth digging for.',
      'The road was straight once. The hill objected.',
    ],
    close: [
      'Rest here a while. The stone does not mind.',
      'Mind the step.',
      'Paid for by the people of {town}, who would like that remembered.',
      'Tend the small fires and the great ones follow.',
    ],
  },
];

/** The inscription on the stone at a position. A pure function of the world seed and the position. */
export function inscribe(game: Game, x: number, y: number, z: number): Inscription {
  const gen = game.world.generator;
  const zone = gen.zoneAt(x, z);
  const { settlement, lair, dungeons } = landPlaces(gen, zone);
  let h = hash3(game.seed ^ 0x52554e45, x, y, z);
  const pick = <T>(items: readonly T[]): T => {
    h = hash32(h + 0x9e3779b9);
    return items[h % items.length] as T;
  };
  const subject = pick(SUBJECTS);
  const who = pick(WHO);
  const slots: Record<string, string> = {
    land: zone.name,
    town: settlement?.name ?? 'the old harbour',
    lair: lair?.name.replace(/^The /, 'the ') ?? 'the Warden\'s ring',
    delve: dungeons.length ? pick(dungeons).name : 'the old cellars',
    who,
    who2: pick(WHO.filter((w) => w !== who)),
    year: pick(YEAR),
    thing: pick(THING),
  };
  const fill = (text: string): string => {
    const s = text.replace(/\{(\w+)\}/g, (_, name: string) => slots[name] ?? '');
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const title = fill(pick(subject.titles));
  const lines = [fill(pick(subject.open)), fill(pick(subject.middle))];
  if (pick([0, 1, 2]) > 0) lines.push(fill(pick(subject.close)));
  return { title, lines };
}

/** Paid for reading a stone, and once more, times the number of stones, for reading all of a land's. */
const READ_REWARD: Reward = { discoveries: 1, gold: 0 };
const LAND_GOLD = 12;

export type Runes = Pick<PlacesApi, 'inscriptionAt' | 'lore' | 'loreTotal'> & {
  save(): LoreEntry[];
  load(data: LoreEntry[] | undefined): void;
  dispose(): void;
};

export function createRunes(ctx: PlacesContext): Runes {
  const { game } = ctx;
  const gen = game.world.generator;
  let found: LoreEntry[] = [];

  function stonesOf(zone: ZoneInfo): Poi[] {
    return landPlaces(gen, zone).all.filter((p) => ctx.markers(p.id).some((m) => m.type === 'lore'));
  }

  function loreTotal(zoneId: string): number {
    const zone = gen.zoneById(zoneId);
    return zone ? stonesOf(zone).length : 0;
  }

  const off = game.events.on('interact', ({ player, focus }) => {
    const b = focus.block;
    const pc = player.player;
    if (focus.kind !== 'rune' || !b || !pc) return;
    let entry = found.find((e) => e.x === b.x && e.y === b.y && e.z === b.z);
    const first = !entry;
    if (!entry) {
      const poi = ctx.poiOfBlock(b.x, b.y, b.z, 'lore');
      const zone = (poi && gen.zoneById(poi.zoneId)) ?? gen.zoneAt(b.x, b.z);
      entry = { zoneId: zone.id, x: b.x, y: b.y, z: b.z, day: game.time.day };
      found.push(entry);
      const level = game.progression.effectiveZoneLevel(zone.level, player);
      ctx.reward(player, level, READ_REWARD);
      const total = loreTotal(zone.id);
      const read = found.filter((e) => e.zoneId === zone.id).length;
      const flag = `loreLand:${zone.id}`;
      if (total > 0 && read >= total && !pc.flags[flag]) {
        pc.flags[flag] = 1;
        ctx.reward(player, level, { discoveries: total, gold: LAND_GOLD * total });
        ctx.toast(player, `You have read every rune stone of ${zone.name}.`, 'quest', 'book');
        ctx.sfx('quest_complete', player.pos);
        game.events.emit('place:loreComplete', { player, zoneId: zone.id });
      } else ctx.toast(player, `Inscription recorded (${read} of ${total} in ${zone.name}).`, 'quest', 'book');
    }
    ctx.sfx('discover', { x: b.x + 0.5, y: b.y + 0.5, z: b.z + 0.5 });
    if (player === game.player) game.events.emit('ui:open', { panel: 'inscription', data: { x: b.x, y: b.y, z: b.z } });
    game.events.emit('place:lore', { player, entry, first });
  });

  return {
    inscriptionAt: (x, y, z) => inscribe(game, x, y, z),
    lore: () => found,
    loreTotal,
    save: () => found,
    load(data): void {
      found = Array.isArray(data) ? data : [];
    },
    dispose: off,
  };
}
