import { describe, expect, it } from 'vitest';
import type { Game } from '../../core/game';
import { FLOOR, createArena } from '../physics/test-world';
import { getStat } from '../stats/stats';
import { CORPSE_TIME, RESPAWN_IFRAMES } from './shared';
import { aimAlong, createRig, lost, record, spawnDummy, ticks } from './test-rig';

const FORWARD = { x: 0, y: 0, z: -1 };

describe('death', () => {
  it('a killed creature dies once, stops acting, fades and is removed after the corpse time', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3, { hp: 50 });
    const deaths = record(game, 'combat:death');
    const damage = record(game, 'combat:damage');
    game.combat.applyStatus(p, d, 'bleed');
    d.intent!.x = 1;
    const res = game.combat.dealDamage(p, d, { amount: 80, type: 'true', canCrit: false });
    expect(res).toMatchObject({ dealt: 50, killed: true });
    expect(damage[0]).toMatchObject({ amount: 50, killed: true });
    expect(deaths).toHaveLength(1);
    expect(deaths[0]).toMatchObject({ entity: d, killer: p });
    expect(d.vitals!.hp).toBe(0);
    expect(d.visual!.locomotion).toBe('dead');
    expect(d.intent!.x).toBe(0);
    expect(d.combat!.statuses).toHaveLength(0);
    expect(d.removed).toBe(false);

    // Nothing more happens to a corpse.
    game.combat.kill(d, p);
    expect(game.combat.dealDamage(p, d, { amount: 10, type: 'true' })).toMatchObject({ dealt: 0, killed: false });
    expect(game.combat.applyStatus(p, d, 'burn')).toBe(false);
    expect(game.combat.useAbility(d, 'vanguard_slash1', { x: 0, y: 0, z: 1 })).toBe(false);
    expect(game.combat.heal(null, d, 100)).toBe(0);
    game.run(2);
    expect(game.combat.findTargets(p, 10)).toEqual([]);
    expect(deaths).toHaveLength(1);

    game.run(ticks(CORPSE_TIME - 1) - 3);
    expect(d.visual!.opacity).toBe(1);
    expect(d.visual!.locomotion).toBe('dead');
    game.run(ticks(0.5));
    expect(d.visual!.opacity).toBeLessThan(0.7);
    expect(d.visual!.opacity).toBeGreaterThan(0.3);
    expect(game.entities.get(d.id)).toBe(d);
    game.run(ticks(0.6));
    expect(d.removed).toBe(true);
    expect(game.entities.get(d.id)).toBeUndefined();
    expect(deaths).toHaveLength(1);
  });

  it('credits a pet kill to its owner', () => {
    const { game, p } = createRig();
    const pet = spawnDummy(game, 2.5, 0.5, { team: 'friendly', ownerId: p.id });
    const d = spawnDummy(game, 0.5, -3, { hp: 20 });
    const deaths = record(game, 'combat:death');
    game.combat.dealDamage(pet, d, { amount: 50, type: 'true' });
    expect(deaths[0]).toMatchObject({ entity: d, killer: p });
  });

  it('notices health lost outside combat and credits the last attacker', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    const deaths = record(game, 'combat:death');
    game.combat.dealDamage(p, d, { amount: 10, type: 'true' });
    d.vitals!.hp = 0;
    game.run(1);
    expect(deaths).toHaveLength(1);
    expect(deaths[0]!.killer).toBe(p);
    expect(d.visual!.locomotion).toBe('dead');
  });

  it('a dying entity loses its action, and its cast never fires', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3, { hp: 30 });
    const fired = record(game, 'combat:abilityFired');
    game.combat.useAbility(d, 'vanguard_cleave', { x: 0, y: 0, z: 1 });
    game.run(ticks(0.2));
    game.combat.dealDamage(p, d, { amount: 30, type: 'true' });
    expect(d.combat!.action).toBeNull();
    game.run(ticks(1));
    expect(fired).toHaveLength(0);
    expect(p.vitals!.hp).toBe(getStat(p, 'maxHp'));
  });
});

describe('player death and respawn', () => {
  it('a dead player stays in the world, cannot act, and returns at the respawn point for a tenth of their gold', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -3);
    const died = record(game, 'player:died');
    const deaths = record(game, 'combat:death');
    const respawned = record(game, 'player:respawned');
    p.inventory!.gold = 257;
    p.player!.respawn = { x: 6.5, y: FLOOR, z: 8.5 };
    game.combat.applyStatus(d, p, 'bleed', { stacks: 3 });
    game.combat.applyStatus(p, p, 'haste');
    p.vitals!.mp = 3;
    p.vitals!.stamina = 5;

    game.combat.dealDamage(d, p, { amount: 9999, type: 'true' });
    expect(died).toHaveLength(1);
    expect(died[0]).toMatchObject({ player: p, killer: d });
    expect(deaths).toHaveLength(1);
    expect(p.visual!.locomotion).toBe('dead');
    expect(p.combat!.statuses).toHaveLength(0);
    expect(getStat(p, 'haste')).toBe(0);

    game.input.pressed.attack = true;
    game.input.held.attack = true;
    game.input.moveZ = 1;
    game.run(ticks(CORPSE_TIME + 2));
    game.input.held.attack = false;
    game.input.moveZ = 0;
    expect(p.removed).toBe(false);
    expect(game.player).toBe(p);
    expect(p.combat!.action).toBeNull();
    expect(lost(d)).toBe(0);
    expect(game.combat.useAbility(p, 'vanguard_slash1', FORWARD)).toBe(false);
    expect(died).toHaveLength(1);
    expect(p.inventory!.gold).toBe(257);

    game.combat.respawnPlayer(p);
    expect(respawned).toHaveLength(1);
    expect(p.vitals!.hp).toBe(getStat(p, 'maxHp'));
    expect(p.vitals!.mp).toBe(getStat(p, 'maxMp'));
    expect(p.vitals!.stamina).toBe(getStat(p, 'maxStamina'));
    expect(p.pos).toMatchObject({ x: 6.5, y: FLOOR, z: 8.5 });
    expect(p.inventory!.gold).toBe(257 - 25);
    expect(p.combat!.iframes).toBe(RESPAWN_IFRAMES);
    expect(p.combat!.deadTime).toBeUndefined();
    expect(p.visual!.opacity).toBe(1);
    expect(game.combat.dealDamage(d, p, { amount: 10, type: 'true' }).evaded).toBe(true);
    game.run(ticks(RESPAWN_IFRAMES) + 2);
    expect(p.visual!.locomotion).not.toBe('dead');
    expect(game.combat.dealDamage(d, p, { amount: 10, type: 'true' }).dealt).toBe(10);
    expect(game.combat.useAbility(p, 'vanguard_slash1', FORWARD)).toBe(true);

    // Respawning the living changes nothing.
    game.combat.respawnPlayer(p);
    expect(respawned).toHaveLength(1);
    expect(p.inventory!.gold).toBe(232);
  });

  it('falls back to the world spawn without a respawn point', () => {
    const { game, p } = createRig();
    p.player!.respawn = null;
    game.combat.kill(p);
    game.combat.respawnPlayer(p);
    const spawn = game.world.generator.findSpawn();
    expect(p.pos).toMatchObject(spawn);
    expect(p.vitals!.hp).toBeGreaterThan(0);
  });

  it('hardcore characters do not come back', () => {
    const game = createArena(7);
    const p = game.spawnPlayer({ name: 'Brave', classKey: 'shade', hardcore: true }, { x: 0.5, y: FLOOR, z: 0.5 });
    const respawned = record(game, 'player:respawned');
    p.inventory!.gold = 100;
    game.combat.kill(p);
    game.combat.respawnPlayer(p);
    expect(p.vitals!.hp).toBe(0);
    expect(respawned).toHaveLength(0);
    expect(p.inventory!.gold).toBe(100);
    game.run(ticks(4));
    expect(p.removed).toBe(false);
  });
});

describe('save and load mid-fight', () => {
  it('keeps cooldowns, statuses and their modifiers, and lingering areas', () => {
    const { game, p } = createRig('wayfarer', 21);
    const d = spawnDummy(game, 0.5, -9);
    game.combat.useAbilityAt(p, 'wayfarer_bramble', { x: 0.5, y: FLOOR, z: -9 });
    game.run(ticks(1.2));
    expect(lost(d)).toBeGreaterThan(0);
    game.combat.applyStatus(p, p, 'haste');
    game.combat.applyStatus(d, p, 'bleed', { stacks: 2 });
    game.combat.useAbility(p, 'wayfarer_piercer', FORWARD);
    game.run(ticks(0.2));
    expect(p.combat!.action).not.toBeNull();
    const cooldown = p.combat!.cooldowns.wayfarer_bramble!;
    const data = JSON.parse(JSON.stringify(game.save()));

    const next = createArena(21);
    next.load(data);
    const q = next.player!;
    expect(q.combat!.cooldowns.wayfarer_bramble).toBeCloseTo(cooldown, 6);
    expect(next.combat.hasStatus(q, 'haste')).toBe(true);
    expect(q.combat!.statuses.find((s) => s.key === 'bleed')?.stacks).toBe(2);
    expect(getStat(q, 'haste')).toBeCloseTo(0.3, 6);
    expect(next.combat.canUseAbility(q, 'wayfarer_bramble')).toBe(false);

    // The bramble patch is still there and bites a newcomer; the bleed keeps ticking; the cast in progress resolves.
    const fresh = spawnDummy(next, 0.5, -9);
    const hp = q.vitals!.hp;
    next.run(ticks(2));
    expect(lost(fresh)).toBeGreaterThan(0);
    expect(next.combat.hasStatus(fresh, 'slow')).toBe(true);
    expect(q.vitals!.hp).toBeLessThan(hp);
    expect(q.combat!.action).toBeNull();
    next.run(ticks(9));
    expect(next.combat.hasStatus(q, 'haste')).toBe(false);
    expect(getStat(q, 'haste')).toBe(0);
    expect(q.stats!.mods['status:haste']).toBeUndefined();
    const after = lost(fresh);
    next.run(ticks(2));
    expect(lost(fresh)).toBe(after);
  });

  it('a guard held when the game was saved does not stay up forever', () => {
    const { game, p } = createRig('vanguard', 21);
    game.input.pressed.special = true;
    game.input.held.special = true;
    game.run(ticks(0.5));
    expect(p.combat!.blocking).toBe(true);
    const data = JSON.parse(JSON.stringify(game.save()));

    const next = createArena(21);
    next.load(data);
    const q = next.player!;
    expect(q.combat!.blocking).toBe(true);
    next.run(ticks(1));
    expect(q.combat!.blocking).toBe(false);
    expect(q.combat!.action).toBeNull();
    expect(getStat(q, 'moveSpeed')).toBeCloseTo(1, 6);
  });
});

describe('determinism', () => {
  /** A scripted fight with random crits and status chances. Returns everything that happened. */
  function fight(seed: number): string[] {
    const { game, p } = createRig('shade', seed);
    const log: string[] = [];
    const foes = [spawnDummy(game, 0.5, -1.8, { hp: 400 }), spawnDummy(game, 2.5, -2.5, { hp: 400 }), spawnDummy(game, -3.5, -6, { hp: 400 })];
    p.stats!.base.critChance = 0.4;
    p.stats!.dirty = true;
    game.events.on('combat:damage', (e) => log.push(`${game.time.tick} dmg ${e.target.id} ${e.amount} ${e.crit ? 'crit' : ''} ${e.ability ?? ''}`));
    game.events.on('combat:status', (e) => log.push(`${game.time.tick} status ${e.target.id} ${e.key} ${e.applied}`));
    game.events.on('combat:death', (e) => log.push(`${game.time.tick} death ${e.entity.id}`));
    const script: Array<[number, (g: Game) => void]> = [
      [0, (g) => (g.input.held.attack = true)],
      [150, (g) => (g.input.held.attack = false)],
      [160, (g) => (g.input.pressed.ability1 = true)],
      [220, (g) => g.combat.useAbility(p, 'shade_fan', FORWARD)],
      [300, (g) => g.combat.useAbility(foes[1]!, 'runeweaver_fireball', { x: -0.6, y: 0, z: 0.8 }, p.id)],
      [380, (g) => g.combat.useAbility(p, 'shade_bladestorm', FORWARD)],
      [600, (g) => g.combat.useAbility(p, 'shade_flurry', FORWARD)],
    ];
    for (let tick = 0; tick < 720; tick++) {
      for (const [at, act] of script) if (at === tick) act(game);
      game.tick();
    }
    log.push(`end ${p.pos.x.toFixed(4)} ${p.pos.z.toFixed(4)} ${p.vitals!.hp.toFixed(3)} ${foes.map((f) => f.vitals!.hp).join(',')} ${game.rng.state}`);
    return log;
  }

  it('the same seed and inputs give the same fight', () => {
    const a = fight(1234);
    const b = fight(1234);
    expect(a.length).toBeGreaterThan(30);
    expect(a.some((line) => line.includes('crit'))).toBe(true);
    expect(b).toEqual(a);
    expect(fight(99)).not.toEqual(a);
  });

  it('aims from the crosshair identically on every run', () => {
    const run = (): string => {
      const { game, p } = createRig('wayfarer', 5);
      const d = spawnDummy(game, 6.5, -8);
      aimAlong(game, p, 6, -8.5);
      game.input.pressed.ability1 = true;
      game.run(ticks(1.5));
      return `${lost(d)} ${game.rng.state}`;
    };
    expect(run()).toBe(run());
  });
});
