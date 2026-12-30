import { describe, expect, it } from 'vitest';
import type { Game } from '../../core/game';
import type { Action } from '../../core/input';
import { items } from '../../content';
import { FLOOR } from '../physics/test-world';
import { getStat } from '../stats/stats';
import { aimAlong, createRig, lost, record, refill, runUntilIdle, spawnDummy, ticks } from './test-rig';

/** Press a button for one tick. */
function tap(game: Game, button: Action): void {
  game.input.pressed[button] = true;
  game.tick();
}

const started = (game: Game): string[] => {
  const out: string[] = [];
  game.events.on('combat:abilityStarted', (e) => out.push(e.ability));
  return out;
};

describe('player input', () => {
  it('attack runs the basic chain, and the chain resets when the combo window passes', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -2, { hp: 5000 });
    const log = started(game);
    for (let i = 0; i < 4; i++) {
      tap(game, 'attack');
      runUntilIdle(game, p);
    }
    expect(log).toEqual(['vanguard_slash1', 'vanguard_slash2', 'vanguard_slash3', 'vanguard_slash1']);
    expect(lost(d)).toBeGreaterThan(0);
    expect(p.combat!.combo).toBe(1);

    // Wait out the window: the next attack starts the chain over.
    game.run(ticks(1));
    expect(p.combat!.combo).toBe(0);
    tap(game, 'attack');
    runUntilIdle(game, p);
    tap(game, 'attack');
    runUntilIdle(game, p);
    game.run(ticks(1));
    tap(game, 'attack');
    expect(log.slice(4)).toEqual(['vanguard_slash1', 'vanguard_slash2', 'vanguard_slash1']);
  });

  it('holding attack keeps the chain going', () => {
    const { game, p } = createRig('shade');
    spawnDummy(game, 0.5, -1.8, { hp: 5000 });
    const log = started(game);
    game.input.held.attack = true;
    game.run(ticks(1.5));
    game.input.held.attack = false;
    expect(log.slice(0, 4)).toEqual(['shade_stab1', 'shade_stab2', 'shade_stab3', 'shade_stab1']);
    runUntilIdle(game, p);
    const count = log.length;
    game.run(ticks(1));
    expect(log).toHaveLength(count);
  });

  it('uses the chain of the equipped weapon when it has one', () => {
    const { game, p } = createRig('vanguard');
    items.register({ key: 'test_knife', name: 'Test Knife', kind: 'weapon', icon: 'dagger', color: 0xffffff, stack: 1, value: 1, slot: 'mainhand', weaponType: 'dagger', basicAbility: 'shade_stab1' });
    items.register({ key: 'test_club', name: 'Test Club', kind: 'weapon', icon: 'mace', color: 0xffffff, stack: 1, value: 1, slot: 'mainhand', weaponType: 'mace' });
    const log = started(game);
    p.inventory!.equipment.mainhand = { key: 'test_knife', count: 1 };
    tap(game, 'attack');
    runUntilIdle(game, p);
    tap(game, 'attack');
    runUntilIdle(game, p);
    game.run(ticks(1));
    p.inventory!.equipment.mainhand = { key: 'test_club', count: 1 };
    tap(game, 'attack');
    expect(log).toEqual(['shade_stab1', 'shade_stab2', 'vanguard_slash1']);
  });

  it('special, the three ability buttons and the ultimate map to the class special and the loadout', () => {
    const { game, p } = createRig('runeweaver');
    const log = started(game);
    p.player!.loadout = ['runeweaver_fireball', 'runeweaver_frostnova', null, 'runeweaver_cataclysm'];
    const sounds = record(game, 'sfx');
    for (const button of ['special', 'ability1', 'ability2', 'ability3', 'ultimate'] as const) {
      refill(p);
      tap(game, button);
      runUntilIdle(game, p);
    }
    expect(log).toEqual(['runeweaver_blink', 'runeweaver_fireball', 'runeweaver_frostnova', 'runeweaver_cataclysm']);
    // The empty slot did nothing, silently.
    expect(sounds.some((s) => s.name === 'ui_error')).toBe(false);
  });

  it('melee from the loadout goes where the character faces; attack turns to the camera heading', () => {
    const { game, p } = createRig('shade');
    const ahead = spawnDummy(game, 0.5, -1.6, { hp: 5000 });
    const left = spawnDummy(game, -1.6, 0.5, { hp: 5000 });
    // The camera looks west while the character still faces north.
    aimAlong(game, p, -1, 0);
    tap(game, 'ability1');
    runUntilIdle(game, p);
    expect(lost(ahead)).toBeGreaterThan(0);
    expect(lost(left)).toBe(0);
    expect(p.yaw).toBeCloseTo(0, 6);

    refill(ahead);
    game.input.held.attack = true;
    tap(game, 'attack');
    game.run(ticks(0.3));
    game.input.held.attack = false;
    runUntilIdle(game, p);
    expect(lost(left)).toBeGreaterThan(0);
    expect(lost(ahead)).toBe(0);
    expect(p.yaw).toBeCloseTo(Math.PI / 2, 2);
  });

  it('a mobile self-buff does not lock the facing', () => {
    const { game, p } = createRig('runeweaver');
    p.player!.loadout = ['runeweaver_surge', null, null, null];
    game.input.moveX = 1;
    game.run(ticks(0.5));
    const yaw = p.yaw;
    game.input.moveX = -1;
    tap(game, 'ability1');
    game.run(ticks(0.3));
    expect(p.combat!.action).not.toBeNull();
    expect(Math.abs(p.yaw - yaw)).toBeGreaterThan(1);
  });

  it('remembers a press made during recovery for a quarter of a second', () => {
    const { game, p } = createRig('vanguard');
    const log = started(game);
    tap(game, 'attack');
    // Slash: 0.18 s windup + 0.22 s recovery. Pressed 0.2 s before it ends, the bash still comes out.
    game.run(ticks(0.2) - 1);
    expect(p.combat!.action).not.toBeNull();
    tap(game, 'ability1');
    expect(log).toEqual(['vanguard_slash1']);
    game.run(ticks(0.25));
    expect(log).toEqual(['vanguard_slash1', 'vanguard_bash']);
    runUntilIdle(game, p);

    // Pressed too early, it is forgotten.
    game.run(ticks(1));
    tap(game, 'ability2');
    game.combat.useAbility(p, 'vanguard_cleave', { x: 0, y: 0, z: -1 });
    tap(game, 'attack');
    runUntilIdle(game, p);
    game.run(ticks(0.5));
    expect(log).toEqual(['vanguard_slash1', 'vanguard_bash', 'vanguard_cleave']);
  });

  it('ignores the buttons while input is blocked, and while staggered until the stagger ends', () => {
    const { game, p } = createRig('vanguard');
    const log = started(game);
    game.input.blocked = true;
    tap(game, 'attack');
    game.input.held.attack = true;
    game.run(ticks(0.5));
    expect(log).toHaveLength(0);
    game.input.blocked = false;
    game.input.held.attack = false;

    game.combat.stagger(p, 0.15);
    tap(game, 'attack');
    expect(log).toHaveLength(0);
    game.run(ticks(0.2));
    expect(log).toEqual(['vanguard_slash1']);
  });

  it('gives quiet, rate-limited feedback when an ability cannot be used', () => {
    const { game, p } = createRig('runeweaver');
    const sounds = record(game, 'sfx');
    const toasts = record(game, 'ui:toast');
    const errors = (): number => sounds.filter((s) => s.name === 'ui_error').length;
    p.vitals!.mp = 2;
    p.vitals!.mpDelay = 60;
    tap(game, 'ability1');
    expect(p.combat!.action).toBeNull();
    expect(errors()).toBe(1);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({ text: 'Not enough mana', kind: 'warn' });
    // Mashing the button does not spam.
    for (let i = 0; i < 6; i++) tap(game, 'ability1');
    expect(errors()).toBe(1);
    expect(toasts).toHaveLength(1);
    game.run(ticks(0.5));
    tap(game, 'ability1');
    expect(errors()).toBe(2);
    expect(toasts).toHaveLength(1);
    game.run(ticks(2));
    tap(game, 'ability1');
    expect(toasts).toHaveLength(2);

    // A cooldown only clicks; stamina gets its own toast.
    refill(p);
    tap(game, 'special');
    runUntilIdle(game, p);
    game.run(ticks(2.5));
    const before = toasts.length;
    tap(game, 'special');
    expect(errors()).toBe(4);
    expect(toasts).toHaveLength(before);
    game.run(ticks(4));
    p.vitals!.stamina = 0;
    p.vitals!.staminaDelay = 60;
    tap(game, 'special');
    expect(toasts[toasts.length - 1]!.text).toBe('Not enough stamina');
  });

  it('ranged abilities fly from the chest to the point under the crosshair', () => {
    const { game, p } = createRig('wayfarer');
    const d = spawnDummy(game, 7.5, -9.5);
    const decoy = spawnDummy(game, 0.5, -9.5);
    aimAlong(game, p, 7, -10);
    tap(game, 'attack');
    game.run(ticks(0.22) + 1);
    const [arrow] = game.entities.ofKind('projectile');
    expect(arrow).toBeDefined();
    expect(arrow!.projectile!.targetId).toBe(d.id);
    expect(arrow!.pos.y).toBeGreaterThan(FLOOR + 0.9);
    game.run(ticks(0.6));
    expect(lost(d)).toBeGreaterThan(0);
    expect(lost(decoy)).toBe(0);
    expect(p.yaw).toBeCloseTo(Math.atan2(-7, 10), 1);
  });

  it('aims at terrain too: an area ability lands where the crosshair meets the ground, within its range', () => {
    const { game, p } = createRig('wayfarer');
    p.player!.loadout = ['wayfarer_bramble', null, null, null];
    const cues = record(game, 'vfx');
    // Looking down at the floor about 7 blocks ahead.
    aimAlong(game, p, 0, -7, -1.3);
    tap(game, 'ability1');
    runUntilIdle(game, p);
    game.run(2);
    const patch = cues.find((c) => c.name === 'nature_burst');
    expect(patch).toBeDefined();
    expect(patch!.pos.x).toBeCloseTo(0.5, 1);
    expect(patch!.pos.z).toBeGreaterThan(-8.5);
    expect(patch!.pos.z).toBeLessThan(-5.5);
    expect(patch!.pos.y).toBeCloseTo(FLOOR + 0.05, 6);

    // Looking at the horizon, it lands at the ability's range instead of 60 blocks out.
    cues.length = 0;
    p.combat!.cooldowns = {};
    refill(p);
    aimAlong(game, p, 0, -1);
    tap(game, 'ability1');
    runUntilIdle(game, p);
    game.run(2);
    expect(cues.find((c) => c.name === 'nature_burst')!.pos.z).toBeCloseTo(0.5 - 18, 3);
  });

  it('abilities that need a target only start with one under the crosshair', () => {
    const { game, p } = createRig('wayfarer');
    p.player!.loadout = ['wayfarer_mark', null, null, null];
    const d = spawnDummy(game, 0.5, -12);
    const sounds = record(game, 'sfx');
    aimAlong(game, p, 1, 0);
    tap(game, 'ability1');
    expect(p.combat!.action).toBeNull();
    expect(sounds.some((s) => s.name === 'ui_error')).toBe(true);
    expect(p.vitals!.mp).toBe(getStat(p, 'maxMp'));

    aimAlong(game, p, 0, -1);
    tap(game, 'ability1');
    runUntilIdle(game, p);
    expect(game.combat.hasStatus(d, 'marked')).toBe(true);
  });

  it('a charged shot draws while the button is held, follows the crosshair and fires on release', () => {
    const { game, p } = createRig('wayfarer');
    const d = spawnDummy(game, 8.5, 0.5, { hp: 5000 });
    const fired = record(game, 'combat:abilityFired');
    game.input.pressed.special = true;
    game.input.held.special = true;
    game.run(ticks(0.6));
    expect(p.combat!.action).toMatchObject({ ability: 'wayfarer_aimed', phase: 'windup', held: true });
    expect(p.combat!.action!.charge).toBeGreaterThan(0.3);
    expect(p.combat!.action!.charge).toBeLessThan(0.6);
    // Held past the full draw, it waits.
    game.run(ticks(1.5));
    expect(fired).toHaveLength(0);
    expect(p.combat!.action!.charge).toBe(1);
    // Turn to the side while drawn, then let go.
    aimAlong(game, p, 1, 0);
    game.run(ticks(0.3));
    game.input.held.special = false;
    game.input.released.special = true;
    game.run(2);
    expect(fired).toHaveLength(1);
    game.run(ticks(0.5));
    const full = lost(d);
    expect(full).toBeGreaterThan(0);

    // A quick tap looses a weak shot.
    runUntilIdle(game, p);
    refill(d);
    tap(game, 'special');
    game.run(ticks(1));
    expect(fired).toHaveLength(2);
    expect(lost(d)).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(lost(d) * 2.5);
  });

  it('guard stays up while the button is held, drops on release, and yields to an attack', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -2, { hp: 5000 });
    const log = started(game);
    game.input.pressed.special = true;
    game.input.held.special = true;
    game.run(ticks(3));
    expect(p.combat!.blocking).toBe(true);
    expect(game.combat.dealDamage(d, p, { amount: 20, type: 'true', canCrit: false }).blocked).toBe(true);
    game.input.held.special = false;
    game.run(ticks(0.3));
    expect(p.combat!.blocking).toBe(false);
    expect(p.combat!.action).toBeNull();

    game.run(ticks(0.5));
    game.input.pressed.special = true;
    game.input.held.special = true;
    game.run(ticks(0.5));
    expect(p.combat!.blocking).toBe(true);
    tap(game, 'attack');
    game.run(ticks(0.4));
    expect(log).toContain('vanguard_slash1');
    expect(lost(d)).toBeGreaterThan(0);
    // Still holding the guard button: it comes back up after the swing.
    game.run(ticks(1.2));
    expect(p.combat!.blocking).toBe(true);
    game.input.held.special = false;
  });

  it('a held guard parries when raised just in time', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -2);
    game.input.pressed.special = true;
    game.input.held.special = true;
    game.run(ticks(0.1));
    expect(game.combat.dealDamage(d, p, { amount: 30, type: 'physical' })).toMatchObject({ blocked: true, dealt: 0 });
    expect(d.combat!.stagger).toBeGreaterThan(1);
    game.input.held.special = false;
  });
});
