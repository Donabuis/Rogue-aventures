import type { CreatureDef } from '../types';

/**
 * The creature roster. Stats are for level 1; the spawner scales them by level and rank (see
 * balance.ts). A standard enemy has 55 health and 10 power: skirmishers trade health for speed,
 * brutes trade speed for health and armour, swarms come in numbers with little health each.
 *
 * Elites are not defined here: the spawner promotes ordinary creatures. Champions are: they are the
 * rare, named spawns with `rank: 'champion'` and a signature ability set.
 */

/** Extent of each creature model at scale 1 (X, Y, Z in blocks), copied from the render catalogue. */
export const CREATURE_MODEL_SIZE: Record<string, readonly [number, number, number]> = {
  hound: [0.48, 1.23, 1.85], fox: [0.38, 0.89, 1.61], boar: [0.75, 1.26, 2.13], stag: [1.04, 2.52, 1.66],
  bear: [1.1, 1.84, 2.67], hare: [0.35, 0.9, 0.79], ram: [0.69, 1.28, 1.52], lizard: [0.9, 0.57, 2.32],
  toad: [0.8, 0.63, 0.76], tortoise: [1.03, 1.15, 1.64], crystalback: [0.94, 1.6, 3.18], golem: [2.48, 2.14, 1.2],
  yeti: [1.97, 2.41, 1.13], bonewalker: [0.87, 1.74, 0.55], imp: [0.99, 1.26, 0.94], treant: [2.49, 3.54, 1.52],
  hawk: [1.61, 0.71, 1.06], vulture: [2.7, 1.37, 1.65], owl: [1.62, 1.03, 0.92], bat: [1.38, 0.71, 0.5],
  slime: [0.96, 0.9, 0.96], beetle: [0.94, 0.63, 1.37], spider: [1.26, 0.77, 1.11], scorpion: [1.18, 0.89, 1.98],
  mantis: [1, 1.62, 1.7], crab: [1.53, 0.82, 1.67], serpent: [0.58, 0.29, 3.75], fish: [0.53, 0.58, 1.55],
  eel: [0.43, 0.44, 3.18], razorfin: [1.46, 1.26, 4.14], wisp: [0.42, 0.45, 0.43], emberling: [0.7, 0.86, 0.59],
  frostling: [0.67, 0.99, 0.66], stormmote: [0.89, 0.56, 0.53], shroomling: [0.77, 0.88, 0.73],
  vinecreeper: [1.65, 1.63, 1.03], snapbloom: [1.54, 1.61, 1.39], thornbulb: [1.41, 1.08, 0.8],
  drake: [4.06, 2.28, 4.03], wyrmling: [1.45, 0.99, 1.59],
};

/** Collision box for a model at a scale: a capsule-like footprint between its width and length. */
export function creatureBodySize(model: string, scale: number): { radius: number; height: number } {
  const size = CREATURE_MODEL_SIZE[model];
  if (!size) throw new Error(`unknown creature model "${model}"`);
  const [w, h, l] = size;
  const radius = Math.min(1.3, Math.max(0.2, (0.3 * Math.min(w, l) + 0.14 * Math.max(w, l)) * scale));
  const height = Math.max(0.4, h * scale * 0.9);
  return { radius: Math.round(radius * 100) / 100, height: Math.round(height * 100) / 100 };
}

const AGGRO_BY_TEMPERAMENT = { aggressive: 14, neutral: 8, skittish: 9, passive: 6 } as const;

type Needed = 'key' | 'name' | 'description' | 'family' | 'temperament' | 'model' | 'stats' | 'speed' | 'abilities' | 'behavior' | 'biomes';
type Spec = Pick<CreatureDef, Needed> & Partial<Omit<CreatureDef, Needed | 'body' | 'loot'>>;

function creature(spec: Spec): CreatureDef {
  const scale = spec.scale ?? 1;
  return {
    locomotion: 'ground',
    aggroRange: AGGRO_BY_TEMPERAMENT[spec.temperament],
    leashRange: spec.rank === 'champion' ? 40 : 32,
    xp: 1,
    time: 'any',
    habitat: 'surface',
    group: [1, 1],
    ...spec,
    scale,
    body: creatureBodySize(spec.model, scale),
    loot: `creature:${spec.family}`,
  };
}

export const CREATURES: CreatureDef[] = [
  // ================================================================ meadow
  creature({
    key: 'dapplehare', name: 'Dapplehare', description: 'A spotted hare that freezes, then bolts.',
    family: 'beast', temperament: 'skittish', model: 'hare', locomotion: 'hopping', behavior: 'flee',
    colors: { body: 0xb9966a, belly: 0xf0e3c8, accent: 0x7a5a3a },
    stats: { maxHp: 18, power: 4 }, speed: 8.5, abilities: ['c_nip'], xp: 0.4, group: [1, 3],
    biomes: { meadow: 9, forest: 5, savanna: 3 }, tame: { food: 'berries', difficulty: 1, role: 'gatherer' },
  }),
  creature({
    key: 'cloudfleece', name: 'Cloudfleece', description: 'A placid grazer buried under its own wool.',
    family: 'beast', temperament: 'passive', model: 'ram', behavior: 'flee',
    colors: { wool: 0xf4efe2, body: 0x5a4a3c, horn: 0xcbb98f },
    stats: { maxHp: 40, power: 6 }, speed: 6.5, abilities: ['c_headbutt'], xp: 0.6, group: [2, 4],
    biomes: { meadow: 8, savanna: 2 }, time: 'day', tame: { food: 'grain', difficulty: 1, role: 'gatherer' },
  }),
  creature({
    key: 'russetslink', name: 'Russet Slink', description: 'A sly fox that nips and is gone before you turn.',
    family: 'beast', temperament: 'neutral', model: 'fox', behavior: 'skirmisher',
    colors: { body: 0xc8642a, belly: 0xf3e6d2, legs: 0x3a2a20, accent: 0xf3e6d2 },
    stats: { maxHp: 38, power: 8 }, speed: 7.6, abilities: ['c_nip', 'c_pounce'], xp: 0.8,
    biomes: { meadow: 5, forest: 5, pinewood: 2 }, tame: { food: 'raw_meat', difficulty: 2, role: 'fighter' },
  }),
  creature({
    key: 'cloverback', name: 'Cloverback', description: 'A green-shelled beetle that grazes on clover and resents being stepped on.',
    family: 'insect', temperament: 'neutral', model: 'beetle', behavior: 'melee',
    colors: { body: 0x4f8a3c, accent: 0x9fd36a, legs: 0x2e3a22, horn: 0x2e3a22 },
    stats: { maxHp: 48, power: 8, armor: 8 }, speed: 4.6, abilities: ['c_headbutt', 'c_harden'], xp: 0.8, group: [1, 2],
    biomes: { meadow: 5, forest: 2 },
  }),
  creature({
    key: 'dewblob', name: 'Dewblob', description: 'A wobbling drop of living dew. Harmless alone; they are never alone.',
    family: 'aberration', temperament: 'aggressive', model: 'slime', scale: 0.85, locomotion: 'hopping', behavior: 'swarm',
    colors: { body: 0x7fd0c0, core: 0xe8fff6, accent: 0x4aa89a },
    stats: { maxHp: 30, power: 7 }, speed: 4.8, abilities: ['c_nip'], xp: 0.6, group: [2, 4], aggroRange: 11,
    biomes: { meadow: 5, bog: 2 },
  }),
  creature({
    key: 'thistlewing', name: 'Thistlewing', description: 'A small songbird that rides the meadow thermals.',
    family: 'bird', temperament: 'passive', model: 'hawk', scale: 0.65, locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0x8a6fb0, belly: 0xf0e0c0, wing: 0x5f4a8a, beak: 0xe0a83a },
    stats: { maxHp: 14, power: 3 }, speed: 7.5, abilities: ['c_peck'], xp: 0.3, group: [1, 3],
    biomes: { meadow: 5, forest: 3, savanna: 2 }, time: 'day', tame: { food: 'seed_mix', difficulty: 1, role: 'gatherer' },
  }),
  creature({
    key: 'gloamflit', name: 'Gloamflit', description: 'Leathery wings in the dusk, and far too many of them.',
    family: 'beast', temperament: 'aggressive', model: 'bat', locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0x3a3048, wing: 0x54466a, belly: 0x6a5a80 },
    stats: { maxHp: 24, power: 7 }, speed: 7.8, abilities: ['c_nip', 'c_swoop'], xp: 0.6, group: [2, 4],
    biomes: { meadow: 4, forest: 4, pinewood: 3, bog: 3, savanna: 2 }, time: 'night',
  }),
  creature({
    key: 'hedgeprowler', name: 'Hedge Prowler', description: 'A lean wild dog that hunts the field edges.',
    family: 'beast', temperament: 'aggressive', model: 'hound', behavior: 'melee',
    colors: { body: 0x7a6248, belly: 0xb8a078, accent: 0x3e3226 },
    stats: { maxHp: 55, power: 10 }, speed: 6.4, abilities: ['c_bite', 'c_pounce'], group: [1, 2],
    biomes: { meadow: 4, forest: 5, savanna: 2 }, tame: { food: 'raw_meat', difficulty: 2, role: 'fighter' },
  }),
  creature({
    key: 'thornhide', name: 'Old Thornhide', description: 'A scarred boar the size of a cart. The meadow is his, and he knows it.',
    family: 'beast', temperament: 'aggressive', model: 'boar', scale: 1.6, behavior: 'charger', rank: 'champion',
    colors: { body: 0x4a3a30, belly: 0x6a5444, accent: 0x8a2a22, tusk: 0xf2e6c4, eyes: 0xff5a3a },
    stats: { maxHp: 70, power: 11, armor: 6 }, speed: 6.6, abilities: ['c_headbutt', 'c_charge', 'c_stomp', 'c_enrage'], xp: 1.2,
    biomes: { meadow: 0.3, forest: 0.3 }, minLevel: 2, tags: ['named'],
  }),

  // ================================================================ forest
  creature({
    key: 'mosshorn', name: 'Mosshorn', description: 'A tall stag whose antlers grow their own moss.',
    family: 'beast', temperament: 'skittish', model: 'stag', behavior: 'flee',
    colors: { body: 0x8a6a48, belly: 0xd8c8a8, antler: 0x6f8a4a },
    stats: { maxHp: 50, power: 8 }, speed: 9.4, abilities: ['c_headbutt'], xp: 0.7, group: [1, 3], aggroRange: 12,
    biomes: { forest: 7, meadow: 3, pinewood: 3 }, tame: { food: 'sweetroot', difficulty: 3, role: 'mount', mountable: true },
  }),
  creature({
    key: 'rootsnout', name: 'Rootsnout', description: 'A bristly boar that digs for roots and charges whatever interrupts it.',
    family: 'beast', temperament: 'neutral', model: 'boar', scale: 1.1, behavior: 'charger',
    colors: { body: 0x6a4e38, belly: 0x8a6c50, accent: 0x3a2a20 },
    stats: { maxHp: 70, power: 11, armor: 3 }, speed: 6.2, abilities: ['c_headbutt', 'c_charge'], group: [1, 3],
    biomes: { forest: 6, meadow: 2, pinewood: 3 }, tame: { food: 'sweetroot', difficulty: 3, role: 'mount', mountable: true },
  }),
  creature({
    key: 'thicketweaver', name: 'Thicket Weaver', description: 'It waits under the leaf litter, feeling for footsteps.',
    family: 'insect', temperament: 'aggressive', model: 'spider', behavior: 'ambusher',
    colors: { body: 0x4a3c2a, accent: 0xc8a03a, legs: 0x2a2018 },
    stats: { maxHp: 45, power: 10 }, speed: 6.4, abilities: ['c_venom_bite', 'c_web_spit', 'c_pounce'], group: [1, 2], minLevel: 2,
    biomes: { forest: 5, jungle: 4, pinewood: 2 },
  }),
  creature({
    key: 'saplurk', name: 'Saplurk', description: 'Looks like a thorny shrub until it turns to watch you pass.',
    family: 'plant', temperament: 'aggressive', model: 'thornbulb', behavior: 'ambusher',
    colors: { body: 0x4f7a3a, accent: 0x8ab050, thorn: 0xd8c890 },
    stats: { maxHp: 50, power: 9, armor: 4 }, speed: 3.6, abilities: ['c_vine_lash', 'c_spit'], aggroRange: 12,
    biomes: { forest: 5, pinewood: 3, jungle: 3 },
  }),
  creature({
    key: 'honeymaw', name: 'Honeymaw', description: 'A broad, sweet-toothed bear. Gentle, unless you stand between it and a hive.',
    family: 'beast', temperament: 'neutral', model: 'bear', behavior: 'melee',
    colors: { body: 0x7a5230, belly: 0xa87a48, accent: 0xe0b050 },
    stats: { maxHp: 110, power: 13, armor: 6 }, speed: 5.4, abilities: ['c_claw', 'c_crush', 'c_enrage'], xp: 1.5, minLevel: 3,
    biomes: { forest: 3, pinewood: 2 }, tame: { food: 'honeycomb', difficulty: 4, role: 'guardian', mountable: true },
  }),
  creature({
    key: 'lanternowl', name: 'Lantern Owl', description: 'Its eyes catch the moonlight like two small lamps.',
    family: 'bird', temperament: 'passive', model: 'owl', locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0x6a5a48, belly: 0xd8c8a0, wing: 0x4a3e32, eyes: 0xffd860 },
    stats: { maxHp: 22, power: 5 }, speed: 6.8, abilities: ['c_peck'], xp: 0.4,
    biomes: { forest: 4, pinewood: 4, sporewood: 2 }, time: 'night', tame: { food: 'seed_mix', difficulty: 2, role: 'gatherer' },
  }),
  creature({
    key: 'grandbough', name: 'Grandfather Bough', description: 'The oldest tree in the wood got tired of standing still.',
    family: 'plant', temperament: 'aggressive', model: 'treant', behavior: 'guardian', rank: 'champion',
    colors: { body: 0x5a4430, belly: 0x6f5a40, leaf: 0x3f7a34, eyes: 0xb8ff6a },
    stats: { maxHp: 80, power: 11, armor: 10 }, speed: 3.6, abilities: ['c_punch', 'c_root_slam', 'c_thorn_volley', 'c_call_saplings', 'c_slam'],
    xp: 1.3, aggroRange: 16, biomes: { forest: 0.3, pinewood: 0.25 }, minLevel: 4, tags: ['named'],
  }),

  // ================================================================ pinewood
  creature({
    key: 'needlestalker', name: 'Needle Stalker', description: 'Grey wolves of the pinewood. One distracts; the others circle.',
    family: 'beast', temperament: 'aggressive', model: 'hound', scale: 1.15, behavior: 'skirmisher',
    colors: { body: 0x7a7f88, belly: 0xc8ccd2, accent: 0x44484f },
    stats: { maxHp: 48, power: 11 }, speed: 7.4, abilities: ['c_bite', 'c_rend'], group: [2, 3], minLevel: 2,
    biomes: { pinewood: 6, tundra: 3, forest: 1 }, tame: { food: 'raw_meat', difficulty: 3, role: 'fighter' },
  }),
  creature({
    key: 'crownelk', name: 'Crown Elk', description: 'A great elk that lowers its crown at anything that comes too near.',
    family: 'beast', temperament: 'neutral', model: 'stag', scale: 1.25, behavior: 'charger',
    colors: { body: 0x5f4a38, belly: 0xa89478, antler: 0xe8dcc0 },
    stats: { maxHp: 85, power: 12 }, speed: 7.8, abilities: ['c_headbutt', 'c_charge'], xp: 1.1, group: [1, 2], minLevel: 2,
    biomes: { pinewood: 5, tundra: 2, alpine: 1 }, tame: { food: 'sunleaf', difficulty: 4, role: 'mount', mountable: true },
  }),
  creature({
    key: 'coneskipper', name: 'Coneskipper', description: 'A dark little hare that hoards pine cones.',
    family: 'beast', temperament: 'skittish', model: 'hare', locomotion: 'hopping', behavior: 'flee',
    colors: { body: 0x5a4a40, belly: 0x9a8a78, accent: 0x2e2620 },
    stats: { maxHp: 18, power: 4 }, speed: 8.6, abilities: ['c_nip'], xp: 0.4, group: [1, 3],
    biomes: { pinewood: 8, alpine: 2 }, tame: { food: 'berries', difficulty: 1, role: 'gatherer' },
  }),
  creature({
    key: 'gristlepaw', name: 'Gristlepaw', description: 'A black bear with a foul temper and a long memory.',
    family: 'beast', temperament: 'aggressive', model: 'bear', scale: 1.05, behavior: 'melee',
    colors: { body: 0x2e2a2a, belly: 0x4a4240, accent: 0x8a6a4a },
    stats: { maxHp: 120, power: 14, armor: 6 }, speed: 5.2, abilities: ['c_claw', 'c_crush', 'c_stomp'], xp: 1.6, minLevel: 4,
    biomes: { pinewood: 3, forest: 1 },
  }),
  creature({
    key: 'briarcreep', name: 'Briarcreep', description: 'A knot of walking bramble that drags itself towards warmth.',
    family: 'plant', temperament: 'aggressive', model: 'vinecreeper', behavior: 'melee',
    colors: { body: 0x3e5a30, accent: 0x6a8a44, bloom: 0xd85a7a, thorn: 0xcab88a },
    stats: { maxHp: 62, power: 10, armor: 3 }, speed: 4.4, abilities: ['c_vine_lash', 'c_constrict'], aggroRange: 12,
    biomes: { pinewood: 4, bog: 4, forest: 2 }, minLevel: 2,
  }),
  creature({
    key: 'hollowwalker', name: 'Hollow Walker', description: 'Old bones that get up when the sun goes down.',
    family: 'undead', temperament: 'aggressive', model: 'bonewalker', behavior: 'melee',
    colors: { body: 0xd8d2c0, belly: 0xa8a290, eyes: 0x7af0d0 },
    stats: { maxHp: 55, power: 10 }, speed: 5.4, abilities: ['c_claw', 'c_punch'], group: [1, 3],
    biomes: { pinewood: 4, forest: 3, bog: 5, tundra: 4, alpine: 2, meadow: 1, sporewood: 2 }, time: 'night',
  }),
  creature({
    key: 'greymane', name: 'Greymane', description: 'The pack leader. Old, patient, and never the first to attack.',
    family: 'beast', temperament: 'aggressive', model: 'hound', scale: 1.7, behavior: 'skirmisher', rank: 'champion',
    colors: { body: 0xb8bcc4, belly: 0xe8eaee, accent: 0x5a5e66, eyes: 0x7ad0ff },
    stats: { maxHp: 62, power: 12 }, speed: 7.8, abilities: ['c_bite', 'c_rend', 'c_pounce', 'c_howl', 'c_charge'], xp: 1.2,
    aggroRange: 18, biomes: { pinewood: 0.3, tundra: 0.25 }, minLevel: 4, tags: ['named'],
  }),

  // ================================================================ tundra
  creature({
    key: 'driftskip', name: 'Driftskip', description: 'A snow-white hare, invisible until it moves.',
    family: 'beast', temperament: 'skittish', model: 'hare', locomotion: 'hopping', behavior: 'flee',
    colors: { body: 0xf2f4f6, belly: 0xffffff, accent: 0xc8d2dc },
    stats: { maxHp: 20, power: 4 }, speed: 8.8, abilities: ['c_nip'], xp: 0.4, group: [1, 3],
    biomes: { tundra: 8, alpine: 3 }, tame: { food: 'frostcap', difficulty: 1, role: 'gatherer' },
  }),
  creature({
    key: 'rimetail', name: 'Rimetail', description: 'A white fox that fishes through the ice.',
    family: 'beast', temperament: 'neutral', model: 'fox', behavior: 'skirmisher',
    colors: { body: 0xe8eef4, belly: 0xffffff, legs: 0xa8b8c8, accent: 0x8fb8e0 },
    stats: { maxHp: 40, power: 9 }, speed: 7.8, abilities: ['c_nip', 'c_pounce'], xp: 0.8,
    biomes: { tundra: 5, alpine: 2 }, tame: { food: 'raw_fish', difficulty: 2, role: 'fighter' },
  }),
  creature({
    key: 'shagback', name: 'Shagback', description: 'A hulking, long-haired ram that can carry a rider through any blizzard.',
    family: 'beast', temperament: 'neutral', model: 'ram', scale: 1.5, behavior: 'charger',
    colors: { wool: 0xd8d0c0, body: 0x4a3e34, horn: 0x3a3430 },
    stats: { maxHp: 85, power: 11, armor: 5 }, speed: 6.4, abilities: ['c_headbutt', 'c_charge'], xp: 1.1, group: [2, 3],
    biomes: { tundra: 6, alpine: 3 }, tame: { food: 'grain', difficulty: 3, role: 'mount', mountable: true },
  }),
  creature({
    key: 'rimewisp', name: 'Rime Wisp', description: 'A drifting knot of cold that hates anything warm.',
    family: 'elemental', temperament: 'aggressive', model: 'frostling', locomotion: 'flying', behavior: 'caster',
    colors: { body: 0xbfe6ff, core: 0xffffff, accent: 0x6fb0e8 },
    stats: { maxHp: 40, power: 11, resist: 10 }, speed: 5.4, abilities: ['c_frost_bolt', 'c_chill_nova'], group: [1, 2], minLevel: 3,
    biomes: { tundra: 4, alpine: 4 }, tags: ['hover'],
  }),
  creature({
    key: 'paleclaw', name: 'Paleclaw', description: 'A white bear that hunts by patience and ends things quickly.',
    family: 'beast', temperament: 'aggressive', model: 'bear', scale: 1.1, behavior: 'melee',
    colors: { body: 0xe6ecf0, belly: 0xf8fafc, accent: 0xa8b8c4 },
    stats: { maxHp: 125, power: 14, armor: 7 }, speed: 5.4, abilities: ['c_claw', 'c_crush', 'c_rend'], xp: 1.6, minLevel: 5,
    biomes: { tundra: 3, alpine: 2 },
  }),
  creature({
    key: 'hoarfather', name: 'The Hoarfather', description: 'A horned giant of the high snows. Avalanches follow where it walks.',
    family: 'humanoid', temperament: 'aggressive', model: 'yeti', scale: 1.3, behavior: 'melee', rank: 'champion',
    colors: { body: 0xdfe8f0, belly: 0xbfd0e0, horn: 0x4a5a6a, eyes: 0x6ad0ff },
    stats: { maxHp: 85, power: 12, armor: 8 }, speed: 5, abilities: ['c_punch', 'c_slam', 'c_boulder_toss', 'c_frost_breath', 'c_enrage'], xp: 1.3,
    aggroRange: 18, biomes: { tundra: 0.3, alpine: 0.3 }, minLevel: 6, tags: ['named'],
  }),

  // ================================================================ alpine
  creature({
    key: 'cragleaper', name: 'Cragleaper', description: 'A sure-footed mountain ram that settles arguments head first.',
    family: 'beast', temperament: 'neutral', model: 'ram', scale: 1.1, behavior: 'charger',
    colors: { wool: 0x8a8480, body: 0x5a5450, horn: 0xd8c8a0 },
    stats: { maxHp: 65, power: 11, armor: 3 }, speed: 6.8, abilities: ['c_headbutt', 'c_charge'], group: [1, 3],
    biomes: { alpine: 7, pinewood: 1 }, tame: { food: 'grain', difficulty: 2, role: 'fighter' },
  }),
  creature({
    key: 'galecrest', name: 'Galecrest', description: 'A crested raptor that owns the wind above the peaks.',
    family: 'bird', temperament: 'aggressive', model: 'hawk', scale: 1.3, locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0x6a7480, belly: 0xe0e6ea, wing: 0x3e4650, beak: 0xe8b040 },
    stats: { maxHp: 36, power: 11 }, speed: 8.6, abilities: ['c_peck', 'c_swoop'], xp: 0.9, minLevel: 3,
    biomes: { alpine: 5, tundra: 2, shardlands: 1 }, tame: { food: 'raw_meat', difficulty: 4, role: 'fighter' },
  }),
  creature({
    key: 'rimebrute', name: 'Rimebrute', description: 'A shaggy mountain giant. Slow to notice you, slower to forgive.',
    family: 'humanoid', temperament: 'aggressive', model: 'yeti', behavior: 'melee',
    colors: { body: 0xc8d4dc, belly: 0x9fb0bc, horn: 0x3e4a54 },
    stats: { maxHp: 130, power: 14, armor: 8 }, speed: 4.8, abilities: ['c_punch', 'c_slam', 'c_boulder_toss'], xp: 1.7, minLevel: 6,
    biomes: { alpine: 3, tundra: 2 },
  }),
  creature({
    key: 'screebeetle', name: 'Scree Beetle', description: 'A stone-grey beetle that is mistaken for a boulder until it walks off.',
    family: 'insect', temperament: 'neutral', model: 'beetle', scale: 1.25, behavior: 'melee',
    colors: { body: 0x7a7c80, accent: 0x9aa0a6, legs: 0x3e4044, horn: 0x55585c },
    stats: { maxHp: 62, power: 9, armor: 14 }, speed: 4.2, abilities: ['c_headbutt', 'c_harden'], group: [1, 2],
    biomes: { alpine: 4, pinewood: 2, tundra: 2, desert: 2, shardlands: 2 }, habitat: 'cave',
  }),
  creature({
    key: 'glacierwyrm', name: 'Glacier Wyrmling', description: 'A young drake hatched in the ice, all teeth and bad judgement.',
    family: 'drake', temperament: 'aggressive', model: 'wyrmling', locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0x8fc4e8, belly: 0xe8f6ff, wing: 0x5a90c0, accent: 0xffffff },
    stats: { maxHp: 60, power: 13, armor: 4, resist: 8 }, speed: 7.2, abilities: ['c_bite', 'c_frost_bolt', 'c_swoop'], xp: 1.4, minLevel: 7,
    biomes: { alpine: 3, tundra: 1 }, tame: { food: 'frostcap', difficulty: 5, role: 'fighter' },
  }),

  // ================================================================ desert
  creature({
    key: 'sandskitter', name: 'Sandskitter', description: 'A pale scorpion that runs sideways faster than you run forwards.',
    family: 'insect', temperament: 'aggressive', model: 'scorpion', behavior: 'melee',
    colors: { body: 0xd8bc80, accent: 0xa88850, legs: 0x8a6a3a, sting: 0x6a2a2a },
    stats: { maxHp: 52, power: 10, armor: 5 }, speed: 6.2, abilities: ['c_claw', 'c_sting'], group: [1, 3],
    biomes: { desert: 7, savanna: 2 },
  }),
  creature({
    key: 'sunbasker', name: 'Sunbasker', description: 'A broad lizard that spends the day soaking up heat on flat rocks.',
    family: 'reptile', temperament: 'neutral', model: 'lizard', behavior: 'melee',
    colors: { body: 0xc89a4a, belly: 0xe8d4a0, accent: 0x8a5a2a },
    stats: { maxHp: 50, power: 9, armor: 4 }, speed: 6, abilities: ['c_bite', 'c_tail_sweep'], group: [1, 2],
    biomes: { desert: 5, savanna: 4 }, time: 'day', tame: { food: 'sunleaf', difficulty: 2, role: 'fighter' },
  }),
  creature({
    key: 'bonepicker', name: 'Bonepicker', description: 'It circles high and waits. It is very good at waiting.',
    family: 'bird', temperament: 'neutral', model: 'vulture', scale: 0.8, locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0x4a3e38, wing: 0x2e2622, head: 0xc87a6a, beak: 0xd8c890 },
    stats: { maxHp: 45, power: 9 }, speed: 7, abilities: ['c_peck', 'c_swoop'], xp: 0.8, group: [1, 2],
    biomes: { desert: 4, savanna: 4, ashlands: 2 }, time: 'day',
  }),
  creature({
    key: 'glasswinder', name: 'Glasswinder', description: 'A snake that lies buried in the sand with only its eyes showing.',
    family: 'reptile', temperament: 'aggressive', model: 'serpent', behavior: 'ambusher',
    colors: { body: 0xe0c890, belly: 0xf4e8c8, accent: 0xb08a4a, tongue: 0xd83a4a },
    stats: { maxHp: 44, power: 11 }, speed: 6.6, abilities: ['c_venom_bite', 'c_spit'], minLevel: 2,
    biomes: { desert: 5 },
  }),
  creature({
    key: 'dunedome', name: 'Dunedome', description: 'An ancient tortoise that carries a small dune on its back.',
    family: 'reptile', temperament: 'neutral', model: 'tortoise', scale: 1.5, behavior: 'guardian',
    colors: { body: 0xa8905a, shell: 0xd8c080, accent: 0x8a6e3a },
    stats: { maxHp: 95, power: 9, armor: 20 }, speed: 2.8, abilities: ['c_headbutt', 'c_stomp', 'c_harden'], xp: 1.2,
    biomes: { desert: 3, savanna: 2 }, tame: { food: 'sweetroot', difficulty: 3, role: 'guardian', mountable: true },
  }),
  creature({
    key: 'dustbound', name: 'Dustbound Husk', description: 'A traveller the desert kept. It walks at night, still looking for water.',
    family: 'undead', temperament: 'aggressive', model: 'bonewalker', behavior: 'melee',
    colors: { body: 0xc8a878, belly: 0x9a7a50, eyes: 0xffb040 },
    stats: { maxHp: 58, power: 11 }, speed: 5.6, abilities: ['c_claw', 'c_punch'], group: [1, 3], minLevel: 2,
    biomes: { desert: 6, savanna: 3, ashlands: 3 }, time: 'night',
  }),
  creature({
    key: 'sunscourge', name: 'The Sunscourge', description: 'A scorpion matriarch as long as a wagon, armoured in sun-bleached plates.',
    family: 'insect', temperament: 'aggressive', model: 'scorpion', scale: 2, behavior: 'melee', rank: 'champion',
    colors: { body: 0xf0d8a0, accent: 0xd88a3a, legs: 0xa87a40, sting: 0xff4a3a, eyes: 0xff4a3a },
    stats: { maxHp: 75, power: 12, armor: 10 }, speed: 6, abilities: ['c_claw', 'c_sting', 'c_tail_sweep', 'c_venom_volley', 'c_charge'], xp: 1.3,
    aggroRange: 17, biomes: { desert: 0.3 }, minLevel: 4, tags: ['named'],
  }),

  // ================================================================ savanna
  creature({
    key: 'tawnystride', name: 'Tawnystride', description: 'Long-legged plains runners that move as one herd.',
    family: 'beast', temperament: 'skittish', model: 'stag', scale: 0.95, behavior: 'flee',
    colors: { body: 0xd0a860, belly: 0xf0e0b8, antler: 0x4a3a2a, accent: 0x8a6a3a },
    stats: { maxHp: 48, power: 8 }, speed: 9.8, abilities: ['c_headbutt'], xp: 0.7, group: [3, 5], aggroRange: 13,
    biomes: { savanna: 8, meadow: 1 }, time: 'day', tame: { food: 'grain', difficulty: 3, role: 'mount', mountable: true },
  }),
  creature({
    key: 'dusttusker', name: 'Dust Tusker', description: 'A heavy plains boar that raises a dust cloud when it runs. Stand to one side.',
    family: 'beast', temperament: 'neutral', model: 'boar', scale: 1.3, behavior: 'charger',
    colors: { body: 0x8a6a48, belly: 0xa88a60, accent: 0x5a4028, tusk: 0xf0e8d0 },
    stats: { maxHp: 88, power: 12, armor: 5 }, speed: 6.4, abilities: ['c_headbutt', 'c_charge', 'c_stomp'], xp: 1.2, group: [1, 2],
    biomes: { savanna: 5, desert: 1 },
  }),
  creature({
    key: 'sunprowler', name: 'Sun Prowler', description: 'Tawny pack hunters. They take turns, so one of them is always behind you.',
    family: 'beast', temperament: 'aggressive', model: 'hound', scale: 1.1, behavior: 'swarm',
    colors: { body: 0xc89848, belly: 0xe8d098, accent: 0x6a4a20 },
    stats: { maxHp: 42, power: 9 }, speed: 7, abilities: ['c_bite'], xp: 0.8, group: [3, 4],
    biomes: { savanna: 6 }, tame: { food: 'raw_meat', difficulty: 3, role: 'fighter' },
  }),
  creature({
    key: 'reedblade', name: 'Reedblade', description: 'A mantis as tall as a man that sways with the grass until it strikes.',
    family: 'insect', temperament: 'aggressive', model: 'mantis', behavior: 'skirmisher',
    colors: { body: 0xa8b858, belly: 0xd0d890, accent: 0x6a7a30, legs: 0x8a9a44 },
    stats: { maxHp: 44, power: 13 }, speed: 7.6, abilities: ['c_scythe', 'c_pounce'], minLevel: 3,
    biomes: { savanna: 4, jungle: 4 },
  }),
  creature({
    key: 'scythematron', name: 'The Scythe Matron', description: 'She has eaten every rival, and most of her suitors.',
    family: 'insect', temperament: 'aggressive', model: 'mantis', scale: 1.8, behavior: 'skirmisher', rank: 'champion',
    colors: { body: 0xd8e0a0, belly: 0xf0f0c8, accent: 0xc83a5a, legs: 0x9aa860, eyes: 0xff3a6a },
    stats: { maxHp: 58, power: 13 }, speed: 7.8, abilities: ['c_scythe', 'c_rend', 'c_pounce', 'c_tail_sweep', 'c_enrage'], xp: 1.2,
    aggroRange: 17, biomes: { savanna: 0.3, jungle: 0.25 }, minLevel: 5, tags: ['named'],
  }),

  // ================================================================ jungle
  creature({
    key: 'vinecoil', name: 'Vinecoil', description: 'A green tree-snake that hangs among the creepers, perfectly still.',
    family: 'reptile', temperament: 'aggressive', model: 'serpent', behavior: 'ambusher',
    colors: { body: 0x3e8a3a, belly: 0xc8e090, accent: 0xe0d040, tongue: 0xd83a4a },
    stats: { maxHp: 46, power: 11 }, speed: 6.4, abilities: ['c_venom_bite', 'c_constrict'], minLevel: 3,
    biomes: { jungle: 6, bog: 2 },
  }),
  creature({
    key: 'mawbloom', name: 'Mawbloom', description: 'A flower with teeth. It cannot chase you and does not need to.',
    family: 'plant', temperament: 'aggressive', model: 'snapbloom', behavior: 'guardian',
    colors: { body: 0x3a7a34, accent: 0xe84a6a, mouth: 0x8a1a3a, thorn: 0xf0e0a0 },
    stats: { maxHp: 80, power: 13, armor: 4 }, speed: 1.6, abilities: ['c_bite', 'c_spore_cloud', 'c_vine_lash'], xp: 1.2, minLevel: 3,
    aggroRange: 13, biomes: { jungle: 5, sporewood: 2 },
  }),
  creature({
    key: 'bulgethroat', name: 'Bulgethroat', description: 'A fat jungle toad that spits at anything brighter than itself.',
    family: 'reptile', temperament: 'neutral', model: 'toad', scale: 1.4, locomotion: 'hopping', behavior: 'ranged',
    colors: { body: 0x5aa83a, belly: 0xe8e080, accent: 0xe07a2a },
    stats: { maxHp: 46, power: 10 }, speed: 5, abilities: ['c_spit', 'c_nip'], group: [1, 2],
    biomes: { jungle: 5, bog: 2 }, tame: { food: 'glowcap', difficulty: 2, role: 'healer' },
  }),
  creature({
    key: 'sunplume', name: 'Sunplume', description: 'A gaudy canopy bird whose feathers are worth more than it knows.',
    family: 'bird', temperament: 'passive', model: 'hawk', scale: 0.85, locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0xe8a020, belly: 0xf0e040, wing: 0x2a8ad0, accent: 0xd83a3a, beak: 0x2a2a2a },
    stats: { maxHp: 18, power: 4 }, speed: 7.6, abilities: ['c_peck'], xp: 0.4, group: [1, 3],
    biomes: { jungle: 6, savanna: 1 }, time: 'day', tame: { food: 'seed_mix', difficulty: 2, role: 'healer' },
  }),
  creature({
    key: 'shadepelt', name: 'Shadepelt', description: 'A black hunter of the understorey. You will see its eyes first, and last.',
    family: 'beast', temperament: 'aggressive', model: 'fox', scale: 1.5, behavior: 'skirmisher',
    colors: { body: 0x1e1e26, belly: 0x34343e, legs: 0x14141a, accent: 0x5a5a6a, eyes: 0xb8ff40 },
    stats: { maxHp: 50, power: 13, critChance: 0.15 }, speed: 8, abilities: ['c_claw', 'c_pounce', 'c_rend'], xp: 1.2, minLevel: 5,
    aggroRange: 16, biomes: { jungle: 4, sporewood: 1 }, time: 'night', tame: { food: 'raw_meat', difficulty: 5, role: 'fighter' },
  }),
  creature({
    key: 'thousandcoil', name: 'Thousandcoil', description: 'A serpent so long that its tail has never met its head.',
    family: 'reptile', temperament: 'aggressive', model: 'serpent', scale: 2.2, behavior: 'melee', rank: 'champion',
    colors: { body: 0x2a6a4a, belly: 0xd8e8a0, accent: 0xe8b020, tongue: 0xff3a5a, eyes: 0xffd040 },
    stats: { maxHp: 72, power: 12, armor: 5 }, speed: 6.4, abilities: ['c_venom_bite', 'c_constrict', 'c_tail_sweep', 'c_venom_volley'], xp: 1.3,
    aggroRange: 17, biomes: { jungle: 0.3 }, minLevel: 6, tags: ['named'],
  }),

  // ================================================================ bog
  creature({
    key: 'mirecroak', name: 'Mirecroak', description: 'A warty bog toad with a caustic spit and a short temper.',
    family: 'reptile', temperament: 'aggressive', model: 'toad', scale: 1.15, locomotion: 'hopping', behavior: 'ranged',
    colors: { body: 0x5a6a3a, belly: 0xa8a870, accent: 0x8a4a6a },
    stats: { maxHp: 42, power: 10 }, speed: 5, abilities: ['c_spit', 'c_nip'], group: [1, 3], aggroRange: 13,
    biomes: { bog: 7 },
  }),
  creature({
    key: 'peatblob', name: 'Peatblob', description: 'A lump of bog that learned to want things.',
    family: 'aberration', temperament: 'aggressive', model: 'slime', scale: 1.2, locomotion: 'hopping', behavior: 'swarm',
    colors: { body: 0x4a5a2e, core: 0xa8c040, accent: 0x2e3a1c },
    stats: { maxHp: 36, power: 9 }, speed: 4.6, abilities: ['c_nip', 'c_spit'], xp: 0.7, group: [3, 5], aggroRange: 11,
    biomes: { bog: 6, jungle: 1 },
  }),
  creature({
    key: 'mudclaw', name: 'Mudclaw', description: 'A mud-caked crab that guards its patch of bank with raised pincers.',
    family: 'aquatic', temperament: 'neutral', model: 'crab', locomotion: 'amphibious', behavior: 'melee',
    colors: { body: 0x6a5a40, belly: 0x9a8a68, accent: 0xc87a3a, legs: 0x4a3e2c },
    stats: { maxHp: 60, power: 10, armor: 12 }, speed: 4.8, abilities: ['c_claw', 'c_harden'], group: [1, 2],
    biomes: { bog: 5, jungle: 2 }, tame: { food: 'raw_fish', difficulty: 2, role: 'guardian' },
  }),
  creature({
    key: 'drownedlantern', name: 'Drowned Lantern', description: 'A soft light over the marsh at night. Do not follow it.',
    family: 'spirit', temperament: 'aggressive', model: 'wisp', scale: 1.4, locomotion: 'flying', behavior: 'caster',
    colors: { body: 0x7af0c8, core: 0xf0fff8, accent: 0x3aa890 },
    stats: { maxHp: 34, power: 12, resist: 12 }, speed: 5.2, abilities: ['c_shadow_bolt', 'c_gloom_burst'], group: [1, 2], minLevel: 2,
    biomes: { bog: 5, sporewood: 2 }, time: 'night', tags: ['hover'],
  }),
  creature({
    key: 'bogshell', name: 'Bogshell', description: 'A mossy turtle that wants nothing except to be left in its puddle.',
    family: 'reptile', temperament: 'passive', model: 'tortoise', behavior: 'flee', locomotion: 'amphibious',
    colors: { body: 0x4a5a3a, shell: 0x3a4a2a, accent: 0x7a8a4a },
    stats: { maxHp: 60, power: 6, armor: 18 }, speed: 3, abilities: ['c_nip'], xp: 0.6, group: [1, 2],
    biomes: { bog: 5 }, tame: { food: 'glowcap', difficulty: 2, role: 'guardian' },
  }),
  creature({
    key: 'miremother', name: 'The Mire Mother', description: 'The great toad at the heart of the bog. Every croak you hear is one of hers.',
    family: 'reptile', temperament: 'aggressive', model: 'toad', scale: 2.6, locomotion: 'hopping', behavior: 'ranged', rank: 'champion',
    colors: { body: 0x3e5a34, belly: 0xc8c890, accent: 0xb83a7a, eyes: 0xffe040 },
    stats: { maxHp: 78, power: 12, armor: 5 }, speed: 4.6, abilities: ['c_venom_volley', 'c_bite', 'c_belly_slam', 'c_call_croakers', 'c_spit'], xp: 1.3,
    aggroRange: 17, biomes: { bog: 0.3 }, minLevel: 4, tags: ['named'],
  }),

  // ================================================================ ashlands
  creature({
    key: 'cinderling', name: 'Cinderling', description: 'A dancing ember with a spiteful streak.',
    family: 'elemental', temperament: 'aggressive', model: 'emberling', locomotion: 'flying', behavior: 'ranged',
    colors: { body: 0xff7a2a, core: 0xffe080, accent: 0xb8301a },
    stats: { maxHp: 38, power: 11, resist: 10 }, speed: 5.6, abilities: ['c_ember_bolt'], group: [2, 3],
    biomes: { ashlands: 7 }, tags: ['hover'],
  }),
  creature({
    key: 'charhound', name: 'Charhound', description: 'A hound burnt black, with coals for eyes and smoke on its breath.',
    family: 'beast', temperament: 'aggressive', model: 'hound', scale: 1.1, behavior: 'swarm',
    colors: { body: 0x2a2424, belly: 0x4a3a34, accent: 0xe8501a, eyes: 0xffa020 },
    stats: { maxHp: 46, power: 11 }, speed: 7, abilities: ['c_ember_bite', 'c_pounce'], group: [2, 4],
    biomes: { ashlands: 6 }, tame: { food: 'firebloom', difficulty: 4, role: 'fighter' },
  }),
  creature({
    key: 'slagback', name: 'Slagback', description: 'A beetle whose shell is a crust of cooled slag, still glowing in the cracks.',
    family: 'insect', temperament: 'neutral', model: 'beetle', scale: 1.4, behavior: 'melee',
    colors: { body: 0x2e2a2c, accent: 0xff6a1a, legs: 0x1e1a1c, horn: 0x55504e },
    stats: { maxHp: 70, power: 10, armor: 18 }, speed: 4, abilities: ['c_headbutt', 'c_harden', 'c_stomp'], group: [1, 2],
    biomes: { ashlands: 4 },
  }),
  creature({
    key: 'basalthulk', name: 'Basalt Hulk', description: 'A walking column of basalt with a furnace where its heart should be.',
    family: 'construct', temperament: 'aggressive', model: 'golem', behavior: 'guardian',
    colors: { body: 0x3a383e, belly: 0x55525a, accent: 0x242228, core: 0xff7a1a, eyes: 0xffb040 },
    stats: { maxHp: 140, power: 15, armor: 20 }, speed: 3.8, abilities: ['c_punch', 'c_crush', 'c_slam', 'c_ground_pound'], xp: 1.8,
    aggroRange: 13, biomes: { ashlands: 3 },
  }),
  creature({
    key: 'sootwyrm', name: 'Sootwing Wyrmling', description: 'A soot-black young drake that has just discovered it can breathe fire.',
    family: 'drake', temperament: 'aggressive', model: 'wyrmling', locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0x2e2a2e, belly: 0x8a3a20, wing: 0x55201a, accent: 0xff7a2a, eyes: 0xffc040 },
    stats: { maxHp: 60, power: 13, armor: 4, resist: 8 }, speed: 7.2, abilities: ['c_bite', 'c_ember_bolt', 'c_swoop'], xp: 1.4,
    biomes: { ashlands: 3 }, tame: { food: 'firebloom', difficulty: 5, role: 'fighter' },
  }),
  creature({
    key: 'kilnscale', name: 'Kilnscale', description: 'A great red lizard that basks on lava crust. Warm to ride, if it lets you.',
    family: 'reptile', temperament: 'neutral', model: 'lizard', scale: 1.8, behavior: 'melee',
    colors: { body: 0x9a2e1e, belly: 0xe89a40, accent: 0x2e1a16 },
    stats: { maxHp: 90, power: 12, armor: 8, resist: 10 }, speed: 6.4, abilities: ['c_ember_bite', 'c_tail_sweep'], xp: 1.3, group: [1, 2],
    biomes: { ashlands: 4 }, tame: { food: 'firebloom', difficulty: 4, role: 'mount', mountable: true },
  }),
  creature({
    key: 'kilntyrant', name: 'The Kiln Tyrant', description: 'A full-grown fire drake. The ash for a mile around is what is left of its rivals.',
    family: 'drake', temperament: 'aggressive', model: 'drake', scale: 0.9, behavior: 'melee', rank: 'champion',
    colors: { body: 0x5a1a14, belly: 0xe8902a, wing: 0x2e1210, accent: 0xff6a1a, eyes: 0xffe060 },
    stats: { maxHp: 95, power: 13, armor: 12, resist: 15 }, speed: 5.6,
    abilities: ['c_bite', 'c_flame_breath', 'c_tail_sweep', 'c_wing_gust', 'c_fire_rain', 'c_call_cinders'], xp: 1.5,
    aggroRange: 20, leashRange: 48, biomes: { ashlands: 0.3 }, tags: ['named'],
  }),

  // ================================================================ sporewood
  creature({
    key: 'puffcap', name: 'Puffcap', description: 'A shy little mushroom that toddles away in a cloud of harmless spores.',
    family: 'plant', temperament: 'skittish', model: 'shroomling', scale: 0.8, behavior: 'flee',
    colors: { cap: 0xe85a8a, body: 0xf4ead8, accent: 0xffffff },
    stats: { maxHp: 22, power: 4 }, speed: 6.4, abilities: ['c_nip'], xp: 0.4, group: [2, 4],
    biomes: { sporewood: 8 }, tame: { food: 'spore_bloom', difficulty: 2, role: 'healer' },
  }),
  creature({
    key: 'blightcap', name: 'Blightcap', description: 'A bloated purple mushroom that bursts spores at anything that breathes.',
    family: 'plant', temperament: 'aggressive', model: 'shroomling', scale: 1.3, behavior: 'caster',
    colors: { cap: 0x6a2a8a, body: 0xc8b8d8, accent: 0xb8ff6a },
    stats: { maxHp: 44, power: 11 }, speed: 4.6, abilities: ['c_spore_cloud', 'c_nip'], group: [1, 3],
    biomes: { sporewood: 6, bog: 1 },
  }),
  creature({
    key: 'glimmermote', name: 'Glimmermote', description: 'A friendly drifting light. Travellers say it leads the lost back to the road.',
    family: 'spirit', temperament: 'passive', model: 'wisp', locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0xb8a0ff, core: 0xffffff, accent: 0x7a5ae0 },
    stats: { maxHp: 16, power: 4, resist: 10 }, speed: 5, abilities: ['c_frost_touch'], xp: 0.4, group: [1, 3],
    biomes: { sporewood: 5, shardlands: 1 }, time: 'night', tame: { food: 'moonpetal', difficulty: 3, role: 'healer' }, tags: ['hover'],
  }),
  creature({
    key: 'violetlasher', name: 'Violet Lasher', description: 'A creeper with violet blooms and a reach longer than it looks.',
    family: 'plant', temperament: 'aggressive', model: 'vinecreeper', scale: 1.1, behavior: 'melee',
    colors: { body: 0x4a3a6a, accent: 0x7a5aa8, bloom: 0xe070e0, thorn: 0xd8c8f0 },
    stats: { maxHp: 66, power: 12, armor: 3 }, speed: 4.6, abilities: ['c_vine_lash', 'c_constrict', 'c_spit'], aggroRange: 12,
    biomes: { sporewood: 5 },
  }),
  creature({
    key: 'gloomweaver', name: 'Gloomweaver', description: 'A violet spider that spins its webs between the giant mushroom stalks.',
    family: 'insect', temperament: 'aggressive', model: 'spider', scale: 1.3, behavior: 'ambusher',
    colors: { body: 0x3a2a55, accent: 0xb86ae0, legs: 0x241a38, eyes: 0xe0a0ff },
    stats: { maxHp: 52, power: 12 }, speed: 6.6, abilities: ['c_venom_bite', 'c_web_spit', 'c_pounce'], group: [1, 2],
    biomes: { sporewood: 5 },
  }),
  creature({
    key: 'glowantler', name: 'Glowantler', description: 'A gentle deer whose antlers shine with borrowed sporelight.',
    family: 'beast', temperament: 'skittish', model: 'stag', scale: 1.05, behavior: 'flee',
    colors: { body: 0x5a6a8a, belly: 0xc8d0e8, antler: 0x7af0e0, accent: 0x8a7ad0 },
    stats: { maxHp: 55, power: 8 }, speed: 9.4, abilities: ['c_headbutt'], xp: 0.8, group: [1, 3], aggroRange: 12,
    biomes: { sporewood: 5 }, tame: { food: 'moonpetal', difficulty: 4, role: 'mount', mountable: true },
  }),
  creature({
    key: 'rotcrown', name: 'The Rotcrown', description: 'A carrion flower grown fat on the forest floor. The blightcaps are its children.',
    family: 'plant', temperament: 'aggressive', model: 'snapbloom', scale: 2, behavior: 'guardian', rank: 'champion',
    colors: { body: 0x3a2a4a, accent: 0xb83ae0, mouth: 0x5a0a3a, thorn: 0xb8ff6a, eyes: 0xb8ff6a },
    stats: { maxHp: 85, power: 13, armor: 6 }, speed: 2, abilities: ['c_bite', 'c_spore_cloud', 'c_vine_lash', 'c_thorn_volley', 'c_call_blightcaps', 'c_mend'], xp: 1.4,
    aggroRange: 18, biomes: { sporewood: 0.3 }, tags: ['named'],
  }),

  // ================================================================ shardlands
  creature({
    key: 'prismback', name: 'Prismback', description: 'A plated beast with a ridge of living crystal. It charges at its own reflection.',
    family: 'beast', temperament: 'neutral', model: 'crystalback', behavior: 'charger',
    colors: { body: 0x4a4468, belly: 0x6a6490, crystal: 0x9af0ff, accent: 0x2e2a48 },
    stats: { maxHp: 120, power: 13, armor: 22 }, speed: 5.8, abilities: ['c_headbutt', 'c_charge', 'c_tail_sweep'], xp: 1.6, group: [1, 2],
    biomes: { shardlands: 5 }, tame: { food: 'moonpetal', difficulty: 5, role: 'mount', mountable: true },
  }),
  creature({
    key: 'voltmote', name: 'Voltmote', description: 'A scrap of storm that got loose and never found its way back to the sky.',
    family: 'elemental', temperament: 'aggressive', model: 'stormmote', locomotion: 'flying', behavior: 'ranged',
    colors: { body: 0x8a9aff, core: 0xffffff, accent: 0xffe860 },
    stats: { maxHp: 36, power: 12, resist: 10 }, speed: 6.2, abilities: ['c_spark_bolt'], group: [2, 3],
    biomes: { shardlands: 6 }, tags: ['hover'],
  }),
  creature({
    key: 'facetsentinel', name: 'Facet Sentinel', description: 'A crystal-cored colossus that stands watch over nothing anyone remembers.',
    family: 'construct', temperament: 'aggressive', model: 'golem', scale: 1.1, behavior: 'guardian',
    colors: { body: 0x5a4a8a, belly: 0x7a6ab0, accent: 0x3a2e60, core: 0xa0f8ff, eyes: 0xa0f8ff },
    stats: { maxHp: 150, power: 15, armor: 24, resist: 12 }, speed: 3.8, abilities: ['c_punch', 'c_crush', 'c_slam', 'c_static_field'], xp: 1.9,
    aggroRange: 13, biomes: { shardlands: 3 },
  }),
  creature({
    key: 'glasslegs', name: 'Glasslegs', description: 'Needle-legged spiders that chime as they run. One chime means a dozen.',
    family: 'insect', temperament: 'aggressive', model: 'spider', scale: 0.8, behavior: 'swarm',
    colors: { body: 0x7ad8e8, accent: 0xffffff, legs: 0xc8f4ff, eyes: 0xff5ac8 },
    stats: { maxHp: 30, power: 10 }, speed: 7, abilities: ['c_nip', 'c_venom_bite'], xp: 0.7, group: [3, 5],
    biomes: { shardlands: 5 },
  }),
  creature({
    key: 'riftling', name: 'Riftling', description: 'A cackling imp that slipped through a crack in the world and likes it here.',
    family: 'aberration', temperament: 'aggressive', model: 'imp', behavior: 'caster',
    colors: { body: 0x6a3a9a, belly: 0x8a5ab8, horn: 0x2a1a3a, wing: 0x3e2260, eyes: 0xffe040 },
    stats: { maxHp: 42, power: 13 }, speed: 6.4, abilities: ['c_shadow_bolt', 'c_gloom_burst', 'c_claw'], group: [2, 3],
    biomes: { shardlands: 5, ashlands: 2 },
  }),
  creature({
    key: 'shardwing', name: 'Shardwing', description: 'A young drake with scales like broken glass and lightning in its throat.',
    family: 'drake', temperament: 'aggressive', model: 'wyrmling', scale: 1.1, locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0x6a5ab8, belly: 0xc8c0f0, wing: 0x9af0ff, accent: 0xffffff, eyes: 0xffe860 },
    stats: { maxHp: 64, power: 14, armor: 5, resist: 10 }, speed: 7.4, abilities: ['c_shock_bite', 'c_spark_bolt', 'c_swoop'], xp: 1.5,
    biomes: { shardlands: 3 }, tame: { food: 'moonpetal', difficulty: 5, role: 'fighter' },
  }),
  creature({
    key: 'fulminant', name: 'The Fulminant', description: 'A colossus struck by lightning so often that the storm now lives inside it.',
    family: 'construct', temperament: 'aggressive', model: 'golem', scale: 1.5, behavior: 'guardian', rank: 'champion',
    colors: { body: 0x3a3a6a, belly: 0x5a5a9a, accent: 0xffe860, core: 0xffffff, eyes: 0xffe860 },
    stats: { maxHp: 100, power: 13, armor: 16, resist: 16 }, speed: 4,
    abilities: ['c_punch', 'c_slam', 'c_spark_volley', 'c_static_field', 'c_ground_pound', 'c_enrage'], xp: 1.5,
    aggroRange: 19, biomes: { shardlands: 0.3 }, tags: ['named'],
  }),

  // ================================================================ ocean and fresh water
  creature({
    key: 'silverdart', name: 'Silverdart', description: 'Quick silver fish that turn together like one animal.',
    family: 'aquatic', temperament: 'skittish', model: 'fish', locomotion: 'swimming', behavior: 'swimmer',
    colors: { body: 0xb8c8d8, belly: 0xf0f4f8, accent: 0x5a8ab8 },
    stats: { maxHp: 12, power: 3 }, speed: 5.6, abilities: ['c_nip'], xp: 0.3, group: [3, 6], habitat: 'water', aggroRange: 6,
    biomes: { ocean: 9, meadow: 4, forest: 4, savanna: 3, jungle: 4, bog: 3, pinewood: 3, tundra: 2 },
  }),
  creature({
    key: 'tideclaw', name: 'Tideclaw', description: 'A blue shore crab. It waves its claws at you; this is not a greeting.',
    family: 'aquatic', temperament: 'neutral', model: 'crab', scale: 0.9, locomotion: 'amphibious', behavior: 'melee',
    colors: { body: 0x3a6aa8, belly: 0xe8d8b8, accent: 0xe8603a, legs: 0x2a4a7a },
    stats: { maxHp: 55, power: 10, armor: 12 }, speed: 4.8, abilities: ['c_claw', 'c_harden'], group: [1, 3],
    biomes: { ocean: 6, meadow: 1 }, tame: { food: 'raw_fish', difficulty: 2, role: 'guardian' },
  }),
  creature({
    key: 'reefreaver', name: 'Reefreaver', description: 'A big, blunt-headed hunter fish. It bites first and tastes later.',
    family: 'aquatic', temperament: 'aggressive', model: 'razorfin', scale: 0.75, locomotion: 'swimming', behavior: 'swimmer',
    colors: { body: 0x4a5a6a, belly: 0xd8e0e8, accent: 0x2a343e },
    stats: { maxHp: 80, power: 14 }, speed: 6.4, abilities: ['c_bite', 'c_torpedo'], xp: 1.4, habitat: 'water', minLevel: 4, aggroRange: 15,
    biomes: { ocean: 4 },
  }),
  creature({
    key: 'stingribbon', name: 'Stingribbon', description: 'A ribbon of an eel that crackles when it is annoyed, which is always.',
    family: 'aquatic', temperament: 'aggressive', model: 'eel', locomotion: 'swimming', behavior: 'swimmer',
    colors: { body: 0x2e4a5a, belly: 0xe8e060, accent: 0x7af0ff },
    stats: { maxHp: 46, power: 11 }, speed: 5.8, abilities: ['c_shock_bite'], group: [1, 2], habitat: 'water', minLevel: 2, aggroRange: 11,
    biomes: { ocean: 5, bog: 3, jungle: 3 },
  }),
  creature({
    key: 'saltwing', name: 'Saltwing', description: 'A white seabird that follows boats, swimmers and anything else that might drop food.',
    family: 'bird', temperament: 'passive', model: 'hawk', scale: 0.8, locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0xf0f2f4, belly: 0xffffff, wing: 0x8a94a0, beak: 0xe8a020 },
    stats: { maxHp: 16, power: 4 }, speed: 7.8, abilities: ['c_peck'], xp: 0.3, group: [1, 3],
    biomes: { ocean: 6 }, time: 'day', tame: { food: 'raw_fish', difficulty: 2, role: 'gatherer' },
  }),
  creature({
    key: 'lanternfin', name: 'Lanternfin', description: 'A slow fish that glows in the dark water like a sunken star.',
    family: 'aquatic', temperament: 'passive', model: 'fish', scale: 1.3, locomotion: 'swimming', behavior: 'swimmer',
    colors: { body: 0x2a3a6a, belly: 0x7af0e0, accent: 0xffe880, eyes: 0xffe880 },
    stats: { maxHp: 20, power: 4 }, speed: 4.2, abilities: ['c_nip'], xp: 0.4, group: [1, 3], habitat: 'water',
    biomes: { ocean: 5, sporewood: 4, shardlands: 2 }, time: 'night',
  }),
  creature({
    key: 'tidemaw', name: 'Old Tidemaw', description: 'Fishermen blame every lost net on it. They are usually right.',
    family: 'aquatic', temperament: 'aggressive', model: 'razorfin', scale: 1.3, locomotion: 'swimming', behavior: 'swimmer', rank: 'champion',
    colors: { body: 0x2e3a4a, belly: 0xc8d0d8, accent: 0x8a2a2a, eyes: 0xff4a3a },
    stats: { maxHp: 80, power: 13, armor: 6 }, speed: 6.8, abilities: ['c_bite', 'c_rend', 'c_torpedo', 'c_tail_sweep'], xp: 1.4,
    habitat: 'water', aggroRange: 18, biomes: { ocean: 0.3 }, minLevel: 5, tags: ['named'],
  }),

  // ================================================================ cave dwellers
  creature({
    key: 'dripwing', name: 'Dripwing', description: 'Pale cave bats that hang in clusters and drop all at once.',
    family: 'beast', temperament: 'aggressive', model: 'bat', scale: 0.9, locomotion: 'flying', behavior: 'flyer',
    colors: { body: 0x8a8490, wing: 0xb8b0c0, belly: 0xd8d0e0, eyes: 0xff6a6a },
    stats: { maxHp: 20, power: 7 }, speed: 7.6, abilities: ['c_nip', 'c_swoop'], xp: 0.5, group: [2, 4], habitat: 'cave',
    biomes: { meadow: 5, forest: 5, pinewood: 5, savanna: 4, jungle: 4, desert: 4, bog: 3, alpine: 3, tundra: 3 },
  }),
  creature({
    key: 'pallidspinner', name: 'Pallid Spinner', description: 'A blind white spider that has never needed to see you.',
    family: 'insect', temperament: 'aggressive', model: 'spider', scale: 1.1, behavior: 'ambusher',
    colors: { body: 0xd8d4c8, accent: 0xa89a80, legs: 0xb8b0a0, eyes: 0xd83a3a },
    stats: { maxHp: 48, power: 10 }, speed: 6.2, abilities: ['c_venom_bite', 'c_web_spit'], group: [1, 2], habitat: 'cave',
    biomes: { meadow: 3, forest: 4, pinewood: 4, savanna: 3, jungle: 4, desert: 3, bog: 4, alpine: 3, tundra: 3, sporewood: 3, ashlands: 2 },
  }),
  creature({
    key: 'gritblob', name: 'Gritblob', description: 'A grey slime that eats stone, slowly, and adventurers, less slowly.',
    family: 'aberration', temperament: 'aggressive', model: 'slime', scale: 1.1, locomotion: 'hopping', behavior: 'melee',
    colors: { body: 0x7a7c84, core: 0xe8c060, accent: 0x4a4c54 },
    stats: { maxHp: 50, power: 9, armor: 6 }, speed: 4.4, abilities: ['c_nip', 'c_slam'], group: [1, 3], habitat: 'cave',
    biomes: { meadow: 4, forest: 3, pinewood: 3, savanna: 3, desert: 3, alpine: 4, tundra: 3, shardlands: 3, ashlands: 3, ocean: 2 },
  }),
  creature({
    key: 'tunnelmauler', name: 'Tunnel Mauler', description: 'A pale, eyeless lizard that fills the tunnel it lives in.',
    family: 'reptile', temperament: 'aggressive', model: 'lizard', scale: 1.4, behavior: 'melee',
    colors: { body: 0xc8b8a8, belly: 0xe8dcd0, accent: 0x8a6a5a, eyes: 0xf0f0f0 },
    stats: { maxHp: 85, power: 13, armor: 6 }, speed: 5.8, abilities: ['c_bite', 'c_tail_sweep', 'c_rend'], xp: 1.3, habitat: 'cave', minLevel: 5,
    biomes: { forest: 2, pinewood: 2, jungle: 3, desert: 2, bog: 2, alpine: 2, tundra: 2, sporewood: 3, shardlands: 3, ashlands: 3, savanna: 2 },
  }),
];
