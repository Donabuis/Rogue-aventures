/**
 * Procedural animation. Pure math, no three.js: every rig archetype has an animator that writes a
 * pose (rotation, offset and scale per part) from the simulation's locomotion state and one-shot
 * action clip. The PoseController owns the per-entity state (cycle phase, cross-fades, landing).
 *
 * Rotation conventions (radians, model space, front is -Z):
 *   rx > 0  swings a hanging limb forward, pitches a nose up, leans an upright part backward
 *   ry > 0  turns left (counter-clockwise seen from above)
 *   rz > 0  leans an upright part to the left, raises a right-hand wing, lowers a left-hand one
 */
import type { LocomotionAnim } from '../../../core/entity';
import type { AnimParams, Archetype, Rig } from './voxel';

/** Floats per pose slot: rx, ry, rz, px, py, pz, sx, sy, sz. Slot 0 is the model root, slot i + 1 is part i. */
export const POSE_STRIDE = 9;
const RX = 0;
const RY = 1;
const RZ = 2;
const PX = 3;
const PY = 4;
const PZ = 5;
const SX = 6;
const SY = 7;
const SZ = 8;
const PI = Math.PI;
const TAU = PI * 2;

export const LOCOMOTIONS: readonly LocomotionAnim[] = [
  'idle', 'walk', 'run', 'jump', 'fall', 'swim', 'climb', 'glide', 'roll', 'mounted', 'sail', 'fly', 'sit', 'sleep', 'dead',
];

export const ACTION_NAMES = [
  'slash1', 'slash2', 'slash3', 'heavy', 'thrust', 'spin', 'shoot', 'cast', 'cast_up', 'block', 'hurt', 'eat', 'interact',
  'bite', 'slam', 'roar',
] as const;

const A_NONE = 0;
const A_SLASH1 = 1;
const A_SLASH2 = 2;
const A_SLASH3 = 3;
const A_HEAVY = 4;
const A_THRUST = 5;
const A_SPIN = 6;
const A_SHOOT = 7;
const A_CAST = 8;
const A_CAST_UP = 9;
const A_BLOCK = 10;
const A_HURT = 11;
const A_EAT = 12;
const A_INTERACT = 13;
const A_BITE = 14;
const A_SLAM = 15;
const A_ROAR = 16;
const A_GENERIC = 17;

const ACTION_IDS = new Map<string, number>(ACTION_NAMES.map((n, i) => [n, i + 1]));
/** Numeric id of an action clip. Unknown names map to the generic swing. */
export const actionId = (name: string | null | undefined): number => (name ? ACTION_IDS.get(name) ?? A_GENERIC : A_NONE);

// Creatures share a smaller vocabulary: every clip name maps to one of these classes.
const C_SWING = 0;
const C_HEAVY = 1;
const C_LUNGE = 2;
const C_SPIN = 3;
const C_RANGED = 4;
const C_CHANNEL = 5;
const C_GUARD = 6;
const C_HURT = 7;
const C_EAT = 8;
const ACTION_CLASS = [
  C_SWING, C_SWING, C_SWING, C_SWING, C_HEAVY, C_LUNGE, C_SPIN, C_RANGED, C_RANGED, C_CHANNEL, C_GUARD, C_HURT, C_EAT, C_EAT,
  C_LUNGE, C_HEAVY, C_CHANNEL, C_SWING,
];

/**
 * Part names each archetype's animator drives, in the order its code indexes them. Missing parts
 * are skipped. Names starting with '@' are virtual slots appended after the real parts: '@handR'
 * and '@handL' carry, in their rx channel, how much a held item is raised to its carry angle
 * (1 while idle or travelling, 0 while an attack needs the weapon in line with the swing).
 */
export const ARCHETYPE_ROLES: Record<Archetype, readonly string[]> = {
  humanoid: ['torso', 'head', 'armL', 'armR', 'legL', 'legR', 'tail', 'wingL', 'wingR', 'jaw', '@handR', '@handL'],
  brute: ['torso', 'head', 'armL', 'armR', 'legL', 'legR', 'tail', 'wingL', 'wingR', 'jaw', '@handR', '@handL'],
  quadruped: ['body', 'head', 'legFL', 'legFR', 'legBL', 'legBR', 'tail', 'jaw', 'neck', 'wingL', 'wingR', 'tail2'],
  drake: ['body', 'head', 'legFL', 'legFR', 'legBL', 'legBR', 'tail', 'jaw', 'neck', 'wingL', 'wingR', 'tail2'],
  bird: ['body', 'head', 'wingL', 'wingR', 'tail', 'legL', 'legR'],
  blob: ['body', 'core'],
  arachnid: ['body', 'head', 'legL1', 'legL2', 'legL3', 'legL4', 'legR1', 'legR2', 'legR3', 'legR4', 'tail', 'clawL', 'clawR', 'tail2'],
  crab: ['body', 'head', 'legL1', 'legL2', 'legL3', 'legL4', 'legR1', 'legR2', 'legR3', 'legR4', 'tail', 'clawL', 'clawR', 'tail2'],
  serpent: ['body', 'head', 'seg1', 'seg2', 'seg3', 'seg4', 'seg5', 'seg6', 'finL', 'finR', 'jaw'],
  wisp: ['core', 'bit0', 'bit1', 'bit2', 'bit3', 'bit4', 'bit5', 'shell'],
  plant: ['base', 'stem', 'head', 'leafL', 'leafR', 'jaw', 'footL', 'footR'],
  static: [],
};

const isVirtual = (role: string): boolean => role.startsWith('@');

/** Number of virtual pose slots an archetype appends after the model's parts. */
export function virtualSlotCount(archetype: Archetype): number {
  let n = 0;
  for (const role of ARCHETYPE_ROLES[archetype]) if (isVirtual(role)) n++;
  return n;
}

/** Floats needed for a pose of a model with `partCount` parts. */
export const poseSize = (archetype: Archetype, partCount: number): number => (partCount + 1 + virtualSlotCount(archetype)) * POSE_STRIDE;

/** Pose slot of a virtual role ('@handR') for a model with `partCount` parts, or -1 when the archetype has none. */
export function virtualSlot(archetype: Archetype, role: string, partCount: number): number {
  let n = 0;
  for (const r of ARCHETYPE_ROLES[archetype]) {
    if (!isVirtual(r)) continue;
    if (r === role) return partCount + 1 + n;
    n++;
  }
  return -1;
}

/** Pose slot of every role of an archetype in a rig (-1 when the model has no such part). */
export function resolveRoles(archetype: Archetype, rig: Rig): Int16Array {
  const roles = ARCHETYPE_ROLES[archetype];
  const out = new Int16Array(roles.length);
  for (let i = 0; i < roles.length; i++) {
    const role = roles[i] as string;
    if (isVirtual(role)) {
      out[i] = virtualSlot(archetype, role, rig.names.length);
      continue;
    }
    const idx = rig.names.indexOf(role);
    out[i] = idx < 0 ? -1 : idx + 1;
  }
  return out;
}

/** Everything an animator may read. One shared instance is refilled per entity. */
export interface AnimInput {
  loco: LocomotionAnim;
  /** Seconds, continuous, for idle motion. */
  time: number;
  /** Locomotion cycle phase in radians, advanced by distance travelled. */
  phase: number;
  /** Horizontal speed relative to the model's run speed, 0..1. */
  speedN: number;
  /** 0 walking .. 1 running, smoothed. */
  run: number;
  /** Vertical speed, blocks per second. */
  vy: number;
  /** Seconds since the locomotion state last changed. */
  stateTime: number;
  action: number;
  /** Action progress 0..1 and seconds. */
  u: number;
  actionT: number;
  /** Per-entity constant in 0..1 so neighbours do not move in unison. */
  seed: number;
  /** Off the ground under its own power (flyers). */
  airborne: boolean;
  params: AnimParams;
}

export type Animator = (p: Float32Array, r: Int16Array, a: AnimInput) => void;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Progress of u through [a, b], clamped. */
const seg = (u: number, a: number, b: number): number => clamp01((u - a) / (b - a));
const ss = (x: number): number => x * x * (3 - 2 * x);
const easeOut = (x: number): number => 1 - (1 - x) * (1 - x);
/** Fade-in / fade-out weight of an action over its normalized time. */
const envelope = (u: number, inEnd = 0.12, outStart = 0.78): number => ss(seg(u, 0, inEnd)) * (1 - ss(seg(u, outStart, 1)));
const wrapPi = (a: number): number => {
  a = (a + PI) % TAU;
  if (a < 0) a += TAU;
  return a - PI;
};

function rot(p: Float32Array, i: number, x: number, y: number, z: number): void {
  if (i < 0) return;
  const o = i * POSE_STRIDE;
  p[o + RX] = x;
  p[o + RY] = y;
  p[o + RZ] = z;
}
function rotAdd(p: Float32Array, i: number, x: number, y: number, z: number): void {
  if (i < 0) return;
  const o = i * POSE_STRIDE;
  p[o + RX] += x;
  p[o + RY] += y;
  p[o + RZ] += z;
}
/** Blend a part's rotation towards a target by weight w. */
function mix(p: Float32Array, i: number, x: number, y: number, z: number, w: number): void {
  if (i < 0) return;
  const o = i * POSE_STRIDE;
  p[o + RX] += (x - (p[o + RX] as number)) * w;
  p[o + RY] += (y - (p[o + RY] as number)) * w;
  p[o + RZ] += (z - (p[o + RZ] as number)) * w;
}
function move(p: Float32Array, i: number, x: number, y: number, z: number): void {
  if (i < 0) return;
  const o = i * POSE_STRIDE;
  p[o + PX] += x;
  p[o + PY] += y;
  p[o + PZ] += z;
}
function scale(p: Float32Array, i: number, x: number, y: number, z: number): void {
  if (i < 0) return;
  const o = i * POSE_STRIDE;
  p[o + SX] *= x;
  p[o + SY] *= y;
  p[o + SZ] *= z;
}
/** Squash (s < 1) or stretch (s > 1) along Y while roughly preserving volume. */
function squash(p: Float32Array, i: number, s: number): void {
  const side = 1 / Math.sqrt(Math.max(0.05, s));
  scale(p, i, side, s, side);
}
/** Pitch the whole model about its centre instead of its feet. */
function pitchAboutCenter(p: Float32Array, angle: number, centerY: number): void {
  p[RX] += angle;
  p[PY] += centerY * (1 - Math.cos(angle));
  p[PZ] -= centerY * Math.sin(angle);
}

/** Reset a pose to the rest position. */
export function resetPose(p: Float32Array): void {
  for (let o = 0; o < p.length; o += POSE_STRIDE) {
    p[o] = 0;
    p[o + 1] = 0;
    p[o + 2] = 0;
    p[o + 3] = 0;
    p[o + 4] = 0;
    p[o + 5] = 0;
    p[o + 6] = 1;
    p[o + 7] = 1;
    p[o + 8] = 1;
  }
}

// ------------------------------------------------------------------------------------------ bipeds

function bipedWalk(p: Float32Array, r: Int16Array, a: AnimInput, sway: number, lean: number): void {
  const s = Math.sin(a.phase);
  const c = Math.cos(a.phase);
  const pace = clamp01(a.speedN * 5 + 0.25);
  const amp = a.params.swing * (0.8 + 0.55 * a.run) * pace;
  rot(p, r[4] as number, s * amp, 0, 0);
  rot(p, r[5] as number, -s * amp, 0, 0);
  move(p, r[4] as number, 0, Math.max(0, c) * 0.9 * pace, 0);
  move(p, r[5] as number, 0, Math.max(0, -c) * 0.9 * pace, 0);
  rot(p, r[2] as number, -s * amp * 0.85, 0, -0.08 - 0.1 * a.run);
  rot(p, r[3] as number, s * amp * 0.85, 0, 0.08 + 0.1 * a.run);
  rot(p, r[0] as number, -(0.04 + 0.2 * a.run) * pace * lean, s * 0.09 * (1 + a.run), Math.sin(a.phase) * sway);
  rot(p, r[1] as number, (0.02 + 0.13 * a.run) * pace * lean, -s * 0.06, -Math.sin(a.phase) * sway * 0.6);
  p[PY] += (0.5 - 0.5 * Math.cos(a.phase * 2)) * a.params.bob * (1 + a.run) * pace;
  rot(p, r[6] as number, -0.15, -s * 0.3, 0);
}

function humanoidLoco(p: Float32Array, r: Int16Array, a: AnimInput): void {
  const T = r[0] as number;
  const H = r[1] as number;
  const AL = r[2] as number;
  const AR = r[3] as number;
  const LL = r[4] as number;
  const LR = r[5] as number;
  const k = a.params;
  const t = a.time + a.seed * 20;
  const breath = Math.sin(t * 1.7);
  const busyHands = a.loco === 'climb' || a.loco === 'swim' || a.loco === 'glide' || a.loco === 'roll' || a.loco === 'fly';
  rot(p, r[10] as number, busyHands ? 0 : 1, 0, 0);
  rot(p, r[11] as number, busyHands ? 0 : 1, 0, 0);
  switch (a.loco) {
    case 'walk':
    case 'run':
      bipedWalk(p, r, a, 0, 1);
      break;
    case 'jump':
      rot(p, T, -0.08, 0, 0);
      rot(p, H, 0.12, 0, 0);
      rot(p, AL, -0.55, 0, -0.55);
      rot(p, AR, -0.55, 0, 0.55);
      rot(p, LL, 0.6, 0, 0);
      rot(p, LR, -0.25, 0, 0);
      break;
    case 'fall': {
      const f = Math.sin(t * 9) * 0.12;
      rot(p, T, 0.06, 0, 0);
      rot(p, AL, 0.3 + f, 0, -1.3);
      rot(p, AR, 0.3 - f, 0, 1.3);
      rot(p, LL, 0.25 - f, 0, -0.12);
      rot(p, LR, -0.15 + f, 0, 0.12);
      break;
    }
    case 'swim': {
      const m = clamp01(a.speedN * 6);
      const s = Math.sin(a.phase);
      const tread = Math.sin(t * 3.2);
      pitchAboutCenter(p, -1.25 * m, k.centerY);
      rot(p, AL, lerp(0.3 + 0.3 * tread, 2.75 + 0.45 * s, m), 0, lerp(-0.9, -0.15, m));
      rot(p, AR, lerp(0.3 - 0.3 * tread, 2.75 - 0.45 * s, m), 0, lerp(0.9, 0.15, m));
      const kick = Math.sin(m > 0.5 ? a.phase * 2 : t * 4) * 0.4;
      rot(p, LL, kick, 0, 0);
      rot(p, LR, -kick, 0, 0);
      rot(p, H, 0.9 * m, 0, 0);
      p[PY] += Math.sin(t * 2) * 0.3;
      break;
    }
    case 'climb': {
      const s = Math.sin(a.phase);
      rot(p, T, 0.05, 0, s * 0.05);
      rot(p, H, 0.35, 0, 0);
      rot(p, AL, 2.55 + s * 0.45, 0, -0.15);
      rot(p, AR, 2.55 - s * 0.45, 0, 0.15);
      rot(p, LL, 0.55 - s * 0.45, 0, -0.1);
      rot(p, LR, 0.55 + s * 0.45, 0, 0.1);
      break;
    }
    case 'glide': {
      const sway = Math.sin(t * 1.3);
      p[RX] += -0.4 + sway * 0.04;
      p[RZ] += Math.sin(t * 0.9) * 0.05;
      rot(p, H, 0.32, 0, 0);
      rot(p, AL, PI + 0.35, 0, -0.22);
      rot(p, AR, PI + 0.35, 0, 0.22);
      rot(p, LL, -0.12 + sway * 0.08, 0, -0.05);
      rot(p, LR, -0.25 - sway * 0.08, 0, 0.05);
      break;
    }
    case 'roll':
      pitchAboutCenter(p, wrapPi(-a.stateTime * 14), k.centerY * 0.7);
      p[PY] -= k.centerY * 0.25;
      rot(p, T, -0.5, 0, 0);
      rot(p, H, -0.5, 0, 0);
      rot(p, AL, 1.2, 0, -0.2);
      rot(p, AR, 1.2, 0, 0.2);
      rot(p, LL, 1.5, 0, 0);
      rot(p, LR, 1.5, 0, 0);
      break;
    case 'mounted': {
      const bounce = Math.sin(a.phase * 2) * a.speedN;
      p[PY] += bounce * 0.5;
      rot(p, T, -0.06 - 0.1 * a.speedN, 0, 0);
      rot(p, H, 0.05, 0, 0);
      rot(p, AL, 0.75 + bounce * 0.1, 0, 0.15);
      rot(p, AR, 0.75 + bounce * 0.1, 0, -0.15);
      rot(p, LL, 1.0, 0, -0.5);
      rot(p, LR, 1.0, 0, 0.5);
      break;
    }
    case 'sail':
      p[PY] -= k.legH * 0.85;
      rot(p, T, 0.08, 0, Math.sin(t * 0.8) * 0.04);
      rot(p, H, 0, Math.sin(t * 0.4) * 0.2, 0);
      rot(p, AL, 0.5, 0, 0);
      rot(p, AR, -0.45, 0, 0.4);
      rot(p, LL, 1.45, 0, -0.1);
      rot(p, LR, 1.45, 0, 0.1);
      break;
    case 'fly':
      pitchAboutCenter(p, -1.2, k.centerY);
      rot(p, H, 0.95, 0, 0);
      rot(p, AL, 2.9, 0, -0.2);
      rot(p, AR, 2.9, 0, 0.2);
      rot(p, LL, -0.1 + Math.sin(t * 3) * 0.06, 0, 0);
      rot(p, LR, -0.1 - Math.sin(t * 3) * 0.06, 0, 0);
      p[PY] += Math.sin(t * 2.2) * 0.4;
      break;
    case 'sit':
      p[PY] -= k.legH * 0.85;
      rot(p, T, 0.14 + breath * 0.01, 0, 0);
      rot(p, H, -0.05, Math.sin(t * 0.45) * 0.22, 0);
      rot(p, AL, -0.45, 0, -0.25);
      rot(p, AR, -0.45, 0, 0.25);
      rot(p, LL, 1.5, 0, -0.12);
      rot(p, LR, 1.5, 0, 0.12);
      break;
    case 'sleep': {
      const d = ss(clamp01(a.stateTime / 0.6));
      pitchAboutCenter(p, d * PI * 0.5, k.centerY);
      p[PY] -= d * (k.centerY - 1.8);
      scale(p, T, 1, 1 + breath * 0.02, 1 + breath * 0.03);
      rot(p, H, 0, 0.25 * d, 0);
      rot(p, AL, 0, 0, -0.3 * d);
      rot(p, AR, 0, 0, 0.3 * d);
      rot(p, LL, 0, 0, -0.08 * d);
      rot(p, LR, 0, 0, 0.08 * d);
      break;
    }
    case 'dead': {
      const d = ss(clamp01(a.stateTime / 0.55));
      p[RX] += d * PI * 0.5;
      p[PY] += d * 1.8;
      rot(p, H, 0, 0.5 * d, 0);
      rot(p, AL, 0.2 * d, 0, -0.75 * d);
      rot(p, AR, -0.1 * d, 0, 0.6 * d);
      rot(p, LL, 0.1 * d, 0, -0.2 * d);
      rot(p, LR, 0, 0, 0.14 * d);
      break;
    }
    default:
      scale(p, T, 1, 1 + 0.014 * breath, 1);
      rot(p, H, 0.03 * breath, 0.16 * Math.sin(t * 0.43) + 0.07 * Math.sin(t * 1.13), 0);
      rot(p, AL, 0.04 * Math.sin(t * 0.9), 0, -0.07 - 0.02 * breath);
      rot(p, AR, -0.04 * Math.sin(t * 0.9), 0, 0.07 + 0.02 * breath);
      rot(p, r[6] as number, 0, Math.sin(t * 1.4) * 0.25, 0);
      break;
  }
}

function humanoidAction(p: Float32Array, r: Int16Array, a: AnimInput): void {
  const T = r[0] as number;
  const H = r[1] as number;
  const AL = r[2] as number;
  const AR = r[3] as number;
  const u = a.u;
  if (a.action !== A_HURT && a.action !== A_EAT && a.action !== A_INTERACT && a.action !== A_ROAR) {
    // Attacks, casts and guards bring the weapon down from its carry angle into line with the arm.
    const lower = envelope(u, 0.1, 0.85);
    mix(p, r[10] as number, 0, 0, 0, lower);
    mix(p, r[11] as number, 0, 0, 0, a.action === A_BLOCK ? 0 : lower);
  }
  switch (a.action) {
    case A_SLASH2: {
      const e = envelope(u);
      const s = ss(seg(u, 0.2, 0.5));
      mix(p, AR, lerp(1.35, 1.15, s), 0, lerp(-0.95, 1.05, s), e);
      mix(p, T, -0.06, lerp(0.42, -0.5, s), 0, e);
      mix(p, H, 0, lerp(-0.2, 0.25, s), 0, e);
      mix(p, AL, -0.3, 0, -0.3, e);
      break;
    }
    case A_SLASH3: {
      const e = envelope(u);
      const w = easeOut(seg(u, 0, 0.28));
      const s = ss(seg(u, 0.28, 0.5));
      const arm = lerp(2.95 * w, 0.7, s);
      mix(p, AR, arm, 0, -0.25, e);
      mix(p, AL, arm, 0, 0.25, e);
      mix(p, T, lerp(0.25 * w, -0.38, s), 0, 0, e);
      mix(p, H, lerp(0.15 * w, 0.2, s), 0, 0, e);
      p[PY] += Math.sin(PI * seg(u, 0.08, 0.5)) * 1.6;
      break;
    }
    case A_HEAVY:
    case A_SLAM: {
      const e = envelope(u, 0.1, 0.8);
      const w = easeOut(seg(u, 0, 0.42));
      const s = ss(seg(u, 0.42, 0.6));
      const arm = lerp(3.05 * w, 0.5, s);
      mix(p, AR, arm, 0, 0.1, e);
      mix(p, AL, arm * 0.92, 0, 0.35, e);
      mix(p, T, lerp(0.22 * w, -0.48, s), lerp(-0.55 * w, 0.4, s), 0, e);
      mix(p, H, lerp(0.1 * w, 0.3, s), lerp(0.3 * w, -0.2, s), 0, e);
      p[PY] -= 1.3 * s * e;
      break;
    }
    case A_THRUST: {
      const e = envelope(u, 0.1, 0.72);
      const w = easeOut(seg(u, 0, 0.3));
      const s = easeOut(seg(u, 0.3, 0.48));
      // The weapon points along the forearm's forward axis, so a stab drives the whole arm forward.
      mix(p, AR, lerp(0.1, 0.42, s), 0, lerp(0.3 * w, -0.12, s), e);
      move(p, AR, 0, 1.4 * s * e, lerp(1.6 * w, -2.2, s) * e);
      mix(p, T, -0.26 * s, lerp(-0.42 * w, 0.36, s), 0, e);
      mix(p, H, 0.2 * s, lerp(0.3 * w, -0.25, s), 0, e);
      mix(p, AL, -0.5 * s, 0, -0.3, e);
      p[PZ] -= 1.6 * s * e;
      break;
    }
    case A_SPIN: {
      const e = envelope(u, 0.15, 0.85);
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      mix(p, AR, 0.25, 0, 1.4, e);
      mix(p, AL, 0.25, 0, -1.4, e);
      mix(p, T, -0.1, 0, 0, e);
      break;
    }
    case A_SHOOT: {
      const e = envelope(u, 0.15, 0.85);
      const draw = easeOut(seg(u, 0.1, 0.6));
      const loose = seg(u, 0.6, 0.66);
      mix(p, T, 0, -0.7, 0, e);
      mix(p, H, 0, 0.62, 0, e);
      mix(p, AL, 1.52, 0, -0.7, e);
      mix(p, AR, 1.45, 0, lerp(lerp(-0.55, 0.35, draw), 0.95, loose), e);
      break;
    }
    case A_CAST: {
      const e = envelope(u, 0.12, 0.75);
      const w = easeOut(seg(u, 0, 0.25));
      const s = easeOut(seg(u, 0.25, 0.42));
      mix(p, AR, lerp(-0.5 * w, 1.62, s), 0, 0.05, e);
      mix(p, AL, 0.95 * s, 0, 0.25, e);
      mix(p, T, -0.14 * s, lerp(-0.2 * w, 0.18, s), 0, e);
      mix(p, H, 0.1 * s, 0, 0, e);
      break;
    }
    case A_CAST_UP: {
      const e = envelope(u, 0.25, 0.75);
      mix(p, AR, 2.1, 0, 0.3, e);
      mix(p, AL, 2.9, 0, -0.38, e);
      mix(p, T, 0.1, 0, 0, e);
      mix(p, H, 0.32, 0, 0, e);
      p[PY] += 0.6 * e + Math.sin(a.actionT * 9) * 0.08 * e;
      break;
    }
    case A_BLOCK: {
      const e = envelope(u, 0.1, 0.9);
      // The forearm turns so a strapped shield faces the threat.
      mix(p, AL, 0.75, -1.3, -0.15, e);
      mix(p, AR, -0.3, 0, 0.2, e);
      mix(p, T, -0.18, 0.18, 0, e);
      mix(p, H, 0.1, -0.1, 0, e);
      p[PY] -= 1.0 * e;
      break;
    }
    case A_HURT: {
      const e = easeOut(seg(u, 0, 0.15)) * (1 - ss(seg(u, 0.15, 1)));
      mix(p, T, 0.36, 0.15, 0, e);
      mix(p, H, 0.32, -0.2, 0, e);
      mix(p, AL, 0.2, 0, -0.6, e);
      mix(p, AR, 0.2, 0, 0.6, e);
      p[PZ] += 0.9 * e;
      break;
    }
    case A_EAT: {
      const e = envelope(u, 0.15, 0.85);
      const nod = Math.sin(u * PI * 8);
      mix(p, AR, 2.05 + nod * 0.1, 0, -0.5, e);
      mix(p, H, -0.14 + nod * 0.06, 0, 0, e);
      break;
    }
    case A_INTERACT: {
      const e = envelope(u, 0.2, 0.75);
      mix(p, AR, 1.3 + Math.sin(u * TAU) * 0.15, 0, -0.1, e);
      mix(p, T, -0.15, 0.1, 0, e);
      break;
    }
    case A_BITE: {
      const e = easeOut(seg(u, 0.15, 0.4)) * (1 - ss(seg(u, 0.5, 1)));
      mix(p, T, -0.42, 0, 0, e);
      mix(p, H, 0.25, 0, 0, e);
      mix(p, AL, -0.5, 0, -0.3, e);
      mix(p, AR, -0.5, 0, 0.3, e);
      p[PZ] -= 1.2 * e;
      break;
    }
    case A_ROAR: {
      const e = envelope(u, 0.2, 0.8);
      const shake = Math.sin(a.actionT * 38) * 0.04;
      mix(p, T, 0.26, 0, shake, e);
      mix(p, H, 0.45, 0, shake * 2, e);
      mix(p, AL, -0.4, 0, -0.95, e);
      mix(p, AR, -0.4, 0, 0.95, e);
      break;
    }
    default: {
      // slash1 and the generic swing: a diagonal cut from the upper right to the lower left.
      const e = envelope(u);
      const w = easeOut(seg(u, 0, 0.22));
      const s = ss(seg(u, 0.22, 0.5));
      mix(p, AR, lerp(2.5 * w, 0.4, s), 0, lerp(0.5 * w, -0.6, s), e);
      mix(p, T, -0.16 * s, lerp(-0.36 * w, 0.5, s), 0, e);
      mix(p, H, 0.08 * s, lerp(0.2 * w, -0.28, s), 0, e);
      mix(p, AL, -0.32 * s, 0, -0.22, e);
      break;
    }
  }
}

const humanoid: Animator = (p, r, a) => {
  humanoidLoco(p, r, a);
  if (a.action !== A_NONE) humanoidAction(p, r, a);
};

/** Wings use the 'YXZ' order: rx rolls the wing about its own span, then ry sweeps it back along the body. */
function wingsFolded(p: Float32Array, wl: number, wr: number, flutter: number): void {
  rot(p, wl, 1.2, 1.35, 0.1 + flutter);
  rot(p, wr, 1.2, -1.35, -0.1 - flutter);
  // A folded wing is half its span: the outer half tucks under the inner one.
  scale(p, wl, 0.55, 1, 1);
  scale(p, wr, 0.55, 1, 1);
}
function wingsFlap(p: Float32Array, wl: number, wr: number, beat: number, amp: number, sweep: number): void {
  const z = 0.12 + beat * amp;
  rot(p, wl, 0, sweep, -z);
  rot(p, wr, 0, -sweep, z);
}

const brute: Animator = (p, r, a) => {
  const T = r[0] as number;
  const H = r[1] as number;
  const AL = r[2] as number;
  const AR = r[3] as number;
  const k = a.params;
  const t = a.time + a.seed * 20;
  const upright = a.loco === 'sleep' || a.loco === 'dead' || a.loco === 'swim' || a.loco === 'fly' ? 0 : 1;
  rot(p, r[10] as number, 1, 0, 0);
  rot(p, r[11] as number, 1, 0, 0);
  if (a.loco === 'idle') {
    const breath = Math.sin(t * 1.3);
    scale(p, T, 1 + 0.02 * breath, 1 + 0.025 * breath, 1 + 0.03 * breath);
    rot(p, H, 0.03 * breath, 0.2 * Math.sin(t * 0.37), 0);
    rot(p, AL, 0.05 * Math.sin(t * 0.8), 0, -0.1);
    rot(p, AR, -0.05 * Math.sin(t * 0.8), 0, 0.1);
    rot(p, r[6] as number, 0, Math.sin(t * 1.2) * 0.3, 0);
  } else if (a.loco === 'walk' || a.loco === 'run') {
    bipedWalk(p, r, a, 0.09, 0.35);
  } else {
    humanoidLoco(p, r, a);
  }
  rotAdd(p, T, -k.hunch * upright, 0, 0);
  rotAdd(p, H, k.hunch * 0.75 * upright, 0, 0);
  rotAdd(p, AL, k.hunch * 0.8 * upright, 0, 0);
  rotAdd(p, AR, k.hunch * 0.8 * upright, 0, 0);
  const flying = a.airborne || a.loco === 'fly' || a.loco === 'jump' || a.loco === 'fall' || a.loco === 'glide';
  if (flying) wingsFlap(p, r[7] as number, r[8] as number, Math.sin(t * k.flap), 0.7, 0.1);
  else wingsFolded(p, r[7] as number, r[8] as number, Math.sin(t * 2.3) * 0.04);
  if (a.action === A_NONE) return;
  const u = a.u;
  const JAW = r[9] as number;
  const lower = envelope(u, 0.1, 0.85);
  mix(p, r[10] as number, 0, 0, 0, lower);
  mix(p, r[11] as number, 0, 0, 0, lower);
  switch (ACTION_CLASS[a.action]) {
    case C_HEAVY: {
      const e = envelope(u, 0.1, 0.82);
      const w = easeOut(seg(u, 0, 0.45));
      const s = ss(seg(u, 0.45, 0.6));
      const arm = lerp(3.0 * w, 0.55, s);
      mix(p, AR, arm, 0, -0.2, e);
      mix(p, AL, arm, 0, 0.2, e);
      mix(p, T, lerp(0.3 * w - k.hunch, -0.55 - k.hunch, s), 0, 0, e);
      mix(p, H, lerp(0.2 * w, 0.4, s), 0, 0, e);
      p[PY] += (Math.sin(PI * seg(u, 0.25, 0.6)) * 1.5 - 1.2 * s) * e;
      break;
    }
    case C_LUNGE: {
      const e = easeOut(seg(u, 0.2, 0.42)) * (1 - ss(seg(u, 0.55, 1)));
      mix(p, T, -0.5 - k.hunch, 0, 0, e);
      mix(p, H, 0.3, 0, 0, e);
      mix(p, AL, -0.6, 0, -0.35, e);
      mix(p, AR, -0.6, 0, 0.35, e);
      mix(p, JAW, -0.6 * (1 - seg(u, 0.38, 0.45)), 0, 0, e);
      p[PZ] -= 2.2 * e;
      break;
    }
    case C_SPIN: {
      const e = envelope(u, 0.15, 0.85);
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      mix(p, AR, 0.4, 0, 1.35, e);
      mix(p, AL, 0.4, 0, -1.35, e);
      break;
    }
    case C_RANGED: {
      const e = envelope(u, 0.12, 0.78);
      const w = easeOut(seg(u, 0, 0.4));
      const s = easeOut(seg(u, 0.4, 0.55));
      mix(p, AR, lerp(3.3 * w, 1.0, s), 0, 0.2, e);
      mix(p, T, lerp(0.2 * w, -0.35, s) - k.hunch, lerp(-0.4 * w, 0.35, s), 0, e);
      break;
    }
    case C_CHANNEL: {
      const e = envelope(u, 0.2, 0.8);
      const shake = Math.sin(a.actionT * 36) * 0.05;
      mix(p, T, 0.3 - k.hunch * 0.3, 0, shake, e);
      mix(p, H, 0.55, 0, shake * 2, e);
      mix(p, AL, 0.2, 0, -1.15, e);
      mix(p, AR, 0.2, 0, 1.15, e);
      mix(p, JAW, -0.7, 0, 0, e);
      break;
    }
    case C_GUARD: {
      const e = envelope(u, 0.1, 0.9);
      mix(p, AL, 1.45, 0, 0.7, e);
      mix(p, AR, 1.45, 0, -0.7, e);
      mix(p, T, -0.25 - k.hunch, 0, 0, e);
      p[PY] -= 1.2 * e;
      break;
    }
    case C_HURT: {
      const e = easeOut(seg(u, 0, 0.15)) * (1 - ss(seg(u, 0.15, 1)));
      mix(p, T, 0.3 - k.hunch, 0.2, 0, e);
      mix(p, H, 0.35, -0.25, 0, e);
      mix(p, AL, 0.3, 0, -0.7, e);
      mix(p, AR, 0.3, 0, 0.7, e);
      p[PZ] += 1.2 * e;
      break;
    }
    case C_EAT: {
      const e = envelope(u, 0.15, 0.85);
      mix(p, AR, 2.0 + Math.sin(u * PI * 8) * 0.1, 0, -0.5, e);
      mix(p, JAW, -0.3 - Math.sin(u * PI * 8) * 0.25, 0, 0, e);
      break;
    }
    default: {
      // A wide backhand swipe with the right arm.
      const e = envelope(u);
      const w = easeOut(seg(u, 0, 0.3));
      const s = ss(seg(u, 0.3, 0.52));
      mix(p, AR, lerp(1.2 * w, 1.3, s), 0, lerp(1.3 * w, -0.9, s), e);
      mix(p, T, -k.hunch - 0.1 * s, lerp(-0.5 * w, 0.55, s), 0, e);
      mix(p, H, k.hunch * 0.6, lerp(0.3 * w, -0.3, s), 0, e);
      mix(p, AL, -0.3, 0, -0.4, e);
      break;
    }
  }
};

// -------------------------------------------------------------------------------------- quadrupeds

function quadLegs(p: Float32Array, r: Int16Array, a: AnimInput): void {
  const FL = r[2] as number;
  const FR = r[3] as number;
  const BL = r[4] as number;
  const BR = r[5] as number;
  const B = r[0] as number;
  const k = a.params;
  const ph = a.phase;
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  const pace = clamp01(a.speedN * 5 + 0.25);
  const amp = k.swing * pace;
  if (k.gait === 1) {
    // Hop: both hind legs kick together and the body arcs.
    const air = Math.max(0, s);
    rot(p, FL, c * amp * 0.6, 0, 0);
    rot(p, FR, c * amp * 0.6, 0, 0);
    rot(p, BL, -c * amp * 1.2, 0, 0);
    rot(p, BR, -c * amp * 1.2, 0, 0);
    rotAdd(p, B, c * 0.22 * pace, 0, 0);
    p[PY] += air * k.bob * 4 * pace;
    squash(p, B, 1 - Math.max(0, -s) * 0.12 * pace);
    return;
  }
  if (k.gait === 2) {
    // Sprawl: legs sweep around the vertical axis while the spine waves.
    const lift = 0.3 * pace;
    rot(p, FL, 0, -s * amp, -Math.max(0, c) * lift);
    rot(p, FR, 0, -s * amp, Math.max(0, -c) * lift);
    rot(p, BL, 0, s * amp, -Math.max(0, -c) * lift);
    rot(p, BR, 0, s * amp, Math.max(0, c) * lift);
    rotAdd(p, B, 0, s * k.wave * pace, 0);
    rotAdd(p, r[1] as number, 0, -s * k.wave * 0.7 * pace, 0);
    rotAdd(p, r[6] as number, 0, -Math.sin(ph - 0.9) * k.wave * 1.6 * pace, 0);
    rotAdd(p, r[11] as number, 0, -Math.sin(ph - 1.8) * k.wave * 1.6 * pace, 0);
    return;
  }
  const g = k.gait === 3 ? 0 : a.run;
  // Trot (diagonal pairs) blending into a gallop (front pair, then hind pair).
  const front = Math.sin(ph) * 1.3;
  const hind = Math.sin(ph + PI * 0.7) * 1.3;
  rot(p, FL, lerp(s, front, g) * amp, 0, 0);
  rot(p, FR, lerp(-s, Math.sin(ph - 0.45) * 1.3, g) * amp, 0, 0);
  rot(p, BL, lerp(-s, hind, g) * amp, 0, 0);
  rot(p, BR, lerp(s, Math.sin(ph + PI * 0.7 - 0.45) * 1.3, g) * amp, 0, 0);
  const lift = 0.7 * pace;
  move(p, FL, 0, Math.max(0, c) * lift, 0);
  move(p, FR, 0, Math.max(0, -c) * lift, 0);
  move(p, BL, 0, Math.max(0, -c) * lift, 0);
  move(p, BR, 0, Math.max(0, c) * lift, 0);
  rotAdd(p, B, lerp(Math.sin(ph * 2) * 0.02, Math.sin(ph + 0.9) * 0.12, g) * pace, 0, k.gait === 3 ? s * 0.05 : 0);
  p[PY] += lerp(0.5 - 0.5 * Math.cos(ph * 2), Math.max(0, Math.sin(ph + 0.3)) * 2, g) * k.bob * pace;
}

function quadLoco(p: Float32Array, r: Int16Array, a: AnimInput): void {
  const B = r[0] as number;
  const H = r[1] as number;
  const FL = r[2] as number;
  const FR = r[3] as number;
  const BL = r[4] as number;
  const BR = r[5] as number;
  const TAIL = r[6] as number;
  const TAIL2 = r[11] as number;
  const k = a.params;
  const t = a.time + a.seed * 20;
  const breath = Math.sin(t * 1.9);
  const wag = Math.sin(t * 2.4);
  switch (a.loco) {
    case 'walk':
    case 'run':
    case 'climb':
    case 'mounted':
      quadLegs(p, r, a);
      rotAdd(p, H, -Math.sin(a.phase * 2 + 0.6) * 0.05, 0, 0);
      rotAdd(p, TAIL, -0.12 * a.run, Math.sin(a.phase) * 0.3, 0);
      rotAdd(p, TAIL2, 0, Math.sin(a.phase - 0.8) * 0.3, 0);
      break;
    case 'jump':
      rot(p, B, 0.16, 0, 0);
      rot(p, FL, 0.75, 0, 0);
      rot(p, FR, 0.75, 0, 0);
      rot(p, BL, -0.75, 0, 0);
      rot(p, BR, -0.75, 0, 0);
      rot(p, TAIL, 0.3, 0, 0);
      break;
    case 'fall':
    case 'glide':
    case 'fly': {
      const f = Math.sin(t * 8) * 0.1;
      rot(p, B, -0.14, 0, 0);
      rot(p, FL, 0.4 + f, 0, 0);
      rot(p, FR, 0.4 - f, 0, 0);
      rot(p, BL, -0.3 - f, 0, 0);
      rot(p, BR, -0.3 + f, 0, 0);
      rot(p, TAIL, -0.3, 0, 0);
      break;
    }
    case 'swim': {
      const s = Math.sin(t * 8) * 0.6;
      rot(p, FL, s, 0, 0);
      rot(p, FR, -s, 0, 0);
      rot(p, BL, -s, 0, 0);
      rot(p, BR, s, 0, 0);
      rot(p, H, 0.28, 0, 0);
      rot(p, TAIL, 0, Math.sin(t * 5) * 0.4, 0);
      break;
    }
    case 'roll':
      p[RZ] += wrapPi(a.stateTime * 13);
      p[PY] += k.centerY * 0.3;
      rot(p, FL, 1.0, 0, 0);
      rot(p, FR, 1.0, 0, 0);
      rot(p, BL, -1.0, 0, 0);
      rot(p, BR, -1.0, 0, 0);
      break;
    case 'sit':
    case 'sail':
      p[PY] -= k.legH * 0.4;
      rot(p, B, 0.45, 0, 0);
      rot(p, H, -0.32 + breath * 0.02, Math.sin(t * 0.5) * 0.25, 0);
      rot(p, FL, -0.45, 0, 0);
      rot(p, FR, -0.45, 0, 0);
      rot(p, BL, 0.8, 0, 0);
      rot(p, BR, 0.8, 0, 0);
      rot(p, TAIL, 0.3, wag * 0.35, 0);
      break;
    case 'sleep': {
      const d = ss(clamp01(a.stateTime / 0.7));
      p[PY] -= k.legH * 0.8 * d;
      scale(p, B, 1, 1 + breath * 0.03, 1);
      rot(p, H, -0.5 * d, 0.55 * d, 0);
      rot(p, FL, 1.35 * d, 0, 0);
      rot(p, FR, 1.35 * d, 0, 0);
      rot(p, BL, 1.35 * d, 0, 0);
      rot(p, BR, 1.35 * d, 0, 0);
      rot(p, TAIL, 0.2 * d, 0.9 * d, 0);
      break;
    }
    case 'dead': {
      const d = ss(clamp01(a.stateTime / 0.5));
      p[RZ] += d * PI * 0.5;
      p[PY] += d * k.halfW * 0.9;
      rot(p, H, -0.3 * d, 0, 0.2 * d);
      rot(p, FL, 0.25 * d, 0, 0);
      rot(p, FR, -0.1 * d, 0, 0);
      rot(p, BL, -0.25 * d, 0, 0);
      rot(p, BR, 0.1 * d, 0, 0);
      rot(p, TAIL, 0.4 * d, 0, 0);
      break;
    }
    default:
      scale(p, B, 1, 1 + breath * 0.02, 1);
      rot(p, H, breath * 0.02, 0.22 * Math.sin(t * 0.41) + 0.08 * Math.sin(t * 1.3), 0);
      rot(p, TAIL, 0, wag * 0.28, 0);
      rot(p, TAIL2, 0, Math.sin(t * 2.4 - 0.8) * 0.28, 0);
      break;
  }
}

function quadAction(p: Float32Array, r: Int16Array, a: AnimInput): void {
  const B = r[0] as number;
  const H = r[1] as number;
  const FL = r[2] as number;
  const FR = r[3] as number;
  const JAW = r[7] as number;
  const NECK = r[8] as number;
  const u = a.u;
  const k = a.params;
  switch (ACTION_CLASS[a.action]) {
    case C_HEAVY: {
      const e = envelope(u, 0.1, 0.82);
      const w = easeOut(seg(u, 0, 0.45));
      const s = ss(seg(u, 0.45, 0.6));
      mix(p, B, lerp(0.6 * w, -0.12, s), 0, 0, e);
      mix(p, FL, lerp(0.9 * w, 0.2, s), 0, 0, e);
      mix(p, FR, lerp(0.7 * w, 0.2, s), 0, 0, e);
      mix(p, H, lerp(-0.2 * w, 0.2, s), 0, 0, e);
      p[PY] += (k.legH * 0.25 * w * (1 - s) - 0.8 * s) * e;
      break;
    }
    case C_LUNGE: {
      const e = envelope(u, 0.08, 0.7);
      const w = seg(u, 0, 0.3);
      const s = easeOut(seg(u, 0.3, 0.45));
      move(p, B, 0, 0, lerp(1.3 * w, -2.6, s) * e);
      mix(p, H, lerp(0.22 * w, -0.12, s), 0, 0, e);
      mix(p, NECK, lerp(0.2 * w, -0.25, s), 0, 0, e);
      mix(p, JAW, -0.65 * w * (1 - seg(u, 0.4, 0.47)), 0, 0, e);
      break;
    }
    case C_SPIN: {
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      mix(p, r[6] as number, -0.1, 0, 0, envelope(u));
      break;
    }
    case C_RANGED: {
      const e = envelope(u, 0.12, 0.8);
      const w = easeOut(seg(u, 0, 0.45));
      const s = easeOut(seg(u, 0.45, 0.58));
      mix(p, H, lerp(0.5 * w, -0.25, s), 0, 0, e);
      mix(p, NECK, lerp(0.4 * w, -0.2, s), 0, 0, e);
      mix(p, JAW, -0.7 * s, 0, 0, e);
      move(p, B, 0, 0, 0.8 * s * e);
      break;
    }
    case C_CHANNEL: {
      const e = envelope(u, 0.2, 0.8);
      const shake = Math.sin(a.actionT * 36) * 0.05;
      mix(p, B, 0.12, 0, 0, e);
      mix(p, H, 0.55, 0, shake * 2, e);
      mix(p, NECK, 0.35, 0, shake, e);
      mix(p, JAW, -0.7, 0, 0, e);
      mix(p, FL, -0.2, 0, 0, e);
      mix(p, FR, -0.2, 0, 0, e);
      break;
    }
    case C_GUARD: {
      const e = envelope(u, 0.1, 0.9);
      p[PY] -= k.legH * 0.3 * e;
      mix(p, H, -0.4, 0, 0, e);
      break;
    }
    case C_HURT: {
      const e = easeOut(seg(u, 0, 0.15)) * (1 - ss(seg(u, 0.15, 1)));
      move(p, B, 0, 0, 1.0 * e);
      rotAdd(p, B, 0.1 * e, 0, Math.sin(a.actionT * 30) * 0.1 * e);
      mix(p, H, 0.32, 0, 0, e);
      break;
    }
    case C_EAT: {
      const e = envelope(u, 0.15, 0.85);
      const nib = Math.sin(u * PI * 8);
      mix(p, H, -0.8 + nib * 0.08, 0, 0, e);
      mix(p, NECK, -0.5, 0, 0, e);
      mix(p, JAW, -0.2 - nib * 0.2, 0, 0, e);
      break;
    }
    default: {
      // Claw swipe with the right forepaw.
      const e = envelope(u);
      const w = easeOut(seg(u, 0, 0.28));
      const s = ss(seg(u, 0.28, 0.5));
      mix(p, B, 0.2 * w * (1 - s), lerp(-0.2 * w, 0.26, s), 0, e);
      mix(p, FR, lerp(-0.4 * w, 1.5, s) * (1 - seg(u, 0.55, 0.8)), 0, 0, e);
      mix(p, H, -0.1 * s, lerp(0.15 * w, -0.2, s), 0, e);
      break;
    }
  }
}

const quadruped: Animator = (p, r, a) => {
  quadLoco(p, r, a);
  if (a.action !== A_NONE) quadAction(p, r, a);
};

const drake: Animator = (p, r, a) => {
  const NECK = r[8] as number;
  const WL = r[9] as number;
  const WR = r[10] as number;
  const t = a.time + a.seed * 20;
  const k = a.params;
  const flying = a.airborne || a.loco === 'fly' || a.loco === 'glide' || a.loco === 'jump' || a.loco === 'fall';
  quadLoco(p, r, a);
  rotAdd(p, NECK, Math.sin(t * 1.1) * 0.05, Math.sin(t * 0.6) * 0.12, 0);
  if (flying) {
    const gliding = a.loco === 'glide' ? 0.2 : 1;
    const beat = Math.sin(t * k.flap);
    wingsFlap(p, WL, WR, beat, 0.75 * gliding, 0.05 + 0.2 * a.speedN);
    p[PY] -= beat * k.bob * 2 * gliding;
    rotAdd(p, r[6] as number, 0, Math.sin(t * 3) * 0.2, 0);
    rotAdd(p, r[11] as number, 0, Math.sin(t * 3 - 0.9) * 0.25, 0);
    rotAdd(p, NECK, -0.2, 0, 0);
    rotAdd(p, r[1] as number, 0.15, 0, 0);
  } else if (a.loco !== 'dead') {
    wingsFolded(p, WL, WR, Math.sin(t * 1.9) * 0.03);
  } else {
    const d = ss(clamp01(a.stateTime / 0.5));
    rot(p, WL, 0, 0.5 * d, 0.9 * d);
    rot(p, WR, 0, -1.3 * d, -0.2 * d);
  }
  if (a.action === A_NONE) return;
  quadAction(p, r, a);
  const cls = ACTION_CLASS[a.action];
  if (cls === C_CHANNEL || cls === C_HEAVY) {
    const e = envelope(a.u, 0.2, 0.8);
    mix(p, WL, 0, 0, -0.45 - Math.sin(a.actionT * 20) * 0.05, e);
    mix(p, WR, 0, 0, 0.45 + Math.sin(a.actionT * 20) * 0.05, e);
  }
};

// ------------------------------------------------------------------------------------------- birds

const bird: Animator = (p, r, a) => {
  const B = r[0] as number;
  const H = r[1] as number;
  const WL = r[2] as number;
  const WR = r[3] as number;
  const TAIL = r[4] as number;
  const LL = r[5] as number;
  const LR = r[6] as number;
  const k = a.params;
  const t = a.time + a.seed * 20;
  const grounded = a.loco === 'sit' || a.loco === 'sleep' || a.loco === 'dead';
  const flying = !grounded && (a.airborne || k.alwaysAirborne || a.loco === 'fly' || a.loco === 'glide' || a.loco === 'jump' || a.loco === 'fall');
  if (flying) {
    const gliding = a.loco === 'glide' ? 0.15 : 1;
    const beat = Math.sin(t * k.flap * (a.vy > 0.5 ? 1.25 : 1));
    wingsFlap(p, WL, WR, beat, 0.8 * gliding, 0.08 + 0.18 * a.speedN);
    rot(p, B, -0.08 - 0.22 * a.speedN, 0, 0);
    rot(p, H, 0.08 + 0.2 * a.speedN, Math.sin(t * 0.7) * 0.15, 0);
    rot(p, TAIL, -0.1 + beat * 0.08, 0, 0);
    rot(p, LL, -1.2, 0, 0);
    rot(p, LR, -1.2, 0, 0);
    p[PY] -= beat * k.bob * 2 * gliding;
  } else if (a.loco === 'dead') {
    const d = ss(clamp01(a.stateTime / 0.5));
    p[RZ] += d * PI * 0.5;
    p[PY] += d * k.halfW * 0.5;
    rot(p, WL, 0, 0.3 * d, 1.0 * d);
    rot(p, WR, 0, -1.3 * d, 0);
    rot(p, H, -0.4 * d, 0, 0);
    rot(p, LL, 0.4 * d, 0, 0);
    rot(p, LR, -0.3 * d, 0, 0);
  } else {
    wingsFolded(p, WL, WR, Math.sin(t * 2.1) * 0.03);
    if (a.loco === 'walk' || a.loco === 'run') {
      const s = Math.sin(a.phase);
      rot(p, LL, s * k.swing, 0, 0);
      rot(p, LR, -s * k.swing, 0, 0);
      rot(p, B, 0, 0, s * 0.08);
      move(p, H, 0, 0, Math.sin(a.phase * 2) * 0.5);
      p[PY] += (0.5 - 0.5 * Math.cos(a.phase * 2)) * k.bob;
    } else if (a.loco === 'sleep' || a.loco === 'sit') {
      const d = ss(clamp01(a.stateTime / 0.5));
      p[PY] -= k.legH * 0.8 * d;
      rot(p, LL, 1.3 * d, 0, 0);
      rot(p, LR, 1.3 * d, 0, 0);
      if (a.loco === 'sleep') rot(p, H, -0.3 * d, 1.9 * d, 0);
      scale(p, B, 1, 1 + Math.sin(t * 1.6) * 0.03, 1);
    } else {
      // Idle: the head snaps between a few poses the way birds look around.
      const look = Math.floor(t * 0.9);
      const dir = (((look * 7919) % 5) - 2) * 0.3;
      rot(p, H, Math.sin(t * 2.2) * 0.04, dir * ss(clamp01((t * 0.9 - look) * 6)), 0);
      rot(p, TAIL, Math.sin(t * 1.7) * 0.08, 0, 0);
    }
  }
  if (a.action === A_NONE) return;
  const u = a.u;
  switch (ACTION_CLASS[a.action]) {
    case C_HEAVY: {
      const e = envelope(u, 0.15, 0.8);
      mix(p, B, 0.5, 0, 0, e);
      mix(p, LL, 1.2, 0, 0, e);
      mix(p, LR, 1.2, 0, 0, e);
      mix(p, WL, 0, 0, -1.0, e);
      mix(p, WR, 0, 0, 1.0, e);
      p[PZ] -= 2 * easeOut(seg(u, 0.4, 0.6)) * e;
      break;
    }
    case C_SPIN:
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      break;
    case C_CHANNEL: {
      const e = envelope(u, 0.2, 0.8);
      const q = Math.sin(a.actionT * 30) * 0.08;
      mix(p, H, 0.6, 0, q, e);
      mix(p, WL, 0, 0, -0.7 - q, e);
      mix(p, WR, 0, 0, 0.7 + q, e);
      break;
    }
    case C_GUARD: {
      const e = envelope(u, 0.1, 0.9);
      mix(p, WL, 0, -0.9, 0.2, e);
      mix(p, WR, 0, 0.9, -0.2, e);
      mix(p, H, -0.3, 0, 0, e);
      break;
    }
    case C_HURT: {
      const e = easeOut(seg(u, 0, 0.15)) * (1 - ss(seg(u, 0.15, 1)));
      p[RZ] += Math.sin(a.actionT * 25) * 0.3 * e;
      p[PZ] += 1.0 * e;
      break;
    }
    case C_SWING: {
      const e = envelope(u);
      const s = ss(seg(u, 0.25, 0.5));
      mix(p, WL, 0, lerp(0.5, -0.9, s), -0.5, e);
      mix(p, WR, 0, lerp(-0.5, 0.9, s), 0.5, e);
      mix(p, B, 0.25, 0, 0, e);
      break;
    }
    default: {
      // Peck: lunges, ranged snaps and eating all drive the beak forward and down.
      const reps = ACTION_CLASS[a.action] === C_EAT ? 3 : 1;
      const cyc = (u * reps) % 1;
      const e = easeOut(seg(cyc, 0.2, 0.45)) * (1 - ss(seg(cyc, 0.5, 1)));
      mix(p, H, -0.9, 0, 0, e);
      mix(p, B, -0.3, 0, 0, e);
      p[PZ] -= (reps === 1 ? 1.5 : 0.3) * e;
      break;
    }
  }
};

// ------------------------------------------------------------------------------------------- blobs

const blob: Animator = (p, r, a) => {
  const B = r[0] as number;
  const CORE = r[1] as number;
  const k = a.params;
  const t = a.time + a.seed * 20;
  const wob = Math.sin(t * 3);
  switch (a.loco) {
    case 'walk':
    case 'run':
    case 'climb': {
      const s = Math.sin(a.phase);
      const pace = clamp01(a.speedN * 5 + 0.3);
      p[PY] += Math.max(0, s) * k.bob * 4 * pace;
      squash(p, B, 1 + (Math.max(0, s) * 0.28 - Math.max(0, -s) * 0.3) * pace);
      rot(p, B, -0.1 * pace, 0, 0);
      break;
    }
    case 'jump':
      squash(p, B, 1.25);
      break;
    case 'fall':
    case 'glide':
    case 'fly':
      squash(p, B, 1.12 + wob * 0.04);
      break;
    case 'roll':
      pitchAboutCenter(p, wrapPi(-a.stateTime * 13), k.centerY);
      break;
    case 'sit':
    case 'sleep':
    case 'sail':
    case 'mounted':
      squash(p, B, 0.76 + Math.sin(t * 1.4) * 0.04);
      break;
    case 'dead': {
      const d = ss(clamp01(a.stateTime / 0.6));
      scale(p, B, 1 + 0.55 * d, 1 - 0.72 * d, 1 + 0.55 * d);
      scale(p, CORE, 1 - 0.5 * d, 1 - 0.5 * d, 1 - 0.5 * d);
      break;
    }
    default:
      squash(p, B, 1 + wob * (a.loco === 'swim' ? 0.09 : 0.05));
      break;
  }
  move(p, CORE, 0, Math.sin(t * 2.1) * 0.35, 0);
  rot(p, CORE, 0, t * 0.6 % TAU, Math.sin(t * 1.3) * 0.15);
  if (a.action === A_NONE) return;
  const u = a.u;
  switch (ACTION_CLASS[a.action]) {
    case C_HEAVY: {
      const w = easeOut(seg(u, 0, 0.35));
      const up = Math.sin(PI * seg(u, 0.35, 0.6));
      const land = ss(seg(u, 0.58, 0.66)) * (1 - ss(seg(u, 0.7, 1)));
      squash(p, B, 1 - 0.45 * w * (1 - seg(u, 0.35, 0.4)) + 0.4 * up - 0.55 * land);
      p[PY] += up * 5;
      break;
    }
    case C_LUNGE: {
      const w = seg(u, 0, 0.3) * (1 - seg(u, 0.3, 0.36));
      const e = easeOut(seg(u, 0.3, 0.45)) * (1 - ss(seg(u, 0.5, 1)));
      scale(p, B, 1 - 0.1 * e, 1 + 0.2 * w - 0.2 * e, 1 - 0.15 * w + 0.5 * e);
      move(p, B, 0, 0, (1.0 * w - 2.5 * e));
      break;
    }
    case C_SPIN: {
      const e = envelope(u, 0.15, 0.85);
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      scale(p, B, 1 + 0.25 * e, 1 - 0.2 * e, 1 + 0.25 * e);
      break;
    }
    case C_RANGED: {
      const w = easeOut(seg(u, 0, 0.45));
      const s = ss(seg(u, 0.45, 0.55));
      squash(p, B, 1 + 0.3 * w * (1 - s) - 0.25 * s * (1 - ss(seg(u, 0.6, 1))));
      break;
    }
    case C_CHANNEL: {
      const e = envelope(u, 0.2, 0.8);
      const q = 1 + (0.28 + Math.sin(a.actionT * 28) * 0.04) * e;
      scale(p, B, q, q, q);
      break;
    }
    case C_GUARD:
      squash(p, B, 1 - 0.3 * envelope(u, 0.1, 0.9));
      break;
    case C_HURT: {
      const e = 1 - ss(u);
      const j = Math.sin(a.actionT * 26) * 0.22 * e;
      scale(p, B, 1 + j, 1 - j * 0.6, 1 - j);
      break;
    }
    case C_EAT: {
      const e = envelope(u, 0.2, 0.8);
      scale(p, B, 1, 1 - 0.2 * e, 1 + 0.3 * e);
      move(p, B, 0, 0, -1 * e);
      break;
    }
    default: {
      const e = envelope(u);
      const s = ss(seg(u, 0.25, 0.5));
      rotAdd(p, B, 0, 0, lerp(0.35, -0.45, s) * e);
      scale(p, B, 1 + 0.3 * e * s, 1, 1);
      break;
    }
  }
};

// ---------------------------------------------------------------------------- arachnids and crabs

/** Up to eight side legs stepping in two alternating sets. */
function sideLegs(p: Float32Array, r: Int16Array, a: AnimInput, sweepAmp: number, liftAmp: number): void {
  const pace = clamp01(a.speedN * 5 + 0.25);
  for (let i = 0; i < 4; i++) {
    const ph = a.phase + (i % 2 === 0 ? 0 : PI);
    const sweepL = Math.sin(ph) * sweepAmp * pace;
    const liftL = Math.max(0, Math.cos(ph)) * liftAmp * pace;
    const sweepR = Math.sin(ph + PI) * sweepAmp * pace;
    const liftR = Math.max(0, Math.cos(ph + PI)) * liftAmp * pace;
    rot(p, r[2 + i] as number, 0, -sweepL, -liftL);
    rot(p, r[6 + i] as number, 0, sweepR, liftR);
  }
}

function sideLegsAll(p: Float32Array, r: Int16Array, lift: number): void {
  for (let i = 0; i < 4; i++) {
    rot(p, r[2 + i] as number, 0, 0, -lift);
    rot(p, r[6 + i] as number, 0, 0, lift);
  }
}

function crawlerLoco(p: Float32Array, r: Int16Array, a: AnimInput, sweepAmp: number, liftAmp: number): void {
  const B = r[0] as number;
  const k = a.params;
  const t = a.time + a.seed * 20;
  switch (a.loco) {
    case 'walk':
    case 'run':
    case 'climb':
    case 'swim':
      sideLegs(p, r, a, sweepAmp, liftAmp);
      move(p, B, 0, Math.sin(a.phase * 2) * 0.2, 0);
      break;
    case 'jump':
    case 'fall':
    case 'glide':
    case 'fly':
      sideLegsAll(p, r, 0.45);
      break;
    case 'roll':
      p[RZ] += wrapPi(a.stateTime * 13);
      p[PY] += k.centerY * 0.5;
      sideLegsAll(p, r, -0.6);
      break;
    case 'sit':
    case 'sleep':
    case 'sail':
    case 'mounted': {
      const d = ss(clamp01(a.stateTime / 0.5));
      p[PY] -= k.legH * 0.55 * d;
      sideLegsAll(p, r, 0.4 * d);
      break;
    }
    case 'dead': {
      // Flips onto its back and curls its legs.
      const d = ss(clamp01(a.stateTime / 0.6));
      p[RZ] += d * PI;
      p[PY] += d * k.centerY * 1.7;
      sideLegsAll(p, r, -1.05 * d);
      break;
    }
    default:
      move(p, B, 0, Math.sin(t * 2) * 0.22, 0);
      for (let i = 0; i < 4; i++) {
        const tw = Math.sin(t * 2 + i * 1.7) * 0.03;
        rot(p, r[2 + i] as number, 0, 0, -tw);
        rot(p, r[6 + i] as number, 0, 0, tw);
      }
      break;
  }
}

const arachnid: Animator = (p, r, a) => {
  const B = r[0] as number;
  const H = r[1] as number;
  const TAIL = r[10] as number;
  const CL = r[11] as number;
  const CR = r[12] as number;
  const TAIL2 = r[13] as number;
  const t = a.time + a.seed * 20;
  crawlerLoco(p, r, a, 0.42, 0.36);
  const alive = a.loco === 'dead' ? 0 : 1;
  rotAdd(p, TAIL, Math.sin(t * 1.5) * 0.08 * alive, 0, 0);
  rotAdd(p, TAIL2, Math.sin(t * 1.5 - 0.7) * 0.1 * alive, 0, 0);
  const snap = (0.1 + 0.08 * Math.sin(t * 1.3)) * alive;
  rotAdd(p, CL, 0, snap, 0);
  rotAdd(p, CR, 0, -snap, 0);
  rotAdd(p, H, 0, Math.sin(t * 0.7) * 0.1 * alive, 0);
  if (a.action === A_NONE) return;
  const u = a.u;
  const hasClaws = CL >= 0 || CR >= 0;
  switch (ACTION_CLASS[a.action]) {
    case C_HEAVY: {
      const e = envelope(u, 0.1, 0.82);
      const w = easeOut(seg(u, 0, 0.45));
      const s = ss(seg(u, 0.45, 0.6));
      mix(p, B, lerp(0.5 * w, -0.1, s), 0, 0, e);
      mix(p, r[2] as number, 0, -0.3, lerp(-1.0 * w, 0.1, s), e);
      mix(p, r[6] as number, 0, 0.3, lerp(1.0 * w, -0.1, s), e);
      mix(p, CL, lerp(0.9 * w, -0.3, s), 0, 0, e);
      mix(p, CR, lerp(0.9 * w, -0.3, s), 0, 0, e);
      break;
    }
    case C_LUNGE: {
      const e = envelope(u, 0.08, 0.72);
      const w = seg(u, 0, 0.3);
      const s = easeOut(seg(u, 0.3, 0.44));
      if (TAIL >= 0) {
        mix(p, TAIL, lerp(0.25 * w, -0.95, s), 0, 0, e);
        mix(p, TAIL2, lerp(0.2 * w, -0.6, s), 0, 0, e);
        mix(p, B, -0.15 * s, 0, 0, e);
        move(p, B, 0, 0, -1.2 * s * e);
      } else {
        move(p, B, 0, 0, lerp(1.0 * w, -2.6, s) * e);
        mix(p, H, lerp(0.3 * w, -0.2, s), 0, 0, e);
      }
      break;
    }
    case C_SPIN:
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      break;
    case C_RANGED: {
      const e = envelope(u, 0.12, 0.8);
      const w = easeOut(seg(u, 0, 0.45));
      const s = easeOut(seg(u, 0.45, 0.58));
      mix(p, B, lerp(0.38 * w, -0.1, s), 0, 0, e);
      break;
    }
    case C_CHANNEL: {
      const e = envelope(u, 0.2, 0.8);
      const q = Math.sin(a.actionT * 34) * 0.05;
      mix(p, B, 0.4, 0, q, e);
      mix(p, r[2] as number, 0, -0.5, -0.9 - q, e);
      mix(p, r[6] as number, 0, 0.5, 0.9 + q, e);
      mix(p, CL, 0.5, 0.6, 0, e);
      mix(p, CR, 0.5, -0.6, 0, e);
      break;
    }
    case C_GUARD: {
      const e = envelope(u, 0.1, 0.9);
      p[PY] -= a.params.legH * 0.4 * e;
      mix(p, CL, 0.2, -0.7, 0, e);
      mix(p, CR, 0.2, 0.7, 0, e);
      break;
    }
    case C_HURT: {
      const e = easeOut(seg(u, 0, 0.15)) * (1 - ss(seg(u, 0.15, 1)));
      move(p, B, 0, 0.6 * e, 1.0 * e);
      rotAdd(p, B, 0.12 * e, 0, Math.sin(a.actionT * 30) * 0.1 * e);
      break;
    }
    case C_EAT: {
      const e = envelope(u, 0.15, 0.85);
      mix(p, B, -0.25 + Math.sin(u * PI * 8) * 0.04, 0, 0, e);
      break;
    }
    default: {
      const e = envelope(u);
      const w = easeOut(seg(u, 0, 0.28));
      const s = ss(seg(u, 0.28, 0.48));
      if (hasClaws) {
        // Claw strike: reach wide, then snap inward and down.
        mix(p, CR, lerp(0.7 * w, -0.25, s), lerp(-0.7 * w, 0.55, s), 0, e);
        mix(p, CL, lerp(0.5 * w, -0.2, s), lerp(0.5 * w, -0.35, s), 0, e);
      } else {
        mix(p, r[2] as number, 0, lerp(0.2 * w, -0.5, s), lerp(-1.0 * w, 0.15, s), e);
        mix(p, r[6] as number, 0, lerp(-0.2 * w, 0.5, s), lerp(1.0 * w, -0.15, s), e);
      }
      move(p, B, 0, 0, -1.2 * s * e);
      mix(p, B, lerp(0.2 * w, -0.1, s), 0, 0, e);
      break;
    }
  }
};

const crab: Animator = (p, r, a) => {
  const B = r[0] as number;
  const CL = r[11] as number;
  const CR = r[12] as number;
  const t = a.time + a.seed * 20;
  crawlerLoco(p, r, a, 0.22, 0.55);
  const alive = a.loco === 'dead' ? 0 : 1;
  const moving = a.loco === 'walk' || a.loco === 'run' ? 1 : 0;
  rotAdd(p, B, 0, 0, Math.sin(a.phase * 2) * 0.06 * moving);
  rotAdd(p, CL, (0.3 + 0.1 * Math.sin(t * 1.7)) * alive, 0.15 * Math.sin(t * 2.3) * alive, 0);
  rotAdd(p, CR, (0.3 + 0.1 * Math.sin(t * 1.7 + 2)) * alive, -0.15 * Math.sin(t * 2.3 + 1) * alive, 0);
  if (a.action === A_NONE) return;
  const u = a.u;
  switch (ACTION_CLASS[a.action]) {
    case C_HEAVY:
    case C_CHANNEL: {
      const e = envelope(u, 0.1, 0.82);
      const w = easeOut(seg(u, 0, 0.45));
      const s = ACTION_CLASS[a.action] === C_HEAVY ? ss(seg(u, 0.45, 0.6)) : 0;
      const q = Math.sin(a.actionT * 30) * 0.05 * (1 - s);
      mix(p, CL, lerp(1.1 * w, -0.3, s), 0.3 + q, 0, e);
      mix(p, CR, lerp(1.1 * w, -0.3, s), -0.3 - q, 0, e);
      mix(p, B, lerp(0.3 * w, -0.08, s), 0, 0, e);
      break;
    }
    case C_LUNGE:
    case C_EAT: {
      const e = envelope(u, 0.08, 0.72);
      const s = easeOut(seg(u, 0.3, 0.45));
      move(p, B, 0, 0, -2.0 * s * e);
      mix(p, CL, 0.1, lerp(0.6, -0.5, s), 0, e);
      mix(p, CR, 0.1, lerp(-0.6, 0.5, s), 0, e);
      break;
    }
    case C_SPIN:
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      break;
    case C_GUARD: {
      const e = envelope(u, 0.1, 0.9);
      p[PY] -= a.params.legH * 0.45 * e;
      mix(p, CL, 0.5, -0.8, 0, e);
      mix(p, CR, 0.5, 0.8, 0, e);
      break;
    }
    case C_HURT: {
      const e = easeOut(seg(u, 0, 0.15)) * (1 - ss(seg(u, 0.15, 1)));
      move(p, B, 0, 0.5 * e, 1.0 * e);
      rotAdd(p, B, 0, 0, Math.sin(a.actionT * 30) * 0.12 * e);
      break;
    }
    default: {
      // Pincer strike with the right claw.
      const e = envelope(u);
      const w = easeOut(seg(u, 0, 0.28));
      const s = ss(seg(u, 0.28, 0.48));
      mix(p, CR, lerp(0.9 * w, -0.2, s), lerp(-0.8 * w, 0.7, s), 0, e);
      mix(p, B, 0, lerp(-0.2 * w, 0.25, s), 0, e);
      break;
    }
  }
};

// ------------------------------------------------------------------------------- serpents and fish

const serpent: Animator = (p, r, a) => {
  const B = r[0] as number;
  const H = r[1] as number;
  const FL = r[8] as number;
  const FR = r[9] as number;
  const JAW = r[10] as number;
  const k = a.params;
  const t = a.time + a.seed * 20;
  const isFish = k.gait === 1;
  const moving = a.loco === 'walk' || a.loco === 'run' || a.loco === 'swim' || a.loco === 'fly' || a.loco === 'climb';
  const dead = a.loco === 'dead';
  const resting = a.loco === 'sleep' || a.loco === 'sit';
  const ph = moving ? a.phase : t * (isFish ? 2.4 : 1.4);
  const amp = dead ? 0 : k.wave * (moving ? 0.6 + 0.5 * clamp01(a.speedN * 3) : 0.4);
  if (resting) {
    // Coil up.
    const d = ss(clamp01(a.stateTime / 0.7));
    for (let i = 0; i < 6; i++) rot(p, r[2 + i] as number, 0, 0.78 * d, 0);
    rot(p, B, 0, 0.5 * d, 0);
    rot(p, H, -0.2 * d, 0.6 * d, 0);
  } else {
    rot(p, B, 0, Math.sin(ph) * amp * 0.5, 0);
    rot(p, H, 0, -Math.sin(ph) * amp * 0.5, 0);
    for (let i = 0; i < 6; i++) rot(p, r[2 + i] as number, 0, Math.sin(ph - (i + 1) * 0.95) * amp, 0);
  }
  if (dead) {
    const d = ss(clamp01(a.stateTime / 0.5));
    p[RZ] += d * PI * 0.5;
    p[PY] += d * k.halfW * 0.9;
    rot(p, JAW, -0.4 * d, 0, 0);
  } else if (isFish) {
    const f = Math.sin(t * 6);
    rot(p, FL, 0, 0.3, 0.25 + 0.3 * f);
    rot(p, FR, 0, -0.3, -0.25 - 0.3 * f);
    p[PY] += Math.sin(t * 1.6) * 0.3;
  } else if (!moving && !resting) {
    // A resting serpent holds its head off the ground.
    const lift = 0.38 + Math.sin(t * 1.1) * 0.04;
    rotAdd(p, B, lift, 0, 0);
    rotAdd(p, H, -lift * 0.8, 0, 0);
    rotAdd(p, r[2] as number, -lift, 0, 0);
  }
  if (a.action === A_NONE) return;
  const u = a.u;
  switch (ACTION_CLASS[a.action]) {
    case C_HEAVY: {
      const e = envelope(u, 0.1, 0.82);
      const w = easeOut(seg(u, 0, 0.45));
      const s = ss(seg(u, 0.45, 0.6));
      const lift = lerp(0.9 * w, -0.05, s);
      mix(p, B, lift, 0, 0, e);
      mix(p, r[2] as number, -lift, 0, 0, e);
      mix(p, H, lerp(-0.6 * w, 0.1, s), 0, 0, e);
      break;
    }
    case C_SPIN:
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      break;
    case C_RANGED:
    case C_CHANNEL: {
      const e = envelope(u, 0.15, 0.8);
      const q = ACTION_CLASS[a.action] === C_CHANNEL ? Math.sin(a.actionT * 34) * 0.06 : 0;
      mix(p, B, 0.6, q, 0, e);
      mix(p, r[2] as number, -0.6, 0, 0, e);
      mix(p, H, -0.3, q * 2, 0, e);
      mix(p, JAW, -0.7 * ss(seg(u, 0.35, 0.5)), 0, 0, e);
      break;
    }
    case C_GUARD: {
      const e = envelope(u, 0.1, 0.9);
      for (let i = 0; i < 6; i++) mix(p, r[2 + i] as number, 0, 0.7, 0, e);
      mix(p, H, 0.2, 0.4, 0, e);
      break;
    }
    case C_HURT: {
      const e = easeOut(seg(u, 0, 0.15)) * (1 - ss(seg(u, 0.15, 1)));
      p[PZ] += 1.2 * e;
      rotAdd(p, B, 0.15 * e, Math.sin(a.actionT * 28) * 0.2 * e, 0);
      break;
    }
    case C_EAT: {
      const e = envelope(u, 0.15, 0.85);
      mix(p, H, -0.5, 0, 0, e);
      mix(p, JAW, -0.3 - Math.sin(u * PI * 8) * 0.2, 0, 0, e);
      break;
    }
    case C_SWING: {
      const e = envelope(u);
      const s = ss(seg(u, 0.25, 0.48));
      mix(p, B, 0.15, lerp(-0.55, 0.55, s), 0, e);
      mix(p, H, -0.1, lerp(-0.3, 0.3, s), 0, e);
      p[PZ] -= 1.5 * s * e;
      break;
    }
    default: {
      // Strike: coil back, then snap forward with the jaw open.
      const e = envelope(u, 0.08, 0.72);
      const w = seg(u, 0, 0.3);
      const s = easeOut(seg(u, 0.3, 0.43));
      p[PZ] += lerp(1.5 * w, -3.5, s) * e;
      mix(p, B, lerp(0.3 * w, 0.05, s), 0, 0, e);
      mix(p, r[2] as number, lerp(-0.3 * w, -0.05, s), 0, 0, e);
      mix(p, H, lerp(-0.2 * w, 0.05, s), 0, 0, e);
      mix(p, JAW, -0.75 * w * (1 - seg(u, 0.4, 0.46)), 0, 0, e);
      break;
    }
  }
};

// ------------------------------------------------------------------------------------------- wisps

const wisp: Animator = (p, r, a) => {
  const CORE = r[0] as number;
  const SHELL = r[7] as number;
  const k = a.params;
  const t = a.time + a.seed * 20;
  const dead = a.loco === 'dead' ? ss(clamp01(a.stateTime / 0.7)) : 0;
  const rest = a.loco === 'sleep' || a.loco === 'sit' ? ss(clamp01(a.stateTime / 0.6)) : 0;
  let radius = k.orbit * (1 - 0.35 * rest);
  let rise = 0;
  let gather = 0;
  let angle = t * (1.6 + 2.2 * a.speedN) * (1 - 0.6 * rest);
  let coreScale = 1 + Math.sin(t * 4.1) * 0.07;
  p[PY] += (k.hover + Math.sin(t * 2.1) * a.params.bob) * (1 - dead) * (1 - 0.5 * rest);
  p[RX] -= 0.28 * a.speedN * (1 - dead);
  if (a.action !== A_NONE) {
    const u = a.u;
    switch (ACTION_CLASS[a.action]) {
      case C_HEAVY: {
        const up = easeOut(seg(u, 0, 0.45)) * (1 - ss(seg(u, 0.45, 0.58)));
        const hit = ss(seg(u, 0.45, 0.58)) * (1 - ss(seg(u, 0.7, 1)));
        p[PY] += up * 3 - hit * k.hover * 0.8;
        radius *= 1 + 0.9 * hit;
        coreScale *= 1 + 0.3 * hit;
        break;
      }
      case C_SPIN:
        angle += TAU * 3 * ss(seg(u, 0.05, 0.95));
        radius *= 1 + 0.6 * envelope(u, 0.15, 0.85);
        break;
      case C_RANGED: {
        gather = easeOut(seg(u, 0, 0.4)) * (1 - ss(seg(u, 0.45, 0.6)));
        coreScale *= 1 + 0.25 * ss(seg(u, 0.4, 0.5)) * (1 - ss(seg(u, 0.5, 0.8)));
        break;
      }
      case C_CHANNEL: {
        const e = envelope(u, 0.2, 0.8);
        rise = k.orbit * e;
        radius *= 1 - 0.35 * e;
        angle += TAU * 2 * ss(u);
        coreScale *= 1 + (0.3 + Math.sin(a.actionT * 24) * 0.06) * e;
        break;
      }
      case C_GUARD: {
        const e = envelope(u, 0.1, 0.9);
        radius *= 1 - 0.45 * e;
        angle += TAU * 2 * u;
        break;
      }
      case C_HURT: {
        const e = 1 - ss(u);
        radius *= 1 + 0.8 * e;
        coreScale *= 1 - 0.25 * e;
        p[PZ] += 1.2 * e * (1 - u);
        break;
      }
      default: {
        // Swings, lunges and eating: the bits spear forward and the core follows.
        const e = easeOut(seg(u, 0.2, 0.42)) * (1 - ss(seg(u, 0.5, 1)));
        gather = e;
        p[PZ] -= 2.2 * e;
        scale(p, CORE, 1 - 0.15 * e, 1 - 0.15 * e, 1 + 0.45 * e);
        break;
      }
    }
  }
  coreScale *= 1 - 0.65 * dead;
  scale(p, CORE, coreScale, coreScale, coreScale);
  rot(p, CORE, 0, (t * 0.8) % TAU, Math.sin(t * 1.7) * 0.12);
  rot(p, SHELL, 0, (-t * 0.5) % TAU, 0);
  scale(p, SHELL, 1 + Math.sin(t * 2.6) * 0.05, 1 - Math.sin(t * 2.6) * 0.05, 1 + Math.sin(t * 2.6) * 0.05);
  let count = 0;
  for (let i = 0; i < 6; i++) if ((r[1 + i] as number) >= 0) count++;
  let n = 0;
  for (let i = 0; i < 6; i++) {
    const bit = r[1 + i] as number;
    if (bit < 0) continue;
    const an = angle + (n * TAU) / count;
    const rr = radius * (1 + 0.1 * Math.sin(t * 1.7 + n * 2.1));
    const x = lerp(Math.cos(an) * rr, 0, gather);
    const y = lerp(Math.sin(t * 2.3 + n * 1.7) * rr * 0.35 + rise, 0, gather) - dead * (k.centerY - 0.5);
    const z = lerp(Math.sin(an) * rr, -radius * 1.3, gather);
    move(p, bit, x * (1 + dead * 0.5), y, z * (1 + dead * 0.5));
    rot(p, bit, (t * 2 + n) % TAU * (1 - dead), (t * 1.3 + n * 2) % TAU * (1 - dead), 0);
    n++;
  }
};

// ------------------------------------------------------------------------------------------ plants

const plant: Animator = (p, r, a) => {
  const BASE = r[0] as number;
  const STEM = r[1] as number;
  const HEAD = r[2] as number;
  const LL = r[3] as number;
  const LR = r[4] as number;
  const JAW = r[5] as number;
  const FL = r[6] as number;
  const FR = r[7] as number;
  const k = a.params;
  const t = a.time + a.seed * 20;
  const swayZ = Math.sin(t * 1.3) * k.wave * 0.5;
  const swayX = Math.sin(t * 0.9) * k.wave * 0.3;
  const flutter = Math.sin(t * 2);
  switch (a.loco) {
    case 'walk':
    case 'run':
    case 'climb':
    case 'swim': {
      const s = Math.sin(a.phase);
      const pace = clamp01(a.speedN * 5 + 0.3);
      if (FL >= 0 || FR >= 0) {
        rot(p, FL, s * k.swing * pace, 0, 0);
        rot(p, FR, -s * k.swing * pace, 0, 0);
        move(p, FL, 0, Math.max(0, Math.cos(a.phase)) * 0.6 * pace, 0);
        move(p, FR, 0, Math.max(0, -Math.cos(a.phase)) * 0.6 * pace, 0);
        p[PY] += (0.5 - 0.5 * Math.cos(a.phase * 2)) * k.bob * pace;
        rot(p, STEM, -0.12 * pace + Math.sin(a.phase * 2) * 0.06, 0, s * 0.08);
      } else {
        p[PY] += Math.abs(s) * k.bob * 2 * pace;
        squash(p, BASE, 1 - (1 - Math.abs(s)) * 0.15 * pace);
        rot(p, STEM, Math.sin(a.phase * 2 - 0.8) * 0.18 * pace, 0, s * 0.1);
      }
      rot(p, HEAD, Math.sin(a.phase * 2 - 1.4) * 0.1, 0, -s * 0.06);
      rot(p, LL, 0, 0, -0.15 - Math.abs(s) * 0.25);
      rot(p, LR, 0, 0, 0.15 + Math.abs(s) * 0.25);
      break;
    }
    case 'jump':
    case 'fall':
    case 'glide':
    case 'fly':
      scale(p, STEM, 1, 1.1, 1);
      rot(p, LL, 0, 0, -0.8 + flutter * 0.1);
      rot(p, LR, 0, 0, 0.8 - flutter * 0.1);
      break;
    case 'roll':
      pitchAboutCenter(p, wrapPi(-a.stateTime * 13), k.centerY);
      break;
    case 'sit':
    case 'sleep':
    case 'sail':
    case 'mounted': {
      const d = ss(clamp01(a.stateTime / 0.7));
      rot(p, STEM, -0.45 * d, 0, 0);
      rot(p, HEAD, -0.55 * d + Math.sin(t * 1.3) * 0.02, 0, 0);
      rot(p, LL, 0, 0, 0.5 * d);
      rot(p, LR, 0, 0, -0.5 * d);
      break;
    }
    case 'dead': {
      const d = ss(clamp01(a.stateTime / 0.7));
      rot(p, STEM, -1.15 * d, 0, 0.2 * d);
      rot(p, HEAD, -0.6 * d, 0, 0);
      rot(p, LL, 0, 0, 0.9 * d);
      rot(p, LR, 0, 0, -0.9 * d);
      rot(p, JAW, -0.5 * d, 0, 0);
      p[SY] *= 1 - 0.2 * d;
      break;
    }
    default:
      rot(p, STEM, swayX, 0, swayZ);
      rot(p, HEAD, -swayX * 0.5, Math.sin(t * 0.5) * 0.25, -swayZ * 0.6);
      rot(p, LL, 0, 0, -0.1 - 0.08 * flutter);
      rot(p, LR, 0, 0, 0.1 + 0.08 * Math.sin(t * 2 + 1));
      rot(p, JAW, -0.15 - 0.1 * Math.sin(t * 1.5), 0, 0);
      break;
  }
  if (a.action === A_NONE) return;
  const u = a.u;
  switch (ACTION_CLASS[a.action]) {
    case C_HEAVY: {
      const e = envelope(u, 0.1, 0.82);
      const w = easeOut(seg(u, 0, 0.45));
      const s = ss(seg(u, 0.45, 0.6));
      mix(p, STEM, lerp(0.7 * w, -1.1, s), 0, 0, e);
      mix(p, HEAD, lerp(0.3 * w, -0.2, s), 0, 0, e);
      squash(p, BASE, 1 - 0.2 * s * e);
      break;
    }
    case C_SPIN: {
      const e = envelope(u, 0.15, 0.85);
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      mix(p, LL, 0, 0, -0.5, e);
      mix(p, LR, 0, 0, 0.5, e);
      break;
    }
    case C_RANGED: {
      const e = envelope(u, 0.12, 0.8);
      const w = easeOut(seg(u, 0, 0.45));
      const s = easeOut(seg(u, 0.45, 0.56));
      mix(p, HEAD, lerp(0.45 * w, -0.3, s), 0, 0, e);
      mix(p, STEM, lerp(0.25 * w, -0.2, s), 0, 0, e);
      const puff = 1 + 0.28 * w * (1 - s);
      scale(p, HEAD, puff, puff, puff);
      mix(p, JAW, -0.7 * s, 0, 0, e);
      break;
    }
    case C_CHANNEL: {
      const e = envelope(u, 0.2, 0.8);
      const q = Math.sin(a.actionT * 30) * 0.05;
      mix(p, STEM, 0.2, 0, q, e);
      mix(p, HEAD, 0.5, 0, q * 2, e);
      mix(p, LL, 0, 0, -0.9, e);
      mix(p, LR, 0, 0, 0.9, e);
      mix(p, JAW, -0.8, 0, 0, e);
      const puff = 1 + (0.15 + q) * e;
      scale(p, HEAD, puff, puff, puff);
      break;
    }
    case C_GUARD: {
      const e = envelope(u, 0.1, 0.9);
      mix(p, LL, 0, -1.2, 0, e);
      mix(p, LR, 0, 1.2, 0, e);
      scale(p, STEM, 1, 1 - 0.15 * e, 1);
      mix(p, HEAD, -0.3, 0, 0, e);
      break;
    }
    case C_HURT: {
      const e = easeOut(seg(u, 0, 0.15)) * (1 - ss(seg(u, 0.15, 1)));
      mix(p, STEM, 0.5, 0, Math.sin(a.actionT * 26) * 0.2, e);
      mix(p, HEAD, 0.3, 0, 0, e);
      break;
    }
    case C_EAT: {
      const e = envelope(u, 0.15, 0.85);
      mix(p, STEM, -0.5, 0, 0, e);
      mix(p, HEAD, -0.5 + Math.sin(u * PI * 8) * 0.06, 0, 0, e);
      mix(p, JAW, -0.3 - Math.sin(u * PI * 8) * 0.25, 0, 0, e);
      break;
    }
    case C_LUNGE: {
      const e = envelope(u, 0.08, 0.72);
      const w = seg(u, 0, 0.3);
      const s = easeOut(seg(u, 0.3, 0.43));
      mix(p, STEM, lerp(0.5 * w, -0.95, s), 0, 0, e);
      mix(p, HEAD, lerp(0.2 * w, -0.3, s), 0, 0, e);
      mix(p, JAW, -0.85 * w * (1 - seg(u, 0.4, 0.46)), 0, 0, e);
      break;
    }
    default: {
      // Whip: the stem twists and the right leaf lashes across the front.
      const e = envelope(u);
      const w = easeOut(seg(u, 0, 0.28));
      const s = ss(seg(u, 0.28, 0.5));
      mix(p, STEM, -0.2 * s, lerp(-0.6 * w, 0.7, s), 0, e);
      mix(p, LR, 0, lerp(-0.5 * w, 1.3, s), 0.3, e);
      mix(p, HEAD, 0, lerp(0.3 * w, -0.3, s), 0, e);
      break;
    }
  }
};

const still: Animator = () => {};

export const ANIMATORS: Record<Archetype, Animator> = {
  humanoid, brute, quadruped, drake, bird, blob, arachnid, crab, serpent, wisp, plant, static: still,
};

export function createAnimInput(params: AnimParams): AnimInput {
  return {
    loco: 'idle', time: 0, phase: 0, speedN: 0, run: 0, vy: 0, stateTime: 0, action: A_NONE, u: 0, actionT: 0, seed: 0,
    airborne: false, params,
  };
}

/** Compute the full pose of a model for one moment. Resets the pose first. */
export function samplePose(archetype: Archetype, p: Float32Array, roles: Int16Array, a: AnimInput): void {
  resetPose(p);
  ANIMATORS[archetype](p, roles, a);
}

const BLEND_TIME = 0.12;
const ACTION_BLEND_TIME = 0.06;
const LAND_TIME = 0.3;
const WRAP_JUMP = PI * 1.5;
const AIR_STATES = new Set<LocomotionAnim>(['jump', 'fall', 'glide']);
const FREE_MOVE_STATES = new Set<LocomotionAnim>(['swim', 'climb', 'fly']);

/**
 * Per-entity animation state: advances the locomotion cycle by distance travelled, cross-fades
 * between states, and adds the secondary motion every archetype shares (leaning into turns,
 * squash and stretch around jumps and landings).
 */
export class PoseController {
  /** The pose to display, valid after `update`. */
  readonly pose: Float32Array;
  private readonly from: Float32Array;
  private readonly input: AnimInput;
  private blend = 1;
  private blendTime = BLEND_TIME;
  private loco: LocomotionAnim | null = null;
  private actionName: string | null = null;
  private actionT = 0;
  private stateTime = 0;
  private phase = 0;
  private run = 0;
  private land = 0;
  private lean = 0;

  constructor(readonly archetype: Archetype, private readonly roles: Int16Array, partCount: number, params: AnimParams, seed: number) {
    this.pose = new Float32Array(poseSize(archetype, partCount));
    this.from = new Float32Array(this.pose.length);
    resetPose(this.pose);
    this.input = createAnimInput(params);
    this.input.seed = seed;
    this.phase = seed * TAU;
  }

  private startBlend(time: number): void {
    this.from.set(this.pose);
    this.blend = 0;
    this.blendTime = time;
  }

  /**
   * @param time continuous seconds for idle motion
   * @param speed horizontal speed in blocks per second
   * @param vy vertical speed in blocks per second
   * @param yawRate turning speed in radians per second
   */
  update(
    dt: number, time: number, loco: LocomotionAnim, actionName: string | null, actionT: number, actionDuration: number,
    speed: number, vy: number, yawRate: number, airborne: boolean,
  ): Float32Array {
    const a = this.input;
    const k = a.params;
    if (loco !== this.loco) {
      if (this.loco !== null) {
        this.startBlend(BLEND_TIME);
        if (AIR_STATES.has(this.loco) && !AIR_STATES.has(loco) && loco !== 'dead' && loco !== 'swim' && loco !== 'climb') this.land = 1;
      }
      this.loco = loco;
      this.stateTime = 0;
    } else {
      this.stateTime += dt;
    }
    if (actionName !== this.actionName || (actionName !== null && actionT < this.actionT - 1e-4)) {
      this.startBlend(actionName !== null ? ACTION_BLEND_TIME : BLEND_TIME);
      this.actionName = actionName;
    }
    this.actionT = actionT;

    const travel = FREE_MOVE_STATES.has(loco) ? Math.hypot(speed, vy) : speed;
    this.run += ((loco === 'run' ? 1 : 0) - this.run) * (1 - Math.exp(-10 * dt));
    this.phase = (this.phase + (travel / (k.stride * (1 + 0.35 * this.run))) * TAU * dt) % TAU;
    this.land = Math.max(0, this.land - dt / LAND_TIME);
    const leanTarget = Math.max(-0.3, Math.min(0.3, yawRate * 0.035)) * clamp01(speed / k.runSpeed + 0.15);
    this.lean += (leanTarget - this.lean) * (1 - Math.exp(-8 * dt));

    a.loco = loco;
    a.time = time;
    a.phase = this.phase;
    a.speedN = clamp01(speed / k.runSpeed);
    a.run = this.run;
    a.vy = vy;
    a.stateTime = this.stateTime;
    a.action = actionId(actionName);
    a.actionT = actionT;
    a.u = actionDuration > 0 ? clamp01(actionT / actionDuration) : 1;
    a.airborne = airborne;

    const p = this.pose;
    samplePose(this.archetype, p, this.roles, a);

    if (this.archetype !== 'static' && loco !== 'dead' && loco !== 'sleep') {
      p[RZ] += this.lean;
      let stretch = 1;
      if (loco === 'jump') stretch += Math.max(0, Math.min(0.12, vy * 0.012));
      else if (loco === 'fall') stretch += Math.max(0, Math.min(0.1, -vy * 0.006));
      stretch -= 0.24 * this.land * this.land;
      const side = 1 / Math.sqrt(stretch);
      p[SX] *= side;
      p[SY] *= stretch;
      p[SZ] *= side;
    }

    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.blendTime);
      const w = ss(this.blend);
      const f = this.from;
      for (let i = 0; i < p.length; i++) {
        let d = (p[i] as number) - (f[i] as number);
        // Spins and continuous rotations wrap around: a jump of nearly a whole turn is really a small step.
        if (i % POSE_STRIDE < 3) {
          if (d > WRAP_JUMP) d -= TAU;
          else if (d < -WRAP_JUMP) d += TAU;
        }
        p[i] = (f[i] as number) + d * w;
      }
    }
    return p;
  }
}
