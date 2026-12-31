import type { AbilityDef, AbilityEffect, DamageType, Scaling, StatusApply } from '../combat/types';

/**
 * Warden abilities (keys prefixed "w_"), executed by combat like any other AbilityDef.
 *
 * Reading rules for players:
 *   - a quick attack is announced for about 0.6 s, a heavy one for 0.9 to 1.6 s and leaves the Warden winded;
 *   - attacks that fall "at your feet" have almost no windup, but the ground glows for about a second first;
 *   - dashes and lines keep the direction they were announced in, so a step to the side always works.
 *
 * Damage is `base + power * (the Warden's power)`. At equal level a quick attack takes about an eighth of
 * the player's health and a heavy one about a quarter, before armour.
 */

const dmg = (power: number, base = 2): Scaling => ({ base, power });
const deg = (d: number): number => (d * Math.PI) / 180;

type Timing = Pick<AbilityDef, 'windup' | 'recovery' | 'cooldown' | 'range'>;
type Aoe = Extract<AbilityEffect, { type: 'aoe' }>;

/** Windup of attacks that glow at the target's feet: below combat's threshold for a windup telegraph, so only the real spot is marked. */
const QUICK_CAST = 0.38;

function ability(
  key: string, name: string, description: string, icon: string, anim: string, timing: Timing, effects: AbilityEffect[], sfx: string, tags: string[] = [],
): AbilityDef {
  return { key, name, description, icon, kind: 'creature', anim, ...timing, effects, tags, sfx };
}

const time = (windup: number, recovery: number, cooldown: number, range: number): Timing => ({ windup, recovery, cooldown, range });

function swing(range: number, arcDeg: number, power: number, dtype: DamageType = 'physical', extra: Partial<Extract<AbilityEffect, { type: 'melee' }>> = {}): AbilityEffect {
  return { type: 'melee', range, arc: deg(arcDeg), damage: dmg(power), dtype, knockback: 4, poise: 30, ...extra };
}

/** A burst around the user. */
function nova(radius: number, power: number, dtype: DamageType, extra: Partial<Aoe> = {}): AbilityEffect {
  return { type: 'aoe', at: 'self', radius, damage: dmg(power), dtype, knockback: 8, poise: 60, ...extra };
}

/** A straight strip from the user outwards. */
function strip(length: number, radius: number, power: number, dtype: DamageType, extra: Partial<Aoe> = {}): AbilityEffect {
  return { type: 'aoe', at: 'self', length, radius, damage: dmg(power), dtype, knockback: 5, poise: 45, ...extra };
}

/** A marked spot under the target that goes off `delay` seconds later. */
function underfoot(range: number, radius: number, delay: number, power: number, dtype: DamageType, extra: Partial<Aoe> = {}): AbilityEffect {
  return { type: 'aoe', at: 'target', range, radius, delay, damage: dmg(power), dtype, ...extra };
}

/** Like `underfoot`, but the ground stays dangerous: `power` is dealt every 0.75 s for `duration` seconds. */
function lingering(range: number, radius: number, delay: number, duration: number, power: number, dtype: DamageType, visual: string, statuses: StatusApply[]): AbilityEffect {
  return { type: 'aoe', at: 'target', range, radius, delay, duration, interval: 0.75, damage: dmg(power, 1), dtype, visual, statuses };
}

function bolts(visual: string, speed: number, power: number, dtype: DamageType, extra: Partial<Extract<AbilityEffect, { type: 'projectile' }>> = {}): AbilityEffect {
  return { type: 'projectile', visual, speed, damage: dmg(power), dtype, radius: 0.4, lifetime: 2.4, ...extra };
}

function rush(distance: number, duration: number, width: number, power: number, dtype: DamageType = 'physical', extra: Partial<Extract<AbilityEffect, { type: 'dash' }>> = {}): AbilityEffect {
  return { type: 'dash', distance, duration, width, damage: dmg(power), dtype, knockback: 10, poise: 60, ...extra };
}

function pounce(distance: number, height: number, radius: number, power: number, statuses?: StatusApply[]): AbilityEffect {
  return { type: 'leap', distance, height, landing: { radius, damage: dmg(power), knockback: 8, poise: 60, statuses } };
}

const HEAVY = ['heavy'];

/** Used only when the player stands where the Warden cannot walk to: brings them down. */
export const REBUKE = 'w_rebuke';
/** Seconds a raised guard lasts before the Warden answers with its release. */
export const GUARD_SECONDS = 9;

const guard = (key: string, name: string, description: string): AbilityDef =>
  ability(key, name, description, 'shield', 'roar', time(0.9, 0.5, 26, 40), [{ type: 'status', target: 'self', status: 'shielded', duration: GUARD_SECONDS + 6 }], 'buff', ['guard']);

const call = (key: string, name: string, description: string, creature: string, count: number): AbilityDef =>
  ability(key, name, description, 'roar', 'roar', time(1, 0.8, 34, 40), [{ type: 'summon', creature, count, duration: 45 }], 'boss_roar', ['summon']);

export const WARDEN_ABILITIES: AbilityDef[] = [
  ability(REBUKE, "Warden's Rebuke", 'The altar itself strikes at those who will not stand and fight.', 'shadow', 'roar', time(QUICK_CAST, 0.6, 3, 40),
    [underfoot(40, 3, 1, 0.9, 'shadow', { knockback: 15, lift: 0.2 })], 'cast_shadow'),

  // ================================================================ meadow: Orrowmane
  ability('w_orrow_sweep', 'Horn Sweep', 'A broad sweep of the horns.', 'slash', 'slash1', time(0.6, 0.5, 1.6, 3.2), [swing(3.2, 120, 0.75)], 'swing_heavy'),
  ability('w_orrow_stampede', 'Stampede', 'Lowers its head and runs down whatever stands in the line.', 'speed', 'thrust', time(1.1, 0.7, 8, 14), [rush(14, 0.75, 3, 1.5)], 'creature_growl', HEAVY),
  ability('w_orrow_quake', 'Hoofquake', 'Rears up and brings both hooves down.', 'stun', 'slam', time(1.2, 1, 10, 6), [nova(6.5, 1.4, 'physical')], 'swing_heavy', HEAVY),
  ability('w_orrow_upheaval', 'Thistle Upheaval', 'Thorns burst through the turf where you stand.', 'nature', 'slam', time(QUICK_CAST, 0.7, 9, 18),
    [underfoot(18, 3.2, 1, 1.1, 'nature', { statuses: [{ key: 'slow', duration: 2 }] })], 'cast_nature', HEAVY),
  ability('w_orrow_leap', 'Fallow Leap', 'Bounds across the ring and lands with all its weight.', 'leap', 'slam', time(1, 1, 12, 13), [pounce(13, 4, 4.2, 1.5)], 'creature_growl', HEAVY),
  call('w_orrow_call', 'Old Shepherd\'s Call', 'The field dogs still answer to the flock.', 'hedgeprowler', 2),

  // ================================================================ forest: Hethbough
  ability('w_heth_limb', 'Limb Sweep', 'Swings a bough as thick as a mast.', 'slash', 'slash1', time(0.65, 0.5, 1.8, 3.8), [swing(3.8, 130, 0.8)], 'swing_heavy'),
  ability('w_heth_timber', 'Timberfall', 'Topples forward along a line and rights itself again.', 'wood', 'slam', time(1.2, 1.1, 9, 13), [strip(13, 1.7, 1.6, 'physical')], 'swing_heavy', HEAVY),
  ability('w_heth_roots', 'Grasping Roots', 'Roots come up under your feet, and then again where you ran to.', 'trap', 'cast', time(QUICK_CAST, 0.35, 11, 20),
    [underfoot(20, 2.8, 0.95, 0.9, 'nature', { statuses: [{ key: 'root', duration: 0.9 }] })], 'cast_nature', HEAVY),
  ability('w_heth_stride', 'Uprooted Stride', 'Tears itself loose and comes down somewhere closer.', 'leap', 'slam', time(1, 1, 12, 12), [pounce(12, 2.6, 4.2, 1.4)], 'creature_growl', HEAVY),
  call('w_heth_saplings', 'Shaken Seeds', 'What falls from its crown gets up and bites.', 'saplurk', 2),
  ability('w_heth_thicket', 'Living Thicket', 'A patch of ground remembers it was forest.', 'nature', 'cast', time(QUICK_CAST, 0.8, 14, 18),
    [lingering(18, 4.6, 1, 8, 0.24, 'nature', 'nature_burst', [{ key: 'slow', duration: 1.2 }])], 'cast_nature', HEAVY),

  // ================================================================ pinewood: Veshtal
  ability('w_vesh_rake', 'Antler Rake', 'Rakes the ground and everything on it.', 'slash', 'slash1', time(0.6, 0.45, 1.6, 3.3), [swing(3.3, 110, 0.75)], 'swing_heavy'),
  ability('w_vesh_charge', 'Moonless Charge', 'A run without a sound, straight through you.', 'speed', 'thrust', time(1, 0.7, 8, 15), [rush(15, 0.7, 2.8, 1.4, 'shadow')], 'cast_shadow', HEAVY),
  ability('w_vesh_needles', 'Needle Volley', 'Dark needles fan out and bend towards warmth.', 'arrow', 'cast', time(0.9, 0.7, 7, 18),
    [bolts('proj:shadow', 14, 0.55, 'shadow', { count: 5, spread: 0.8, homing: 0.6 })], 'cast_shadow', HEAVY),
  ability('w_vesh_dark', 'Falling Dark', 'A piece of the night comes loose above you.', 'moon', 'cast', time(QUICK_CAST, 0.3, 10, 20),
    [underfoot(20, 3.3, 1, 1, 'shadow', { statuses: [{ key: 'weakened', duration: 4 }] })], 'cast_shadow', HEAVY),
  call('w_vesh_hunt', 'The Hunt Answers', 'Hounds with needles for fur step out from between the trees.', 'needlestalker', 2),
  ability('w_vesh_eclipse', 'Eclipse', 'All the light near it goes out at once.', 'shadow', 'roar', time(1.6, 1.3, 17, 9), [nova(9, 1.8, 'shadow')], 'cast_shadow', HEAVY),

  // ================================================================ tundra: Ulmgrath
  ability('w_ulm_fist', 'Icebound Fist', 'A fist that has been frozen shut for a thousand years.', 'fists', 'slash1', time(0.65, 0.5, 1.8, 3.4),
    [swing(3.4, 100, 0.8, 'frost', { statuses: [{ key: 'chill', duration: 4 }] })], 'swing_heavy'),
  ability('w_ulm_freeze', 'Deep Freeze', 'Holds its breath, then lets winter out. Whoever is caught freezes solid.', 'frost', 'roar', time(1.5, 1.4, 14, 8),
    [nova(8.5, 1.1, 'frost', { knockback: 0, statuses: [{ key: 'chill', stacks: 3 }] })], 'cast_frost', HEAVY),
  ability('w_ulm_breath', 'Whiteout Breath', 'Exhales a wall of driving snow.', 'frost', 'roar', time(1.1, 1, 9, 8),
    [swing(8.5, 65, 1.2, 'frost', { knockback: 7, statuses: [{ key: 'chill', duration: 5 }] })], 'cast_frost', HEAVY),
  ability('w_ulm_slam', 'Snowfall Slam', 'Jumps, and the snow jumps with it.', 'leap', 'slam', time(1, 1, 11, 13), [pounce(13, 4.5, 4.4, 1.5)], 'creature_growl', HEAVY),
  ability('w_ulm_hail', 'Hailstone', 'Packs a boulder of ice and lobs it.', 'stone', 'cast', time(0.9, 0.7, 6, 20),
    [bolts('proj:frost', 17, 0.5, 'frost', { gravity: 10, radius: 0.6, explode: { radius: 2.8, damage: dmg(0.9) }, statuses: [{ key: 'chill', duration: 4 }] })], 'cast_frost', HEAVY),
  ability('w_ulm_furrow', 'Frost Furrow', 'Ice splits the floor in a straight line, again and again.', 'frost', 'slam', time(0.95, 0.4, 11, 15),
    [strip(15, 1.4, 1.1, 'frost', { statuses: [{ key: 'slow', duration: 2 }] })], 'cast_frost', HEAVY),

  // ================================================================ alpine: Karrundel
  ability('w_karr_fist', 'Scree Fist', 'Half a cliff on the end of an arm.', 'fists', 'slash1', time(0.7, 0.55, 1.9, 3.6), [swing(3.6, 100, 0.85, 'physical', { knockback: 7 })], 'swing_heavy'),
  ability('w_karr_rocks', 'Rockslide', 'Throws three boulders at once.', 'stone', 'cast', time(1, 0.8, 8, 20),
    [bolts('proj:orb', 17, 0.4, 'physical', { count: 3, spread: 0.45, gravity: 10, radius: 0.6, explode: { radius: 2.5, damage: dmg(0.8) } })], 'swing_heavy', HEAVY),
  ability('w_karr_avalanche', 'Avalanche', 'Both fists come down and the mountain runs out from under them.', 'stone', 'slam', time(1.4, 1.3, 11, 16),
    [strip(17, 2.6, 1.7, 'physical', { knockback: 9 })], 'swing_heavy', HEAVY),
  ability('w_karr_roll', 'Boulder Rush', 'Curls up and rolls.', 'speed', 'spin', time(1.1, 0.9, 10, 14), [rush(14, 0.8, 3.4, 1.4)], 'creature_growl', HEAVY),
  guard('w_karr_patience', 'Mountain\'s Patience', 'Stone closes over its core. Break its footing before it answers.'),
  ability('w_karr_shatter', 'Summit Breaks', 'The stone it gathered flies outward.', 'stun', 'slam', time(1.5, 1.4, 5, 10), [nova(10, 1.9, 'physical', { knockback: 12 })], 'explosion', HEAVY),

  // ================================================================ desert: Ozzamir
  ability('w_ozz_horn', 'Gilded Horn', 'Hooks and lifts with a horn of beaten gold.', 'thrust', 'thrust', time(0.6, 0.5, 1.7, 3.2), [swing(3.2, 90, 0.8, 'physical', { knockback: 6 })], 'swing_heavy'),
  ability('w_ozz_lance', 'Sunlance', 'A shaft of noon, laid flat along the sand.', 'sun', 'cast', time(1.05, 0.4, 9, 17), [strip(17, 1.3, 1.3, 'radiant')], 'cast_radiant', HEAVY),
  ability('w_ozz_glass', 'Glass the Sand', 'The ground under you melts and stays molten.', 'fire', 'cast', time(QUICK_CAST, 0.7, 11, 18),
    [lingering(18, 3.4, 1, 7, 0.28, 'fire', 'explosion_fire', [{ key: 'burn', duration: 2 }])], 'cast_fire', HEAVY),
  ability('w_ozz_burrow', 'Burrowing Rush', 'Goes through the sand rather than over it.', 'speed', 'thrust', time(1.1, 0.9, 9, 15), [rush(15, 0.7, 3.2, 1.4)], 'creature_growl', HEAVY),
  ability('w_ozz_noon', 'High Noon', 'Opens its wing cases on the sun it swallowed.', 'sun', 'roar', time(1.5, 1.4, 15, 8),
    [nova(8.5, 1.7, 'radiant', { statuses: [{ key: 'burn', duration: 4 }] })], 'cast_radiant', HEAVY),
  ability('w_ozz_embers', 'Scattered Day', 'Slow sparks drift out in every direction.', 'star', 'spin', time(1, 0.9, 12, 18),
    [bolts('proj:fire', 8, 0.6, 'fire', { count: 12, spread: deg(330), lifetime: 3 })], 'cast_fire', HEAVY),

  // ================================================================ savanna: Tarrakhai
  ability('w_tarr_maul', 'Storm Maul', 'Two bites, close together.', 'slash', 'bite', time(0.55, 0.5, 1.7, 3.1),
    [swing(3.1, 100, 0.45, 'shock', { knockback: 2, repeat: { count: 2, interval: 0.32 } })], 'swing_heavy'),
  ability('w_tarr_pounce', 'Cloudbreak Pounce', 'Leaves the ground as lightning and lands as thunder.', 'leap', 'bite', time(0.9, 0.9, 9, 13), [pounce(13, 3.4, 3.8, 1.3, [{ key: 'shock', duration: 5 }])], 'creature_growl', HEAVY),
  ability('w_tarr_strike', 'Called Lightning', 'It howls, and the sky aims for you. Keep moving.', 'shock', 'roar', time(QUICK_CAST, 0.2, 11, 24),
    [underfoot(24, 2.5, 0.9, 0.95, 'shock', { statuses: [{ key: 'shock', duration: 5 }], visual: 'shock_burst' })], 'thunder', HEAVY),
  ability('w_tarr_clap', 'Thunderclap', 'A bark that flattens the grass all around.', 'stun', 'roar', time(1.1, 1, 10, 6), [nova(6.5, 1.3, 'shock', { knockback: 12 })], 'thunder', HEAVY),
  call('w_tarr_pack', 'Gather the Pack', 'Its shadow splits into hunters.', 'sunprowler', 3),
  ability('w_tarr_run', 'Lightning Run', 'Crosses the ring faster than its own sound.', 'speed', 'thrust', time(0.9, 0.5, 12, 16), [rush(16, 0.5, 2.6, 1.2, 'shock')], 'cast_shock', HEAVY),

  // ================================================================ jungle: Sessimarra
  ability('w_sess_lash', 'Vine Scythe', 'A long, low cut with a thorned vine.', 'slash', 'slash1', time(0.6, 0.5, 1.7, 4.2), [swing(4.2, 120, 0.75, 'nature')], 'swing_heavy'),
  ability('w_sess_perfume', 'Rot Perfume', 'A sweet green cloud that settles and stays.', 'poison', 'cast', time(QUICK_CAST, 0.7, 10, 18),
    [lingering(18, 4, 1, 8, 0.2, 'nature', 'nature_burst', [{ key: 'poison', duration: 4 }])], 'cast_nature', HEAVY),
  ability('w_sess_snare', 'Snare Vines', 'Vines race along the ground and hold what they reach.', 'trap', 'slam', time(1, 0.8, 9, 14),
    [strip(14, 1.5, 1, 'nature', { statuses: [{ key: 'root', duration: 1.2 }] })], 'cast_nature', HEAVY),
  ability('w_sess_lunge', 'Hungry Lunge', 'Hauls itself across the pit by its own tendrils.', 'leap', 'bite', time(0.95, 0.9, 10, 12), [pounce(12, 2.6, 4, 1.4)], 'creature_growl', HEAVY),
  ability('w_sess_devour', 'Devour', 'The bloom opens all the way. Do not be in front of it.', 'roar', 'bite', time(1.3, 1.4, 12, 4),
    [swing(4.6, 80, 2, 'physical', { statuses: [{ key: 'bleed', stacks: 2 }] })], 'boss_roar', HEAVY),
  call('w_sess_brood', 'Green Procession', 'Things that live in her leaves come out to eat.', 'reedblade', 2),

  // ================================================================ bog: Mirrowen
  ability('w_mirr_snap', 'Mire Snap', 'A slow head on a very fast neck.', 'slash', 'bite', time(0.65, 0.55, 1.8, 3.3), [swing(3.3, 90, 0.85)], 'creature_growl'),
  ability('w_mirr_gas', 'Marsh Breath', 'The bog exhales under you, and keeps exhaling.', 'poison', 'cast', time(QUICK_CAST, 0.4, 11, 18),
    [lingering(18, 3.6, 1, 8, 0.18, 'nature', 'nature_burst', [{ key: 'poison', duration: 4 }])], 'cast_nature', HEAVY),
  ability('w_mirr_slide', 'Hillslide', 'Tucks everything in and slides like a wet hill.', 'speed', 'spin', time(1.2, 1, 10, 15), [rush(15, 0.9, 3.8, 1.5)], 'splash', HEAVY),
  ability('w_mirr_mud', 'Mud Mortar', 'Three gouts of mud, thrown high.', 'drop', 'shoot', time(1, 0.8, 8, 20),
    [bolts('proj:orb', 15, 0.3, 'nature', { count: 3, spread: 0.5, gravity: 10, radius: 0.6, explode: { radius: 2.6, damage: dmg(0.8) }, statuses: [{ key: 'slow', duration: 3 }] })], 'splash', HEAVY),
  guard('w_mirr_withdraw', 'Withdraw', 'Pulls into the shell while the water rises beneath. Knock it loose.'),
  ability('w_mirr_geyser', 'Drowned Geyser', 'Everything it held under comes up at once.', 'drop', 'roar', time(1.5, 1.4, 5, 9),
    [nova(9.5, 1.6, 'nature', { knockback: 11, statuses: [{ key: 'poison', stacks: 2 }] })], 'splash', HEAVY),

  // ================================================================ ashlands: Vorcindra
  ability('w_vorc_rend', 'Slag Claws', 'Claws that drip.', 'slash', 'slash1', time(0.6, 0.5, 1.7, 3.8),
    [swing(3.8, 110, 0.75, 'fire', { statuses: [{ key: 'burn', chance: 0.35, duration: 3 }] })], 'swing_heavy'),
  ability('w_vorc_breath', 'Furnace Breath', 'Draws in, glows, and lets go.', 'fire', 'roar', time(1.2, 1.1, 9, 8.5), [swing(9, 60, 1.4, 'fire', { knockback: 6, statuses: [{ key: 'burn', duration: 5 }] })], 'cast_fire', HEAVY),
  ability('w_vorc_ground', 'Burning Ground', 'The floor remembers the forge below it.', 'fire', 'slam', time(QUICK_CAST, 0.3, 11, 20),
    [lingering(20, 3.2, 1, 7, 0.28, 'fire', 'explosion_fire', [{ key: 'burn', duration: 2 }])], 'cast_fire', HEAVY),
  ability('w_vorc_dive', 'Cinderfall Dive', 'Goes up in smoke and comes down in fire.', 'leap', 'slam', time(1, 1, 11, 14), [pounce(14, 5, 4.6, 1.5, [{ key: 'burn', duration: 4 }])], 'creature_growl', HEAVY),
  ability('w_vorc_rain', 'Ember Rain', 'Spits at the sky and waits.', 'fire', 'roar', time(1.3, 0.8, 13, 18),
    [{ type: 'aoe', at: 'aim', range: 18, radius: 6.5, damage: dmg(1.7), dtype: 'fire', knockback: 6, statuses: [{ key: 'burn', duration: 5 }] }], 'cast_fire', HEAVY),
  call('w_vorc_kindle', 'Loose Sparks', 'The sparks it sheds have opinions of their own.', 'cinderling', 2),

  // ================================================================ sporewood: Ymorelle
  ability('w_ymor_cap', 'Cap Slam', 'Bows, very suddenly.', 'mace', 'slam', time(0.65, 0.5, 1.8, 3.2), [swing(3.2, 110, 0.8)], 'swing_heavy'),
  ability('w_ymor_choke', 'Choking Bloom', 'A bed of spores opens where you stand.', 'poison', 'cast', time(QUICK_CAST, 0.6, 10, 18),
    [lingering(18, 4.2, 1, 8, 0.16, 'nature', 'nature_burst', [{ key: 'poison', duration: 4 }, { key: 'weakened', duration: 2 }])], 'cast_nature', HEAVY),
  ability('w_ymor_drift', 'Drifting Spores', 'Slow lanterns that lean towards you as they fall.', 'essence', 'spin', time(1, 0.8, 9, 20),
    [bolts('proj:nature', 7, 0.35, 'nature', { count: 6, spread: deg(200), homing: 1.1, lifetime: 4.5, explode: { radius: 1.8, damage: dmg(0.6) } })], 'cast_nature', HEAVY),
  ability('w_ymor_bound', 'Great Bound', 'Springs up on its stalk. It rarely stops at one.', 'leap', 'slam', time(0.95, 0.5, 11, 12), [pounce(12, 5, 4.4, 1.2)], 'jump', HEAVY),
  ability('w_ymor_pulse', 'Thousandth Bloom', 'Every gill opens at the same moment.', 'nature', 'roar', time(1.4, 1.2, 13, 7),
    [nova(7.5, 1.5, 'nature', { statuses: [{ key: 'poison', stacks: 2 }] })], 'cast_nature', HEAVY),
  call('w_ymor_sprout', 'Sprout', 'It sneezes. The sneeze has legs.', 'blightcap', 2),

  // ================================================================ shardlands: Quarrelglass
  ability('w_quar_facet', 'Facet Cut', 'One clean edge out of a thousand.', 'slash', 'slash1', time(0.6, 0.5, 1.7, 3.6), [swing(3.6, 110, 0.8, 'shock')], 'swing_heavy'),
  ability('w_quar_lance', 'Prism Lance', 'Light goes in at one side and comes out sharp.', 'shock', 'cast', time(0.95, 0.35, 9, 18), [strip(18, 1.2, 1.2, 'shock', { statuses: [{ key: 'shock', duration: 5 }] })], 'cast_shock', HEAVY),
  ability('w_quar_fan', 'Shard Fan', 'Sheds a spread of splinters.', 'gem', 'spin', time(0.9, 0.8, 8, 18), [bolts('proj:shock', 15, 0.55, 'shock', { count: 7, spread: 1.2 })], 'cast_shock', HEAVY),
  ability('w_quar_refract', 'Refraction', 'It was never quite where it looked. The air rings before it bursts.', 'blink', 'cast', time(QUICK_CAST, 1.1, 9, 16),
    [{ type: 'blink', distance: 9 }, nova(4.6, 1.3, 'shock', { delay: 0.95 })], 'cast_shock', HEAVY),
  guard('w_quar_mirror', 'Mirrored', 'Every facet turns outward. Crack one before they all speak at once.'),
  ability('w_quar_burst', 'Shatterstorm', 'The mirror gives back everything it was shown.', 'shock', 'roar', time(1.4, 1.4, 5, 9),
    [nova(7.5, 1.6, 'shock'), bolts('proj:shock', 9, 0.5, 'shock', { count: 14, spread: deg(335), lifetime: 2.6 })], 'thunder', HEAVY),
];
