import { type Entity, isAlive } from '../../core/entity';
import type { Game } from '../../core/game';
import type { Action } from '../../core/input';
import { type Vec3, TAU, forwardFromYaw } from '../../core/math';
import type { CreatureDef } from '../creatures/types';
import { MOVE } from '../physics/tuning';
import type { MoveMode } from '../physics/types';
import { getStat, setStatMods } from '../stats/stats';
import { RIDE, rideSpeed, seatHeight } from './tuning';

/**
 * RIDING. The mount does the moving: the rider's movement intent is handed to it before physics runs,
 * and `follow`, which runs after everything else in the tick, puts the rider on its back. Both end the
 * tick at matching positions, so they interpolate as one. The rider's own body is weightless and passes
 * through terrain meanwhile; the mount's body does the colliding.
 */
export interface Riding {
  mounted(): boolean;
  mount(rider: Entity, pet: Entity, def: CreatureDef): void;
  /** Get off beside the mount, or keep the position and speed ('air') to jump, climb or glide from the saddle. */
  dismount(how?: 'ground' | 'air'): void;
  /** Before AI and physics: hand the controls over and check everything that ends a ride. */
  steer(): void;
  /** After every other system: seat the rider. */
  follow(): void;
  /** Forget the ride without moving anyone, and make a rider's body ordinary again (after loading). */
  reset(rider: Entity | null): void;
}

const MOD = 'pet:ride';
const ATTACKS: readonly Action[] = ['attack', 'special', 'ability1', 'ability2', 'ability3', 'ultimate'];
/** A rider this far from where the saddle left them was moved by something else: a waystone, a respawn, a script. */
const MOVED = 4;

export function createRiding(game: Game): Riding {
  let rider: Entity | null = null;
  let pet: Entity | null = null;
  let def: CreatureDef | null = null;
  let seat = 0;
  let jumpSpeed = 0;
  let speedPct = 0;

  function setMode(e: Entity, mode: MoveMode): void {
    const body = e.body;
    if (!body || body.mode === mode) return;
    const previous = body.mode;
    body.mode = mode;
    game.events.emit('player:modeChanged', { player: e, mode, previous });
  }

  function release(e: Entity): void {
    if (!e.body) return;
    e.body.noClip = false;
    e.body.gravityScale = 1;
    if (e.body.mode === 'mounted') setMode(e, 'walk');
  }

  function mount(e: Entity, animal: Entity, kind: CreatureDef): void {
    if (!e.body || !animal.body) return;
    rider = e;
    pet = animal;
    def = kind;
    seat = seatHeight(kind);
    jumpSpeed = animal.body.jumpSpeed;
    animal.body.jumpSpeed = RIDE.jumpSpeed;
    speedPct = rideSpeed(kind) / (animal.body.walkSpeed * MOVE.sprintMul) - 1;
    setStatMods(animal, MOD, [{ stat: 'moveSpeed', pct: speedPct }]);
    e.body.noClip = true;
    e.body.gravityScale = 0;
    e.vel.x = e.vel.y = e.vel.z = 0;
    animal.yaw = e.yaw;
    setMode(e, 'mounted');
    sit(e, animal);
    game.events.emit('sfx', { name: 'jump', pos: animal.pos, volume: 0.6 });
    game.events.emit('pet:mounted', { player: e, pet: animal, mounted: true });
  }

  const wet = (p: Vec3): boolean => game.world.isLiquid(Math.floor(p.x), Math.floor(p.y + 0.4), Math.floor(p.z));

  /** A free spot next to the mount: at its sides first, then behind and in front, then on top of it. */
  function besideMount(e: Entity, animal: Entity): Vec3 {
    const r = e.body?.radius ?? 0.35;
    const h = e.body?.height ?? 1.8;
    const pos = animal.pos;
    const reach = (animal.body?.radius ?? 0.5) + r + 0.25;
    if (!wet(pos)) {
      for (const turn of [0.25, -0.25, 0.375, -0.375, 0.5, 0.125, -0.125, 0]) {
        const f = forwardFromYaw(animal.yaw + turn * TAU);
        const spot = { x: pos.x + f.x * reach, y: pos.y, z: pos.z + f.z * reach };
        const ground = game.physics.findStandable(spot.x, spot.z, pos.y + 1.1, r, h);
        if (!ground || Math.abs(ground.y - pos.y) > 1.2 || wet(ground)) continue;
        // The exact spot reads better than the middle of its block, where there is room for it.
        spot.y = ground.y;
        if (!game.physics.isBoxFree(spot, r, h)) spot.x = ground.x;
        if (!game.physics.isBoxFree(spot, r, h)) spot.z = ground.z;
        return spot;
      }
    }
    for (const lift of [Math.max(0, seat), 0, 0.5, 1]) {
      const spot = { x: pos.x, y: pos.y + lift, z: pos.z };
      if (game.physics.isBoxFree(spot, r, h)) return spot;
    }
    return game.physics.findStandable(pos.x, pos.z, pos.y + 4, r, h) ?? { x: pos.x, y: pos.y, z: pos.z };
  }

  function dismount(how: 'ground' | 'air' = 'ground'): void {
    const e = rider;
    const animal = pet;
    if (!e || !animal) return;
    rider = pet = def = null;
    release(e);
    const intent = animal.intent;
    if (intent) {
      intent.x = intent.z = intent.vertical = 0;
      intent.jump = intent.jumpHeld = intent.sprint = false;
    }
    if (animal.body) animal.body.jumpSpeed = jumpSpeed;
    setStatMods(animal, MOD, []);
    const vx = animal.vel.x;
    const vy = animal.vel.y;
    const vz = animal.vel.z;
    const free = how === 'air' && e.body && game.physics.isBoxFree(e.pos, e.body.radius, e.body.height);
    if (!free) game.physics.teleport(e, besideMount(e, animal));
    else {
      e.vel.x = vx;
      e.vel.y = vy;
      e.vel.z = vz;
      if (e.body) e.body.airTime = 0.2;
    }
    if (e.body) e.body.fallPeakY = e.pos.y;
    game.events.emit('pet:mounted', { player: e, pet: animal, mounted: false });
  }

  /** Something else moved the rider: bring the mount along, or let go when there is no room for it. */
  function catchUp(e: Entity, animal: Entity): boolean {
    const dx = e.pos.x - animal.pos.x;
    const dy = e.pos.y - (animal.pos.y + seat);
    const dz = e.pos.z - animal.pos.z;
    if (dx * dx + dy * dy + dz * dz < MOVED * MOVED) return true;
    const body = animal.body;
    const to = { x: e.pos.x, y: e.pos.y, z: e.pos.z };
    if (body && (!game.world.isLoaded(to.x, to.z) || game.physics.isBoxFree(to, body.radius, body.height))) {
      game.physics.teleport(animal, to);
      return true;
    }
    rider = pet = def = null;
    release(e);
    if (animal.body) animal.body.jumpSpeed = jumpSpeed;
    setStatMods(animal, MOD, []);
    game.physics.teleport(e, to);
    game.events.emit('pet:mounted', { player: e, pet: animal, mounted: false });
    return false;
  }

  function steer(): void {
    const e = rider;
    const animal = pet;
    if (!e || !animal) return;
    const body = animal.body;
    const from = e.intent;
    const to = animal.intent;
    if (!body || !from || !to || animal.removed || !isAlive(animal) || !isAlive(e)) {
      dismount();
      return;
    }
    // Another module changed how the rider moves: let them go where they are.
    if (e.body?.mode !== 'mounted') {
      dismount('air');
      return;
    }
    if (!catchUp(e, animal)) return;
    const input = game.input;
    const attacks = !input.blocked && !e.player?.flags.buildMode && ATTACKS.some((a) => input.pressed[a]);
    if (attacks || e.combat?.action || (e.combat && e.combat.stagger > 0)) {
      dismount();
      return;
    }
    if (body.mode === 'swim' && def?.locomotion !== 'swimming' && def?.locomotion !== 'amphibious') {
      dismount();
      return;
    }
    // A jump in mid-air leaves the saddle: onto the wall in front, or into the glider.
    const airborne = !body.onGround && body.airTime > 0.2;
    if (airborne && from.jump && (body.againstWall || game.progression.unlockTier(e, 'glider') > 0)) {
      dismount('air');
      return;
    }
    to.x = from.x;
    to.z = from.z;
    to.sprint = from.sprint;
    to.jump = from.jump;
    to.jumpHeld = from.jumpHeld;
    to.vertical = 0;
    to.faceYaw = null;
    from.x = from.z = from.vertical = 0;
    from.jump = from.jumpHeld = from.sprint = from.glide = from.climb = false;
    from.faceYaw = null;
    e.vel.x = e.vel.y = e.vel.z = 0;
  }

  function follow(): void {
    if (rider && pet && rider.body?.mode === 'mounted' && catchUp(rider, pet)) sit(rider, pet);
  }

  function sit(e: Entity, animal: Entity): void {
    if (!e.body || !animal.body) return;
    e.pos.x = animal.pos.x;
    e.pos.y = animal.pos.y + seat;
    e.pos.z = animal.pos.z;
    e.yaw = animal.yaw;
    e.vel.x = animal.vel.x;
    e.vel.y = animal.vel.y;
    e.vel.z = animal.vel.z;
    e.body.onGround = animal.body.onGround;
    e.body.airTime = 0;
    e.body.fallPeakY = e.pos.y;
    if (e.visual) e.visual.locomotion = 'mounted';
  }

  return {
    mounted: () => rider !== null,
    mount, dismount, steer, follow,
    reset(e: Entity | null): void {
      rider = pet = def = null;
      if (e?.body && (e.body.mode === 'mounted' || e.body.noClip)) release(e);
    },
  };
}

/** A direct hit hard enough to throw a rider. */
export const throwsRider = (rider: Entity, amount: number): boolean => amount >= getStat(rider, 'maxHp') * RIDE.hardHit;
