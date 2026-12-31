/**
 * The main story, "the Kindler's first steps": ten guided steps from the first conversation to the first
 * journey, then the endless goal of freeing more lands. The next step follows from what is completed, so
 * the chain needs no state of its own.
 */
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { Rng, hash32, hashString } from '../../core/rng';
import type { Rarity } from '../items/types';
import type { Poi } from '../world/types';
import { HERBS, type LandBook, WOODS, areaOf, nearestFirst } from './land';
import { type GearPick, gearReward, healthPotion, pay } from './rewards';
import { numberWord } from './texts';
import type { QuestDraft, QuestLand, QuestObjective, QuestRewards, QuestTurnIn } from './types';

export const FIRST_LANDS_GOAL = 2;
const LIBERATE_PREFIX = 'main:liberate:';
/** Wild creatures count from a little way outside the last houses. */
const SAFE_MARGIN = 12;
/** A camp further from the starting town than this, or more than this many levels above it, is no first camp. */
const CAMP_REACH = 460;
const CAMP_LEVELS = 3;
const PROWLERS = 6;

export interface ChainContext {
  game: Game;
  player: Entity;
  book: LandBook;
  home: QuestLand;
}

interface ChainStep {
  key: string;
  /** Skipped by "I know the way". */
  intro: boolean;
  /** Line of the journal's chronicle once done. */
  chronicle(c: ChainContext): string;
  build(c: ChainContext): Pick<QuestDraft, 'title' | 'summary' | 'objectives' | 'rewards'> & Partial<QuestDraft>;
}

type Objective = Omit<QuestObjective, 'progress'>;

const levelOf = (c: ChainContext): number => c.player.player?.level ?? 1;
const gear = (c: ChainContext, seedKey: string, pick: GearPick, level: number, rarity: Rarity) =>
  gearReward(new Rng(hash32(c.game.seed ^ hashString(seedKey))), c.player.player?.classKey ?? '', pick, level, rarity);
const at = (p: Poi): { x: number; z: number; poiId: string } => ({ x: p.x, z: p.z, poiId: p.id });

function elderSpot(c: ChainContext): { x: number; z: number; poiId: string } {
  const s = c.home.settlement;
  const m = c.book.npcSpot(s, 'questgiver') ?? s;
  return { x: m.x, z: m.z, poiId: s.id };
}

function toElder(c: ChainContext): QuestTurnIn {
  const { x, z, poiId } = elderSpot(c);
  return { mode: 'npc', poiId, role: 'questgiver', label: `the elder of ${c.home.settlement.name}`, x, z };
}

const placesNear = (c: ChainContext, list: readonly Poi[]): Poi[] => nearestFirst(list, c.home.settlement);

/** The first camp to clear: at home, or a neighbour's when it is close and not much stronger. */
function firstCamp(c: ChainContext): Poi | undefined {
  const own = placesNear(c, c.home.places.minor.filter((p) => p.type === 'camp'))[0];
  if (own) return own;
  const abroad = c.book.neighbours(c.home).flatMap((l) => l.places.minor.filter((p) => p.type === 'camp' && p.level <= c.home.zone.level + CAMP_LEVELS));
  const s = c.home.settlement;
  return placesNear(c, abroad).find((p) => Math.hypot(p.x - s.x, p.z - s.z) <= CAMP_REACH);
}

const canBeFreed = (l: QuestLand): boolean => l.places.lair !== null && l.places.dungeons.length > 0;

/** The land whose Warden is the first to fall: home, unless it has no lair or no dungeon to wake it with. */
function trialLand(c: ChainContext): QuestLand {
  return canBeFreed(c.home) ? c.home : c.book.neighbours(c.home).find(canBeFreed) ?? c.home;
}

const STEPS: ChainStep[] = [
  {
    key: 'main:elder',
    intro: true,
    chronicle: (c) => `You came to ${c.home.settlement.name} with ember-light in your hands, and its elder knew you for a Kindler.`,
    build(c) {
      return {
        title: 'A Cold Beacon',
        summary: `Our beacon has been dark since before my hair was grey, and here you stand with ember-light in your hands. Come and speak with me beside the notice board, Kindler.`,
        hint: 'Look at someone and press {action:interact} to talk. The marker on the right of the screen shows the way.',
        objectives: [{ label: `Speak with the elder of ${c.home.settlement.name}`, goal: 1, spec: { type: 'talk', role: 'questgiver', poiId: c.home.settlement.id, area: areaOf(elderSpot(c), 5) }, target: elderSpot(c) }],
        rewards: pay(levelOf(c), 1.5, 5),
      };
    },
  },
  {
    key: 'main:pack',
    intro: true,
    chronicle: () => 'You put your pack in order: something on your hand, something in your stomach.',
    build(c) {
      return {
        title: 'What You Carry',
        summary: 'Nobody lights a fire with empty hands. I have put a ring and some bread in your pack. Wear the one, eat the other, and learn where your things are before you need them in a hurry.',
        hint: 'Open your pack with {panel:inventory} and pick an item to equip or use it. Bound to a quick slot, food and potions answer to {action:quick1}, {action:quick2}, {action:quick3} and {action:quick4}.',
        objectives: [
          { label: 'Equip something from your pack', goal: 1, spec: { type: 'equip' } },
          { label: 'Eat or drink something', goal: 1, spec: { type: 'consume' } },
        ],
        gifts: [{ key: 'worn_ring', count: 1, gear: { level: 1, rarity: 'uncommon', seed: hash32(c.game.seed ^ 0x51a6) } }, { key: 'hearth_loaf', count: 2 }],
        rewards: pay(levelOf(c), 2, 0, { key: healthPotion(levelOf(c)), count: 2 }),
      };
    },
  },
  {
    key: 'main:wilds',
    intro: true,
    chronicle: (c) => `You met the wild things past the last houses of ${c.home.settlement.name}, and they gave way.`,
    build(c) {
      const s = c.home.settlement;
      // Towards the first camp or place, just past the hostile-free ground around the town.
      const toward = firstCamp(c) ?? placesNear(c, c.home.places.minor)[0] ?? c.home.places.lair ?? s;
      const d = Math.hypot(toward.x - s.x, toward.z - s.z) || 1;
      return {
        title: 'Past the Last Houses',
        summary: 'The guard keeps the wild out of the town, not off the road. Go past the last houses and defeat three creatures. Watch how they move: every one of them draws breath before it strikes.',
        hint: 'Attack with {action:attack}. When the ground lights up or a creature rears back, roll through the blow with {action:dodge}: nothing can touch you while you roll.',
        objectives: [{
          label: 'Creatures defeated outside the town', goal: 3, spec: { type: 'kill', outside: areaOf(s, s.radius + SAFE_MARGIN) },
          target: { x: Math.round(s.x + ((toward.x - s.x) / d) * 90), z: Math.round(s.z + ((toward.z - s.z) / d) * 90) },
        }],
        rewards: pay(levelOf(c), 5, 5, { key: 'bandage', count: 3 }),
      };
    },
  },
  {
    key: 'main:skill',
    intro: true,
    chronicle: () => 'You turned what the fight had taught you into a skill of your own.',
    build(c) {
      return {
        title: 'The First Lesson',
        summary: 'You came back different. Good. A fight you do not learn from is only a bruise. Sit down a moment and decide what this one taught you.',
        hint: 'Every level brings skill points. Open the skills window with {panel:skills} and spend one. You can take them back later, so choose what looks like fun.',
        objectives: [
          { label: 'Reach level 2', goal: 2, spec: { type: 'level' } },
          { label: 'Spend a skill point', goal: 1, spec: { type: 'skill' } },
        ],
        rewards: pay(levelOf(c), 1.5, 0, { key: 'minor_mana_potion', count: 2 }),
      };
    },
  },
  {
    key: 'main:craft',
    intro: true,
    chronicle: (c) => `With wood and herbs from ${c.home.zone.name} you made your first piece of work.`,
    build(c) {
      const s = c.home.settlement;
      const bench = c.book.stationSpot(s, 'workbench') ?? s;
      const grove = placesNear(c, c.home.places.minor.filter((p) => p.type === 'grove'))[0];
      return {
        title: 'Made by Hand',
        summary: 'The land gives to those who ask it properly. Bring in some wood or a handful of herbs, then make something of them. The workbench is free, and so is my advice: start small.',
        hint: 'Break a tree trunk with a hatchet, or pick herbs with {action:interact}. Logs become planks and planks become sticks in the crafting window; at the workbench, a plank and a stick already make a signpost.',
        objectives: [
          { label: 'Wood or herbs gathered', goal: 4, spec: { type: 'collect', items: [...WOODS, ...HERBS] }, ...(grove ? { target: at(grove) } : {}) },
          { label: 'Make something at a workbench or station', goal: 1, spec: { type: 'craft', stations: ['workbench', 'forge', 'anvil', 'loom', 'alchemy', 'cooking'] }, target: { x: bench.x, z: bench.z, poiId: s.id } },
        ],
        rewards: pay(levelOf(c), 2.5, 5, { key: 'copper_hatchet', count: 1 }, { key: 'copper_ingot', count: 3 }),
      };
    },
  },
  {
    key: 'main:waystone',
    intro: true,
    chronicle: (c) => `The waystone of ${c.home.settlement.name} woke under your hand and will always call you back.`,
    build(c) {
      const s = c.home.settlement;
      const stone = c.book.markers(s.id).find((m) => m.type === 'waystone') ?? s;
      return {
        title: 'The Stone in the Square',
        summary: 'You have walked past the old stone in the square a dozen times by now. Lay your hand on it. It remembers Kindlers, and once it knows you, no road home is ever long again.',
        hint: 'Touch the waystone with {action:interact}. You can travel between attuned waystones from the map, {panel:map}.',
        objectives: [{ label: `Attune the waystone of ${s.name}`, goal: 1, spec: { type: 'attune', poiId: s.id, area: areaOf(stone, 6) }, target: { x: stone.x, z: stone.z, poiId: s.id } }],
        rewards: pay(levelOf(c), 2, 0, { key: 'recall_scroll', count: 2 }),
      };
    },
  },
  {
    key: 'main:camp',
    intro: true,
    chronicle: () => 'You broke the camp that troubled the road, and the elder gave you a sail to ride the wind.',
    build(c) {
      const camp = firstCamp(c);
      const wilds = placesNear(c, c.home.places.minor)[0];
      const objectives: Objective[] = camp
        ? [{ label: `${camp.name} cleared`, goal: 1, spec: { type: 'clear', poiId: camp.id }, target: at(camp) }]
        : [{ label: `Hostile creatures defeated in ${c.home.zone.name}`, goal: PROWLERS, spec: { type: 'kill', hostile: true, zoneId: c.home.zone.id }, ...(wilds ? { target: at(wilds) } : {}) }];
      return {
        title: camp ? `Smoke at ${camp.name}` : 'Prowlers on the Road',
        summary: camp
          ? `There is smoke at ${camp.name}, and it is not ours. Drive out what sits around that fire, then come back to me. I have kept something of my own Kindler days that you will need.`
          : 'Things that used to keep to the thickets now hunt on the open road. Thin them out, then come back to me. I have kept something of my own Kindler days that you will need.',
        hint: camp ? 'Pull enemies away one at a time, and eat before you go in: a meal heals over time and strengthens you.' : 'Hostile creatures roam away from the town, and more of them after dark.',
        outro: 'My old glider. Jump, then press jump again in the air, and it will carry you. Start from somewhere high!',
        objectives,
        turnIn: toElder(c),
        rewards: { ...pay(levelOf(c), 5, 15, gear(c, 'main:camp', 'armor', levelOf(c) + 1, 'uncommon')), unlocks: [{ key: 'glider', tier: 1, label: 'Glider' }] },
      };
    },
  },
  {
    key: 'main:dungeon',
    intro: false,
    chronicle: (c) => `You went under the ground of ${trialLand(c).zone.name} and came up again. The Warden's altar began to glow.`,
    build(c) {
      const land = trialLand(c);
      const d = placesNear(c, land.places.dungeons)[0];
      const own = land === c.home ? '' : ` It lies in ${land.zone.name}, for ours has none.`;
      return {
        title: d ? `Down into ${d.name}` : 'Down into the Dark',
        summary: `What put out our beacon drinks its strength from below. Go down into ${d?.name ?? 'the nearest dungeon'} and break its hold; only then will the Warden's altar answer you.${own}`,
        hint: 'With the glider, leap from a height, press {action:jump} again in the air and steer with the camera. In the dungeon, the last door is sealed: find the key first.',
        objectives: [{ label: `A dungeon of ${land.zone.name} cleared`, goal: 1, spec: { type: 'clear', place: 'dungeon', zoneId: land.zone.id }, ...(d ? { target: at(d) } : {}) }],
        rewards: pay(levelOf(c), 6, 20, gear(c, 'main:dungeon', 'weapon', Math.max(levelOf(c), land.zone.level + 1) + 1, 'rare'), { key: healthPotion(levelOf(c)), count: 3 }),
      };
    },
  },
  {
    key: 'main:warden',
    intro: false,
    chronicle: (c) => `The Warden of ${trialLand(c).zone.name} fell, and its beacon burned again for all to see.`,
    build(c) {
      const land = trialLand(c);
      const lair = land.places.lair;
      const where = lair ? { target: at(lair) } : {};
      return {
        title: `The Warden of ${land.zone.name}`,
        summary: `The altar at ${lair?.name ?? 'the lair'} is awake, and so is what it holds. Call the Warden out, end its watch, and bring the fire back to our beacon. I am too old to watch from close by, but I will be watching.`,
        hint: 'Go in rested, with potions in your quick slots. Lock on with {action:lockOn}, watch the ground, and strike after its big attacks, not during them.',
        objectives: [
          { label: 'Wake the Warden at its altar', goal: 1, spec: { type: 'any', of: [{ type: 'use', kind: 'boss_altar', ...(lair ? { area: areaOf(lair, lair.radius + 6) } : {}) }, { type: 'liberate', zoneId: land.zone.id }] }, ...where },
          { label: `${land.zone.name} freed and its beacon relit`, goal: 1, spec: { type: 'liberate', zoneId: land.zone.id }, ...where },
        ],
        rewards: pay(levelOf(c), 8, 40, gear(c, 'main:warden', 'accessory', levelOf(c) + 1, 'rare')),
      };
    },
  },
  {
    key: 'main:horizon',
    intro: false,
    chronicle: (c) => `You left ${c.home.zone.name} in the light and walked on, towards the next dark hill.`,
    build(c) {
      const next = [...c.book.neighbours(c.home)].sort((a, b) => a.zone.level - b.zone.level)[0];
      const s = next?.settlement;
      return {
        title: 'The Next Dark Hill',
        summary: `Look from the beacon at dusk and count the hills that stay dark. Every one of them is somebody's home.${s ? ` ${s.name} in ${next.zone.name} is the closest, and they have waited as long as we did.` : ''} Go on, Kindler. We will keep the fire.`,
        hint: 'Each land has its own level, shown when you enter it and on the map, {panel:map}. Everything you have earned comes with you.',
        objectives: [{ label: 'Set foot in a neighbouring land', goal: 1, spec: { type: 'enter', not: c.home.zone.id }, ...(s ? { target: at(s) } : {}) }],
        rewards: pay(levelOf(c), 4, 10, { key: 'recall_scroll', count: 2 }),
      };
    },
  },
];

const RARITY_BY_GOAL: Rarity[] = ['rare', 'epic', 'epic', 'legendary'];

/** The endless goal: free `goal` lands in all. Each one pays more than the last. */
function liberateGoal(goal: number): ChainStep {
  const round = Math.round(Math.log2(goal / FIRST_LANDS_GOAL));
  const rarity = RARITY_BY_GOAL[round] ?? 'mythic';
  return {
    key: `${LIBERATE_PREFIX}${goal}`,
    intro: false,
    chronicle: () => `${numberWord(goal)} lands now burn their beacons because of you.`,
    build(c) {
      const level = levelOf(c);
      return {
        title: `${numberWord(goal)} Fires on the Hills`,
        summary: `One beacon is a comfort. ${numberWord(goal)} are a road that anyone can walk by night. Find the lands that still sit in the dark, wake their Wardens, and see that the count reaches ${numberWord(goal).toLowerCase()}.`,
        hint: 'In every land: clear one of its dungeons to wake the altar, then face the Warden in its lair.',
        objectives: [{ label: 'Lands freed', goal, spec: { type: 'liberate' }, ...nextLair(c) }],
        rewards: pay(level, 6 + round * 2, 0, gear(c, `liberate:${goal}:w`, 'weapon', level + 1, rarity), gear(c, `liberate:${goal}:a`, 'accessory', level + 1, rarity), { key: 'polished_gem', count: 2 + round }),
      };
    },
  };
}

/** The lair of the gentlest land around home that is not free yet. */
function nextLair(c: ChainContext): { target?: { x: number; z: number; poiId: string } } {
  const freed = c.player.player?.liberated ?? {};
  const open = [c.home, ...c.book.neighbours(c.home)].filter((l) => !freed[l.zone.id] && canBeFreed(l)).sort((a, b) => a.zone.level - b.zone.level)[0];
  return open?.places.lair ? { target: at(open.places.lair) } : {};
}

export const CHAIN_KEYS: readonly string[] = STEPS.map((s) => s.key);
export const INTRO_KEYS: readonly string[] = STEPS.filter((s) => s.intro).map((s) => s.key);

function nextStep(completed: Record<string, number>): ChainStep {
  for (const s of STEPS) if (!completed[s.key]) return s;
  let goal = FIRST_LANDS_GOAL;
  while (completed[`${LIBERATE_PREFIX}${goal}`]) goal *= 2;
  return liberateGoal(goal);
}

function stepOf(key: string): ChainStep | undefined {
  return key.startsWith(LIBERATE_PREFIX) ? liberateGoal(Number(key.slice(LIBERATE_PREFIX.length))) : STEPS.find((s) => s.key === key);
}

export const nextStepKey = (completed: Record<string, number>): string => nextStep(completed).key;

export function buildStep(c: ChainContext, completed: Record<string, number>): QuestDraft {
  const step = nextStep(completed);
  const s = c.home.settlement;
  return {
    key: step.key,
    kind: 'main',
    level: c.game.progression.effectiveZoneLevel(c.home.zone.level, c.player),
    giverNpcId: c.game.npcs.idsAt(s.id, 'questgiver')[0] ?? null,
    poiId: s.id,
    turnIn: { mode: 'auto' },
    subject: step.key,
    ...step.build(c),
  };
}

/** Title and chronicle line of a finished step. */
export function describeStep(c: ChainContext, key: string): { title: string; text: string } | null {
  const step = stepOf(key);
  return step ? { title: step.build(c).title, text: step.chronicle(c) } : null;
}

/** Everything the introductory steps would still unlock, granted when they are skipped. */
export function introUnlocks(c: ChainContext, completed: Record<string, number>): NonNullable<QuestRewards['unlocks']> {
  return STEPS.filter((s) => s.intro && !completed[s.key]).flatMap((s) => s.build(c).rewards.unlocks ?? []);
}
