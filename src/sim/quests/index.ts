/**
 * QUESTS. Quests are plain data (see types.ts): the engine here accepts them, moves their objectives from
 * events, and pays them out. The main story comes from chain.ts, everything else from templates that are
 * drawn afresh for each settlement and day (templates.ts).
 */
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { Rng, hash32, hashString } from '../../core/rng';
import type { System } from '../../core/system';
import { creatures, items, recipes } from '../../content';
import { INTRO_KEYS, type ChainContext, buildStep, describeStep, introUnlocks, nextStepKey } from './chain';
import { LandBook } from './land';
import { type QuestSignal, advance, applySignal, isDone, measure } from './objectives';
import { createTemplates } from './templates';
import type {
  ChronicleEntry, ObjectiveType, OfferContext, OfferSource, QuestApi, QuestDraft, QuestInstance, QuestRewardItem, QuestTemplate,
} from './types';

/** Side quests, bounties and errands that can be active at once. The main story does not count. */
export const MAX_ACTIVE = 12;
/** Sunrise on the day clock: when notices are replaced and bounties run out. */
const DAWN = 0.24;
/** Offers worked out per settlement and day; what the player sees is picked from these. */
const CANDIDATES: Record<OfferSource, number> = { giver: 9, board: 8 };
const BOARD_OFFERS = 3;
/** Work every land always has, so nobody leaves a settlement without a quest. */
const EVERGREEN = ['gen:hunt', 'gen:gather', 'gen:hunt', 'gen:gather'];
const SLOW_SECONDS = 0.5;
/** A quest champion is brought to its lair when the player is this close to it, and not if one is already about. */
const LAIR_RANGE = 44;
const LAIR_CLEARANCE = 16;
const NPC_ROLE = 'questgiver';

interface PlayerQuests {
  active: QuestInstance[];
  tracked: string | null;
  /** Quest key -> times completed. */
  completed: Record<string, number>;
  chronicle: ChronicleEntry[];
  /** Quest day the two records below belong to. */
  day: number;
  /** `<source>:<settlement>` -> ids offered there today. Fixed the first time the player looks. */
  offered: Record<string, string[]>;
  /** Ids of the day's quests that are already completed. */
  done: Record<string, 1>;
  /** Counter for ids of quests started by other modules. */
  serial: number;
}

interface QuestSave {
  players: Record<string, PlayerQuests>;
}

const freshState = (day: number): PlayerQuests => ({ active: [], tracked: null, completed: {}, chronicle: [], day, offered: {}, done: {}, serial: 0 });
const settled = (q: QuestInstance): boolean => q.objectives.every(isDone);

export function createQuestSystem(game: Game): System & QuestApi {
  const events = game.events;
  const book = new LandBook(game);
  const templates: QuestTemplate[] = createTemplates(book);
  const states = new Map<number, PlayerQuests>();
  /** Candidates per source, settlement, day, level and class. Rebuilt on demand, never saved. */
  const drafts = new Map<string, QuestInstance[]>();
  /** Champions brought to their lairs, by quest id. */
  const lairs = new Map<string, number>();
  let subscriptions: Array<() => void> = [];
  let slowTimer = 0;
  /** Players whose story and saved objectives need a look on the next tick. */
  const fresh = new Set<number>();

  const questDay = (): number => (game.time.dayTime >= DAWN ? game.time.day : game.time.day - 1);

  function stateOf(player: Entity): PlayerQuests {
    let s = states.get(player.id);
    if (!s) states.set(player.id, (s = freshState(questDay())));
    return s;
  }

  const credited = (actor: Entity | null): Entity | null => {
    if (!actor) return null;
    if (actor.player) return actor;
    const owner = game.entities.get(actor.creature?.ownerId);
    return owner?.player ? owner : null;
  };

  // ------------------------------------------------------------------ objectives

  function signal(player: Entity, s: QuestSignal): void {
    const state = states.get(player.id);
    if (!state?.active.length) return;
    // Completing a quest changes the list, and may start the next step.
    for (const q of [...state.active]) {
      let changed = false;
      for (const o of q.objectives) if (applySignal(o, s, player, game, book)) changed = true;
      if (changed) update(player, q);
    }
  }

  const look = (player: Entity, ...kinds: ObjectiveType[]): void => signal(player, { type: 'state', kinds: kinds.length ? kinds : null });

  /** React to changed objectives: tell the interface, and finish the quest when nothing is left to do. */
  function update(player: Entity, q: QuestInstance): void {
    const wasReady = q.ready;
    q.ready = settled(q);
    events.emit('quest:progress', { player, quest: q });
    if (!q.ready || wasReady) return;
    if (q.turnIn.mode === 'auto') {
      complete(player, q);
      return;
    }
    events.emit('quest:ready', { player, quest: q });
    // An errand is finished by talking to the very person who settles it.
    if (q.kind === 'errand') return;
    const where = q.turnIn.mode === 'npc' ? `See ${q.turnIn.label}.` : 'Hand it in at the notice board.';
    events.emit('ui:toast', { text: `${q.title}: done. ${where}`, kind: 'quest', icon: 'check' });
  }

  // ------------------------------------------------------------------ taking and finishing quests

  function instance(id: string, draft: QuestDraft): QuestInstance {
    const { objectives, gifts: _gifts, ...rest } = draft;
    return { ...rest, id, ready: false, objectives: objectives.map((o) => ({ ...o, progress: 0 })) };
  }

  function give(player: Entity, item: QuestRewardItem): void {
    const g = item.gear;
    const stack = g ? game.items.createGear(item.key, g.level, g.rarity, g.seed) : { key: item.key, count: item.count };
    const left = game.items.give(player, stack);
    // A full pack never costs a reward: what does not fit lies at the player's feet.
    if (left > 0) game.items.spawnDrop(player.pos, { ...stack, count: left }, player.id);
  }

  function add(player: Entity, q: QuestInstance, gifts: readonly QuestRewardItem[] = []): void {
    const state = stateOf(player);
    state.active.push(q);
    const tracked = state.active.find((a) => a.id === state.tracked);
    if (!tracked) state.tracked = q.id;
    for (const g of gifts) give(player, g);
    events.emit('quest:accepted', { player, quest: q });
    if (state.tracked === q.id) events.emit('quest:tracked', { player, quest: q });
    events.emit('sfx', { name: 'quest_accept' });
    events.emit('ui:toast', { text: q.kind === 'main' ? `Next: ${q.title}` : `Accepted: ${q.title}`, kind: 'quest' });
    // Some of it may be done already.
    let changed = false;
    for (const o of q.objectives) if (applySignal(o, { type: 'state', kinds: null }, player, game, book)) changed = true;
    if (changed) update(player, q);
  }

  function remove(player: Entity, q: QuestInstance): boolean {
    const state = stateOf(player);
    const at = state.active.indexOf(q);
    if (at < 0) return false;
    state.active.splice(at, 1);
    lairs.delete(q.id);
    return true;
  }

  /** Give the tracker something to follow after a quest left the log: the story first. */
  function retrack(player: Entity, left: QuestInstance): void {
    const state = stateOf(player);
    if (state.tracked !== left.id) return;
    const next = state.active.find((q) => q.kind === 'main') ?? state.active[0] ?? null;
    state.tracked = next?.id ?? null;
    events.emit('quest:tracked', { player, quest: next });
  }

  function complete(player: Entity, q: QuestInstance): boolean {
    for (const o of q.objectives) {
      if (o.spec.type !== 'collect' || !o.spec.consume) continue;
      let owed = o.goal;
      for (const key of o.spec.items) {
        const n = Math.min(owed, game.items.count(player, key));
        if (n > 0 && game.items.take(player, key, n)) owed -= n;
      }
    }
    // Out of the log before anything is paid: nothing a reward sets off can pay it twice.
    if (!remove(player, q)) return false;
    const state = stateOf(player);
    state.completed[q.key] = (state.completed[q.key] ?? 0) + 1;
    if (q.kind === 'main') record(player, state, q.key, false);
    else state.done[q.id] = 1;

    const r = q.rewards;
    if (r.gold > 0 && player.inventory) player.inventory.gold += r.gold;
    for (const item of r.items) give(player, item);
    for (const u of r.unlocks ?? []) game.progression.grantUnlock(player, u.key, u.tier);
    if (r.reputation > 0 && q.poiId) game.npcs.addReputation(player, q.poiId, r.reputation);
    if (r.gold > 0) events.emit('inventory:changed', { entity: player });

    events.emit('sfx', { name: 'quest_complete' });
    events.emit('ui:banner', { title: q.title, subtitle: q.outro ?? `+${r.xp} XP   +${r.gold} gold`, kind: 'quest' });
    if (q.outro) events.emit('ui:toast', { text: q.outro, kind: 'quest', icon: 'feather' });
    events.emit('quest:completed', { player, quest: q });
    if (r.xp > 0) game.progression.addXp(player, r.xp, 'quest');
    advanceChain(player);
    retrack(player, q);
    return true;
  }

  // ------------------------------------------------------------------ the main story

  function chainContext(player: Entity): ChainContext | null {
    const home = book.home();
    return home ? { game, player, book, home } : null;
  }

  function record(player: Entity, state: PlayerQuests, key: string, skipped: boolean): void {
    const c = chainContext(player);
    const line = c && describeStep(c, key);
    if (line) state.chronicle.push({ key, ...line, day: game.time.day, ...(skipped ? { skipped: true } : {}) });
  }

  /** Start the next step of the story if none is running. */
  function advanceChain(player: Entity): void {
    const state = stateOf(player);
    if (state.active.some((q) => q.kind === 'main')) return;
    const c = chainContext(player);
    if (!c) return;
    const { gifts, ...draft } = buildStep(c, state.completed);
    add(player, instance(draft.key, draft), gifts);
  }

  const canSkip = (player: Entity): boolean => INTRO_KEYS.includes(nextStepKey(stateOf(player).completed));

  // ------------------------------------------------------------------ offers

  function offerContext(player: Entity, poiId: string, source: OfferSource, day: number): OfferContext | null {
    const land = book.landOf(poiId);
    if (!land) return null;
    return {
      game, player, source, day, land,
      rng: new Rng(hash32(hashString(`${source}:${poiId}:${day}`) ^ game.seed)),
      level: game.progression.effectiveZoneLevel(land.zone.level, player),
      neighbours: () => book.neighbours(land),
    };
  }

  /** The day's candidates of a settlement, in the order they are offered. The same for everyone of a class and world tier. */
  function candidates(player: Entity, poiId: string, source: OfferSource, day: number): QuestInstance[] {
    const ctx = offerContext(player, poiId, source, day);
    if (!ctx) return [];
    const cacheKey = `${source}|${poiId}|${day}|${ctx.level}|${player.player?.classKey ?? ''}`;
    const known = drafts.get(cacheKey);
    if (known) return known;

    const list: QuestInstance[] = [];
    const subjects = new Set<string>();
    const used = new Map<string, number>();
    const attempt = (t: QuestTemplate): void => {
      const draft = t.build(ctx);
      if (!draft || subjects.has(draft.subject)) return;
      subjects.add(draft.subject);
      used.set(t.key, (used.get(t.key) ?? 0) + 1);
      list.push(instance(`${source}:${poiId}:${day}:${list.length}`, draft));
    };
    const pool = templates.filter((t) => (t.weight[source] ?? 0) > 0);
    // Each repeat makes a kind of quest a quarter as likely, which keeps a day's offers varied.
    for (let i = 0; pool.length && i < 40 && list.length < CANDIDATES[source]; i++) {
      attempt(ctx.rng.weighted(pool, (t) => (t.weight[source] ?? 0) * Math.pow(0.25, used.get(t.key) ?? 0)));
    }
    for (const key of EVERGREEN) {
      const t = templates.find((x) => x.key === key);
      if (t) attempt(t);
    }
    if (drafts.size > 64) drafts.clear();
    drafts.set(cacheKey, list);
    return list;
  }

  /** Whether there is still something to do in a quest for this player. */
  function worthOffering(player: Entity, q: QuestInstance): boolean {
    return !q.objectives.some((o) => {
      const s = o.spec;
      if (s.type === 'clear' && s.poiId) return game.places.isCleared(s.poiId);
      if (s.type === 'collect' || s.type === 'position') return false;
      return (measure(s, player, game, book) ?? 0) >= o.goal;
    });
  }

  function rollDay(state: PlayerQuests, day: number): void {
    if (state.day === day) return;
    state.day = day;
    state.offered = {};
    state.done = {};
  }

  function offers(player: Entity, poiId: string, source: OfferSource): QuestInstance[] {
    const state = stateOf(player);
    const day = questDay();
    rollDay(state, day);
    const all = candidates(player, poiId, source, day);
    const slot = `${source}:${poiId}`;
    let ids = state.offered[slot];
    if (!ids) {
      const count = source === 'board' ? BOARD_OFFERS : 2 + (hash32(hashString(`count:${poiId}:${day}`) ^ game.seed) % 3);
      // Not twice the same request in one settlement: the board leaves out what its people ask for, and the other way round.
      const other = source === 'board' ? 'giver' : 'board';
      const taken = new Set([
        ...state.active.map((q) => q.subject),
        ...candidates(player, poiId, other, day).filter((q) => state.offered[`${other}:${poiId}`]?.includes(q.id)).map((q) => q.subject),
      ]);
      const open = all.filter((q) => !taken.has(q.subject) && worthOffering(player, q));
      state.offered[slot] = ids = open.slice(0, count).map((q) => q.id);
    }
    return all.filter((q) => ids.includes(q.id) && !state.done[q.id] && !state.active.some((a) => a.id === q.id));
  }

  function acceptBlocker(player: Entity): string | null {
    const n = stateOf(player).active.reduce((k, q) => k + (q.kind === 'main' ? 0 : 1), 0);
    return n >= MAX_ACTIVE ? `You already carry ${MAX_ACTIVE} quests. Finish or abandon one first.` : null;
  }

  function refuse(player: Entity, text: string): void {
    events.emit('ui:toast', { text, kind: 'warn' });
    events.emit('sfx', { name: 'ui_error', pos: player.pos });
  }

  /** Bounties run out at dawn. One that is finished can still be handed in. */
  function expire(player: Entity): void {
    const state = states.get(player.id);
    if (!state) return;
    const day = questDay();
    rollDay(state, day);
    for (const q of [...state.active]) {
      if (q.expiresDay === undefined || q.expiresDay >= day || q.ready) continue;
      remove(player, q);
      events.emit('quest:abandoned', { player, quest: q });
      events.emit('ui:toast', { text: `Bounty expired: ${q.title}`, kind: 'warn' });
      retrack(player, q);
    }
  }

  // ------------------------------------------------------------------ handing in

  const meets = (q: QuestInstance, npc: Entity): boolean =>
    q.turnIn.mode === 'npc' && npc.npc !== undefined && npc.npc.role === q.turnIn.role && npc.npc.poiId === q.turnIn.poiId;

  function handInsFor(player: Entity, npc: Entity): QuestInstance[] {
    if (!npc.npc) return [];
    const talk: QuestSignal = { type: 'talk', npcId: npc.npc.npcId, role: npc.npc.role, poiId: npc.npc.poiId };
    // An errand is done by the conversation itself, whether or not its event has arrived yet.
    return stateOf(player).active.filter((q) => meets(q, npc) && q.objectives.every((o) => isDone(o) || advance(o.spec, talk) > 0));
  }

  function handInsAtBoard(player: Entity, poiId: string): QuestInstance[] {
    return stateOf(player).active.filter((q) => {
      const t = q.turnIn;
      if (!q.ready || t.mode === 'auto' || t.poiId !== poiId) return false;
      // Where nobody holds the role, the board takes the message.
      return t.mode === 'board' || game.npcs.idsAt(poiId, t.role).length === 0;
    });
  }

  function handIn(player: Entity, questId: string): boolean {
    const q = stateOf(player).active.find((a) => a.id === questId);
    if (!q) return false;
    // What has to be handed over must still be there.
    for (const o of q.objectives) applySignal(o, { type: 'state', kinds: ['collect'] }, player, game, book);
    q.ready = settled(q);
    return q.ready && complete(player, q);
  }

  // ------------------------------------------------------------------ quest champions

  /** Bring the creature of a kill quest to its lair when the player comes near and it is not already there. */
  function tendLairs(player: Entity, state: PlayerQuests): void {
    for (const q of state.active) {
      for (const o of q.objectives) {
        const s = o.spec;
        if (s.type !== 'kill' || !s.lair || !s.creature || isDone(o)) continue;
        const { x, z } = s.lair;
        const d = Math.hypot(player.pos.x - x, player.pos.z - z);
        if (d > LAIR_RANGE || d < LAIR_CLEARANCE || !game.world.isLoaded(x, z)) continue;
        const own = game.entities.get(lairs.get(q.id));
        if (own && (own.vitals?.hp ?? 0) > 0) continue;
        const pos = { x: x + 0.5, y: game.world.generator.surfaceHeight(x, z) + 1, z: z + 0.5 };
        if (game.entities.queryRadius(pos, LAIR_RANGE).some((e) => e.def === s.creature && !e.removed && (e.vitals?.hp ?? 0) > 0)) continue;
        const beast = game.spawner.spawnCreature(s.creature, pos, { level: q.level + 1, spawnId: `quest:${q.id}` });
        if (beast) lairs.set(q.id, beast.id);
      }
    }
  }

  // ------------------------------------------------------------------ conversations and the notice board

  function openOffers(poiId: string, source: OfferSource, npcId: string | null): void {
    events.emit('ui:open', { panel: 'quest-offers', data: { poiId, source, npcId } });
  }

  /** A settlement with nobody in a role must not strand a quest: its notice board speaks for whoever is missing. */
  function readBoard(player: Entity, poiId: string): void {
    const missing = new Set<string>();
    for (const q of stateOf(player).active) {
      for (const o of q.objectives) {
        if (o.spec.type === 'talk' && o.spec.poiId === poiId && game.npcs.idsAt(poiId, o.spec.role).length === 0) missing.add(o.spec.role);
      }
    }
    for (const role of missing) signal(player, { type: 'talk', npcId: '', role, poiId });
  }

  const dialogProvider = (npc: Entity, player: Entity) => {
    const info = npc.npc;
    if (!info?.poiId || !player.player) return [];
    const poiId = info.poiId;
    const list = handInsFor(player, npc).map((q, i) => ({
      id: `quest:handin:${q.id}`, label: `About that task... (${q.title})`, icon: 'check', order: 10 + i,
      run: (): void => {
        signal(player, { type: 'talk', npcId: info.npcId, role: info.role, poiId });
        handIn(player, q.id);
      },
    }));
    if (info.role !== NPC_ROLE) return list;
    const n = offers(player, poiId, 'giver').length;
    if (n > 0) list.push({ id: 'quest:offers', label: `Is there work for me? (${n})`, icon: 'exclamation', order: 40, run: () => openOffers(poiId, 'giver', info.npcId) });
    if (book.home()?.settlement.id === poiId && canSkip(player)) {
      list.push({ id: 'quest:skip', label: 'I know the way. (Skip the first steps)', icon: 'compass', order: 90, run: () => void api.skipIntro(player) });
    }
    return list;
  };

  const api: System & QuestApi = {
    name: 'quests',

    init(): void {
      const STATEFUL: ObjectiveType[] = ['discover', 'enter'];
      subscriptions = [
        game.npcs.addDialogProvider(dialogProvider),
        events.on('player:spawned', ({ player }) => fresh.add(player.id)),
        events.on('combat:death', ({ entity, killer }) => {
          const player = credited(killer);
          if (!player || !entity.creature || !states.get(player.id)?.active.length) return;
          signal(player, { type: 'kill', victim: entity, zoneId: game.world.generator.zoneAt(entity.pos.x, entity.pos.z).id });
        }),
        events.on('inventory:changed', ({ entity }) => {
          if (entity.player) look(entity, 'collect');
        }),
        events.on('item:pickup', ({ entity }) => {
          if (entity.player) look(entity, 'collect');
        }),
        events.on('item:crafted', ({ entity, recipe, stack }) => {
          if (entity.player) signal(entity, { type: 'craft', item: stack.key, count: stack.count, station: recipes.find(recipe)?.station ?? 'hand' });
        }),
        events.on('item:equipped', ({ entity, slot, stack }) => {
          if (entity.player && stack) signal(entity, { type: 'equip', slot });
        }),
        events.on('item:used', ({ entity, key }) => {
          const kind = items.find(key)?.kind;
          if (entity.player && (kind === 'food' || kind === 'consumable')) signal(entity, { type: 'consume', item: key });
        }),
        events.on('player:discovered', ({ player }) => look(player, ...STATEFUL)),
        events.on('player:zoneEntered', ({ player }) => look(player, ...STATEFUL)),
        events.on('player:levelUp', ({ player }) => look(player, 'level')),
        events.on('player:skill', ({ player }) => look(player, 'skill')),
        events.on('place:cleared', ({ poiId, player }) => {
          const who = player ?? game.player;
          const poi = who && game.world.generator.poiDetail(poiId)?.poi;
          if (who && poi) signal(who, { type: 'clear', poiId, zoneId: poi.zoneId, place: poi.type });
        }),
        events.on('place:attuned', ({ player, poiId }) => signal(player, { type: 'attune', poiId })),
        events.on('land:liberated', ({ player }) => look(player, 'liberate')),
        events.on('npc:talk', ({ player, npc }) => {
          if (npc.npc) signal(player, { type: 'talk', npcId: npc.npc.npcId, role: npc.npc.role, poiId: npc.npc.poiId });
        }),
        events.on('pet:tamed', ({ player, record: pet }) => {
          if (creatures.has(pet.creatureKey)) signal(player, { type: 'tame', creature: pet.creatureKey });
        }),
        events.on('interact', ({ player, focus }) => {
          const at = focus.block ?? game.entities.get(focus.entityId)?.pos;
          if (!at) return;
          signal(player, { type: 'use', kind: focus.kind, x: at.x, z: at.z });
          if (focus.kind !== 'questboard') return;
          const settlement = book.settlementAt(at.x, at.z);
          if (!settlement) return;
          readBoard(player, settlement.id);
          openOffers(settlement.id, 'board', null);
        }),
        events.on('time:dayStart', () => {
          if (game.player) expire(game.player);
        }),
      ];
    },

    update(dt: number): void {
      const player = game.player;
      if (!player?.player) return;
      if (fresh.size) {
        // A tick after spawning, so that the interface of a new game hears about the first step.
        const due = fresh.has(player.id);
        fresh.clear();
        if (due) {
          expire(player);
          look(player);
          advanceChain(player);
        }
      }
      slowTimer -= dt;
      if (slowTimer > 0) return;
      slowTimer = SLOW_SECONDS;
      const state = stateOf(player);
      if (state.day !== questDay()) expire(player);
      if (!state.active.length) return;
      look(player, 'position');
      tendLairs(player, state);
    },

    save(): QuestSave {
      return { players: Object.fromEntries([...states].map(([id, s]) => [String(id), s])) };
    },

    load(data: unknown): void {
      states.clear();
      drafts.clear();
      lairs.clear();
      for (const [id, s] of Object.entries((data as QuestSave | undefined)?.players ?? {})) states.set(Number(id), { ...freshState(questDay()), ...s });
    },

    dispose(): void {
      for (const off of subscriptions) off();
      subscriptions = [];
    },

    active: (player) => stateOf(player).active,
    isCompleted: (player, key) => (stateOf(player).completed[key] ?? 0) > 0,

    tracked(player): QuestInstance | null {
      const state = stateOf(player);
      return state.active.find((q) => q.id === state.tracked) ?? null;
    },

    track(player, questId): void {
      const state = stateOf(player);
      const quest = state.active.find((q) => q.id === questId) ?? null;
      if (state.tracked === (quest?.id ?? null)) return;
      state.tracked = quest?.id ?? null;
      events.emit('quest:tracked', { player, quest });
    },

    abandon(player, questId): boolean {
      const q = stateOf(player).active.find((a) => a.id === questId);
      if (!q || q.kind === 'main' || !remove(player, q)) return false;
      events.emit('quest:abandoned', { player, quest: q });
      events.emit('ui:toast', { text: `Abandoned: ${q.title}`, kind: 'info' });
      retrack(player, q);
      return true;
    },

    offers,
    acceptBlocker,

    accept(player, offerId): boolean {
      const [source, ...rest] = offerId.split(':');
      const poiId = rest.slice(0, -2).join(':');
      if (source !== 'giver' && source !== 'board') return false;
      const offer = offers(player, poiId, source).find((q) => q.id === offerId);
      if (!offer) return false;
      const blocker = acceptBlocker(player);
      if (blocker) {
        refuse(player, blocker);
        return false;
      }
      add(player, structuredClone(offer));
      return true;
    },

    start(player, draft): QuestInstance | null {
      const state = stateOf(player);
      if (state.active.some((q) => q.subject === draft.subject && q.key === draft.key)) return null;
      const blocker = draft.kind === 'main' ? null : acceptBlocker(player);
      if (blocker) {
        refuse(player, blocker);
        return null;
      }
      const q = instance(`${draft.key}#${++state.serial}`, draft);
      add(player, q, draft.gifts);
      return q;
    },

    handInsFor,
    handInsAtBoard,
    handIn,

    addTemplate(template): void {
      if (templates.some((t) => t.key === template.key)) throw new Error(`duplicate quest template "${template.key}"`);
      templates.push(template);
      drafts.clear();
    },

    canSkipIntro: canSkip,

    skipIntro(player): boolean {
      const c = chainContext(player);
      if (!c || !canSkip(player)) return false;
      const state = stateOf(player);
      const unlocks = introUnlocks(c, state.completed);
      const current = state.active.find((q) => q.kind === 'main');
      if (current) remove(player, current);
      for (const key of INTRO_KEYS) {
        if (state.completed[key]) continue;
        state.completed[key] = 1;
        record(player, state, key, true);
      }
      for (const u of unlocks) game.progression.grantUnlock(player, u.key, u.tier);
      events.emit('ui:toast', { text: 'Then take the glider, and mind the wind. Jump, and jump again in the air.', kind: 'quest', icon: 'feather' });
      advanceChain(player);
      if (current) retrack(player, current);
      return true;
    },

    chronicle: (player) => stateOf(player).chronicle,
    questDay,
  };
  return api;
}
