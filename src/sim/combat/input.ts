import type { Entity } from '../../core/entity';
import type { Action } from '../../core/input';
import { type Vec3, dirFromYawPitch, forwardFromYaw } from '../../core/math';
import { abilities, classes, items } from '../../content';
import { type Ctx, type UseBlocker, canHitTarget, centerY, chestY, heightOf, living, radiusOf } from './shared';
import type { AbilityDef, ActiveAction } from './types';

/** Seconds a press is remembered while the character is busy. */
const INPUT_BUFFER = 0.25;
/** Blocks the crosshair ray reaches. */
const AIM_RANGE = 60;
/** How much bigger than its body a target is for the crosshair. */
const AIM_ASSIST = 0.3;
/** Largest angle (radians) between the crosshair and a target for abilities that need one. */
const SOFT_TARGET = 0.14;
const ERROR_SOUND_GAP = 0.4;
const ERROR_TOAST_GAP = 2;

/** Checked in this order when several buttons go down in the same tick. */
const BUTTONS: readonly Action[] = ['ultimate', 'ability3', 'ability2', 'ability1', 'special', 'attack'];
const LOADOUT_SLOT: Partial<Record<Action, number>> = { ability1: 0, ability2: 1, ability3: 2, ultimate: 3 };

type Attempt = UseBlocker | 'none' | null;

/** Turns the local player's buttons into abilities: the basic chain, the special, the loadout, aiming and input buffering. */
export function installInput(ctx: Ctx): { update(dt: number): void } {
  const game = ctx.game;
  const input = game.input;
  const candidates: Entity[] = [];
  let buffered: Action | null = null;
  let bufferTime = 0;
  /** Button that keeps the current charged or held action going. */
  let heldBy: Action | null = null;
  /** The action the buttons started. Only that one follows the crosshair; abilities started through the API keep their aim. */
  let own: ActiveAction | null = null;
  let ownButton: Action = 'attack';
  let soundGap = 0;
  let toastGap = 0;
  // Result of the last `aim` call.
  const aimDir = { x: 0, y: 0, z: -1 };
  const aimPoint = { x: 0, y: 0, z: 0 };
  let aimHasPoint = false;
  let aimTarget: number | null = null;

  /** First ability of the basic chain: the weapon's if it grants one, otherwise the class's. */
  function chainStart(p: Entity): AbilityDef | undefined {
    const classKey = p.player?.classKey;
    return (
      abilities.find(items.find(p.inventory?.equipment.mainhand?.key)?.basicAbility) ??
      abilities.find(classes.find(classKey)?.basicAbility) ??
      abilities.all().find((a) => a.kind === 'basic' && a.classKey === classKey)
    );
  }

  function abilityFor(p: Entity, button: Action): AbilityDef | undefined {
    const pc = p.player;
    const c = p.combat;
    if (!pc || !c) return undefined;
    if (button === 'special') return abilities.find(classes.find(pc.classKey)?.specialAbility);
    if (button !== 'attack') return abilities.find(pc.loadout[LOADOUT_SLOT[button] ?? -1]);
    const start = chainStart(p);
    if (!start || c.comboTimer <= 0) return start;
    let def = start;
    for (let i = 0; i < c.combo; i++) {
      const next = abilities.find(def.next);
      if (!next) return start;
      def = next;
    }
    return def;
  }

  /** Abilities that go where the crosshair points; everything else follows the camera's heading. */
  function ranged(def: AbilityDef): boolean {
    for (const e of def.effects) {
      if (e.type === 'projectile' || e.type === 'leap' || (e.type === 'aoe' && e.at !== 'self') || (e.type === 'status' && e.target === 'target')) return true;
    }
    return false;
  }

  /** Distance along a ray at which it enters an entity's (slightly enlarged) box, or -1. */
  function rayHit(e: Entity, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
    const r = radiusOf(e) + AIM_ASSIST;
    let near = 0;
    let far = Infinity;
    for (let axis = 0; axis < 3; axis++) {
      const o = axis === 0 ? ox : axis === 1 ? oy : oz;
      const d = axis === 0 ? dx : axis === 1 ? dy : dz;
      const lo = axis === 0 ? e.pos.x - r : axis === 1 ? e.pos.y - AIM_ASSIST : e.pos.z - r;
      const hi = axis === 0 ? e.pos.x + r : axis === 1 ? e.pos.y + heightOf(e) + AIM_ASSIST : e.pos.z + r;
      if (Math.abs(d) < 1e-9) {
        if (o < lo || o > hi) return -1;
        continue;
      }
      const a = (lo - o) / d;
      const b = (hi - o) / d;
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
      if (near > far) return -1;
    }
    return near;
  }

  /**
   * Work out where an ability used now would go. Ranged abilities aim at the point under the crosshair
   * (terrain or an enemy, up to AIM_RANGE) and fly there from the character's chest. Everything else goes
   * where the character faces: for attack and special that is the camera's heading, which the player
   * controller turns the character to while those buttons are held.
   */
  function aim(p: Entity, def: AbilityDef, button: Action): void {
    aimHasPoint = false;
    aimTarget = null;
    if (!ranged(def)) {
      const f = forwardFromYaw(button === 'attack' || button === 'special' ? input.cameraYaw : p.yaw);
      aimDir.x = f.x;
      aimDir.y = 0;
      aimDir.z = f.z;
      return;
    }
    let dx = input.aimDir.x;
    let dy = input.aimDir.y;
    let dz = input.aimDir.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) {
      const f = dirFromYawPitch(input.cameraYaw, input.cameraPitch);
      dx = f.x;
      dy = f.y;
      dz = f.z;
    } else {
      dx /= len;
      dy /= len;
      dz /= len;
    }
    const cx = p.pos.x;
    const cy = chestY(p);
    const cz = p.pos.z;
    // Start level with the character, so nothing between the camera and the character is aimed at.
    const skip = Math.max(0, (cx - input.aimOrigin.x) * dx + (cy - input.aimOrigin.y) * dy + (cz - input.aimOrigin.z) * dz);
    const ox = input.aimOrigin.x + dx * skip;
    const oy = input.aimOrigin.y + dy * skip;
    const oz = input.aimOrigin.z + dz * skip;
    const wall = game.world.raycast({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }, AIM_RANGE, 'solid');
    let reach = wall ? wall.dist : AIM_RANGE;

    let soft: number | null = null;
    let softAngle = SOFT_TARGET;
    candidates.length = 0;
    game.entities.queryRadius({ x: ox + dx * reach * 0.5, y: oy + dy * reach * 0.5, z: oz + dz * reach * 0.5 }, reach * 0.5 + 4, undefined, candidates);
    for (let i = 0; i < candidates.length; i++) {
      const e = candidates[i] as Entity;
      if (!canHitTarget(p, 'player', e, null) || ctx.flag(e, 'stealth')) continue;
      const t = rayHit(e, ox, oy, oz, dx, dy, dz);
      if (t >= 0 && t < reach) {
        reach = t;
        aimTarget = e.id;
        continue;
      }
      const ex = e.pos.x - ox;
      const ey = centerY(e) - oy;
      const ez = e.pos.z - oz;
      const d = Math.hypot(ex, ey, ez);
      const along = ex * dx + ey * dy + ez * dz;
      if (along <= 0 || d > Math.max(def.range, 8)) continue;
      const angle = Math.acos(Math.min(1, along / d));
      if (angle < softAngle) {
        softAngle = angle;
        soft = e.id;
      }
    }
    if (aimTarget === null) aimTarget = soft;

    aimHasPoint = true;
    aimPoint.x = ox + dx * reach;
    aimPoint.y = oy + dy * reach;
    aimPoint.z = oz + dz * reach;
    const tx = aimPoint.x - cx;
    const ty = aimPoint.y - cy;
    const tz = aimPoint.z - cz;
    const dist = Math.hypot(tx, ty, tz);
    // A point right on top of the character gives no usable direction: fall back to the crosshair's.
    if (dist > 1.5) {
      aimDir.x = tx / dist;
      aimDir.y = ty / dist;
      aimDir.z = tz / dist;
    } else {
      aimDir.x = dx;
      aimDir.y = dy;
      aimDir.z = dz;
    }
  }

  function tryUse(p: Entity, button: Action): Attempt {
    const def = abilityFor(p, button);
    if (!def) return 'none';
    const blocker = ctx.useBlocker(p, def);
    if (blocker) return blocker;
    aim(p, def, button);
    if (aimTarget === null && def.tags && def.tags.includes('target')) return 'disabled';
    const holdable = def.charge !== undefined || def.hold !== undefined;
    if (!ctx.startAbility(p, def, aimDir, aimTarget, aimHasPoint ? aimPoint : null, holdable ? true : undefined)) return 'busy';
    own = p.combat ? p.combat.action : null;
    ownButton = button;
    if (holdable) heldBy = button;
    return null;
  }

  /** Keep an action that is still winding up (or a held stance) pointed where the player is looking. */
  function track(p: Entity, a: ActiveAction, def: AbilityDef): void {
    aim(p, def, ownButton);
    a.aim.x = aimDir.x;
    a.aim.y = aimDir.y;
    a.aim.z = aimDir.z;
    if (!aimHasPoint) return;
    const point: Vec3 = a.point ?? (a.point = { x: 0, y: 0, z: 0 });
    point.x = aimPoint.x;
    point.y = aimPoint.y;
    point.z = aimPoint.z;
  }

  function feedback(reason: UseBlocker): void {
    if (soundGap <= 0) {
      soundGap = ERROR_SOUND_GAP;
      game.events.emit('sfx', { name: 'ui_error', volume: 0.4 });
    }
    if ((reason === 'mana' || reason === 'stamina') && toastGap <= 0) {
      toastGap = ERROR_TOAST_GAP;
      game.events.emit('ui:toast', { text: reason === 'mana' ? 'Not enough mana' : 'Not enough stamina', kind: 'warn' });
    }
  }

  return {
    update(dt: number): void {
      const p = game.player;
      const c = p?.combat;
      if (!p || !c || !p.player) return;
      if (soundGap > 0) soundGap -= dt;
      if (toastGap > 0) toastGap -= dt;

      const a = c.action;
      if (input.blocked || !living(p)) {
        buffered = null;
        heldBy = null;
        if (a && a.held) a.held = false;
        return;
      }
      if (a) {
        if (a.held && (heldBy === null || !input.held[heldBy])) {
          a.held = false;
          heldBy = null;
        }
        const def = a === own ? abilities.find(a.ability) : undefined;
        if (def && (a.phase === 'windup' || (def.hold && a.phase === 'active'))) track(p, a, def);
      } else {
        heldBy = null;
        own = null;
      }

      for (const button of BUTTONS) {
        if (!input.pressed[button]) continue;
        buffered = button;
        bufferTime = INPUT_BUFFER;
        break;
      }
      if (buffered === null) {
        // Holding attack keeps the chain going, and holding a stance button raises it again once free.
        if (c.action || c.stagger > 0) return;
        if (input.held.attack) tryUse(p, 'attack');
        else if (input.held.special && abilityFor(p, 'special')?.hold) tryUse(p, 'special');
        return;
      }

      // Another button drops a held stance so its ability can come out.
      if (a && a.held && buffered !== heldBy && a.phase === 'active') {
        a.held = false;
        heldBy = null;
      }
      const result = tryUse(p, buffered);
      if (result === 'busy') {
        bufferTime -= dt;
        if (bufferTime <= 0) buffered = null;
        return;
      }
      buffered = null;
      if (result !== null && result !== 'none') feedback(result);
    },
  };
}
