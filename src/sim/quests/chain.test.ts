import { describe, expect, it } from 'vitest';
import { classes, items } from '../../content';
import { SETTLEMENT_TYPES } from '../world/structures';
import { CHAIN_KEYS, INTRO_KEYS } from './chain';
import { type QuestRig, homeOf, questRig } from './test-rig';

const slotOf = (rig: QuestRig, key: string): number => rig.player.inventory?.slots.findIndex((s) => s?.key === key) ?? -1;
const glider = (rig: QuestRig): number => rig.game.progression.unlockTier(rig.player, 'glider');

/** Do what the current step asks for, through the events the real modules send. */
function play(rig: QuestRig): void {
  const { game, player, quests } = rig;
  const home = homeOf(game);
  const elder = rig.npc('questgiver', home.settlement.id);
  const q = rig.main();
  switch (q.key) {
    case 'main:elder':
      rig.talk(elder);
      break;
    case 'main:pack':
      game.items.equip(player, slotOf(rig, 'worn_ring'));
      game.items.use(player, slotOf(rig, 'hearth_loaf'));
      break;
    case 'main:wilds':
      rig.kill('hedgeprowler', home.settlement);
      expect(q.objectives[0].progress, 'kills inside the town do not count').toBe(0);
      for (let i = 0; i < 3; i++) rig.kill('hedgeprowler', { x: home.settlement.x + 80, z: home.settlement.z });
      break;
    case 'main:skill': {
      const node = classes.get(player.player?.classKey ?? '').skillTree.find((n) => game.progression.canUnlockSkill(player, n.key));
      expect(game.progression.unlockSkill(player, node?.key ?? '')).toBe(true);
      break;
    }
    case 'main:craft':
      game.items.giveKey(player, 'oak_log', 4);
      game.events.emit('item:crafted', { entity: player, recipe: 'sign', stack: { key: 'sign', count: 1 } });
      break;
    case 'main:waystone':
      game.events.emit('place:attuned', { poiId: home.settlement.id, player });
      break;
    case 'main:camp': {
      const spec = q.objectives[0].spec;
      if (spec.type === 'clear') rig.clear(spec.poiId ?? '');
      else for (let i = 0; i < q.objectives[0].goal; i++) rig.kill('hedgeprowler', home.settlement);
      expect(q.ready).toBe(true);
      expect(glider(rig), 'the glider waits with the elder').toBe(0);
      const option = rig.dialog(elder).find((o) => o.label.startsWith('About that task'));
      expect(option?.icon).toBe('check');
      option?.run();
      break;
    }
    case 'main:dungeon':
      rig.clear(home.places.dungeons[0]?.id ?? '');
      break;
    case 'main:warden':
      game.events.emit('interact', { player, focus: { type: 'block', kind: 'boss_altar', prompt: '', block: { x: home.places.lair?.x ?? 0, y: 1, z: home.places.lair?.z ?? 0, id: 1 } } });
      expect(q.objectives.map((o) => o.progress)).toEqual([1, 0]);
      rig.liberate(home.zone.id);
      break;
    case 'main:horizon': {
      const next = game.world.generator.poisInArea(-900, -900, 900, 900).find((p) => SETTLEMENT_TYPES.includes(p.type) && p.zoneId !== home.zone.id);
      Object.assign(player.pos, { x: next?.x, z: next?.z });
      game.events.emit('player:zoneEntered', { player, zone: game.world.generator.zoneAt(player.pos.x, player.pos.z), previous: home.zone });
      break;
    }
    default:
      throw new Error(`no way to play ${q.key}`);
  }
  expect(quests.isCompleted(player, q.key), `${q.key} completes`).toBe(true);
}

describe('the main story', () => {
  it('starts by itself, tracked, for a new character', () => {
    const rig = questRig();
    rig.tick();
    expect(rig.main().key).toBe('main:elder');
    expect(rig.quests.tracked(rig.player)?.key).toBe('main:elder');
  });

  for (const classKey of ['vanguard', 'wayfarer', 'runeweaver', 'shade']) {
    it(`leads a ${classKey} step by step to the first freed land and beyond`, () => {
      const rig = questRig({ classKey, seed: 1 });
      rig.tick();
      const seen: string[] = [];
      while (seen.length < CHAIN_KEYS.length) {
        const key = rig.main().key;
        expect(glider(rig), key).toBe(CHAIN_KEYS.indexOf(key) > CHAIN_KEYS.indexOf('main:camp') ? 1 : 0);
        seen.push(key);
        play(rig);
      }
      expect(seen).toEqual(CHAIN_KEYS);
      expect(rig.quests.chronicle(rig.player).map((e) => e.key)).toEqual(CHAIN_KEYS);
      for (const goal of [2, 4, 8, 16, 32, 64]) {
        expect(rig.main().key).toBe(`main:liberate:${goal}`);
        for (let n = Object.keys(rig.player.player?.liberated ?? {}).length; n < goal; n++) rig.liberate(`z:${n}:50`);
      }
      expect(rig.main().rewards.items.some((i) => i.gear?.rarity === 'mythic')).toBe(true);
    });
  }

  it('shows the way in every step and never asks for something its world lacks', () => {
    for (let seed = 1; seed <= 24; seed++) {
      const rig = questRig({ seed });
      const gen = rig.game.world.generator;
      rig.tick();
      for (const key of CHAIN_KEYS) {
        const q = rig.main();
        expect(q.key).toBe(key);
        for (const o of q.objectives) {
          const free = ['equip', 'consume', 'skill', 'level', 'collect'].includes(o.spec.type);
          if (!free) expect(o.target, `seed ${seed} ${key} "${o.label}"`).toBeDefined();
          if (o.target?.poiId) expect(gen.poiDetail(o.target.poiId), `seed ${seed} ${key}`).toBeDefined();
          if (o.spec.type === 'clear' && o.spec.poiId) expect(gen.poiDetail(o.spec.poiId)?.poi.type).toBe('camp');
        }
        for (const r of q.rewards.items) expect(items.has(r.key), r.key).toBe(true);
        expect(`${q.title} ${q.summary}`).not.toMatch(/undefined|NaN|\{/);
        // Jump on without playing: completing is covered above.
        for (const o of q.objectives) o.progress = o.goal;
        expect(rig.quests.handIn(rig.player, q.id)).toBe(true);
      }
    }
  }, 60000);

  it('brings a new character to level 2 before asking for a skill point', () => {
    const rig = questRig();
    rig.tick();
    while (rig.main().key !== 'main:skill') play(rig);
    expect(rig.player.player?.level).toBeGreaterThanOrEqual(2);
    expect(rig.player.player?.skillPoints).toBeGreaterThan(0);
  });

  it('accepts steps that were done before they were asked for', () => {
    const rig = questRig();
    const home = homeOf(rig.game);
    rig.liberate(home.zone.id);
    rig.clear(home.places.dungeons[0]?.id ?? '');
    rig.tick();
    while (rig.main().key !== 'main:dungeon' && rig.main().key !== 'main:horizon') play(rig);
    expect(rig.main().key).toBe('main:horizon');
  });

  it('can be skipped at the elder, keeping the glider', () => {
    const rig = questRig();
    rig.tick();
    const home = homeOf(rig.game);
    const elder = rig.npc('questgiver', home.settlement.id);
    rig.talk(elder);
    rig.dialog(elder).find((o) => o.id === 'quest:skip')?.run();
    expect(rig.main().key).toBe('main:dungeon');
    expect(glider(rig)).toBe(1);
    const chronicle = rig.quests.chronicle(rig.player);
    expect(chronicle.map((e) => e.key)).toEqual(INTRO_KEYS);
    expect(chronicle.map((e) => e.skipped ?? false)).toEqual(INTRO_KEYS.map((k) => k !== 'main:elder'));
    expect(rig.quests.canSkipIntro(rig.player)).toBe(false);
    expect(rig.quests.skipIntro(rig.player)).toBe(false);
    expect(rig.dialog(elder).some((o) => o.id === 'quest:skip')).toBe(false);
    expect(rig.quests.tracked(rig.player)?.key).toBe('main:dungeon');
    const abroad = rig.game.world.generator.poisInArea(-900, -900, 900, 900).find((p) => SETTLEMENT_TYPES.includes(p.type) && p.zoneId !== home.zone.id);
    const other = questRig();
    other.tick();
    expect(other.dialog(other.npc('questgiver', abroad?.id ?? '')).some((o) => o.id === 'quest:skip')).toBe(false);
  });
});
