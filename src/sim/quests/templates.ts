/** The generated quests: what settlements ask for, drawn from what really exists in and around their land. */
import { items } from '../../content';
import type { ItemDef } from '../items/types';
import type { Poi } from '../world/types';
import { type LandBook, areaOf, champions, commissions, creatureYields, huntable, plantYields, tameable } from './land';
import { gearReward, pay, supplies } from './rewards';
import { WORDING, type WordingKey, fill, plural, roleName, stationName } from './texts';
import type { OfferContext, QuestDraft, QuestRewards, QuestTemplate, QuestTurnIn } from './types';

type Vars = Record<string, string | number>;

/** Errands do not go further than this. */
const ERRAND_REACH = 750;
const PARCEL_ROLES = ['vendor', 'smith', 'alchemist', 'cook', 'trainer', 'questgiver'];
/** Clear of the footprint of a place, for creatures that must stand on open ground. */
const LAIR_GAP = 9;

const itemOf = (key: string): ItemDef => items.get(key);

export function createTemplates(book: LandBook): QuestTemplate[] {
  /** Where a quest of this settlement is handed in: to its elder, or at the board for bounties. */
  function homeTurnIn(ctx: OfferContext): QuestTurnIn {
    const s = ctx.land.settlement;
    if (ctx.source === 'board') return { mode: 'board', poiId: s.id, ...xz(book.boardSpot(s)) };
    return { mode: 'npc', poiId: s.id, role: 'questgiver', label: `the elder of ${s.name}`, ...xz(book.npcSpot(s, 'questgiver') ?? s) };
  }

  function draft(ctx: OfferContext, wording: WordingKey, subject: string, vars: Vars, rewards: QuestRewards, rest: Pick<QuestDraft, 'objectives'> & Partial<QuestDraft>): QuestDraft {
    const s = ctx.land.settlement;
    const all: Vars = { town: s.name, land: ctx.land.zone.name, ...vars };
    const w = WORDING[wording];
    return {
      key: `gen:${wording}`,
      title: fill(ctx.rng.pick(w.titles), all),
      summary: capital(fill(ctx.rng.pick(w.summaries), all)),
      kind: ctx.source === 'board' ? 'bounty' : 'side',
      level: ctx.level,
      giverNpcId: ctx.source === 'giver' ? ctx.game.npcs.idsAt(s.id, 'questgiver')[0] ?? null : null,
      poiId: s.id,
      rewards,
      turnIn: homeTurnIn(ctx),
      subject,
      ...(ctx.source === 'board' ? { expiresDay: ctx.day } : {}),
      ...rest,
    };
  }

  /** A place in the land to send a hunter or gatherer to. */
  function ground(ctx: OfferContext): Poi {
    const spots = [...ctx.land.places.minor, ...ctx.land.places.waystones].filter((p) => p.type !== 'camp');
    return spots.length ? ctx.rng.pick(spots) : ctx.land.places.lair ?? ctx.land.settlement;
  }

  const reputation = (ctx: OfferContext, base: number): number => (ctx.source === 'board' ? Math.round(base * 0.7) : base);
  /** Bounties are quick work with a supply reward half of the time; quests from people always add something. */
  const extra = (ctx: OfferContext) => (ctx.source === 'board' && ctx.rng.chance(0.5) ? null : supplies(ctx.rng, ctx.level));

  return [
    {
      key: 'gen:hunt',
      weight: { giver: 3, board: 5 },
      build(ctx) {
        const prey = huntable(ctx.land.zone.biome, ctx.land.zone.level);
        if (!prey.length) return null;
        const biome = ctx.land.zone.biome;
        const c = ctx.rng.weighted(prey, (d) => d.biomes[biome] ?? 0);
        const n = ctx.rng.int(4, 6) + (c.group[1] >= 3 ? 2 : 0);
        const at = ground(ctx);
        return draft(ctx, 'hunt', `kill:${c.key}`, { creature: c.name, creatures: plural(c.name), n, place: at.name }, pay(ctx.level, 0.6 + n * 0.08, reputation(ctx, 10), extra(ctx)), {
          objectives: [{ label: `${plural(c.name)} defeated`, goal: n, spec: { type: 'kill', creature: c.key, zoneId: ctx.land.zone.id }, target: spot(at) }],
          ...(c.time === 'night' ? { hint: 'They only come out after dark.' } : c.time === 'day' ? { hint: 'They are out by day and gone by dusk.' } : {}),
        });
      },
    },
    {
      key: 'gen:camp',
      weight: { giver: 2, board: 2 },
      build(ctx) {
        const camps = ctx.land.places.minor.filter((p) => p.type === 'camp');
        if (!camps.length) return null;
        const camp = ctx.rng.pick(camps);
        return draft(ctx, 'camp', `clear:${camp.id}`, { place: camp.name }, pay(ctx.level, 1.4, reputation(ctx, 14), extra(ctx)), {
          objectives: [{ label: `${camp.name} cleared`, goal: 1, spec: { type: 'clear', poiId: camp.id, fresh: true }, target: spot(camp) }],
        });
      },
    },
    {
      key: 'gen:dungeon',
      weight: { giver: 2.5, board: 0.6 },
      build(ctx) {
        const dungeons = ctx.land.places.dungeons;
        if (!dungeons.length) return null;
        const d = ctx.rng.pick(dungeons);
        const gear = gearReward(ctx.rng, ctx.player.player?.classKey ?? '', ctx.rng.chance(0.5) ? 'armor' : 'weapon', ctx.level + 1, ctx.rng.chance(0.3) ? 'rare' : 'uncommon');
        return draft(ctx, 'dungeon', `clear:${d.id}`, { place: d.name }, pay(ctx.level + 1, 2.4, reputation(ctx, 25), gear, extra(ctx)), {
          objectives: [
            { label: `Reach ${d.name}`, goal: 1, spec: { type: 'position', area: areaOf(d, 10) }, target: spot(d) },
            { label: 'Clear it to the last hall', goal: 1, spec: { type: 'clear', poiId: d.id, fresh: true }, target: spot(d) },
          ],
          hint: 'The last door is sealed. Its key lies elsewhere in the dungeon.',
        });
      },
    },
    {
      key: 'gen:gather',
      weight: { giver: 2, board: 3 },
      build(ctx) {
        const biome = ctx.land.zone.biome;
        const wild = creatureYields(biome, ctx.land.zone.level);
        const plants = plantYields(biome);
        const pick = ctx.rng.int(0, wild.length + plants.length - 1);
        const fromCreature = wild[pick];
        const key = fromCreature?.item ?? (plants[pick - wild.length] as string);
        const def = itemOf(key);
        const n = Math.max(3, Math.min(10, Math.round((fromCreature ? 24 : 30) / (3 + def.value)) + ctx.rng.int(2, 4)));
        const at = ground(ctx);
        const source = fromCreature ? `${plural(fromCreature.creature.name)} carry it` : `it can be had all over ${ctx.land.zone.name}`;
        const rewards = pay(ctx.level, 0.8, reputation(ctx, 10), extra(ctx));
        rewards.gold += Math.round(def.value * n * 0.6);
        return draft(ctx, 'gather', `item:${key}`, { item: def.name, n, source }, rewards, {
          objectives: [{ label: def.name, goal: n, spec: { type: 'collect', items: [key], consume: true }, target: spot(at) }],
        });
      },
    },
    {
      key: 'gen:commission',
      weight: { giver: 2, board: 0.8 },
      build(ctx) {
        const s = ctx.land.settlement;
        const stations = new Set(book.markers(s.id).filter((m) => m.type === 'station').map((m) => m.key as string));
        const choices = commissions(ctx.land.zone.biome, ctx.land.zone.level, stations);
        if (!choices.length) return null;
        const recipe = ctx.rng.pick(choices);
        const def = itemOf(recipe.output.item);
        const per = recipe.output.count;
        const n = per * Math.max(1, Math.min(4, Math.round(40 / (8 + def.value * per)) + ctx.rng.int(0, 1)));
        const station = stationName(recipe.station);
        const at = book.stationSpot(s, recipe.station) ?? s;
        const rewards = pay(ctx.level, 1, reputation(ctx, 12), extra(ctx));
        rewards.gold += Math.round(def.value * n * 0.9);
        return draft(ctx, 'commission', `item:${def.key}`, { item: def.name, n, station }, rewards, {
          objectives: [
            { label: `${def.name} made`, goal: n, spec: { type: 'craft', item: def.key }, target: { ...xz(at), poiId: s.id } },
            { label: `${def.name} to hand over`, goal: n, spec: { type: 'collect', items: [def.key], consume: true } },
          ],
          hint: `Made at the ${station} from ${recipe.inputs.map((i) => `${i.count} ${itemOf(i.item).name}`).join(' and ')}.`,
        });
      },
    },
    {
      key: 'gen:discover',
      weight: { giver: 2, board: 2 },
      build(ctx) {
        const spots = [...ctx.land.places.minor.filter((p) => p.type !== 'camp'), ...ctx.land.places.dungeons];
        if (!spots.length) return null;
        const p = ctx.rng.pick(spots);
        return draft(ctx, 'discover', `find:${p.id}`, { place: p.name }, pay(ctx.level, 0.7, reputation(ctx, 8), extra(ctx)), {
          objectives: [{ label: `${p.name} found`, goal: 1, spec: { type: 'discover', id: p.id }, target: spot(p) }],
        });
      },
    },
    {
      key: 'gen:champion',
      weight: { giver: 1.2, board: 1.4 },
      build(ctx) {
        const named = champions(ctx.land.zone.biome, ctx.land.zone.level);
        const wilds = ctx.land.places.minor.filter((p) => p.type !== 'camp' && p.type !== 'mine');
        if (!named.length || !wilds.length) return null;
        const c = ctx.rng.pick(named);
        const p = ctx.rng.pick(wilds);
        // On open ground on the far side of the place, seen from the settlement.
        const s = ctx.land.settlement;
        const d = Math.hypot(p.x - s.x, p.z - s.z) || 1;
        const reach = p.radius + LAIR_GAP;
        const lair = { x: Math.round(p.x + ((p.x - s.x) / d) * reach), z: Math.round(p.z + ((p.z - s.z) / d) * reach) };
        const gear = gearReward(ctx.rng, ctx.player.player?.classKey ?? '', ctx.rng.pick(['weapon', 'armor', 'accessory'] as const), ctx.level + 1, 'rare');
        return draft(ctx, 'champion', `kill:${c.key}`, { creature: c.name, place: p.name }, pay(ctx.level + 1, 2, reputation(ctx, 20), gear), {
          objectives: [{ label: `${c.name} defeated`, goal: 1, spec: { type: 'kill', creature: c.key, lair }, target: { ...lair, poiId: p.id } }],
          hint: 'A champion hits far harder than its kin. Bring potions and watch for its wind-up.',
        });
      },
    },
    {
      key: 'gen:attune',
      weight: { giver: 1.5 },
      build(ctx) {
        const stones = [...ctx.land.places.waystones, ...ctx.neighbours().slice(0, 3).map((l) => l.settlement)];
        if (!stones.length) return null;
        const p = ctx.rng.pick(stones);
        const own = p.type === 'waystone';
        const at = own ? p : book.markers(p.id).find((m) => m.type === 'waystone') ?? p;
        const name = own ? p.name : `${p.name} Waystone`;
        return draft(ctx, 'attune', `attune:${p.id}`, { place: name }, pay(ctx.level, own ? 0.9 : 1.4, reputation(ctx, 10), { key: 'recall_scroll', count: own ? 1 : 2 }), {
          objectives: [{ label: `${name} attuned`, goal: 1, spec: { type: 'attune', poiId: p.id, area: areaOf(at, 6) }, target: { ...xz(at), poiId: p.id } }],
        });
      },
    },
    {
      key: 'gen:errand',
      weight: { giver: 2 },
      build(ctx) {
        const s = ctx.land.settlement;
        const near = ctx.neighbours().filter((l) => Math.hypot(l.settlement.x - s.x, l.settlement.z - s.z) <= ERRAND_REACH).slice(0, 4);
        if (!near.length) return null;
        const to = ctx.rng.pick(near).settlement;
        const roles = [...new Set(book.markers(to.id).filter((m) => m.type === 'npc').map((m) => m.key as string))].filter((r) => PARCEL_ROLES.includes(r));
        if (!roles.length) return null;
        const role = ctx.rng.pick(roles);
        const npcId = ctx.game.npcs.idsAt(to.id, role)[0];
        const name = npcId ? ctx.game.npcs.nameOf(npcId) : '';
        // A name that is still the raw id means the townsfolk do not know this person.
        const who = name && name !== npcId ? `${name} the ${roleName(role)}` : `the ${roleName(role)}`;
        const at = xz(book.npcSpot(to, role) ?? to);
        const far = Math.hypot(to.x - s.x, to.z - s.z);
        return draft(ctx, 'errand', `errand:${to.id}`, { npc: who, town2: to.name }, pay(ctx.level, 1 + far / 500, reputation(ctx, 12), supplies(ctx.rng, ctx.level)), {
          kind: 'errand',
          objectives: [{ label: `Parcel for ${who} in ${to.name}`, goal: 1, spec: { type: 'talk', role, poiId: to.id, area: areaOf(at, 5), ...(npcId ? { npcId } : {}) }, target: { ...at, poiId: to.id } }],
          turnIn: { mode: 'npc', poiId: to.id, role, label: `${who} in ${to.name}`, ...at },
        });
      },
    },
    {
      key: 'gen:tame',
      weight: { giver: 1.2 },
      build(ctx) {
        // Only a companions module that keeps pets can ever report one as tamed.
        if (typeof ctx.game.getSystem('pets')?.save !== 'function') return null;
        const choices = tameable(ctx.land.zone.biome, ctx.land.zone.level);
        if (!choices.length) return null;
        const c = ctx.rng.pick(choices);
        const food = itemOf(c.tame?.food ?? 'berries');
        const at = ground(ctx);
        return draft(ctx, 'tame', `tame:${c.key}`, { creature: c.name, food: food.name }, pay(ctx.level, 1.3, reputation(ctx, 14), { key: food.key, count: 5 }), {
          objectives: [{ label: `${c.name} tamed`, goal: 1, spec: { type: 'tame', creature: c.key }, target: spot(at) }],
          hint: `Offer it ${food.name}, and do not startle it.`,
        });
      },
    },
  ];
}

const xz = (p: { x: number; z: number }): { x: number; z: number } => ({ x: p.x, z: p.z });
const spot = (p: Poi): { x: number; z: number; poiId: string } => ({ x: p.x, z: p.z, poiId: p.id });
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
