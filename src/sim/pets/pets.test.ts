import { describe, expect, it } from 'vitest';
import { creatures, items } from '../../content';
import { B } from '../../content/blocks';
import type { Entity } from '../../core/entity';
import { Game } from '../../core/game';
import { expectedPlayerHp, expectedPlayerPower, xpToNext } from '../balance';
import type { DialogOption, DialogProvider } from '../npcs/types';
import { ARENA_RADIUS, FLOOR, createArena, fill } from '../physics/test-world';
import { getStat } from '../stats/stats';
import { createPetSystem } from './index';
import { MAX_PETS, PET, RIDE, TAMING, petStats, rideSpeed, seatHeight, tameGain } from './tuning';
import type { PetRecord } from './types';

const HOME = { x: 0.5, y: FLOOR, z: 0.5 };
/** One of each role, all found in the roster: a gatherer, a fighter, a guardian, a healer and three mounts. */
const HARE = 'dapplehare';
const GRAZER = 'cloudfleece';
const FOX = 'russetslink';
const SHELL = 'bogshell';
const HEALER = 'puffcap';
const STAG = 'mosshorn';
const SLOW = 'dunedome';
const HOUND = 'hedgeprowler';

interface Rig {
  game: Game;
  p: Entity;
  toasts: string[];
  spawn(key: string, x: number, z: number, level?: number): Entity;
}

function setup(seed = 11): Rig {
  const game = createArena(seed);
  game.flags.ambientSpawnsOff = 1;
  const p = game.spawnPlayer({ name: 'Tester', classKey: 'vanguard' }, HOME);
  const toasts: string[] = [];
  game.events.on('ui:toast', (e) => toasts.push(e.text));
  game.run(20);
  return {
    game, p, toasts,
    spawn(key, x, z, level = 1): Entity {
      const e = game.spawner.spawnCreature(key, { x, y: FLOOR, z }, { level });
      if (!e) throw new Error(`could not spawn ${key}`);
      return e;
    },
  };
}

const seconds = (s: number): number => Math.round(s * 60);
const foodOf = (key: string): string => creatures.find(key)!.tame!.food;
const flat = (a: Entity, b: Entity): number => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const interact = (r: Rig, e: Entity): void => r.game.events.emit('interact', { player: r.p, focus: { type: 'entity', kind: 'pet', prompt: '', entityId: e.id } });

/** Feed a creature until it is a companion. */
function tame(r: Rig, key: string, level = 1): { pet: Entity; record: PetRecord } {
  const wild = r.spawn(key, r.p.pos.x, r.p.pos.z - 2.5, level);
  wild.pos.y = r.p.pos.y;
  if (creatures.find(key)!.temperament === 'aggressive') wild.vitals!.hp = getStat(wild, 'maxHp') * 0.2;
  r.game.items.giveKey(r.p, foodOf(key), 12);
  for (let i = 0; i < 12 && wild.creature!.ownerId === null; i++) {
    interact(r, wild);
    r.game.run(seconds(TAMING.eatTime) + 2);
  }
  const record = r.game.pets.pets(r.p).find((x) => x.creatureKey === key && x.entityId === wild.id);
  if (!record) throw new Error(`${key} was not tamed`);
  return { pet: wild, record };
}

/** Walk in a world direction for a while, with real input. */
function walk(r: Rig, moveX: number, moveZ: number, time: number, sprint = false, each?: () => void): void {
  const input = r.game.input;
  input.cameraYaw = 0;
  input.moveX = moveX;
  input.moveZ = moveZ;
  input.held.sprint = sprint;
  for (let i = 0; i < seconds(time); i++) {
    r.game.tick();
    each?.();
  }
  input.moveX = input.moveZ = 0;
  input.held.sprint = false;
}

const press = (r: Rig, action: 'pet' | 'mount' | 'attack' | 'jump'): void => {
  r.game.input.pressed[action] = true;
  r.game.tick();
};

describe('taming', () => {
  it('offers food to peaceful creatures, to provoked ones never, to predators only when weak', () => {
    const r = setup();
    const hare = r.spawn(HARE, 0.5, -2.5);
    const hound = r.spawn(HOUND, 8.5, 0.5);
    const skeleton = r.spawn(creatures.all().find((d) => !d.tame && d.temperament === 'passive')?.key ?? 'boneguard', -8.5, 0.5);
    r.game.items.giveKey(r.p, foodOf(HARE), 1);
    r.game.run(TAMING.refreshTicks + 1);
    expect(hare.interact?.kind).toBe('pet');
    expect(hare.interact?.prompt).toBe(`Offer ${items.find(foodOf(HARE))!.name} to ${hare.name}`);
    expect(hound.interact).toBeUndefined();
    expect(skeleton.interact).toBeUndefined();

    hound.vitals!.hp = getStat(hound, 'maxHp') * 0.3;
    r.game.run(TAMING.refreshTicks + 1);
    expect(hound.interact?.prompt).toContain('would like');

    const fox = r.spawn(FOX, 0.5, 6.5);
    r.game.run(TAMING.refreshTicks + 1);
    expect(fox.interact?.kind).toBe('pet');
    r.game.combat.dealDamage(r.p, fox, { amount: 1, type: 'true' });
    r.game.run(TAMING.refreshTicks + 1);
    expect(fox.combat!.team).toBe('hostile');
    expect(fox.interact).toBeUndefined();
  });

  it('takes one food per bite, raises trust by the expected amount and asks for patience', () => {
    const r = setup();
    const e = r.spawn(GRAZER, 0.5, -2.5);
    const food = foodOf(GRAZER);
    r.game.items.giveKey(r.p, food, 5);
    const had = r.game.items.count(r.p, food);
    const seen: number[] = [];
    r.game.events.on('pet:tameProgress', (ev) => seen.push(ev.progress));
    interact(r, e);
    const expected = tameGain(creatures.find(GRAZER)!.tame!.difficulty, getStat(r.p, 'tamePower'));
    expect(r.game.items.count(r.p, food)).toBe(had - 1);
    const got = r.game.pets.tameProgress(r.p, e);
    expect(got).toBeGreaterThanOrEqual(expected * (1 - TAMING.spread) - 1e-9);
    expect(got).toBeLessThanOrEqual(expected * (1 + TAMING.spread) + 1e-9);
    expect(seen).toEqual([got]);
    // Still chewing.
    interact(r, e);
    expect(r.game.items.count(r.p, food)).toBe(had - 1);
    expect(r.game.pets.taming(r.p)?.eating).toBe(true);
    r.game.run(seconds(TAMING.eatTime) + 2);
    interact(r, e);
    expect(r.game.items.count(r.p, food)).toBe(had - 2);
    expect(r.game.pets.tameProgress(r.p, e)).toBeGreaterThan(got);
  });

  it('needs the food', () => {
    const r = setup();
    const e = r.spawn(GRAZER, 0.5, -2.5);
    r.game.items.take(r.p, foodOf(GRAZER), r.game.items.count(r.p, foodOf(GRAZER)));
    interact(r, e);
    expect(r.game.pets.tameProgress(r.p, e)).toBe(0);
    expect(r.toasts.some((t) => t.includes('you have none'))).toBe(true);
  });

  it('tamePower speeds it up and difficulty slows it down', () => {
    expect(tameGain(1, 0.5)).toBeCloseTo(tameGain(1, 0) * 1.5);
    for (let d = 1; d < 5; d++) expect(tameGain(d + 1, 0)).toBeLessThan(tameGain(d, 0));
    expect(Math.ceil(1 / tameGain(1, 0))).toBe(3);
    expect(Math.ceil(1 / tameGain(5, 0))).toBeLessThanOrEqual(8);
  });

  it('lets a calm visitor with the right food come close to a skittish animal, but not a sprinter', () => {
    const run = (sprint: boolean): number => {
      const r = setup();
      const hare = r.spawn(HARE, 0.5, -14.5);
      r.game.items.giveKey(r.p, foodOf(HARE), 1);
      let closest = Infinity;
      walk(r, 0, 1, sprint ? 1.4 : 2.1, sprint, () => (closest = Math.min(closest, flat(r.p, hare))));
      r.game.run(30);
      return hare.ai!.state === 'flee' ? Infinity : closest;
    };
    expect(run(false)).toBeLessThan(5);
    expect(run(true)).toBe(Infinity);
  });

  it('brings a bird down to where it can be fed', () => {
    const r = setup();
    const bird = r.spawn('thistlewing', 5.5, -5.5);
    bird.pos.y = FLOOR + 8;
    r.game.items.giveKey(r.p, foodOf('thistlewing'), 5);
    r.game.run(seconds(8));
    expect(bird.pos.y - r.p.pos.y).toBeLessThan(2.5);
    expect(flat(bird, r.p)).toBeLessThan(5);
  });

  it('trust fades when the player walks off and drops when the creature is hurt', () => {
    const r = setup();
    const e = r.spawn(GRAZER, 0.5, -2.5);
    r.game.items.giveKey(r.p, foodOf(GRAZER), 5);
    interact(r, e);
    const start = r.game.pets.tameProgress(r.p, e);
    r.game.run(seconds(5));
    expect(r.game.pets.tameProgress(r.p, e)).toBe(start);
    r.game.physics.teleport(r.p, { x: 0.5, y: FLOOR, z: 20.5 });
    r.game.run(seconds(5));
    expect(r.game.pets.tameProgress(r.p, e)).toBeCloseTo(start - 5 * TAMING.decay, 2);
    r.game.combat.dealDamage(r.p, e, { amount: 1, type: 'true' });
    expect(r.game.pets.tameProgress(r.p, e)).toBeCloseTo(Math.max(0, start - 5 * TAMING.decay - TAMING.hurtLoss), 2);
    expect(e.ai!.state).toBe('flee');
  });

  it('calms a weakened predator for a while, and it turns hostile again when left alone', () => {
    const r = setup();
    const e = r.spawn(HOUND, 0.5, -3.5);
    e.vitals!.hp = getStat(e, 'maxHp') * 0.2;
    r.game.items.giveKey(r.p, foodOf(HOUND), 3);
    interact(r, e);
    r.p.combat!.iframes = 999;
    expect(e.combat!.team).toBe('neutral');
    r.game.run(seconds(TAMING.calmTime - 1));
    expect(e.combat!.team).toBe('neutral');
    expect(flat(e, r.p)).toBeGreaterThan(1);
    r.game.run(seconds(2));
    expect(e.combat!.team).toBe('hostile');
  });

  it('makes the creature a companion at full trust', () => {
    const r = setup();
    const banners: string[] = [];
    let tamed: PetRecord | null = null;
    r.game.events.on('ui:banner', (b) => banners.push(b.title));
    r.game.events.on('pet:tamed', (ev) => (tamed = ev.record));
    expect(r.game.pets.foodKnown(r.p, FOX)).toBe(false);
    const { pet, record } = tame(r, FOX, 9);
    expect(tamed).toBe(record);
    expect(pet.creature!.ownerId).toBe(r.p.id);
    expect(pet.combat!.team).toBe('friendly');
    expect(pet.persistent).toBe(true);
    expect(r.game.pets.active(r.p)).toBe(pet);
    expect(r.p.player!.activePetId).toBe(pet.id);
    expect(record.name.length).toBeGreaterThan(2);
    expect(pet.creature!.petName).toBe(record.name);
    // Never above its new owner.
    expect(record.level).toBe(1);
    expect(banners.some((b) => b.includes(record.name))).toBe(true);
    expect(r.game.pets.foodKnown(r.p, FOX)).toBe(true);
    expect(r.game.pets.hasMet(r.p, FOX)).toBe(true);
    expect(r.game.combat.canHit(r.p, pet, pet.id)).toBe(false);
  });

  it('stops at the cap with a clear message', () => {
    const r = setup();
    const { record } = tame(r, HARE);
    const all = r.game.pets.pets(r.p);
    while (all.length < MAX_PETS) all.push({ ...record, petId: `x${all.length}`, entityId: null });
    const e = r.spawn(GRAZER, 0.5, -2.5);
    r.game.items.giveKey(r.p, foodOf(GRAZER), 1);
    const had = r.game.items.count(r.p, foodOf(GRAZER));
    interact(r, e);
    expect(r.game.items.count(r.p, foodOf(GRAZER))).toBe(had);
    expect(r.toasts.some((t) => t.includes(String(MAX_PETS)))).toBe(true);
  });
});

describe('the active companion', () => {
  it('follows a walking and a sprinting player over broken ground, and settles nearby', () => {
    const r = setup();
    fill(r.game, -24, FLOOR, -9, 24, FLOOR, -8, B.STONE);
    fill(r.game, -24, FLOOR, -12, 24, FLOOR + 1, -10, B.STONE);
    const { pet } = tame(r, SHELL);
    walk(r, 0, 1, 2.6, true);
    let worst = 0;
    walk(r, 1, 0, 2, true, () => (worst = Math.max(worst, flat(pet, r.p))));
    walk(r, 0, -1, 2, false, () => (worst = Math.max(worst, flat(pet, r.p))));
    expect(worst).toBeLessThan(14);
    r.game.run(seconds(4));
    expect(flat(pet, r.p)).toBeLessThan(5);
    expect(flat(pet, r.p)).toBeGreaterThan(0.8);
    expect(Math.hypot(pet.vel.x, pet.vel.z)).toBeLessThan(0.5);
  });

  it('catches up after a teleport and after respawn', () => {
    const r = setup();
    const { pet } = tame(r, FOX);
    r.game.world.ensureArea(300, 300, 8);
    const y = r.game.world.surfaceY(300.5, 300.5);
    r.game.physics.teleport(r.p, { x: 300.5, y, z: 300.5 });
    r.game.run(20);
    expect(flat(pet, r.p)).toBeLessThan(8);
    r.p.player!.respawn = { ...HOME };
    r.p.combat!.iframes = 0;
    r.game.combat.dealDamage(null, r.p, { amount: 1e6, type: 'true' });
    r.game.run(30);
    r.game.combat.respawnPlayer(r.p);
    r.game.run(20);
    expect(flat(pet, r.p)).toBeLessThan(8);
  });

  it('attacks whoever attacks the player, and never the player or a friend', () => {
    const r = setup();
    const { pet } = tame(r, GRAZER);
    const hits = new Set<number>();
    r.game.events.on('combat:damage', (ev) => {
      if (ev.source === pet) hits.add(ev.target.id);
    });
    const foe = r.spawn(HOUND, 0.5, -4.5);
    foe.stats!.base.maxHp = 5000;
    foe.stats!.dirty = true;
    foe.vitals!.hp = 5000;
    r.p.vitals!.hp = getStat(r.p, 'maxHp');
    r.game.combat.dealDamage(foe, r.p, { amount: 1, type: 'true' });
    for (let i = 0; i < 12 && !hits.has(foe.id); i++) r.game.run(60);
    expect([...hits]).toEqual([foe.id]);
  });

  it('joins in on what the player attacks, harmless prey included, and leaves it neutral when called off', () => {
    const r = setup();
    const { pet } = tame(r, FOX);
    const prey = r.spawn(GRAZER, 0.5, -5.5);
    r.game.combat.dealDamage(r.p, prey, { amount: 1, type: 'true' });
    r.game.run(20);
    expect(pet.combat!.targetId).toBe(prey.id);
    r.game.pets.order(r.p, 'follow');
    expect(pet.combat!.targetId).toBeNull();
    expect(prey.combat!.team).toBe('neutral');
  });

  it('spares a creature the player is trying to tame', () => {
    const r = setup();
    const { pet } = tame(r, FOX);
    const e = r.spawn(HOUND, 0.5, -5.5);
    e.vitals!.hp = getStat(e, 'maxHp') * 0.2;
    r.game.items.giveKey(r.p, foodOf(HOUND), 3);
    r.game.combat.dealDamage(r.p, e, { amount: 1, type: 'true' });
    for (let i = 0; i < 30; i++) {
      r.game.run(2);
      expect(pet.combat!.targetId).toBeNull();
    }
  });

  it('is no prey while it minds its own business', () => {
    const r = setup();
    const { pet } = tame(r, HARE);
    r.game.pets.order(r.p, 'stay');
    r.game.combat.applyStatus(r.p, r.p, 'stealth', { duration: 20 });
    const hunter = r.spawn(HOUND, pet.pos.x + 6, pet.pos.z);
    for (let i = 0; i < 40; i++) {
      r.game.run(6);
      expect(hunter.ai!.targetId).not.toBe(pet.id);
    }
  });

  it('cycles orders with the pet button', () => {
    const r = setup();
    const { pet, record } = tame(r, FOX);
    press(r, 'pet');
    expect(r.game.pets.currentOrder(r.p)).toBe('stay');
    expect(r.toasts.at(-1)).toContain(record.name);
    const post = { ...pet.pos };
    walk(r, 1, 0, 3);
    expect(Math.hypot(pet.pos.x - post.x, pet.pos.z - post.z)).toBeLessThan(1.5);
    // Nothing to attack: back to following.
    press(r, 'pet');
    expect(r.game.pets.currentOrder(r.p)).toBe('follow');
    press(r, 'pet');
    const prey = r.spawn(GRAZER, r.p.pos.x, r.p.pos.z - 6);
    r.p.combat!.targetId = prey.id;
    press(r, 'pet');
    expect(r.game.pets.currentOrder(r.p)).toBe('attack');
    r.game.run(8);
    expect(pet.combat!.targetId).toBe(prey.id);
    r.game.combat.kill(prey, null);
    r.game.run(10);
    expect(r.game.pets.currentOrder(r.p)).toBe('follow');
  });

  it('sends the pet at the creature under the crosshair', () => {
    const r = setup();
    tame(r, FOX);
    const prey = r.spawn(GRAZER, 0.5, -9.5);
    r.spawn(GRAZER, 8.5, -9.5);
    const input = r.game.input;
    input.aimOrigin = { x: r.p.pos.x, y: r.p.pos.y + 1.6, z: r.p.pos.z };
    const d = { x: prey.pos.x - input.aimOrigin.x, y: prey.pos.y + 0.6 - input.aimOrigin.y, z: prey.pos.z - input.aimOrigin.z };
    const len = Math.hypot(d.x, d.y, d.z);
    input.aimDir = { x: d.x / len, y: d.y / len, z: d.z / len };
    press(r, 'pet');
    press(r, 'pet');
    r.game.run(8);
    expect(r.game.pets.active(r.p)!.combat!.targetId).toBe(prey.id);
  });

  it('holding the pet button opens the window instead', () => {
    const r = setup();
    tame(r, FOX);
    const panels: string[] = [];
    r.game.events.on('ui:open', (e) => panels.push(e.panel));
    r.game.input.pressed.pet = r.game.input.held.pet = true;
    r.game.run(40);
    r.game.input.held.pet = false;
    r.game.run(2);
    expect(panels).toEqual(['companions']);
    expect(r.game.pets.currentOrder(r.p)).toBe('follow');
  });
});

describe('roles', () => {
  it('fighters go for hostile creatures by themselves', () => {
    const r = setup();
    const { pet } = tame(r, FOX);
    r.game.combat.applyStatus(r.p, r.p, 'stealth', { duration: 20 });
    const foe = r.spawn(HOUND, pet.pos.x + 5, pet.pos.z);
    r.game.run(30);
    expect(pet.combat!.targetId).toBe(foe.id);
  });

  it('guardians draw attackers off the player and are the toughest', () => {
    const r = setup();
    const { pet } = tame(r, SHELL);
    const foe = r.spawn(HOUND, r.p.pos.x + 4, r.p.pos.z);
    r.p.combat!.iframes = 999;
    foe.ai!.targetId = r.p.id;
    foe.ai!.state = 'approach';
    r.game.run(seconds(3));
    expect(foe.ai!.targetId).toBe(pet.id);
    for (const l of [1, 10, 40]) expect(petStats(creatures.find(SHELL)!, l).maxHp).toBeGreaterThan(petStats(creatures.find(HARE)!, l).maxHp);
  });

  it('healers mend the owner and keep out of fights', () => {
    const r = setup();
    const { pet } = tame(r, HEALER);
    const max = getStat(r.p, 'maxHp');
    r.p.vitals!.hp = max * 0.4;
    r.p.vitals!.hpDelay = 999;
    const heals: number[] = [];
    r.game.events.on('combat:heal', (ev) => ev.source === pet && ev.target === r.p && heals.push(ev.amount));
    r.p.combat!.iframes = 999;
    const foe = r.spawn(HOUND, 0.5, -4.5);
    foe.ai!.targetId = r.p.id;
    foe.ai!.state = 'approach';
    let fought = false;
    for (let i = 0; i < seconds(PET.healInterval * 2 + 1); i++) {
      r.game.tick();
      fought ||= pet.combat!.targetId !== null;
    }
    expect(heals.length).toBe(2);
    expect(heals[0]).toBeGreaterThanOrEqual(max * PET.healShare - 1);
    expect(fought).toBe(false);
  });

  it('gatherers bring drops to the owner', () => {
    const r = setup();
    tame(r, HARE);
    const had = r.game.items.count(r.p, 'bone');
    r.game.items.spawnDrop({ x: 7.5, y: FLOOR, z: 0.5 }, { key: 'bone', count: 3 });
    r.game.run(seconds(7));
    expect(r.game.items.count(r.p, 'bone')).toBe(had + 3);
  });
});

describe('growth and setbacks', () => {
  function setLevel(r: Rig, level: number): void {
    while (r.p.player!.level < level) r.game.progression.addXp(r.p, r.game.progression.xpToNext(r.p.player!.level) - r.p.player!.xp, 'test');
  }

  it('is a help at every level and never outgrows the player', () => {
    for (const def of creatures.all()) {
      if (!def.tame) continue;
      for (const level of [1, 5, 20, 60]) {
        const s = petStats(def, level);
        expect(s.maxHp).toBeLessThan(expectedPlayerHp(level));
        expect(s.power).toBeLessThan(expectedPlayerPower(level));
        expect(s.maxHp).toBeGreaterThan(expectedPlayerHp(level) * 0.4);
        expect(s.power).toBeGreaterThan(expectedPlayerPower(level) * 0.3);
      }
    }
  });

  it('earns a share of kill XP and levels up to the owner, no further', () => {
    const r = setup();
    const { pet, record } = tame(r, FOX);
    const kill = (level: number): void => {
      const foe = r.spawn(HOUND, 10.5, 10.5, level);
      r.game.combat.kill(foe, r.p);
    };
    setLevel(r, 4);
    // Everyone's first levels: the pet starts at 1 with nothing.
    expect(record.level).toBe(1);
    const levels: number[] = [];
    r.game.events.on('pet:levelUp', (ev) => levels.push(ev.record.level));
    kill(4);
    expect(record.xp).toBeGreaterThan(0);
    const hp = getStat(pet, 'maxHp');
    for (let i = 0; i < 60 && record.level < 4; i++) {
      r.p.player!.xp = 0;
      kill(4);
    }
    expect(levels).toEqual([2, 3, 4]);
    expect(pet.creature!.level).toBe(4);
    expect(getStat(pet, 'maxHp')).toBeGreaterThan(hp);
    expect(r.p.player!.level).toBe(4);
    for (let i = 0; i < 70; i++) {
      r.p.player!.xp = 0;
      kill(4);
    }
    // At the owner's level the surplus waits, one level's worth at most.
    expect(record.level).toBe(4);
    expect(record.xp).toBe(xpToNext(4));
    setLevel(r, 5);
    expect(record.level).toBe(5);
  });

  it('is downed at zero health, recovers after a while and comes back by itself', () => {
    const r = setup();
    const { pet, record } = tame(r, FOX);
    let downed = 0;
    r.game.events.on('pet:downed', () => downed++);
    r.game.combat.dealDamage(null, pet, { amount: 1e6, type: 'true' });
    r.game.run(2);
    expect(downed).toBe(1);
    expect(r.game.entities.get(pet.id)).toBeUndefined();
    expect(r.game.pets.active(r.p)).toBeNull();
    expect(r.game.pets.pets(r.p)).toHaveLength(1);
    expect(record.recover).toBeCloseTo(PET.recover, 0);
    expect(r.game.pets.call(r.p, record.petId)).toBe(false);
    r.game.run(seconds(PET.recover + 1));
    expect(record.recover).toBe(0);
    expect(r.game.pets.active(r.p)?.id).toBe(record.entityId);
  });

  it('recovers at once when the owner rests', () => {
    const r = setup();
    const { pet, record } = tame(r, FOX);
    r.game.combat.kill(pet, null);
    r.game.events.emit('build:slept', { player: r.p });
    expect(record.recover).toBe(0);
    r.game.run(40);
    expect(r.game.pets.active(r.p)).not.toBeNull();
  });
});

describe('the roost', () => {
  it('calls and dismisses: the entity comes and goes, the record stays', () => {
    const r = setup();
    const { pet, record } = tame(r, FOX);
    pet.vitals!.hp = getStat(pet, 'maxHp') * 0.5;
    r.game.pets.dismiss(r.p);
    r.game.run(1);
    expect(r.game.entities.get(pet.id)).toBeUndefined();
    expect(record.entityId).toBeNull();
    expect(r.p.player!.activePetId).toBeNull();
    r.game.run(120);
    expect(r.game.pets.active(r.p)).toBeNull();
    expect(r.game.pets.call(r.p, record.petId)).toBe(true);
    const back = r.game.pets.active(r.p)!;
    expect(back.creature!.ownerId).toBe(r.p.id);
    expect(back.vitals!.hp / getStat(back, 'maxHp')).toBeCloseTo(0.5, 1);
    expect(flat(back, r.p)).toBeLessThan(5);
    expect(r.game.pets.call(r.p, 'nobody')).toBe(false);
  });

  it('keeps one pet out at a time', () => {
    const r = setup();
    const a = tame(r, FOX);
    const b = tame(r, HARE);
    expect(a.record.entityId).toBeNull();
    expect(r.game.pets.call(r.p, a.record.petId)).toBe(true);
    r.game.run(1);
    expect(b.record.entityId).toBeNull();
    expect(r.game.entities.ofKind('creature').filter((e) => e.creature!.ownerId === r.p.id)).toHaveLength(1);
  });

  it('renames and releases', () => {
    const r = setup();
    const { pet, record } = tame(r, FOX);
    r.game.pets.rename(r.p, record.petId, '  Sir <b>Nib  ');
    expect(record.name).toBe('Sir bNib');
    expect(pet.creature!.petName).toBe('Sir bNib');
    r.game.pets.rename(r.p, record.petId, '   ');
    expect(record.name).toBe('Sir bNib');
    expect(r.game.pets.release(r.p, record.petId)).toBe(true);
    expect(r.game.pets.pets(r.p)).toHaveLength(0);
    expect(r.game.pets.active(r.p)).toBeNull();
  });

  it('opens from a roost block and from the stablemaster', () => {
    const r = setup();
    const panels: string[] = [];
    r.game.events.on('ui:open', (e) => panels.push(e.panel));
    r.game.events.emit('interact', { player: r.p, focus: { type: 'block', kind: 'stable', prompt: '' } });
    expect(panels).toEqual(['companions']);

    // A second system on the same game, whose townsfolk API records the provider it registers.
    const game = r.game;
    let provider: DialogProvider | null = null;
    game.npcs.addDialogProvider = (p) => ((provider = p), () => {});
    game.addSystem = (s) => s;
    createPetSystem(game).init!();
    const npc = (role: string): Entity => ({ npc: { role, poiId: null, npcId: 'n', dialog: '', shop: null } }) as unknown as Entity;
    const options = (role: string): DialogOption[] => provider!(npc(role), r.p);
    expect(options('smith')).toEqual([]);
    options('stablemaster')[0]!.run();
    expect(panels.length).toBeGreaterThan(1);
  });
});

describe('riding', () => {
  function mounted(key = STAG): Rig & { pet: Entity } {
    const r = setup();
    const { pet } = tame(r, key);
    r.game.progression.grantUnlock(r.p, 'mount', 1);
    r.game.physics.teleport(r.p, { x: 0.5, y: FLOOR, z: 18.5 });
    r.game.run(10);
    r.p.yaw = 0;
    press(r, 'mount');
    expect(r.game.pets.isMounted(r.p)).toBe(true);
    return { ...r, pet };
  }

  it('needs the unlock and an animal that can carry a rider, and says so', () => {
    const r = setup();
    expect(r.game.pets.toggleMount(r.p)).toBe(false);
    expect(r.toasts.at(-1)).toContain('learned to ride');
    r.game.progression.grantUnlock(r.p, 'mount', 1);
    r.game.pets.toggleMount(r.p);
    expect(r.toasts.at(-1)).toContain('No companion');
    tame(r, HARE);
    expect(r.game.pets.toggleMount(r.p)).toBe(false);
    expect(r.toasts.at(-1)).toContain('cannot carry');
    tame(r, STAG);
    expect(r.game.pets.toggleMount(r.p)).toBe(true);
    expect(r.p.body!.mode).toBe('mounted');
  });

  it('outruns a sprinting player on every mount without tiring, with the rider on its back', () => {
    for (const def of creatures.all()) if (def.tame?.mountable) expect(rideSpeed(def)).toBeGreaterThan(RIDE.sprint * 1.1);
    for (const key of [STAG, SLOW]) {
      const r = mounted(key);
      const def = creatures.find(key)!;
      const stamina = r.p.vitals!.stamina;
      let top = 0;
      walk(r, 0, 1, 2, true, () => {
        top = Math.max(top, Math.hypot(r.pet.vel.x, r.pet.vel.z));
        expect(r.p.pos.x).toBeCloseTo(r.pet.pos.x, 5);
        expect(r.p.pos.z).toBeCloseTo(r.pet.pos.z, 5);
        expect(r.p.pos.y - r.pet.pos.y).toBeCloseTo(seatHeight(def), 5);
      });
      expect(top).toBeGreaterThan(RIDE.sprint * 1.1);
      expect(top).toBeCloseTo(rideSpeed(def), 0);
      expect(r.p.vitals!.stamina).toBeGreaterThanOrEqual(stamina);
      expect(r.p.visual!.locomotion).toBe('mounted');
      // The mount's own AI has no say.
      expect(r.pet.ai).toBeUndefined();
    }
  });

  it('jumps higher than on foot', () => {
    const r = mounted();
    let high = 0;
    r.game.input.held.jump = true;
    press(r, 'jump');
    for (let i = 0; i < 60; i++) {
      r.game.tick();
      high = Math.max(high, r.pet.pos.y - FLOOR);
    }
    expect(high).toBeGreaterThan(2.8);
  });

  it('dismounts beside the animal on the button', () => {
    const r = mounted();
    const events: boolean[] = [];
    r.game.events.on('pet:mounted', (e) => events.push(e.mounted));
    press(r, 'mount');
    r.game.run(5);
    expect(events).toEqual([false]);
    expect(r.p.body!.mode).toBe('walk');
    expect(r.p.body!.noClip).toBe(false);
    expect(r.game.physics.isBoxFree(r.p.pos, r.p.body!.radius, r.p.body!.height)).toBe(true);
    expect(r.p.pos.y).toBeCloseTo(FLOOR, 1);
    expect(flat(r.p, r.pet)).toBeGreaterThan(0.6);
    expect(r.pet.body!.jumpSpeed).toBeLessThan(RIDE.jumpSpeed);
  });

  it('dismounts to attack, when hit hard and in deep water', () => {
    const a = mounted();
    press(a, 'attack');
    expect(a.game.pets.isMounted(a.p)).toBe(false);

    const b = mounted();
    b.p.combat!.iframes = 0;
    const foe = b.spawn(HOUND, 12.5, 12.5);
    b.game.combat.dealDamage(foe, b.p, { amount: 1, type: 'true', canCrit: false });
    expect(b.game.pets.isMounted(b.p)).toBe(true);
    b.game.combat.dealDamage(foe, b.p, { amount: getStat(b.p, 'maxHp') * 0.2, type: 'true', canCrit: false });
    expect(b.game.pets.isMounted(b.p)).toBe(false);

    const c = mounted();
    fill(c.game, -ARENA_RADIUS, FLOOR - 6, -ARENA_RADIUS, ARENA_RADIUS, FLOOR - 6, 10, B.STONE);
    fill(c.game, -ARENA_RADIUS, FLOOR - 5, -ARENA_RADIUS, ARENA_RADIUS, FLOOR - 1, 10, B.WATER);
    walk(c, 0, 1, 3, true);
    expect(c.game.pets.isMounted(c.p)).toBe(false);
    expect(c.p.body!.mode).toBe('swim');
  });

  it('opens the glider from the saddle', () => {
    const r = mounted();
    r.game.progression.grantUnlock(r.p, 'glider', 1);
    r.game.physics.teleport(r.p, { x: 0.5, y: FLOOR + 20, z: 0.5 });
    r.game.run(20);
    expect(r.game.pets.isMounted(r.p)).toBe(true);
    r.game.input.held.jump = true;
    press(r, 'jump');
    r.game.run(3);
    expect(r.game.pets.isMounted(r.p)).toBe(false);
    expect(r.p.body!.mode).toBe('glide');
  });

  it('brings the mount along when something else moves the rider', () => {
    const r = mounted();
    r.game.physics.teleport(r.p, { x: -15.5, y: FLOOR, z: -15.5 });
    r.game.run(5);
    expect(r.game.pets.isMounted(r.p)).toBe(true);
    expect(r.pet.pos.x).toBeCloseTo(-15.5, 1);
    expect(r.p.pos.x).toBeCloseTo(-15.5, 1);
  });
});

describe('saving', () => {
  function reload(r: Rig): Rig {
    const data = JSON.parse(JSON.stringify(r.game.save()));
    const game = new Game({ seed: r.game.seed });
    game.load(data);
    game.world.ensureArea(0, 0, ARENA_RADIUS + 1);
    fill(game, -ARENA_RADIUS, FLOOR - 1, -ARENA_RADIUS, ARENA_RADIUS, FLOOR - 1, ARENA_RADIUS, B.STONE);
    fill(game, -ARENA_RADIUS, FLOOR, -ARENA_RADIUS, ARENA_RADIUS, FLOOR + 20, ARENA_RADIUS, B.AIR);
    game.run(40);
    return { ...r, game, p: game.player! };
  }

  it('keeps a pet that is out, with its order, beside the player', () => {
    const r = setup();
    const { record } = tame(r, FOX);
    record.xp = 7;
    r.game.pets.order(r.p, 'stay');
    const next = reload(r);
    const pet = next.game.pets.active(next.p)!;
    const saved = next.game.pets.pets(next.p)[0]!;
    expect(saved).toMatchObject({ petId: record.petId, name: record.name, xp: 7, creatureKey: FOX, entityId: pet.id });
    expect(next.game.entities.ofKind('creature').filter((e) => e.persistent)).toEqual([pet]);
    expect(flat(pet, next.p)).toBeLessThan(6);
    expect(next.game.pets.currentOrder(next.p)).toBe('stay');
    expect(next.p.player!.activePetId).toBe(pet.id);
  });

  it('keeps a stabled pet stabled, and drops half-won trust', () => {
    const r = setup();
    const { record } = tame(r, FOX);
    r.game.pets.dismiss(r.p);
    const wild = r.spawn(GRAZER, 0.5, -2.5);
    r.game.items.giveKey(r.p, foodOf(GRAZER), 1);
    interact(r, wild);
    const next = reload(r);
    expect(next.game.pets.pets(next.p)).toHaveLength(1);
    expect(next.game.pets.active(next.p)).toBeNull();
    expect(next.game.pets.taming(next.p)).toBeNull();
    expect(next.game.pets.call(next.p, record.petId)).toBe(true);
  });

  it('puts a rider back on their feet', () => {
    const r = setup();
    tame(r, STAG);
    r.game.progression.grantUnlock(r.p, 'mount', 1);
    r.game.pets.toggleMount(r.p);
    r.game.run(5);
    const next = reload(r);
    expect(next.game.pets.isMounted(next.p)).toBe(false);
    expect(next.p.body).toMatchObject({ mode: 'walk', noClip: false, gravityScale: 1, onGround: true });
    expect(next.game.pets.active(next.p)).not.toBeNull();
  });
});
