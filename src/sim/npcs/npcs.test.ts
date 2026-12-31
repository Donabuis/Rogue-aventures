import { beforeAll, describe, expect, it } from 'vitest';
import type { Entity } from '../../core/entity';
import { Game } from '../../core/game';
import { distXZ } from '../../core/math';
import { classes, items } from '../../content';
import { tierForLevel } from '../balance';
import { NPC_ROLES, SETTLEMENT_TYPES, landPlaces } from '../world/structures';
import type { Poi } from '../world/types';
import { TRADE_REPUTATION_CAP } from './index';
import { type LandTopic, compassWord, landHint } from './hints';
import { ALL_LINES, greeting } from './lines';
import { parseNpcId, personName } from './names';
import { STROLL_RADIUS } from './people';
import { generateStock, payout, unitPrice } from './stock';
import { type DialogOption, STANDINGS } from './types';

const SEED = 1337;
const NOON = 0.5;

function town(game: Game): Poi {
  const gen = game.world.generator;
  const poi = landPlaces(gen, gen.zoneAt(0, 0)).settlement;
  if (!poi) throw new Error('no starting town');
  return poi;
}

interface Scene {
  game: Game;
  player: Entity;
  poi: Poi;
  toasts: string[];
  opened: string[];
}

function scene(seed = SEED, radius = 60): Scene {
  const game = new Game({ seed });
  const poi = town(game);
  game.world.ensureArea(poi.x, poi.z, radius);
  game.flags.ambientSpawnsOff = 1;
  game.time.dayTime = NOON;
  const player = game.spawnPlayer({ name: 'Tester', classKey: 'vanguard' });
  const toasts: string[] = [];
  const opened: string[] = [];
  game.events.on('ui:toast', (e) => toasts.push(e.text));
  game.events.on('ui:open', (e) => opened.push(e.panel));
  game.run(2);
  return { game, player, poi, toasts, opened };
}

/** Stand in front of the first person with a role. */
function visit(s: Scene, role: string): { id: string; npc: Entity } {
  const id = s.game.npcs.idsAt(s.poi.id, role)[0] as string;
  const npc = s.game.npcs.find(id) as Entity;
  s.game.physics.teleport(s.player, { x: npc.pos.x + 1, y: npc.pos.y, z: npc.pos.z });
  return { id, npc };
}

const optionIds = (s: Scene): string[] => (s.game.npcs.conversation()?.options ?? []).map((o) => o.id);
const option = (s: Scene, id: string): DialogOption | undefined => s.game.npcs.conversation()?.options.find((o) => o.id === id);
const gold = (s: Scene): number => s.player.inventory?.gold ?? 0;
const setGold = (s: Scene, n: number): void => {
  if (s.player.inventory) s.player.inventory.gold = n;
};

describe('people', () => {
  it('appear for every marker near the player, and vanish when the player is far away', () => {
    const s = scene();
    const markers = s.game.world.generator.poiDetail(s.poi.id)?.markers.filter((m) => m.type === 'npc') ?? [];
    const ids = s.game.npcs.idsAt(s.poi.id);
    expect(ids.length).toBe(markers.length);
    expect(ids.length).toBeGreaterThanOrEqual(NPC_ROLES.length);
    ids.forEach((id, i) => {
      const e = s.game.npcs.find(id) as Entity;
      expect(e, id).toBeDefined();
      expect(e.kind).toBe('npc');
      expect(e.npc?.role).toBe(markers[i]?.key);
      expect(e.name).toBe(`${s.game.npcs.nameOf(id)}, ${s.game.npcs.titleOf(id)}`);
      expect(e.interact?.prompt).toBe(`Talk to ${s.game.npcs.nameOf(id)}`);
      expect(e.combat).toBeUndefined();
      expect(e.persistent).toBe(false);
    });
    expect(new Set(ids.map((id) => s.game.npcs.nameOf(id))).size).toBe(ids.length);

    s.player.pos.x = s.poi.x + 130;
    s.game.run(40);
    expect(s.game.npcs.find(ids[0] as string), 'kept between the two ranges').toBeDefined();
    s.player.pos.x = s.poi.x + 170;
    s.game.run(40);
    expect(s.game.entities.ofKind('npc')).toHaveLength(0);
    s.player.pos.x = s.poi.x + 130;
    s.game.run(40);
    expect(s.game.entities.ofKind('npc'), 'not created between the two ranges').toHaveLength(0);
  });

  it('are the same people after coming back and after loading', () => {
    const s = scene();
    const look = (g: Game): string[] => g.entities.ofKind('npc').map((e) => `${e.npc?.npcId} ${e.name}`).sort();
    const before = look(s.game);
    s.player.pos.x += 200;
    s.game.run(40);
    s.player.pos.x -= 200;
    s.game.run(40);
    expect(look(s.game)).toEqual(before);

    const save = s.game.save();
    expect(save.entities.some((e) => e.kind === 'npc')).toBe(false);
    const again = new Game({ seed: SEED });
    again.world.ensureArea(s.poi.x, s.poi.z, 60);
    again.load(save);
    again.run(2);
    expect(look(again)).toEqual(before);
    // Loading over a world that already has people must not leave doubles behind.
    again.load(save);
    again.run(2);
    expect(look(again)).toEqual(before);
  });

  it('cannot be hurt or targeted', () => {
    const s = scene();
    const { npc } = visit(s, 'guard');
    expect(s.game.combat.canHit(s.player, npc, npc.id)).toBe(false);
    expect(s.game.combat.findTargets(s.player, 30)).toHaveLength(0);
  });

  it('stay where they belong through a day and a night', () => {
    const s = scene();
    // Out of sight of everyone, but near enough for them to exist.
    s.game.physics.teleport(s.player, { x: s.poi.x + 0.5, y: s.poi.y + 60, z: s.poi.z + 0.5 });
    (s.player.body as { gravityScale: number }).gravityScale = 0;
    const people = s.game.entities.ofKind('npc');
    const markers = s.game.world.generator.poiDetail(s.poi.id)?.markers ?? [];
    const beds = markers.filter((m) => m.type === 'bed');
    const start = people.map((e) => ({ x: e.pos.x, y: e.pos.y, z: e.pos.z }));
    const walked = new Set<number>();
    let sleepers = 0;
    s.game.time.timeScale = 6;
    s.game.time.dayTime = 0.3;
    for (let i = 0; i < 260; i++) {
      s.game.run(60);
      const t = s.game.time.dayTime;
      people.forEach((e, k) => {
        const post = start[k] as { x: number; y: number; z: number };
        const bed = Math.min(...beds.map((b) => distXZ(b, e.pos)));
        const away = distXZ(e.pos, post);
        const role = e.npc?.role ?? '';
        const leash = role === 'villager' || role === 'guard' ? STROLL_RADIUS + 1 : 1;
        expect(away <= leash || (role === 'villager' && bed < 2), `${e.name} at ${t}: ${away.toFixed(1)} from the post, ${bed.toFixed(1)} from a bed`).toBe(true);
        expect(Math.abs(e.pos.y - post.y)).toBeLessThan(3);
        expect(e.body?.inWater).toBe(false);
        if (away > 1 && t > 0.3 && t < 0.7) walked.add(k);
      });
      if (t > 0.9 && t < 0.95) sleepers = people.filter((e) => e.npc?.role === 'villager' && beds.some((b) => distXZ(b, e.pos) < 1.6)).length;
    }
    expect(walked.size).toBeGreaterThanOrEqual(3);
    expect(sleepers).toBe(people.filter((e) => e.npc?.role === 'villager').length);
    expect(people.every((e) => e.visual?.opacity === 1)).toBe(true);
  });

  it('come back after being dragged off or dropped down a hole', () => {
    const s = scene();
    const { id, npc } = visit(s, 'smith');
    const post = { ...npc.pos };
    s.game.physics.teleport(s.player, { x: s.poi.x + 0.5, y: s.poi.y + 1, z: s.poi.z + 2.5 });
    s.game.physics.teleport(npc, { x: s.poi.x + 1.5, y: s.poi.y + 1, z: s.poi.z + 4.5 });
    s.game.run(60 * 14);
    expect(distXZ((s.game.npcs.find(id) as Entity).pos, post)).toBeLessThan(1);
  });

  it('turn to a player who comes close', () => {
    const s = scene();
    const { npc } = visit(s, 'questgiver');
    s.game.physics.teleport(s.player, { x: npc.pos.x + 2, y: npc.pos.y, z: npc.pos.z });
    s.game.run(60);
    expect(-Math.sin(npc.yaw)).toBeGreaterThan(0.8);
  });

  it('live in the settlements of other lands and seeds too', () => {
    for (const seed of [2, 99]) {
      const game = new Game({ seed });
      const gen = game.world.generator;
      const others = gen.poisInArea(-900, -900, 900, 900).filter((p) => SETTLEMENT_TYPES.includes(p.type) && p.type !== 'town').slice(0, 2);
      for (const poi of others) {
        game.world.ensureArea(poi.x, poi.z, 45);
        game.flags.ambientSpawnsOff = 1;
        game.spawnPlayer({ name: 'T', classKey: 'shade' }, { x: poi.x + 0.5, y: poi.y + 1, z: poi.z + 2.5 });
        game.run(30);
        const ids = game.npcs.idsAt(poi.id);
        expect(ids.length).toBeGreaterThan(3);
        for (const id of ids) expect(game.npcs.find(id), `${poi.id} ${id}`).toBeDefined();
        for (const id of ids) expect(game.npcs.find(id)?.body?.onGround, `${poi.id} ${id}`).toBe(true);
      }
    }
  });
});

describe('names and lines', () => {
  it('derive names from ids alone', () => {
    expect(personName(1, 'poi:town:0:0:0#4')).toBe(personName(1, 'poi:town:0:0:0#4'));
    expect(parseNpcId('poi:town:0:-3:0#12')).toEqual({ poiId: 'poi:town:0:-3:0', index: 12 });
    expect(parseNpcId('nobody')).toBeNull();
    for (let n = 0; n < 200; n++) expect(personName(n, `poi:village:${n}:2:0#${n % 30}`)).toMatch(/^[A-Z][a-z]{2,11}$/);
  });

  it('vary greetings and never repeat a line', () => {
    expect(new Set(ALL_LINES).size).toBe(ALL_LINES.length);
    const said = new Set<string>();
    for (const role of NPC_ROLES) {
      for (const night of [false, true]) {
        for (let roll = 0; roll < 12; roll++) said.add(greeting({ role, biome: 'meadow', night, liberated: roll % 2 === 0, standing: roll % 4, roll }));
      }
    }
    expect(said.size).toBeGreaterThan(100);
  });
});

describe('conversations', () => {
  it('open from the interact event and end with farewell', () => {
    const s = scene();
    const { id, npc } = visit(s, 'vendor');
    let talked = 0;
    s.game.events.on('npc:talk', () => talked++);
    s.game.events.emit('interact', { player: s.player, focus: { type: 'entity', kind: 'talk', prompt: '', entityId: npc.id } });
    expect(talked).toBe(1);
    expect(s.opened).toEqual(['dialog']);
    const c = s.game.npcs.conversation();
    expect(c?.npcId).toBe(id);
    expect(c?.text.length).toBeGreaterThan(20);
    expect(optionIds(s)).toEqual(['trade', 'land', 'farewell']);
    expect(s.game.npcs.choose('farewell')).toBe(true);
    expect(s.game.npcs.conversation()).toBeNull();
  });

  it('end when the player walks off', () => {
    const s = scene();
    const { npc } = visit(s, 'guard');
    s.game.npcs.talk(s.player, npc);
    s.game.physics.teleport(s.player, { x: npc.pos.x + 12, y: npc.pos.y, z: npc.pos.z });
    s.game.run(1);
    expect(s.game.npcs.conversation()).toBeNull();
  });

  it('merge options from providers by order, and forget removed providers', () => {
    const s = scene();
    const { npc } = visit(s, 'questgiver');
    let ran = 0;
    const off = s.game.npcs.addDialogProvider((who, player) => {
      expect(player).toBe(s.player);
      return who.npc?.role === 'questgiver'
        ? [
          { id: 'late', label: 'Late', order: 850, run: () => {} },
          { id: 'first', label: 'First', order: 10, closes: false, run: () => { ran++; s.game.npcs.say('Well done.'); } },
          { id: 'no', label: 'No', order: 20, disabled: 'Not yet.', run: () => { ran += 100; } },
        ]
        : [];
    });
    const offBroken = s.game.npcs.addDialogProvider(() => { throw new Error('broken on purpose'); });
    const error = console.error;
    console.error = () => {};
    s.game.npcs.talk(s.player, npc);
    expect(optionIds(s)).toEqual(['first', 'no', 'land', 'late', 'farewell']);
    expect(s.game.npcs.choose('no')).toBe(false);
    expect(s.game.npcs.choose('first')).toBe(true);
    console.error = error;
    expect(ran).toBe(1);
    expect(s.game.npcs.conversation()?.text).toBe('Well done.');
    off();
    offBroken();
    s.game.npcs.talk(s.player, npc);
    expect(optionIds(s)).toEqual(['land', 'farewell']);
  });

  it('give directions to real places', () => {
    expect(compassWord(0, 0, 0, -10)).toBe('north');
    expect(compassWord(0, 0, 10, 0)).toBe('east');
    expect(compassWord(0, 0, -10, 10)).toBe('south-west');
    const s = scene();
    const gen = s.game.world.generator;
    const land = landPlaces(gen, gen.zoneAt(s.poi.x, s.poi.z));
    const known = new Map(land.all.map((p) => [p.id, p]));
    const check = (topic: LandTopic, round = 0): string[] => {
      const hint = landHint(s.game, s.poi, topic, round);
      expect(hint.text.length).toBeGreaterThan(20);
      expect(hint.text).not.toMatch(/undefined|NaN|\[object/);
      for (const p of hint.places) {
        const real = known.get(p.id) as Poi;
        expect(real, p.id).toBeDefined();
        const paces = Math.round(Math.hypot(real.x - s.poi.x, real.z - s.poi.z) / 10) * 10;
        expect(hint.text).toContain(`${real.name}`);
        expect(hint.text).toContain(`to the ${compassWord(s.poi.x, s.poi.z, real.x, real.z)}, about ${paces} paces`);
      }
      return hint.places.map((p) => p.id);
    };
    expect(check('dungeons').length).toBe(Math.min(3, land.dungeons.length));
    expect(check('warden')).toEqual([land.lair?.id]);
    expect(check('places', 0)).not.toEqual(check('places', 1));
    check('overview');
    check('wildlife');

    const { npc } = visit(s, 'villager');
    s.game.npcs.talk(s.player, npc);
    s.game.npcs.choose('land');
    expect(optionIds(s)).toEqual(['land:dungeons', 'land:warden', 'land:places', 'land:wildlife', 'back']);
    s.game.npcs.choose('land:dungeons');
    expect(s.game.npcs.conversation()?.text).toContain((land.dungeons[0] as Poi).name);
    s.game.npcs.choose('back');
    expect(optionIds(s)).toContain('farewell');
  });
});

describe('stock', () => {
  let game: Game;
  beforeAll(() => {
    game = new Game({ seed: SEED });
  });
  const make = (role: string, day: number, level: number, npcId = 'poi:town:0:0:0#1') => generateStock(game.items, { seed: SEED, npcId, role, day, level, biome: 'meadow' });

  it('is the same all day, changes overnight and differs between shops', () => {
    for (const role of ['vendor', 'smith', 'alchemist', 'cook', 'stablemaster']) {
      expect(make(role, 3, 10)).toEqual(make(role, 3, 10));
      expect(make(role, 3, 10)).not.toEqual(make(role, 4, 10));
      expect(make(role, 3, 10)).not.toEqual(make(role, 3, 10, 'poi:town:0:0:0#2'));
    }
  });

  it('is made of real goods that suit the level of the land', () => {
    for (const level of [1, 8, 16, 33, 60, 120]) {
      const cap = Math.min(60, level);
      for (const role of ['vendor', 'smith', 'alchemist', 'cook', 'stablemaster']) {
        const lines = make(role, 5, level);
        expect(lines.length).toBeGreaterThan(5);
        expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
        for (const l of lines) {
          const def = items.get(l.stack.key);
          expect(l.count).toBeGreaterThan(0);
          expect(game.items.buyValue(l.stack), l.id).toBeGreaterThan(0);
          if (l.stack.gear) {
            expect(l.stack.gear.level).toBeGreaterThanOrEqual(Math.max(1, cap - 1));
            expect(l.stack.gear.level).toBeLessThanOrEqual(cap);
            expect(def.tier).toBe(tierForLevel(l.stack.gear.level));
          }
        }
      }
      const smith = make('smith', 5, level).filter((l) => l.stack.gear);
      const forClass = (key: string): number => smith.filter((l) => {
        const def = items.get(l.stack.key);
        return l.standing === 0 && (def.classes?.includes(key) ?? false);
      }).length;
      for (const key of ['vanguard', 'wayfarer', 'runeweaver', 'shade']) expect(forClass(key), `${key} armour`).toBeGreaterThanOrEqual(2);
      expect(smith.some((l) => l.standing > 0 && l.stack.gear?.rarity === 'rare')).toBe(true);
      expect(make('vendor', 5, level).some((l) => items.get(l.stack.key).tool?.kind === 'pick' && l.standing === 0)).toBe(true);
    }
  });

  it('prices reward standing but never let goods be resold at a profit', () => {
    expect(unitPrice(100, 0)).toBe(100);
    expect(unitPrice(100, 3)).toBe(85);
    expect(payout(100, 3)).toBe(115);
    expect(payout(0, 3)).toBe(0);
    for (const def of items.all()) {
      if (def.value <= 0 || def.slot) continue;
      const stack = { key: def.key, count: 1 };
      for (let rank = 0; rank < STANDINGS.length; rank++) expect(payout(game.items.sellValue(stack), rank), def.key).toBeLessThanOrEqual(unitPrice(game.items.buyValue(stack), rank));
    }
  });
});

describe('trading', () => {
  it('moves gold and goods, respects quantities and restocks at sunrise', () => {
    const s = scene();
    const { id } = visit(s, 'vendor');
    setGold(s, 100000);
    const trades: string[] = [];
    s.game.events.on('npc:trade', (e) => trades.push(`${e.bought ? 'buy' : 'sell'} ${e.itemKey} ${e.count} ${e.gold}`));
    const torch = s.game.npcs.stock(s.player, id).find((e) => e.stack.key === 'torch');
    if (!torch) throw new Error('no torches');
    const had = s.game.items.count(s.player, 'torch');
    expect(s.game.npcs.buy(s.player, id, torch.id, 3)).toBe(3);
    expect(gold(s)).toBe(100000 - 3 * torch.price);
    expect(s.game.items.count(s.player, 'torch')).toBe(had + 3);
    expect(trades).toEqual([`buy torch 3 ${3 * torch.price}`]);
    const left = (): number => s.game.npcs.stock(s.player, id).find((e) => e.id === torch.id)?.left ?? -1;
    expect(left()).toBe(torch.left - 3);
    expect(s.game.npcs.buy(s.player, id, torch.id, torch.left)).toBe(0);
    expect(s.game.npcs.buy(s.player, id, torch.id, torch.left - 3)).toBe(torch.left - 3);
    expect(left()).toBe(0);
    expect(s.game.npcs.buy(s.player, id, torch.id, 1)).toBe(0);
    for (const bad of [0, -2, 1.5, NaN]) expect(s.game.npcs.buy(s.player, id, torch.id, bad)).toBe(0);

    // Past midnight the shelves are still yesterday's; at sunrise they are filled again.
    s.game.time.day++;
    s.game.time.dayTime = 0.1;
    expect(left()).toBe(0);
    s.game.time.dayTime = 0.3;
    expect(left()).toBeGreaterThan(0);
  });

  it('keeps what was bought today, and reputation, through a save', () => {
    const s = scene();
    const { id } = visit(s, 'alchemist');
    setGold(s, 5000);
    const e = s.game.npcs.stock(s.player, id)[0];
    if (!e) throw new Error('empty shelf');
    s.game.npcs.buy(s.player, id, e.id, 2);
    s.game.npcs.addReputation(s.player, s.poi.id, 120);
    const rep = s.game.npcs.reputation(s.player, s.poi.id);
    const save = s.game.save();
    const again = new Game({ seed: SEED });
    again.world.ensureArea(s.poi.x, s.poi.z, 60);
    again.load(save);
    again.run(2);
    const p = again.player as Entity;
    expect(again.npcs.reputation(p, s.poi.id)).toBe(rep);
    const now = again.npcs.stock(p, id).find((x) => x.id === e.id);
    expect(now?.left).toBe(e.left - 2);
    expect(now?.price).toBeLessThanOrEqual(e.price);
  });

  it('refuses without gold or room', () => {
    const s = scene();
    const { id } = visit(s, 'smith');
    const inv = s.player.inventory as NonNullable<Entity['inventory']>;
    const e = s.game.npcs.stock(s.player, id).find((x) => x.stack.gear && !x.locked);
    if (!e) throw new Error('no gear for sale');
    setGold(s, e.price - 1);
    expect(s.game.npcs.buy(s.player, id, e.id)).toBe(0);
    expect(s.toasts).toContain('Not enough gold.');
    setGold(s, e.price);
    inv.slots.forEach((slot, i) => { if (!slot) inv.slots[i] = { key: 'stone', count: 99 }; });
    expect(s.game.npcs.buy(s.player, id, e.id)).toBe(0);
    expect(s.toasts).toContain('Your pack is full.');
    expect(gold(s)).toBe(e.price);
    inv.slots[39] = null;
    expect(s.game.npcs.buy(s.player, id, e.id)).toBe(1);
    expect(gold(s)).toBe(0);
    const got = s.player.inventory?.slots[39]?.gear;
    expect(got).toEqual(e.stack.gear);
    expect(got, 'a copy of its own').not.toBe(e.stack.gear);
    const locked = s.game.npcs.stock(s.player, id).find((x) => x.locked);
    setGold(s, 100000);
    inv.slots[38] = null;
    expect(s.game.npcs.buy(s.player, id, (locked as { id: string }).id)).toBe(0);
  });

  it('buys goods from the player and sells them back at the same price', () => {
    const s = scene();
    const { id } = visit(s, 'cook');
    const inv = s.player.inventory as NonNullable<Entity['inventory']>;
    setGold(s, 0);
    const at = inv.slots.findIndex((x) => x?.key === 'minor_health_potion');
    expect(inv.quick).toContain(at);
    const pays = s.game.npcs.sellPrice(s.player, id, { key: 'minor_health_potion', count: 2 });
    expect(s.game.npcs.sell(s.player, id, at, 2)).toBe(pays);
    expect(gold(s)).toBe(pays);
    expect(inv.slots[at]?.count).toBe(1);
    expect(s.game.npcs.sell(s.player, id, at)).toBeGreaterThan(0);
    expect(inv.slots[at]).toBeNull();
    expect(inv.quick).not.toContain(at);
    const list = s.game.npcs.buyBackList(id);
    expect(list.map((b) => b.stack.count)).toEqual([1, 2]);
    expect(s.game.npcs.buyBack(s.player, id, 1)).toBe(true);
    expect(s.game.items.count(s.player, 'minor_health_potion')).toBe(2);
    expect(s.game.npcs.buyBackList(id)).toHaveLength(1);
    setGold(s, 0);
    expect(s.game.npcs.buyBack(s.player, id, 0)).toBe(false);
    inv.slots[5] = { key: 'gold', count: 0 };
    expect(s.game.npcs.sell(s.player, id, 5)).toBe(0);
    expect(s.game.npcs.sell(s.player, id, 17)).toBe(0);
  });

  it('closes at night and only deals with someone standing there', () => {
    const s = scene();
    const { id, npc } = visit(s, 'vendor');
    setGold(s, 1000);
    s.game.time.dayTime = 0.9;
    s.game.npcs.talk(s.player, npc);
    expect(option(s, 'trade')?.disabled).toBe('Closed until sunrise.');
    expect(s.game.npcs.openShop(s.player, id)).toBe(false);
    s.game.time.dayTime = 0.5;
    s.game.npcs.talk(s.player, npc);
    expect(s.game.npcs.choose('trade')).toBe(true);
    expect(s.opened[s.opened.length - 1]).toBe('shop');
    expect(s.game.npcs.conversation()).toBeNull();
    s.player.pos.x += 30;
    expect(s.game.npcs.buy(s.player, id, s.game.npcs.stock(s.player, id)[0]?.id ?? '', 1)).toBe(0);
  });
});

describe('reputation', () => {
  it('passes through the four standings with one toast each', () => {
    const s = scene();
    const values: number[] = [];
    s.game.events.on('npc:reputation', (e) => values.push(e.value));
    const names: string[] = [];
    const seen = (): void => void names.push(s.game.npcs.standing(s.player, s.poi.id).name);
    seen();
    for (const n of [99, 1, 200, 399, 1]) {
      s.game.npcs.addReputation(s.player, s.poi.id, n);
      seen();
    }
    expect(names).toEqual(['Stranger', 'Stranger', 'Known', 'Friend', 'Friend', 'Champion']);
    expect(values).toEqual([99, 100, 300, 699, 700]);
    expect(s.toasts.filter((t) => /Known|Friend|Champion/.test(t))).toHaveLength(3);
    expect(s.game.npcs.reputation(s.player, 'poi:town:9:9:0')).toBe(0);
    s.game.npcs.addReputation(s.player, s.poi.id, -5000);
    expect(s.game.npcs.reputation(s.player, s.poi.id)).toBe(0);
  });

  it('improves prices both ways and unlocks better stock', () => {
    const s = scene();
    const { id } = visit(s, 'smith');
    const sword = s.game.items.createGear('iron_sword', 15, 'rare', 7);
    const before = s.game.npcs.stock(s.player, id);
    const paid = s.game.npcs.sellPrice(s.player, id, sword);
    expect(before.filter((e) => e.locked).length).toBeGreaterThanOrEqual(4);
    s.game.npcs.addReputation(s.player, s.poi.id, 700);
    const after = s.game.npcs.stock(s.player, id);
    expect(after.map((e) => e.id)).toEqual(before.map((e) => e.id));
    expect(after.some((e) => e.locked)).toBe(false);
    after.forEach((e, i) => expect(e.price).toBe(Math.max(1, Math.ceil((before[i] as { price: number }).price * 0.85 - 1e-9))));
    expect(s.game.npcs.sellPrice(s.player, id, sword)).toBe(Math.floor(paid * 1.15 + 1e-9));
  });

  it('grows with trade, up to a daily limit', () => {
    const s = scene();
    const { id } = visit(s, 'vendor');
    setGold(s, 1e6);
    for (const e of s.game.npcs.stock(s.player, id)) if (!e.locked) s.game.npcs.buy(s.player, id, e.id, e.left);
    const rep = s.game.npcs.reputation(s.player, s.poi.id);
    expect(rep).toBeGreaterThan(5);
    expect(rep).toBeLessThanOrEqual(TRADE_REPUTATION_CAP);
  });

  it('rises when the land is freed', () => {
    const s = scene();
    s.game.events.emit('land:liberated', { zoneId: s.poi.zoneId, player: s.player });
    expect(s.game.npcs.reputation(s.player, s.poi.id)).toBe(100);
  });
});

describe('services', () => {
  it('a mentor changes the class, lends its weapon once and gives points back for a fee', () => {
    const s = scene();
    const { npc } = visit(s, 'trainer');
    const pc = s.player.player as NonNullable<Entity['player']>;
    s.game.progression.addXp(s.player, 2000);
    const level = pc.level;
    s.game.npcs.talk(s.player, npc);
    expect(option(s, 'respec')?.disabled).toBeTruthy();
    s.game.npcs.choose('train');
    expect(option(s, 'class:vanguard')?.disabled).toBeTruthy();
    expect(s.game.npcs.choose('class:runeweaver')).toBe(true);
    expect(pc.classKey).toBe('runeweaver');
    expect(pc.level).toBe(1);
    expect(s.player.inventory?.equipment.mainhand?.key).toBe('worn_staff');
    expect(s.game.items.count(s.player, 'worn_sword')).toBe(1);
    s.game.npcs.choose('train');
    s.game.npcs.choose('class:vanguard');
    expect(pc.level).toBe(level);
    s.game.npcs.choose('train');
    s.game.npcs.choose('class:runeweaver');
    expect(s.game.items.count(s.player, 'worn_staff') + (s.player.inventory?.equipment.mainhand?.key === 'worn_staff' ? 1 : 0)).toBe(1);
    s.game.npcs.choose('train');
    s.game.npcs.choose('class:vanguard');

    const points = pc.skillPoints;
    const progression = s.game.progression;
    const open = classes.get('vanguard').skillTree.find((n) => progression.canUnlockSkill(s.player, n.key));
    expect(progression.unlockSkill(s.player, open?.key ?? '')).toBe(true);
    expect(pc.skillPoints).toBe(points - 1);
    const cost = s.game.npcs.respecCost(s.player);
    setGold(s, cost - 1);
    s.game.npcs.talk(s.player, npc);
    expect(option(s, 'respec')?.disabled).toBe('Not enough gold.');
    setGold(s, cost + 3);
    s.game.npcs.talk(s.player, npc);
    s.game.npcs.choose('respec');
    expect(pc.skillPoints, 'asks first').toBe(points - 1);
    s.game.npcs.choose('respec:yes');
    expect(pc.skillPoints).toBe(points);
    expect(gold(s)).toBe(3);
  });

  it('an inn passes the night, heals and becomes the place of return', () => {
    const s = scene();
    const { id, npc } = visit(s, 'cook');
    let dawns = 0;
    s.game.events.on('time:dayStart', () => dawns++);
    s.game.time.dayTime = 0.85;
    s.game.run(1);
    const day = s.game.time.day;
    const v = s.player.vitals as NonNullable<Entity['vitals']>;
    v.hp = 10;
    v.mp = 0;
    setGold(s, 0);
    s.game.npcs.talk(s.player, npc);
    expect(option(s, 'rest')?.disabled).toBe('You cannot pay for a bed.');
    const cost = s.game.npcs.restCost(s.player, id);
    setGold(s, cost);
    s.game.npcs.talk(s.player, npc);
    expect(s.game.npcs.choose('rest')).toBe(true);
    expect(gold(s)).toBe(0);
    expect(s.game.time.day).toBe(day + 1);
    expect(s.game.time.dayTime).toBeGreaterThan(0.24);
    expect(s.game.time.dayTime).toBeLessThan(0.3);
    expect(v.hp).toBe(s.player.stats?.final.maxHp);
    expect(v.mp).toBeGreaterThan(10);
    expect(s.player.player?.respawn).toEqual(s.player.pos);
    s.game.run(2);
    expect(dawns).toBe(1);

    // In the small hours the new day has already begun; by day a whole day passes.
    setGold(s, 1000);
    s.game.time.dayTime = 0.1;
    s.game.run(1);
    expect(s.game.npcs.rest(s.player, id)).toBe(true);
    expect(s.game.time.day).toBe(day + 1);
    s.game.run(1);
    expect(dawns).toBe(2);
    expect(s.game.npcs.rest(s.player, id)).toBe(true);
    expect(s.game.time.day).toBe(day + 2);
    s.game.run(1);
    expect(dawns).toBe(3);
  });

  it('nobody sleeps with an enemy at the door', () => {
    const s = scene();
    const { id } = visit(s, 'cook');
    setGold(s, 100);
    expect(s.game.npcs.restBlocker(s.player, id)).toBeNull();
    s.game.spawner.spawnCreature('hedgeprowler', { x: s.player.pos.x + 6, y: s.player.pos.y, z: s.player.pos.z }, { level: 1 });
    s.game.run(1);
    expect(s.game.npcs.restBlocker(s.player, id)).toBe('Not while danger is near.');
    expect(s.game.npcs.rest(s.player, id)).toBe(false);
    expect(gold(s)).toBe(100);
  });
});
