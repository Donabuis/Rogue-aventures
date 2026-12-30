import type { Entity } from '../../core/entity';
import { clamp, yawFromDir } from '../../core/math';
import { BLOCK_LIQUID, BLOCK_SOLID, blockDef } from '../../content/blocks';
import type { BodyComponent, MoveIntent } from '../physics/types';
import type { World } from '../world/world';
import type { AIComponent } from './types';

/**
 * Steering for creatures: turns "go that way" into a move intent that respects the terrain. Ground
 * walkers hop ledges, sidestep walls and refuse to walk off cliffs or into lava; flyers hold an
 * altitude; swimmers stay in the water. Everything here runs at the AI think rate, not per tick.
 */

/** Deepest drop a creature walks off on purpose (the fall damage threshold is far higher). */
const MAX_DROP = 4;
/** How far past its own radius a walker looks before stepping. */
const PROBE_AHEAD = 0.8;
const SIDESTEP = [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2] as const;

/** Probe results, ordered so that anything from `WALL` up means "do not go this way". */
const CLEAR = 0;
const JUMP = 1;
const WALL = 2;
const HAZARD = 3;
type Probe = typeof CLEAR | typeof JUMP | typeof WALL | typeof HAZARD;

/** What lies one step ahead of a walker standing at (x, feetY, z), in direction (dx, dz). */
function probeGround(world: World, body: BodyComponent, x: number, feetY: number, z: number, dx: number, dz: number): Probe {
  const reach = body.radius + PROBE_AHEAD;
  const ax = Math.floor(x + dx * reach);
  const az = Math.floor(z + dz * reach);
  const fy = Math.floor(feetY + 0.01);
  if (ax === Math.floor(x) && az === Math.floor(z)) return CLEAR;
  const atFeet = world.getBlock(ax, fy, az);
  if (BLOCK_SOLID[atFeet] === 1) {
    if (BLOCK_SOLID[world.getBlock(ax, fy + 1, az)] !== 1) return CLEAR;
    return BLOCK_SOLID[world.getBlock(ax, fy + 2, az)] === 1 ? WALL : JUMP;
  }
  if (BLOCK_LIQUID[atFeet] === 1) return blockDef(atFeet).contactDamage > 0 || !body.canSwim ? HAZARD : CLEAR;
  for (let y = fy - 1; y >= fy - 1 - MAX_DROP; y--) {
    const id = world.getBlock(ax, y, az);
    if (BLOCK_SOLID[id] === 1) return CLEAR;
    if (BLOCK_LIQUID[id] === 1) return blockDef(id).contactDamage > 0 || !body.canSwim ? HAZARD : CLEAR;
  }
  return HAZARD;
}

export function stop(intent: MoveIntent): void {
  intent.x = 0;
  intent.z = 0;
  intent.vertical = 0;
  intent.sprint = false;
}

/** True when the creature moves through the air rather than over the ground. */
export const isFlyer = (body: BodyComponent): boolean => body.canFly && body.gravityScale === 0;
/** True for fish: weightless bodies that are not flyers. */
export const isSwimmer = (body: BodyComponent): boolean => !body.canFly && body.gravityScale === 0;

/**
 * Walk in direction (dx, dz) (unit length) at `mag` of full speed. Returns false when every way
 * forward is a wall, a cliff or lava, in which case the creature stands still.
 */
function steerGround(world: World, e: Entity, body: BodyComponent, intent: MoveIntent, ai: AIComponent, dx: number, dz: number, mag: number, sprint: boolean, dt: number): boolean {
  const data = ai.data;
  const pos = e.pos;

  // Progress since the previous think tells a walker that it is stuck on something the probe missed.
  const moved = Math.hypot(pos.x - (data.lastX as number), pos.z - (data.lastZ as number));
  const expected = body.walkSpeed * mag * dt;
  data.lastX = pos.x;
  data.lastZ = pos.z;
  let stuck = data.stuck as number;
  stuck = data.moving === true && moved < expected * 0.25 ? stuck + dt : Math.max(0, stuck - dt * 2);
  data.moving = true;

  // A walker that has made no progress for a while commits to going around, alternating sides.
  if (stuck > 1.2) {
    data.side = -(data.side as number);
    data.sidestep = 0.9;
    stuck = 0.4;
  }
  data.stuck = stuck;
  if ((data.sidestep as number) > 0) {
    data.sidestep = (data.sidestep as number) - dt;
    const a = (data.side as number) * 1.2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const rx = dx * c - dz * s;
    dz = dx * s + dz * c;
    dx = rx;
  }

  let probe = probeGround(world, body, pos.x, pos.y, pos.z, dx, dz);
  if (probe >= WALL) {
    const first = (data.side as number) > 0 ? 0 : 1;
    let found = false;
    for (let i = 0; i < SIDESTEP.length && !found; i++) {
      // Try the creature's preferred side first at each angle.
      const a = SIDESTEP[(i & 2) | ((i & 1) ^ first)] as number;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const rx = dx * c - dz * s;
      const rz = dx * s + dz * c;
      const p = probeGround(world, body, pos.x, pos.y, pos.z, rx, rz);
      if (p < WALL) {
        dx = rx;
        dz = rz;
        probe = p;
        found = true;
      }
    }
    if (!found) {
      stop(intent);
      data.moving = false;
      return false;
    }
  }

  intent.x = dx * mag;
  intent.z = dz * mag;
  intent.sprint = sprint;
  intent.vertical = 0;
  // Hop two-block ledges and whatever the probe missed; swimmers pull themselves out at banks.
  if (body.mode === 'swim') intent.jump = body.againstWall;
  else if (body.onGround && (probe === JUMP || stuck > 0.3 || data.hops === true)) intent.jump = true;
  return true;
}

function steerFly(world: World, e: Entity, body: BodyComponent, intent: MoveIntent, dx: number, dz: number, mag: number, sprint: boolean, desiredY: number): boolean {
  const pos = e.pos;
  intent.x = dx * mag;
  intent.z = dz * mag;
  intent.sprint = sprint;
  let vertical = clamp((desiredY - pos.y) * 0.6, -1, 1);
  if (body.againstWall) vertical = 1;
  // Stay out of the ceiling and out of the water.
  else if (world.isSolid(Math.floor(pos.x), Math.floor(pos.y + body.height + 0.8), Math.floor(pos.z))) vertical = Math.min(vertical, -0.4);
  else if (world.isLiquid(Math.floor(pos.x), Math.floor(pos.y - 0.6), Math.floor(pos.z))) vertical = Math.max(vertical, 0.6);
  intent.vertical = vertical;
  return true;
}

function steerSwim(world: World, e: Entity, body: BodyComponent, intent: MoveIntent, dx: number, dz: number, mag: number, desiredY: number): boolean {
  const pos = e.pos;
  const midY = Math.floor(pos.y + body.height * 0.5);
  const reach = body.radius + 1;
  let ok = world.isLiquid(Math.floor(pos.x + dx * reach), midY, Math.floor(pos.z + dz * reach));
  for (let i = 0; i < SIDESTEP.length && !ok; i++) {
    const a = SIDESTEP[i] as number;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const rx = dx * c - dz * s;
    const rz = dx * s + dz * c;
    if (world.isLiquid(Math.floor(pos.x + rx * reach), midY, Math.floor(pos.z + rz * reach))) {
      dx = rx;
      dz = rz;
      ok = true;
    }
  }
  intent.sprint = false;
  if (!ok) {
    intent.x = 0;
    intent.z = 0;
  } else {
    intent.x = dx * mag;
    intent.z = dz * mag;
  }
  let vertical = clamp((desiredY - pos.y) * 0.8, -1, 1);
  const fx = Math.floor(pos.x);
  const fz = Math.floor(pos.z);
  // Keep a full block of water overhead and stay off the bottom.
  if (!world.isLiquid(fx, Math.floor(pos.y + body.height + 0.7), fz)) vertical = Math.min(vertical, -0.5);
  else if (world.isSolid(fx, Math.floor(pos.y - 0.4), fz)) vertical = Math.max(vertical, 0.3);
  intent.vertical = vertical;
  return ok;
}

/**
 * Move a creature in direction (dx, dz) (unit length) at `mag` of its full speed, by whatever means
 * its body has. `desiredY` is the height flyers and swimmers aim for; walkers ignore it.
 * Returns false when the way is blocked.
 */
export function steer(world: World, e: Entity, ai: AIComponent, dx: number, dz: number, mag: number, sprint: boolean, desiredY: number, dt: number): boolean {
  const body = e.body;
  const intent = e.intent;
  if (!body || !intent) return false;
  if (isFlyer(body)) return steerFly(world, e, body, intent, dx, dz, mag, sprint, desiredY);
  if (isSwimmer(body)) return steerSwim(world, e, body, intent, dx, dz, mag, desiredY);
  return steerGround(world, e, body, intent, ai, dx, dz, mag, sprint, dt);
}

/** Stand (or hover, or float) in place, holding `desiredY` when the body can. */
export function hold(world: World, e: Entity, ai: AIComponent, desiredY: number): void {
  const body = e.body;
  const intent = e.intent;
  if (!body || !intent) return;
  stop(intent);
  ai.data.moving = false;
  if (isFlyer(body)) steerFly(world, e, body, intent, 0, 0, 0, false, desiredY);
  else if (isSwimmer(body)) steerSwim(world, e, body, intent, 0, 0, 0, desiredY);
}

export function faceTowards(e: Entity, x: number, z: number): void {
  const dx = x - e.pos.x;
  const dz = z - e.pos.z;
  if (e.intent && dx * dx + dz * dz > 1e-4) e.intent.faceYaw = yawFromDir(dx, dz);
}

/** Y of the floor (or water surface) under a point, looking at most `depth` blocks down; -1 when there is none. */
export function floorBelow(world: World, x: number, y: number, z: number, depth: number): number {
  const fx = Math.floor(x);
  const fz = Math.floor(z);
  const top = Math.floor(y);
  for (let by = top; by >= top - depth; by--) {
    const id = world.getBlock(fx, by, fz);
    if (BLOCK_SOLID[id] === 1 || BLOCK_LIQUID[id] === 1) return by + 1;
  }
  return -1;
}
