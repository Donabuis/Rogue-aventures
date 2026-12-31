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

const BIPED_JOINTS = ['foreL', 'foreR', 'shinL', 'shinR', 'skirtF', 'skirtB'];
const QUAD_JOINTS = ['shinFL', 'shinFR', 'shinBL', 'shinBR'];

/**
 * Parts any model may have, animated the same way on all of them: lids that blink, ears, and hanging
 * cloth and hair that lag behind the body on springs.
 */
export const SHARED_ROLES = ['eyes', 'earL', 'earR', 'cape', 'cape2', 'scarf', 'hair', 'hair2'] as const;

/**
 * Part names each archetype's animator drives, in the order its code indexes them. Missing parts
 * are skipped. Names starting with '@' are virtual slots appended after the real parts: '@handR'
 * and '@handL' carry, in their rx channel, how much a held item is raised to its carry angle
 * (1 while idle or travelling, 0 while an attack needs the weapon in line with the swing).
 */
export const ARCHETYPE_ROLES: Record<Archetype, readonly string[]> = {
  humanoid: ['torso', 'head', 'armL', 'armR', 'legL', 'legR', 'tail', 'wingL', 'wingR', 'jaw', '@handR', '@handL', ...BIPED_JOINTS],
  brute: ['torso', 'head', 'armL', 'armR', 'legL', 'legR', 'tail', 'wingL', 'wingR', 'jaw', '@handR', '@handL', ...BIPED_JOINTS],
  quadruped: ['body', 'head', 'legFL', 'legFR', 'legBL', 'legBR', 'tail', 'jaw', 'neck', 'wingL', 'wingR', 'tail2', ...QUAD_JOINTS],
  drake: ['body', 'head', 'legFL', 'legFR', 'legBL', 'legBR', 'tail', 'jaw', 'neck', 'wingL', 'wingR', 'tail2', ...QUAD_JOINTS],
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

/** Pose slot of every role of an archetype in a rig, then of the shared roles (-1 when the model has no such part). */
export function resolveRoles(archetype: Archetype, rig: Rig): Int16Array {
  const roles = [...ARCHETYPE_ROLES[archetype], ...SHARED_ROLES];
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
  /** 1 right after touching the ground .. 0 once the landing is absorbed. */
  land: number;
  /** 1 while fighting, fading to 0 a few seconds after the last blow. */
  alert: number;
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
// Offsets are written for a leg of 5 voxels and scaled by `unit` to the model's own proportions.

const unit = (a: AnimInput): number => a.params.legH / 5;

/** Blend one arm (shoulder rotation and elbow bend) towards a pose. `side` is -1 for the left arm, and mirrors y and z. */
function arm(p: Float32Array, r: Int16Array, side: number, x: number, y: number, z: number, elbow: number, w: number): void {
  mix(p, r[side < 0 ? 2 : 3] as number, x, y * side, z * side, w);
  mix(p, r[side < 0 ? 12 : 13] as number, elbow, 0, 0, w);
}
/** Same for a leg: hip rotation, outward splay and knee bend (0 straight, positive folds the shin back). */
function leg(p: Float32Array, r: Int16Array, side: number, x: number, splay: number, knee: number, w: number): void {
  mix(p, r[side < 0 ? 4 : 5] as number, x, 0, splay * side, w);
  mix(p, r[side < 0 ? 14 : 15] as number, -knee, 0, 0, w);
}

/** Skirts, tabards and aprons are pushed by the thighs so legs never cut through them. */
function drapeSkirts(p: Float32Array, r: Int16Array): void {
  const SF = r[16] as number;
  const SB = r[17] as number;
  if (SF < 0 && SB < 0) return;
  const l = p[(r[4] as number) * POSE_STRIDE + RX] as number;
  const rr = p[(r[5] as number) * POSE_STRIDE + RX] as number;
  const torso = p[(r[0] as number) * POSE_STRIDE + RX] as number;
  rot(p, SF, Math.max(0, Math.max(l, rr)) * 0.92 - torso, 0, 0);
  rot(p, SB, Math.min(0, Math.min(l, rr)) * 0.92 - torso, 0, 0);
}

function bipedWalk(p: Float32Array, r: Int16Array, a: AnimInput, sway: number, lean: number): void {
  const s = Math.sin(a.phase);
  const pace = clamp01(a.speedN * 5 + 0.25);
  const run = a.run;
  const amp = a.params.swing * (0.8 + 0.6 * run) * pace;
  const q = unit(a);
  // Thighs swing; each knee folds as its leg travels forward, higher and earlier when running.
  const flex = (0.75 + 0.8 * run) * pace;
  leg(p, r, -1, s * amp + 0.12 * run * pace, 0.02, 0.1 * pace + flex * Math.max(0, Math.cos(a.phase + 0.45)), 1);
  leg(p, r, 1, -s * amp + 0.12 * run * pace, 0.02, 0.1 * pace + flex * Math.max(0, -Math.cos(a.phase + 0.45)), 1);
  const elbow = 0.22 + 1.15 * run;
  const swing = amp * (0.8 - 0.1 * run);
  arm(p, r, -1, -s * swing - 0.1 * run, 0, 0.09 + 0.06 * run, elbow - s * 0.22 * pace, 1);
  arm(p, r, 1, s * swing - 0.1 * run, 0, 0.09 + 0.06 * run, elbow + s * 0.22 * pace, 1);
  // The chest turns against the hips and the weight rolls over the planted foot.
  const twist = s * (0.13 + 0.1 * run) * pace;
  rot(p, r[0] as number, -(0.05 + 0.2 * run) * pace * lean + Math.cos(a.phase * 2) * 0.02 * pace, twist, -s * sway);
  rot(p, r[1] as number, (0.03 + 0.14 * run) * pace * lean, -twist * 0.85, s * sway * 0.7);
  p[RZ] += Math.cos(a.phase) * 0.025 * pace;
  p[PX] += Math.cos(a.phase) * 0.22 * pace * q * (1 - 0.6 * run);
  const reach = a.params.legH * (1 - Math.cos(s * amp));
  const flight = Math.abs(s) * a.params.bob * 1.9 * q;
  p[PY] += lerp(-reach * 0.85, flight - reach * 0.3, run) * pace;
  rot(p, r[6] as number, -0.15, -s * 0.3, 0);
}

/** Small things a waiting character does, one every dozen seconds. Returns nothing: it blends over the idle pose. */
function idleVariety(p: Float32Array, r: Int16Array, a: AnimInput, t: number): void {
  const slot = Math.floor(t / 11);
  const e = envelope(seg(t / 11 - slot, 0.1, 0.42), 0.25, 0.7) * (1 - a.alert);
  if (e <= 0) return;
  const T = r[0] as number;
  const H = r[1] as number;
  switch ((slot * 7919 + Math.floor(a.seed * 97)) % 4) {
    case 0:
      // A stretch: arms up and back, chest open, on tiptoe.
      arm(p, r, -1, 2.75, 0, 0.5, 0.75, e);
      arm(p, r, 1, 2.75, 0, 0.5, 0.75, e);
      mix(p, T, 0.16, 0, 0, e);
      mix(p, H, 0.26, 0, 0, e);
      p[PY] += 0.25 * unit(a) * e;
      break;
    case 1:
      // Shades the eyes and scans the horizon.
      arm(p, r, 1, 2.1, 0, -0.35, 1.35, e);
      mix(p, T, -0.05, Math.sin(t * 0.9) * 0.22, 0, e);
      mix(p, H, 0.02, Math.sin(t * 0.9) * 0.5, 0, e);
      break;
    case 2:
      // Weight on one hip, a hand resting on it.
      arm(p, r, -1, -0.35, 0, 0.75, 1.25, e);
      mix(p, T, 0, 0.12, 0.05, e);
      p[RZ] -= 0.035 * e;
      break;
    default:
      // Looks down and rolls the shoulders.
      mix(p, H, -0.3, 0.12, 0, e);
      arm(p, r, -1, -0.12, 0, 0.16, 0.5 + 0.12 * Math.sin(t * 3), e);
      arm(p, r, 1, -0.12, 0, 0.16, 0.5 - 0.12 * Math.sin(t * 3), e);
      break;
  }
}

function humanoidLoco(p: Float32Array, r: Int16Array, a: AnimInput): void {
  const T = r[0] as number;
  const H = r[1] as number;
  const k = a.params;
  const q = unit(a);
  const t = a.time + a.seed * 20;
  const breath = Math.sin(t * 1.7);
  const busyHands = a.loco === 'climb' || a.loco === 'swim' || a.loco === 'glide' || a.loco === 'roll' || a.loco === 'fly';
  rot(p, r[10] as number, busyHands ? 0 : 1, 0, 0);
  rot(p, r[11] as number, busyHands ? 0 : 1, 0, 0);
  switch (a.loco) {
    case 'walk':
    case 'run':
      bipedWalk(p, r, a, 0.035, 1);
      break;
    case 'jump': {
      // Springs off one leg, the other knee drives up.
      const up = clamp01(a.vy / 9);
      rot(p, T, -0.1, 0.1, 0);
      rot(p, H, 0.16, -0.06, 0);
      arm(p, r, -1, lerp(0.5, 1.5, up), 0, 0.5, 0.7, 1);
      arm(p, r, 1, lerp(0.2, -0.7, up), 0, 0.45, 0.6, 1);
      leg(p, r, -1, lerp(0.6, 1.25, up), 0.05, lerp(0.7, 1.5, up), 1);
      leg(p, r, 1, -0.28, 0.05, 0.45, 1);
      break;
    }
    case 'fall': {
      const f = Math.sin(t * 9) * 0.12;
      rot(p, T, 0.05, 0, f * 0.2);
      rot(p, H, -0.12, 0, 0);
      arm(p, r, -1, 0.35 + f, 0, 1.45, 0.45 - f, 1);
      arm(p, r, 1, 0.35 - f, 0, 1.45, 0.45 + f, 1);
      leg(p, r, -1, 0.5 - f, 0.14, 0.75 + f, 1);
      leg(p, r, 1, 0.05 + f, 0.14, 0.55 - f, 1);
      break;
    }
    case 'swim': {
      // A breaststroke when travelling, treading water when not.
      const m = clamp01(a.speedN * 6);
      const c = Math.cos(a.phase);
      const reach = ss(0.5 + 0.5 * c);
      const kick = ss(0.5 + 0.5 * Math.cos(a.phase + 1.1));
      const tread = Math.sin(t * 3.2);
      pitchAboutCenter(p, -1.25 * m, k.centerY);
      arm(p, r, -1, lerp(0.75 + 0.2 * tread, lerp(1.35, 2.98, reach), m), 0, lerp(0.75 + 0.3 * tread, lerp(1.1, 0.06, reach), m), lerp(0.7, lerp(1.1, 0, reach), m), 1);
      arm(p, r, 1, lerp(0.75 - 0.2 * tread, lerp(1.35, 2.98, reach), m), 0, lerp(0.75 + 0.3 * tread, lerp(1.1, 0.06, reach), m), lerp(0.7, lerp(1.1, 0, reach), m), 1);
      leg(p, r, -1, lerp(0.35 + 0.35 * tread, 0.75 * kick, m), lerp(0.12, 0.5 * kick, m), lerp(0.6 + 0.4 * tread, 1.6 * kick, m), 1);
      leg(p, r, 1, lerp(0.35 - 0.35 * tread, 0.75 * kick, m), lerp(0.12, 0.5 * kick, m), lerp(0.6 - 0.4 * tread, 1.6 * kick, m), 1);
      rot(p, H, 0.85 * m, 0, 0);
      p[PZ] += c * 0.5 * q * m;
      p[PY] += Math.sin(t * 2) * 0.3 * q;
      break;
    }
    case 'climb': {
      const s = Math.sin(a.phase);
      const L = 0.5 + 0.5 * s;
      const R = 0.5 - 0.5 * s;
      rot(p, T, 0.04, s * 0.12, s * 0.07);
      rot(p, H, 0.4, -s * 0.15, 0);
      arm(p, r, -1, lerp(1.7, 2.9, L), 0, 0.2, lerp(1.25, 0.15, L), 1);
      arm(p, r, 1, lerp(1.7, 2.9, R), 0, 0.2, lerp(1.25, 0.15, R), 1);
      leg(p, r, -1, lerp(0.25, 1.35, R), 0.25, lerp(0.35, 1.7, R), 1);
      leg(p, r, 1, lerp(0.25, 1.35, L), 0.25, lerp(0.35, 1.7, L), 1);
      break;
    }
    case 'glide': {
      // Hangs from the bar with the legs trailing, banking with the wind.
      const sway = Math.sin(t * 1.3);
      p[RX] += -0.42 + sway * 0.04;
      p[RZ] += Math.sin(t * 0.9) * 0.05;
      rot(p, T, -0.08, 0, sway * 0.04);
      rot(p, H, 0.42, 0, 0);
      arm(p, r, -1, PI + 0.38, 0, 0.16, 0.06, 1);
      arm(p, r, 1, PI + 0.38, 0, 0.16, 0.06, 1);
      leg(p, r, -1, -0.2 + sway * 0.1, 0.05, 0.35 - sway * 0.12, 1);
      leg(p, r, 1, -0.05 - sway * 0.1, 0.05, 0.75 + sway * 0.12, 1);
      break;
    }
    case 'roll':
      // Tucked into a ball: knees to the chest, hands around the shins.
      pitchAboutCenter(p, wrapPi(-a.stateTime * 14), k.centerY * 0.62);
      p[PY] -= k.centerY * 0.3;
      rot(p, T, -0.65, 0, 0);
      rot(p, H, -0.6, 0, 0);
      arm(p, r, -1, 1.25, 0, 0.05, 1.1, 1);
      arm(p, r, 1, 1.25, 0, 0.05, 1.1, 1);
      leg(p, r, -1, 1.9, 0.05, 2.1, 1);
      leg(p, r, 1, 1.75, 0.05, 2.1, 1);
      break;
    case 'mounted': {
      const bounce = Math.sin(a.phase * 2) * a.speedN;
      p[PY] += bounce * 0.4 * q;
      rot(p, T, -0.06 - 0.16 * a.speedN - bounce * 0.05, 0, 0);
      rot(p, H, 0.06 + 0.12 * a.speedN, 0, 0);
      arm(p, r, -1, 0.55 + bounce * 0.1, 0, 0.02, 0.85, 1);
      arm(p, r, 1, 0.55 + bounce * 0.1, 0, 0.02, 0.85, 1);
      leg(p, r, -1, 1.25, 0.5, 1.15, 1);
      leg(p, r, 1, 1.25, 0.5, 1.15, 1);
      break;
    }
    case 'sail':
      p[PY] -= k.legH * 0.85;
      rot(p, T, 0.08, 0, Math.sin(t * 0.8) * 0.04);
      rot(p, H, 0, Math.sin(t * 0.4) * 0.2, 0);
      arm(p, r, -1, 0.5, 0, 0.05, 0.5, 1);
      arm(p, r, 1, -0.45, 0, 0.4, 0.3, 1);
      leg(p, r, -1, 1.75, 0.12, 0.5, 1);
      leg(p, r, 1, 1.6, 0.12, 0.25, 1);
      break;
    case 'fly':
      pitchAboutCenter(p, -1.2, k.centerY);
      rot(p, H, 0.95, 0, 0);
      arm(p, r, -1, 0.1, 0, 0.35, 0.2, 1);
      arm(p, r, 1, 2.95, 0, 0.12, 0.05, 1);
      leg(p, r, -1, -0.05 + Math.sin(t * 3) * 0.06, 0.04, 0.5, 1);
      leg(p, r, 1, -0.05 - Math.sin(t * 3) * 0.06, 0.04, 0.12, 1);
      p[PY] += Math.sin(t * 2.2) * 0.4 * q;
      break;
    case 'sit':
      p[PY] -= k.legH * 0.84;
      rot(p, T, 0.14 + breath * 0.012, 0, 0);
      rot(p, H, -0.06, Math.sin(t * 0.45) * 0.22, 0);
      arm(p, r, -1, -0.5, 0, 0.3, 0.05, 1);
      arm(p, r, 1, 0.8, 0, 0.1, 0.7, 1);
      leg(p, r, -1, 1.55, 0.14, 0.08, 1);
      leg(p, r, 1, 2.15, 0.1, 1.55, 1);
      break;
    case 'sleep': {
      const d = ss(clamp01(a.stateTime / 0.6));
      pitchAboutCenter(p, d * PI * 0.5, k.centerY);
      p[PY] -= d * (k.centerY - 1.35 * q);
      scale(p, T, 1, 1 + breath * 0.02, 1 + breath * 0.03);
      rot(p, H, 0, 0.35 * d, 0);
      arm(p, r, -1, 0.35, 0, 0.3, 1.9, d);
      arm(p, r, 1, 0, 0, 0.35, 0.2, d);
      leg(p, r, -1, 0.35, 0.1, 0.7, d);
      leg(p, r, 1, 0, 0.08, 0.05, d);
      break;
    }
    case 'dead': {
      // Buckles at the knees, falls back, bounces once and lies still.
      const buckle = Math.sin(PI * seg(a.stateTime, 0, 0.3));
      const d = seg(a.stateTime, 0.08, 0.55);
      const fall = d * d * (1 + 0.25 * (1 - d));
      const bounce = Math.sin(PI * seg(a.stateTime, 0.55, 0.85)) * 0.07;
      p[RX] += PI * 0.5 * fall - bounce;
      p[PY] += fall * 1.35 * q - buckle * 0.9 * q + bounce * 3 * q;
      const rest = ss(d);
      rot(p, H, 0.1 * rest + bounce * 2, 0.55 * rest, 0);
      rot(p, T, -0.2 * buckle, 0, 0);
      arm(p, r, -1, 0.15, 0, 0.95, 0.35, rest);
      arm(p, r, 1, -0.1, 0, 0.6, 0.6 + bounce * 4, rest);
      leg(p, r, -1, 0.65, 0.22, 1.1, rest);
      leg(p, r, 1, 0.02, 0.18, 0.06, rest);
      if (buckle > 0) {
        leg(p, r, -1, 0.7, 0.1, 1.2, buckle);
        leg(p, r, 1, 0.5, 0.1, 1.1, buckle * 0.8);
      }
      break;
    }
    default: {
      const shift = Math.sin(t * 0.37);
      const g = a.alert;
      scale(p, T, 1 + 0.008 * breath, 1 + 0.014 * breath, 1 + 0.02 * breath);
      rot(p, T, -0.1 * g, shift * 0.03 - 0.28 * g, shift * 0.02);
      rot(p, H, 0.03 * breath + 0.06 * g, 0.16 * Math.sin(t * 0.43) * (1 - g) + 0.07 * Math.sin(t * 1.13) + 0.26 * g, -shift * 0.02);
      arm(p, r, -1, lerp(0.05 * Math.sin(t * 0.9), 0.55, g), 0, lerp(0.09 + 0.025 * breath, 0.05, g), lerp(0.16 + 0.04 * breath, 1.1, g), 1);
      arm(p, r, 1, lerp(-0.05 * Math.sin(t * 0.9), 0.3 + 0.04 * breath, g), 0, lerp(0.09 + 0.025 * breath, 0.16, g), lerp(0.18 + 0.04 * breath, 0.75, g), 1);
      // Weight drifts from one leg to the other; ready for a fight the stance widens and sinks.
      leg(p, r, -1, 0.03 + 0.3 * g, 0.05 + 0.05 * g + shift * 0.02, 0.06 + 0.06 * shift + 0.35 * g, 1);
      leg(p, r, 1, -0.03 - 0.3 * g, 0.05 + 0.05 * g - shift * 0.02, 0.06 - 0.06 * shift + 0.25 * g, 1);
      p[PX] += shift * 0.12 * q;
      p[PY] -= (0.04 + 0.3 * g) * q;
      rot(p, r[6] as number, 0, Math.sin(t * 1.4) * 0.25, 0);
      if (g < 1) idleVariety(p, r, a, t);
      break;
    }
  }
  if (a.land > 0 && (a.loco === 'idle' || a.loco === 'walk' || a.loco === 'run')) {
    // Knees take the landing.
    const e = a.land * a.land * (a.loco === 'idle' ? 1 : 0.55);
    leg(p, r, -1, 0.85, 0.08, 1.45, e);
    leg(p, r, 1, 0.7, 0.08, 1.35, e);
    arm(p, r, -1, -0.35, 0, 0.55, 0.5, e * 0.8);
    arm(p, r, 1, -0.35, 0, 0.55, 0.5, e * 0.8);
    mix(p, T, -0.3, 0, 0, e);
    p[PY] -= 1.5 * q * e;
  }
}

function humanoidAction(p: Float32Array, r: Int16Array, a: AnimInput): void {
  const T = r[0] as number;
  const H = r[1] as number;
  const u = a.u;
  const q = unit(a);
  // Legs only take part in a clip when they are not busy walking.
  const planted = a.loco === 'idle' ? 1 : 0;
  if (a.action !== A_HURT && a.action !== A_EAT && a.action !== A_INTERACT && a.action !== A_ROAR) {
    // Attacks, casts and guards bring the weapon down from its carry angle into line with the arm.
    const lower = envelope(u, 0.1, 0.85);
    mix(p, r[10] as number, 0, 0, 0, lower);
    mix(p, r[11] as number, 0, 0, 0, a.action === A_BLOCK ? 0 : lower);
  }
  switch (a.action) {
    case A_SLASH2: {
      // Backhand: coils across the body and rips out to the right.
      const e = envelope(u);
      const w = easeOut(seg(u, 0, 0.22));
      const s = ss(seg(u, 0.2, 0.46));
      const f = easeOut(seg(u, 0.46, 0.75));
      arm(p, r, 1, lerp(1.35, 1.2, s) - 0.35 * f, 0, lerp(-1.0 * w, 0.95, s) + 0.25 * f, lerp(1.05 * w, 0.1, s) + 0.25 * f, e);
      arm(p, r, -1, lerp(0.5, -0.45, s), 0, 0.35, 0.7, e);
      mix(p, T, -0.1, lerp(0.55 * w, -0.62, s) - 0.1 * f, 0.06 * s, e);
      mix(p, H, 0.04, lerp(-0.35 * w, 0.42, s), 0, e);
      leg(p, r, -1, lerp(0.45, -0.3, s), 0.08, 0.3, e * planted);
      leg(p, r, 1, lerp(-0.25, 0.5, s), 0.08, 0.4, e * planted);
      p[PZ] -= 0.9 * q * s * e;
      break;
    }
    case A_SLASH3: {
      // Finisher: a hop with both hands overhead, driven into the ground.
      const e = envelope(u, 0.12, 0.84);
      const w = easeOut(seg(u, 0, 0.28));
      const s = ss(seg(u, 0.28, 0.47));
      const f = easeOut(seg(u, 0.47, 0.7));
      const x = lerp(2.65 * w, 0.75, s) - 0.35 * f;
      const bend = lerp(0.95 * w, 0.05, s);
      arm(p, r, 1, x, 0, -0.24, bend, e);
      arm(p, r, -1, x, 0, -0.24, bend, e);
      mix(p, T, lerp(0.32 * w, -0.5, s) - 0.08 * f, 0, 0, e);
      mix(p, H, lerp(0.1 * w, 0.32, s), 0, 0, e);
      const hop = Math.sin(PI * seg(u, 0.06, 0.46));
      leg(p, r, -1, lerp(0.8, 0.55, s), 0.1, lerp(1.1, 0.85, s), e * Math.max(planted, hop));
      leg(p, r, 1, lerp(0.2, -0.35, s), 0.1, lerp(0.9, 0.35, s), e * Math.max(planted, hop));
      p[PY] += (hop * 1.7 - 0.9 * s * planted) * q * e;
      p[PZ] -= 1.1 * q * s * e;
      break;
    }
    case A_HEAVY:
    case A_SLAM: {
      const e = envelope(u, 0.1, 0.84);
      const w = easeOut(seg(u, 0, 0.4));
      const s = ss(seg(u, 0.42, 0.58));
      const f = easeOut(seg(u, 0.58, 0.8));
      const x = lerp(2.75 * w, 0.55, s) - 0.25 * f;
      const tremble = Math.sin(a.actionT * 40) * 0.02 * w * (1 - s);
      arm(p, r, 1, x + tremble, 0, -0.1, lerp(1.0 * w, 0.02, s), e);
      arm(p, r, -1, x * 0.95 + tremble, 0, -0.35, lerp(1.1 * w, 0.1, s), e);
      mix(p, T, lerp(0.3 * w, -0.62, s), lerp(-0.6 * w, 0.42, s), 0, e);
      mix(p, H, lerp(0.08 * w, 0.4, s), lerp(0.4 * w, -0.25, s), 0, e);
      leg(p, r, -1, lerp(0.35 * w, 0.85, s), 0.12, lerp(0.5 * w, 1.15, s), e * planted);
      leg(p, r, 1, lerp(-0.35 * w, -0.45, s), 0.12, lerp(0.3 * w, 0.35, s), e * planted);
      p[PY] -= (0.5 * w * (1 - s) + 1.35 * s) * q * e;
      p[PZ] += lerp(0.8 * w, -1.5, s) * q * e;
      break;
    }
    case A_THRUST: {
      const e = envelope(u, 0.1, 0.75);
      const w = easeOut(seg(u, 0, 0.28));
      const s = easeOut(seg(u, 0.3, 0.44));
      // The weapon points along the forearm's forward axis: the elbow opens while the shoulder closes, so the tip runs straight.
      arm(p, r, 1, lerp(-0.85 * w, 0.95, s), 0, lerp(0.25 * w, -0.08, s), lerp(0.95 * w, -0.72, s), e);
      move(p, r[3] as number, 0, 0.5 * q * s * e, lerp(0.9 * w, -1.5, s) * q * e);
      arm(p, r, -1, lerp(0.7 * w, -0.65, s), 0, 0.3, 0.6, e);
      mix(p, T, lerp(-0.05, -0.32, s), lerp(-0.6 * w, 0.5, s), 0, e);
      mix(p, H, 0.24 * s, lerp(0.42 * w, -0.35, s), 0, e);
      leg(p, r, -1, lerp(0.1, 0.95, s), 0.05, lerp(0.4, 1.0, s), e * planted);
      leg(p, r, 1, lerp(-0.15, -0.6, s), 0.05, lerp(0.45, 0.12, s), e * planted);
      p[PY] -= 0.75 * q * s * e * planted;
      p[PZ] += lerp(0.6 * w, -1.9, s) * q * e;
      break;
    }
    case A_SPIN: {
      const e = envelope(u, 0.15, 0.85);
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      arm(p, r, 1, 0.35, 0, 1.4, 0.05, e);
      arm(p, r, -1, 0.3, 0, 1.1, 0.7, e);
      mix(p, T, -0.18, 0.25, 0, e);
      mix(p, H, 0.05, 0.3, 0, e);
      leg(p, r, -1, 0.35, 0.2, 0.6, e * planted);
      leg(p, r, 1, -0.2, 0.25, 0.4, e * planted);
      p[PY] += (Math.sin(PI * u) * 0.8 - 0.4) * q * e;
      break;
    }
    case A_SHOOT: {
      // Sideways stance, string hand to the cheek, loose, and the hand flicks back.
      const e = envelope(u, 0.15, 0.85);
      const draw = easeOut(seg(u, 0.12, 0.56));
      const loose = easeOut(seg(u, 0.6, 0.66));
      mix(p, T, 0.02, -0.75 - 0.08 * draw, 0, e);
      mix(p, H, 0, 0.7 + 0.05 * draw, 0.05 * draw, e);
      arm(p, r, -1, 1.52, 0, 0.75, 0.03, e);
      arm(p, r, 1, lerp(1.35, 1.2, draw), 0, lerp(lerp(-0.75, 0.15, draw), 0.55, loose), lerp(lerp(0.35, 1.75, draw), 1.5, loose), e);
      move(p, r[2] as number, 0, 0, 0.35 * q * loose * (1 - seg(u, 0.66, 0.8)) * e);
      leg(p, r, -1, 0.3, 0.1, 0.2, e * planted);
      leg(p, r, 1, -0.3, 0.12, 0.15, e * planted);
      break;
    }
    case A_CAST: {
      const e = envelope(u, 0.12, 0.78);
      const w = easeOut(seg(u, 0, 0.24));
      const s = easeOut(seg(u, 0.25, 0.4));
      const f = easeOut(seg(u, 0.4, 0.7));
      arm(p, r, 1, lerp(-0.6 * w, 1.5, s) - 0.15 * f, 0, 0.04, lerp(1.5 * w, 0.05, s), e);
      arm(p, r, -1, lerp(0.6 * w, 1.2, s), 0, 0.05, lerp(1.3 * w, 0.4, s), e);
      mix(p, T, lerp(0.12 * w, -0.24, s), lerp(-0.38 * w, 0.28, s), 0, e);
      mix(p, H, 0.12 * s, lerp(0.3 * w, -0.2, s), 0, e);
      leg(p, r, -1, lerp(0.05, 0.55, s), 0.06, lerp(0.2, 0.6, s), e * planted);
      leg(p, r, 1, lerp(-0.15, -0.35, s), 0.06, 0.2, e * planted);
      p[PZ] += lerp(0.5 * w, -0.9, s) * q * e;
      break;
    }
    case A_CAST_UP: {
      const e = envelope(u, 0.25, 0.75);
      const pulse = Math.sin(a.actionT * 7) * 0.06;
      arm(p, r, 1, 2.05 + pulse, 0, 0.35, 0.45, e);
      arm(p, r, -1, 2.55 + pulse, 0, 0.45, 0.35, e);
      mix(p, T, 0.16, 0, 0, e);
      mix(p, H, 0.38, 0, 0, e);
      leg(p, r, -1, -0.1, 0.06, 0.25, e * planted);
      leg(p, r, 1, 0.1, 0.06, 0.35, e * planted);
      p[PY] += (0.8 * e + Math.sin(a.actionT * 9) * 0.12 * e) * q;
      break;
    }
    case A_BLOCK: {
      const e = envelope(u, 0.1, 0.9);
      // The forearm turns so a strapped shield faces the threat.
      arm(p, r, -1, 0.75, 1.3, 0.15, 0, e);
      arm(p, r, 1, -0.35, 0, 0.25, 0.9, e);
      mix(p, T, -0.2, 0.22, 0, e);
      mix(p, H, 0.12, -0.14, 0, e);
      leg(p, r, -1, 0.55, 0.12, 0.75, e * planted);
      leg(p, r, 1, -0.3, 0.14, 0.55, e * planted);
      p[PY] -= 0.75 * q * e * planted;
      break;
    }
    case A_HURT: {
      // The head snaps first, the body follows and rights itself.
      const e = easeOut(seg(u, 0, 0.14)) * (1 - ss(seg(u, 0.16, 1)));
      const late = easeOut(seg(u, 0.05, 0.25)) * (1 - ss(seg(u, 0.25, 1)));
      mix(p, T, 0.4, 0.2, 0.08, late);
      mix(p, H, 0.4, -0.3, -0.1, e);
      arm(p, r, -1, 0.5, 0, 0.75, 0.9, late);
      arm(p, r, 1, 0.3, 0, 0.6, 0.7, late);
      leg(p, r, 1, -0.4, 0.08, 0.5, late * planted);
      leg(p, r, -1, 0.25, 0.08, 0.3, late * planted);
      p[PZ] += 1.0 * q * late;
      break;
    }
    case A_EAT: {
      const e = envelope(u, 0.15, 0.85);
      const nod = Math.sin(u * PI * 8);
      arm(p, r, 1, 0.95, 0, -0.35, 1.5 + nod * 0.12, e);
      mix(p, H, -0.14 + nod * 0.07, 0, 0, e);
      break;
    }
    case A_INTERACT: {
      const e = envelope(u, 0.2, 0.75);
      arm(p, r, 1, 1.05 + Math.sin(u * TAU) * 0.15, 0, -0.08, 0.35, e);
      mix(p, T, -0.24, 0.16, 0, e);
      mix(p, H, -0.08, -0.05, 0, e);
      break;
    }
    case A_BITE: {
      const e = easeOut(seg(u, 0.15, 0.4)) * (1 - ss(seg(u, 0.5, 1)));
      mix(p, T, -0.48, 0, 0, e);
      mix(p, H, 0.3, 0, 0, e);
      arm(p, r, -1, -0.6, 0, 0.35, 0.8, e);
      arm(p, r, 1, -0.6, 0, 0.35, 0.8, e);
      p[PZ] -= 1.2 * q * e;
      break;
    }
    case A_ROAR: {
      const e = envelope(u, 0.2, 0.8);
      const shake = Math.sin(a.actionT * 38) * 0.04;
      mix(p, T, 0.28, 0, shake, e);
      mix(p, H, 0.45, 0, shake * 2, e);
      arm(p, r, -1, -0.3, 0, 0.95, 1.1 + shake, e);
      arm(p, r, 1, -0.3, 0, 0.95, 1.1 - shake, e);
      leg(p, r, -1, 0.2, 0.2, 0.45, e * planted);
      leg(p, r, 1, -0.1, 0.2, 0.4, e * planted);
      p[PY] -= 0.4 * q * e * planted;
      break;
    }
    default: {
      // slash1 and the generic swing: a diagonal cut from the upper right to the lower left.
      const e = envelope(u, 0.1, 0.8);
      const w = easeOut(seg(u, 0, 0.22));
      const s = ss(seg(u, 0.22, 0.44));
      const f = easeOut(seg(u, 0.44, 0.72));
      arm(p, r, 1, lerp(2.25 * w, 0.75, s) - 0.4 * f, 0, lerp(0.6 * w, -0.62, s) - 0.2 * f, lerp(1.0 * w, 0.05, s) + 0.2 * f, e);
      arm(p, r, -1, lerp(0.55 * w, -0.55, s), 0, 0.3, 0.75, e);
      mix(p, T, lerp(0.1 * w, -0.24, s), lerp(-0.52 * w, 0.58, s) + 0.12 * f, -0.06 * s, e);
      mix(p, H, 0.1 * s, lerp(0.32 * w, -0.4, s), 0, e);
      leg(p, r, -1, lerp(-0.2 * w, -0.4, s), 0.08, lerp(0.35 * w, 0.3, s), e * planted);
      leg(p, r, 1, lerp(0.1 * w, 0.65, s), 0.08, lerp(0.2 * w, 0.7, s), e * planted);
      p[PY] -= 0.4 * q * s * e * planted;
      p[PZ] += lerp(0.35 * w, -1.0, s) * q * e;
      break;
    }
  }
}

const humanoid: Animator = (p, r, a) => {
  humanoidLoco(p, r, a);
  if (a.action !== A_NONE) humanoidAction(p, r, a);
  drapeSkirts(p, r);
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
    arm(p, r, -1, 0.05 * Math.sin(t * 0.8), 0, 0.12 + 0.03 * breath, 0.35 + 0.06 * breath, 1);
    arm(p, r, 1, -0.05 * Math.sin(t * 0.8), 0, 0.12 + 0.03 * breath, 0.35 - 0.06 * breath, 1);
    const shift = Math.sin(t * 0.5);
    leg(p, r, -1, 0.06, 0.05, 0.12 + 0.06 * shift, 1);
    leg(p, r, 1, -0.02, 0.05, 0.12 - 0.06 * shift, 1);
    p[RZ] += shift * 0.018;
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
  drapeSkirts(p, r);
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
      const x = lerp(2.7 * w, 0.75, s);
      const bend = lerp(0.8 * w, 0.05, s);
      arm(p, r, 1, x, 0, -0.18, bend, e);
      arm(p, r, -1, x, 0, -0.18, bend, e);
      leg(p, r, -1, lerp(0.2 * w, 0.6, s), 0.14, lerp(0.2, 0.8, s), e);
      leg(p, r, 1, lerp(-0.2 * w, -0.3, s), 0.14, 0.4, e);
      mix(p, T, lerp(0.3 * w - k.hunch, -0.55 - k.hunch, s), 0, 0, e);
      mix(p, H, lerp(0.2 * w, 0.4, s), 0, 0, e);
      p[PY] += (Math.sin(PI * seg(u, 0.25, 0.6)) * 1.5 - 1.2 * s) * e;
      break;
    }
    case C_LUNGE: {
      const e = easeOut(seg(u, 0.2, 0.42)) * (1 - ss(seg(u, 0.55, 1)));
      mix(p, T, -0.5 - k.hunch, 0, 0, e);
      mix(p, H, 0.3, 0, 0, e);
      arm(p, r, -1, -0.7, 0, 0.4, 0.9, e);
      arm(p, r, 1, -0.7, 0, 0.4, 0.9, e);
      mix(p, JAW, -0.6 * (1 - seg(u, 0.38, 0.45)), 0, 0, e);
      p[PZ] -= 2.2 * e;
      break;
    }
    case C_SPIN: {
      const e = envelope(u, 0.15, 0.85);
      p[RY] += TAU * ss(seg(u, 0.08, 0.88));
      arm(p, r, 1, 0.4, 0, 1.35, 0.15, e);
      arm(p, r, -1, 0.4, 0, 1.35, 0.15, e);
      break;
    }
    case C_RANGED: {
      const e = envelope(u, 0.12, 0.78);
      const w = easeOut(seg(u, 0, 0.4));
      const s = easeOut(seg(u, 0.4, 0.55));
      arm(p, r, 1, lerp(2.6 * w, 1.0, s), 0, 0.2, lerp(1.2 * w, 0.05, s), e);
      arm(p, r, -1, 0.7 * w, 0, 0.2, 0.7, e);
      mix(p, T, lerp(0.2 * w, -0.35, s) - k.hunch, lerp(-0.4 * w, 0.35, s), 0, e);
      break;
    }
    case C_CHANNEL: {
      const e = envelope(u, 0.2, 0.8);
      const shake = Math.sin(a.actionT * 36) * 0.05;
      mix(p, T, 0.3 - k.hunch * 0.3, 0, shake, e);
      mix(p, H, 0.55, 0, shake * 2, e);
      arm(p, r, -1, 0.2, 0, 1.05, 1.2 + shake * 2, e);
      arm(p, r, 1, 0.2, 0, 1.05, 1.2 - shake * 2, e);
      mix(p, JAW, -0.7, 0, 0, e);
      break;
    }
    case C_GUARD: {
      const e = envelope(u, 0.1, 0.9);
      arm(p, r, -1, 1.1, 0, -0.45, 1.0, e);
      arm(p, r, 1, 1.1, 0, -0.45, 1.0, e);
      mix(p, T, -0.25 - k.hunch, 0, 0, e);
      p[PY] -= 1.2 * e;
      break;
    }
    case C_HURT: {
      const e = easeOut(seg(u, 0, 0.15)) * (1 - ss(seg(u, 0.15, 1)));
      mix(p, T, 0.3 - k.hunch, 0.2, 0, e);
      mix(p, H, 0.35, -0.25, 0, e);
      arm(p, r, -1, 0.3, 0, 0.7, 0.8, e);
      arm(p, r, 1, 0.3, 0, 0.7, 0.8, e);
      p[PZ] += 1.2 * e;
      break;
    }
    case C_EAT: {
      const e = envelope(u, 0.15, 0.85);
      arm(p, r, 1, 1.0 + Math.sin(u * PI * 8) * 0.1, 0, -0.4, 1.4, e);
      mix(p, JAW, -0.3 - Math.sin(u * PI * 8) * 0.25, 0, 0, e);
      break;
    }
    default: {
      // A wide backhand swipe with the right arm.
      const e = envelope(u);
      const w = easeOut(seg(u, 0, 0.3));
      const s = ss(seg(u, 0.3, 0.52));
      const f = easeOut(seg(u, 0.52, 0.78));
      arm(p, r, 1, lerp(1.2 * w, 1.3, s) - 0.5 * f, 0, lerp(1.35 * w, -0.85, s), lerp(0.9 * w, 0.1, s) + 0.4 * f, e);
      mix(p, T, -k.hunch - 0.12 * s, lerp(-0.6 * w, 0.65, s) + 0.1 * f, 0, e);
      mix(p, H, k.hunch * 0.6, lerp(0.3 * w, -0.3, s), 0, e);
      arm(p, r, -1, -0.35, 0, 0.45, 0.8, e);
      break;
    }
  }
};

// -------------------------------------------------------------------------------------- quadrupeds

/** Fold the lower legs: front ones bend back at the wrist, hind ones forward below the hock. */
function quadKnees(p: Float32Array, r: Int16Array, fl: number, fr: number, bl: number, br: number): void {
  rot(p, r[12] as number, -fl, 0, 0);
  rot(p, r[13] as number, -fr, 0, 0);
  rot(p, r[14] as number, bl, 0, 0);
  rot(p, r[15] as number, br, 0, 0);
}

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
    quadKnees(p, r, 0.7 * air * pace, 0.7 * air * pace, lerp(0.7, 0, clamp01(c + 0.5)) * pace, lerp(0.7, 0, clamp01(c + 0.5)) * pace);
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
  // Each lower leg folds while its leg swings forward, clearing the ground; in the gallop the pairs fold together.
  const fold = (0.75 + 0.5 * g) * pace * (k.gait === 3 ? 0.55 : 1);
  quadKnees(
    p, r,
    fold * Math.max(0, lerp(Math.cos(ph + 0.4), Math.cos(ph + 0.4), g)), fold * Math.max(0, lerp(-Math.cos(ph + 0.4), Math.cos(ph - 0.05), g)),
    fold * 0.85 * Math.max(0, lerp(-Math.cos(ph + 0.4), Math.cos(ph + PI * 0.7 + 0.4), g)), fold * 0.85 * Math.max(0, lerp(Math.cos(ph + 0.4), Math.cos(ph + PI * 0.7 - 0.05), g)),
  );
  // The trunk rolls over the planted legs, the spine flexes in the gallop and the head counters it.
  rotAdd(p, B, lerp(Math.sin(ph * 2) * 0.02, Math.sin(ph + 0.9) * 0.13, g) * pace, s * 0.035 * pace * (1 - g), (k.gait === 3 ? 0.055 : 0.028) * s * pace);
  rotAdd(p, r[1] as number, -Math.sin(ph + 0.9) * 0.1 * g * pace, -s * 0.03 * pace, 0);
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
      quadKnees(p, r, 0.9, 0.9, 0.1, 0.1);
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
      quadKnees(p, r, 0.5, 0.5, 0.6, 0.6);
      rot(p, TAIL, -0.3, 0, 0);
      break;
    }
    case 'swim': {
      const s = Math.sin(t * 8) * 0.6;
      rot(p, FL, s, 0, 0);
      rot(p, FR, -s, 0, 0);
      rot(p, BL, -s, 0, 0);
      rot(p, BR, s, 0, 0);
      quadKnees(p, r, 0.5 + s * 0.6, 0.5 - s * 0.6, 0.4 - s * 0.5, 0.4 + s * 0.5);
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
      quadKnees(p, r, 1.6, 1.6, 1.5, 1.5);
      break;
    case 'sit':
    case 'sail':
      p[PY] -= k.legH * 0.4;
      rot(p, B, 0.45, 0, 0);
      rot(p, H, -0.32 + breath * 0.02, Math.sin(t * 0.5) * 0.25, 0);
      rot(p, FL, -0.45, 0, 0);
      rot(p, FR, -0.45, 0, 0);
      rot(p, BL, 0.95, 0, 0);
      rot(p, BR, 0.95, 0, 0);
      quadKnees(p, r, 0, 0, 0.2, 0.2);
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
      quadKnees(p, r, -0.1 * d, 1.9 * d, 0.1 * d, 0.1 * d);
      rot(p, TAIL, 0.2 * d, 0.9 * d, 0);
      break;
    }
    case 'dead': {
      // Tips over onto its side, rocks back once and settles.
      const f = seg(a.stateTime, 0, 0.42);
      const d = f * f;
      const rock = Math.sin(PI * seg(a.stateTime, 0.42, 0.72)) * 0.08;
      p[RZ] += d * PI * 0.5 - rock;
      p[PY] += d * k.halfW * 0.9;
      rot(p, H, -0.3 * d, 0, 0.2 * d + rock * 2);
      quadKnees(p, r, 0.55 * d, 0.2 * d, 0.5 * d, 0.15 * d);
      rot(p, FL, 0.25 * d, 0, 0);
      rot(p, FR, -0.1 * d, 0, 0);
      rot(p, BL, -0.25 * d, 0, 0);
      rot(p, BR, 0.1 * d, 0, 0);
      rot(p, TAIL, 0.4 * d, 0, 0);
      break;
    }
    default: {
      scale(p, B, 1 + breath * 0.012, 1 + breath * 0.02, 1);
      // Mostly looks about; now and then lowers its head to sniff at the ground.
      const sniff = a.alert > 0 ? 0 : envelope(seg((t / 9) % 1, 0.55, 0.9), 0.25, 0.7);
      rot(p, H, breath * 0.02 - 0.5 * sniff + Math.sin(t * 9) * 0.03 * sniff, (0.22 * Math.sin(t * 0.41) + 0.08 * Math.sin(t * 1.3)) * (1 - 0.6 * sniff), 0);
      rotAdd(p, r[8] as number, -0.25 * sniff, 0, 0);
      rot(p, TAIL, 0, wag * 0.28, 0);
      rot(p, TAIL2, 0, Math.sin(t * 2.4 - 0.8) * 0.28, 0);
      break;
    }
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
      mix(p, r[12] as number, lerp(-1.1 * w, 0, s), 0, 0, e);
      mix(p, r[13] as number, lerp(-0.8 * w, 0, s), 0, 0, e);
      mix(p, JAW, lerp(-0.5 * w, 0, s), 0, 0, e);
      mix(p, H, lerp(-0.2 * w, 0.2, s), 0, 0, e);
      p[PY] += (k.legH * 0.25 * w * (1 - s) - 0.8 * s) * e;
      break;
    }
    case C_LUNGE: {
      const e = envelope(u, 0.08, 0.7);
      const w = seg(u, 0, 0.3);
      const s = easeOut(seg(u, 0.3, 0.45));
      move(p, B, 0, -0.5 * w * (1 - s) * e, lerp(1.3 * w, -2.6, s) * e);
      mix(p, B, lerp(-0.1 * w, 0.08, s), 0, 0, e);
      mix(p, FL, lerp(0.25 * w, 0.5, s), 0, 0, e);
      mix(p, FR, lerp(0.25 * w, 0.35, s), 0, 0, e);
      mix(p, H, lerp(0.3 * w, -0.16, s), 0, Math.sin(a.actionT * 34) * 0.08 * s, e);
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
      mix(p, r[13] as number, lerp(-1.2 * w, 0.1, s), 0, 0, e);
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
    rot(p, B, -0.08 - 0.22 * a.speedN + Math.cos(t * k.flap) * 0.05 * gliding, 0, 0);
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
    airborne: false, land: 0, alert: 0, params,
  };
}

/** Compute the full pose of a model for one moment. Resets the pose first. */
export function samplePose(archetype: Archetype, p: Float32Array, roles: Int16Array, a: AnimInput): void {
  resetPose(p);
  ANIMATORS[archetype](p, roles, a);
}

const BLEND_TIME = 0.16;
const ACTION_BLEND_TIME = 0.07;
const LAND_TIME = 0.34;
/** Seconds a fighter stays on guard after its last blow. */
const ALERT_TIME = 4;
const WRAP_JUMP = PI * 1.5;
const AIR_STATES = new Set<LocomotionAnim>(['jump', 'fall', 'glide']);
const FREE_MOVE_STATES = new Set<LocomotionAnim>(['swim', 'climb', 'fly']);
const NO_LOOK_STATES = new Set<LocomotionAnim>(['dead', 'sleep', 'roll', 'swim', 'fly', 'climb']);
const MAX_LOOK_YAW = 1.15;
const MAX_LOOK_PITCH = 0.75;
/** Creatures without a turning torso move their heads less. */
const BEAST_LOOK = 0.62;

const clampAbs = (v: number, m: number): number => (v > m ? m : v < -m ? -m : v);

/** A damped spring on one angle. */
class Spring {
  x = 0;
  private v = 0;
  constructor(private readonly stiffness: number, private readonly damping: number) {}
  step(target: number, dt: number): number {
    this.v += ((target - this.x) * this.stiffness - this.v * this.damping) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

/** Motion the simulation state does not carry directly, measured by the caller. */
export interface MotionHints {
  /** Speed along the facing direction and to the right of it, blocks per second. */
  forward: number;
  side: number;
  /** Where to look, relative to the body: yaw positive to the left, pitch positive up. */
  lookYaw: number;
  lookPitch: number;
}
const STILL: MotionHints = { forward: 0, side: 0, lookYaw: 0, lookPitch: 0 };

/**
 * Per-entity animation state: advances the locomotion cycle by distance travelled, cross-fades
 * between states, and adds the motion every archetype shares: leaning into turns and acceleration,
 * squash and stretch around jumps and landings, looking at things, blinking, and cloth, hair, ears
 * and tails that lag behind on springs.
 */
export class PoseController {
  /** The pose to display, valid after `update`. */
  readonly pose: Float32Array;
  private readonly from: Float32Array;
  /** The pose before springs, looks and lids were added: what cross-fades start from. */
  private readonly base: Float32Array;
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
  private pitch = 0;
  private lastForward = 0;
  private alert = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private readonly cloth = new Spring(70, 9);
  private readonly clothTail = new Spring(38, 6.5);
  private readonly swing = new Spring(60, 7);
  private readonly ear = new Spring(120, 10);
  private readonly head: number;
  private readonly torso: number;
  private readonly tail: number;
  private readonly tail2: number;
  /** First of the shared roles in `roles`. */
  private readonly shared: number;

  constructor(readonly archetype: Archetype, private readonly roles: Int16Array, partCount: number, params: AnimParams, seed: number) {
    this.pose = new Float32Array(poseSize(archetype, partCount));
    this.from = new Float32Array(this.pose.length);
    this.base = new Float32Array(this.pose.length);
    resetPose(this.pose);
    resetPose(this.base);
    this.input = createAnimInput(params);
    this.input.seed = seed;
    this.phase = seed * TAU;
    const names = ARCHETYPE_ROLES[archetype];
    const slot = (name: string): number => {
      const i = names.indexOf(name);
      return i < 0 ? -1 : (roles[i] as number);
    };
    this.head = slot('head');
    this.torso = slot('torso');
    this.tail = slot('tail');
    this.tail2 = slot('tail2');
    this.shared = names.length;
  }

  private startBlend(time: number): void {
    this.from.set(this.base);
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
    speed: number, vy: number, yawRate: number, airborne: boolean, hints: MotionHints = STILL,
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
    const leanTarget = clampAbs(yawRate * 0.035, 0.3) * clamp01(speed / k.runSpeed + 0.15);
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
    a.land = this.land;
    this.alert = a.action !== A_NONE && a.action !== A_EAT && a.action !== A_INTERACT ? 1 + 1 / ALERT_TIME : Math.max(0, this.alert - dt / ALERT_TIME);
    a.alert = ss(clamp01(this.alert * 2.5));

    const p = this.base;
    samplePose(this.archetype, p, this.roles, a);

    const grounded = this.archetype !== 'static' && loco !== 'dead' && loco !== 'sleep';
    if (grounded) {
      p[RZ] += this.lean;
      let stretch = 1;
      if (loco === 'jump') stretch += Math.max(0, Math.min(0.1, vy * 0.01));
      else if (loco === 'fall') stretch += Math.max(0, Math.min(0.08, -vy * 0.005));
      // Bipeds absorb a landing with their knees, everything else squashes.
      stretch -= (this.archetype === 'humanoid' ? 0.08 : 0.24) * this.land * this.land;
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
    this.pose.set(p);
    if (this.archetype !== 'static') this.follow(dt, time, loco, vy, yawRate, hints, grounded);
    return this.pose;
  }

  /** Everything layered on top of the sampled pose: weight in acceleration, looks, lids and springs. */
  private follow(dt: number, time: number, loco: LocomotionAnim, vy: number, yawRate: number, hints: MotionHints, grounded: boolean): void {
    const p = this.pose;
    const r = this.roles;
    const a = this.input;
    const k = a.params;
    const step = Math.min(dt, 1 / 30);
    const forward = clampAbs(hints.forward / k.runSpeed, 1.5);

    // Leans into a start and back into a stop.
    const accel = dt > 0 ? clampAbs((forward - this.lastForward) / dt, 6) : 0;
    this.lastForward = forward;
    this.pitch += (accel - this.pitch) * (1 - Math.exp(-7 * dt));
    if (grounded && (loco === 'idle' || loco === 'walk' || loco === 'run')) p[RX] -= clampAbs(this.pitch * 0.045, 0.16);

    // The head leads, the chest follows part of the way.
    const looks = NO_LOOK_STATES.has(loco) ? 0 : 1;
    const ease = 1 - Math.exp(-9 * dt);
    const range = this.torso >= 0 ? 1 : BEAST_LOOK;
    this.lookYaw += (clampAbs(hints.lookYaw, MAX_LOOK_YAW * range) * looks - this.lookYaw) * ease;
    this.lookPitch += (clampAbs(hints.lookPitch, MAX_LOOK_PITCH * range) * looks - this.lookPitch) * ease;
    const acting = a.action === A_NONE ? 1 : 0.45;
    if (this.torso >= 0) {
      rotAdd(p, this.torso, this.lookPitch * (a.action === A_SHOOT || a.action === A_CAST ? 0.6 : 0.18), this.lookYaw * 0.34 * acting, 0);
      rotAdd(p, this.head, this.lookPitch * 0.6 * acting, this.lookYaw * 0.6 * acting, 0);
    } else {
      rotAdd(p, this.head, this.lookPitch * 0.6 * acting, this.lookYaw * 0.75 * acting, 0);
    }

    const lids = r[this.shared] as number;
    if (lids >= 0) scale(p, lids, 1, lidOpening(loco, time, a.seed), 1);

    // Cloth and hair stream back with speed, lift in a fall and swing out in turns.
    const falling = loco === 'fall' || loco === 'glide' ? clamp01(-vy / 14) + 0.35 : loco === 'jump' ? -0.1 : 0;
    const stream = Math.min(0.95, 0.85 * clamp01(forward) + falling);
    const gust = Math.sin(time * 2.1 + a.seed * 9) * 0.035 + Math.sin(time * 11 + a.seed * 5) * 0.06 * clamp01(forward + falling);
    const cloth = this.cloth.step(Math.max(-0.1, stream) + gust, step);
    const tail = this.clothTail.step(cloth, step);
    const swing = this.swing.step(clampAbs(yawRate * 0.09 + hints.side * 0.03, 0.55), step);
    const ear = this.ear.step(clampAbs(forward * 0.35 + clampAbs(vy, 8) * 0.05, 0.7), step);
    // Hanging parts stay upright while the body under them pitches.
    const hang = loco === 'dead' || loco === 'sleep' ? 0 : 1;
    const torsoRx = this.torso >= 0 ? (p[this.torso * POSE_STRIDE] as number) : 0;
    const upright = clampAbs((p[RX] as number) + torsoRx, 1.2) * hang;
    rotAdd(p, r[this.shared + 3] as number, (-0.06 - Math.max(-0.05, cloth) + Math.min(0, upright) * 0.3) * hang, 0, swing * 0.5 * hang);
    rotAdd(p, r[this.shared + 4] as number, -(tail - cloth * 0.45) * 0.55 * hang, 0, swing * 0.3 * hang);
    rotAdd(p, r[this.shared + 5] as number, (-0.08 - Math.max(-0.05, tail) * 1.15) * hang, 0, swing * hang);
    const hairDrop = this.head >= 0 ? (p[this.head * POSE_STRIDE] as number) : 0;
    rotAdd(p, r[this.shared + 6] as number, (-Math.max(-0.04, tail) * 0.8 - Math.max(-0.5, hairDrop + torsoRx) * 0.5) * hang, 0, swing * 0.9 * hang);
    rotAdd(p, r[this.shared + 7] as number, -Math.max(-0.04, tail) * 0.9 * hang, 0, swing * hang);
    // Ears fold back at speed and flick when at rest.
    const flick = Math.max(0, Math.sin(time * 0.9 + a.seed * 40) - 0.93) * 6 * Math.sin(time * 34) * hang;
    rotAdd(p, r[this.shared + 1] as number, -ear, 0, flick);
    rotAdd(p, r[this.shared + 2] as number, -ear, 0, -flick * 0.4);
    if (this.archetype !== 'arachnid' && this.archetype !== 'crab') {
      rotAdd(p, this.tail, 0, swing * 0.9 * hang, 0);
      rotAdd(p, this.tail2, 0, this.swing.x * 0.7 * hang, 0);
    }
  }
}

/** How far the eyes are open: closed in sleep and death, with a quick blink every few seconds, sometimes a double one. */
export function lidOpening(loco: LocomotionAnim, time: number, seed: number): number {
  if (loco === 'dead' || loco === 'sleep') return 0.14;
  const t = time / 3.7 + seed * 53;
  const n = Math.floor(t);
  const f = (t - n) * 3.7;
  const at = 0.4 + ((n * 0.618034 + seed) % 1) * 2.4;
  const shut = Math.max(1 - Math.abs(f - at) / 0.08, n % 4 === 0 ? 1 - Math.abs(f - at - 0.28) / 0.08 : 0, 0);
  return 1 - 0.88 * shut;
}
