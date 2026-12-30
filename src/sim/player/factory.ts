import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import type { Vec3 } from '../../core/math';
import { classes } from '../../content';
import { createStats, createVitals } from '../stats/stats';
import { INVENTORY_SIZE } from '../items/types';
import type { BodyComponent, MoveIntent } from '../physics/types';
import type { CombatComponent, Team } from '../combat/types';
import type { Appearance, PlayerComponent } from '../progression/types';

export interface NewCharacter {
  name: string;
  classKey: string;
  appearance?: Partial<Appearance>;
  hardcore?: boolean;
}

export function createBody(radius: number, height: number, walkSpeed: number, over: Partial<BodyComponent> = {}): BodyComponent {
  return {
    radius, height, eyeHeight: height * 0.9, mode: 'walk', onGround: false, inWater: false, submerged: false,
    againstWall: false, groundBlock: 0, gravityScale: 1, stepHeight: 1.05, noClip: false, pushable: true, walkSpeed,
    jumpSpeed: 11.6, canSwim: true, canClimb: false, canGlide: false, canFly: false, airTime: 0, fallPeakY: 0,
    dashTime: 0, dashVelX: 0, dashVelZ: 0, jumpsUsed: 0, ...over,
  };
}

export function createIntent(): MoveIntent {
  return { x: 0, z: 0, jump: false, jumpHeld: false, sprint: false, vertical: 0, glide: false, climb: false, faceYaw: null };
}

export function createCombat(team: Team): CombatComponent {
  return {
    team, targetId: null, cooldowns: {}, action: null, iframes: 0, stagger: 0, poise: 100, blocking: false,
    combatTimer: 999, combo: 0, comboTimer: 0, statuses: [], lastHitBy: null,
  };
}

/** Create a level 1 player character at a position. Progression fills in class-specific state afterwards. */
export function createPlayerEntity(game: Game, pos: Vec3, c: NewCharacter): Entity {
  const cls = classes.find(c.classKey) ?? classes.all()[0];
  if (!cls) throw new Error('no classes registered');
  const stats = createStats(cls.baseStats);
  const player: PlayerComponent = {
    name: c.name, classKey: cls.key, level: 1, xp: 0, skillPoints: 0, skills: {}, loadout: [...cls.startingLoadout],
    classes: {}, unlocks: { climbing: 1 }, boons: [],
    appearance: { skin: 0xe8b88a, hair: 0x4a3222, hairStyle: 0, primary: cls.outfit.primary, secondary: cls.outfit.secondary, build: 0, ...c.appearance },
    respawn: { x: pos.x, y: pos.y, z: pos.z }, worldTier: 0, maxWorldTier: 0, counters: {}, discovered: {}, bestiary: {},
    recipes: {}, liberated: {}, activePetId: null, flags: {}, hardcore: !!c.hardcore,
  };
  return game.entities.create('player', cls.key, pos, {
    name: c.name,
    persistent: true,
    body: createBody(0.35, 1.8, 5.4, { canClimb: true }),
    intent: createIntent(),
    stats,
    vitals: createVitals(stats),
    combat: createCombat('player'),
    player,
    inventory: { slots: new Array(INVENTORY_SIZE).fill(null), equipment: {}, gold: 0, quick: [null, null, null, null] },
    visual: {
      model: 'player', scale: 1, locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: 1,
      heldMain: null, heldOff: null, attachment: null,
    },
  });
}
