import type { StatMod } from '../../stats/types';
import { describeMods } from '../describe';
import type { SkillNodeDef } from '../types';

/**
 * Skill trees. Every class has three branches laid out on the same grid, plus its ultimate:
 *
 *   row 0   [col 0] [col 1]     the branch roots, open from the start
 *   row 1   [col 0] [col 1]     each continues the node above it
 *   row 2   [col 0]             the branch's late node
 *   row 3   [col 0]             the capstone: level 20, needs the row 2 node and the row 1 col 1 node
 *
 * The branch that holds the class's starter active has one ability node and four passives; the other
 * two have two ability nodes and three passives. Every rank of every node costs one skill point.
 */

/** Branch name of the single ultimate node of each class. */
export const ULTIMATE_BRANCH = 'Ultimate';
export const CAPSTONE_LEVEL = 20;
export const ULTIMATE_LEVEL = 10;

/**
 * Perks that skills can grant. Progression applies them itself whenever the player (or a pet of
 * theirs) is credited with a kill; `perk(player, key)` returns the summed value.
 */
export const PERKS = {
  /** Fraction of max health restored per kill. */
  killHeal: 'kill_heal',
  /** Fraction of max mana restored per kill. */
  killMana: 'kill_mana',
  /** Stamina points restored per kill. */
  killStamina: 'kill_stamina',
} as const;

interface Gate {
  requires?: string[];
  level?: number;
}

interface Slot {
  branch: string;
  row: number;
  col: number;
}

const gated = (node: SkillNodeDef, gate: Gate): SkillNodeDef => {
  if (gate.requires) node.requires = gate.requires;
  if (gate.level) node.requiresLevel = gate.level;
  return node;
};

function passive(
  key: string, name: string, icon: string, at: Slot, maxRank: number, flavour: string, mods: StatMod[], gate: Gate = {},
): SkillNodeDef {
  return gated({
    key, name, icon, ...at, maxRank,
    description: `${flavour} Per rank: ${describeMods(mods)}. At rank ${maxRank}: ${describeMods(mods, maxRank)}.`,
    effect: { type: 'stat', mods },
  }, gate);
}

function unlock(key: string, name: string, icon: string, at: Slot, ability: string, description: string, gate: Gate = {}): SkillNodeDef {
  return gated({ key, name, icon, ...at, maxRank: 1, description, effect: { type: 'ability', ability } }, gate);
}

function capstone(
  key: string, name: string, icon: string, branch: string, flavour: string, mods: StatMod[], requires: string[],
  perk?: { perk: string; value: number; text: string },
): SkillNodeDef {
  const node: SkillNodeDef = {
    key, name, icon, branch, row: 3, col: 0, maxRank: 1,
    description: `${flavour} ${describeMods(mods)}.${perk ? ` ${perk.text}` : ''}`,
    requires, requiresLevel: CAPSTONE_LEVEL,
    effect: { type: 'stat', mods },
  };
  if (perk) node.extraEffects = [{ type: 'perk', perk: perk.perk, value: perk.value }];
  return node;
}

function ultimate(key: string, name: string, ability: string, description: string): SkillNodeDef {
  return {
    key, name, icon: 'star', branch: ULTIMATE_BRANCH, row: 0, col: 0, maxRank: 1, description,
    requiresLevel: ULTIMATE_LEVEL, effect: { type: 'ability', ability },
  };
}

const at = (branch: string, row: number, col: number): Slot => ({ branch, row, col });

export const VANGUARD_TREE: SkillNodeDef[] = [
  passive('van_ironhide', 'Ironhide', 'chest', at('Bulwark', 0, 0), 5,
    'Plate worn so long it has become a second skin.', [{ stat: 'armor', pct: 0.04 }, { stat: 'maxHp', pct: 0.02 }]),
  passive('van_shield_drill', 'Shield Drill', 'shield', at('Bulwark', 0, 1), 5,
    'Ten thousand raised guards make the next one effortless.', [{ stat: 'blockPower', add: 0.03 }]),
  unlock('van_bastion', 'Bastion', 'tower', at('Bulwark', 1, 0), 'vanguard_bastion',
    'Learn Bastion: plant your feet and become fortified for 8 seconds.', { requires: ['van_ironhide'], level: 4 }),
  passive('van_barbed_plate', 'Barbed Plate', 'guard', at('Bulwark', 1, 1), 3,
    'Whatever strikes you pays for it in blood.', [{ stat: 'thorns', add: 0.05 }], { requires: ['van_shield_drill'] }),
  passive('van_unbowed', 'Unbowed', 'heart', at('Bulwark', 2, 0), 4,
    'You have been knocked down before. It did not take.', [{ stat: 'maxHp', pct: 0.03 }, { stat: 'hpRegen', add: 0.5 }],
    { requires: ['van_bastion'], level: 12 }),
  capstone('van_living_rampart', 'Living Rampart', 'pillar', 'Bulwark',
    'The line holds wherever you stand.', [{ stat: 'maxHp', pct: 0.12 }, { stat: 'armor', pct: 0.15 }, { stat: 'blockPower', add: 0.05 }],
    ['van_unbowed', 'van_barbed_plate']),

  unlock('van_cleave', 'Cleave', 'axe', at('Reaver', 0, 0), 'vanguard_cleave',
    'Learn Cleave: a heavy 180 degree swing that leaves everything it hits bleeding.', { level: 2 }),
  passive('van_whetted_edge', 'Whetted Edge', 'sword', at('Reaver', 0, 1), 5,
    'A blade kept keen enough to part a falling leaf.', [{ stat: 'physicalPower', add: 0.03 }]),
  passive('van_bloodletter', 'Bloodletter', 'bleed', at('Reaver', 1, 0), 5,
    'Your wounds do not close on their own.', [{ stat: 'dotPower', add: 0.06 }], { requires: ['van_cleave'] }),
  passive('van_heavy_hands', 'Heavy Hands', 'mace', at('Reaver', 1, 1), 4,
    'Every swing lands like a dropped anvil.', [{ stat: 'poisePower', add: 0.08 }, { stat: 'critDamage', add: 0.05 }],
    { requires: ['van_whetted_edge'] }),
  unlock('van_leap', 'Leap', 'leap', at('Reaver', 2, 0), 'vanguard_leap',
    'Learn Leap: jump up to 10 blocks to the aimed spot and slam the ground where you land.', { requires: ['van_bloodletter'], level: 8 }),
  capstone('van_red_harvest', 'Red Harvest', 'skull', 'Reaver',
    'The fight feeds you.', [{ stat: 'lifesteal', add: 0.04 }, { stat: 'critChance', add: 0.05 }],
    ['van_leap', 'van_heavy_hands'], { perk: PERKS.killHeal, value: 0.06, text: 'Each kill restores 6% of your max health.' }),

  unlock('van_warcry', 'Warcry', 'roar', at('Banner', 0, 0), 'vanguard_warcry',
    'Learn Warcry: a roar that empowers nearby allies and weakens nearby enemies.', { level: 3 }),
  passive('van_marching_order', 'Marching Order', 'flag', at('Banner', 0, 1), 5,
    'Full kit, long days, no complaints.', [{ stat: 'maxStamina', pct: 0.04 }, { stat: 'staminaRegen', pct: 0.04 }]),
  passive('van_standard_bearer', 'Standard Bearer', 'heal', at('Banner', 1, 0), 5,
    'Those who can see your colours fight on.', [{ stat: 'healPower', add: 0.06 }], { requires: ['van_warcry'] }),
  passive('van_long_road', 'Long Road', 'feet', at('Banner', 1, 1), 4,
    'The road taught you to mend while walking.', [{ stat: 'moveSpeed', pct: 0.02 }, { stat: 'hpRegen', add: 0.5 }],
    { requires: ['van_marching_order'] }),
  unlock('van_rally', 'Rally', 'heart', at('Banner', 2, 0), 'vanguard_rally',
    'Learn Rally: you and nearby allies regenerate health for a short time.', { requires: ['van_standard_bearer'], level: 10 }),
  capstone('van_unbroken_line', 'Unbroken Line', 'crown', 'Banner',
    'No one falls while the banner stands.', [{ stat: 'haste', add: 0.08 }, { stat: 'healPower', add: 0.15 }, { stat: 'resist', pct: 0.2 }],
    ['van_rally', 'van_long_road']),

  ultimate('van_earthsplitter', 'Earthsplitter', 'vanguard_earthsplitter',
    'Learn Earthsplitter: tear open a 14-block line of erupting ground that deals heavy damage and throws enemies into the air.'),
];

export const WAYFARER_TREE: SkillNodeDef[] = [
  passive('way_steady_hand', 'Steady Hand', 'bow', at('Marksman', 0, 0), 5,
    'Breathe out, then loose.', [{ stat: 'physicalPower', add: 0.03 }]),
  passive('way_keen_eye', 'Keen Eye', 'compass', at('Marksman', 0, 1), 5,
    'You see the gap in the armour before the armour moves.', [{ stat: 'critChance', add: 0.02 }]),
  unlock('way_piercer', 'Piercer', 'arrow', at('Marksman', 1, 0), 'wayfarer_piercer',
    'Learn Piercer: a long, fast shot that passes through everything in its path and crits often.', { requires: ['way_steady_hand'], level: 4 }),
  passive('way_killing_angle', 'Killing Angle', 'crossbow', at('Marksman', 1, 1), 4,
    'A good shot wounds. The right shot ends it.', [{ stat: 'critDamage', add: 0.08 }], { requires: ['way_keen_eye'] }),
  passive('way_quick_nock', 'Quick Nock', 'speed', at('Marksman', 2, 0), 3,
    'The next arrow is on the string before the last one lands.', [{ stat: 'haste', add: 0.04 }], { requires: ['way_piercer'], level: 12 }),
  capstone('way_long_reckoning', 'Long Reckoning', 'crown', 'Marksman',
    'Distance is only a number you have already solved.', [{ stat: 'power', pct: 0.1 }, { stat: 'critChance', add: 0.05 }, { stat: 'critDamage', add: 0.2 }],
    ['way_quick_nock', 'way_killing_angle']),

  unlock('way_snare', 'Snare', 'trap', at('Trapper', 0, 0), 'wayfarer_snare',
    'Learn Snare: throw a trap that roots enemies within 3 blocks for 2.5 seconds.', { level: 2 }),
  passive('way_fieldcraft', 'Fieldcraft', 'sickle', at('Trapper', 0, 1), 5,
    'The land gives more to those who know where to look.', [{ stat: 'gatherSpeed', pct: 0.05 }, { stat: 'luck', add: 0.02 }]),
  passive('way_barbed_thorns', 'Barbed Thorns', 'nature', at('Trapper', 1, 0), 5,
    'You have learned which plants bite back.', [{ stat: 'naturePower', add: 0.05 }], { requires: ['way_snare'] }),
  passive('way_festering_wounds', 'Festering Wounds', 'poison', at('Trapper', 1, 1), 4,
    'A cut from your kit never heals clean.', [{ stat: 'dotPower', add: 0.07 }], { requires: ['way_fieldcraft'] }),
  unlock('way_bramble', 'Bramble', 'herb', at('Trapper', 2, 0), 'wayfarer_bramble',
    'Learn Bramble: grow a thorn field for 6 seconds that deals nature damage over time and slows.', { requires: ['way_barbed_thorns'], level: 8 }),
  capstone('way_killing_ground', 'Killing Ground', 'skull', 'Trapper',
    'You chose where this fight would happen long before it began.', [{ stat: 'naturePower', add: 0.15 }, { stat: 'dotPower', add: 0.15 }],
    ['way_bramble', 'way_festering_wounds'], { perk: PERKS.killStamina, value: 25, text: 'Each kill restores 25 stamina.' }),

  unlock('way_mark', 'Mark', 'alert', at('Beastbond', 0, 0), 'wayfarer_mark',
    'Learn Mark: single out a target so it takes 20% more damage for 10 seconds.', { level: 3 }),
  passive('way_kindred_voice', 'Kindred Voice', 'paw', at('Beastbond', 0, 1), 5,
    'Wild things stop to listen when you speak.', [{ stat: 'tamePower', add: 0.06 }]),
  passive('way_fleetfoot', 'Fleetfoot', 'feet', at('Beastbond', 1, 0), 5,
    'You run with the herd, not behind it.', [{ stat: 'moveSpeed', pct: 0.015 }, { stat: 'staminaRegen', pct: 0.04 }], { requires: ['way_mark'] }),
  passive('way_pack_hardiness', 'Pack Hardiness', 'leather', at('Beastbond', 1, 1), 4,
    'Nights in the open have toughened you.', [{ stat: 'maxHp', pct: 0.03 }, { stat: 'hpRegen', add: 0.4 }], { requires: ['way_kindred_voice'] }),
  unlock('way_tumble', 'Tumble', 'leap', at('Beastbond', 2, 0), 'wayfarer_tumble',
    'Learn Tumble: backflip out of danger, untouchable in the air, leaving slowing caltrops behind.', { requires: ['way_fleetfoot'], level: 10 }),
  capstone('way_wild_heart', 'Wild Heart', 'feather', 'Beastbond',
    'Somewhere along the way you stopped being a visitor here.',
    [{ stat: 'tamePower', add: 0.2 }, { stat: 'maxStamina', pct: 0.15 }, { stat: 'moveSpeed', pct: 0.04 }, { stat: 'jumpPower', pct: 0.08 }],
    ['way_tumble', 'way_pack_hardiness']),

  ultimate('way_stormfall', 'Stormfall', 'wayfarer_stormfall',
    'Learn Stormfall: call a 4 second rain of arrows over a 7-block radius at the aimed spot.'),
];

export const RUNEWEAVER_TREE: SkillNodeDef[] = [
  passive('run_kindling', 'Kindling', 'fire', at('Pyre', 0, 0), 5,
    'Everything burns if you ask it properly.', [{ stat: 'firePower', add: 0.04 }]),
  passive('run_deep_well', 'Deep Well', 'drop', at('Pyre', 0, 1), 5,
    'There is always a little more to draw on.', [{ stat: 'maxMp', pct: 0.05 }]),
  unlock('run_flamewall', 'Flamewall', 'pillar', at('Pyre', 1, 0), 'runeweaver_flamewall',
    'Learn Flamewall: raise an 8-block line of fire that burns for 5 seconds.', { requires: ['run_kindling'], level: 4 }),
  passive('run_smoulder', 'Smoulder', 'torch', at('Pyre', 1, 1), 4,
    'Your fires are slow to go out.', [{ stat: 'dotPower', add: 0.07 }], { requires: ['run_deep_well'] }),
  passive('run_white_heat', 'White Heat', 'sun', at('Pyre', 2, 0), 3,
    'Past red, past gold, to the colour that cuts.', [{ stat: 'critChance', add: 0.02 }, { stat: 'critDamage', add: 0.06 }],
    { requires: ['run_flamewall'], level: 12 }),
  capstone('run_heart_of_cinders', 'Heart of Cinders', 'crown', 'Pyre',
    'You carry the furnace with you.', [{ stat: 'firePower', add: 0.15 }, { stat: 'dotPower', add: 0.15 }, { stat: 'power', pct: 0.05 }],
    ['run_white_heat', 'run_smoulder']),

  unlock('run_frostnova', 'Frostnova', 'frost', at('Rime', 0, 0), 'runeweaver_frostnova',
    'Learn Frostnova: a burst of cold around you that chills. Three chill stacks freeze the target solid.', { level: 2 }),
  passive('run_cold_focus', 'Cold Focus', 'gem', at('Rime', 0, 1), 5,
    'A still mind makes sharper ice.', [{ stat: 'frostPower', add: 0.04 }]),
  passive('run_rimeward', 'Rimeward', 'shield', at('Rime', 1, 0), 5,
    'A skin of hoarfrost turns hostile magic aside.', [{ stat: 'resist', pct: 0.08 }], { requires: ['run_frostnova'] }),
  passive('run_still_water', 'Still Water', 'moon', at('Rime', 1, 1), 4,
    'Calm refills what fury spends.', [{ stat: 'mpRegen', pct: 0.08 }], { requires: ['run_cold_focus'] }),
  unlock('run_icelance', 'Icelance', 'spear', at('Rime', 2, 0), 'runeweaver_icelance',
    'Learn Icelance: a fast piercing lance that deals bonus damage to chilled or frozen enemies.', { requires: ['run_rimeward'], level: 8 }),
  capstone('run_winterbound', 'Winterbound', 'pillar', 'Rime',
    'The cold no longer asks your permission, and no longer needs it.', [{ stat: 'frostPower', add: 0.15 }, { stat: 'maxHp', pct: 0.1 }, { stat: 'resist', pct: 0.2 }],
    ['run_icelance', 'run_still_water']),

  unlock('run_chain', 'Chain Lightning', 'shock', at('Tempest', 0, 0), 'runeweaver_chain',
    'Learn Chain Lightning: a bolt that jumps to up to 4 targets and shocks each of them.', { level: 3 }),
  passive('run_gathering_static', 'Gathering Static', 'wand', at('Tempest', 0, 1), 5,
    'The air around you hums before you raise a hand.', [{ stat: 'shockPower', add: 0.04 }]),
  passive('run_quick_weave', 'Quick Weave', 'speed', at('Tempest', 1, 0), 5,
    'Fewer gestures, same result.', [{ stat: 'haste', add: 0.02 }], { requires: ['run_chain'] }),
  passive('run_conduit', 'Conduit', 'tome', at('Tempest', 1, 1), 4,
    'Power passes through you instead of pooling.', [{ stat: 'mpRegen', add: 0.6 }, { stat: 'maxMp', pct: 0.02 }], { requires: ['run_gathering_static'] }),
  unlock('run_surge', 'Surge', 'essence', at('Tempest', 2, 0), 'runeweaver_surge',
    'Learn Surge: 8 seconds of haste and rapid mana regeneration.', { requires: ['run_quick_weave'], level: 10 }),
  capstone('run_eye_of_the_gale', 'Eye of the Gale', 'blink', 'Tempest',
    'At the centre of the storm it is perfectly quiet.', [{ stat: 'shockPower', add: 0.15 }, { stat: 'haste', add: 0.06 }],
    ['run_surge', 'run_conduit'], { perk: PERKS.killMana, value: 0.08, text: 'Each kill restores 8% of your max mana.' }),

  ultimate('run_cataclysm', 'Cataclysm', 'runeweaver_cataclysm',
    'Learn Cataclysm: after 1.5 seconds a meteor strikes the aimed spot, devastating a huge area and leaving burning ground.'),
];

export const SHADE_TREE: SkillNodeDef[] = [
  passive('sha_find_the_gap', 'Find the Gap', 'dagger', at('Cutthroat', 0, 0), 5,
    'Everyone has a place the armour does not cover.', [{ stat: 'backstab', add: 0.05 }]),
  passive('sha_honed_edge', 'Honed Edge', 'sword', at('Cutthroat', 0, 1), 5,
    'Sharpened nightly, tested rarely, trusted always.', [{ stat: 'critChance', add: 0.02 }]),
  unlock('sha_flurry', 'Flurry', 'spin', at('Cutthroat', 1, 0), 'shade_flurry',
    'Learn Flurry: six rapid strikes in quick succession.', { requires: ['sha_find_the_gap'], level: 4 }),
  passive('sha_deep_cuts', 'Deep Cuts', 'bleed', at('Cutthroat', 1, 1), 4,
    'Shallow wounds are a courtesy you no longer extend.', [{ stat: 'dotPower', add: 0.06 }, { stat: 'critDamage', add: 0.05 }],
    { requires: ['sha_honed_edge'] }),
  passive('sha_relentless', 'Relentless', 'speed', at('Cutthroat', 2, 0), 3,
    'No pause between the first cut and the last.', [{ stat: 'haste', add: 0.04 }], { requires: ['sha_flurry'], level: 12 }),
  capstone('sha_last_word', 'Last Word', 'skull', 'Cutthroat',
    'They never hear the end of the sentence.', [{ stat: 'backstab', add: 0.2 }, { stat: 'critDamage', add: 0.25 }],
    ['sha_relentless', 'sha_deep_cuts'], { perk: PERKS.killStamina, value: 30, text: 'Each kill restores 30 stamina.' }),

  unlock('sha_vanish', 'Vanish', 'stealth', at('Veil', 0, 0), 'shade_vanish',
    'Learn Vanish: 5 seconds of stealth. Enemies lose you, and your next attack deals double damage and ends the stealth.', { level: 2 }),
  passive('sha_light_step', 'Light Step', 'feet', at('Veil', 0, 1), 5,
    'The floorboards never learn your weight.', [{ stat: 'moveSpeed', pct: 0.015 }, { stat: 'maxStamina', pct: 0.03 }]),
  passive('sha_duskcloak', 'Duskcloak', 'shadow', at('Veil', 1, 0), 5,
    'You wear the last light of evening.', [{ stat: 'shadowPower', add: 0.04 }], { requires: ['sha_vanish'] }),
  passive('sha_hard_to_pin', 'Hard to Pin', 'cloth', at('Veil', 1, 1), 4,
    'Blows that should land somehow only graze.', [{ stat: 'maxHp', pct: 0.025 }, { stat: 'staminaRegen', pct: 0.04 }],
    { requires: ['sha_light_step'] }),
  unlock('sha_smoke', 'Smoke', 'moon', at('Veil', 2, 0), 'shade_smoke',
    'Learn Smoke: burst a choking cloud that slows and weakens enemies within 4 blocks.', { requires: ['sha_duskcloak'], level: 8 }),
  capstone('sha_never_there', 'Never There', 'blink', 'Veil',
    'Witnesses agree on nothing except the result.', [{ stat: 'shadowPower', add: 0.15 }, { stat: 'moveSpeed', pct: 0.05 }, { stat: 'lifesteal', add: 0.03 }],
    ['sha_smoke', 'sha_hard_to_pin']),

  unlock('sha_envenom', 'Envenom', 'poison', at('Venom', 0, 0), 'shade_envenom',
    'Learn Envenom: for 10 seconds your basic hits apply poison.', { level: 3 }),
  passive('sha_bitter_draught', 'Bitter Draught', 'potion', at('Venom', 0, 1), 5,
    'A recipe refined on unwilling volunteers.', [{ stat: 'naturePower', add: 0.04 }]),
  passive('sha_slow_death', 'Slow Death', 'drop', at('Venom', 1, 0), 5,
    'Patience is its own kind of blade.', [{ stat: 'dotPower', add: 0.05 }], { requires: ['sha_envenom'] }),
  passive('sha_tolerance', 'Tolerance', 'herb', at('Venom', 1, 1), 4,
    'A little poison every morning keeps the rest away.', [{ stat: 'resist', pct: 0.06 }, { stat: 'hpRegen', add: 0.3 }],
    { requires: ['sha_bitter_draught'] }),
  unlock('sha_fan', 'Fan of Knives', 'thrust', at('Venom', 2, 0), 'shade_fan',
    'Learn Fan of Knives: throw a fan of five poisoned knives.', { requires: ['sha_slow_death'], level: 10 }),
  capstone('sha_black_bloom', 'Black Bloom', 'nature', 'Venom',
    'What you plant in them flowers quickly.', [{ stat: 'dotPower', add: 0.2 }, { stat: 'naturePower', add: 0.1 }],
    ['sha_fan', 'sha_tolerance'], { perk: PERKS.killHeal, value: 0.05, text: 'Each kill restores 5% of your max health.' }),

  ultimate('sha_bladestorm', 'Bladestorm', 'shade_bladestorm',
    'Learn Bladestorm: strike up to 8 enemies within 9 blocks one after another, untargetable throughout.'),
];
