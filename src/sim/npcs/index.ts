import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { clamp, distXZ } from '../../core/math';
import { hash32, hashString } from '../../core/rng';
import type { System } from '../../core/system';
import { classes, items } from '../../content';
import { LEVEL_CAP, itemValueScale } from '../balance';
import { isNight } from '../core-systems';
import { overflow } from '../items/inventory';
import type { ItemStack } from '../items/types';
import { getStat } from '../stats/stats';
import type { Poi, ZoneInfo } from '../world/types';
import { type LandTopic, landHint } from './hints';
import { greeting } from './lines';
import { makeNpcId, parseNpcId, personName, personTitle } from './names';
import { createPeople } from './people';
import { type StockLine, TRADING_ROLES, generateStock, payout, unitPrice } from './stock';
import { type BuyBackEntry, type Conversation, type DialogOption, type DialogProvider, type NpcApi, STANDINGS, type ShopEntry, type StandingInfo } from './types';

/** Clock time a rested traveller wakes at, just after sunrise. */
export const WAKE_TIME = 0.26;
/** Reputation trading can earn with one settlement per day. */
export const TRADE_REPUTATION_CAP = 30;
/** Thanks of the settlement when its land is freed. */
const LIBERATION_REPUTATION = 100;
/** A conversation or a deal ends when the player is farther away than this. */
const TALK_RANGE = 8;
const DANGER_RANGE = 24;
const DANGER_HEIGHT = 8;
const BUY_BACK_SLOTS = 12;

interface DayTrade {
  day: number;
  bought: Record<string, number>;
}
interface DayGain {
  day: number;
  value: number;
}
interface NpcSave {
  reputation: Record<string, number>;
  trade: Record<string, DayTrade>;
  gain: Record<string, DayGain>;
}

const LAND_TOPICS: ReadonlyArray<[LandTopic, label: string, icon: string]> = [
  ['dungeons', 'What lies under this land?', 'key'],
  ['warden', 'Where is the Warden?', 'skull'],
  ['places', 'Anything else worth seeing?', 'compass'],
  ['wildlife', 'What lives out there?', 'paw'],
];

const cloneStack = (s: ItemStack, count: number): ItemStack => (s.gear ? { key: s.key, count, gear: { ...s.gear, affixes: s.gear.affixes.map((a) => ({ ...a })) } } : { key: s.key, count });

/**
 * TOWNSFOLK. The people of a settlement exist only while the player is near it (people.ts). Whatever
 * must outlast that is keyed by stable ids and saved here: reputation per settlement, and what was
 * bought from each shop today. Names, stock and greetings are recomputed from the seed.
 */
export function createNpcSystem(game: Game): System & NpcApi {
  const events = game.events;
  const people = createPeople(game);
  const providers: DialogProvider[] = [];
  const offs: Array<() => void> = [];
  const reputation = new Map<string, number>();
  const trade = new Map<string, DayTrade>();
  const gain = new Map<string, DayGain>();
  const soldHere = new Map<string, BuyBackEntry[]>();
  const shelves = new Map<string, { key: string; lines: StockLine[] }>();
  let talk: Conversation | null = null;
  let talks = 0;
  /** How often the player asked for places in this conversation, to tell of new ones each time. */
  let asked = 0;

  // ---------------------------------------------------------------- lookups

  const poiOf = (poiId: string): Poi | undefined => game.world.generator.poiDetail(poiId)?.poi;
  const zoneOf = (poi: Poi): ZoneInfo => game.world.generator.zoneById(poi.zoneId) ?? game.world.generator.zoneAt(poi.x, poi.z);

  function roleOf(npcId: string): string | null {
    const loaded = people.find(npcId);
    if (loaded?.npc) return loaded.npc.role;
    const id = parseNpcId(npcId);
    const marker = id && game.world.generator.poiDetail(id.poiId)?.markers[id.index];
    return marker && marker.type === 'npc' ? marker.key ?? 'villager' : null;
  }

  const fail = (text: string): void => {
    events.emit('sfx', { name: 'ui_error' });
    events.emit('ui:toast', { text, kind: 'warn' });
  };
  const levelAt = (player: Entity, poi: Poi): number => clamp(game.progression.effectiveZoneLevel(poi.level, player), 1, LEVEL_CAP);
  /** Shops restock at sunrise, so the small hours still belong to the day before. */
  const tradeDay = (): number => (game.time.dayTime < 0.24 ? game.time.day - 1 : game.time.day);

  // ---------------------------------------------------------------- reputation

  function standing(_player: Entity, poiId: string): StandingInfo {
    const value = Math.floor(reputation.get(poiId) ?? 0);
    let index = 0;
    for (let i = 1; i < STANDINGS.length; i++) if (value >= (STANDINGS[i] as { at: number }).at) index = i;
    const s = STANDINGS[index] as (typeof STANDINGS)[number];
    return { index, name: s.name, value, discount: s.discount, nextAt: STANDINGS[index + 1]?.at ?? null };
  }

  function addReputation(player: Entity, poiId: string, amount: number): void {
    if (!Number.isFinite(amount) || amount === 0) return;
    const before = standing(player, poiId);
    reputation.set(poiId, Math.max(0, Math.round(((reputation.get(poiId) ?? 0) + amount) * 100) / 100));
    const now = standing(player, poiId);
    if (now.value !== before.value) events.emit('npc:reputation', { player, poiId, value: now.value });
    if (now.index > before.index) {
      const place = poiOf(poiId)?.name ?? 'the settlement';
      events.emit('ui:toast', { text: `${now.name} in ${place}: prices are ${Math.round(now.discount * 100)}% better and more is on offer`, kind: 'good', icon: 'heart' });
    }
  }

  /** Trading earns goodwill in proportion to what the deal is worth in this land, up to a daily limit. */
  function tradeGoodwill(player: Entity, poi: Poi, gold: number): void {
    const day = tradeDay();
    let g = gain.get(poi.id);
    if (!g || g.day !== day) gain.set(poi.id, (g = { day, value: 0 }));
    const amount = Math.min(TRADE_REPUTATION_CAP - g.value, gold / itemValueScale(levelAt(player, poi)));
    if (amount <= 0) return;
    g.value += amount;
    addReputation(player, poi.id, amount);
  }

  // ---------------------------------------------------------------- shops

  function shopBlocker(npcId: string): string | null {
    const role = roleOf(npcId);
    if (!role || !TRADING_ROLES.has(role)) return 'Has nothing to sell.';
    return isNight(game.time.dayTime) ? 'Closed until sunrise.' : null;
  }

  function shelfOf(player: Entity, npcId: string): StockLine[] {
    const id = parseNpcId(npcId);
    const poi = id && poiOf(id.poiId);
    const role = roleOf(npcId);
    if (!poi || !role || !TRADING_ROLES.has(role)) return [];
    const level = levelAt(player, poi);
    const day = tradeDay();
    const key = `${day}|${level}`;
    let shelf = shelves.get(npcId);
    if (!shelf || shelf.key !== key) {
      shelf = { key, lines: generateStock(game.items, { seed: game.seed, npcId, role, day, level, biome: zoneOf(poi).biome }) };
      shelves.set(npcId, shelf);
    }
    return shelf.lines;
  }

  function boughtToday(npcId: string): DayTrade {
    const day = tradeDay();
    let t = trade.get(npcId);
    if (!t || t.day !== day) trade.set(npcId, (t = { day, bought: {} }));
    return t;
  }

  const settlementOf = (npcId: string): string => parseNpcId(npcId)?.poiId ?? '';

  function entryOf(line: StockLine, npcId: string, rank: number): ShopEntry {
    return {
      id: line.id, stack: line.stack, price: unitPrice(game.items.buyValue(line.stack), rank),
      left: Math.max(0, line.count - (boughtToday(npcId).bought[line.id] ?? 0)),
      locked: line.standing > rank ? `Offered to a ${STANDINGS[line.standing]?.name ?? 'Friend'} of the settlement.` : null,
    };
  }

  /** The merchant, when the player is close enough to deal with them. */
  function merchant(player: Entity, npcId: string): Entity | null {
    const npc = people.find(npcId);
    if (!npc || !npc.npc || !player.inventory || (player.vitals && player.vitals.hp <= 0)) return null;
    return distXZ(npc.pos, player.pos) <= TALK_RANGE ? npc : null;
  }

  function settle(player: Entity, npc: Entity, npcId: string, stack: ItemStack, count: number, gold: number, bought: boolean): void {
    events.emit('inventory:changed', { entity: player });
    events.emit('sfx', { name: 'coin' });
    events.emit('npc:trade', { player, npc, itemKey: stack.key, count, bought, gold });
    events.emit('npc:shop', { npcId });
  }

  function buy(player: Entity, npcId: string, entryId: string, count = 1): number {
    const npc = merchant(player, npcId);
    const inv = player.inventory;
    const line = shelfOf(player, npcId).find((l) => l.id === entryId);
    if (!npc || !inv || !line || !Number.isInteger(count) || count < 1) return 0;
    const poiId = settlementOf(npcId);
    const entry = entryOf(line, npcId, standing(player, poiId).index);
    const refuse = (text: string): number => {
      fail(text);
      return 0;
    };
    if (entry.locked) return refuse(entry.locked);
    if (entry.left < count) return refuse(entry.left ? `Only ${entry.left} left today.` : 'Sold out until tomorrow.');
    const price = entry.price * count;
    if (inv.gold < price) return refuse('Not enough gold.');
    const goods = cloneStack(line.stack, count);
    if (overflow(inv, goods) > 0) return refuse('Your pack is full.');
    inv.gold -= price;
    const today = boughtToday(npcId).bought;
    today[line.id] = (today[line.id] ?? 0) + count;
    game.items.give(player, goods);
    settle(player, npc, npcId, goods, count, price, true);
    const poi = poiOf(poiId);
    if (poi) tradeGoodwill(player, poi, price);
    return count;
  }

  function sellPrice(player: Entity, npcId: string, stack: ItemStack): number {
    const kind = items.find(stack.key)?.kind;
    if (!kind || kind === 'quest' || kind === 'key') return 0;
    return payout(game.items.sellValue(stack), standing(player, settlementOf(npcId)).index);
  }

  /** Take part of a stack out of one inventory slot, keeping quick-use keys on another stack of the same item if there is one. */
  function takeFromSlot(player: Entity, index: number, count: number): void {
    const inv = player.inventory;
    const stack = inv?.slots[index];
    if (!inv || !stack) return;
    stack.count -= count;
    if (stack.count > 0) return;
    inv.slots[index] = null;
    const q = inv.quick.indexOf(index);
    if (q < 0) return;
    const other = inv.slots.findIndex((s, i) => s?.key === stack.key && !inv.quick.includes(i));
    game.items.setQuick(player, q, other >= 0 ? other : null);
  }

  function sell(player: Entity, npcId: string, invIndex: number, count?: number): number {
    const npc = merchant(player, npcId);
    const inv = player.inventory;
    const stack = inv?.slots[invIndex];
    if (!npc || !inv || !stack || !TRADING_ROLES.has(npc.npc?.role ?? '')) return 0;
    const n = Math.min(stack.count, count ?? stack.count);
    if (!Number.isInteger(n) || n < 1) return 0;
    const sold = cloneStack(stack, n);
    const price = sellPrice(player, npcId, sold);
    if (price <= 0) {
      fail('Nobody here would take that.');
      return 0;
    }
    takeFromSlot(player, invIndex, n);
    inv.gold += price;
    let list = soldHere.get(npcId);
    if (!list) soldHere.set(npcId, (list = []));
    list.unshift({ stack: sold, price });
    if (list.length > BUY_BACK_SLOTS) list.length = BUY_BACK_SLOTS;
    settle(player, npc, npcId, sold, n, price, false);
    const poi = poiOf(settlementOf(npcId));
    if (poi) tradeGoodwill(player, poi, price);
    return price;
  }

  function buyBack(player: Entity, npcId: string, index: number): boolean {
    const npc = merchant(player, npcId);
    const inv = player.inventory;
    const list = soldHere.get(npcId);
    const entry = list?.[index];
    if (!npc || !inv || !list || !entry) return false;
    if (inv.gold < entry.price) {
      fail('Not enough gold.');
      return false;
    }
    if (overflow(inv, entry.stack) > 0) {
      fail('Your pack is full.');
      return false;
    }
    list.splice(index, 1);
    inv.gold -= entry.price;
    game.items.give(player, entry.stack);
    settle(player, npc, npcId, entry.stack, entry.stack.count, entry.price, true);
    return true;
  }

  function openShop(player: Entity, npcId: string): boolean {
    const blocked = shopBlocker(npcId);
    if (blocked) {
      fail(blocked);
      return false;
    }
    if (!merchant(player, npcId)) return false;
    events.emit('ui:open', { panel: 'shop', data: { npcId } });
    return true;
  }

  // ---------------------------------------------------------------- rest and training

  function restCost(player: Entity, npcId: string): number {
    const poi = poiOf(settlementOf(npcId));
    return poi ? unitPrice(4 + 2 * levelAt(player, poi), standing(player, poi.id).index) : 0;
  }

  function inDanger(player: Entity): boolean {
    if (game.combat.inCombat(player)) return true;
    for (const e of game.entities.queryRadius(player.pos, DANGER_RANGE)) {
      if (e.kind === 'creature' && e.vitals && e.vitals.hp > 0 && Math.abs(e.pos.y - player.pos.y) < DANGER_HEIGHT && game.combat.isHostile(e, player)) return true;
    }
    return false;
  }

  function restBlocker(player: Entity, npcId: string): string | null {
    if (roleOf(npcId) !== 'cook') return 'There are no beds for hire here.';
    if (inDanger(player)) return 'Not while danger is near.';
    if ((player.inventory?.gold ?? 0) < restCost(player, npcId)) return 'You cannot pay for a bed.';
    return null;
  }

  function rest(player: Entity, npcId: string): boolean {
    const npc = merchant(player, npcId);
    const poi = poiOf(settlementOf(npcId));
    const inv = player.inventory;
    if (!npc || !poi || !inv || !player.player) return false;
    const blocked = restBlocker(player, npcId);
    if (blocked) {
      fail(blocked);
      return false;
    }
    inv.gold -= restCost(player, npcId);
    const t = game.time;
    // The time system announces a dawn that ends a night; sleeping through a whole day skips both and is announced here.
    const slept = !isNight(t.dayTime);
    if (t.dayTime >= 0.24) t.day++;
    t.dayTime = WAKE_TIME;
    if (slept) events.emit('time:dayStart', { day: t.day });
    const v = player.vitals;
    if (v) {
      v.hp = getStat(player, 'maxHp');
      v.mp = getStat(player, 'maxMp');
      v.stamina = getStat(player, 'maxStamina');
    }
    player.player.respawn = { x: player.pos.x, y: player.pos.y, z: player.pos.z };
    events.emit('inventory:changed', { entity: player });
    events.emit('sfx', { name: 'heal' });
    events.emit('ui:banner', { title: `Morning in ${poi.name}`, subtitle: 'You wake rested. Should you fall, you will return here.', kind: 'discover' });
    events.emit('npc:rested', { player, poiId: poi.id });
    return true;
  }

  const respecCost = (player: Entity): number => itemValueScale(player.player?.level ?? 1) * 4;

  function spentPoints(player: Entity): number {
    let n = 0;
    const skills = player.player?.skills;
    if (skills) for (const key in skills) n += skills[key] ?? 0;
    return n;
  }

  function respec(player: Entity): void {
    const inv = player.inventory;
    const cost = respecCost(player);
    if (!inv || inv.gold < cost || spentPoints(player) === 0) return;
    inv.gold -= cost;
    game.progression.respec(player);
    events.emit('inventory:changed', { entity: player });
    events.emit('sfx', { name: 'coin' });
    setTopic('main');
    say('There. Forget what your hands know and ask them again. Every point is yours to spend anew.');
  }

  function takeUpClass(player: Entity, classKey: string): void {
    const pc = player.player;
    const cls = classes.find(classKey);
    if (!pc || !cls) return;
    const first = !pc.classes[classKey];
    if (!game.progression.switchClass(player, classKey)) return say('Catch your breath first. Nobody changes their footing in the middle of a swing.');
    if (first) lendGear(player, classKey);
    setTopic('main');
    say(first
      ? `So you would walk the ${cls.name}'s road. Take these, they are worn but honest. You begin at the beginning, and everything you were is kept safe for your return.`
      : `Welcome back to the ${cls.name}'s road. You are exactly as far along it as when you left.`);
  }

  /** Someone new to a class gets its starting weapon, in hand if what they carry is of no use to them now. */
  function lendGear(player: Entity, classKey: string): void {
    const inv = player.inventory;
    if (!inv) return;
    for (const given of classes.get(classKey).startingItems) {
      const slot = items.find(given.key)?.slot;
      if (!slot) continue;
      const stack = game.items.createGear(given.key, 1, 'common', hashString(given.key));
      if (game.items.give(player, stack) > 0) {
        game.items.spawnDrop(player.pos, stack, player.id);
        continue;
      }
      const worn = inv.equipment[slot];
      if (worn && !game.items.equipBlocker(player, worn)) continue;
      const at = inv.slots.findIndex((s) => s?.gear === stack.gear);
      if (at >= 0) game.items.equip(player, at);
    }
  }

  // ---------------------------------------------------------------- conversations

  const announce = (): void => events.emit('npc:dialog', { conversation: talk });

  function say(text: string): void {
    if (!talk) return;
    talk.text = text;
    announce();
  }

  function setTopic(topic: string): void {
    if (talk) talk.topic = topic;
  }

  function endConversation(): void {
    if (!talk) return;
    talk = null;
    people.talkingTo = null;
    announce();
  }

  const back: DialogOption = { id: 'back', label: 'Something else.', icon: 'arrow', order: 890, closes: false, run: () => setTopic('main') };
  const farewell: DialogOption = { id: 'farewell', label: 'Farewell.', icon: 'cross', order: 900, run: () => {} };

  function mainOptions(npc: Entity, player: Entity, npcId: string, role: string): DialogOption[] {
    const out: DialogOption[] = [];
    if (TRADING_ROLES.has(role)) {
      out.push({ id: 'trade', label: role === 'cook' ? 'What is in the larder?' : 'Show me your wares.', icon: 'coin', order: 200, disabled: shopBlocker(npcId) ?? undefined, run: () => void openShop(player, npcId) });
    }
    if (role === 'cook') {
      out.push({ id: 'rest', label: `Rest until morning (${restCost(player, npcId)} gold)`, icon: 'moon', order: 300, disabled: restBlocker(player, npcId) ?? undefined, run: () => void rest(player, npcId) });
    }
    if (role === 'trainer') {
      out.push({
        id: 'train', label: 'I want to walk another road.', icon: 'star', order: 200, closes: false,
        run: () => {
          setTopic('classes');
          say('Four roads, and you may walk them all, one at a time. Each keeps its own level and skills. Leave one and it waits for you exactly as you left it. Your gear, gold, boons and unlocks go with you on every road.');
        },
      });
      const cost = respecCost(player);
      const spent = spentPoints(player);
      out.push({
        id: 'respec', label: `Help me unlearn my skills (${cost} gold)`, icon: 'book', order: 210, closes: false,
        disabled: spent === 0 ? 'You have not spent any skill points yet.' : (player.inventory?.gold ?? 0) < cost ? 'Not enough gold.' : undefined,
        run: () => {
          setTopic('respec');
          say(`I will clear all ${spent} of the skill points you have spent as a ${classes.find(player.player?.classKey)?.name ?? 'fighter'} and hand them back to spend anew. Your other roads are not touched. Sure?`);
        },
      });
    }
    out.push({
      id: 'land', label: 'Tell me about this land.', icon: 'map', order: 400, closes: false,
      run: () => {
        setTopic('land');
        const poi = poiOf(npc.npc?.poiId ?? '');
        if (poi) say(landHint(game, poi, 'overview').text);
      },
    });
    for (const provider of providers) {
      try {
        out.push(...provider(npc, player));
      } catch (err) {
        console.error('[npcs] a dialog provider failed', err);
      }
    }
    out.push(farewell);
    return out;
  }

  function landOptions(poiId: string): DialogOption[] {
    const out: DialogOption[] = LAND_TOPICS.map(([topic, label, icon], i) => ({
      id: `land:${topic}`, label, icon, order: 400 + i, closes: false,
      run: () => {
        const poi = poiOf(poiId);
        if (poi) say(landHint(game, poi, topic, topic === 'places' ? asked++ : 0).text);
      },
    }));
    out.push(back);
    return out;
  }

  function classOptions(player: Entity): DialogOption[] {
    const pc = player.player;
    const out: DialogOption[] = [];
    if (pc) {
      for (const cls of classes.all()) {
        const known = pc.classes[cls.key];
        const current = pc.classKey === cls.key;
        out.push({
          id: `class:${cls.key}`, icon: cls.icon, order: 200, closes: false,
          label: current ? `${cls.name}, level ${pc.level}` : known ? `${cls.name}, level ${known.level}` : `${cls.name}, a new beginning`,
          disabled: current ? 'The road you walk now.' : game.combat.inCombat(player) ? 'Not in the middle of a fight.' : undefined,
          run: () => takeUpClass(player, cls.key),
        });
      }
    }
    out.push(back);
    return out;
  }

  const respecOptions = (player: Entity): DialogOption[] => [
    { id: 'respec:yes', label: `Yes, clear it all (${respecCost(player)} gold)`, icon: 'check', order: 200, closes: false, disabled: (player.inventory?.gold ?? 0) < respecCost(player) ? 'Not enough gold.' : undefined, run: () => respec(player) },
    { ...back, label: 'No, leave me as I am.' },
  ];

  /** Rebuild the options of the current topic. Options keep the order they were offered in when their `order` is equal. */
  function refreshOptions(npc: Entity, player: Entity): void {
    if (!talk) return;
    const options = talk.topic === 'land' ? landOptions(talk.poiId) : talk.topic === 'classes' ? classOptions(player) : talk.topic === 'respec' ? respecOptions(player)
      : mainOptions(npc, player, talk.npcId, talk.role);
    talk.options = options.sort((a, b) => (a.order ?? 500) - (b.order ?? 500));
  }

  function startTalk(player: Entity, npc: Entity): boolean {
    const who = npc.npc;
    if (!who || npc.removed || (player.vitals && player.vitals.hp <= 0)) return false;
    const poi = who.poiId ? poiOf(who.poiId) : undefined;
    if (!poi) return false;
    const zone = zoneOf(poi);
    const t = game.time;
    asked = 0;
    talk = {
      npcId: who.npcId, entityId: npc.id, name: api.nameOf(who.npcId), title: api.titleOf(who.npcId), role: who.role, poiId: poi.id, place: poi.name, topic: 'main',
      text: greeting({
        role: who.role, biome: zone.biome, night: isNight(t.dayTime), liberated: game.wardens.isLiberated(zone.id), standing: standing(player, poi.id).index,
        roll: hash32(hashString(who.npcId) + Math.imul(t.day, 7919) + Math.imul(talks++, 104729)),
      }),
      options: [],
    };
    const mine = talk;
    people.talkingTo = npc.id;
    if (npc.visual && !npc.visual.action) npc.visual.action = { name: 'interact', t: 0, duration: 0.7 };
    events.emit('npc:talk', { player, npc });
    // A listener may have ended the conversation or started another one.
    if (talk !== mine) return talk !== null;
    refreshOptions(npc, player);
    events.emit('ui:open', { panel: 'dialog', data: { npcId: who.npcId, entityId: npc.id } });
    return true;
  }

  function choose(optionId: string): boolean {
    const current = talk;
    const player = game.player;
    const npc = game.entities.get(current?.entityId);
    const option = current?.options.find((o) => o.id === optionId);
    if (!current || !player || !npc || !option || option.disabled) return false;
    option.run();
    // Running an option may have ended this conversation or begun a new one.
    if (talk !== current) return true;
    if (option.closes === false) {
      refreshOptions(npc, player);
      announce();
    } else endConversation();
    return true;
  }

  /** People do not hold a conversation with someone who walked off, fell, or whom they can no longer see. */
  function superviseTalk(): void {
    if (!talk) return;
    const player = game.player;
    const npc = game.entities.get(talk.entityId);
    if (!player || !npc || (player.vitals && player.vitals.hp <= 0) || distXZ(player.pos, npc.pos) > TALK_RANGE) endConversation();
  }

  people.onVanish = (poi) => {
    for (const key of soldHere.keys()) if (settlementOf(key) === poi.id) soldHere.delete(key);
    for (const key of shelves.keys()) if (settlementOf(key) === poi.id) shelves.delete(key);
  };

  const api: System & NpcApi = {
    name: 'npcs',

    init(): void {
      offs.push(
        events.on('interact', ({ player, focus }) => {
          if (focus.kind !== 'talk') return;
          const npc = game.entities.get(focus.entityId);
          if (npc?.npc) startTalk(player, npc);
        }),
        // A new or loaded character: the entities of the previous world are gone.
        events.on('player:spawned', () => {
          people.reset();
          soldHere.clear();
          shelves.clear();
          endConversation();
        }),
        events.on('land:liberated', ({ zoneId, player }) => {
          const zone = game.world.generator.zoneById(zoneId);
          const home = zone && game.world.generator.poisInArea(zone.center.x - zone.radius, zone.center.z - zone.radius, zone.center.x + zone.radius, zone.center.z + zone.radius)
            .find((p) => p.zoneId === zoneId && (p.type === 'town' || p.type === 'village' || p.type === 'outpost'));
          if (home) addReputation(player, home.id, LIBERATION_REPUTATION);
        }),
      );
    },

    update(dt: number): void {
      superviseTalk();
      people.update(dt);
    },

    save(): NpcSave {
      const day = tradeDay();
      return {
        reputation: Object.fromEntries(reputation),
        trade: Object.fromEntries([...trade].filter(([, t]) => t.day === day && Object.keys(t.bought).length > 0)),
        gain: Object.fromEntries([...gain].filter(([, g]) => g.day === day)),
      };
    },

    load(data: unknown): void {
      const d = (data ?? {}) as Partial<NpcSave>;
      reputation.clear();
      trade.clear();
      gain.clear();
      for (const [k, v] of Object.entries(d.reputation ?? {})) reputation.set(k, v);
      for (const [k, v] of Object.entries(d.trade ?? {})) trade.set(k, { day: v.day, bought: { ...v.bought } });
      for (const [k, v] of Object.entries(d.gain ?? {})) gain.set(k, { ...v });
    },

    dispose(): void {
      for (const off of offs) off();
      offs.length = 0;
      providers.length = 0;
    },

    addDialogProvider(provider: DialogProvider): () => void {
      providers.push(provider);
      return () => {
        const at = providers.indexOf(provider);
        if (at >= 0) providers.splice(at, 1);
      };
    },
    find: (npcId: string) => people.find(npcId),
    nameOf: (npcId: string) => personName(game.seed, npcId),
    titleOf: (npcId: string) => personTitle(game.seed, npcId, roleOf(npcId) ?? 'villager'),
    idsAt(poiId: string, role?: string): string[] {
      const out: string[] = [];
      game.world.generator.poiDetail(poiId)?.markers.forEach((m, i) => {
        if (m.type === 'npc' && (role === undefined || (m.key ?? 'villager') === role)) out.push(makeNpcId(poiId, i));
      });
      return out;
    },
    reputation: (player: Entity, poiId: string) => standing(player, poiId).value,
    addReputation,
    standing,

    conversation: () => talk,
    talk: startTalk,
    choose,
    say,
    endConversation,

    shopBlocker,
    openShop,
    stock(player: Entity, npcId: string): ShopEntry[] {
      const rank = standing(player, settlementOf(npcId)).index;
      return shelfOf(player, npcId).map((l) => entryOf(l, npcId, rank));
    },
    buy,
    sell,
    sellPrice,
    buyBackList: (npcId: string) => soldHere.get(npcId) ?? [],
    buyBack,

    restCost,
    restBlocker,
    rest,
    respecCost,
  };
  return api;
}
