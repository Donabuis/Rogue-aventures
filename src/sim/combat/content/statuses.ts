import type { StatusDef } from '../types';

/**
 * Status effects. Damage and healing over time scale with the power of whoever applied them, per stack.
 *
 * Stat keys written here that only combat reads:
 *   damageTaken  fraction added to all damage the bearer takes (negative reduces it);
 *   stability    fraction of poise damage and knockback the bearer ignores.
 */
export const STATUSES: StatusDef[] = [
  // ---------------------------------------------------------------- damage over time
  {
    key: 'bleed', name: 'Bleeding', icon: 'bleed', kind: 'debuff', duration: 6, maxStacks: 5,
    description: 'Losing blood: physical damage every second. Stacks up to five times.',
    tick: { interval: 1, damage: { base: 0, power: 0.12 }, dtype: 'physical' },
  },
  {
    key: 'burn', name: 'Burning', icon: 'fire', kind: 'debuff', duration: 5, maxStacks: 3,
    description: 'On fire: fire damage every second. Thaws chill and ice.',
    tick: { interval: 1, damage: { base: 1, power: 0.16 }, dtype: 'fire' },
    flags: ['burning'], removes: ['chill', 'frozen'], vfx: 'ember',
  },
  {
    key: 'poison', name: 'Poisoned', icon: 'poison', kind: 'debuff', duration: 8, maxStacks: 5,
    description: 'Venom in the blood: nature damage every second. Stacks up to five times.',
    tick: { interval: 1, damage: { base: 0, power: 0.09 }, dtype: 'nature' },
  },

  // ---------------------------------------------------------------- control
  {
    key: 'chill', name: 'Chilled', icon: 'frost', kind: 'debuff', duration: 6, maxStacks: 3,
    description: 'Slowed by cold. A third stack freezes solid. Douses burning.',
    mods: [{ stat: 'moveSpeed', pct: -0.12 }, { stat: 'haste', add: -0.08 }],
    convert: { stacks: 3, into: 'frozen' }, removes: ['burn'],
  },
  {
    key: 'frozen', name: 'Frozen', icon: 'frost', kind: 'debuff', duration: 2.5, maxStacks: 1,
    description: 'Encased in ice: cannot move or act.',
    flags: ['frozen'], blocks: ['chill'], removes: ['burn'], vfx: 'explosion_frost',
  },
  {
    key: 'shock', name: 'Shocked', icon: 'shock', kind: 'debuff', duration: 6, maxStacks: 3,
    description: 'Nerves jangling: takes 6% more damage per stack.',
    mods: [{ stat: 'damageTaken', add: 0.06 }],
  },
  {
    key: 'stun', name: 'Stunned', icon: 'stun', kind: 'debuff', duration: 1.5, maxStacks: 1,
    description: 'Reeling: cannot move or act.',
    flags: ['stun'],
  },
  {
    key: 'root', name: 'Rooted', icon: 'trap', kind: 'debuff', duration: 2.5, maxStacks: 1,
    description: 'Held in place: cannot move, dash or leap, but can still attack.',
    flags: ['root'],
  },
  {
    key: 'slow', name: 'Slowed', icon: 'speed', kind: 'debuff', duration: 3, maxStacks: 1,
    description: 'Moves 35% slower.',
    mods: [{ stat: 'moveSpeed', pct: -0.35 }],
  },
  {
    key: 'weakened', name: 'Weakened', icon: 'cross', kind: 'debuff', duration: 6, maxStacks: 1,
    description: 'Deals 25% less damage.',
    mods: [{ stat: 'power', pct: -0.25 }],
  },
  {
    key: 'marked', name: 'Marked', icon: 'alert', kind: 'debuff', duration: 10, maxStacks: 1,
    description: 'Singled out: takes 20% more damage from every source.',
    mods: [{ stat: 'damageTaken', add: 0.2 }],
  },

  // ---------------------------------------------------------------- buffs
  {
    key: 'fortified', name: 'Fortified', icon: 'shield', kind: 'buff', duration: 8, maxStacks: 1,
    description: 'Braced: takes 30% less damage and shrugs off most staggers and knockback.',
    mods: [{ stat: 'damageTaken', add: -0.3 }, { stat: 'stability', add: 0.7 }],
  },
  {
    key: 'haste', name: 'Hastened', icon: 'speed', kind: 'buff', duration: 8, maxStacks: 1,
    description: 'Attacks, casts and cooldowns are 30% faster, movement 15% faster.',
    mods: [{ stat: 'haste', add: 0.3 }, { stat: 'moveSpeed', pct: 0.15 }],
  },
  {
    key: 'regen', name: 'Mending', icon: 'heal', kind: 'buff', duration: 8, maxStacks: 1,
    description: 'Recovers health every second.',
    tick: { interval: 1, heal: { base: 2, power: 0.25 } },
  },
  {
    key: 'stealth', name: 'Unseen', icon: 'stealth', kind: 'buff', duration: 5, maxStacks: 1,
    description: 'Enemies lose track of you. Your next hit deals double damage and ends the effect; so does being hit.',
    flags: ['stealth'], nextHit: { damageMul: 2 }, vfx: 'smoke',
  },
  {
    key: 'wellfed', name: 'Well Fed', icon: 'food', kind: 'buff', duration: 300, maxStacks: 1,
    description: 'A good meal: health and stamina come back faster.',
    mods: [{ stat: 'hpRegen', add: 1.5 }, { stat: 'staminaRegen', pct: 0.1 }],
  },
  {
    key: 'enraged', name: 'Enraged', icon: 'roar', kind: 'buff', duration: 10, maxStacks: 1,
    description: 'Hits 30% harder and acts 20% faster, but takes 10% more damage.',
    mods: [{ stat: 'power', pct: 0.3 }, { stat: 'haste', add: 0.2 }, { stat: 'damageTaken', add: 0.1 }],
  },
  {
    key: 'shielded', name: 'Shielded', icon: 'shield', kind: 'buff', duration: 8, maxStacks: 1,
    description: 'A barrier absorbs damage worth a quarter of maximum health before it breaks.',
    flags: ['shielded'], absorb: 0.25, vfx: 'magic_ring',
  },

  // ---------------------------------------------------------------- class kit helpers
  {
    key: 'emboldened', name: 'Emboldened', icon: 'roar', kind: 'buff', duration: 10, maxStacks: 1,
    description: 'Stirred by a war cry: deals 20% more damage.',
    mods: [{ stat: 'power', pct: 0.2 }],
  },
  {
    key: 'mana_surge', name: 'Mana Surge', icon: 'star', kind: 'buff', duration: 8, maxStacks: 1,
    description: 'Mana pours back in.',
    mods: [{ stat: 'mpRegen', add: 10 }],
  },
  {
    key: 'ambush', name: 'Ambush', icon: 'shadow', kind: 'buff', duration: 3, maxStacks: 1,
    description: 'Your next hit is a guaranteed critical strike.',
    nextHit: { crit: true },
  },
  {
    key: 'envenomed', name: 'Envenomed Blades', icon: 'poison', kind: 'buff', duration: 10, maxStacks: 1,
    description: 'Basic attacks poison what they hit.',
    onHit: { kinds: ['basic'], statuses: [{ key: 'poison' }] },
  },
];
