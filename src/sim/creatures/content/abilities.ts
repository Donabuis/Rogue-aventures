import type { AbilityDef, AbilityEffect, DamageType, Scaling, StatusApply } from '../../combat/types';

/**
 * Abilities used by creatures (keys prefixed "c_"). They are ordinary AbilityDefs executed by combat.
 *
 * Reading rules for players: light attacks wind up for 0.35 to 0.5 s, heavy attacks for 0.8 s or more.
 * Damage is `base + power * (the creature's power stat)`; a standard bite is about one tenth of an
 * equal-level player's health.
 *
 * Tags tell the creature AI how to use an ability:
 *   melee    close-range attack, used when the target is inside `range`
 *   ranged   projectile, needs line of sight
 *   area     placed on the target's position or around the user
 *   charge   gap closer: only used from a distance, along a clear line
 *   buff     self-buff, used early in a fight and when wounded
 *   heal     used when wounded
 *   summon   calls allies, used once the fight has started
 *   heavy    long windup; the AI rests a little longer after it
 */

const dmg = (power: number, base = 2): Scaling => ({ base, power });
const deg = (d: number): number => (d * Math.PI) / 180;

interface Timing {
  windup: number;
  recovery: number;
  cooldown: number;
  range: number;
}

function ability(
  key: string, name: string, description: string, icon: string, anim: string, timing: Timing, tags: string[],
  effects: AbilityEffect[], sfx = 'creature_growl',
): AbilityDef {
  return { key, name, description, icon, kind: 'creature', anim, ...timing, effects, tags, sfx };
}

function strike(
  range: number, arcDeg: number, power: number, dtype: DamageType = 'physical',
  extra: { knockback?: number; poise?: number; statuses?: StatusApply[] } = {},
): AbilityEffect {
  return { type: 'melee', range, arc: deg(arcDeg), damage: dmg(power), dtype, ...extra };
}

function bolt(
  visual: string, speed: number, power: number, dtype: DamageType,
  extra: Partial<Extract<AbilityEffect, { type: 'projectile' }>> = {},
): AbilityEffect {
  return { type: 'projectile', visual, speed, damage: dmg(power), dtype, radius: 0.3, lifetime: 2.4, ...extra };
}

export const CREATURE_ABILITIES: AbilityDef[] = [
  // ---------------------------------------------------------------- light melee
  ability('c_bite', 'Bite', 'A quick snap of the jaws.', 'slash', 'bite',
    { windup: 0.4, recovery: 0.45, cooldown: 1.4, range: 1.9 }, ['melee'], [strike(1.9, 90, 1)]),
  ability('c_claw', 'Claw', 'A raking swipe.', 'slash', 'slash1',
    { windup: 0.38, recovery: 0.4, cooldown: 1.2, range: 2.1 }, ['melee'], [strike(2.1, 110, 0.9)]),
  ability('c_peck', 'Peck', 'A darting jab with the beak.', 'thrust', 'bite',
    { windup: 0.35, recovery: 0.35, cooldown: 1.1, range: 1.8 }, ['melee'], [strike(1.8, 70, 0.8)]),
  ability('c_nip', 'Nip', 'A small, hurried bite.', 'slash', 'bite',
    { windup: 0.35, recovery: 0.3, cooldown: 1, range: 1.6 }, ['melee'], [strike(1.6, 90, 0.7)]),
  ability('c_headbutt', 'Headbutt', 'Lowers its head and rams forward.', 'thrust', 'thrust',
    { windup: 0.45, recovery: 0.5, cooldown: 1.8, range: 2.1 }, ['melee'], [strike(2.1, 80, 1, 'physical', { knockback: 6, poise: 20 })]),
  ability('c_punch', 'Hammer Fist', 'A swinging blow from a heavy arm.', 'fists', 'slash1',
    { windup: 0.5, recovery: 0.55, cooldown: 1.7, range: 2.7 }, ['melee'], [strike(2.7, 100, 1.1, 'physical', { knockback: 4, poise: 25 })]),
  ability('c_scythe', 'Scythe Cut', 'A wide, fast cut with a bladed forelimb.', 'slash', 'slash1',
    { windup: 0.38, recovery: 0.35, cooldown: 1.3, range: 2.6 }, ['melee'], [strike(2.6, 130, 1.15)]),
  ability('c_sting', 'Sting', 'Jabs with a venomous stinger.', 'poison', 'thrust',
    { windup: 0.45, recovery: 0.5, cooldown: 2.2, range: 2.3 }, ['melee'],
    [strike(2.3, 60, 0.9, 'physical', { statuses: [{ key: 'poison', chance: 0.7, duration: 5 }] })]),
  ability('c_venom_bite', 'Venom Bite', 'Fangs that leave poison in the wound.', 'poison', 'bite',
    { windup: 0.45, recovery: 0.5, cooldown: 3, range: 2 }, ['melee'],
    [strike(2, 80, 0.9, 'nature', { statuses: [{ key: 'poison', duration: 6 }] })]),
  ability('c_rend', 'Rend', 'Tears at the target and leaves it bleeding.', 'bleed', 'slash1',
    { windup: 0.5, recovery: 0.5, cooldown: 4, range: 2.2 }, ['melee'],
    [strike(2.2, 100, 1.1, 'physical', { statuses: [{ key: 'bleed', duration: 6 }] })]),
  ability('c_ember_bite', 'Ember Bite', 'A searing bite that can set the target alight.', 'fire', 'bite',
    { windup: 0.42, recovery: 0.45, cooldown: 1.6, range: 1.9 }, ['melee'],
    [strike(1.9, 90, 1, 'fire', { statuses: [{ key: 'burn', chance: 0.5, duration: 4 }] })]),
  ability('c_shock_bite', 'Jolting Bite', 'A bite that discharges on contact.', 'shock', 'bite',
    { windup: 0.42, recovery: 0.45, cooldown: 1.8, range: 1.9 }, ['melee'],
    [strike(1.9, 90, 0.95, 'shock', { statuses: [{ key: 'shock', chance: 0.6, duration: 4 }] })]),
  ability('c_frost_touch', 'Rime Touch', 'A numbing brush of cold.', 'frost', 'slash1',
    { windup: 0.42, recovery: 0.45, cooldown: 1.7, range: 2 }, ['melee'],
    [strike(2, 100, 0.9, 'frost', { statuses: [{ key: 'chill', duration: 4 }] })]),
  ability('c_vine_lash', 'Vine Lash', 'Whips a thorned tendril out in front.', 'nature', 'slash1',
    { windup: 0.5, recovery: 0.5, cooldown: 1.9, range: 3.3 }, ['melee'],
    [strike(3.3, 70, 1, 'nature', { statuses: [{ key: 'slow', chance: 0.4, duration: 2.5 }] })]),
  ability('c_constrict', 'Constrict', 'Coils around the target and holds it in place.', 'trap', 'bite',
    { windup: 0.6, recovery: 0.6, cooldown: 9, range: 2.6 }, ['melee'],
    [strike(2.6, 80, 1.1, 'physical', { statuses: [{ key: 'root', duration: 2 }] })]),

  // ---------------------------------------------------------------- heavy melee and area
  ability('c_crush', 'Crushing Blow', 'Raises both arms and brings them down hard.', 'mace', 'slam',
    { windup: 1, recovery: 0.9, cooldown: 6, range: 3 }, ['melee', 'heavy'],
    [strike(3, 80, 2, 'physical', { knockback: 9, poise: 60 })], 'swing_heavy'),
  ability('c_slam', 'Ground Slam', 'Slams the ground, throwing back everything nearby.', 'stun', 'slam',
    { windup: 0.9, recovery: 0.9, cooldown: 7, range: 3.2 }, ['melee', 'area', 'heavy'],
    [{ type: 'aoe', at: 'self', radius: 3.6, damage: dmg(1.6), knockback: 7 }], 'swing_heavy'),
  ability('c_stomp', 'Stomp', 'A stamping blow that can daze those too close.', 'stun', 'slam',
    { windup: 0.8, recovery: 0.7, cooldown: 8, range: 2.6 }, ['melee', 'area', 'heavy'],
    [{ type: 'aoe', at: 'self', radius: 3, damage: dmg(1.2), statuses: [{ key: 'stun', chance: 0.5, duration: 0.8 }] }], 'swing_heavy'),
  ability('c_tail_sweep', 'Tail Sweep', 'Spins and sweeps its tail around itself.', 'spin', 'spin',
    { windup: 0.85, recovery: 0.8, cooldown: 7, range: 3.6 }, ['melee', 'area', 'heavy'],
    [strike(4.2, 300, 1.4, 'physical', { knockback: 8, poise: 40 })], 'swing_heavy'),
  ability('c_ground_pound', 'Earthshaker', 'Pounds the ground so that it bursts under the target.', 'stone', 'slam',
    { windup: 1, recovery: 0.9, cooldown: 9, range: 11 }, ['area', 'heavy'],
    [{ type: 'aoe', at: 'target', range: 11, radius: 3.5, delay: 0.9, damage: dmg(1.7), knockback: 6 }], 'swing_heavy'),
  ability('c_root_slam', 'Rootburst', 'Roots erupt under the target and hold it fast.', 'nature', 'slam',
    { windup: 0.9, recovery: 0.8, cooldown: 10, range: 12 }, ['area', 'heavy'],
    [{ type: 'aoe', at: 'target', range: 12, radius: 3, delay: 0.8, damage: dmg(1.3), dtype: 'nature', statuses: [{ key: 'root', duration: 1.5 }] }], 'cast_nature'),
  ability('c_chill_nova', 'Chill Nova', 'A ring of freezing air bursts outward.', 'frost', 'cast',
    { windup: 0.8, recovery: 0.7, cooldown: 8, range: 3.4 }, ['melee', 'area', 'heavy'],
    [{ type: 'aoe', at: 'self', radius: 4, damage: dmg(1), dtype: 'frost', statuses: [{ key: 'chill', duration: 5 }] }], 'cast_frost'),
  ability('c_wing_gust', 'Wing Gust', 'Beats its wings and blasts everything away.', 'feather', 'roar',
    { windup: 0.8, recovery: 0.6, cooldown: 11, range: 4.5 }, ['melee', 'area', 'heavy'],
    [{ type: 'aoe', at: 'self', radius: 5.5, damage: dmg(0.7), knockback: 13 }], 'boss_roar'),

  // ---------------------------------------------------------------- charges and leaps
  ability('c_charge', 'Charge', 'Paws the ground, then barrels forward in a straight line.', 'speed', 'thrust',
    { windup: 0.8, recovery: 0.9, cooldown: 7, range: 12 }, ['charge', 'heavy'],
    [{ type: 'dash', distance: 11, duration: 0.55, damage: dmg(1.5), width: 1.7 }]),
  ability('c_pounce', 'Pounce', 'Springs onto the target.', 'leap', 'bite',
    { windup: 0.5, recovery: 0.5, cooldown: 6, range: 8 }, ['charge'],
    [{ type: 'leap', distance: 7, height: 2.2, landing: { radius: 2.2, damage: dmg(1.3) } }]),
  ability('c_swoop', 'Swoop', 'Dives at the target, talons first.', 'feather', 'bite',
    { windup: 0.5, recovery: 0.5, cooldown: 5, range: 9 }, ['charge'],
    [{ type: 'dash', distance: 8, duration: 0.45, damage: dmg(1.2), width: 1.4 }]),
  ability('c_torpedo', 'Torpedo Rush', 'Coils, then shoots through the water like a spear.', 'speed', 'thrust',
    { windup: 0.8, recovery: 0.8, cooldown: 7, range: 11 }, ['charge', 'heavy'],
    [{ type: 'dash', distance: 10, duration: 0.5, damage: dmg(1.5), width: 1.8 }]),
  ability('c_belly_slam', 'Belly Slam', 'Leaps high and comes down on the target with its full weight.', 'leap', 'slam',
    { windup: 0.9, recovery: 1, cooldown: 10, range: 10 }, ['charge', 'area', 'heavy'],
    [{ type: 'leap', distance: 9, height: 4, landing: { radius: 4, damage: dmg(1.8), knockback: 8 } }], 'swing_heavy'),

  // ---------------------------------------------------------------- spits, bolts and volleys
  ability('c_spit', 'Venom Spit', 'Spits a glob of poison.', 'poison', 'shoot',
    { windup: 0.5, recovery: 0.5, cooldown: 2.6, range: 13 }, ['ranged'],
    [bolt('proj:nature', 16, 0.9, 'nature', { gravity: 4, statuses: [{ key: 'poison', chance: 0.6, duration: 5 }] })]),
  ability('c_web_spit', 'Web Spit', 'Spits sticky silk that slows the target.', 'trap', 'shoot',
    { windup: 0.5, recovery: 0.5, cooldown: 6, range: 11 }, ['ranged'],
    [bolt('proj:orb', 15, 0.4, 'physical', { statuses: [{ key: 'slow', duration: 3 }] })]),
  ability('c_ember_bolt', 'Ember Bolt', 'Hurls a mote of fire.', 'fire', 'cast',
    { windup: 0.5, recovery: 0.5, cooldown: 2.2, range: 15 }, ['ranged'],
    [bolt('proj:fire', 18, 1, 'fire', { statuses: [{ key: 'burn', chance: 0.4, duration: 4 }] })], 'cast_fire'),
  ability('c_frost_bolt', 'Frost Bolt', 'Hurls a shard of ice that chills.', 'frost', 'cast',
    { windup: 0.5, recovery: 0.5, cooldown: 2.4, range: 15 }, ['ranged'],
    [bolt('proj:frost', 17, 0.95, 'frost', { statuses: [{ key: 'chill', duration: 4 }] })], 'cast_frost'),
  ability('c_spark_bolt', 'Spark Bolt', 'Looses a crackling spark.', 'shock', 'cast',
    { windup: 0.45, recovery: 0.45, cooldown: 2, range: 16 }, ['ranged'],
    [bolt('proj:shock', 22, 0.9, 'shock', { statuses: [{ key: 'shock', chance: 0.4, duration: 4 }] })], 'cast_shock'),
  ability('c_shadow_bolt', 'Gloom Bolt', 'A slow bolt of shadow that bends towards its target.', 'shadow', 'cast',
    { windup: 0.5, recovery: 0.5, cooldown: 2.6, range: 15 }, ['ranged'],
    [bolt('proj:shadow', 13, 1.05, 'shadow', { homing: 1.2, lifetime: 3 })], 'cast_shadow'),
  ability('c_thorn_volley', 'Thorn Volley', 'Sprays a fan of thorns.', 'nature', 'shoot',
    { windup: 0.8, recovery: 0.6, cooldown: 7, range: 14 }, ['ranged', 'heavy'],
    [bolt('proj:nature', 19, 0.6, 'nature', { count: 5, spread: 0.5 })], 'cast_nature'),
  ability('c_venom_volley', 'Venom Volley', 'Spits three globs of poison at once.', 'poison', 'shoot',
    { windup: 0.8, recovery: 0.6, cooldown: 8, range: 14 }, ['ranged', 'heavy'],
    [bolt('proj:nature', 17, 0.7, 'nature', { count: 3, spread: 0.3, gravity: 4, statuses: [{ key: 'poison', duration: 5 }] })]),
  ability('c_spark_volley', 'Arc Volley', 'Throws a spread of sparks.', 'shock', 'cast',
    { windup: 0.8, recovery: 0.6, cooldown: 8, range: 16 }, ['ranged', 'heavy'],
    [bolt('proj:shock', 21, 0.65, 'shock', { count: 4, spread: 0.45, statuses: [{ key: 'shock', chance: 0.5, duration: 4 }] })], 'cast_shock'),
  ability('c_boulder_toss', 'Boulder Toss', 'Tears a rock from the ground and lobs it.', 'stone', 'cast',
    { windup: 0.9, recovery: 0.8, cooldown: 6, range: 16 }, ['ranged', 'heavy'],
    [bolt('proj:orb', 16, 0.6, 'physical', { gravity: 10, radius: 0.5, knockback: 5, explode: { radius: 2.6, damage: dmg(1.1) } })], 'swing_heavy'),

  // ---------------------------------------------------------------- breath and placed areas
  ability('c_flame_breath', 'Flame Breath', 'Rears back and breathes a cone of fire.', 'fire', 'roar',
    { windup: 1, recovery: 0.8, cooldown: 9, range: 6.5 }, ['melee', 'area', 'heavy'],
    [strike(7, 60, 1.5, 'fire', { statuses: [{ key: 'burn', duration: 5 }] })], 'cast_fire'),
  ability('c_frost_breath', 'Frost Breath', 'Exhales a cone of killing cold.', 'frost', 'roar',
    { windup: 0.9, recovery: 0.8, cooldown: 9, range: 6 }, ['melee', 'area', 'heavy'],
    [strike(6.5, 70, 1.3, 'frost', { statuses: [{ key: 'chill', duration: 5, stacks: 2 }] })], 'cast_frost'),
  ability('c_spore_cloud', 'Spore Cloud', 'Puffs a cloud of choking spores onto the target.', 'poison', 'cast',
    { windup: 0.7, recovery: 0.6, cooldown: 5, range: 11 }, ['area'],
    [{ type: 'aoe', at: 'target', range: 11, radius: 3.2, delay: 0.7, damage: dmg(0.9), dtype: 'nature', statuses: [{ key: 'poison', duration: 5 }] }], 'cast_nature'),
  ability('c_static_field', 'Static Field', 'Charges the air over the target until it snaps.', 'shock', 'cast',
    { windup: 0.8, recovery: 0.7, cooldown: 8, range: 13 }, ['area', 'heavy'],
    [{ type: 'aoe', at: 'target', range: 13, radius: 4, delay: 1, damage: dmg(1.6), dtype: 'shock', statuses: [{ key: 'shock', duration: 5 }] }], 'cast_shock'),
  ability('c_fire_rain', 'Cinder Rain', 'Calls down a rain of burning cinders.', 'fire', 'roar',
    { windup: 0.9, recovery: 0.8, cooldown: 12, range: 14 }, ['area', 'heavy'],
    [{ type: 'aoe', at: 'target', range: 14, radius: 5, delay: 1.2, damage: dmg(1.8), dtype: 'fire', statuses: [{ key: 'burn', duration: 5 }] }], 'cast_fire'),
  ability('c_gloom_burst', 'Gloom Burst', 'Shadow wells up beneath the target and bursts.', 'shadow', 'cast',
    { windup: 0.7, recovery: 0.6, cooldown: 6, range: 12 }, ['area'],
    [{ type: 'aoe', at: 'target', range: 12, radius: 3, delay: 0.8, damage: dmg(1.2), dtype: 'shadow', statuses: [{ key: 'weakened', chance: 0.5, duration: 5 }] }], 'cast_shadow'),

  // ---------------------------------------------------------------- buffs, mending and summons
  ability('c_enrage', 'Enrage', 'Works itself into a fury.', 'roar', 'roar',
    { windup: 0.7, recovery: 0.4, cooldown: 25, range: 14 }, ['buff'],
    [{ type: 'status', target: 'self', status: 'enraged', duration: 10 }], 'boss_roar'),
  ability('c_harden', 'Harden', 'Braces and hardens its hide.', 'shield', 'roar',
    { windup: 0.5, recovery: 0.4, cooldown: 18, range: 14 }, ['buff'],
    [{ type: 'status', target: 'self', status: 'fortified', duration: 6 }]),
  ability('c_mend', 'Mend', 'Draws on the land to close its wounds.', 'heal', 'cast',
    { windup: 0.9, recovery: 0.6, cooldown: 20, range: 14 }, ['heal'],
    [{ type: 'heal', target: 'self', amount: { base: 10, power: 4 } }], 'heal'),
  ability('c_howl', 'Pack Howl', 'Howls, and the pack answers.', 'roar', 'roar',
    { windup: 1, recovery: 0.6, cooldown: 40, range: 16 }, ['summon'],
    [{ type: 'summon', creature: 'needlestalker', count: 2, duration: 40 }], 'boss_roar'),
  ability('c_call_saplings', 'Wake the Grove', 'Stirs the undergrowth into life.', 'nature', 'roar',
    { windup: 1, recovery: 0.6, cooldown: 40, range: 16 }, ['summon'],
    [{ type: 'summon', creature: 'saplurk', count: 2, duration: 40 }], 'boss_roar'),
  ability('c_call_croakers', 'Brood Call', 'A booming croak that brings its brood hopping.', 'roar', 'roar',
    { windup: 1, recovery: 0.6, cooldown: 40, range: 16 }, ['summon'],
    [{ type: 'summon', creature: 'mirecroak', count: 3, duration: 40 }], 'boss_roar'),
  ability('c_call_blightcaps', 'Spawn Blight', 'Sheds spores that sprout where they land.', 'poison', 'roar',
    { windup: 1, recovery: 0.6, cooldown: 40, range: 16 }, ['summon'],
    [{ type: 'summon', creature: 'blightcap', count: 2, duration: 40 }], 'boss_roar'),
  ability('c_call_cinders', 'Kindle', 'Sparks leap from its hide and take on a life of their own.', 'fire', 'roar',
    { windup: 1, recovery: 0.6, cooldown: 40, range: 16 }, ['summon'],
    [{ type: 'summon', creature: 'cinderling', count: 2, duration: 40 }], 'boss_roar'),
];
