import type { Vec3 } from '../../core/math';
import type { Entity } from '../../core/entity';

/** How an entity is currently moving. Set by the movement system; read by animation, audio and combat. */
export type MoveMode = 'walk' | 'swim' | 'climb' | 'glide' | 'mounted' | 'sail' | 'fly' | 'dead';

/** Physical body. `pos` on the entity is the feet centre; the collision box is 2*radius wide and `height` tall. */
export interface BodyComponent {
  radius: number;
  height: number;
  /** Height of the eyes / camera target above the feet. */
  eyeHeight: number;
  mode: MoveMode;
  onGround: boolean;
  /** Feet are in liquid. */
  inWater: boolean;
  /** Head is under liquid. */
  submerged: boolean;
  /** Pressed against a solid wall this tick (a prerequisite for climbing). */
  againstWall: boolean;
  /** Block id under the feet, 0 when airborne. */
  groundBlock: number;
  /** 0 disables gravity (flying creatures, projectiles with straight flight). */
  gravityScale: number;
  /** Highest ledge the body steps up without jumping. */
  stepHeight: number;
  /** Ignores terrain collision entirely. */
  noClip: boolean;
  /** Gets pushed apart from other pushable bodies. */
  pushable: boolean;
  /** Base ground speed in blocks per second before the moveSpeed stat and block modifiers. */
  walkSpeed: number;
  /** Initial upward speed of a jump, blocks per second. */
  jumpSpeed: number;
  canSwim: boolean;
  canClimb: boolean;
  canGlide: boolean;
  canFly: boolean;
  /** Seconds spent airborne since last grounded. */
  airTime: number;
  /** Highest y reached since last grounded, for fall damage. */
  fallPeakY: number;
  /** Remaining seconds of a dash/roll during which input is ignored and `dashVel` is applied. */
  dashTime: number;
  dashVelX: number;
  dashVelZ: number;
  /** Jumps used since last grounded (for double-jump unlocks). */
  jumpsUsed: number;
  /** Working state of the movement system, created on the body's first update. Read-only for other modules. */
  rt?: BodyRuntime;
}

/**
 * Transient movement state kept on the body so it survives saves and stays JSON-serializable.
 * Owned by the movement system: other modules may read it but must never write it.
 */
export interface BodyRuntime {
  /** Seconds left in which a jump still counts as a ground jump after walking off a ledge. */
  coyote: number;
  /** Seconds left in which a jump press is remembered. */
  jumpBuffer: number;
  /** Rising from a jump whose height is cut when the button is released. */
  jumpCut: boolean;
  sprinting: boolean;
  /** Sprint ran out of stamina and must be released before it can start again. */
  sprintLatch: boolean;
  /** Being lifted onto a ledge: an automatic step-up, or a mantle when `riseForced`. */
  rising: boolean;
  riseForced: boolean;
  riseY: number;
  riseSpeed: number;
  riseDirX: number;
  riseDirZ: number;
  riseTime: number;
  /** While mode is 'climb': true on a wall (stamina, wall-relative input), false on a ladder or vines. */
  wallClimb: boolean;
  /** Unit axis direction from the body towards the wall being climbed. */
  wallX: number;
  wallZ: number;
  /** Seconds until a wall can be grabbed again. */
  climbLock: number;
  /** Current forward speed and turn rate of the glider. */
  glideSpeed: number;
  glideTurn: number;
  /** The glider was opened by `intent.glide` and closes when that is released. */
  glideByIntent: boolean;
  /** The current dash is a dodge roll. */
  rolling: boolean;
  /** The one airborne dodge has been used since last grounded (opening the glider restores it). */
  airDodged: boolean;
  /** Seconds until the next dodge roll is allowed. */
  dodgeCooldown: number;
  /** Seconds of slowed movement after a roll. */
  recover: number;
  /** Seconds of reduced ground friction after an impulse, so knockback carries. */
  slide: number;
  /** Separation displacement to apply on the next update. */
  pushX: number;
  pushZ: number;
  /** Distance travelled since the last footstep, swim stroke or climb cue. */
  stride: number;
  /** Cue counter, for deterministic pitch variation. */
  steps: number;
  /** Seconds until block contact damage can tick again. */
  contactTimer: number;
}

/** What an entity wants to do this tick. Written by the player controller or by AI, consumed by movement. */
export interface MoveIntent {
  /** Desired horizontal direction in world space, length 0..1. */
  x: number;
  z: number;
  /** Jump was pressed this tick. */
  jump: boolean;
  /** Jump is held (variable jump height, swimming up, glide hold). */
  jumpHeld: boolean;
  sprint: boolean;
  /** Vertical intent for swimming, climbing and flying, -1..1. */
  vertical: number;
  /** Wants to glide when airborne. */
  glide: boolean;
  /** Wants to grab and climb the wall in front. */
  climb: boolean;
  /** Yaw to turn towards, or null to face the movement direction. */
  faceYaw: number | null;
}

export interface PhysicsApi {
  /** Move an entity instantly, resetting velocity and fall tracking. */
  teleport(e: Entity, pos: Vec3): void;
  /** Add to velocity (knockback, launch pads). Lifts the entity off the ground if iy > 0. */
  applyImpulse(e: Entity, ix: number, iy: number, iz: number): void;
  /** Start a dash/roll: the body moves along (dirX, dirZ) at `speed` for `duration` seconds, ignoring input. */
  dash(e: Entity, dirX: number, dirZ: number, speed: number, duration: number): void;
  /**
   * Dodge roll along (dirX, dirZ) (the facing direction when zero): spends stamina, grants i-frames and plays
   * the roll. False when it cannot start (dead, staggered, swimming, on cooldown, out of stamina, already used in the air).
   */
  dodge(e: Entity, dirX: number, dirZ: number): boolean;
  /** True when a body of the given size fits at `pos` without touching solid blocks. */
  isBoxFree(pos: Vec3, radius: number, height: number): boolean;
  /**
   * Find a free spot to stand on in column (x, z): the first position at or below `nearY` (default: top of
   * the column) with solid ground under it and room for a body. Null when the column is unloaded or blocked.
   */
  findStandable(x: number, z: number, nearY?: number, radius?: number, height?: number): Vec3 | null;
}
