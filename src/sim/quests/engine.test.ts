import { describe, expect, it } from 'vitest';
import { Game } from '../../core/game';
import { classes } from '../../content';
import { SETTLEMENT_TYPES } from '../world/structures';
import { MAX_ACTIVE } from './index';
import { type QuestRig, homeOf, questRig } from './test-rig';
import type { ObjectiveSpec, ObjectiveType, QuestDraft, QuestInstance } from './types';

const board = { mode: 'board' as const, poiId: 'poi:none', x: 0, z: 0 };

function draftOf(spec: ObjectiveSpec, goal = 1, over: Partial<QuestDraft> = {}): QuestDraft {
  return {
    key: 'test:quest', title: 'Test', summary: 'A test.', kind: 'side', level: 1, giverNpcId: null, poiId: 'poi:none', subject: JSON.stringify(spec),
    objectives: [{ label: 'Do it', goal, spec }], turnIn: board, rewards: { xp: 10, gold: 7, items: [{ key: 'bandage', count: 2 }], reputation: 5 }, ...over,
  };
}

const begin = (rig: QuestRig, spec: ObjectiveSpec, goal = 1, over: Partial<QuestDraft> = {}): QuestInstance => {
  const q = rig.quests.start(rig.player, draftOf(spec, goal, over));
  if (!q) throw new Error('quest was not started');
  return q;
};

/** For every kind of objective: the spec, the goal, one thing that must not count and what completes it. */
const CASES: Array<{ type: ObjectiveType; spec(r: QuestRig): ObjectiveSpec; goal?: number; miss?(r: QuestRig): void; step(r: QuestRig): void }> = [
  {
    type: 'kill', goal: 2, spec: () => ({ type: 'kill', creature: 'hedgeprowler' }),
    miss: (r) => r.kill('dewblob', { x: 0, z: 0 }), step: (r) => r.kill('hedgeprowler', { x: 0, z: 0 }),
  },
  {
    type: 'kill', spec: () => ({ type: 'kill', family: 'beast', near: { x: 100, z: 0, r: 20 } }),
    miss: (r) => { r.kill('hedgeprowler', { x: 0, z: 0 }); r.kill('dewblob', { x: 100, z: 0 }); }, step: (r) => r.kill('hedgeprowler', { x: 110, z: 0 }),
  },
  {
    type: 'kill', spec: (r) => ({ type: 'kill', hostile: true, zoneId: homeOf(r.game).zone.id }),
    miss: (r) => { r.kill('dapplehare', { x: 0, z: 0 }); r.kill('dewblob', { x: 5000, z: 0 }); }, step: (r) => r.kill('dewblob', { x: 0, z: 0 }),
  },
  { type: 'collect', goal: 3, spec: () => ({ type: 'collect', items: ['hide', 'fang'], consume: true }), miss: (r) => void r.game.items.giveKey(r.player, 'bone', 3), step: (r) => void r.game.items.giveKey(r.player, 'hide', 1) },
  {
    type: 'craft', goal: 4, spec: () => ({ type: 'craft', item: 'stick' }),
    miss: (r) => r.game.events.emit('item:crafted', { entity: r.player, recipe: 'torch', stack: { key: 'torch', count: 4 } }),
    step: (r) => r.game.events.emit('item:crafted', { entity: r.player, recipe: 'stick', stack: { key: 'stick', count: 2 } }),
  },
  {
    type: 'craft', spec: () => ({ type: 'craft', stations: ['workbench'] }),
    miss: (r) => r.game.events.emit('item:crafted', { entity: r.player, recipe: 'stick', stack: { key: 'stick', count: 4 } }),
    step: (r) => r.game.events.emit('item:crafted', { entity: r.player, recipe: 'sign', stack: { key: 'sign', count: 1 } }),
  },
  {
    type: 'discover', spec: (r) => ({ type: 'discover', id: homeOf(r.game).places.minor[0]?.id ?? '' }),
    step: (r) => {
      const poi = homeOf(r.game).places.minor[0];
      if (!poi || !r.player.player) throw new Error('no minor place');
      r.player.player.discovered[poi.id] = 1;
      r.game.events.emit('player:discovered', { player: r.player, poi });
    },
  },
  {
    type: 'clear', spec: (r) => ({ type: 'clear', poiId: homeOf(r.game).places.dungeons[0]?.id, fresh: true }),
    miss: (r) => r.clear(homeOf(r.game).places.lair?.id ?? ''), step: (r) => r.clear(homeOf(r.game).places.dungeons[0]?.id ?? ''),
  },
  { type: 'clear', spec: (r) => ({ type: 'clear', place: 'dungeon', zoneId: homeOf(r.game).zone.id }), step: (r) => r.clear(homeOf(r.game).places.dungeons[0]?.id ?? '') },
  {
    type: 'attune', spec: () => ({ type: 'attune', poiId: 'poi:stone', area: { x: 0, z: 0, r: 5 } }),
    miss: (r) => r.game.events.emit('place:attuned', { player: r.player, poiId: 'poi:other' }), step: (r) => r.game.events.emit('place:attuned', { player: r.player, poiId: 'poi:stone' }),
  },
  { type: 'liberate', spec: () => ({ type: 'liberate', zoneId: 'z:4:4' }), miss: (r) => r.liberate('z:9:9'), step: (r) => r.liberate('z:4:4') },
  { type: 'liberate', goal: 2, spec: () => ({ type: 'liberate' }), step: (r) => r.liberate(`z:${Object.keys(r.player.player?.liberated ?? {}).length}:7`) },
  { type: 'level', goal: 3, spec: () => ({ type: 'level' }), step: (r) => r.game.progression.addXp(r.player, 400) },
  { type: 'position', spec: () => ({ type: 'position', area: { x: 500, z: 0, r: 5 } }), miss: (r) => r.tick(), step: (r) => { r.player.pos.x = 498; r.player.pos.z = 0; r.tick(); } },
  {
    type: 'enter', spec: (r) => ({ type: 'enter', not: homeOf(r.game).zone.id }),
    step: (r) => {
      const home = homeOf(r.game).zone.id;
      const next = r.game.world.generator.poisInArea(-900, -900, 900, 900).find((p) => SETTLEMENT_TYPES.includes(p.type) && p.zoneId !== home);
      if (!next) throw new Error('no neighbouring settlement');
      Object.assign(r.player.pos, { x: next.x, z: next.z });
      r.game.events.emit('player:zoneEntered', { player: r.player, zone: r.game.world.generator.zoneAt(next.x, next.z), previous: null });
    },
  },
  {
    type: 'talk', spec: (r) => ({ type: 'talk', role: 'smith', poiId: homeOf(r.game).settlement.id }),
    miss: (r) => r.talk(r.npc('cook', homeOf(r.game).settlement.id)), step: (r) => r.talk(r.npc('smith', homeOf(r.game).settlement.id)),
  },
  {
    type: 'tame', spec: () => ({ type: 'tame', creature: 'russetslink' }),
    step: (r) => r.game.events.emit('pet:tamed', { player: r.player, pet: r.player, record: { petId: 'p1', creatureKey: 'russetslink', name: 'R', level: 1, xp: 0, entityId: null, recover: 0 } }),
  },
  {
    type: 'use', spec: () => ({ type: 'use', kind: 'shrine', area: { x: 10, z: 10, r: 4 } }),
    miss: (r) => r.game.events.emit('interact', { player: r.player, focus: { type: 'block', kind: 'shrine', prompt: '', block: { x: 90, y: 1, z: 10, id: 1 } } }),
    step: (r) => r.game.events.emit('interact', { player: r.player, focus: { type: 'block', kind: 'shrine', prompt: '', block: { x: 11, y: 1, z: 10, id: 1 } } }),
  },
  {
    type: 'equip', spec: () => ({ type: 'equip', slot: 'ring' }),
    miss: (r) => void r.game.items.unequip(r.player, 'mainhand'),
    step: (r) => {
      r.game.items.give(r.player, r.game.items.createGear('worn_ring', 1));
      r.game.items.equip(r.player, r.player.inventory?.slots.findIndex((s) => s?.key === 'worn_ring') ?? -1);
    },
  },
  {
    type: 'consume', spec: () => ({ type: 'consume' }),
    step: (r) => {
      r.game.items.giveKey(r.player, 'hearth_loaf', 1);
      r.game.items.use(r.player, r.player.inventory?.slots.findIndex((s) => s?.key === 'hearth_loaf') ?? -1);
    },
  },
  {
    type: 'skill', spec: () => ({ type: 'skill' }),
    step: (r) => {
      r.game.progression.addXp(r.player, 150);
      const node = classes.get('vanguard').skillTree.find((n) => r.game.progression.canUnlockSkill(r.player, n.key));
      expect(r.game.progression.unlockSkill(r.player, node?.key ?? '')).toBe(true);
    },
  },
  { type: 'any', spec: () => ({ type: 'any', of: [{ type: 'equip' }, { type: 'liberate', zoneId: 'z:3:3' }] }), step: (r) => r.liberate('z:3:3') },
];

describe('objectives', () => {
  for (const [i, c] of CASES.entries()) {
    it(`${c.type} (${i}): ignores what does not match, progresses, becomes ready and completes`, () => {
      const rig = questRig();
      const q = begin(rig, c.spec(rig), c.goal ?? 1);
      expect(q.ready).toBe(false);
      const start = q.objectives[0].progress;
      c.miss?.(rig);
      expect(q.objectives[0].progress).toBe(start);
      const progress = rig.count('quest:progress');
      for (let n = 0; n < 12 && !q.ready; n++) c.step(rig);
      expect(q.objectives[0].progress).toBe(c.goal ?? 1);
      expect(q.ready).toBe(true);
      expect(rig.count('quest:progress')).toBeGreaterThan(progress);
      expect(rig.count('quest:ready')).toBe(1);
      expect(rig.quests.handIn(rig.player, q.id)).toBe(true);
      expect(rig.quests.isCompleted(rig.player, 'test:quest')).toBe(true);
    });
  }

  it('covers every objective type', () => {
    const all: Record<ObjectiveType, true> = {
      kill: true, collect: true, craft: true, discover: true, clear: true, attune: true, liberate: true, level: true, position: true, enter: true,
      talk: true, tame: true, use: true, equip: true, consume: true, skill: true, any: true,
    };
    expect(new Set(CASES.map((c) => c.type))).toEqual(new Set(Object.keys(all)));
  });

  it('credits kills made by a companion, and nobody else\'s', () => {
    const rig = questRig();
    const q = begin(rig, { type: 'kill', creature: 'dewblob' }, 2);
    const pet = rig.game.entities.create('creature', 'russetslink', rig.player.pos, {
      creature: { level: 1, rank: 'normal', spawnId: null, ownerId: rig.player.id, petXp: 0, petName: null, idleTime: 0 },
    });
    const stranger = rig.game.entities.create('creature', 'hedgeprowler', rig.player.pos);
    rig.kill('dewblob', rig.player.pos, stranger);
    expect(q.objectives[0].progress).toBe(0);
    rig.kill('dewblob', rig.player.pos, pet);
    expect(q.objectives[0].progress).toBe(1);
  });

  it('counts what is already true when a quest is taken, unless it asks for a fresh clear', () => {
    const rig = questRig();
    const dungeon = homeOf(rig.game).places.dungeons[0]?.id ?? '';
    rig.clear(dungeon);
    expect(begin(rig, { type: 'clear', poiId: dungeon }).ready).toBe(true);
    expect(begin(rig, { type: 'clear', poiId: dungeon, fresh: true }).ready).toBe(false);
  });

  it('lets the notice board speak for people a settlement does not have, but never completes a talk by itself', () => {
    const rig = questRig();
    const poiId = homeOf(rig.game).settlement.id;
    const m = rig.game.world.generator.poiDetail(poiId)?.markers.find((k) => k.type === 'questboard');
    const read = (): void => rig.game.events.emit('interact', {
      player: rig.player, focus: { type: 'block', kind: 'questboard', prompt: '', block: { x: Math.floor(m?.x ?? 0), y: 1, z: Math.floor(m?.z ?? 0), id: 1 } },
    });
    const q = begin(rig, { type: 'talk', role: 'questgiver', poiId });
    rig.tick();
    read();
    expect(q.ready).toBe(false);
    rig.game.npcs = { ...rig.game.npcs, idsAt: () => [] };
    rig.tick();
    expect(q.ready).toBe(false);
    read();
    expect(q.ready).toBe(true);
  });
});

describe('the quest log', () => {
  it('pays rewards once, takes what was asked for and reports it', () => {
    const rig = questRig();
    const { player, game } = rig;
    const q = begin(rig, { type: 'collect', items: ['hide'], consume: true }, 3);
    game.items.giveKey(player, 'hide', 5);
    const gold = player.inventory?.gold ?? 0;
    const xp = player.player?.xp ?? 0;
    const bandages = game.items.count(player, 'bandage');
    // A listener that tries to hand the quest in again while it is being paid.
    game.events.on('quest:completed', ({ quest }) => expect(rig.quests.handIn(player, quest.id)).toBe(false));
    expect(rig.quests.handIn(player, q.id)).toBe(true);
    expect(rig.quests.handIn(player, q.id)).toBe(false);
    expect(game.items.count(player, 'hide')).toBe(2);
    expect(player.inventory?.gold).toBe(gold + 7);
    expect(player.player?.xp).toBe(xp + 10);
    expect(game.items.count(player, 'bandage')).toBe(bandages + 2);
    expect(rig.reputation.get('poi:none')).toBe(5);
    expect(rig.count('quest:completed')).toBe(1);
  });

  it('is no longer ready when the items are gone, and cannot be handed in then', () => {
    const rig = questRig();
    const q = begin(rig, { type: 'collect', items: ['hide'], consume: true }, 2);
    rig.game.items.giveKey(rig.player, 'hide', 2);
    expect(q.ready).toBe(true);
    rig.game.items.take(rig.player, 'hide', 1);
    expect(rig.quests.handIn(rig.player, q.id)).toBe(false);
    expect(q.ready).toBe(false);
  });

  it('rolls gear rewards exactly as shown and drops what a full pack refuses', () => {
    const rig = questRig();
    const { player, game } = rig;
    const slots = player.inventory?.slots ?? [];
    for (let i = 0; i < slots.length; i++) slots[i] ??= { key: 'stone', count: 99 };
    const gear = { level: 4, rarity: 'rare' as const, seed: 99 };
    const q = begin(rig, { type: 'liberate', zoneId: 'z:1:1' }, 1, { rewards: { xp: 0, gold: 0, reputation: 0, items: [{ key: 'worn_ring', count: 1, gear }] } });
    rig.liberate('z:1:1');
    rig.quests.handIn(player, q.id);
    const drop = game.entities.ofKind('drop').find((d) => d.drop?.stack.key === 'worn_ring');
    expect(drop?.drop?.stack.gear).toEqual(game.items.createGear('worn_ring', 4, 'rare', 99).gear);
  });

  it('holds a limited number of quests besides the story', () => {
    const rig = questRig();
    rig.tick();
    for (let i = 0; i < MAX_ACTIVE; i++) begin(rig, { type: 'kill', creature: 'dewblob', zoneId: `z:${i}:0` });
    expect(rig.quests.active(rig.player)).toHaveLength(MAX_ACTIVE + 1);
    expect(rig.quests.acceptBlocker(rig.player)).toMatch(/12/);
    expect(rig.quests.start(rig.player, draftOf({ type: 'tame' }))).toBeNull();
    const offer = rig.quests.offers(rig.player, homeOf(rig.game).settlement.id, 'board')[0];
    expect(rig.quests.accept(rig.player, offer.id)).toBe(false);
    expect(rig.quests.abandon(rig.player, rig.quests.active(rig.player)[1].id)).toBe(true);
    expect(rig.quests.accept(rig.player, offer.id)).toBe(true);
  });

  it('abandons side quests but not the story, and moves the tracker on', () => {
    const rig = questRig();
    rig.tick();
    const main = rig.main();
    expect(rig.quests.tracked(rig.player)?.id).toBe(main.id);
    expect(rig.quests.abandon(rig.player, main.id)).toBe(false);
    const q = begin(rig, { type: 'tame' });
    rig.quests.track(rig.player, q.id);
    expect(rig.quests.tracked(rig.player)?.id).toBe(q.id);
    expect(rig.quests.abandon(rig.player, q.id)).toBe(true);
    expect(rig.count('quest:abandoned')).toBe(1);
    expect(rig.quests.tracked(rig.player)?.id).toBe(main.id);
    rig.quests.track(rig.player, null);
    expect(rig.quests.tracked(rig.player)).toBeNull();
  });

  it('survives a save in the middle of everything', () => {
    const rig = questRig({ seed: 7 });
    rig.tick();
    const home = homeOf(rig.game);
    rig.talk(rig.npc('questgiver', home.settlement.id));
    const offers = rig.quests.offers(rig.player, home.settlement.id, 'board');
    rig.quests.accept(rig.player, offers[0].id);
    begin(rig, { type: 'kill', creature: 'dewblob' }, 3);
    rig.kill('dewblob', { x: 0, z: 0 });
    const before = JSON.parse(JSON.stringify(rig.quests.active(rig.player))) as QuestInstance[];
    const data = JSON.parse(JSON.stringify(rig.game.save()));

    const game = new Game({ seed: 7 });
    const again = questRig({ game, spawn: false });
    game.load(data);
    again.tick();
    expect(again.quests.active(again.player)).toEqual(before);
    expect(again.main().key).toBe('main:pack');
    expect(again.quests.chronicle(again.player)).toHaveLength(1);
    expect(again.quests.offers(again.player, home.settlement.id, 'board').map((q) => q.id)).toEqual(offers.slice(1).map((q) => q.id));
    // Gifts of the running step are not given again.
    expect(again.game.items.count(again.player, 'worn_ring')).toBe(1);
    again.kill('dewblob', { x: 0, z: 0 });
    expect(again.quests.active(again.player).find((q) => q.key === 'test:quest')?.objectives[0].progress).toBe(2);
  });
});
