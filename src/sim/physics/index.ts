import { GRAVITY } from '../../core/constants';
import type { Entity, LocomotionAnim } from '../../core/entity';
import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import { type Vec3, angleDiff, approach, approachAngle, clamp, clamp01, wrapAngle, yawFromDir } from '../../core/math';
import { rand2 } from '../../core/rng';
import { B, BLOCK_CLIMBABLE, BLOCK_LIQUID, BLOCK_SOLID, type BlockSound, blockDef } from '../../content/blocks';
import { drainStamina, getStat, spendStamina } from '../stats/stats';
import { COLLIDE_EPS, boxFree, sweepX, sweepY, sweepZ } from './collide';
import { MOVE } from './tuning';
import type { BodyComponent, BodyRuntime, MoveIntent, MoveMode, PhysicsApi } from './types';

const NO_INTENT: Readonly<MoveIntent> = Object.freeze({
  x: 0, z: 0, jump: false, jumpHeld: false, sprint: false, vertical: 0, glide: false, climb: false, faceYaw: null,
});

/** Footstep and landing pitch per ground material. */
const SOUND_PITCH: Record<BlockSound, number> = {
  none: 1, stone: 1, dirt: 0.86, grass: 0.9, sand: 0.8, gravel: 0.95, snow: 0.74, wood: 1.15, leaves: 1.06,
  water: 0.62, lava: 0.6, metal: 1.3, glass: 1.4, cloth: 0.7, crystal: 1.5, plant: 0.96,
};

function createRuntime(): BodyRuntime {
  return {
    coyote: 0, jumpBuffer: 0, jumpCut: false, sprinting: false, sprintLatch: false,
    rising: false, riseForced: false, riseY: 0, riseSpeed: 0, riseDirX: 0, riseDirZ: 0, riseTime: 0,
    wallClimb: false, wallX: 0, wallZ: 0, climbLock: 0, glideSpeed: 0, glideTurn: 0, glideByIntent: false,
    rolling: false, airDodged: false, dodgeCooldown: 0, recover: 0, slide: 0, pushX: 0, pushZ: 0,
    stride: 0, steps: 0, contactTimer: 0,
  };
}

/** Multiplier stats read as 1 when an entity's stat table does not define them. */
const mulStat = (e: Entity, key: string): number => getStat(e, key) || 1;

/** Move the horizontal velocity towards (tx, tz) by at most `maxDelta`. */
function approachXZ(vel: Vec3, tx: number, tz: number, maxDelta: number): void {
  const dx = tx - vel.x;
  const dz = tz - vel.z;
  const d = Math.hypot(dx, dz);
  if (d <= maxDelta) {
    vel.x = tx;
    vel.z = tz;
  } else {
    vel.x += (dx / d) * maxDelta;
    vel.z += (dz / d) * maxDelta;
  }
}

/**
 * Movement: swept voxel collision plus every way a body can travel (walk, jump, swim, climb, glide,
 * dash, fly, sail). Bodies are driven only through `entity.intent` and the PhysicsApi, so the player
 * and AI creatures share one integrator.
 */
export function createPhysicsSystem(game: Game): System & PhysicsApi {
  const world = game.world;
  const events = game.events;
  const nearby: Entity[] = [];

  // Per-body scratch, valid only inside one stepBody call.
  let wishX = 0;
  let wishZ = 0;
  let wishLen = 0;
  let immersion = 0;
  let liquidId = 0;
  let hitX = false;
  let hitZ = false;
  let hitDown = false;
  let hitUp = false;
  let wallDX = 0;
  let wallDZ = 0;
  /** Half of the velocity gravity added this tick, so the position integrates the average velocity. */
  let gravityLead = 0;

  // ---------------------------------------------------------------- cues

  function audible(e: Entity): boolean {
    const p = game.player;
    if (!p || p === e || e.kind === 'player') return true;
    const dx = e.pos.x - p.pos.x;
    const dz = e.pos.z - p.pos.z;
    return dx * dx + dz * dz < MOVE.cueRange * MOVE.cueRange;
  }

  function sfx(e: Entity, name: string, volume: number, pitch: number): void {
    if (audible(e)) events.emit('sfx', { name, pos: { x: e.pos.x, y: e.pos.y, z: e.pos.z }, volume, pitch });
  }

  function vfx(e: Entity, name: string, y: number, scale: number): void {
    if (audible(e)) events.emit('vfx', { name, pos: { x: e.pos.x, y, z: e.pos.z }, scale });
  }

  /** Pitch for a ground material with a small deterministic variation per step. */
  function groundPitch(e: Entity, rt: BodyRuntime, blockId: number): number {
    return SOUND_PITCH[blockDef(blockId).sound] * (0.94 + 0.12 * rand2(e.id, rt.steps++, blockId));
  }

  // ---------------------------------------------------------------- world queries

  /** Measures how deep the feet are in liquid (`immersion`) and which liquid it is (`liquidId`). */
  function sampleLiquid(x: number, y: number, z: number, height: number): void {
    const fx = Math.floor(x);
    const fz = Math.floor(z);
    let by = Math.floor(y + 1e-4);
    let id = world.getBlock(fx, by, fz);
    // Feet inside an underwater plant still count as being in the water above it.
    if (id !== B.AIR && BLOCK_LIQUID[id] === 0 && BLOCK_SOLID[id] === 0) id = world.getBlock(fx, ++by, fz);
    if (BLOCK_LIQUID[id] === 0) {
      immersion = 0;
      liquidId = 0;
      return;
    }
    liquidId = id;
    const limit = Math.floor(y + height) + 2;
    do by++;
    while (by <= limit && BLOCK_LIQUID[world.getBlock(fx, by, fz)] === 1);
    immersion = by - y;
  }

  function groundUnder(x: number, y: number, z: number, r: number): number {
    const by = Math.floor(y - 0.05);
    let id = world.getBlock(Math.floor(x), by, Math.floor(z));
    if (BLOCK_SOLID[id] === 1) return id;
    const x1 = Math.floor(x + r - COLLIDE_EPS);
    const z1 = Math.floor(z + r - COLLIDE_EPS);
    for (let bz = Math.floor(z - r + COLLIDE_EPS); bz <= z1; bz++) {
      for (let bx = Math.floor(x - r + COLLIDE_EPS); bx <= x1; bx++) {
        id = world.getBlock(bx, by, bz);
        if (BLOCK_SOLID[id] === 1) return id;
      }
    }
    return 0;
  }

  /** A real block that can be held on to. The barrier around the loaded area cannot. */
  function holdable(x: number, y: number, z: number): boolean {
    const id = world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
    return BLOCK_SOLID[id] === 1 && id !== B.BARRIER;
  }

  function wallAt(pos: Vec3, r: number, dx: number, dz: number, yOffset: number): boolean {
    const reach = r + MOVE.climbReach;
    return holdable(pos.x + dx * reach, pos.y + yOffset, pos.z + dz * reach);
  }

  /**
   * Looks for a wall in the axis direction the body is pushing towards, at `yOffset` above the feet.
   * On success the direction is left in (wallDX, wallDZ).
   */
  function findWall(pos: Vec3, r: number, yOffset: number): boolean {
    const ax = Math.abs(wishX);
    const az = Math.abs(wishZ);
    const sx = wishX > 0 ? 1 : -1;
    const sz = wishZ > 0 ? 1 : -1;
    const xFirst = ax >= az;
    for (let pass = 0; pass < 2; pass++) {
      const useX = xFirst === (pass === 0);
      // The secondary axis only counts when the push is close to diagonal.
      if (pass === 1 && Math.min(ax, az) < Math.max(ax, az) * 0.6) return false;
      wallDX = useX ? sx : 0;
      wallDZ = useX ? 0 : sz;
      if ((useX ? ax : az) > 0.01 && wallAt(pos, r, wallDX, wallDZ, yOffset)) return true;
    }
    return false;
  }

  /**
   * Finds the top of the wall in direction (dx, dz) that the body could stand on, at most `maxRise`
   * above the feet. Returns its y, or -1.
   */
  function findLedge(pos: Vec3, r: number, h: number, dx: number, dz: number, maxRise: number): number {
    const reach = r + MOVE.climbReach;
    const cx = Math.floor(pos.x + dx * reach);
    const cz = Math.floor(pos.z + dz * reach);
    const last = Math.floor(pos.y + maxRise);
    for (let ty = Math.floor(pos.y) + 1; ty <= last; ty++) {
      if (BLOCK_SOLID[world.getBlock(cx, ty, cz)] === 1 || BLOCK_SOLID[world.getBlock(cx, ty - 1, cz)] === 0) continue;
      const over = r + 0.5;
      if (boxFree(world, pos.x, ty, pos.z, r, h) && boxFree(world, pos.x + dx * over, ty, pos.z + dz * over, r, h)) return ty;
    }
    return -1;
  }

  function touchesClimbable(pos: Vec3, h: number): boolean {
    const fx = Math.floor(pos.x);
    const fz = Math.floor(pos.z);
    return (
      BLOCK_CLIMBABLE[world.getBlock(fx, Math.floor(pos.y + 0.1), fz)] === 1 ||
      BLOCK_CLIMBABLE[world.getBlock(fx, Math.floor(pos.y + h * 0.5), fz)] === 1
    );
  }

  // ---------------------------------------------------------------- collision

  /** Moves the box by (dx, dy, dz) with axis-separated sweeps, sub-stepped so fast diagonal moves cannot cut corners. */
  function move(pos: Vec3, r: number, h: number, dx: number, dy: number, dz: number): void {
    hitX = hitZ = hitDown = hitUp = false;
    const longest = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
    if (longest === 0) return;
    const n = Math.min(MOVE.maxSubsteps, Math.ceil(longest / MOVE.substep));
    const sx = dx / n;
    const sy = dy / n;
    const sz = dz / n;
    const xFirst = Math.abs(sx) >= Math.abs(sz);
    for (let i = 0; i < n; i++) {
      if (sy !== 0) {
        const m = sweepY(world, pos.x, pos.y, pos.z, r, h, sy);
        pos.y += m;
        if (m !== sy) {
          if (sy < 0) hitDown = true;
          else hitUp = true;
        }
      }
      for (let pass = 0; pass < 2; pass++) {
        if (xFirst === (pass === 0)) {
          if (sx !== 0) {
            const m = sweepX(world, pos.x, pos.y, pos.z, r, h, sx);
            pos.x += m;
            if (m !== sx) hitX = true;
          }
        } else if (sz !== 0) {
          const m = sweepZ(world, pos.x, pos.y, pos.z, r, h, sz);
          pos.z += m;
          if (m !== sz) hitZ = true;
        }
      }
    }
  }

  /** A body caught inside solid blocks (a block was placed on it, terrain loaded around it) is lifted to the nearest free space above. */
  function unstick(pos: Vec3, r: number, h: number): void {
    for (let up = 0.5; up <= 3; up += 0.5) {
      if (boxFree(world, pos.x, pos.y + up, pos.z, r, h)) {
        pos.y += up;
        return;
      }
    }
  }

  // ---------------------------------------------------------------- ledges

  function startRise(rt: BodyRuntime, y: number, speed: number, dx: number, dz: number, time: number, forced: boolean): void {
    rt.rising = true;
    rt.riseForced = forced;
    rt.riseY = y;
    rt.riseSpeed = speed;
    rt.riseDirX = dx;
    rt.riseDirZ = dz;
    rt.riseTime = time;
  }

  /** Starts a step-up when the box displaced by (cdx, cdz) is blocked only by a ledge at most `maxStep` high. */
  function tryStep(pos: Vec3, body: BodyComponent, rt: BodyRuntime, cdx: number, cdz: number, maxStep: number): boolean {
    const r = body.radius;
    const h = body.height;
    const x = pos.x + cdx;
    const z = pos.z + cdz;
    if (boxFree(world, x, pos.y, z, r, h)) return false;
    const x0 = Math.floor(x - r + COLLIDE_EPS);
    const x1 = Math.floor(x + r - COLLIDE_EPS);
    const z0 = Math.floor(z - r + COLLIDE_EPS);
    const z1 = Math.floor(z + r - COLLIDE_EPS);
    const y0 = Math.floor(pos.y + COLLIDE_EPS);
    let top = -1;
    for (let by = Math.floor(pos.y + maxStep - COLLIDE_EPS); by >= y0 && top < 0; by--) {
      for (let bz = z0; bz <= z1 && top < 0; bz++) {
        for (let bx = x0; bx <= x1; bx++) {
          if (BLOCK_SOLID[world.getBlock(bx, by, bz)] === 1) {
            top = by + 1;
            break;
          }
        }
      }
    }
    const rise = top - pos.y;
    if (top < 0 || rise > maxStep + 1e-4) return false;
    if (!boxFree(world, x, top, z, r, h) || !boxFree(world, pos.x, top, pos.z, r, h)) return false;
    const len = Math.hypot(cdx, cdz);
    startRise(rt, top, Math.max(MOVE.stepMinRise, rise / MOVE.stepTime), cdx / len, cdz / len, MOVE.stepHold, false);
    return true;
  }

  /**
   * Step-ups and mantles. A body about to walk into a low ledge starts rising just before it gets there,
   * so it crosses the edge at full speed on a short ramp instead of stopping or teleporting. Returns true
   * while the body is being lifted (the caller then skips gravity).
   */
  function ledgeAssist(e: Entity, body: BodyComponent, rt: BodyRuntime, planX: number, planZ: number, maxStep: number, dt: number): boolean {
    const pos = e.pos;
    const vel = e.vel;
    if (!rt.rising) {
      if (maxStep <= 0 || body.noClip) return false;
      const speed = Math.hypot(planX, planZ);
      if (speed < 0.3) return false;
      const look = Math.max(MOVE.stepMinLook, speed * MOVE.stepTime) / speed;
      const lx = planX * look;
      const lz = planZ * look;
      const diagonal = lx !== 0 && lz !== 0;
      if (!tryStep(pos, body, rt, lx, lz, maxStep) && !(diagonal && (tryStep(pos, body, rt, lx, 0, maxStep) || tryStep(pos, body, rt, 0, lz, maxStep)))) {
        return false;
      }
    }
    rt.riseTime -= dt;
    if (rt.riseTime <= 0 || (!rt.riseForced && planX * rt.riseDirX + planZ * rt.riseDirZ <= 0.05)) {
      rt.rising = rt.riseForced = false;
      return false;
    }
    if (pos.y < rt.riseY - 1e-6) {
      vel.y = Math.min(rt.riseSpeed, (rt.riseY - pos.y) / dt);
    } else {
      vel.y = 0;
      // Level with the ledge: hover until there is ground to stand on. A mantle keeps pushing until the body is well over the edge.
      const done = rt.riseForced
        ? BLOCK_SOLID[world.getBlock(Math.floor(pos.x), Math.floor(rt.riseY - 0.5), Math.floor(pos.z))] === 1
        : sweepY(world, pos.x, pos.y, pos.z, body.radius, body.height, -0.06) > -0.06;
      if (done) {
        rt.rising = rt.riseForced = false;
        return false;
      }
    }
    if (rt.riseForced) {
      vel.x = rt.riseDirX * MOVE.mantlePush;
      vel.z = rt.riseDirZ * MOVE.mantlePush;
    }
    return true;
  }

  // ---------------------------------------------------------------- shared movement pieces

  function setMode(e: Entity, body: BodyComponent, mode: MoveMode): void {
    const previous = body.mode;
    if (previous === mode) return;
    body.mode = mode;
    if (previous === 'glide') {
      if (e.visual && e.visual.attachment === 'glider') e.visual.attachment = null;
      sfx(e, 'glide_close', 0.6, 1);
    }
    if (mode === 'glide') {
      if (e.visual) e.visual.attachment = 'glider';
      sfx(e, 'glide_open', 0.7, 1);
    }
    if (e.kind === 'player') events.emit('player:modeChanged', { player: e, mode, previous });
  }

  function canGlide(e: Entity, body: BodyComponent): boolean {
    return body.canGlide || (e.player !== undefined && (e.player.unlocks.glider ?? 0) >= 1);
  }

  /** Each tier of the double-jump unlock grants one more jump in the air. */
  function hasAirJump(e: Entity, body: BodyComponent): boolean {
    const max = e.player ? (e.player.unlocks.doubleJump ?? 0) : 0;
    return Math.max(0, body.jumpsUsed - 1) < max;
  }

  /** Only player characters pay stamina to sprint and climb; AI paces itself through its intent. */
  function updateSprint(e: Entity, rt: BodyRuntime, intent: Readonly<MoveIntent>, dt: number): boolean {
    if (!intent.sprint) {
      rt.sprinting = rt.sprintLatch = false;
      return false;
    }
    if (wishLen < 0.3 || rt.sprintLatch) return (rt.sprinting = false);
    const v = e.player ? e.vitals : undefined;
    if (v) {
      if (!rt.sprinting && v.stamina < MOVE.sprintMinStamina) return false;
      if (!drainStamina(e, MOVE.sprintDrain, dt)) {
        rt.sprintLatch = true;
        return (rt.sprinting = false);
      }
    }
    return (rt.sprinting = true);
  }

  /** Applies an active dash to the horizontal velocity. The last partial tick is scaled so the distance is exact. */
  function applyDash(e: Entity, body: BodyComponent, rt: BodyRuntime, dt: number): boolean {
    if (body.dashTime <= 0) return false;
    const part = Math.min(1, body.dashTime / dt);
    e.vel.x = body.dashVelX * part;
    e.vel.z = body.dashVelZ * part;
    body.dashTime -= dt;
    if (body.dashTime <= 1e-9) {
      body.dashTime = 0;
      if (rt.rolling) rt.recover = MOVE.rollRecovery;
    }
    return true;
  }

  function jump(e: Entity, body: BodyComponent, rt: BodyRuntime, intent: Readonly<MoveIntent>, airborne: boolean): void {
    e.vel.y = body.jumpSpeed * Math.sqrt(mulStat(e, 'jumpPower')) * (airborne ? MOVE.airJumpMul : 1);
    body.jumpsUsed = airborne ? Math.max(2, body.jumpsUsed + 1) : 1;
    body.onGround = false;
    rt.jumpBuffer = 0;
    rt.coyote = 0;
    rt.rising = rt.riseForced = false;
    // AI that only pulses `jump` always gets the full height.
    rt.jumpCut = intent.jumpHeld;
    if (airborne) {
      // An air jump breaks the fall, so the drop is measured from here.
      body.fallPeakY = e.pos.y;
      vfx(e, 'dust', e.pos.y, 0.7);
    }
    sfx(e, 'jump', 0.5, airborne ? 1.25 : 1);
  }

  function applyGravity(e: Entity, body: BodyComponent, scale: number, dt: number): void {
    const vel = e.vel;
    const before = vel.y;
    vel.y = Math.max(vel.y - GRAVITY * scale * dt, -MOVE.terminalVelocity);
    // Bodies that cannot swim sink slowly and walk along the bottom.
    if (immersion > body.height * 0.5 && vel.y < -MOVE.sinkSpeed) vel.y = -MOVE.sinkSpeed;
    gravityLead = Math.max(0, before - vel.y) * 0.5;
  }

  // ---------------------------------------------------------------- climbing

  /** Takes hold of a ladder, vines or (for climbers) the wall being pushed against. `afloat`: the body is swimming. */
  function tryGrab(e: Entity, body: BodyComponent, rt: BodyRuntime, intent: Readonly<MoveIntent>, afloat: boolean): boolean {
    const pos = e.pos;
    if (touchesClimbable(pos, body.height)) {
      const wantUp = intent.jumpHeld || intent.vertical > 0 || intent.climb || (wishLen > 0.1 && body.againstWall);
      if (!wantUp && (afloat || body.onGround || e.vel.y > 0)) return false;
      rt.wallClimb = false;
      rt.stride = 0;
      return true;
    }
    if (!body.canClimb || rt.climbLock > 0 || rt.rising || body.dashTime > 0 || wishLen < 0.3) return false;
    if (!intent.climb && !(intent.jumpHeld && rt.jumpBuffer <= 0 && e.vel.y <= MOVE.climbGrabVy)) return false;
    if (e.player && e.vitals && e.vitals.stamina < MOVE.climbMinStamina) return false;
    if (!findWall(pos, body.radius, body.height * 0.75)) return false;
    // A bank low enough to pull up onto from the water needs no climbing.
    if (afloat && findLedge(pos, body.radius, body.height, wallDX, wallDZ, immersion + MOVE.swimMantle) >= 0) return false;
    rt.wallClimb = true;
    rt.wallX = wallDX;
    rt.wallZ = wallDZ;
    rt.stride = 0;
    return true;
  }

  function climbCue(e: Entity, rt: BodyRuntime, distance: number): void {
    rt.stride += distance;
    if (rt.stride >= MOVE.climbStride) {
      rt.stride = 0;
      sfx(e, 'climb', 0.35, 0.92 + 0.16 * rand2(e.id, rt.steps++, 7));
    }
  }

  /** Sets the velocity of a climbing body. Returns false when it lets go. */
  function updateClimb(e: Entity, body: BodyComponent, rt: BodyRuntime, intent: Readonly<MoveIntent>, dt: number): boolean {
    const pos = e.pos;
    const vel = e.vel;
    const r = body.radius;
    const h = body.height;
    const climbStat = mulStat(e, 'climbSpeed');
    const speed = MOVE.climbSpeed * climbStat;
    // Climbing down ends on the ground, or in water deep enough to swim in.
    const bottom = body.onGround || (body.canSwim && immersion > h * MOVE.swimEnter);
    rt.sprinting = rt.jumpCut = false;

    if (!rt.wallClimb) {
      // Ladders and vines: free for everyone. Pushing into the wall behind them, or holding jump, goes up.
      if (!touchesClimbable(pos, h)) return false;
      const wantUp = intent.jumpHeld || intent.vertical > 0 || (wishLen > 0.1 && body.againstWall);
      if (bottom && !wantUp) return false;
      rt.jumpBuffer = 0;
      vel.y = wantUp ? speed : intent.vertical < 0 ? -speed : wishLen > 0.1 ? 0 : -MOVE.ladderSlide;
      const side = body.walkSpeed * 0.5;
      approachXZ(vel, wishX * side, wishZ * side, MOVE.groundDecel * dt);
      climbCue(e, rt, Math.abs(vel.y) * dt);
      return true;
    }

    const dx = rt.wallX;
    const dz = rt.wallZ;
    const chest = wallAt(pos, r, dx, dz, h * 0.75);
    if (!chest && !wallAt(pos, r, dx, dz, h * 0.4)) return false;

    if (rt.jumpBuffer > 0) {
      // Kick off the wall.
      rt.jumpBuffer = 0;
      rt.climbLock = MOVE.wallKickLock;
      if (e.player && !spendStamina(e, MOVE.wallKickCost)) return false;
      vel.x = -dx * MOVE.wallKickSpeed;
      vel.z = -dz * MOVE.wallKickSpeed;
      vel.y = MOVE.wallKickUp;
      body.jumpsUsed = 1;
      sfx(e, 'jump', 0.5, 1.1);
      return false;
    }

    let up = clamp(intent.vertical + intent.x * dx + intent.z * dz, -1, 1);
    let side = clamp(intent.z * dx - intent.x * dz, -1, 1);
    if (bottom && up <= 0) return false;

    const moving = Math.abs(up) > 0.05 || Math.abs(side) > 0.05;
    if (e.player && !drainStamina(e, (MOVE.climbDrain / climbStat) * (moving ? 1 : MOVE.climbIdleDrain), dt)) {
      rt.climbLock = MOVE.climbExhaustLock;
      return false;
    }

    if (up > 0 && !chest) {
      // The hands are over the edge: pull up onto the ledge when there is room to stand on it.
      const ledge = findLedge(pos, r, h, dx, dz, h * 0.75 + 0.3);
      if (ledge >= 0) {
        startRise(rt, ledge, MOVE.mantleSpeed, dx, dz, MOVE.mantleTime, true);
        return false;
      }
      up = 0;
    }
    if (side !== 0) {
      // Never shuffle sideways past the end of the wall.
      const s = side > 0 ? 0.3 : -0.3;
      const px = pos.x - dz * s;
      const pz = pos.z + dx * s;
      const reach = r + MOVE.climbReach;
      if (!holdable(px + dx * reach, pos.y + h * 0.75, pz + dz * reach) && !holdable(px + dx * reach, pos.y + h * 0.4, pz + dz * reach)) side = 0;
    }
    const lateral = side * speed * MOVE.climbSideMul;
    vel.x = -dz * lateral + dx * MOVE.climbPress;
    vel.z = dx * lateral + dz * MOVE.climbPress;
    vel.y = up * speed;
    rt.rising = rt.riseForced = false;
    climbCue(e, rt, (Math.abs(up) + Math.abs(side) * MOVE.climbSideMul) * speed * dt);
    return true;
  }

  // ---------------------------------------------------------------- gliding

  function tryOpenGlider(e: Entity, body: BodyComponent, rt: BodyRuntime, intent: Readonly<MoveIntent>): boolean {
    if (body.onGround || rt.rising || body.inWater || body.dashTime > 0 || body.airTime < MOVE.glideMinAir) return false;
    if (!canGlide(e, body)) return false;
    const byIntent = intent.glide && e.vel.y < 0;
    // A jump press goes to a coyote jump or an air jump first; the glider takes it when neither is left.
    if (!byIntent && !(rt.jumpBuffer > 0 && rt.coyote <= 0 && !hasAirJump(e, body))) return false;
    const pos = e.pos;
    // Too close to the ground: keep the press buffered for a jump on landing instead.
    if (!body.noClip && sweepY(world, pos.x, pos.y, pos.z, body.radius, body.height, -MOVE.glideClearance) > -MOVE.glideClearance) return false;
    if (!byIntent) rt.jumpBuffer = 0;
    rt.glideByIntent = byIntent;
    rt.glideSpeed = Math.max(Math.hypot(e.vel.x, e.vel.z), MOVE.glideSpeed * MOVE.glideMinSpeed);
    rt.glideTurn = 0;
    rt.jumpCut = false;
    // A dodge always closes the glider, even when the airborne dodge was already spent before opening it.
    rt.airDodged = false;
    return true;
  }

  /** Sets the velocity and heading of a gliding body. Returns false when the glider closes. */
  function updateGlide(e: Entity, body: BodyComponent, rt: BodyRuntime, intent: Readonly<MoveIntent>, dt: number): boolean {
    const vel = e.vel;
    if (body.onGround || immersion > 0.3 || !canGlide(e, body) || (rt.glideByIntent && !intent.glide)) return false;
    if (rt.jumpBuffer > 0) {
      rt.jumpBuffer = 0;
      return false;
    }
    rt.sprinting = false;

    // Steering has inertia: the turn rate eases in and out, which reads as banking.
    const targetYaw = intent.faceYaw ?? (wishLen > 0.1 ? yawFromDir(wishX, wishZ) : e.yaw);
    const wantTurn = clamp(angleDiff(e.yaw, targetYaw) * MOVE.glideTurnGain, -MOVE.glideTurnMax, MOVE.glideTurnMax);
    rt.glideTurn = approach(rt.glideTurn, wantTurn, MOVE.glideTurnAccel * dt);
    e.yaw = wrapAngle(e.yaw + rt.glideTurn * dt);

    const dive = clamp01(-intent.vertical);
    const pull = clamp01(intent.vertical);
    const cruise = MOVE.glideSpeed * mulStat(e, 'glideSpeed');
    const stall = cruise * MOVE.glideStall;
    let speed = rt.glideSpeed - Math.abs(rt.glideTurn) * MOVE.glideBankDrag * dt;
    const target = cruise + dive * MOVE.glideDiveSpeed;
    if (pull > 0) speed = Math.max(cruise * MOVE.glideMinSpeed, speed - pull * MOVE.glideBleed * dt);
    else if (speed < target) speed = Math.min(target, speed + (dive > 0 ? MOVE.glideDiveAccel : MOVE.glideAccel) * dt);
    else speed = Math.max(target, speed - MOVE.glideDecay * dt);
    rt.glideSpeed = speed;

    // Diving trades height for speed; pulling up turns speed above the stall speed back into lift.
    let sink = MOVE.glideSink + dive * MOVE.glideDiveSink - pull * Math.max(0, speed - stall) * MOVE.glideLift;
    if (speed < stall) sink += (stall - speed) * MOVE.glideStallSink;
    vel.y = approach(vel.y, -sink, MOVE.glideVAccel * dt);
    vel.x = -Math.sin(e.yaw) * speed;
    vel.z = -Math.cos(e.yaw) * speed;
    return true;
  }

  // ---------------------------------------------------------------- walking, swimming, flying

  function updateWalk(e: Entity, body: BodyComponent, rt: BodyRuntime, intent: Readonly<MoveIntent>, dt: number): void {
    const vel = e.vel;
    const grounded = body.onGround || (rt.rising && !rt.riseForced);

    if (rt.jumpBuffer > 0 && body.dashTime <= 0 && !rt.riseForced) {
      if (grounded || rt.coyote > 0) jump(e, body, rt, intent, false);
      else if (hasAirJump(e, body)) jump(e, body, rt, intent, true);
    }
    if (rt.jumpCut) {
      if (vel.y <= 0) rt.jumpCut = false;
      else if (!intent.jumpHeld) {
        vel.y *= MOVE.jumpCut;
        rt.jumpCut = false;
      }
    }

    const dashing = applyDash(e, body, rt, dt);
    if (!dashing) {
      rt.rolling = false;
      let target = body.walkSpeed * mulStat(e, 'moveSpeed') * (updateSprint(e, rt, intent, dt) ? MOVE.sprintMul : 1);
      if (rt.recover > 0) target *= MOVE.recoverMul;
      if (immersion > 0) {
        target *= blockDef(liquidId).contactDamage > 0 ? MOVE.lavaMul : 1 + (MOVE.wadeMul - 1) * clamp01(immersion / (body.height * MOVE.swimEnter));
      }
      if (grounded && vel.y <= 0.01) {
        const ground = blockDef(body.groundBlock);
        target *= ground.speedMul;
        let rate = (wishLen > 0.01 ? MOVE.groundAccel : MOVE.groundDecel) * clamp(ground.friction, 0.03, 2);
        if (rt.slide > 0) rate *= MOVE.slideMul;
        approachXZ(vel, wishX * target, wishZ * target, rate * dt);
      } else if (wishLen > 0.01) {
        // Air control only adds speed along the input direction, so momentum is kept and steering stays gentle.
        const before = Math.hypot(vel.x, vel.z);
        const ux = wishX / wishLen;
        const uz = wishZ / wishLen;
        const add = Math.min(MOVE.airAccel * dt, target * wishLen - (vel.x * ux + vel.z * uz));
        if (add > 0) {
          vel.x += ux * add;
          vel.z += uz * add;
          const cap = Math.max(before, target * wishLen);
          const after = Math.hypot(vel.x, vel.z);
          if (after > cap) {
            vel.x *= cap / after;
            vel.z *= cap / after;
          }
        }
      } else {
        approachXZ(vel, 0, 0, MOVE.airDrag * dt);
      }
    }

    let maxStep = 0;
    if (grounded) maxStep = vel.y <= 0.01 ? body.stepHeight : 0;
    else if (vel.y <= MOVE.airStepMaxVy && vel.y >= MOVE.airStepMinVy) maxStep = MOVE.airStep;
    let planX = vel.x;
    let planZ = vel.z;
    // Standing against a ledge the velocity is zero, so the push direction decides.
    if (wishLen > 0.1 && planX * planX + planZ * planZ < 0.09) {
      planX = wishX / wishLen;
      planZ = wishZ / wishLen;
    }
    if (!ledgeAssist(e, body, rt, planX, planZ, maxStep, dt)) {
      applyGravity(e, body, body.gravityScale * (dashing && !grounded ? MOVE.dashGravity : 1), dt);
    }
  }

  function updateSwim(e: Entity, body: BodyComponent, rt: BodyRuntime, intent: Readonly<MoveIntent>, dt: number): void {
    const pos = e.pos;
    const vel = e.vel;
    const h = body.height;
    rt.sprinting = rt.jumpCut = false;

    if (!applyDash(e, body, rt, dt)) {
      rt.rolling = false;
      const speed = body.walkSpeed * MOVE.swimMul * mulStat(e, 'swimSpeed') * (blockDef(liquidId).contactDamage > 0 ? MOVE.lavaMul : 1);
      approachXZ(vel, wishX * speed, wishZ * speed, (wishLen > 0.01 ? MOVE.swimAccel : MOVE.swimDecel) * dt);
    }

    const floatDepth = h * MOVE.floatDepth;
    const atSurface = immersion <= floatDepth + MOVE.surfaceBand;
    if (atSurface && !rt.rising) {
      // Jump at a bank that is too high to step onto: pull up over it.
      if ((rt.jumpBuffer > 0 || intent.jumpHeld) && wishLen > 0.2 && findWall(pos, body.radius, immersion + 0.1)) {
        const ledge = findLedge(pos, body.radius, h, wallDX, wallDZ, immersion + MOVE.swimMantle);
        if (ledge >= 0) {
          startRise(rt, ledge, MOVE.mantleSpeed, wallDX, wallDZ, MOVE.mantleTime, true);
          rt.jumpBuffer = 0;
        }
      }
      if (rt.jumpBuffer > 0) {
        rt.jumpBuffer = 0;
        vel.y = MOVE.swimHop;
        sfx(e, 'swim', 0.5, 1.2);
      }
    }

    let planX = vel.x;
    let planZ = vel.z;
    if (wishLen > 0.1 && planX * planX + planZ * planZ < 0.09) {
      planX = wishX / wishLen;
      planZ = wishZ / wishLen;
    }
    // At the surface a bank up to a little above the water line is simply swum onto.
    if (ledgeAssist(e, body, rt, planX, planZ, atSurface ? immersion + MOVE.swimLedge : body.stepHeight, dt)) return;

    const up = intent.jumpHeld ? 1 : clamp(intent.vertical, -1, 1);
    let target: number;
    // Swimming up eases off under the surface, so holding jump settles there instead of leaping out and plunging back.
    if (up > 0) target = Math.min(MOVE.swimVertical * up, Math.max(0, (immersion - floatDepth + MOVE.surfaceLift) * MOVE.buoyancy));
    else if (up < 0) target = MOVE.swimVertical * up;
    // Neutral buoyancy for bodies without gravity (fish hold their depth).
    else target = body.gravityScale > 0 ? clamp((immersion - floatDepth) * MOVE.buoyancy, -MOVE.buoyancyMaxDown, MOVE.swimVertical) : 0;
    vel.y = approach(vel.y, target, (vel.y < -MOVE.swimVertical * 1.5 ? MOVE.waterBrake : MOVE.swimVAccel) * dt);
  }

  function updateFly(e: Entity, body: BodyComponent, rt: BodyRuntime, intent: Readonly<MoveIntent>, dt: number): void {
    const vel = e.vel;
    rt.jumpCut = false;
    const speed = body.walkSpeed * mulStat(e, 'moveSpeed') * (updateSprint(e, rt, intent, dt) ? MOVE.sprintMul : 1);
    if (!applyDash(e, body, rt, dt)) {
      rt.rolling = false;
      approachXZ(vel, wishX * speed, wishZ * speed, MOVE.flyAccel * dt);
    }
    vel.y = approach(vel.y, clamp(intent.vertical, -1, 1) * speed, MOVE.flyAccel * dt);
  }

  /** A body in a boat (mode 'sail', set by its owner module) rides on the liquid surface. */
  function updateSail(e: Entity, body: BodyComponent, rt: BodyRuntime, dt: number): void {
    const vel = e.vel;
    rt.sprinting = rt.jumpCut = rt.rolling = false;
    body.dashTime = 0;
    if (immersion > 0) {
      const speed = body.walkSpeed * mulStat(e, 'moveSpeed');
      approachXZ(vel, wishX * speed, wishZ * speed, (wishLen > 0.01 ? MOVE.sailAccel : MOVE.sailDecel) * dt);
      vel.y = approach(vel.y, clamp((immersion - MOVE.sailDraft) * MOVE.buoyancy, -2, MOVE.swimVertical), MOVE.swimVAccel * dt);
    } else {
      approachXZ(vel, 0, 0, MOVE.groundDecel * dt);
      applyGravity(e, body, body.gravityScale, dt);
    }
  }

  function updateDead(e: Entity, body: BodyComponent, rt: BodyRuntime, dt: number): void {
    rt.sprinting = rt.jumpCut = rt.rolling = rt.rising = rt.riseForced = false;
    rt.jumpBuffer = 0;
    body.dashTime = 0;
    const rate = body.onGround ? MOVE.groundDecel * clamp(blockDef(body.groundBlock).friction, 0.03, 2) : MOVE.airDrag;
    approachXZ(e.vel, 0, 0, rate * dt);
    applyGravity(e, body, body.gravityScale || 1, dt);
  }

  // ---------------------------------------------------------------- reactions

  function landed(e: Entity, body: BodyComponent, rt: BodyRuntime, impact: number): void {
    const fallDistance = Math.max(0, body.fallPeakY - e.pos.y);
    sampleLiquid(e.pos.x, e.pos.y, e.pos.z, body.height);
    const cushioned = immersion >= MOVE.waterCushion;
    const extra = fallDistance - MOVE.fallSafeHeight;
    if (extra > 0 && !cushioned && e.vitals && e.vitals.hp > 0) {
      const amount = getStat(e, 'maxHp') * (MOVE.fallDamageBase + extra * MOVE.fallDamagePerBlock);
      game.combat.dealDamage(null, e, { amount, type: 'true', canCrit: false });
    }
    if (e.kind === 'player') events.emit('player:landed', { player: e, fallDistance });
    if (impact > 3 && !cushioned) {
      sfx(e, 'land', clamp(impact / 24, 0.2, 1), groundPitch(e, rt, groundUnder(e.pos.x, e.pos.y, e.pos.z, body.radius)));
      if (impact > 9) vfx(e, 'dust', e.pos.y, clamp(impact / 14, 0.7, 2));
    }
  }

  /** Lava, spikes, cactus and other hurtful blocks damage whatever touches them, in ticks. */
  function contactDamage(e: Entity, body: BodyComponent, rt: BodyRuntime, dt: number): void {
    if (rt.contactTimer > 0) {
      rt.contactTimer -= dt;
      return;
    }
    // Scanning the surrounding blocks every tick for every body is wasteful: a tenth of a second of latency is invisible.
    if ((game.time.tick + e.id) % 6 !== 0 || !e.vitals || e.vitals.hp <= 0) return;
    const pos = e.pos;
    const reach = body.radius + MOVE.contactReach;
    const x1 = Math.floor(pos.x + reach);
    const y1 = Math.floor(pos.y + body.height);
    const z1 = Math.floor(pos.z + reach);
    let worst = 0;
    let liquid = false;
    for (let by = Math.floor(pos.y - MOVE.contactReach); by <= y1; by++) {
      for (let bz = Math.floor(pos.z - reach); bz <= z1; bz++) {
        for (let bx = Math.floor(pos.x - reach); bx <= x1; bx++) {
          const id = world.getBlock(bx, by, bz);
          if (id === B.AIR) continue;
          const damage = blockDef(id).contactDamage;
          if (damage > worst) {
            worst = damage;
            liquid = BLOCK_LIQUID[id] === 1;
          }
        }
      }
    }
    if (worst <= 0) return;
    rt.contactTimer = MOVE.contactInterval;
    game.combat.dealDamage(null, e, { amount: worst * MOVE.contactInterval, type: liquid ? 'fire' : 'physical', canCrit: false });
  }

  function locomotionFor(e: Entity, body: BodyComponent, rt: BodyRuntime): LocomotionAnim {
    switch (body.mode) {
      case 'dead': return 'dead';
      case 'mounted': return 'mounted';
      case 'sail': return 'sail';
      case 'fly': return 'fly';
      case 'swim': return 'swim';
      case 'climb': return 'climb';
      case 'glide': return 'glide';
      default: break;
    }
    if (rt.rolling && body.dashTime > 0) return 'roll';
    if (rt.riseForced) return 'climb';
    if (!body.onGround && body.airTime > 0.08) return e.vel.y > 0 ? 'jump' : 'fall';
    const speed = Math.hypot(e.vel.x, e.vel.z);
    if (speed < 0.3) return 'idle';
    return rt.sprinting ? 'run' : 'walk';
  }

  // ---------------------------------------------------------------- per-body update

  function stepBody(e: Entity, body: BodyComponent, dt: number): void {
    const pos = e.pos;
    let rt = body.rt;
    if (!rt) {
      rt = body.rt = createRuntime();
      // A body that starts in mid-air falls from where it starts.
      body.fallPeakY = pos.y;
    }
    const vel = e.vel;
    const r = body.radius;
    const h = body.height;
    const dead = e.vitals !== undefined && e.vitals.hp <= 0;
    const staggered = e.combat !== undefined && e.combat.stagger > 0;
    const intent: Readonly<MoveIntent> = dead || staggered || !e.intent ? NO_INTENT : e.intent;

    gravityLead = 0;
    if (intent.jump) rt.jumpBuffer = MOVE.jumpBuffer;
    else if (rt.jumpBuffer > 0) rt.jumpBuffer -= dt;
    if (rt.climbLock > 0) rt.climbLock -= dt;
    if (rt.dodgeCooldown > 0) rt.dodgeCooldown -= dt;
    if (rt.recover > 0) rt.recover -= dt;
    if (rt.slide > 0) rt.slide -= dt;

    wishX = intent.x;
    wishZ = intent.z;
    wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1) {
      wishX /= wishLen;
      wishZ /= wishLen;
      wishLen = 1;
    }

    if (!body.noClip && ((game.time.tick + e.id) & 7) === 0 && !boxFree(world, pos.x, pos.y, pos.z, r, h)) unstick(pos, r, h);

    sampleLiquid(pos.x, pos.y, pos.z, h);
    const wasInWater = body.inWater;
    body.inWater = immersion > 0.02;
    body.submerged = immersion >= body.eyeHeight;
    if (body.inWater && !wasInWater && vel.y < -MOVE.splashSpeed) {
      sfx(e, 'splash', clamp(-vel.y / 20, 0.3, 1), 1);
      vfx(e, 'splash', pos.y + immersion, clamp(-vel.y / 10, 0.6, 2));
    }
    if (immersion >= MOVE.waterCushion) body.fallPeakY = pos.y;

    let mode: MoveMode = dead ? 'dead' : body.mode === 'dead' ? 'walk' : body.mode;
    if (mode !== 'dead' && mode !== 'mounted' && mode !== 'sail') {
      if (body.canFly && body.gravityScale === 0) mode = 'fly';
      else {
        const afloat = body.canSwim && immersion > h * (mode === 'swim' ? MOVE.swimExit : MOVE.swimEnter);
        if (mode === 'fly' || mode === 'swim') mode = 'walk';
        // A hold on a wall outranks swimming, so a climber can leave deep water up a bank too high to pull up onto.
        const canReach = !afloat || immersion <= h * MOVE.floatDepth + MOVE.surfaceBand;
        if (mode !== 'climb' && canReach && tryGrab(e, body, rt, intent, afloat)) mode = 'climb';
        if (mode === 'climb' && !updateClimb(e, body, rt, intent, dt)) mode = 'walk';
        if (mode !== 'climb' && afloat) mode = 'swim';
        if (mode === 'walk' && tryOpenGlider(e, body, rt, intent)) mode = 'glide';
        if (mode === 'glide' && !updateGlide(e, body, rt, intent, dt)) mode = 'walk';
      }
    }
    setMode(e, body, mode);

    switch (mode) {
      case 'dead': updateDead(e, body, rt, dt); break;
      case 'fly': updateFly(e, body, rt, intent, dt); break;
      case 'swim': updateSwim(e, body, rt, intent, dt); break;
      case 'sail': updateSail(e, body, rt, dt); break;
      case 'climb':
      case 'glide': break;
      default: updateWalk(e, body, rt, intent, dt);
    }

    const wasGrounded = body.onGround;
    const impact = -vel.y;
    const fromX = pos.x;
    const fromY = pos.y;
    const fromZ = pos.z;
    const dx = vel.x * dt + rt.pushX;
    const dy = (vel.y + gravityLead) * dt;
    const dz = vel.z * dt + rt.pushZ;
    rt.pushX = rt.pushZ = 0;
    if (body.noClip) {
      hitX = hitZ = hitDown = hitUp = false;
      pos.x += dx;
      pos.y += dy;
      pos.z += dz;
    } else {
      move(pos, r, h, dx, dy, dz);
    }
    // While being lifted over a ledge the wall in front must not eat the momentum.
    if (hitX && !rt.rising) vel.x = 0;
    if (hitZ && !rt.rising) vel.z = 0;
    if (hitDown || hitUp) vel.y = 0;
    if (hitUp) rt.rising = rt.riseForced = false;
    // Finish a rise exactly level with the ledge rather than a rounding error below it.
    if (rt.rising && Math.abs(pos.y - rt.riseY) < 1e-6) pos.y = rt.riseY;
    if (mode === 'glide' && (hitX || hitZ)) rt.glideSpeed = Math.hypot(vel.x, vel.z);

    // Walking off a step no higher than the body could step up: hurry down it and stay grounded, so slopes
    // of one block steps are walked, not fallen down a step at a time.
    let descending = false;
    if (wasGrounded && !hitDown && !rt.rising && vel.y <= 0 && (mode === 'walk' || mode === 'mounted') && !body.noClip) {
      descending = sweepY(world, pos.x, pos.y, pos.z, r, h, -body.stepHeight) > -body.stepHeight;
      if (descending) vel.y = Math.min(vel.y, -MOVE.stepDownSpeed);
    }

    body.againstWall = hitX || hitZ || (mode === 'climb' && rt.wallClimb);
    body.onGround = hitDown || descending || (rt.rising && !rt.riseForced);
    if (hitDown) body.groundBlock = groundUnder(pos.x, pos.y, pos.z, r);
    else if (!body.onGround) body.groundBlock = 0;

    if (hitDown && !wasGrounded && body.airTime > 0.1) landed(e, body, rt, impact);

    if (mode === 'swim' || mode === 'climb' || mode === 'fly' || mode === 'sail') {
      body.airTime = 0;
      body.fallPeakY = pos.y;
      body.jumpsUsed = 0;
      rt.airDodged = false;
      rt.coyote = 0;
    } else if (hitDown || descending || rt.rising) {
      body.airTime = 0;
      body.fallPeakY = pos.y;
      body.jumpsUsed = 0;
      rt.airDodged = false;
      rt.coyote = MOVE.coyoteTime;
    } else {
      body.airTime += dt;
      if (rt.coyote > 0) rt.coyote -= dt;
      body.fallPeakY = mode === 'glide' ? pos.y : Math.max(body.fallPeakY, pos.y);
    }

    if (mode !== 'glide' && mode !== 'dead') {
      let face: number | null = null;
      if (mode === 'climb' && rt.wallClimb) face = yawFromDir(rt.wallX, rt.wallZ);
      else if (rt.riseForced) face = yawFromDir(rt.riseDirX, rt.riseDirZ);
      else if (rt.rolling && body.dashTime > 0) face = yawFromDir(body.dashVelX, body.dashVelZ);
      else if (intent.faceYaw !== null) face = intent.faceYaw;
      else if (wishLen > 0.05) face = yawFromDir(wishX, wishZ);
      if (face !== null) e.yaw = wrapAngle(approachAngle(e.yaw, face, MOVE.turnRate * dt));
    }

    const travelled = Math.hypot(pos.x - fromX, pos.z - fromZ);
    if (mode === 'swim') {
      rt.stride += travelled + Math.abs(pos.y - fromY);
      if (rt.stride >= MOVE.swimStride) {
        rt.stride = 0;
        sfx(e, 'swim', 0.4, 0.9 + 0.2 * rand2(e.id, rt.steps++, 3));
      }
    } else if (body.onGround && (mode === 'walk' || mode === 'mounted') && body.dashTime <= 0) {
      rt.stride += travelled;
      if (rt.stride >= MOVE.footstepStride) {
        rt.stride = 0;
        sfx(e, 'footstep', rt.sprinting ? 0.6 : 0.4, groundPitch(e, rt, body.groundBlock));
        if (rt.sprinting) vfx(e, 'footstep_dust', pos.y, 1);
      }
    }

    contactDamage(e, body, rt, dt);

    const visual = e.visual;
    if (visual) {
      const anim = locomotionFor(e, body, rt);
      // Resting poses chosen by AI stay until the body actually moves.
      if (!(anim === 'idle' && (visual.locomotion === 'sit' || visual.locomotion === 'sleep'))) visual.locomotion = anim;
    }
  }

  // ---------------------------------------------------------------- separation

  function separable(e: Entity): BodyComponent | null {
    const body = e.body;
    if (!body || e.removed || !body.pushable || body.noClip || body.dashTime > 0 || body.mode === 'mounted' || body.mode === 'dead') return null;
    return body;
  }

  /** Soft separation: overlapping pushable bodies drift apart, lighter ones giving way more. */
  function separate(list: readonly Entity[], dt: number): void {
    for (let i = 0; i < list.length; i++) {
      const a = list[i] as Entity;
      const ab = separable(a);
      if (!ab) continue;
      nearby.length = 0;
      game.entities.queryRadius(a.pos, ab.radius + 3, undefined, nearby);
      for (let j = 0; j < nearby.length; j++) {
        const b = nearby[j] as Entity;
        if (b.id <= a.id) continue;
        const bb = separable(b);
        if (!bb || a.pos.y >= b.pos.y + bb.height || b.pos.y >= a.pos.y + ab.height) continue;
        let nx = b.pos.x - a.pos.x;
        let nz = b.pos.z - a.pos.z;
        const reach = ab.radius + bb.radius;
        const distSq = nx * nx + nz * nz;
        if (distSq >= reach * reach) continue;
        let dist = Math.sqrt(distSq);
        const overlap = reach - dist;
        if (dist < 1e-4) {
          // Exactly on top of each other: pick a repeatable direction from the ids.
          const angle = rand2(a.id, b.id, 11) * Math.PI * 2;
          nx = Math.cos(angle);
          nz = Math.sin(angle);
          dist = 1;
        }
        const amount = Math.min(overlap * MOVE.separationRate * dt, MOVE.separationMaxSpeed * dt) / dist;
        const massA = ab.radius * ab.radius * ab.height;
        const massB = bb.radius * bb.radius * bb.height;
        const shareA = massB / (massA + massB);
        const art = ab.rt ?? (ab.rt = createRuntime());
        const brt = bb.rt ?? (bb.rt = createRuntime());
        art.pushX -= nx * amount * shareA;
        art.pushZ -= nz * amount * shareA;
        brt.pushX += nx * amount * (1 - shareA);
        brt.pushZ += nz * amount * (1 - shareA);
      }
    }
  }

  // ---------------------------------------------------------------- system and API

  const api: System & PhysicsApi = {
    name: 'physics',

    update(dt: number): void {
      const list = game.entities.all();
      separate(list, dt);
      for (let i = 0; i < list.length; i++) {
        const e = list[i] as Entity;
        const body = e.body;
        // Unloaded terrain reads as solid, so a body there is frozen until its chunk arrives.
        if (!body || e.removed || !world.isLoaded(e.pos.x, e.pos.z)) continue;
        stepBody(e, body, dt);
      }
    },

    teleport(e: Entity, pos: Vec3): void {
      e.pos.x = e.prevPos.x = pos.x;
      e.pos.y = e.prevPos.y = pos.y;
      e.pos.z = e.prevPos.z = pos.z;
      e.vel.x = e.vel.y = e.vel.z = 0;
      const body = e.body;
      if (!body) return;
      body.fallPeakY = pos.y;
      body.airTime = 0;
      body.dashTime = 0;
      body.jumpsUsed = 0;
      body.onGround = false;
      if (body.mode === 'climb' || body.mode === 'glide') setMode(e, body, 'walk');
      const rt = body.rt;
      if (rt) {
        rt.rising = rt.riseForced = rt.rolling = rt.jumpCut = false;
        rt.jumpBuffer = rt.coyote = rt.pushX = rt.pushZ = rt.slide = 0;
      }
    },

    applyImpulse(e: Entity, ix: number, iy: number, iz: number): void {
      e.vel.x += ix;
      e.vel.y += iy;
      e.vel.z += iz;
      const body = e.body;
      if (!body) return;
      const rt = body.rt ?? (body.rt = createRuntime());
      rt.slide = MOVE.slideTime;
      if (body.mode === 'climb') setMode(e, body, 'walk');
      if (iy > 0) {
        body.onGround = false;
        rt.coyote = 0;
        rt.rising = rt.riseForced = rt.jumpCut = false;
      }
    },

    dash(e: Entity, dirX: number, dirZ: number, speed: number, duration: number): void {
      const body = e.body;
      if (!body || duration <= 0) return;
      const rt = body.rt ?? (body.rt = createRuntime());
      let len = Math.hypot(dirX, dirZ);
      if (len < 1e-6) {
        dirX = -Math.sin(e.yaw);
        dirZ = -Math.cos(e.yaw);
        len = 1;
      }
      body.dashVelX = (dirX / len) * speed;
      body.dashVelZ = (dirZ / len) * speed;
      body.dashTime = duration;
      rt.rolling = false;
      if (rt.riseForced) rt.rising = rt.riseForced = false;
      if (body.mode === 'climb' || body.mode === 'glide') setMode(e, body, 'walk');
      // Flatten the arc so a dash in the air travels as far as one on the ground.
      if (!body.onGround) e.vel.y = clamp(e.vel.y, -4, 3);
    },

    dodge(e: Entity, dirX: number, dirZ: number): boolean {
      const body = e.body;
      if (!body) return false;
      const rt = body.rt ?? (body.rt = createRuntime());
      const mode = body.mode;
      if (mode !== 'walk' && mode !== 'climb' && mode !== 'glide') return false;
      if (body.dashTime > 0 || rt.dodgeCooldown > 0 || rt.riseForced) return false;
      if ((e.vitals && e.vitals.hp <= 0) || (e.combat && e.combat.stagger > 0)) return false;
      const grounded = mode === 'walk' && (body.onGround || rt.rising || rt.coyote > 0);
      if (!grounded && rt.airDodged) return false;
      if (!spendStamina(e, MOVE.rollCost)) return false;
      if (!grounded) rt.airDodged = true;
      api.dash(e, dirX, dirZ, MOVE.rollSpeed, MOVE.rollTime);
      rt.rolling = true;
      rt.dodgeCooldown = MOVE.rollTime + MOVE.rollCooldown;
      rt.jumpBuffer = 0;
      if (e.combat) e.combat.iframes = Math.max(e.combat.iframes, MOVE.rollIframes);
      if (e.visual) e.visual.locomotion = 'roll';
      sfx(e, 'roll', 0.6, 1);
      if (grounded) vfx(e, 'dust', e.pos.y, 1);
      return true;
    },

    isBoxFree(pos: Vec3, radius: number, height: number): boolean {
      return boxFree(world, pos.x, pos.y, pos.z, radius, height);
    },

    findStandable(x: number, z: number, nearY?: number, radius = 0.35, height = 1.8): Vec3 | null {
      if (!world.isLoaded(x, z)) return null;
      const fx = Math.floor(x);
      const fz = Math.floor(z);
      const cx = fx + 0.5;
      const cz = fz + 0.5;
      for (let y = Math.floor(nearY ?? world.topSolidY(x, z) + 1); y >= 1; y--) {
        if (BLOCK_SOLID[world.getBlock(fx, y - 1, fz)] === 1 && boxFree(world, cx, y, cz, radius, height)) return { x: cx, y, z: cz };
      }
      return null;
    },
  };
  return api;
}
