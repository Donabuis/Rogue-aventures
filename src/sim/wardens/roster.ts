import { creatureBodySize } from '../creatures/content/creatures';
import type { CreatureDef, CreatureFamily } from '../creatures/types';
import type { StatKey } from '../stats/types';

/** One attack of a Warden and when its director may choose it. */
export interface KitEntry {
  ability: string;
  /** First phase (1 to 3) in which it is used. */
  phase: 1 | 2 | 3;
  weight: number;
  /** Gap to the player, surface to surface, in blocks. */
  min: number;
  max: number;
  /** Seconds the Warden is winded afterwards: the player's opening. */
  rest: number;
  /** Uses in a row by phase. Each one is announced and aimed afresh. */
  repeat?: readonly [number, number, number];
  /** Raises a guard that must be broken; `release` is the answer when it is not. */
  guard?: { release: string };
  /** Calls helpers: not used while enough of them are still standing. */
  summon?: true;
}

export interface WardenInfo {
  key: string;
  biome: string;
  name: string;
  title: string;
  description: string;
  /** What the player reads as phases 2 and 3 begin. */
  phaseLines: readonly [string, string];
  /** Main colour, for its effects and its portrait. */
  color: number;
  icon: string;
  kit: readonly KitEntry[];
  creature: CreatureDef;
}

type EntryExtra = Partial<Pick<KitEntry, 'repeat' | 'guard' | 'summon' | 'weight'>>;
const quick = (ability: string, max: number): KitEntry => ({ ability, phase: 1, weight: 3, min: 0, max, rest: 0.55 });
const heavy = (ability: string, phase: 1 | 2 | 3, min: number, max: number, rest: number, extra: EntryExtra = {}): KitEntry => ({ ability, phase, weight: 2.4, min, max, rest, ...extra });

interface Look {
  family: CreatureFamily;
  model: string;
  scale: number;
  colors: Record<string, number>;
  speed: number;
  stats: Partial<Record<StatKey, number>>;
}

function warden(info: Omit<WardenInfo, 'creature'>, look: Look): WardenInfo {
  return {
    ...info,
    creature: {
      key: info.key, name: info.name, description: info.description, family: look.family, temperament: 'aggressive', model: look.model, scale: look.scale,
      colors: look.colors, body: creatureBodySize(look.model, look.scale), locomotion: 'ground', stats: look.stats, speed: look.speed,
      abilities: info.kit.flatMap((k) => (k.guard ? [k.ability, k.guard.release] : [k.ability])), behavior: 'boss', aggroRange: 30, leashRange: 40, loot: `creature:${look.family}`,
      // Liberation pays its own XP on top of the kill. No biomes: the ambient spawner never places a Warden.
      xp: 0.5, biomes: {}, group: [1, 1], rank: 'boss', tags: ['warden'],
    },
  };
}

/**
 * The twelve Wardens, one for every biome that has lairs. Ocean lands have neither a lair nor a
 * settlement, so no Warden holds them.
 *
 * Stats are for level 1 and are multiplied by RANK_MUL.boss. Lighter Wardens move and strike faster.
 */
export const WARDENS: readonly WardenInfo[] = [
  warden({
    key: 'warden_orrowmane', biome: 'meadow', name: 'Orrowmane', title: 'the Unshorn', color: 0xf2b63c, icon: 'sun',
    description: 'A ram nobody ever caught, in a fleece nobody ever cut. The grass lies flat for a mile around the ring where it sleeps, and the flocks will not cross it.',
    phaseLines: ['Orrowmane lowers its head and does not lift it again.', 'Orrowmane shakes loose a hundred summers of wool and burrs.'],
    kit: [
      quick('w_orrow_sweep', 2.9),
      heavy('w_orrow_stampede', 1, 4, 13, 1.7, { repeat: [1, 2, 3], weight: 3 }),
      heavy('w_orrow_quake', 1, 0, 4, 1.6),
      heavy('w_orrow_upheaval', 1, 3, 17, 0.9, { repeat: [1, 1, 2] }),
      heavy('w_orrow_leap', 2, 5, 13, 1.5),
      heavy('w_orrow_call', 3, 0, 20, 0.6, { summon: true }),
    ],
  }, {
    family: 'beast', model: 'ram', scale: 3.1, speed: 6.4, colors: { wool: 0xe9d39a, body: 0x4a382a, horn: 0xb08a3a, accent: 0xf2b63c, belly: 0x6a5440, eyes: 0xffd24a },
    stats: { maxHp: 78, power: 10, armor: 4 },
  }),
  warden({
    key: 'warden_hethbough', biome: 'forest', name: 'Hethbough', title: 'the Rooted Throne', color: 0xd8662a, icon: 'nature',
    description: 'The first tree of the forest, crowned by the birds and crowned again by every autumn since. It has decided that the paths were a mistake.',
    phaseLines: ['Hethbough pulls a root free of the ground. Then another.', 'The forest floor starts to move the way Hethbough moves.'],
    kit: [
      quick('w_heth_limb', 3.4),
      heavy('w_heth_timber', 1, 0, 11, 1.7),
      heavy('w_heth_roots', 1, 2, 19, 1, { repeat: [2, 3, 4] }),
      heavy('w_heth_stride', 1, 5, 12, 1.5),
      heavy('w_heth_saplings', 2, 0, 20, 0.6, { summon: true }),
      heavy('w_heth_thicket', 3, 0, 17, 0.8, { repeat: [1, 1, 2] }),
    ],
  }, {
    family: 'plant', model: 'treant', scale: 1.5, speed: 5.4, colors: { body: 0x4a3426, belly: 0x6a4c34, leaf: 0xc8541f, accent: 0xe09a3a, eyes: 0xffc84a },
    stats: { maxHp: 82, power: 10, armor: 6 },
  }),
  warden({
    key: 'warden_veshtal', biome: 'pinewood', name: 'Veshtal', title: 'Antlers of the Long Night', color: 0x7a6ae0, icon: 'moon',
    description: 'A stag that walked into the pines one dusk and kept the dusk. Woodcutters count the lights between its antlers and go home if the number is odd.',
    phaseLines: ['The lights in Veshtal\'s antlers go out one by one.', 'It is noon. It is also midnight. Veshtal prefers midnight.'],
    kit: [
      quick('w_vesh_rake', 3),
      heavy('w_vesh_charge', 1, 4, 14, 1.6, { repeat: [1, 2, 2], weight: 3 }),
      heavy('w_vesh_needles', 1, 4, 17, 1),
      heavy('w_vesh_dark', 1, 0, 19, 1.1, { repeat: [1, 3, 4] }),
      heavy('w_vesh_hunt', 2, 0, 20, 0.6, { summon: true }),
      heavy('w_vesh_eclipse', 3, 0, 6, 2),
    ],
  }, {
    family: 'spirit', model: 'stag', scale: 2, speed: 7, colors: { body: 0x272c3c, belly: 0x434c66, accent: 0x7a6ae0, antler: 0xa8e6da, eyes: 0xb0fff0 },
    stats: { maxHp: 74, power: 10, armor: 2, resist: 6 },
  }),
  warden({
    key: 'warden_ulmgrath', biome: 'tundra', name: 'Ulmgrath', title: 'the Slow Winter', color: 0x7fd6ff, icon: 'frost',
    description: 'It is not cruel. It moves the way glaciers do, and things that do not get out of the way are kept, perfectly, for a very long time.',
    phaseLines: ['Ulmgrath breathes in. The braziers burn low.', 'Frost runs up the walls as Ulmgrath stops being slow.'],
    kit: [
      quick('w_ulm_fist', 3.1),
      heavy('w_ulm_freeze', 1, 0, 6, 2, { weight: 3 }),
      heavy('w_ulm_breath', 1, 0, 7.5, 1.5),
      heavy('w_ulm_slam', 1, 5, 13, 1.5),
      heavy('w_ulm_hail', 1, 5, 19, 0.9, { repeat: [1, 2, 2] }),
      heavy('w_ulm_furrow', 2, 2, 14, 1.4, { repeat: [1, 2, 3] }),
    ],
  }, {
    family: 'humanoid', model: 'yeti', scale: 2, speed: 5.6, colors: { body: 0xd6e8f4, belly: 0x86aec8, accent: 0x5fc4ff, horn: 0x3a4a62, eyes: 0x9ff0ff },
    stats: { maxHp: 82, power: 10, armor: 4, resist: 4 },
  }),
  warden({
    key: 'warden_karrundel', biome: 'alpine', name: 'Karrundel', title: 'the Avalanche', color: 0xb8d4e8, icon: 'stone',
    description: 'A shrine guardian that outlived the shrine, the pass and the people who built both. Its orders were to let nothing by, and nobody is left to change them.',
    phaseLines: ['Karrundel sets its feet, and the hall leans.', 'Something breaks loose inside Karrundel, and keeps rolling.'],
    kit: [
      quick('w_karr_fist', 3.2),
      heavy('w_karr_rocks', 1, 5, 19, 1),
      heavy('w_karr_avalanche', 1, 0, 14, 1.9),
      heavy('w_karr_roll', 1, 5, 14, 1.6, { repeat: [1, 1, 2] }),
      heavy('w_karr_patience', 2, 0, 20, 0.4, { guard: { release: 'w_karr_shatter' }, weight: 3 }),
    ],
  }, {
    family: 'construct', model: 'golem', scale: 2, speed: 5.2, colors: { body: 0x707a8c, belly: 0xa4aebc, accent: 0xe4f2ff, core: 0x4cc0ff, eyes: 0x8fe0ff },
    stats: { maxHp: 76, power: 10.5, armor: 10 },
  }),
  warden({
    key: 'warden_ozzamir', biome: 'desert', name: 'Ozzamir', title: 'the Buried Sun', color: 0xffc23a, icon: 'crown',
    description: 'Long ago it rolled the sun under the dunes to keep it safe, and forgot why. The sand over its pit is warm at midnight.',
    phaseLines: ['Light leaks from the seams of Ozzamir\'s shell.', 'Ozzamir opens its wings. There is a second sun in the pit.'],
    kit: [
      quick('w_ozz_horn', 2.9),
      heavy('w_ozz_lance', 1, 2, 16, 1.5, { repeat: [1, 2, 3], weight: 3 }),
      heavy('w_ozz_glass', 1, 0, 17, 0.9, { repeat: [1, 1, 2] }),
      heavy('w_ozz_burrow', 1, 4, 14, 1.6),
      heavy('w_ozz_noon', 2, 0, 6, 2),
      heavy('w_ozz_embers', 3, 2, 17, 1.1),
    ],
  }, {
    family: 'insect', model: 'beetle', scale: 3.6, speed: 5.8, colors: { body: 0xc88a24, belly: 0x7a4e1a, accent: 0xffd860, legs: 0x4a3018, horn: 0xf0b83a, eyes: 0xfff2a0 },
    stats: { maxHp: 76, power: 10, armor: 8 },
  }),
  warden({
    key: 'warden_tarrakhai', biome: 'savanna', name: 'Tarrakhai', title: 'Thunder on the Grass', color: 0xffe65a, icon: 'shock',
    description: 'The herds hear it an hour before the rain. It has never been seen to drink, and the watering holes it passes have a taste of metal for days.',
    phaseLines: ['The hair on your arms stands up. Tarrakhai is smiling.', 'Clouds pile up over the ring, and only over the ring.'],
    kit: [
      quick('w_tarr_maul', 2.8),
      heavy('w_tarr_pounce', 1, 4, 13, 1.4, { repeat: [1, 1, 2] }),
      heavy('w_tarr_strike', 1, 0, 22, 1.5, { repeat: [3, 4, 6], weight: 3 }),
      heavy('w_tarr_clap', 1, 0, 4.5, 1.6),
      heavy('w_tarr_pack', 2, 0, 20, 0.6, { summon: true }),
      heavy('w_tarr_run', 3, 4, 15, 1.6, { repeat: [1, 2, 3] }),
    ],
  }, {
    family: 'beast', model: 'hound', scale: 2.9, speed: 7.6, colors: { body: 0xc89640, belly: 0xf2dea4, accent: 0x26346a, eyes: 0xfff27a },
    stats: { maxHp: 72, power: 10, armor: 2 },
  }),
  warden({
    key: 'warden_sessimarra', biome: 'jungle', name: 'Sessimarra', title: 'the Green Hunger', color: 0xff5a9a, icon: 'nature',
    description: 'She started as a flower somebody watered out of kindness. She remembers them fondly. She remembers how everyone tasted.',
    phaseLines: ['Sessimarra unfolds petals that were not there before.', 'Every vine in the pit is Sessimarra. It always was.'],
    kit: [
      quick('w_sess_lash', 3.8),
      heavy('w_sess_perfume', 1, 0, 17, 0.8, { repeat: [1, 2, 2] }),
      heavy('w_sess_snare', 1, 2, 12, 1.3, { repeat: [1, 2, 2] }),
      heavy('w_sess_lunge', 1, 5, 12, 1.5),
      heavy('w_sess_devour', 2, 0, 3.6, 2, { weight: 3 }),
      heavy('w_sess_brood', 3, 0, 20, 0.6, { summon: true }),
    ],
  }, {
    family: 'plant', model: 'vinecreeper', scale: 2.6, speed: 5.6, colors: { body: 0x2a6232, belly: 0x4f8f3a, accent: 0xb8e04a, bloom: 0xff4f92, thorn: 0xf4e6a8, eyes: 0xffe14a },
    stats: { maxHp: 78, power: 10, armor: 3 },
  }),
  warden({
    key: 'warden_mirrowen', biome: 'bog', name: 'Mirrowen', title: 'the Drowned Hill', color: 0x9ab84a, icon: 'drop',
    description: 'Maps of the bog show a hill in a different place every year. People have built houses on it. It has always been very patient about that.',
    phaseLines: ['Water rises around Mirrowen\'s feet, and it settles in.', 'Bells from a sunken village start ringing under Mirrowen\'s shell.'],
    kit: [
      quick('w_mirr_snap', 3),
      heavy('w_mirr_gas', 1, 0, 17, 0.9, { repeat: [1, 2, 3] }),
      heavy('w_mirr_slide', 1, 4, 14, 1.8, { repeat: [1, 1, 2] }),
      heavy('w_mirr_mud', 1, 5, 19, 1),
      heavy('w_mirr_withdraw', 2, 0, 20, 0.4, { guard: { release: 'w_mirr_geyser' }, weight: 3 }),
    ],
  }, {
    family: 'reptile', model: 'tortoise', scale: 3, speed: 5, colors: { body: 0x6a6844, belly: 0x9a9468, shell: 0x3e4c24, accent: 0x9ab84a, eyes: 0xe8ff8a },
    stats: { maxHp: 76, power: 10.5, armor: 10 },
  }),
  warden({
    key: 'warden_vorcindra', biome: 'ashlands', name: 'Vorcindra', title: 'the Furnace Below', color: 0xff6a1a, icon: 'fire',
    description: 'The mountain went out centuries ago. The smiths who lived on its warmth prayed for any fire at all, and were not careful with the wording.',
    phaseLines: ['The cracks in Vorcindra\'s hide go from red to white.', 'Vorcindra stops breathing fire and starts being it.'],
    kit: [
      quick('w_vorc_rend', 3.4),
      heavy('w_vorc_breath', 1, 0, 8, 1.6),
      heavy('w_vorc_ground', 1, 0, 19, 0.9, { repeat: [1, 2, 3], weight: 3 }),
      heavy('w_vorc_dive', 1, 5, 14, 1.5),
      heavy('w_vorc_rain', 2, 2, 17, 1.2),
      heavy('w_vorc_kindle', 3, 0, 20, 0.6, { summon: true }),
    ],
  }, {
    family: 'drake', model: 'drake', scale: 1.45, speed: 6.2, colors: { body: 0x33262a, belly: 0xff9a3a, accent: 0xff5a14, wing: 0x7a2418, eyes: 0xffe08a },
    stats: { maxHp: 80, power: 10.5, armor: 5 },
  }),
  warden({
    key: 'warden_ymorelle', biome: 'sporewood', name: 'Ymorelle', title: 'the Thousandth Bloom', color: 0x9ff0d8, icon: 'essence',
    description: 'Every mushroom in the wood is the same mushroom, and this is the part of it that walks. It hums while it does, and the hum gets into your dreams.',
    phaseLines: ['Ymorelle hums a lower note, and the caps all around turn to listen.', 'The air fills with spores until you can see the shape of the wind.'],
    kit: [
      quick('w_ymor_cap', 2.9),
      heavy('w_ymor_choke', 1, 0, 17, 0.8, { repeat: [1, 1, 2] }),
      heavy('w_ymor_drift', 1, 3, 19, 1),
      heavy('w_ymor_bound', 1, 4, 12, 1.6, { repeat: [1, 2, 3], weight: 3 }),
      heavy('w_ymor_sprout', 2, 0, 20, 0.6, { summon: true }),
      heavy('w_ymor_pulse', 3, 0, 5.5, 1.8),
    ],
  }, {
    family: 'aberration', model: 'shroomling', scale: 4.4, speed: 5.6, colors: { body: 0xe6dcee, belly: 0xc8b8dc, cap: 0x8a3ac0, accent: 0x6affd8, eyes: 0x6affd8 },
    stats: { maxHp: 78, power: 10, resist: 6 },
  }),
  warden({
    key: 'warden_quarrelglass', biome: 'shardlands', name: 'Quarrelglass', title: 'the Broken Horizon', color: 0x7af0ff, icon: 'gem',
    description: 'When the sky over this land cracked, a piece of it came down and grew legs. It is still trying to find the place where it fits.',
    phaseLines: ['Quarrelglass turns, and for a moment there are nine of it.', 'The horizon shifts a hand\'s breadth to the left. Quarrelglass is singing.'],
    kit: [
      quick('w_quar_facet', 3.2),
      heavy('w_quar_lance', 1, 2, 17, 1.4, { repeat: [1, 3, 4], weight: 3 }),
      heavy('w_quar_fan', 1, 3, 17, 1),
      heavy('w_quar_refract', 1, 5, 15, 1.4),
      heavy('w_quar_mirror', 2, 0, 20, 0.4, { guard: { release: 'w_quar_burst' }, weight: 3 }),
    ],
  }, {
    family: 'elemental', model: 'crystalback', scale: 2.1, speed: 6, colors: { body: 0x352a60, belly: 0x5a4a92, accent: 0xff7af0, crystal: 0x7af0ff, eyes: 0xffffff },
    stats: { maxHp: 74, power: 10, armor: 6, resist: 6 },
  }),
];

const byBiome = new Map(WARDENS.map((w) => [w.biome, w]));
const byKey = new Map(WARDENS.map((w) => [w.key, w]));

export const wardenForBiome = (biome: string): WardenInfo | undefined => byBiome.get(biome);
export const wardenInfo = (key: string): WardenInfo | undefined => byKey.get(key);
/** "Orrowmane, the Unshorn". */
export const fullName = (info: Pick<WardenInfo, 'name' | 'title'>): string => `${info.name}, ${info.title}`;
