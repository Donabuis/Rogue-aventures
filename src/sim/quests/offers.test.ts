import { describe, expect, it } from 'vitest';
import { Game } from '../../core/game';
import { creatures, items, recipes } from '../../content';
import { LandBook, huntable, obtainable } from './land';
import { type QuestRig, homeOf, questRig } from './test-rig';
import { WORDING } from './texts';
import type { OfferSource, QuestInstance, QuestLand } from './types';

const SOURCES: OfferSource[] = ['giver', 'board'];

/** Home and everything around it. */
const landsOf = (game: Game): QuestLand[] => {
  const book = new LandBook(game);
  const home = book.home();
  return home ? [home, ...book.neighbours(home)] : [];
};
const everything = (rig: QuestRig, lands: QuestLand[]): QuestInstance[] =>
  lands.flatMap((l) => SOURCES.flatMap((s) => rig.quests.offers(rig.player, l.settlement.id, s)));
const side = (rig: QuestRig): QuestInstance[] => rig.quests.active(rig.player).filter((q) => q.kind !== 'main');
const summary = (q: QuestInstance): string => JSON.stringify([q.key, q.title, q.summary, q.objectives, q.rewards]);

/** Pretend the pets module is there: it is recognised by keeping its companions in the save. */
function withPets(game: Game): Game {
  const pets = game.getSystem('pets');
  if (pets) pets.save ??= () => ({});
  return game;
}

describe('generated quests', () => {
  it('has at least six titles and summaries for every kind', () => {
    for (const [key, w] of Object.entries(WORDING)) {
      expect(new Set(w.titles).size, key).toBeGreaterThanOrEqual(6);
      expect(new Set(w.summaries).size, key).toBeGreaterThanOrEqual(6);
    }
  });

  it('are the same for a settlement and day, and differ between days, settlements and worlds', () => {
    const a = questRig({ seed: 5 });
    const b = questRig({ seed: 5 });
    const lands = landsOf(a.game);
    expect(everything(a, lands).map(summary)).toEqual(everything(b, lands).map(summary));
    const [first, second] = lands.map((l) => a.quests.offers(a.player, l.settlement.id, 'giver').map(summary).join());
    expect(first).not.toBe(second);
    b.game.time.day++;
    expect(everything(b, lands).map(summary)).not.toEqual(everything(a, lands).map(summary));
    const c = questRig({ seed: 6 });
    expect(everything(c, landsOf(c.game)).map(summary)).not.toEqual(everything(a, lands).map(summary));
  });

  it('offer 2 to 4 quests per questgiver and 3 bounties per board, about different things', () => {
    const counts = new Set<number>();
    for (let seed = 1; seed <= 6; seed++) {
      const rig = questRig({ seed });
      const lands = landsOf(rig.game);
      for (let day = 1; day <= 6; day++) {
        rig.game.time.day = day;
        for (const l of lands) {
          const giver = rig.quests.offers(rig.player, l.settlement.id, 'giver');
          const board = rig.quests.offers(rig.player, l.settlement.id, 'board');
          counts.add(giver.length);
          expect(giver.length).toBeGreaterThanOrEqual(2);
          expect(giver.length).toBeLessThanOrEqual(4);
          expect(board, `${l.zone.biome} seed ${seed} day ${day}`).toHaveLength(3);
          const subjects = [...giver, ...board].map((q) => q.subject);
          expect(new Set(subjects).size).toBe(subjects.length);
          expect(board.every((q) => q.kind === 'bounty' && q.expiresDay === day)).toBe(true);
        }
      }
    }
    expect([...counts].sort()).toEqual([2, 3, 4]);
  }, 60000);

  it('only ask for what exists: creatures of the land, obtainable items, real places and people', () => {
    const kinds = new Set<string>();
    const biomes = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const game = withPets(new Game({ seed }));
      const rig = questRig({ game });
      const gen = game.world.generator;
      const lands = landsOf(game);
      for (let day = 1; day <= 6; day++) {
        game.time.day = day;
        for (const l of lands) {
          biomes.add(l.zone.biome);
          const have = obtainable(l.zone.biome, l.zone.level);
          for (const q of SOURCES.flatMap((s) => rig.quests.offers(rig.player, l.settlement.id, s))) {
            const where = `${q.key} seed ${seed} day ${day} ${l.zone.biome}: ${q.title}`;
            kinds.add(q.key);
            expect(`${q.title}|${q.summary}|${q.hint ?? ''}|${q.objectives.map((o) => o.label).join()}`, where).not.toMatch(/undefined|NaN|[{}]/);
            expect(q.level, where).toBe(l.zone.level);
            expect(q.rewards.xp, where).toBeGreaterThan(0);
            expect(q.rewards.gold, where).toBeGreaterThan(0);
            for (const r of q.rewards.items) {
              expect(items.has(r.key), `${where} ${r.key}`).toBe(true);
              if (r.gear) expect(game.items.equipBlocker({ ...rig.player, player: { ...rig.player.player!, level: 60 } }, game.items.createGear(r.key, r.gear.level, r.gear.rarity, r.gear.seed)), where).toBeNull();
            }
            expect(q.objectives[0].target, where).toBeDefined();
            for (const o of q.objectives) {
              expect(o.goal, where).toBeGreaterThan(0);
              if (o.target?.poiId) expect(gen.poiDetail(o.target.poiId), where).toBeDefined();
              const s = o.spec;
              if (s.type === 'kill') {
                const def = creatures.get(s.creature ?? '');
                expect(def.biomes[l.zone.biome], where).toBeGreaterThan(0);
                if (s.lair) expect(def.rank).toBe('champion');
              } else if (s.type === 'collect') {
                for (const k of s.items) expect(have.has(k), `${where} ${k}`).toBe(true);
              } else if (s.type === 'craft') {
                const makers = recipes.all().filter((r) => r.output.item === s.item && !r.locked);
                expect(makers.some((r) => r.inputs.every((i) => have.has(i.item))), where).toBe(true);
              } else if (s.type === 'clear') {
                expect(['camp', 'dungeon']).toContain(gen.poiDetail(s.poiId ?? '')?.poi.type);
              } else if (s.type === 'discover') {
                expect(gen.poiDetail(s.id)?.poi.zoneId, where).toBe(l.zone.id);
              } else if (s.type === 'attune') {
                const poi = gen.poiDetail(s.poiId);
                expect(poi?.poi.type === 'waystone' || poi?.markers.some((m) => m.type === 'waystone'), where).toBe(true);
              } else if (s.type === 'talk') {
                expect(gen.poiDetail(s.poiId)?.markers.some((m) => m.type === 'npc' && m.key === s.role), where).toBe(true);
                expect(s.poiId, where).not.toBe(l.settlement.id);
              } else if (s.type === 'tame') {
                expect(creatures.get(s.creature ?? '').tame, where).toBeDefined();
              }
            }
          }
        }
      }
    }
    expect([...kinds].sort()).toEqual(Object.keys(WORDING).map((k) => `gen:${k}`).sort());
    expect(biomes.size).toBeGreaterThanOrEqual(5);
  }, 60000);

  it('finds prey and materials in every biome on dry land', () => {
    new Game({ seed: 1 });
    for (const biome of ['meadow', 'forest', 'pinewood', 'tundra', 'alpine', 'desert', 'savanna', 'jungle', 'bog', 'ashlands', 'sporewood', 'shardlands']) {
      expect(huntable(biome, 6).length, biome).toBeGreaterThanOrEqual(2);
      for (const key of obtainable(biome, 6)) expect(items.has(key), `${biome} ${key}`).toBe(true);
    }
  });

  it('pay more in higher lands and world tiers', () => {
    const rig = questRig({ seed: 3 });
    const home = homeOf(rig.game).settlement.id;
    const low = rig.quests.offers(rig.player, home, 'board');
    if (rig.player.player) Object.assign(rig.player.player, { maxWorldTier: 1, worldTier: 1 });
    rig.game.time.day++;
    const again = questRig({ seed: 3 });
    again.game.time.day++;
    const plain = again.quests.offers(again.player, home, 'board');
    const high = rig.quests.offers(rig.player, home, 'board');
    expect(high[0].level).toBe(low[0].level + 15);
    for (const [i, q] of high.entries()) {
      expect(q.key).toBe(plain[i].key);
      expect(q.rewards.xp).toBeGreaterThan(plain[i].rewards.xp * 3);
      expect(q.rewards.gold).toBeGreaterThan(plain[i].rewards.gold);
    }
  });

  it('never ask for taming while no companions module is there', () => {
    const rig = questRig({ seed: 2 });
    const pets = rig.game.getSystem('pets');
    if (pets) delete pets.save;
    for (let day = 1; day < 30; day++) {
      rig.game.time.day = day;
      for (const q of everything(rig, landsOf(rig.game))) expect(q.key).not.toBe('gen:tame');
    }
  });
});

describe('taking and finishing the day\'s work', () => {
  it('takes an offer once, and does not offer it again that day', () => {
    const rig = questRig({ seed: 4 });
    const poiId = homeOf(rig.game).settlement.id;
    const first = rig.quests.offers(rig.player, poiId, 'giver');
    expect(rig.quests.accept(rig.player, first[0].id)).toBe(true);
    expect(rig.quests.accept(rig.player, first[0].id)).toBe(false);
    expect(rig.quests.offers(rig.player, poiId, 'giver')).toHaveLength(first.length - 1);
    // Given up, it can be taken again; finished, it is gone for the day.
    rig.quests.abandon(rig.player, first[0].id);
    expect(rig.quests.offers(rig.player, poiId, 'giver')).toHaveLength(first.length);
    rig.quests.accept(rig.player, first[0].id);
    const q = rig.quests.active(rig.player)[0];
    for (const o of q.objectives) {
      if (o.spec.type === 'collect') rig.game.items.giveKey(rig.player, o.spec.items[0], o.goal);
      o.progress = o.goal;
    }
    expect(rig.quests.handIn(rig.player, q.id)).toBe(true);
    expect(rig.quests.offers(rig.player, poiId, 'giver').map((o) => o.id)).toEqual(first.slice(1).map((o) => o.id));
    expect(rig.quests.accept(rig.player, first[0].id)).toBe(false);
  });

  it('lets bounties run out at the next dawn, but pays finished ones', () => {
    const rig = questRig({ seed: 4 });
    const poiId = homeOf(rig.game).settlement.id;
    rig.game.time.dayTime = 0.3;
    const [a, b] = rig.quests.offers(rig.player, poiId, 'board');
    const task = rig.quests.offers(rig.player, poiId, 'giver')[0];
    for (const q of [a, b, task]) rig.quests.accept(rig.player, q.id);
    const done = rig.quests.active(rig.player).find((q) => q.id === b.id);
    for (const o of done?.objectives ?? []) o.progress = o.goal;
    if (done) done.ready = true;

    // Midnight is not dawn.
    Object.assign(rig.game.time, { day: 2, dayTime: 0.05 });
    rig.tick();
    expect(side(rig)).toHaveLength(3);
    rig.game.time.dayTime = 0.25;
    rig.game.events.emit('time:dayStart', { day: 2 });
    expect(side(rig).map((q) => q.id)).toEqual([b.id, task.id]);
    expect(rig.count('quest:abandoned')).toBe(1);
    expect(rig.quests.handInsAtBoard(rig.player, poiId).map((q) => q.id)).toEqual([b.id]);
    expect(rig.quests.offers(rig.player, poiId, 'board').every((q) => q.expiresDay === 2)).toBe(true);
  });

  it('delivers a parcel to the right person in the next land', () => {
    const rig = questRig({ seed: 2 });
    const home = homeOf(rig.game);
    let errand: QuestInstance | undefined;
    for (let day = 1; day < 40 && !errand; day++) {
      rig.game.time.day = day;
      errand = rig.quests.offers(rig.player, home.settlement.id, 'giver').find((q) => q.kind === 'errand');
    }
    if (!errand || errand.turnIn.mode !== 'npc') throw new Error('no errand was offered');
    rig.quests.accept(rig.player, errand.id);
    const { poiId, role } = errand.turnIn;
    expect(poiId).not.toBe(home.settlement.id);
    expect(rig.dialog(rig.npc(role, home.settlement.id)).some((o) => o.id.startsWith('quest:handin'))).toBe(false);
    const receiver = rig.npc(role, poiId);
    // The option is there whether the conversation event came first or not.
    expect(rig.dialog(receiver).some((o) => o.id === `quest:handin:${errand.id}`)).toBe(true);
    rig.talk(receiver);
    const gold = rig.player.inventory?.gold ?? 0;
    rig.dialog(receiver).find((o) => o.id === `quest:handin:${errand.id}`)?.run();
    expect(rig.player.inventory?.gold).toBe(gold + errand.rewards.gold);
    expect(rig.reputation.get(home.settlement.id)).toBe(errand.rewards.reputation);
    expect(side(rig)).toHaveLength(0);
  });

  it('opens the offers from the elder and from the notice board', () => {
    const rig = questRig({ seed: 4 });
    const { settlement } = homeOf(rig.game);
    const opened: unknown[] = [];
    rig.game.events.on('ui:open', (e) => opened.push([e.panel, e.data?.source, e.data?.poiId]));
    const elder = rig.npc('questgiver', settlement.id);
    const work = rig.dialog(elder).find((o) => o.id === 'quest:offers');
    expect(work).toMatchObject({ icon: 'exclamation', label: expect.stringMatching(/^Is there work for me\? \(\d\)$/) });
    work?.run();
    const board = rig.game.world.generator.poiDetail(settlement.id)?.markers.find((m) => m.type === 'questboard');
    rig.game.events.emit('interact', { player: rig.player, focus: { type: 'block', kind: 'questboard', prompt: '', block: { x: Math.floor(board?.x ?? 0), y: 1, z: Math.floor(board?.z ?? 0), id: 1 } } });
    expect(opened).toEqual([['quest-offers', 'giver', settlement.id], ['quest-offers', 'board', settlement.id]]);
    expect(rig.dialog(rig.npc('cook', settlement.id))).toEqual([]);
  });

  it('brings a hunted champion to its lair when the player comes near', () => {
    const rig = questRig({ seed: 2 });
    const { settlement } = homeOf(rig.game);
    rig.quests.start(rig.player, {
      key: 'test:champion', title: 'T', summary: 'S', kind: 'side', level: 3, giverNpcId: null, poiId: settlement.id, subject: 's', turnIn: { mode: 'auto' },
      objectives: [{ label: 'L', goal: 1, spec: { type: 'kill', creature: 'thornhide', lair: { x: 200, z: 0 } } }], rewards: { xp: 1, gold: 0, items: [], reputation: 0 },
    });
    const spawned: string[] = [];
    rig.game.world.isLoaded = () => true;
    rig.game.spawner.spawnCreature = (key, pos) => {
      spawned.push(key);
      return rig.game.entities.create('creature', key, pos, { vitals: { ...rig.player.vitals!, hp: 10 } });
    };
    rig.tick();
    expect(spawned).toEqual([]);
    Object.assign(rig.player.pos, { x: 165, z: 0 });
    rig.tick();
    rig.tick();
    expect(spawned).toEqual(['thornhide']);
  });

  it('takes templates from other modules', () => {
    const rig = questRig({ seed: 4 });
    const poiId = homeOf(rig.game).settlement.id;
    rig.quests.addTemplate({
      key: 'test:own', weight: { board: 1e6 },
      build: (ctx) => ({
        key: 'test:own', title: 'Own', summary: 'Own', kind: 'bounty', level: ctx.level, giverNpcId: null, poiId, subject: `own:${ctx.rng.int(0, 1e6)}`, turnIn: { mode: 'auto' },
        objectives: [{ label: 'L', goal: 1, spec: { type: 'tame' } }], rewards: { xp: 1, gold: 1, items: [], reputation: 1 },
      }),
    });
    expect(rig.quests.offers(rig.player, poiId, 'board').some((q) => q.key === 'test:own')).toBe(true);
    expect(() => rig.quests.addTemplate({ key: 'test:own', weight: {}, build: () => null })).toThrow(/duplicate/);
  });
});
