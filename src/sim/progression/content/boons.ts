import type { BoonDef } from '../types';
import { describeMods } from '../describe';
import type { StatMod } from '../../stats/types';

const boon = (key: string, name: string, icon: string, maxStacks: number, flavour: string, mods: StatMod[]): BoonDef => ({
  key, name, icon, mods, maxStacks,
  description: `${flavour} ${describeMods(mods)}${maxStacks > 1 ? ` (stacks up to ${maxStacks} times)` : ''}.`,
});

/**
 * Permanent boons, handed out for liberating lands (embers, rekindled from a land's hearth) and for
 * beating Wardens (beacons, lit where the Warden fell). Each is a small bonus that works everywhere
 * and can be earned several times; the modifiers scale with the number held.
 */
export const BOONS: BoonDef[] = [
  boon('ember_hearthglow', 'Hearthglow Ember', 'heart', 10, 'A coal from a freed hearth, warm against the ribs.', [{ stat: 'maxHp', add: 25 }]),
  boon('ember_forgeheart', 'Forgeheart Ember', 'hammer', 10, 'It beats like a smith at work.', [{ stat: 'power', pct: 0.02 }]),
  boon('ember_longbreath', 'Longbreath Ember', 'speed', 8, 'Breathe in, and keep breathing in.', [{ stat: 'maxStamina', add: 8 }]),
  boon('ember_cragfinger', 'Cragfinger Ember', 'pillar', 5, 'Stone remembers the warmth of your hands.', [{ stat: 'climbSpeed', pct: 0.08 }]),
  boon('ember_updraft', 'Updraft Ember', 'feather', 5, 'Warm air gathers under your wings.', [{ stat: 'glideSpeed', pct: 0.06 }]),
  boon('ember_tidewarm', 'Tidewarm Ember', 'drop', 5, 'It glows on, even under water.', [{ stat: 'swimSpeed', pct: 0.1 }]),
  boon('ember_springheel', 'Springheel Ember', 'leap', 4, 'The ground gives you a little extra push.', [{ stat: 'jumpPower', pct: 0.04 }]),
  boon('ember_luckspark', 'Luckspark Ember', 'dice', 6, 'Sparks that always fall your way.', [{ stat: 'luck', add: 0.04 }]),
  boon('ember_wildcall', 'Wildcall Ember', 'paw', 5, 'Animals draw near to its light.', [{ stat: 'tamePower', add: 0.06 }]),
  boon('ember_deepdelve', 'Deepdelve Ember', 'pickaxe', 6, 'It lights the seam before you strike it.', [{ stat: 'gatherSpeed', pct: 0.06 }]),
  boon('beacon_lessons', 'Beacon of Lessons', 'book', 6, 'What the Warden knew, the beacon keeps.', [{ stat: 'xpGain', add: 0.04 }]),
  boon('beacon_wayfinder', 'Beacon of the Wayfinder', 'compass', 5, 'Every road bends a little towards you.', [{ stat: 'moveSpeed', pct: 0.015 }]),
  boon('beacon_standing_stone', 'Beacon of Standing Stone', 'shield', 8, 'Lit on ground that would not yield.', [{ stat: 'armor', add: 6 }, { stat: 'resist', add: 6 }]),
  boon('beacon_clear_water', 'Beacon of Clear Water', 'essence', 8, 'Its light runs like a spring.', [{ stat: 'maxMp', add: 12 }, { stat: 'mpRegen', add: 0.3 }]),
  boon('beacon_mending', 'Beacon of Mending', 'heal', 6, 'Wounds close faster where it can be seen.', [{ stat: 'hpRegen', add: 0.5 }, { stat: 'healPower', add: 0.03 }]),
  boon('beacon_coinlight', 'Beacon of Coinlight', 'coin', 6, 'Gold glints further in its glow.', [{ stat: 'goldFind', add: 0.05 }]),
  boon('beacon_keen_edge', 'Beacon of the Keen Edge', 'sword', 5, 'It shows you where to strike.', [{ stat: 'critChance', add: 0.01 }, { stat: 'critDamage', add: 0.04 }]),
  boon('beacon_second_wind', 'Beacon of Second Wind', 'sun', 6, 'Rest comes quickly within its reach.', [{ stat: 'staminaRegen', pct: 0.05 }]),
  boon('beacon_wardenfall', 'Beacon of Wardenfall', 'crown', 12, 'Raised over a fallen Warden, visible from every land.', [{ stat: 'power', pct: 0.015 }, { stat: 'maxHp', pct: 0.015 }]),
  boon('ember_first_flame', 'Ember of the First Flame', 'fire', 1, 'The coal you carried out of your first freed land.', [{ stat: 'maxHp', add: 30 }, { stat: 'maxStamina', add: 10 }, { stat: 'xpGain', add: 0.05 }]),
];
