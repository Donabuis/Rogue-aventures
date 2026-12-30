import type { AbilityDef } from '../types';

const deg = (d: number): number => (d * Math.PI) / 180;
/** Pierce count for shots that go through everything in their path. */
const THROUGH_ALL = 99;

/**
 * Class abilities: for each class a three-step basic chain, a special (right mouse button), six actives
 * (the first is known from level 1) and an ultimate. Damage is `base + power x the user's power stat`;
 * a basic hit is about 1.0 x power, actives 1.5 to 4 x on 6 to 18 s cooldowns, ultimates far more on 60 to 90 s.
 */
export const ABILITIES: AbilityDef[] = [
  // ================================================================ VANGUARD
  {
    key: 'vanguard_slash1', name: 'Slash', icon: 'slash', kind: 'basic', classKey: 'vanguard',
    description: 'A quick cut across the front. Keep attacking to chain into a backswing and a wide finishing blow.',
    cooldown: 0, windup: 0.18, recovery: 0.22, range: 2.6, anim: 'slash1', sfx: 'swing_light', vfx: 'slash_arc', next: 'vanguard_slash2',
    effects: [{ type: 'melee', range: 2.6, arc: deg(110), damage: { base: 2, power: 1 }, knockback: 1.5, poise: 22 }],
  },
  {
    key: 'vanguard_slash2', name: 'Backswing', icon: 'slash', kind: 'basic', classKey: 'vanguard',
    description: 'The return cut of the chain, a little harder than the first.',
    cooldown: 0, windup: 0.16, recovery: 0.24, range: 2.6, anim: 'slash2', sfx: 'swing_light', vfx: 'slash_arc', next: 'vanguard_slash3',
    effects: [{ type: 'melee', range: 2.6, arc: deg(110), damage: { base: 2, power: 1.05 }, knockback: 1.5, poise: 24 }],
  },
  {
    key: 'vanguard_slash3', name: 'Sweeping Finish', icon: 'spin', kind: 'basic', classKey: 'vanguard',
    description: 'A wide swing that ends the chain, hurling back everything around you.',
    cooldown: 0, windup: 0.26, recovery: 0.38, range: 3, anim: 'slash3', sfx: 'swing_heavy', vfx: 'slash_arc',
    effects: [{ type: 'melee', range: 3, arc: deg(200), damage: { base: 3, power: 1.45 }, knockback: 7, poise: 45 }],
  },
  {
    key: 'vanguard_guard', name: 'Guard', icon: 'guard', kind: 'special', classKey: 'vanguard',
    description: 'Hold to block attacks from the front, paying stamina for each hit stopped. Raise it just as a blow lands to parry and stagger the attacker.',
    cooldown: 0.5, windup: 0, recovery: 0.15, range: 2, anim: 'block', mobile: true,
    hold: { block: true, moveMul: 0.6, duration: 1.5 },
    effects: [],
  },
  {
    key: 'vanguard_bash', name: 'Shield Bash', icon: 'shield', kind: 'active', classKey: 'vanguard',
    description: 'Lunge a few steps and slam into the first enemies in reach, stunning them for 1.2 seconds.',
    cooldown: 8, staminaCost: 20, windup: 0.12, recovery: 0.3, range: 5, anim: 'thrust', sfx: 'swing_heavy', vfx: 'trail',
    effects: [
      { type: 'dash', distance: 3.5, duration: 0.16, stop: true },
      { type: 'melee', delay: 0.15, range: 2.4, arc: deg(120), damage: { base: 4, power: 1.6 }, knockback: 3, poise: 80, statuses: [{ key: 'stun', duration: 1.2 }] },
    ],
  },
  {
    key: 'vanguard_bastion', name: 'Bastion', icon: 'guard', kind: 'active', classKey: 'vanguard',
    description: 'Plant your feet for 8 seconds: take 30% less damage and ignore most staggers and knockback.',
    cooldown: 18, mpCost: 15, windup: 0.2, recovery: 0.25, range: 0, anim: 'roar', mobile: true, sfx: 'buff', vfx: 'magic_ring',
    effects: [{ type: 'status', target: 'self', status: 'fortified', duration: 8 }],
  },
  {
    key: 'vanguard_cleave', name: 'Cleave', icon: 'axe', kind: 'active', classKey: 'vanguard',
    description: 'A heavy half-circle swing that carves through every enemy in front of you and leaves them bleeding.',
    cooldown: 9, staminaCost: 25, windup: 0.4, recovery: 0.45, range: 3.4, anim: 'heavy', sfx: 'swing_heavy', vfx: 'slash_arc',
    effects: [{ type: 'melee', range: 3.4, arc: deg(180), damage: { base: 6, power: 2.4 }, knockback: 4, poise: 70, statuses: [{ key: 'bleed', stacks: 2 }] }],
  },
  {
    key: 'vanguard_leap', name: 'Crashing Leap', icon: 'leap', kind: 'active', classKey: 'vanguard',
    description: 'Leap up to 10 blocks to the spot you aim at and slam down, damaging and throwing back everything nearby.',
    cooldown: 12, staminaCost: 30, windup: 0.15, recovery: 0.4, range: 10, anim: 'slam', sfx: 'jump',
    effects: [{ type: 'leap', distance: 10, height: 3.5, landing: { radius: 3.5, damage: { base: 8, power: 2.2 }, knockback: 7, poise: 90 } }],
  },
  {
    key: 'vanguard_warcry', name: 'War Cry', icon: 'roar', kind: 'active', classKey: 'vanguard',
    description: 'A roar that emboldens you and nearby allies (+20% damage for 10 seconds) and weakens enemies within 8 blocks.',
    cooldown: 16, mpCost: 15, windup: 0.3, recovery: 0.3, range: 8, anim: 'roar', sfx: 'boss_roar', vfx: 'magic_ring',
    effects: [
      { type: 'status', target: 'allies', status: 'emboldened', duration: 10, radius: 10 },
      { type: 'aoe', at: 'self', radius: 8, statuses: [{ key: 'weakened', duration: 8 }], visual: 'magic_ring' },
    ],
  },
  {
    key: 'vanguard_rally', name: 'Rally', icon: 'heal', kind: 'active', classKey: 'vanguard',
    description: 'Steady yourself and allies within 10 blocks: an immediate heal, then mending for 8 seconds.',
    cooldown: 18, mpCost: 20, windup: 0.3, recovery: 0.3, range: 10, anim: 'cast_up', sfx: 'heal', vfx: 'radiant_burst',
    effects: [
      { type: 'heal', target: 'allies', amount: { base: 10, power: 0.8 }, radius: 10 },
      { type: 'status', target: 'allies', status: 'regen', duration: 8, radius: 10 },
    ],
  },
  {
    key: 'vanguard_earthsplitter', name: 'Earthsplitter', icon: 'hammer', kind: 'ultimate', classKey: 'vanguard',
    description: 'Drive your weapon into the ground. The earth erupts along a 14-block line, dealing massive damage and launching enemies into the air.',
    cooldown: 75, mpCost: 30, windup: 0.6, recovery: 0.7, range: 14, anim: 'slam', sfx: 'explosion', vfx: 'dust',
    effects: [
      { type: 'aoe', at: 'self', radius: 2, length: 14, damage: { base: 20, power: 4.5 }, knockback: 11, lift: 0.8, poise: 200, statuses: [{ key: 'stun', duration: 1 }], visual: 'dust' },
    ],
  },

  // ================================================================ WAYFARER
  {
    key: 'wayfarer_shot1', name: 'Quick Shot', icon: 'arrow', kind: 'basic', classKey: 'wayfarer',
    description: 'Loose an arrow at the crosshair. Keep shooting to chain into a piercing third arrow. You can move while firing.',
    cooldown: 0, windup: 0.22, recovery: 0.2, range: 32, anim: 'shoot', mobile: true, sfx: 'bow_release', next: 'wayfarer_shot2',
    effects: [{ type: 'projectile', visual: 'proj:arrow', speed: 46, damage: { base: 2, power: 0.95 }, gravity: 5, radius: 0.15, lifetime: 1.6, knockback: 1 }],
  },
  {
    key: 'wayfarer_shot2', name: 'Follow-up Shot', icon: 'arrow', kind: 'basic', classKey: 'wayfarer',
    description: 'The second arrow of the chain.',
    cooldown: 0, windup: 0.2, recovery: 0.2, range: 32, anim: 'shoot', mobile: true, sfx: 'bow_release', next: 'wayfarer_shot3',
    effects: [{ type: 'projectile', visual: 'proj:arrow', speed: 46, damage: { base: 2, power: 1 }, gravity: 5, radius: 0.15, lifetime: 1.6, knockback: 1 }],
  },
  {
    key: 'wayfarer_shot3', name: 'Driving Shot', icon: 'arrow', kind: 'basic', classKey: 'wayfarer',
    description: 'A harder third arrow that punches through two enemies and into a third.',
    cooldown: 0, windup: 0.3, recovery: 0.3, range: 36, anim: 'shoot', mobile: true, sfx: 'bow_release',
    effects: [{ type: 'projectile', visual: 'proj:arrow', speed: 54, damage: { base: 3, power: 1.35 }, gravity: 4, radius: 0.18, lifetime: 1.6, knockback: 3, pierce: 2, poise: 25 }],
  },
  {
    key: 'wayfarer_aimed', name: 'Aimed Shot', icon: 'bow', kind: 'special', classKey: 'wayfarer',
    description: 'Hold to draw for up to 1.2 seconds, release to fire. A full draw flies faster, hits far harder and pierces several enemies.',
    cooldown: 0, staminaCost: 8, windup: 0.15, recovery: 0.25, range: 48, anim: 'shoot', mobile: true, sfx: 'bow_release',
    charge: { time: 1.2, minMul: 0.6, maxMul: 2.6, speedMin: 0.75, speedMax: 1.5 },
    effects: [{ type: 'projectile', visual: 'proj:arrow', speed: 50, damage: { base: 4, power: 1 }, gravity: 2, radius: 0.2, lifetime: 2, knockback: 4, pierce: 3, poise: 30 }],
  },
  {
    key: 'wayfarer_volley', name: 'Volley', icon: 'bow', kind: 'active', classKey: 'wayfarer',
    description: 'Fire five arrows in a fan. Up close, several can strike the same enemy.',
    cooldown: 7, mpCost: 12, windup: 0.25, recovery: 0.3, range: 26, anim: 'shoot', mobile: true, sfx: 'bow_release',
    effects: [{ type: 'projectile', visual: 'proj:arrow', speed: 44, damage: { base: 2, power: 0.75 }, gravity: 5, radius: 0.15, lifetime: 1.2, knockback: 1.5, count: 5, spread: deg(28) }],
  },
  {
    key: 'wayfarer_piercer', name: 'Piercer', icon: 'crossbow', kind: 'active', classKey: 'wayfarer',
    description: 'A long, flat, very fast shot that passes through every enemy in its path and is far more likely to strike critically.',
    cooldown: 10, mpCost: 18, windup: 0.4, recovery: 0.35, range: 48, anim: 'shoot', sfx: 'bow_release', vfx: 'trail',
    effects: [{ type: 'projectile', visual: 'proj:bolt', speed: 80, damage: { base: 6, power: 2.6 }, radius: 0.25, lifetime: 0.7, knockback: 5, pierce: THROUGH_ALL, poise: 40, critBonus: 0.35 }],
  },
  {
    key: 'wayfarer_snare', name: 'Snare', icon: 'trap', kind: 'active', classKey: 'wayfarer',
    description: 'Lob a spring trap at the spot you aim at. Where it lands, enemies within 3 blocks are rooted for 2.5 seconds.',
    cooldown: 14, mpCost: 15, windup: 0.25, recovery: 0.3, range: 16, anim: 'cast', sfx: 'swing_light',
    effects: [{ type: 'projectile', visual: 'proj:orb', speed: 20, damage: { base: 2, power: 0.5 }, gravity: 22, radius: 0.25, lifetime: 3, statuses: [{ key: 'root', duration: 2.5 }], explode: { radius: 3, damage: { base: 2, power: 0.5 } } }],
  },
  {
    key: 'wayfarer_bramble', name: 'Bramble Patch', icon: 'nature', kind: 'active', classKey: 'wayfarer',
    description: 'Thorns burst from the ground at the aimed spot for 6 seconds, tearing at enemies inside and slowing them.',
    cooldown: 16, mpCost: 20, windup: 0.3, recovery: 0.3, range: 18, anim: 'cast', sfx: 'cast_nature',
    effects: [{ type: 'aoe', at: 'aim', radius: 4, duration: 6, interval: 0.75, damage: { base: 1, power: 0.35 }, dtype: 'nature', statuses: [{ key: 'slow', duration: 1.5 }], visual: 'nature_burst' }],
  },
  {
    key: 'wayfarer_mark', name: "Hunter's Mark", icon: 'alert', kind: 'active', classKey: 'wayfarer',
    description: 'Mark the enemy under your crosshair. For 10 seconds it takes 20% more damage from every source.',
    cooldown: 12, mpCost: 10, windup: 0.15, recovery: 0.2, range: 40, anim: 'cast', mobile: true, sfx: 'debuff', tags: ['target'],
    effects: [{ type: 'status', target: 'target', status: 'marked', duration: 10 }],
  },
  {
    key: 'wayfarer_tumble', name: 'Tumble', icon: 'speed', kind: 'active', classKey: 'wayfarer',
    description: 'Flip backwards out of reach, untouchable while in the air, and scatter caltrops that slow and prick pursuers for 5 seconds.',
    cooldown: 9, staminaCost: 20, windup: 0, recovery: 0.15, range: 6, anim: 'spin', sfx: 'roll',
    effects: [
      { type: 'aoe', at: 'self', radius: 2.5, duration: 5, interval: 0.5, damage: { base: 1, power: 0.15 }, statuses: [{ key: 'slow', duration: 1.5 }], visual: 'dust' },
      { type: 'dash', distance: -6, duration: 0.3, iframes: 0.35 },
    ],
  },
  {
    key: 'wayfarer_stormfall', name: 'Stormfall', icon: 'bow', kind: 'ultimate', classKey: 'wayfarer',
    description: 'Call down a rain of arrows on the aimed spot. For 4 seconds everything within 7 blocks is struck again and again.',
    cooldown: 80, mpCost: 40, windup: 0.5, recovery: 0.5, range: 30, anim: 'cast_up', sfx: 'bow_release',
    effects: [{ type: 'aoe', at: 'aim', radius: 7, delay: 0.6, duration: 4, interval: 0.4, damage: { base: 3, power: 0.6 }, statuses: [{ key: 'slow', duration: 1, chance: 0.3 }], visual: 'telegraph_circle' }],
  },

  // ================================================================ RUNEWEAVER
  {
    key: 'runeweaver_bolt1', name: 'Rune Bolt', icon: 'wand', kind: 'basic', classKey: 'runeweaver',
    description: 'Hurl a bolt of raw rune-light at the crosshair. The third bolt of a chain bursts. You can move while casting.',
    cooldown: 0, windup: 0.24, recovery: 0.2, range: 28, anim: 'cast', mobile: true, sfx: 'cast_radiant', next: 'runeweaver_bolt2',
    effects: [{ type: 'projectile', visual: 'proj:radiant', speed: 34, damage: { base: 2, power: 0.95 }, dtype: 'radiant', radius: 0.22, lifetime: 1 }],
  },
  {
    key: 'runeweaver_bolt2', name: 'Rune Bolt', icon: 'wand', kind: 'basic', classKey: 'runeweaver',
    description: 'The second bolt of the chain.',
    cooldown: 0, windup: 0.22, recovery: 0.2, range: 28, anim: 'cast', mobile: true, sfx: 'cast_radiant', next: 'runeweaver_bolt3',
    effects: [{ type: 'projectile', visual: 'proj:radiant', speed: 34, damage: { base: 2, power: 1 }, dtype: 'radiant', radius: 0.22, lifetime: 1 }],
  },
  {
    key: 'runeweaver_bolt3', name: 'Bursting Bolt', icon: 'star', kind: 'basic', classKey: 'runeweaver',
    description: 'A heavier bolt that bursts where it lands, scorching enemies around the target.',
    cooldown: 0, windup: 0.32, recovery: 0.3, range: 28, anim: 'cast', mobile: true, sfx: 'cast_radiant',
    effects: [{ type: 'projectile', visual: 'proj:radiant', speed: 32, damage: { base: 3, power: 1.2 }, dtype: 'radiant', radius: 0.3, lifetime: 1.1, knockback: 2, poise: 20, explode: { radius: 2.5, damage: { base: 1, power: 0.5 } } }],
  },
  {
    key: 'runeweaver_blink', name: 'Blink', icon: 'blink', kind: 'special', classKey: 'runeweaver',
    description: 'Step through the weave and reappear up to 8 blocks ahead. Solid walls stop you short.',
    cooldown: 5, staminaCost: 20, windup: 0, recovery: 0.1, range: 8, anim: 'cast', mobile: true, sfx: 'cast_shadow',
    effects: [{ type: 'blink', distance: 8 }],
  },
  {
    key: 'runeweaver_fireball', name: 'Fireball', icon: 'fire', kind: 'active', classKey: 'runeweaver',
    description: 'A ball of fire that explodes on impact, burning everything within 3 blocks.',
    cooldown: 6, mpCost: 16, windup: 0.4, recovery: 0.3, range: 30, anim: 'cast', sfx: 'cast_fire',
    effects: [{ type: 'projectile', visual: 'proj:fire', speed: 26, damage: { base: 5, power: 1.7 }, dtype: 'fire', radius: 0.35, lifetime: 1.4, knockback: 3, poise: 30, statuses: [{ key: 'burn' }], explode: { radius: 3.2, damage: { base: 3, power: 0.9 } } }],
  },
  {
    key: 'runeweaver_flamewall', name: 'Flame Wall', icon: 'fire', kind: 'active', classKey: 'runeweaver',
    description: 'Raise an 8-block wall of fire across the aimed spot for 5 seconds. Enemies that stand in it or cross it burn.',
    cooldown: 14, mpCost: 28, windup: 0.4, recovery: 0.35, range: 14, anim: 'cast_up', sfx: 'cast_fire',
    effects: [{ type: 'aoe', at: 'aim', radius: 1.4, length: 8, across: true, duration: 5, interval: 0.5, damage: { base: 1, power: 0.4 }, dtype: 'fire', statuses: [{ key: 'burn' }], visual: 'explosion_fire' }],
  },
  {
    key: 'runeweaver_frostnova', name: 'Frost Nova', icon: 'frost', kind: 'active', classKey: 'runeweaver',
    description: 'A ring of frost bursts out around you, pushing enemies back and chilling them twice over. A third chill freezes.',
    cooldown: 10, mpCost: 22, windup: 0.25, recovery: 0.3, range: 5.5, anim: 'cast_up', sfx: 'cast_frost',
    effects: [{ type: 'aoe', at: 'self', radius: 5.5, damage: { base: 4, power: 1.5 }, dtype: 'frost', knockback: 4, poise: 40, statuses: [{ key: 'chill', stacks: 2 }], visual: 'explosion_frost' }],
  },
  {
    key: 'runeweaver_icelance', name: 'Ice Lance', icon: 'frost', kind: 'active', classKey: 'runeweaver',
    description: 'A fast lance of ice that pierces enemies and chills them. Deals 50% more damage to chilled or frozen targets.',
    cooldown: 7, mpCost: 18, windup: 0.3, recovery: 0.25, range: 36, anim: 'cast', sfx: 'cast_frost',
    effects: [{ type: 'projectile', visual: 'proj:frost', speed: 58, damage: { base: 5, power: 1.9 }, dtype: 'frost', radius: 0.22, lifetime: 0.8, pierce: 3, poise: 20, statuses: [{ key: 'chill' }], bonusVs: { statuses: ['chill', 'frozen'], mul: 1.5 } }],
  },
  {
    key: 'runeweaver_chain', name: 'Chain Lightning', icon: 'shock', kind: 'active', classKey: 'runeweaver',
    description: 'Lightning strikes the first enemy it reaches, then jumps to up to three more nearby, shocking each.',
    cooldown: 9, mpCost: 24, windup: 0.3, recovery: 0.3, range: 22, anim: 'cast', sfx: 'cast_shock', vfx: 'beam',
    effects: [{ type: 'projectile', visual: 'proj:shock', speed: 70, damage: { base: 4, power: 1.5 }, dtype: 'shock', radius: 0.3, lifetime: 0.4, pierce: 3, chain: 9, poise: 15, statuses: [{ key: 'shock' }] }],
  },
  {
    key: 'runeweaver_surge', name: 'Arcane Surge', icon: 'speed', kind: 'active', classKey: 'runeweaver',
    description: 'For 8 seconds you cast, move and recover cooldowns faster while mana floods back.',
    cooldown: 18, windup: 0.2, recovery: 0.2, range: 0, anim: 'cast_up', mobile: true, sfx: 'buff', vfx: 'magic_ring',
    effects: [
      { type: 'status', target: 'self', status: 'haste', duration: 8 },
      { type: 'status', target: 'self', status: 'mana_surge', duration: 8 },
    ],
  },
  {
    key: 'runeweaver_cataclysm', name: 'Cataclysm', icon: 'fire', kind: 'ultimate', classKey: 'runeweaver',
    description: 'Call a meteor onto the aimed spot. After 1.5 seconds it hits everything within 7 blocks for enormous damage and leaves the ground burning.',
    cooldown: 90, mpCost: 60, windup: 0.6, recovery: 0.6, range: 30, anim: 'cast_up', sfx: 'cast_fire',
    effects: [
      { type: 'aoe', at: 'aim', radius: 7, delay: 1.5, damage: { base: 30, power: 6 }, dtype: 'fire', knockback: 10, lift: 0.4, poise: 250, statuses: [{ key: 'burn', stacks: 2 }], visual: 'explosion_fire' },
      { type: 'aoe', at: 'aim', radius: 7, delay: 1.5, duration: 6, interval: 0.75, damage: { base: 2, power: 0.4 }, dtype: 'fire', statuses: [{ key: 'burn' }], visual: 'ember' },
    ],
  },

  // ================================================================ SHADE
  {
    key: 'shade_stab1', name: 'Stab', icon: 'dagger', kind: 'basic', classKey: 'shade',
    description: 'A fast jab. Keep attacking to chain into a slash and a double thrust.',
    cooldown: 0, windup: 0.12, recovery: 0.16, range: 2.2, anim: 'slash1', sfx: 'swing_light', vfx: 'slash_arc', next: 'shade_stab2',
    effects: [{ type: 'melee', range: 2.2, arc: deg(90), damage: { base: 2, power: 0.85 }, poise: 14 }],
  },
  {
    key: 'shade_stab2', name: 'Cross Cut', icon: 'dagger', kind: 'basic', classKey: 'shade',
    description: 'The second cut of the chain.',
    cooldown: 0, windup: 0.12, recovery: 0.16, range: 2.2, anim: 'slash2', sfx: 'swing_light', vfx: 'slash_arc', next: 'shade_stab3',
    effects: [{ type: 'melee', range: 2.2, arc: deg(90), damage: { base: 2, power: 0.9 }, poise: 14 }],
  },
  {
    key: 'shade_stab3', name: 'Twin Thrust', icon: 'thrust', kind: 'basic', classKey: 'shade',
    description: 'Two thrusts in a blink to finish the chain.',
    cooldown: 0, windup: 0.16, recovery: 0.28, range: 2.4, anim: 'thrust', sfx: 'swing_light', vfx: 'slash_arc',
    effects: [{ type: 'melee', range: 2.4, arc: deg(80), damage: { base: 1, power: 0.7 }, knockback: 1.5, poise: 16, repeat: { count: 2, interval: 0.12 } }],
  },
  {
    key: 'shade_shadowstep', name: 'Shadowstep', icon: 'shadow', kind: 'special', classKey: 'shade',
    description: 'Dart 6 blocks straight through enemies, untouchable on the way. Your next hit within 3 seconds is a guaranteed critical strike.',
    cooldown: 6, staminaCost: 20, windup: 0, recovery: 0.1, range: 6, anim: 'thrust', sfx: 'cast_shadow', vfx: 'shadow_burst',
    effects: [
      { type: 'dash', distance: 6, duration: 0.2, iframes: 0.3 },
      { type: 'status', target: 'self', status: 'ambush', duration: 3 },
    ],
  },
  {
    key: 'shade_rend', name: 'Rend', icon: 'bleed', kind: 'active', classKey: 'shade',
    description: 'A deep, tearing strike that opens two bleeding wounds. Bleeds stack up to five times.',
    cooldown: 6, staminaCost: 15, windup: 0.22, recovery: 0.3, range: 2.6, anim: 'heavy', sfx: 'swing_heavy', vfx: 'slash_arc',
    effects: [{ type: 'melee', range: 2.6, arc: deg(100), damage: { base: 5, power: 1.9 }, knockback: 2, poise: 40, statuses: [{ key: 'bleed', stacks: 2 }] }],
  },
  {
    key: 'shade_flurry', name: 'Flurry', icon: 'dagger', kind: 'active', classKey: 'shade',
    description: 'Six strikes in under a second at whatever stands in front of you.',
    cooldown: 10, staminaCost: 30, windup: 0.15, recovery: 0.35, range: 2.4, anim: 'spin', sfx: 'swing_light', vfx: 'slash_arc',
    effects: [{ type: 'melee', range: 2.4, arc: deg(100), damage: { base: 1, power: 0.55 }, poise: 8, repeat: { count: 6, interval: 0.1 } }],
  },
  {
    key: 'shade_vanish', name: 'Vanish', icon: 'stealth', kind: 'active', classKey: 'shade',
    description: 'Disappear for 5 seconds. Enemies lose you, and your next hit deals double damage and breaks the stealth.',
    cooldown: 18, mpCost: 20, windup: 0.1, recovery: 0.1, range: 0, anim: 'cast', mobile: true, sfx: 'cast_shadow',
    effects: [{ type: 'status', target: 'self', status: 'stealth', duration: 5 }],
  },
  {
    key: 'shade_smoke', name: 'Smoke Bomb', icon: 'shadow', kind: 'active', classKey: 'shade',
    description: 'Burst a choking cloud around you for 4 seconds. Enemies within 4 blocks are slowed and deal less damage.',
    cooldown: 14, mpCost: 15, windup: 0.2, recovery: 0.25, range: 4, anim: 'cast', sfx: 'cast_shadow',
    effects: [{ type: 'aoe', at: 'self', radius: 4, duration: 4, interval: 0.5, statuses: [{ key: 'slow', duration: 2 }, { key: 'weakened', duration: 4 }], visual: 'smoke' }],
  },
  {
    key: 'shade_envenom', name: 'Envenom', icon: 'poison', kind: 'active', classKey: 'shade',
    description: 'Coat your blades for 10 seconds: every basic attack that lands adds a stack of poison.',
    cooldown: 16, mpCost: 15, windup: 0.15, recovery: 0.15, range: 0, anim: 'cast', mobile: true, sfx: 'buff',
    effects: [{ type: 'status', target: 'self', status: 'envenomed', duration: 10 }],
  },
  {
    key: 'shade_fan', name: 'Fan of Knives', icon: 'dagger', kind: 'active', classKey: 'shade',
    description: 'Throw five poisoned knives in a wide fan.',
    cooldown: 8, mpCost: 18, windup: 0.2, recovery: 0.3, range: 18, anim: 'slash3', sfx: 'swing_light',
    effects: [{ type: 'projectile', visual: 'proj:bolt', speed: 38, damage: { base: 2, power: 0.6 }, gravity: 3, radius: 0.15, lifetime: 0.55, count: 5, spread: deg(40), statuses: [{ key: 'poison' }] }],
  },
  {
    key: 'shade_bladestorm', name: 'Bladestorm', icon: 'spin', kind: 'ultimate', classKey: 'shade',
    description: 'Become a blur, striking eight times among up to 8 enemies within 9 blocks and appearing behind each in turn. Nothing can hit you until it ends.',
    cooldown: 70, mpCost: 40, windup: 0.3, recovery: 0.4, range: 9, anim: 'spin', sfx: 'cast_shadow', vfx: 'shadow_burst', invulnerable: true,
    effects: [{ type: 'aoe', at: 'self', radius: 9, maxTargets: 8, sequence: 0.16, strikes: 8, follow: true, damage: { base: 4, power: 1.1 }, poise: 30 }],
  },
];
