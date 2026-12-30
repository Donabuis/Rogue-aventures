/**
 * Movement feel, in blocks and seconds. Everything the movement system and the player controller
 * tune against lives here so the numbers can be read (and tested) in one place.
 */
export const MOVE = {
  // collision
  /** Longest move resolved in one collision pass; faster bodies are sub-stepped. */
  substep: 0.4,
  maxSubsteps: 16,
  terminalVelocity: 55,

  // ground
  groundAccel: 70,
  groundDecel: 60,
  airAccel: 22,
  airDrag: 3,
  /** Yaw change per second when turning to face a direction. */
  turnRate: 14,
  sprintMul: 1.55,
  sprintDrain: 12,
  sprintMinStamina: 10,
  /** Speed multiplier when wading waist deep, and while a roll recovers. */
  wadeMul: 0.6,
  recoverMul: 0.45,
  /** Fraction of ground friction left while knockback carries a body. */
  slideMul: 0.25,
  slideTime: 0.3,

  // step-up
  /** Seconds a step-up takes; the body starts rising this long before it reaches the ledge. */
  stepTime: 0.1,
  stepMinLook: 0.14,
  stepMinRise: 8,
  stepHold: 0.3,
  /** Descent speed when walking down a step, so going down is as brisk as going up. */
  stepDownSpeed: 10,
  /** Ledge height forgiven while airborne, so a jump that falls just short still lands. */
  airStep: 0.4,
  airStepMaxVy: 2,
  airStepMinVy: -6,

  // jumping
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  /** Fraction of upward speed kept when the jump button is released early. */
  jumpCut: 0.45,
  airJumpMul: 0.92,

  // swimming
  /** Fractions of body height: immersion to start swimming, to stop, and to float at. */
  swimEnter: 0.62,
  swimExit: 0.45,
  floatDepth: 0.72,
  swimMul: 0.6,
  swimAccel: 16,
  swimDecel: 9,
  swimVertical: 3.8,
  swimVAccel: 18,
  /** Deceleration of a body plunging into liquid. */
  waterBrake: 70,
  buoyancy: 5,
  buoyancyMaxDown: 1.5,
  /** Within this distance below the float line the body counts as being at the surface. */
  surfaceBand: 0.3,
  surfaceLift: 0.2,
  swimHop: 6,
  /** Shore height above the water line that is stepped onto without jumping, and mantled with jump. */
  swimLedge: 0.4,
  swimMantle: 1.3,
  swimStride: 1.8,
  lavaMul: 0.45,
  sinkSpeed: 5,
  splashSpeed: 3.5,
  /** Liquid depth that cancels fall damage. */
  waterCushion: 0.9,
  /** How deep a sailing body sits in the water. */
  sailDraft: 0.15,
  sailAccel: 6,
  sailDecel: 2.5,

  // climbing
  climbSpeed: 2.6,
  climbSideMul: 0.8,
  climbDrain: 9,
  /** Fraction of the drain while hanging still. */
  climbIdleDrain: 0.35,
  climbMinStamina: 10,
  /** Largest gap between body and wall that can still be grabbed. */
  climbReach: 0.2,
  climbPress: 1.5,
  /** Automatic grabs (jump held) wait until the jump has spent its upward speed. */
  climbGrabVy: 2.5,
  climbStride: 0.9,
  climbExhaustLock: 0.6,
  wallKickSpeed: 5.5,
  wallKickUp: 9.5,
  wallKickCost: 8,
  wallKickLock: 0.4,
  mantleSpeed: 6,
  mantlePush: 3.2,
  mantleTime: 0.9,
  ladderSlide: 1.5,

  // gliding
  glideSink: 2.2,
  glideSpeed: 11,
  glideMinAir: 0.12,
  /** Free height needed under the feet to open the glider. */
  glideClearance: 1.2,
  glideTurnMax: 2.4,
  glideTurnGain: 3.2,
  glideTurnAccel: 9,
  /** Speed lost per radian turned: banking costs a little energy. */
  glideBankDrag: 0.6,
  glideAccel: 7,
  glideDecay: 2.5,
  glideDiveSpeed: 9,
  glideDiveSink: 11,
  glideDiveAccel: 10,
  glideBleed: 8,
  /** Fraction of cruise speed below which the glider stalls and sinks faster. */
  glideStall: 0.65,
  glideMinSpeed: 0.5,
  glideLift: 0.55,
  glideStallSink: 0.8,
  glideVAccel: 32,

  // dodge roll
  rollSpeed: 11.5,
  rollTime: 0.42,
  rollCost: 25,
  rollIframes: 0.32,
  rollRecovery: 0.14,
  rollCooldown: 0.25,
  /** Gravity fraction during a dash, so air dashes stay flat. */
  dashGravity: 0.3,

  // falling
  fallSafeHeight: 14,
  /** Fractions of max health: at the threshold, and per extra block fallen. */
  fallDamageBase: 0.1,
  fallDamagePerBlock: 0.05,

  // flying
  flyAccel: 18,

  // separation, hazards and cues
  separationRate: 10,
  separationMaxSpeed: 4.5,
  contactInterval: 0.5,
  contactReach: 0.08,
  footstepStride: 2.4,
  /** Cues of bodies farther than this from the local player are not emitted. */
  cueRange: 28,
} as const;
