import { describe, expect, it } from 'vitest';
import type { Entity } from '../../core/entity';
import { Game } from '../../core/game';
import { boons } from '../../content';
import { B } from '../../content/blocks';
import { RARITIES } from '../items/types';
import { getStat } from '../stats/stats';
import type { DialogProvider } from '../npcs/types';
import { landPlaces } from '../world/structures';
import { FIGHT } from './director';
import { WARDENS } from './roster';
import { type LairRig, createLairRig, record, refill, setHealth, zoneOfBiome } from './test-rig';

const MEADOW = 'warden_orrowmane';

function interact(rig: LairRig, kind: string, x: number, y: number, z: number): void {
  const block = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z), id: rig.game.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) };
  rig.game.events.emit('interact', { player: rig.player, focus: { type: 'block', kind, prompt: '', block } });
}

function beacon(rig: LairRig, id: number): { x: number; y: number; z: number } | null {
  const { x, y, z } = rig.altar;
  for (let dy = -6; dy <= 8; dy++) for (let dz = -22; dz <= 22; dz++) for (let dx = -22; dx <= 22; dx++) {
    const p = { x: Math.floor(x) + dx, y: Math.floor(y) + dy, z: Math.floor(z) + dz };
    if (rig.game.world.getBlock(p.x, p.y, p.z) === id) return p;
  }
  return null;
}

const slay = (rig: LairRig, w: Entity): void => void rig.game.combat.dealDamage(rig.player, w, { amount: 1e7, type: 'true' });

/** Pretend `n` other lands were freed before. */
function freeOthers(rig: LairRig, n: number): void {
  for (let i = 0; i < n; i++) (rig.player.player as NonNullable<Entity['player']>).liberated[`z:90:${i}`] = 1;
}

describe('the altar', () => {
  it('knows the Warden of every land from its biome', () => {
    const { game } = createLairRig();
    const gen = game.world.generator;
    for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
      const zone = gen.zoneById(`z:${i}:${j}`);
      if (!zone) continue;
      const key = game.wardens.wardenOf(zone.id);
      expect(key).toBe(WARDENS.find((w) => w.biome === zone.biome)?.key ?? '');
      expect(key === '', `${zone.id} ${zone.biome}`).toBe(landPlaces(gen, zone).lair === null);
    }
  });

  it('refuses while dormant and says which dungeon to clear', () => {
    const rig = createLairRig();
    const toasts = record(rig.game, 'ui:toast');
    const opened = record(rig.game, 'ui:open');
    interact(rig, 'boss_altar', rig.altar.x, rig.altar.y - 1, rig.altar.z);
    expect(rig.game.wardens.altarState(rig.zoneId)).toBe('dormant');
    expect(opened).toHaveLength(0);
    const name = rig.game.world.generator.poiDetail(rig.dungeonIds[0] as string)?.poi.name as string;
    expect(toasts.some((t) => t.text.includes(name))).toBe(true);
    expect(rig.game.wardens.summon(rig.zoneId)).toBe(false);
    expect(rig.game.wardens.activeWarden(rig.zoneId)).toBeUndefined();
  });

  it('asks for confirmation once a dungeon is cleared, then brings the Warden, one at a time', () => {
    const rig = createLairRig();
    const opened = record(rig.game, 'ui:open');
    const summoned = record(rig.game, 'warden:summoned');
    const banners = record(rig.game, 'ui:banner');
    const cues = record(rig.game, 'sfx');
    rig.wake();
    interact(rig, 'boss_altar', rig.altar.x, rig.altar.y - 1, rig.altar.z);
    expect(opened).toEqual([{ panel: 'warden-summon', data: { zoneId: rig.zoneId } }]);
    expect(rig.game.wardens.preview(rig.zoneId)).toMatchObject({ wardenKey: MEADOW, level: 3, echo: false });
    expect(rig.game.wardens.summon(rig.zoneId)).toBe(true);
    const w = rig.game.wardens.activeWarden(rig.zoneId) as Entity;
    expect(summoned).toHaveLength(1);
    expect(summoned[0]?.warden).toBe(w);
    expect(w.creature).toMatchObject({ rank: 'boss', level: 3 });
    expect(w.visual?.hidden).toBe(true);
    // Untouchable until it has arrived.
    expect(rig.game.combat.dealDamage(rig.player, w, { amount: 100, type: 'physical' }).evaded).toBe(true);
    rig.seconds(FIGHT.arrive + 0.1);
    expect(w.visual?.hidden).toBe(false);
    expect(cues.some((c) => c.name === 'boss_roar')).toBe(true);
    expect(banners.some((b) => b.kind === 'boss' && b.title.startsWith('Orrowmane'))).toBe(true);
    expect(rig.game.wardens.altarState(rig.zoneId)).toBe('active');
    expect(rig.game.wardens.summon(rig.zoneId)).toBe(false);
    expect(rig.game.wardens.knowledge(MEADOW)).toBe('seen');
  });

  it('refuses in a land that is already free, and from far away', () => {
    const rig = createLairRig();
    rig.wake();
    rig.game.physics.teleport(rig.player, { x: rig.altar.x + 20, y: rig.altar.y + 2, z: rig.altar.z });
    expect(rig.game.wardens.summon(rig.zoneId)).toBe(false);
    rig.game.physics.teleport(rig.player, { x: rig.altar.x + 5, y: rig.altar.y, z: rig.altar.z });
    rig.game.flags[`liberated:${rig.zoneId}`] = 1;
    const toasts = record(rig.game, 'ui:toast');
    const opened = record(rig.game, 'ui:open');
    interact(rig, 'boss_altar', rig.altar.x, rig.altar.y - 1, rig.altar.z);
    expect(rig.game.wardens.altarState(rig.zoneId)).toBe('liberated');
    expect(toasts[0]?.text).toContain('free');
    expect(opened).toHaveLength(0);
    expect(rig.game.wardens.summon(rig.zoneId)).toBe(false);
  });

  it('announces the altar once, when the first dungeon of an occupied land falls', () => {
    const rig = createLairRig();
    const banners = record(rig.game, 'ui:banner');
    for (const id of rig.dungeonIds) {
      rig.game.flags[`cleared:${id}`] = 1;
      rig.game.events.emit('place:cleared', { poiId: id, player: rig.player });
    }
    expect(banners.filter((b) => b.title === 'An altar stirs')).toHaveLength(1);
  });
});

describe('the fight', () => {
  it('changes phase at 70% and 35% health, untouchable while it does', () => {
    const rig = createLairRig();
    const w = rig.fight();
    const phases = record(rig.game, 'warden:phase');
    const evades = record(rig.game, 'combat:evade');
    setHealth(w, 0.72);
    rig.seconds(0.2, () => refill(rig.player));
    expect(phases).toHaveLength(0);
    setHealth(w, 0.69);
    rig.seconds(0.1);
    expect(phases.map((p) => p.phase)).toEqual([2]);
    expect(w.visual?.action?.name).toBe('roar');
    const hp = w.vitals?.hp;
    rig.game.combat.dealDamage(rig.player, w, { amount: 50, type: 'fire', statuses: [{ key: 'burn' }] });
    expect(w.vitals?.hp).toBe(hp);
    expect(evades.length).toBeGreaterThan(0);
    rig.seconds(FIGHT.shift + 0.1, () => refill(rig.player));
    expect(rig.game.combat.dealDamage(rig.player, w, { amount: 50, type: 'fire' }).evaded).toBe(false);
    expect(getStat(w, 'haste')).toBeCloseTo(FIGHT.haste[1]);
    // A blow through both thresholds at once still plays the last phase.
    setHealth(w, 0.2);
    rig.seconds(0.1);
    expect(phases.map((p) => p.phase)).toEqual([2, 3]);
  });

  // Every Warden, against a player who circles at changing distances and cannot die.
  it.each(WARDENS.map((w) => [w.biome, w] as const))('uses the whole kit of the %s Warden and stays in the ring', (biome, info) => {
    const zoneId = zoneOfBiome(biome) as string;
    const rig = createLairRig(zoneId);
    const w = rig.fight();
    expect(w.def).toBe(info.key);
    const started = new Set<string>();
    let hits = 0;
    let shows = 0;
    rig.game.events.on('combat:abilityStarted', (e) => {
      if (e.entity === w) started.add(e.ability);
    });
    rig.game.events.on('combat:damage', (e) => {
      if (e.source === w && e.target === rig.player) hits++;
    });
    rig.game.events.on('vfx', (e) => {
      if (e.name.startsWith('telegraph')) shows++;
    });
    let t = 0;
    let farthest = 0;
    const phaseSeconds = 60;
    for (const health of [0.95, 0.6, 0.3]) {
      rig.seconds(phaseSeconds, () => {
        t += 1 / 60;
        setHealth(w, health);
        refill(rig.player);
        const r = 7 + 5 * Math.sin(t * 0.35);
        const goal = { x: rig.altar.x + Math.cos(t * 0.3) * r, z: rig.altar.z + Math.sin(t * 0.3) * r };
        const dx = goal.x - rig.player.pos.x;
        const dz = goal.z - rig.player.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 6) rig.game.physics.teleport(rig.player, rig.game.physics.findStandable(goal.x, goal.z, rig.altar.y + 4) ?? rig.altar);
        else if (d > 0.2) {
          rig.player.pos.x += (dx / d) * 0.07;
          rig.player.pos.z += (dz / d) * 0.07;
        }
        farthest = Math.max(farthest, Math.hypot(w.pos.x - rig.altar.x, w.pos.z - rig.altar.z));
      });
    }
    expect(rig.game.wardens.activeWarden(zoneId)).toBe(w);
    expect(info.kit.map((k) => k.ability).filter((k) => !started.has(k))).toEqual([]);
    expect(hits).toBeGreaterThan(5);
    expect(shows).toBeGreaterThan(20);
    expect(farthest).toBeLessThan(26);
  });

  it('leaves the player openings: it is idle or recovering a fair share of the time', () => {
    const rig = createLairRig();
    const w = rig.fight();
    let idle = 0;
    let n = 0;
    rig.seconds(60, () => {
      refill(rig.player);
      setHealth(w, 0.9);
      const a = w.combat?.action;
      n++;
      if (!a || a.phase === 'recovery') idle++;
    });
    expect(idle / n).toBeGreaterThan(0.35);
    expect(idle / n).toBeLessThan(0.85);
  });

  it('raises a guard that a stagger breaks, and answers when it is left alone', () => {
    const zoneId = zoneOfBiome('alpine') as string;
    const rig = createLairRig(zoneId);
    const w = rig.fight();
    const started: string[] = [];
    rig.game.events.on('combat:abilityStarted', (e) => {
      if (e.entity === w) started.push(e.ability);
    });
    const untilGuard = (): void => {
      for (let i = 0; i < 60 * 90 && !rig.game.combat.hasStatus(w, 'shielded'); i++) {
        refill(rig.player);
        setHealth(w, 0.6);
        rig.game.tick();
      }
      expect(rig.game.combat.hasStatus(w, 'shielded')).toBe(true);
    };
    untilGuard();
    rig.seconds(2, () => refill(rig.player));
    (w.combat as NonNullable<Entity['combat']>).poise = 1;
    rig.game.combat.dealDamage(rig.player, w, { amount: 1, type: 'physical', poise: 100 });
    rig.game.tick();
    expect(rig.game.combat.hasStatus(w, 'shielded')).toBe(false);
    expect(w.combat?.stagger).toBeGreaterThan(3);
    expect(started).not.toContain('w_karr_shatter');
    untilGuard();
    rig.seconds(14, () => refill(rig.player));
    expect(started).toContain('w_karr_shatter');
    expect(rig.game.combat.hasStatus(w, 'shielded')).toBe(false);
  });

  it('tracks the helpers it calls and takes them along when the fight ends', () => {
    const rig = createLairRig();
    const w = rig.fight();
    const helpers = (): Entity[] => rig.game.entities.ofKind('creature').filter((e) => e.def === 'hedgeprowler');
    for (let i = 0; i < 60 * 120 && helpers().length === 0; i++) {
      refill(rig.player);
      setHealth(w, 0.3);
      rig.game.tick();
    }
    expect(helpers().length).toBeGreaterThan(0);
    expect(helpers().every((e) => e.ai?.targetId === rig.player.id)).toBe(true);
    slay(rig, w);
    rig.game.tick();
    expect(helpers()).toHaveLength(0);
  });

  it('keeps wildlife out of the ring but leaves companions alone', () => {
    const rig = createLairRig();
    const near = { x: rig.altar.x - 6, y: rig.altar.y, z: rig.altar.z };
    const wild = rig.game.spawner.spawnCreature('hedgeprowler', near, { level: 1 }) as Entity;
    const pet = rig.game.spawner.spawnCreature('hedgeprowler', near, { level: 1, ownerId: rig.player.id }) as Entity;
    rig.fight();
    expect(wild.removed).toBe(true);
    expect(pet.removed).toBe(false);
  });

  it('enrages after four minutes', () => {
    const rig = createLairRig();
    const w = rig.fight();
    const hold = (): void => {
      refill(rig.player);
      setHealth(w, 0.9);
    };
    rig.seconds(FIGHT.enrage - 10, hold);
    expect(rig.game.combat.hasStatus(w, 'enraged')).toBe(false);
    rig.seconds(20, hold);
    expect(rig.game.combat.hasStatus(w, 'enraged')).toBe(true);
  });

  it('ends the attempt when the player leaves, and can be called again', () => {
    const rig = createLairRig();
    const w = rig.fight();
    const resets = record(rig.game, 'warden:reset');
    setHealth(w, 0.5);
    rig.game.physics.teleport(rig.player, { x: rig.altar.x + 34, y: rig.game.world.surfaceY(rig.altar.x + 34, rig.altar.z), z: rig.altar.z });
    rig.seconds(1);
    expect(resets).toHaveLength(0);
    rig.seconds(FIGHT.leaveGrace);
    expect(resets).toEqual([{ zoneId: rig.zoneId, wardenKey: MEADOW, reason: 'left' }]);
    expect(rig.game.wardens.activeWarden(rig.zoneId)).toBeUndefined();
    rig.seconds(FIGHT.retire + 0.5);
    expect(w.removed).toBe(true);
    expect(rig.game.wardens.altarState(rig.zoneId)).toBe('awake');
    rig.game.physics.teleport(rig.player, { x: rig.altar.x + 6, y: rig.altar.y, z: rig.altar.z });
    expect(rig.game.wardens.summon(rig.zoneId)).toBe(true);
    const again = rig.game.wardens.activeWarden(rig.zoneId) as Entity;
    expect(again.vitals?.hp).toBe(getStat(again, 'maxHp'));
  });

  it('ends the attempt when the player dies or the Warden is cleared away', () => {
    const rig = createLairRig();
    rig.fight();
    const resets = record(rig.game, 'warden:reset');
    rig.game.combat.kill(rig.player);
    rig.seconds(FIGHT.retire + 1);
    expect(resets.map((r) => r.reason)).toEqual(['died']);
    expect(rig.game.wardens.isLiberated(rig.zoneId)).toBe(false);
    rig.game.combat.respawnPlayer(rig.player);
    rig.game.physics.teleport(rig.player, { x: rig.altar.x + 6, y: rig.altar.y, z: rig.altar.z });
    rig.fight();
    rig.game.spawner.clearCreatures();
    rig.seconds(0.1);
    expect(rig.game.wardens.altarState(rig.zoneId)).toBe('awake');
  });
});

describe('victory', () => {
  it('frees the land: flags, beacon, events in order, loot, XP and three boons to choose from', () => {
    const rig = createLairRig();
    const { game, player } = rig;
    const pc = player.player as NonNullable<Entity['player']>;
    expect(beacon(rig, B.BEACON_UNLIT)).not.toBeNull();
    const w = rig.fight();
    const order: string[] = [];
    game.events.on('warden:defeated', (e) => order.push(`defeated ${e.wardenKey}`));
    game.events.on('land:liberated', (e) => {
      order.push(`liberated ${e.zoneId}`);
      expect(game.flags[`liberated:${rig.zoneId}`]).toBe(1);
    });
    const cues = record(game, 'sfx');
    const picked = record(game, 'item:pickup');
    const level = pc.level;
    const xp = record(game, 'player:xp');
    slay(rig, w);
    expect(order).toEqual([`defeated ${MEADOW}`, `liberated ${rig.zoneId}`]);
    expect(pc.liberated[rig.zoneId]).toBe(1);
    expect(game.wardens.isLiberated(rig.zoneId)).toBe(true);
    expect(game.wardens.liberatedCount()).toBe(1);
    expect(game.wardens.activeWarden(rig.zoneId)).toBeUndefined();
    expect(game.wardens.knowledge(MEADOW)).toBe('defeated');
    expect(beacon(rig, B.BEACON)).not.toBeNull();
    expect(beacon(rig, B.BEACON_UNLIT)).toBeNull();
    expect(cues.some((c) => c.name === 'boss_defeat')).toBe(true);
    const gear = picked.find((p) => p.stack.gear)?.stack.gear;
    expect(RARITIES.indexOf(gear?.rarity ?? 'common')).toBeGreaterThanOrEqual(RARITIES.indexOf('rare'));
    expect(xp.map((x) => x.source)).toEqual(['kill', 'warden']);
    expect(pc.level).toBeGreaterThan(level);

    const offer = game.wardens.pendingBoon();
    expect(offer?.options).toHaveLength(3);
    expect(new Set(offer?.options).size).toBe(3);
    for (const key of offer?.options ?? []) expect(boons.has(key), key).toBe(true);
    expect(offer?.options).toContain('ember_first_flame');
    expect(game.wardens.chooseBoon('beacon_nonsense')).toBe(false);
    const choice = offer?.options.find((k) => k !== 'ember_first_flame') as string;
    const banners = record(game, 'ui:banner');
    expect(game.wardens.chooseBoon(choice)).toBe(true);
    expect(banners.map((b) => b.title)).toEqual([offer?.unlock?.title]);
    expect(game.progression.boonStacks(player, choice)).toBe(1);
    expect(game.wardens.pendingBoon()).toBeNull();
    expect(game.wardens.chooseBoon(choice)).toBe(false);
  });

  // Ring, hall and pit lairs keep their beacon in different spots.
  it.each(['forest', 'alpine', 'bog'])('finds and lights the beacon of a lair in the %s', (biome) => {
    const rig = createLairRig(zoneOfBiome(biome) as string);
    expect(beacon(rig, B.BEACON_UNLIT)).not.toBeNull();
    slay(rig, rig.fight());
    expect(beacon(rig, B.BEACON_UNLIT)).toBeNull();
    expect(beacon(rig, B.BEACON)).not.toBeNull();
  });

  it('draws the same boons for the same victory', () => {
    const offers = [0, 1].map(() => {
      const rig = createLairRig();
      slay(rig, rig.fight());
      return rig.game.wardens.pendingBoon()?.options;
    });
    expect(offers[0]).toEqual(offers[1]);
  });

  it.each([
    [0, 'doubleJump', 1, 0], [1, 'mount', 1, 0], [2, 'glider', 2, 0], [3, null, 0, 1], [4, null, 0, 0], [7, null, 0, 1],
  ] as const)('with %i lands freed before, the next one unlocks %s', (before, unlock, tier, worldTier) => {
    const rig = createLairRig();
    freeOthers(rig, before);
    const pc = rig.player.player as NonNullable<Entity['player']>;
    const had = { ...pc.unlocks };
    const glide = getStat(rig.player, 'glideSpeed');
    slay(rig, rig.fight());
    expect(rig.game.wardens.pendingBoon()?.unlock !== undefined).toBe(unlock !== null || worldTier > 0);
    if (unlock) expect(pc.unlocks[unlock]).toBe(tier);
    for (const key of ['doubleJump', 'mount', 'glider']) if (key !== unlock) expect(pc.unlocks[key], key).toBe(had[key]);
    expect(pc.maxWorldTier).toBe(worldTier);
    if (unlock === 'glider') expect(getStat(rig.player, 'glideSpeed')).toBeCloseTo(glide * 1.25);
  });

  it('lets the relit beacon bless once per day, and keeps the cold one silent', () => {
    const rig = createLairRig();
    const { game, player } = rig;
    const cold = beacon(rig, B.BEACON_UNLIT) as { x: number; y: number; z: number };
    interact(rig, 'beacon', cold.x, cold.y, cold.z);
    expect(game.combat.hasStatus(player, 'regen')).toBe(false);
    slay(rig, rig.fight());
    interact(rig, 'beacon', cold.x, cold.y, cold.z);
    expect(game.combat.hasStatus(player, 'regen')).toBe(true);
    expect(game.combat.hasStatus(player, 'fortified')).toBe(true);
    game.combat.removeStatus(player, 'regen');
    interact(rig, 'beacon', cold.x, cold.y, cold.z);
    expect(game.combat.hasStatus(player, 'regen')).toBe(false);
    game.time.day++;
    interact(rig, 'beacon', cold.x, cold.y, cold.z);
    expect(game.combat.hasStatus(player, 'regen')).toBe(true);
  });
});

describe('echoes', () => {
  it('stay down at the tier they fell at and come back stronger at a higher one', () => {
    const rig = createLairRig();
    const { game, player } = rig;
    const first = rig.fight();
    const base = getStat(first, 'maxHp');
    slay(rig, first);
    game.wardens.chooseBoon(game.wardens.pendingBoon()?.options[0] as string);
    expect(game.wardens.altarState(rig.zoneId)).toBe('liberated');
    game.progression.unlockWorldTier(player, 1);
    game.progression.setWorldTier(player, 1);
    expect(game.wardens.altarState(rig.zoneId)).toBe('echo');
    expect(game.wardens.preview(rig.zoneId)).toMatchObject({ level: 18, echo: true });
    const freed = record(game, 'land:liberated');
    const defeated = record(game, 'warden:defeated');
    expect(game.wardens.summon(rig.zoneId)).toBe(true);
    const echo = game.wardens.activeWarden(rig.zoneId) as Entity;
    expect(echo.name).toBe('Echo of Orrowmane');
    expect(echo.vitals?.hp).toBe(getStat(echo, 'maxHp'));
    expect(getStat(echo, 'maxHp')).toBeGreaterThan(base * 4);
    rig.seconds(2.5, () => refill(player));
    slay(rig, echo);
    expect(defeated).toHaveLength(1);
    expect(freed).toHaveLength(0);
    expect(game.wardens.liberatedCount()).toBe(1);
    expect(game.wardens.pendingBoon()?.options).toHaveLength(3);
    expect(game.wardens.altarState(rig.zoneId)).toBe('liberated');
    game.progression.setWorldTier(player, 0);
    expect(game.wardens.altarState(rig.zoneId)).toBe('liberated');
  });
});

describe('the settlement', () => {
  it('has its questgiver speak about the state of the land', () => {
    const rig = createLairRig();
    const { game, player } = rig;
    let provider: DialogProvider | undefined;
    game.npcs.addDialogProvider = (p) => {
      provider = p;
      return () => {};
    };
    game.getSystem('wardens')?.init?.();
    const town = landPlaces(game.world.generator, game.world.generator.zoneAt(0, 0)).settlement;
    const npc = (role: string) => ({ name: 'Elder', npc: { role, poiId: town?.id ?? null, npcId: 'n', dialog: '', shop: null } }) as unknown as Entity;
    const opened = record(game, 'ui:open');
    const say = (): string => {
      const options = provider?.(npc('questgiver'), player) ?? [];
      expect(options).toHaveLength(1);
      options[0]?.run();
      return String(opened[opened.length - 1]?.data?.text);
    };
    const lines = [say()];
    rig.wake();
    lines.push(say());
    game.flags[`liberated:${rig.zoneId}`] = 1;
    lines.push(say());
    expect(new Set(lines).size).toBe(3);
    expect(provider?.(npc('smith'), player)).toEqual([]);
  });
});

describe('saving', () => {
  it('keeps victories, pending boons and blessings; a fight in progress is simply over', () => {
    const rig = createLairRig();
    slay(rig, rig.fight());
    const offer = rig.game.wardens.pendingBoon();
    const lit = beacon(rig, B.BEACON) as { x: number; y: number; z: number };
    interact(rig, 'beacon', lit.x, lit.y, lit.z);
    const pc = rig.player.player as NonNullable<Entity['player']>;
    pc.maxWorldTier = 1;
    rig.game.progression.setWorldTier(rig.player, 1);
    rig.fight();
    const data = rig.game.save();

    const game = new Game({ seed: rig.game.seed });
    game.load(data);
    expect(game.wardens.isLiberated(rig.zoneId)).toBe(true);
    expect(game.wardens.pendingBoon()).toEqual(offer);
    expect(game.wardens.activeWarden(rig.zoneId)).toBeUndefined();
    expect(game.entities.ofKind('creature')).toHaveLength(0);
    expect(game.wardens.altarState(rig.zoneId)).toBe('echo');
    game.world.ensureArea(rig.altar.x, rig.altar.z, 30);
    expect(game.world.getBlock(lit.x, lit.y, lit.z)).toBe(B.BEACON);
    game.run(10);
    game.combat.removeStatus(game.player as Entity, 'regen');
    interact({ ...rig, game, player: game.player as Entity }, 'beacon', lit.x, lit.y, lit.z);
    expect(game.combat.hasStatus(game.player as Entity, 'regen')).toBe(false);
  });
});
