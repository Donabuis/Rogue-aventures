import { describe, expect, it } from 'vitest';
import type { Entity } from '../../core/entity';
import { abilities } from '../../content';
import { B } from '../../content/blocks';
import { FLOOR, fill } from '../physics/test-world';
import { AI_TUNING } from './ai';
import { type Rig, createRig, distXZ } from './test-rig';

const hpOf = (e: Entity): number => e.vitals?.hp ?? 0;
const maxHpOf = (e: Entity): number => e.stats?.final.maxHp ?? 0;
const hit = (rig: Rig, target: Entity, amount = 3): void => {
  rig.game.combat.dealDamage(rig.player, target, { amount, type: 'physical' });
};
const moveTo = (rig: Rig, e: Entity, x: number, z: number, y = FLOOR): void => rig.game.physics.teleport(e, { x, y, z });
const callsOf = (rig: Rig, e: Entity, key?: string): Rig['calls'] => rig.calls.filter((c) => c.user === e && (!key || c.key === key));

/** A stone basin of water in the middle of the arena, its surface level with the floor. */
function pool(rig: Rig): void {
  fill(rig.game, -11, FLOOR - 9, -11, 11, FLOOR - 1, 11, B.STONE);
  fill(rig.game, -10, FLOOR - 8, -10, 10, FLOOR - 1, 10, B.WATER);
}

describe('target acquisition', () => {
  it('aggressive creatures attack on sight; a wall hides the player from them', () => {
    const rig = createRig();
    const seen = rig.spawn('hedgeprowler', 9.5, 0.5);
    rig.step(1);
    expect(seen.ai?.targetId).toBe(rig.player.id);
    expect(seen.combat?.targetId).toBe(rig.player.id);

    const walled = createRig();
    fill(walled.game, 4, FLOOR, -24, 4, FLOOR + 4, 24, B.STONE);
    const blind = walled.spawn('hedgeprowler', 9.5, 0.5);
    walled.step(3);
    expect(blind.ai?.targetId).toBeNull();
  });

  it('ignores players beyond the aggro range and stealthed players', () => {
    const rig = createRig();
    const far = rig.spawn('hedgeprowler', 20.5, 0.5);
    far.ai!.data.wait = 99;
    rig.step(2);
    expect(far.ai?.targetId).toBeNull();

    const sneaky = createRig();
    sneaky.stealthed.add(sneaky.player.id);
    const dog = sneaky.spawn('hedgeprowler', 8.5, 0.5);
    sneaky.step(2);
    expect(dog.ai?.targetId).toBeNull();
    sneaky.stealthed.clear();
    sneaky.step(1);
    expect(dog.ai?.targetId).toBe(sneaky.player.id);
    // Vanishing mid-fight makes it lose the trail.
    sneaky.stealthed.add(sneaky.player.id);
    sneaky.step(1);
    expect(dog.ai?.targetId).toBeNull();
    expect(dog.combat?.targetId).toBeNull();
  });

  it('neutral creatures leave the player alone until hit, then retaliate and later forgive', () => {
    const rig = createRig();
    const bear = rig.spawn('honeymaw', 8.5, 0.5);
    bear.ai!.data.wait = 99;
    rig.step(4);
    expect(bear.combat?.team).toBe('neutral');
    expect(bear.ai?.targetId).toBeNull();

    hit(rig, bear);
    expect(bear.combat?.team).toBe('hostile');
    expect(bear.ai?.targetId).toBe(rig.player.id);
    const before = distXZ(bear, rig.player);
    rig.step(1.5);
    expect(distXZ(bear, rig.player)).toBeLessThan(before - 3);
    rig.step(2.5);
    expect(callsOf(rig, bear).length).toBeGreaterThan(0);

    // Out-run its leash: it walks home and is neutral again.
    bear.ai!.leashRange = 5;
    moveTo(rig, rig.player, -20.5, 0.5);
    rig.step(10);
    expect(bear.ai?.targetId).toBeNull();
    expect(bear.combat?.team).toBe('neutral');
    expect(['idle', 'wander']).toContain(bear.ai?.state);
  });

  it('neutral creatures turn on a player who lingers right next to them', () => {
    const rig = createRig();
    const fox = rig.spawn('russetslink', 2, 0.5);
    fox.ai!.data.wait = 99;
    rig.step(1);
    expect(fox.combat?.team).toBe('neutral');
    rig.step(AI_TUNING.lingerTime + 1.5);
    expect(fox.combat?.team).toBe('hostile');
    expect(fox.ai?.targetId).toBe(rig.player.id);

    const polite = createRig();
    const other = polite.spawn('russetslink', 7.5, 0.5);
    other.ai!.data.wait = 99;
    polite.step(6);
    expect(other.combat?.team).toBe('neutral');
  });

  it('calls same-family allies within reach when hit, and nobody else', () => {
    const rig = createRig({ at: { x: -18.5, y: FLOOR, z: 0.5 } });
    const victim = rig.spawn('honeymaw', 0.5, 0.5);
    const friend = rig.spawn('rootsnout', 5.5, 2.5);
    const stranger = rig.spawn('cloverback', 3.5, -3.5);
    const distant = rig.spawn('rootsnout', 0.5, 16.5);
    for (const e of [victim, friend, stranger, distant]) e.ai!.data.wait = 99;
    rig.step(0.5);
    hit(rig, victim);
    expect(victim.ai?.targetId).toBe(rig.player.id);
    expect(friend.ai?.targetId).toBe(rig.player.id);
    expect(friend.combat?.team).toBe('hostile');
    expect(stranger.ai?.targetId).toBeNull();
    expect(stranger.combat?.team).toBe('neutral');
    expect(distant.ai?.targetId).toBeNull();
  });

  it('blames the owner of a projectile', () => {
    const rig = createRig({ at: { x: -12.5, y: FLOOR, z: 0.5 } });
    const bear = rig.spawn('honeymaw', 0.5, 0.5);
    const arrow = rig.game.entities.create('projectile', 'wayfarer_shot1', { x: 0, y: FLOOR + 1, z: 0 }, {
      projectile: {
        ownerId: rig.player.id, team: 'player', ability: 'wayfarer_shot1', damage: 5, dtype: 'physical', radius: 0.2, ttl: 1, pierce: 0,
        knockback: 0, hitIds: [], homing: 0, targetId: null,
      },
    });
    rig.game.combat.dealDamage(arrow, bear, { amount: 4, type: 'physical' });
    expect(bear.ai?.targetId).toBe(rig.player.id);
  });
});

describe('combat archetypes', () => {
  it('melee: closes the distance, faces the target and asks for its attack once in range', () => {
    const rig = createRig();
    const scorpion = rig.spawn('sandskitter', 11.5, 0.5);
    const start = distXZ(scorpion, rig.player);
    rig.step(5);
    expect(distXZ(scorpion, rig.player)).toBeLessThan(3.2);
    expect(distXZ(scorpion, rig.player)).toBeLessThan(start - 7);
    const attacks = callsOf(rig, scorpion);
    expect(attacks.length).toBeGreaterThan(0);
    for (const call of attacks) {
      const def = abilities.find(call.key)!;
      expect(call.targetId).toBe(rig.player.id);
      expect(call.gap, call.key).toBeLessThanOrEqual(def.range);
      // Melee swings are aimed flat, straight at the target.
      expect(call.aim.y).toBe(0);
      expect(call.onTarget).toBeGreaterThan(0.99);
    }
    expect(attacks.some((c) => c.key === 'c_claw')).toBe(true);
    expect(scorpion.intent?.faceYaw).not.toBeNull();
    expect(rig.violations).toEqual([]);
  });

  it('never asks for an ability while one is running or while staggered', () => {
    const rig = createRig();
    const scorpion = rig.spawn('sandskitter', 3.5, 0.5);
    rig.step(0.5);
    scorpion.combat!.stagger = 3;
    const before = rig.calls.length;
    rig.step(2.5);
    expect(rig.calls.length - before).toBeLessThanOrEqual(1);
    expect(rig.violations).toEqual([]);
    rig.step(6);
    expect(rig.calls.length).toBeGreaterThan(before + 1);
    expect(rig.violations).toEqual([]);
    // Attacks are spaced by cooldowns and rests, not spammed.
    const times = callsOf(rig, scorpion).map((c) => c.time);
    for (let i = 1; i < times.length; i++) expect((times[i] as number) - (times[i - 1] as number)).toBeGreaterThan(0.6);
  });

  it('ranged: keeps its preferred distance, shoots, and retreats when rushed', () => {
    const rig = createRig();
    const toad = rig.spawn('mirecroak', 12.5, 0.5);
    let nearest = Infinity;
    let farthest = 0;
    rig.step(8, (tick) => {
      if (tick < 180) return;
      nearest = Math.min(nearest, distXZ(toad, rig.player));
      farthest = Math.max(farthest, distXZ(toad, rig.player));
    });
    expect(toad.ai?.targetId).toBe(rig.player.id);
    expect(nearest).toBeGreaterThan(4);
    expect(farthest).toBeLessThan(12.5);
    const shots = callsOf(rig, toad, 'c_spit');
    expect(shots.length).toBeGreaterThanOrEqual(2);
    for (const s of shots) expect(s.gap).toBeGreaterThan(3.5);
    expect(callsOf(rig, toad, 'c_nip')).toEqual([]);

    // Rushed: it breaks away instead of trading blows.
    const before = rig.calls.length;
    moveTo(rig, rig.player, toad.pos.x - 1.6, toad.pos.z);
    let retreated = false;
    rig.step(1.5, () => {
      retreated ||= toad.ai!.state === 'retreat';
    });
    expect(retreated).toBe(true);
    rig.step(1);
    expect(distXZ(toad, rig.player)).toBeGreaterThan(4.5);
    expect(rig.calls.slice(before).filter((c) => c.key === 'c_nip')).toEqual([]);
  });

  it('skirmisher: strikes, then pulls back out of reach', () => {
    const rig = createRig();
    const mantis = rig.spawn('reedblade', 9.5, 0.5);
    let retreats = 0;
    let previous = '';
    let maxAfterHit = 0;
    rig.step(12, () => {
      const state = mantis.ai!.state;
      if (state === 'retreat' && previous !== 'retreat') retreats++;
      previous = state;
      if (rig.calls.length > 0) maxAfterHit = Math.max(maxAfterHit, distXZ(mantis, rig.player));
    });
    expect(callsOf(rig, mantis).length).toBeGreaterThanOrEqual(2);
    expect(retreats).toBeGreaterThanOrEqual(2);
    expect(maxAfterHit).toBeGreaterThan(5);
  });

  it('charger: lines up from a distance, charges along a flat line and is winded afterwards', () => {
    const rig = createRig();
    const boar = rig.spawn('thornhide', 11.5, 0.5);
    const states = new Set<string>();
    let afterCharge = '';
    rig.step(6, () => {
      states.add(boar.ai!.state);
      if (!afterCharge && callsOf(rig, boar, 'c_charge').length > 0) afterCharge = boar.ai!.state;
    });
    const charge = callsOf(rig, boar, 'c_charge')[0];
    expect(charge).toBeDefined();
    expect(charge!.gap).toBeGreaterThanOrEqual(5);
    expect(charge!.state).toBe('lineup');
    expect(charge!.aim.y).toBe(0);
    expect(charge!.aim.x).toBeLessThan(-0.95);
    expect(states.has('lineup')).toBe(true);
    expect(afterCharge).toBe('recover');
  });

  it('caster: stays back, places its area attacks, and repositions afterwards', () => {
    const rig = createRig();
    const shroom = rig.spawn('blightcap', 9.5, 0.5);
    const states = new Set<string>();
    let nearest = Infinity;
    rig.step(10, () => {
      states.add(shroom.ai!.state);
      nearest = Math.min(nearest, distXZ(shroom, rig.player));
    });
    expect(callsOf(rig, shroom, 'c_spore_cloud').length).toBeGreaterThanOrEqual(1);
    expect(states.has('hold')).toBe(true);
    expect(states.has('reposition')).toBe(true);
    expect(nearest).toBeGreaterThan(3);
  });

  it('ambusher: lies dormant and half hidden until the target is close', () => {
    const rig = createRig();
    const spider = rig.spawn('thicketweaver', 9.5, 0.5);
    expect(spider.ai?.state).toBe('dormant');
    rig.step(3);
    expect(spider.ai?.state).toBe('dormant');
    expect(spider.ai?.targetId).toBeNull();
    expect(spider.visual?.opacity).toBe(AI_TUNING.dormantOpacity);
    expect(Math.hypot(spider.pos.x - 9.5, spider.pos.z - 0.5)).toBeLessThan(0.2);

    moveTo(rig, rig.player, 6.5, 0.5);
    rig.step(1);
    expect(spider.ai?.targetId).toBe(rig.player.id);
    expect(spider.visual?.opacity).toBe(1);

    // A dormant ambusher that is shot from afar wakes up too.
    const other = createRig();
    const second = other.spawn('thicketweaver', 12.5, 0.5);
    other.step(1);
    hit(other, second);
    expect(second.ai?.targetId).toBe(other.player.id);
    expect(second.visual?.opacity).toBe(1);
  });

  it('swarm: members surround the target instead of stacking on one side', () => {
    const rig = createRig();
    const pack = [rig.spawn('sunprowler', 9.5, -1), rig.spawn('sunprowler', 9.5, 1), rig.spawn('sunprowler', 11, -1), rig.spawn('sunprowler', 11, 1)];
    rig.step(7);
    const bearings = pack.map((e) => Math.atan2(e.pos.z - rig.player.pos.z, e.pos.x - rig.player.pos.x)).sort((a, b) => a - b);
    let widestGap = 0;
    for (let i = 0; i < bearings.length; i++) {
      const next = i + 1 < bearings.length ? (bearings[i + 1] as number) : (bearings[0] as number) + Math.PI * 2;
      widestGap = Math.max(widestGap, next - (bearings[i] as number));
    }
    // They all came from the east; a stacking pack would leave nearly the whole circle empty.
    expect(widestGap).toBeLessThan(Math.PI * 1.2);
    for (const e of pack) expect(distXZ(e, rig.player)).toBeLessThan(4.5);
    expect(new Set(rig.calls.map((c) => c.user.id)).size).toBeGreaterThanOrEqual(3);
  });

  it('guardian: fights from its post and does not chase far from home', () => {
    const rig = createRig({ at: { x: -6.5, y: FLOOR, z: 0.5 } });
    const golem = rig.spawn('basalthulk', 4.5, 0.5);
    rig.step(2);
    expect(golem.ai?.targetId).toBe(rig.player.id);
    moveTo(rig, rig.player, -20.5, 0.5);
    let farthest = 0;
    rig.step(8, () => {
      farthest = Math.max(farthest, Math.hypot(golem.pos.x - 4.5, golem.pos.z - 0.5));
    });
    expect(farthest).toBeLessThanOrEqual(AI_TUNING.guardRadius + 1);
    // Its long-range area attack still reaches from there when the target is in range.
    moveTo(rig, rig.player, -5.5, 0.5);
    rig.step(6);
    expect(callsOf(rig, golem).some((c) => abilities.find(c.key)?.tags?.includes('area'))).toBe(true);
  });

  it('flyer: circles above its target and swoops down to strike', () => {
    const rig = createRig();
    const hawk = rig.spawn('galecrest', 9.5, 0.5, { y: FLOOR + 7 });
    const states = new Set<string>();
    let orbitHeight = 0;
    let orbitTicks = 0;
    let lowest = Infinity;
    rig.step(14, () => {
      const state = hawk.ai!.state;
      states.add(state);
      if (state === 'orbit' && hawk.ai!.timer > 1) {
        orbitHeight += hawk.pos.y - rig.player.pos.y;
        orbitTicks++;
      }
      lowest = Math.min(lowest, hawk.pos.y - FLOOR);
    });
    expect(hawk.body?.mode).toBe('fly');
    expect(states.has('orbit')).toBe(true);
    expect(states.has('swoop')).toBe(true);
    expect(orbitTicks).toBeGreaterThan(0);
    expect(orbitHeight / orbitTicks).toBeGreaterThan(2);
    expect(lowest).toBeLessThan(2.5);
    expect(callsOf(rig, hawk).length).toBeGreaterThanOrEqual(1);
  });

  it('swimmer: stays in the water and only hunts what is in the water', () => {
    const rig = createRig({ at: { x: 14.5, y: FLOOR, z: 0.5 } });
    pool(rig);
    const fish = rig.spawn('lanternfin', 0.5, 0.5, { y: FLOOR - 4 });
    const eel = rig.spawn('stingribbon', 7.5, 0.5, { y: FLOOR - 3 });
    const inWater = (e: Entity): boolean => rig.game.world.isLiquid(Math.floor(e.pos.x), Math.floor(e.pos.y + e.body!.height * 0.5), Math.floor(e.pos.z));
    let dry = 0;
    let travelled = 0;
    let lastX = fish.pos.x;
    let lastZ = fish.pos.z;
    rig.step(15, () => {
      if (!inWater(fish) || !inWater(eel)) dry++;
      travelled += Math.hypot(fish.pos.x - lastX, fish.pos.z - lastZ);
      lastX = fish.pos.x;
      lastZ = fish.pos.z;
    });
    expect(dry).toBe(0);
    expect(travelled).toBeGreaterThan(3);
    expect(fish.body?.mode).toBe('swim');
    // The player stands on the bank well inside the eel's aggro range.
    expect(Math.hypot(eel.pos.x - rig.player.pos.x, eel.pos.z - rig.player.pos.z)).toBeLessThan(eel.ai!.aggroRange + 8);
    expect(eel.ai?.targetId).toBeNull();

    moveTo(rig, rig.player, eel.pos.x - 4, eel.pos.z, FLOOR - 3);
    rig.step(2, () => {
      if (!inWater(eel)) dry++;
    });
    expect(eel.ai?.targetId).toBe(rig.player.id);
    expect(dry).toBe(0);
  });

  it('swimmer: a stranded fish drops to the ground and flops back into the water', () => {
    const rig = createRig({ at: { x: -20.5, y: FLOOR, z: -20.5 } });
    pool(rig);
    const fish = rig.spawn('reefreaver', 0.5, 0.5, { y: FLOOR - 4 });
    rig.step(1);
    expect(fish.body?.gravityScale).toBe(0);
    moveTo(rig, fish, 14.5, 0.5, FLOOR + 3);
    let landed = false;
    let heavy = false;
    let returning = false;
    rig.step(8, () => {
      landed ||= fish.pos.x > 12 && fish.body!.onGround && Math.abs(fish.pos.y - FLOOR) < 0.05;
      heavy ||= fish.body!.gravityScale === 1;
      returning ||= fish.ai!.state === 'return';
    });
    expect(heavy).toBe(true);
    expect(landed).toBe(true);
    expect(returning).toBe(true);
    expect(rig.game.world.isLiquid(Math.floor(fish.pos.x), Math.floor(fish.pos.y + fish.body!.height * 0.5), Math.floor(fish.pos.z))).toBe(true);
    expect(fish.body?.gravityScale).toBe(0);
    expect(fish.body?.mode).toBe('swim');
  });
});

describe('wildlife', () => {
  it('idles and wanders near home with pauses', () => {
    const rig = createRig({ at: { x: -20.5, y: FLOOR, z: -20.5 } });
    const sheep = rig.spawn('cloudfleece', 6.5, 6.5);
    const states = new Set<string>();
    let farthest = 0;
    let still = 0;
    rig.step(40, () => {
      states.add(sheep.ai!.state);
      farthest = Math.max(farthest, Math.hypot(sheep.pos.x - 6.5, sheep.pos.z - 6.5));
      if (Math.hypot(sheep.vel.x, sheep.vel.z) < 0.05) still++;
    });
    expect(states).toEqual(new Set(['idle', 'wander']));
    expect(farthest).toBeGreaterThan(1.5);
    expect(farthest).toBeLessThanOrEqual(AI_TUNING.wanderRadius + 1.5);
    expect(still).toBeGreaterThan(300);
    expect(sheep.pos.y).toBeCloseTo(FLOOR, 1);
  });

  it('passive creatures flee when hit, and their kin bolt with them', () => {
    const rig = createRig({ at: { x: -12.5, y: FLOOR, z: 0.5 } });
    const sheep = rig.spawn('cloudfleece', -7.5, 0.5);
    const kin = rig.spawn('cloudfleece', -5.5, 3.5);
    rig.step(1);
    expect(sheep.ai?.state).not.toBe('flee');
    const before = distXZ(sheep, rig.player);
    const kinBefore = distXZ(kin, rig.player);
    hit(rig, sheep);
    expect(sheep.ai?.state).toBe('flee');
    expect(kin.ai?.state).toBe('flee');
    expect(sheep.ai?.targetId).toBeNull();
    rig.step(2.5);
    expect(distXZ(sheep, rig.player)).toBeGreaterThan(before + 6);
    expect(distXZ(kin, rig.player)).toBeGreaterThan(kinBefore + 5);
    expect(rig.calls).toEqual([]);
    // Once it is far enough away it settles down where it stopped.
    rig.step(12);
    expect(['idle', 'wander']).toContain(sheep.ai?.state);
    expect(Math.hypot(sheep.ai!.home.x - sheep.pos.x, sheep.ai!.home.z - sheep.pos.z)).toBeLessThan(AI_TUNING.wanderRadius + 2);
    expect(sheep.combat?.team).toBe('neutral');
  });

  it('skittish creatures bolt as soon as the player comes near', () => {
    const rig = createRig({ at: { x: -18.5, y: FLOOR, z: 0.5 } });
    const hare = rig.spawn('dapplehare', 0.5, 0.5);
    hare.ai!.data.wait = 99;
    rig.step(2);
    expect(hare.ai?.state).toBe('idle');
    moveTo(rig, rig.player, -5.5, 0.5);
    rig.step(0.6);
    expect(hare.ai?.state).toBe('flee');
    rig.step(2);
    expect(distXZ(hare, rig.player)).toBeGreaterThan(14);
  });
});

describe('leash', () => {
  it('drops a target that drags it too far, walks home regenerating, and ignores that target for a while', () => {
    const rig = createRig({ at: { x: -6.5, y: FLOOR, z: 0.5 } });
    const dog = rig.spawn('hedgeprowler', -15.5, 0.5);
    dog.ai!.leashRange = 12;
    rig.step(1);
    expect(dog.ai?.targetId).toBe(rig.player.id);
    dog.vitals!.hp = maxHpOf(dog) * 0.3;
    dog.vitals!.hpDelay = 999;
    moveTo(rig, rig.player, 14.5, 0.5);

    let returning = false;
    let farthest = 0;
    rig.step(4, () => {
      returning ||= dog.ai!.state === 'return';
      farthest = Math.max(farthest, Math.hypot(dog.pos.x + 15.5, dog.pos.z - 0.5));
    });
    expect(returning).toBe(true);
    expect(dog.ai?.targetId).toBeNull();
    expect(farthest).toBeLessThan(12 + 2);

    rig.step(8);
    expect(['idle', 'wander']).toContain(dog.ai?.state);
    expect(Math.hypot(dog.pos.x + 15.5, dog.pos.z - 0.5)).toBeLessThan(AI_TUNING.wanderRadius + 2);
    expect(hpOf(dog)).toBeGreaterThan(maxHpOf(dog) * 0.5);

    // The player walks right back up: the grudge is on hold until the ignore time has passed.
    const ignoredFor = dog.ai!.data.ignoreT as number;
    expect(ignoredFor).toBeGreaterThan(0);
    moveTo(rig, rig.player, dog.pos.x + 6, dog.pos.z);
    rig.step(Math.max(0.2, ignoredFor - 0.5));
    expect(dog.ai?.targetId).toBeNull();
    rig.step(2);
    expect(dog.ai?.targetId).toBe(rig.player.id);
  });
});

describe('obstacles', () => {
  it('does not walk off a cliff after its target, and gives up on what it cannot reach', () => {
    const rig = createRig({ at: { x: 12.5, y: FLOOR, z: 0.5 } });
    fill(rig.game, 4, FLOOR - 14, -24, 8, FLOOR - 1, 24, B.AIR);
    const scorpion = rig.spawn('sandskitter', 0.5, 0.5);
    let lowest = Infinity;
    let farthestEast = -Infinity;
    let chased = false;
    rig.step(AI_TUNING.giveUpTime + 6, () => {
      lowest = Math.min(lowest, scorpion.pos.y);
      farthestEast = Math.max(farthestEast, scorpion.pos.x);
      chased ||= scorpion.ai!.targetId === rig.player.id;
    });
    expect(chased).toBe(true);
    expect(lowest).toBeGreaterThan(FLOOR - 0.5);
    expect(farthestEast).toBeLessThan(4.2);
    expect(scorpion.ai?.targetId).toBeNull();
    expect(scorpion.ai?.data.ignore).toBe(rig.player.id);
  });

  it('does not walk into lava', () => {
    const rig = createRig({ at: { x: 12.5, y: FLOOR, z: 0.5 } });
    fill(rig.game, 4, FLOOR - 1, -24, 8, FLOOR - 1, 24, B.LAVA);
    const scorpion = rig.spawn('sandskitter', 0.5, 0.5);
    const full = hpOf(scorpion);
    let farthestEast = -Infinity;
    rig.step(8, () => {
      farthestEast = Math.max(farthestEast, scorpion.pos.x);
    });
    expect(farthestEast).toBeLessThan(4.2);
    expect(hpOf(scorpion)).toBe(full);
  });

  it('jumps a ledge that is too high to step onto', () => {
    const rig = createRig();
    fill(rig.game, 5, FLOOR, -24, 24, FLOOR + 1, 24, B.STONE);
    moveTo(rig, rig.player, 7.5, 0.5, FLOOR + 2);
    const scorpion = rig.spawn('sandskitter', -2.5, 0.5);
    let jumped = false;
    rig.step(6, () => {
      jumped ||= scorpion.intent!.jump;
    });
    expect(jumped).toBe(true);
    expect(scorpion.pos.y).toBeGreaterThanOrEqual(FLOOR + 2 - 0.01);
    expect(distXZ(scorpion, rig.player)).toBeLessThan(3.5);
  });

  it('walks around a pillar that stands in the way', () => {
    const rig = createRig();
    fill(rig.game, 4, FLOOR, -1, 6, FLOOR + 5, 2, B.STONE);
    const dog = rig.spawn('hedgeprowler', 10.5, 8.5);
    dog.ai!.data.wait = 99;
    rig.step(1);
    expect(dog.ai?.targetId).toBe(rig.player.id);
    // Put the pillar squarely between them.
    moveTo(rig, dog, 10.5, 0.5);
    rig.step(6);
    expect(distXZ(dog, rig.player)).toBeLessThan(3.5);
  });
});

describe('cost and determinism', () => {
  it('thinks less often the farther it is from the player', () => {
    const count = (playerX: number): number => {
      const rig = createRig();
      const sheep = rig.spawn('cloudfleece', 10.5, 0.5);
      sheep.ai!.data.wait = 1e9;
      rig.player.pos.x = playerX;
      const ai = rig.game.getSystem('ai')!;
      let thinks = 0;
      let last = sheep.ai!.timer;
      for (let i = 0; i < 96; i++) {
        ai.update(1 / 60);
        rig.game.time.tick++;
        if (sheep.ai!.timer !== last) thinks++;
        last = sheep.ai!.timer;
      }
      return thinks;
    };
    expect(count(0.5)).toBe(96 / AI_TUNING.thinkNear);
    expect(count(-35)).toBe(96 / AI_TUNING.thinkMid);
    expect(count(-90)).toBe(96 / AI_TUNING.thinkFar);
  });

  it('keeps all behaviour state on the entity as plain JSON', () => {
    const rig = createRig();
    const all = [rig.spawn('hedgeprowler', 9.5, 0.5), rig.spawn('mirecroak', -9.5, 3.5), rig.spawn('cloudfleece', 0.5, 12.5), rig.spawn('thornhide', 0.5, -12.5)];
    rig.step(4);
    for (const e of all) {
      expect(JSON.parse(JSON.stringify(e.ai))).toEqual(e.ai);
      expect(JSON.parse(JSON.stringify(e.creature))).toEqual(e.creature);
      for (const v of Object.values(e.ai!.data)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('is deterministic for a fixed seed', () => {
    const run = (seed: number): string => {
      const rig = createRig({ seed });
      const all = [
        rig.spawn('hedgeprowler', 9.5, 0.5), rig.spawn('mirecroak', -9.5, 3.5), rig.spawn('cloudfleece', 0.5, 12.5),
        rig.spawn('reedblade', 0.5, -10.5), rig.spawn('galecrest', -6.5, -8.5, { y: FLOOR + 6 }),
      ];
      rig.step(3);
      hit(rig, all[2] as Entity);
      rig.step(5);
      return JSON.stringify([all.map((e) => [e.pos, e.yaw, e.ai?.state, e.ai?.targetId]), rig.calls.map((c) => [c.user.id, c.key, c.time])]);
    };
    expect(run(21)).toBe(run(21));
    expect(run(21)).not.toBe(run(22));
  });
});
