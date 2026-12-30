import { SEA_LEVEL } from '../../core/constants';
import { type Entity, isAlive } from '../../core/entity';
import type { Game } from '../../core/game';
import { type Vec3, TAU, distXZ, forwardFromYaw, v3assign } from '../../core/math';
import type { System } from '../../core/system';
import { abilities, creatures } from '../../content';
import type { AbilityDef } from '../combat/types';
import type { BodyComponent } from '../physics/types';
import { faceTowards, floorBelow, hold, isFlyer, isSwimmer, steer } from './steer';
import type { AIComponent, CreatureDef } from './types';

/**
 * CREATURE AI. Every creature has an `ai` component holding a small state machine:
 *
 *   idle / wander      out of combat: stand, graze and stroll around `home`
 *   dormant            ambushers lying in wait, half hidden
 *   flee               wildlife bolting from a threat
 *   return             leashed: walk home, regenerating quickly
 *   anything else      a combat state of the creature's archetype (approach, circle, backoff, retreat,
 *                      strafe, lineup, recover, hold, reposition, orbit, swoop, climb)
 *
 * Decisions run at a reduced "think" rate that drops with distance from the player; between thinks
 * the move intent simply persists. Creatures never act while an ability is running or while
 * staggered: combat owns the body for that time.
 */
export const AI_ARCHETYPES = [
  'melee', 'skirmisher', 'charger', 'ranged', 'caster', 'ambusher', 'swarm', 'guardian', 'flee', 'flyer', 'swimmer',
] as const;
export type AIArchetype = (typeof AI_ARCHETYPES)[number];

export const AI_TUNING = {
  /** Ticks between thinks: in a fight, then by distance from the player. */
  thinkFighting: 4,
  thinkNear: 8,
  thinkMid: 16,
  thinkFar: 32,
  nearRange: 32,
  midRange: 64,
  /** Seconds between looks for a target while out of combat. */
  senseInterval: 0.35,
  /** Pets and other allies of the player are never farther from the player than this. */
  companyRange: 40,
  /** Same-family creatures this close to a victim join in (or bolt with it). */
  callRadius: 10,
  /** A neutral creature turns on a player who stays this close for this long. */
  lingerRange: 3.2,
  lingerTime: 2.5,
  /** Ambushers ignore anything farther than this until they are hit. */
  ambushRange: 4.5,
  dormantOpacity: 0.45,
  /** Fraction of maximum health regained per second while walking home. */
  returnRegen: 0.15,
  /** Seconds without sight of, or a way to, the target before giving up on it. */
  giveUpTime: 7,
  /** Seconds a target that was given up on (or that out-ran the leash) is ignored. */
  ignoreTime: 12,
  /** Radius a guardian holds around its home. */
  guardRadius: 9,
  wanderRadius: 8,
  wanderSpeed: 0.5,
} as const;

const GOLDEN_ANGLE = 2.399963;
const NO_TAGS: readonly string[] = [];

/**
 * A fresh AI component for a creature standing at `home`. `roll` (0..1) varies handedness, flying
 * height and the first pause, so a freshly spawned group does not move in unison.
 */
export function createAIComponent(def: CreatureDef, home: Vec3, roll: number): AIComponent {
  const flying = def.locomotion === 'flying';
  return {
    archetype: def.behavior,
    state: def.behavior === 'ambusher' ? 'dormant' : 'idle',
    timer: 0,
    home: { x: home.x, y: home.y, z: home.z },
    targetId: null,
    aggroRange: def.aggroRange,
    leashRange: def.leashRange,
    goal: null,
    data: {
      /** Seconds until the next attack may start, and seconds left in the current combat state. */
      rest: 0, phase: 0,
      /** Seconds in the current fight. */
      fight: 0,
      /** Preferred turning direction, +1 or -1. */
      side: roll < 0.5 ? 1 : -1,
      /** Steering memory (see steer.ts). */
      stuck: 0, sidestep: 0, lastX: home.x, lastZ: home.z, moving: false, detour: false,
      hops: def.locomotion === 'hopping', swims: def.locomotion === 'swimming',
      /** Seconds to stand before the next stroll. */
      wait: 0.5 + roll * 3,
      sense: roll * AI_TUNING.senseInterval,
      /** Line of sight to the target, the time until it is checked again, whether the last step towards it was blocked, and seconds without a way to it. */
      los: true, losT: 0, blocked: false, lost: 0,
      /** Entity being fled from. */
      threat: null,
      linger: 0,
      /** Target that was given up on, and for how much longer it is ignored. */
      ignore: null, ignoreT: 0,
      /** Seconds a ranged creature stands and fights after failing to get away. */
      cornered: 0,
      /** Height flyers keep above the ground: birds soar, elementals hover. */
      cruise: flying ? (def.behavior === 'flyer' ? 6 + roll * 4 : 1 + roll * 0.6) : 0,
    },
  };
}

export function createAISystem(game: Game): System {
  const world = game.world;
  const rng = game.rng;
  const nearby: Entity[] = [];
  const eye: Vec3 = { x: 0, y: 0, z: 0 };
  const mark: Vec3 = { x: 0, y: 0, z: 0 };
  const prefRange = new Map<string, number>();
  let offDamage: (() => void) | null = null;

  // The creature being thought about and its relation to its target. Shared by the helpers below
  // so a think allocates nothing.
  let me!: Entity;
  let ai!: AIComponent;
  let def!: CreatureDef;
  let body!: BodyComponent;
  let data!: AIComponent['data'];
  let dt = 0;
  let target!: Entity;
  /** Unit direction to the target on the XZ plane, centre distance, surface-to-surface gap, centre height difference. */
  let dirX = 0;
  let dirZ = 0;
  let dist = 0;
  let gap = 0;
  let dy = 0;
  let wantY = 0;
  let blocked = false;

  const num = (k: string): number => data[k] as number;

  function setState(state: string, phase = 0): void {
    ai.state = state;
    ai.timer = 0;
    data.phase = phase;
  }

  // ---------------------------------------------------------------- senses

  function canSee(t: Entity): boolean {
    eye.x = me.pos.x;
    eye.y = me.pos.y + body.eyeHeight;
    eye.z = me.pos.z;
    mark.x = t.pos.x;
    mark.y = t.pos.y + (t.body ? t.body.height * 0.6 : 0.5);
    mark.z = t.pos.z;
    return world.lineOfSight(eye, mark);
  }

  /** Height a flyer keeps when it has nothing better to do: above the ground, or low under a roof. */
  function cruiseY(): number {
    const pos = me.pos;
    if (!isFlyer(body)) return pos.y;
    const cruise = num('cruise');
    const top = world.topSolidY(pos.x, pos.z);
    if (pos.y < top - 1) {
      const floor = floorBelow(world, pos.x, pos.y, pos.z, 10);
      return floor < 0 ? pos.y - 3 : floor + Math.min(cruise, 2.5);
    }
    return Math.max(top + 1, SEA_LEVEL + 1) + cruise;
  }

  function engage(t: Entity): void {
    if (ai.archetype === 'flee') {
      startFlee(t);
      return;
    }
    ai.targetId = t.id;
    if (me.combat) me.combat.targetId = t.id;
    ai.goal = null;
    data.lost = 0;
    data.los = true;
    data.losT = 0;
    data.blocked = false;
    data.fight = 0;
    data.linger = 0;
    if (me.visual && me.visual.opacity < 1) me.visual.opacity = 1;
    const rank = me.creature ? me.creature.rank : 'normal';
    if (rank !== 'normal' || rng.chance(0.4)) game.events.emit('sfx', { name: rank === 'champion' || rank === 'boss' ? 'boss_roar' : 'creature_growl', pos: me.pos });
    const a = ai.archetype;
    setState(a === 'caster' ? 'hold' : a === 'flyer' ? 'orbit' : 'approach', a === 'flyer' ? 1 + rng.next() * 1.5 : 0);
  }

  function startFlee(threat: Entity): void {
    ai.targetId = null;
    if (me.combat) me.combat.targetId = null;
    ai.goal = null;
    data.threat = threat.id;
    setState('flee');
  }

  /** Stop fighting and walk home. `ignore` keeps the creature from picking the same target straight back up. */
  function disengage(ignore: boolean): void {
    if (ignore) {
      data.ignore = ai.targetId;
      data.ignoreT = AI_TUNING.ignoreTime;
    }
    ai.targetId = null;
    if (me.combat) me.combat.targetId = null;
    ai.goal = null;
    setState('return');
  }

  /** Back to rest: provoked wildlife forgives, ambushers settle back into hiding. */
  function calm(): void {
    const c = me.combat;
    if (c && c.team === 'hostile' && def.temperament !== 'aggressive' && me.creature && me.creature.ownerId === null) c.team = 'neutral';
    ai.goal = null;
    data.wait = 1 + rng.next() * 3;
    data.linger = 0;
    setState(ai.archetype === 'ambusher' ? 'dormant' : 'idle');
  }

  /** Look for something to fight or run from. True when the state changed. */
  function sense(): boolean {
    data.sense = num('sense') - dt;
    if (num('sense') > 0) return false;
    data.sense = AI_TUNING.senseInterval;
    const c = me.combat;
    if (!c || !me.creature) return false;
    const wild = me.creature.ownerId === null;
    const player = game.player;

    if (wild && def.temperament === 'skittish') {
      if (player && isAlive(player) && distXZ(me.pos, player.pos) < ai.aggroRange && Math.abs(player.pos.y - me.pos.y) < 6 && !game.combat.hasStatus(player, 'stealth')) {
        startFlee(player);
        return true;
      }
      return false;
    }
    if (wild && def.temperament === 'passive') return false;

    if (c.team === 'neutral') {
      const close = player && isAlive(player) && player.body
        && distXZ(me.pos, player.pos) < AI_TUNING.lingerRange + body.radius + player.body.radius
        && Math.abs(player.pos.y - me.pos.y) < 3 && !game.combat.hasStatus(player, 'stealth');
      if (!close) {
        data.linger = Math.max(0, num('linger') - AI_TUNING.senseInterval);
        return false;
      }
      data.linger = num('linger') + AI_TUNING.senseInterval;
      if (num('linger') < AI_TUNING.lingerTime) return false;
      c.team = 'hostile';
      engage(player);
      return true;
    }

    // Everything a wild creature could fight is the player or stays close to the player.
    if (wild && player && distXZ(me.pos, player.pos) > ai.aggroRange + AI_TUNING.companyRange) return false;
    const dormant = ai.state === 'dormant';
    const found = game.combat.findTargets(me, dormant ? Math.min(ai.aggroRange, AI_TUNING.ambushRange) : ai.aggroRange);
    for (let i = 0; i < found.length; i++) {
      const t = found[i] as Entity;
      if (t.id === data.ignore && num('ignoreT') > 0) continue;
      if (game.combat.hasStatus(t, 'stealth')) continue;
      if (isSwimmer(ai) && !(t.body && t.body.inWater)) continue;
      if (dormant || canSee(t)) {
        engage(t);
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- out of combat

  function toIdle(): void {
    ai.goal = null;
    const a = ai.archetype;
    data.wait = a === 'flyer' ? rng.next() * 0.6 : a === 'swimmer' ? 0.3 + rng.next() * 1.2 : 1.5 + rng.next() * 3.5;
    setState('idle');
    // Grazing animals lower their heads between strolls.
    if (a === 'flee' && me.visual && !me.visual.action && body.onGround && rng.chance(0.5)) {
      me.visual.action = { name: 'eat', t: 0, duration: 1.6 };
    }
  }

  function idle(): void {
    hold(world, me, ai, cruiseY());
    if (me.intent) me.intent.faceYaw = null;
    if (sense()) return;
    const home = ai.home;
    const away = distXZ(me.pos, home);
    if (away > AI_TUNING.wanderRadius * 2.5) {
      setState('return');
      return;
    }
    if (ai.timer < num('wait')) return;
    if (ai.archetype === 'guardian' && away < 2.5) {
      ai.timer = 0;
      return;
    }
    const radius = ai.archetype === 'guardian' ? 0 : ai.archetype === 'flyer' ? AI_TUNING.wanderRadius * 1.6 : AI_TUNING.wanderRadius;
    const angle = rng.next() * TAU;
    const r = Math.sqrt(rng.next()) * radius;
    const gx = home.x + Math.cos(angle) * r;
    const gz = home.z + Math.sin(angle) * r;
    let gy = me.pos.y;
    if (isSwimmer(ai)) {
      gy = home.y + (rng.next() - 0.5) * 3;
      if (!world.isLiquid(Math.floor(gx), Math.floor(gy + body.height * 0.5), Math.floor(gz))) {
        ai.timer = 0;
        data.wait = 0.5;
        return;
      }
    }
    ai.goal = { x: gx, y: gy, z: gz };
    setState('wander');
  }

  function wander(): void {
    const g = ai.goal;
    if (!g || sense()) {
      if (!g) toIdle();
      return;
    }
    const dx = g.x - me.pos.x;
    const dz = g.z - me.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.9 || ai.timer > 8) {
      toIdle();
      return;
    }
    const mag = ai.archetype === 'flyer' || isSwimmer(ai) ? 0.8 : AI_TUNING.wanderSpeed;
    if (me.intent) me.intent.faceYaw = null;
    if (!steer(world, me, ai, dx / d, dz / d, mag, false, isSwimmer(ai) ? g.y : cruiseY(), dt)) toIdle();
  }

  function dormant(): void {
    hold(world, me, ai, cruiseY());
    if (me.visual && me.visual.opacity !== AI_TUNING.dormantOpacity) me.visual.opacity = AI_TUNING.dormantOpacity;
    sense();
  }

  function flee(): void {
    const threat = game.entities.get(data.threat as number | null);
    let d = Infinity;
    let dx: number;
    let dz: number;
    if (threat) {
      dx = me.pos.x - threat.pos.x;
      dz = me.pos.z - threat.pos.z;
      d = Math.hypot(dx, dz);
    } else {
      const f = forwardFromYaw(me.yaw);
      dx = f.x;
      dz = f.z;
    }
    if (ai.timer > 3 && (!threat || d > ai.aggroRange * 2.2 + 4 || ai.timer > 12)) {
      v3assign(ai.home, me.pos);
      toIdle();
      return;
    }
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) {
      dx = 1;
      dz = 0;
    } else {
      dx /= len;
      dz /= len;
    }
    // A weaving line is harder to follow than a straight one.
    const weave = Math.sin(ai.timer * 2.3 + me.id) * 0.45;
    const c = Math.cos(weave);
    const s = Math.sin(weave);
    const fx = dx * c - dz * s;
    const fz = dx * s + dz * c;
    const y = isFlyer(body) ? cruiseY() + 3 : me.pos.y;
    if (me.intent) me.intent.faceYaw = null;
    if (!steer(world, me, ai, fx, fz, 1, true, y, dt)) {
      // Cornered against a cliff or a wall: break sideways along it.
      const side = num('side');
      steer(world, me, ai, -dz * side, dx * side, 1, true, y, dt);
    }
  }

  function goHome(): void {
    const home = ai.home;
    const dx = home.x - me.pos.x;
    const dz = home.z - me.pos.z;
    const d = Math.hypot(dx, dz);
    const v = me.vitals;
    const maxHp = me.stats ? (me.stats.final.maxHp ?? 0) : 0;
    if (v && v.hp > 0 && v.hp < maxHp) v.hp = Math.min(maxHp, v.hp + maxHp * AI_TUNING.returnRegen * dt);
    if (d < 2.2 || ai.timer > 12) {
      // A home that cannot be reached is no home: settle where it stands.
      if (d >= 2.2) v3assign(home, me.pos);
      calm();
      return;
    }
    if (me.intent) me.intent.faceYaw = null;
    if (!steer(world, me, ai, dx / d, dz / d, 1, true, isSwimmer(ai) ? home.y : cruiseY(), dt)) ai.timer += dt * 2;
    if (ai.timer > 2.5 && d < ai.leashRange * 0.5) sense();
  }

  // ---------------------------------------------------------------- combat movement

  function toward(mag: number, sprint: boolean): void {
    blocked = !steer(world, me, ai, dirX, dirZ, mag, sprint, wantY, dt);
  }

  function awayFrom(mag: number, sprint: boolean): void {
    blocked = false;
    if (!steer(world, me, ai, -dirX, -dirZ, mag, sprint, wantY, dt)) {
      const side = num('side');
      steer(world, me, ai, -dirZ * side, dirX * side, mag, sprint, wantY, dt);
    }
  }

  /** Circle the target at `radius`, drifting in or out to hold that distance. */
  function circle(mag: number, radius: number, sprint: boolean): void {
    const side = num('side');
    const radial = Math.max(-0.7, Math.min(0.7, (gap - radius) * 0.5));
    let x = -dirZ * side + dirX * radial;
    let z = dirX * side + dirZ * radial;
    const len = Math.hypot(x, z);
    x /= len;
    z /= len;
    if (!steer(world, me, ai, x, z, mag, sprint, wantY, dt)) data.side = -side;
    blocked = false;
  }

  function stand(): void {
    hold(world, me, ai, wantY);
    blocked = false;
  }

  function faceTarget(): void {
    faceTowards(me, target.pos.x, target.pos.z);
  }

  function moveMelee(reach: number): void {
    switch (ai.state) {
      case 'backoff':
        awayFrom(0.6, false);
        faceTarget();
        if (num('phase') <= 0) setState('approach');
        break;
      case 'circle':
        circle(0.55, reach + 0.6, false);
        faceTarget();
        if (num('phase') <= 0) setState('approach');
        break;
      default:
        if (gap > reach * 0.7) {
          toward(1, gap > 3);
          if (gap > 3 && me.intent) me.intent.faceYaw = null;
          else faceTarget();
        } else {
          stand();
          faceTarget();
        }
        // Waiting on a cooldown next to the target: shuffle sideways now and then instead of standing still.
        if (num('rest') > 0.25 && gap < reach + 1.5 && rng.chance(dt * 0.9)) {
          data.side = rng.chance(0.5) ? 1 : -1;
          setState('circle', 0.6 + rng.next() * 0.6);
        }
    }
  }

  function moveSkirmisher(reach: number): void {
    switch (ai.state) {
      case 'retreat':
        awayFrom(1, true);
        if (me.intent) me.intent.faceYaw = null;
        if (num('phase') <= 0 || gap > 9) setState('circle', 0.8 + rng.next() * 0.8);
        break;
      case 'circle':
        circle(0.8, 6, false);
        faceTarget();
        if (num('phase') <= 0) setState('approach');
        break;
      default:
        if (gap > reach * 0.7) {
          toward(1, true);
          if (me.intent) me.intent.faceYaw = null;
        } else {
          stand();
          faceTarget();
        }
    }
  }

  function chargeAbility(): AbilityDef | null {
    for (let i = 0; i < def.abilities.length; i++) {
      const a = abilities.find(def.abilities[i]);
      if (a && a.tags && a.tags.includes('charge')) return a;
    }
    return null;
  }

  function moveCharger(reach: number): void {
    switch (ai.state) {
      case 'lineup': {
        stand();
        faceTarget();
        if (num('phase') > 0) break;
        const charge = chargeAbility();
        if (charge && game.combat.useAbility(me, charge.key, aim(true), target.id)) {
          if (me.intent) me.intent.vertical = 0;
          data.rest = 0.5;
          data.lost = 0;
          setState('recover', 1 + rng.next() * 0.4);
        } else setState('approach');
        break;
      }
      case 'recover':
        // Winded after the charge: this is the opening.
        stand();
        if (num('phase') <= 0) setState('approach');
        break;
      case 'backoff':
        awayFrom(0.8, false);
        faceTarget();
        if (num('phase') <= 0 || gap >= 6) setState('approach');
        break;
      default: {
        const charge = chargeAbility();
        const ready = charge !== null && me.combat !== undefined && (me.combat.cooldowns[charge.key] ?? 0) <= 0;
        if (ready && data.los === true && gap >= 5 && gap <= charge.range * 0.9 && Math.abs(dy) < 2.5) {
          setState('lineup', 0.45);
          stand();
          faceTarget();
        } else if (ready && gap < 5 && num('rest') > 0) {
          // Too close for a run-up: make some room first.
          setState('backoff', 1.2);
        } else moveMelee(reach);
      }
    }
  }

  /** Distance a ranged creature likes to keep: a little inside its shortest ranged ability. */
  function preferredRange(): number {
    let pref = prefRange.get(def.key);
    if (pref === undefined) {
      let longest = 0;
      for (const key of def.abilities) {
        const a = abilities.find(key);
        const tags = a?.tags ?? NO_TAGS;
        if (a && !tags.includes('melee') && !tags.includes('charge') && (tags.includes('ranged') || tags.includes('area'))) longest = Math.max(longest, a.range);
      }
      pref = Math.max(6, Math.min(11, longest * 0.6));
      prefRange.set(def.key, pref);
    }
    return pref;
  }

  function moveRanged(): void {
    const pref = preferredRange();
    if (num('cornered') > 0) data.cornered = num('cornered') - dt;
    if (ai.state === 'retreat') {
      awayFrom(1, true);
      if (me.intent) me.intent.faceYaw = null;
      if (num('phase') <= 0 || gap > pref) {
        // Could not shake the attacker: turn and fight for a while.
        if (gap < 4) data.cornered = 3;
        setState('strafe', 1.5 + rng.next() * 1.5);
      }
      return;
    }
    if (data.los !== true || gap > pref + 2) {
      if (ai.state !== 'approach') setState('approach');
      toward(1, gap > pref + 6);
    } else if (gap < pref - 3) {
      awayFrom(0.6, false);
    } else {
      if (ai.state !== 'strafe') setState('strafe', 1.5 + rng.next() * 1.5);
      circle(0.55, pref, false);
      if (num('phase') <= 0) {
        data.side = -num('side');
        data.phase = 1.5 + rng.next() * 1.5;
      }
    }
    faceTarget();
  }

  function startReposition(): void {
    const pref = preferredRange();
    if (rng.chance(0.4)) data.side = -num('side');
    const angle = Math.atan2(me.pos.z - target.pos.z, me.pos.x - target.pos.x) + num('side') * (0.6 + rng.next() * 0.7);
    ai.goal = { x: target.pos.x + Math.cos(angle) * pref, y: me.pos.y, z: target.pos.z + Math.sin(angle) * pref };
    setState('reposition', 2.2);
  }

  function moveCaster(): void {
    if (ai.state === 'reposition') {
      const g = ai.goal;
      const gx = g ? g.x - me.pos.x : 0;
      const gz = g ? g.z - me.pos.z : 0;
      const d = Math.hypot(gx, gz);
      if (!g || d < 1 || num('phase') <= 0 || !steer(world, me, ai, gx / d, gz / d, 0.9, false, wantY, dt)) {
        ai.goal = null;
        setState('hold', 1.5);
      }
      blocked = false;
      faceTarget();
      return;
    }
    if (data.los !== true || gap > preferredRange() + 4) toward(1, false);
    else if (gap < 3.5 && num('phase') <= 0) startReposition();
    else stand();
    faceTarget();
  }

  function moveSwarm(reach: number): void {
    // Each member takes its own bearing around the target, so a pack surrounds instead of stacking.
    const angle = me.id * GOLDEN_ANGLE + num('fight') * 0.35 * num('side');
    const ring = reach * 0.7 + body.radius + (target.body ? target.body.radius : 0.35);
    const gx = target.pos.x + Math.cos(angle) * ring - me.pos.x;
    const gz = target.pos.z + Math.sin(angle) * ring - me.pos.z;
    const d = Math.hypot(gx, gz);
    if (d > 0.8) {
      blocked = !steer(world, me, ai, gx / d, gz / d, 1, d > 4, wantY, dt);
      // A slot behind a wall is no reason to stand off: go straight in.
      if (blocked && gap > reach * 0.7) toward(1, false);
    } else stand();
    if (d > 4 && me.intent) me.intent.faceYaw = null;
    else faceTarget();
  }

  function moveGuardian(reach: number): void {
    if (gap > reach * 0.7) {
      const home = ai.home;
      const now = distXZ(me.pos, home);
      const next = Math.hypot(me.pos.x + dirX - home.x, me.pos.z + dirZ - home.z);
      if (next <= Math.min(ai.leashRange, AI_TUNING.guardRadius) || next < now) toward(1, false);
      else stand();
    } else stand();
    faceTarget();
  }

  function moveFlyer(): void {
    const height = 3 + num('cruise') * 0.4;
    switch (ai.state) {
      case 'swoop':
        toward(1, true);
        if (gap > 2.5 && me.intent) me.intent.faceYaw = null;
        else faceTarget();
        if (num('phase') <= 0) setState('climb', 1.2);
        break;
      case 'climb':
        wantY = target.pos.y + height;
        awayFrom(1, true);
        if (me.intent) me.intent.faceYaw = null;
        if (num('phase') <= 0) setState('orbit', 1.5 + rng.next() * 2);
        break;
      default:
        wantY = target.pos.y + height;
        circle(0.8, 6.5, false);
        if (me.intent) me.intent.faceYaw = null;
        if (num('phase') <= 0 && num('rest') <= 0) setState('swoop', 3);
    }
  }

  // ---------------------------------------------------------------- attacks

  function aim(flat: boolean): Vec3 {
    const x = target.pos.x - me.pos.x;
    const z = target.pos.z - me.pos.z;
    const y = flat ? 0 : target.pos.y + (target.body ? target.body.height * 0.5 : 0.5) - (me.pos.y + body.height * 0.6);
    const len = Math.hypot(x, y, z);
    return len < 1e-6 ? forwardFromYaw(me.yaw) : { x: x / len, y: y / len, z: z / len };
  }

  /** Weighted pick among the abilities that are off cooldown and make sense at this range. */
  function chooseAbility(hpFrac: number): AbilityDef | null {
    const c = me.combat;
    if (!c) return null;
    const los = data.los === true;
    const fight = num('fight');
    let total = 0;
    let pick: AbilityDef | null = null;
    for (let i = 0; i < def.abilities.length; i++) {
      const a = abilities.find(def.abilities[i]);
      if (!a || (c.cooldowns[a.key] ?? 0) > 0) continue;
      const tags = a.tags ?? NO_TAGS;
      let w = 0;
      if (tags.includes('buff')) w = fight > 1.5 ? (hpFrac < 0.6 ? 5 : 0.5) : 0;
      else if (tags.includes('heal')) w = hpFrac < 0.5 ? 6 : 0;
      else if (tags.includes('summon')) w = fight > 2.5 ? 3 : 0;
      else if (tags.includes('charge')) {
        // Chargers line their run up themselves; flyers only dive out of a swoop.
        if (ai.archetype !== 'charger' && (ai.archetype !== 'flyer' || ai.state === 'swoop')) {
          w = los && gap >= 4.5 && gap <= a.range && Math.abs(dy) < 3 ? 4 : 0;
        }
      } else if (tags.includes('melee')) {
        if (gap <= a.range * 0.9 && Math.abs(dy) < 1.2 + a.range * 0.35) w = i === 0 ? 3 : tags.includes('heavy') ? 2.5 : 2;
      } else if (los && gap <= a.range * 0.95) w = gap > 4 ? 3 : 1.2;
      if (w <= 0) continue;
      total += w;
      if (rng.next() * total < w) pick = a;
    }
    return pick;
  }

  /** States in which a creature is busy getting away or catching its breath, and does not attack. */
  const mayAttack = (): boolean => {
    const s = ai.state;
    return s !== 'retreat' && s !== 'recover' && s !== 'lineup' && s !== 'climb' && s !== 'reposition';
  };

  function afterAttack(a: AbilityDef): void {
    const tags = a.tags ?? NO_TAGS;
    const rank = me.creature ? me.creature.rank : 'normal';
    data.rest = ((tags.includes('heavy') ? 0.9 : 0.45) + rng.next() * 0.5) * (rank === 'normal' ? 1 : 0.75);
    data.lost = 0;
    const melee = tags.includes('melee');
    switch (ai.archetype) {
      case 'skirmisher':
        if (melee || tags.includes('charge')) setState('retreat', 1.1 + rng.next() * 0.8);
        break;
      case 'caster':
        startReposition();
        break;
      case 'flyer':
        if (melee) setState('climb', 1.2);
        break;
      case 'ranged':
      case 'swarm':
      case 'guardian':
        break;
      default:
        if (melee) {
          const r = rng.next();
          if (r < 0.3) setState('backoff', 0.4 + rng.next() * 0.4);
          else if (r < 0.55) setState('circle', 0.6 + rng.next() * 0.6);
        }
    }
  }

  function fight(): void {
    const c = me.combat;
    const t = game.entities.get(ai.targetId);
    if (!c || !t || !t.body || !isAlive(t) || !game.combat.isHostile(me, t)) {
      disengage(false);
      return;
    }
    if (game.combat.hasStatus(t, 'stealth')) {
      // Lost track of it: stand around puzzled rather than walking home.
      ai.targetId = null;
      c.targetId = null;
      toIdle();
      return;
    }
    target = t;
    const x = t.pos.x - me.pos.x;
    const z = t.pos.z - me.pos.z;
    dist = Math.hypot(x, z);
    if (distXZ(me.pos, ai.home) > ai.leashRange) {
      disengage(true);
      return;
    }
    if (dist > ai.aggroRange * 2 + 10) {
      disengage(false);
      return;
    }
    if (dist > 1e-4) {
      dirX = x / dist;
      dirZ = z / dist;
    } else {
      const f = forwardFromYaw(me.yaw);
      dirX = f.x;
      dirZ = f.z;
    }
    gap = Math.max(0, dist - body.radius - t.body.radius);
    dy = t.pos.y + t.body.height * 0.5 - (me.pos.y + body.height * 0.5);

    data.fight = num('fight') + dt;
    if (num('phase') > 0) data.phase = num('phase') - dt;
    data.losT = num('losT') - dt;
    if (num('losT') <= 0) {
      data.los = canSee(t);
      data.losT = 0.4;
    }
    const swimmer = isSwimmer(ai);
    const unreachable = data.los !== true || data.blocked === true || data.detour === true || num('stuck') > 0.6 || (swimmer && !t.body.inWater);
    data.lost = unreachable ? num('lost') + dt : Math.max(0, num('lost') - dt);
    if (num('lost') > AI_TUNING.giveUpTime) {
      disengage(true);
      return;
    }

    // A ranged creature that is rushed breaks away before it thinks of trading blows.
    if (ai.archetype === 'ranged' && ai.state !== 'retreat' && gap < 4 && num('cornered') <= 0) setState('retreat', 2);

    if (num('rest') <= 0 && mayAttack()) {
      const hp = me.vitals && me.stats ? me.vitals.hp / Math.max(1, me.stats.final.maxHp ?? 1) : 1;
      const a = chooseAbility(hp);
      if (a) {
        const tags = a.tags ?? NO_TAGS;
        const flat = (tags.includes('melee') || tags.includes('charge')) && !isFlyer(body) && !swimmer;
        if (game.combat.useAbility(me, a.key, aim(flat), t.id)) {
          if (me.intent) me.intent.vertical = 0;
          faceTarget();
          afterAttack(a);
          return;
        }
        data.rest = 0.25;
      }
    }

    const first = abilities.find(def.abilities[0]);
    const reach = first ? first.range : 2;
    const flyer = isFlyer(body);
    // Flyers and swimmers come level with the target's middle; hovering casters keep their height.
    wantY = swimmer || (flyer && ai.archetype !== 'ranged' && ai.archetype !== 'caster') ? t.pos.y + t.body.height * 0.5 - body.height * 0.5 : cruiseY();
    blocked = false;
    switch (ai.archetype) {
      case 'skirmisher': moveSkirmisher(reach); break;
      case 'charger': moveCharger(reach); break;
      case 'ranged': moveRanged(); break;
      case 'caster': moveCaster(); break;
      case 'swarm': moveSwarm(reach); break;
      case 'guardian': moveGuardian(reach); break;
      case 'flyer': moveFlyer(); break;
      default: moveMelee(reach);
    }
    data.blocked = blocked;
  }

  // ---------------------------------------------------------------- reactions to being hit

  /** `victim` (or a creature near it) was hurt by `attacker`: fight back or bolt, by temperament. */
  function react(victim: Entity, attacker: Entity): void {
    const vai = victim.ai;
    const vdef = creatures.find(victim.def);
    const vc = victim.combat;
    if (!vai || !vdef || !vc || !victim.creature || !victim.body || vai.targetId !== null || vai.state === 'flee') return;
    if (vai.state === 'return' && distXZ(victim.pos, vai.home) > vai.leashRange * 0.6) return;
    me = victim;
    ai = vai;
    def = vdef;
    body = victim.body;
    data = vai.data;
    const wild = victim.creature.ownerId === null;
    if (wild && (vdef.temperament === 'passive' || vdef.temperament === 'skittish' || vai.archetype === 'flee')) {
      startFlee(attacker);
      return;
    }
    const byPlayerSide = attacker.combat !== undefined && (attacker.combat.team === 'player' || attacker.combat.team === 'friendly');
    if (wild && vc.team === 'neutral' && byPlayerSide) vc.team = 'hostile';
    if (game.combat.isHostile(victim, attacker)) engage(attacker);
  }

  function onDamage(ev: { source: Entity | null; target: Entity; killed: boolean }): void {
    const victim = ev.target;
    if (!victim.ai || !victim.creature || victim.removed) return;
    let attacker = ev.source;
    if (attacker && attacker.projectile) attacker = game.entities.get(attacker.projectile.ownerId) ?? null;
    if (!attacker || attacker === victim || !attacker.combat || !isAlive(attacker)) return;
    const vdef = creatures.find(victim.def);
    if (!vdef) return;
    if (!ev.killed) react(victim, attacker);
    nearby.length = 0;
    game.entities.queryRadius(victim.pos, AI_TUNING.callRadius, undefined, nearby);
    for (let i = 0; i < nearby.length; i++) {
      const o = nearby[i] as Entity;
      if (o === victim || !o.ai || !o.creature || o.creature.ownerId !== victim.creature.ownerId || !isAlive(o)) continue;
      const odef = creatures.find(o.def);
      if (odef && odef.family === vdef.family) react(o, attacker);
    }
  }

  // ---------------------------------------------------------------- the system

  function think(e: Entity, seconds: number): void {
    const d = creatures.find(e.def);
    if (!d || !e.ai || !e.body || !e.creature) return;
    me = e;
    ai = e.ai;
    def = d;
    body = e.body;
    data = ai.data;
    dt = seconds;
    ai.timer += dt;
    if (num('rest') > 0) data.rest = num('rest') - dt;
    if (num('ignoreT') > 0) data.ignoreT = num('ignoreT') - dt;

    // Pets and summoned minions stay with their owner: its position is their home.
    const owner = game.entities.get(e.creature.ownerId);
    if (owner) v3assign(ai.home, owner.pos);

    // A fish is weightless only in the water: knocked or carried out of it, it drops.
    const beached = data.swims === true && !world.isLiquid(Math.floor(e.pos.x), Math.floor(e.pos.y + body.height * 0.5), Math.floor(e.pos.z));
    if (data.swims === true) body.gravityScale = beached ? 1 : 0;

    const c = e.combat;
    if (c && c.stagger > 0) return;
    if (c && c.action) {
      // Combat roots the user on the ground plane only: hold height too, or a fish would rise out of the water mid-bite.
      if (e.intent) e.intent.vertical = 0;
      const t = game.entities.get(ai.targetId);
      if (t) faceTowards(e, t.pos.x, t.pos.z);
      return;
    }
    // Stranded: nothing matters but getting back.
    if (beached && ai.state !== 'return') disengage(ai.targetId !== null);
    switch (ai.state) {
      case 'idle': idle(); break;
      case 'wander': wander(); break;
      case 'dormant': dormant(); break;
      case 'flee': flee(); break;
      case 'return': goHome(); break;
      default: fight();
    }
  }

  return {
    name: 'ai',
    init(): void {
      offDamage = game.events.on('combat:damage', onDamage);
    },
    update(tickDt: number): void {
      const list = game.entities.all();
      const player = game.player;
      const tick = game.time.tick;
      const T = AI_TUNING;
      for (let i = 0; i < list.length; i++) {
        const e = list[i] as Entity;
        const a = e.ai;
        const intent = e.intent;
        if (!a || !intent || e.removed || e.kind !== 'creature') continue;
        // A jump is a one-tick pulse.
        intent.jump = false;
        if (e.vitals && e.vitals.hp <= 0) {
          intent.x = 0;
          intent.z = 0;
          intent.vertical = 0;
          continue;
        }
        let every: number = T.thinkFar;
        if (a.targetId !== null || a.state === 'flee' || a.state === 'return') every = T.thinkFighting;
        else if (player) {
          const dx = e.pos.x - player.pos.x;
          const dz = e.pos.z - player.pos.z;
          const d2 = dx * dx + dz * dz;
          every = d2 < T.nearRange * T.nearRange ? T.thinkNear : d2 < T.midRange * T.midRange ? T.thinkMid : T.thinkFar;
        }
        if ((tick + e.id) % every === 0) think(e, every * tickDt);
      }
    },
    dispose(): void {
      offDamage?.();
      offDamage = null;
    },
  };
}
