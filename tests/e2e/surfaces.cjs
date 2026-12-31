/**
 * Block surfaces, props and water: screenshots of fixed views at 1280x720, plus triangle and draw-call totals.
 * Run after `npm run build`.
 * Usage: node tests/e2e/surfaces.cjs [tag] [view ...]     tag defaults to "after"; with no views it takes them all.
 * Views: plaza, smithy, cliff, forest, shore-low, shore-high, night, props, props-night, materials.
 * Screenshots go to tests/e2e/out/surfaces-<tag>-<view>.png.
 */
const { launch } = require('./harness.cjs');

const HALF_PI = Math.PI / 2;

/** Block ids by key (see src/content/blocks.ts; ids never change). */
const IDS = {
  bedrock: 1, stone: 2, dirt: 3, grass: 4, sand: 5, gravel: 6, clay: 7, snow: 8, ice: 9, water: 10, lava: 11, sandstone: 12,
  red_sand: 13, mud: 14, ash: 15, basalt: 16, obsidian: 17, mossy_stone: 18, limestone: 19, slate: 20, dry_grass: 21,
  lush_grass: 22, frost_grass: 23, sporeturf: 24, shardstone: 25, packed_snow: 26, bog_grass: 27, path: 28, farmland: 29,
  coral: 30, ember_rock: 31, coal_ore: 32, copper_ore: 33, iron_ore: 34, silver_ore: 35, gold_ore: 36, starmetal_ore: 37,
  aether_crystal: 38, gem_ore: 39, sunstone_ore: 40, voidglass_ore: 41, oak_log: 48, oak_leaves: 49, pine_log: 50,
  pine_leaves: 51, birch_log: 52, birch_leaves: 53, palm_log: 54, palm_leaves: 55, jungle_log: 56, jungle_leaves: 57,
  dead_log: 58, autumn_leaves: 59, blossom_leaves: 60, shroom_stem: 61, shroom_cap_red: 62, shroom_cap_blue: 63, cactus: 64,
  vines: 65, crystal_blue: 66, snowy_leaves: 67, crystal_violet: 68, ashen_log: 69, tall_grass: 70, flower_red: 71,
  flower_yellow: 72, flower_blue: 73, fern: 74, dead_bush: 75, reeds: 76, mushroom_red: 77, glowshroom: 78, berry_bush: 79,
  sunleaf: 80, flax: 81, wheat: 82, pumpkin: 83, flower_white: 84, seaweed: 85, planks_oak: 96, planks_pine: 97,
  planks_dark: 98, stone_bricks: 99, mossy_bricks: 100, cobblestone: 101, sandstone_bricks: 102, clay_bricks: 103, thatch: 104,
  roof_red: 105, roof_blue: 106, glass: 107, cloth_white: 108, cloth_red: 109, cloth_blue: 110, cloth_yellow: 111,
  iron_block: 112, gold_block: 113, dark_bricks: 114, cracked_bricks: 115, marble: 116, roof_green: 117, basalt_bricks: 118,
  ice_bricks: 119, bone_block: 120, hay_bale: 121, crate: 122, bookshelf: 123, copper_block: 124, starmetal_block: 125,
  ladder: 126, torch: 128, lantern: 129, campfire: 130, workbench: 131, forge: 132, alchemy_table: 133, cooking_pot: 134,
  chest: 135, bed: 136, waystone: 137, hearthstone: 138, quest_board: 139, shrine: 140, sealed_door: 141, treasure_chest: 142,
  treasure_chest_open: 143, door_closed: 144, door_open: 145, spikes: 146, crystal_lamp: 147, brazier: 148, rune_stone: 149,
  rift_portal: 150, loom: 151, anvil: 152, stable: 153, sign: 154, boss_altar: 155, beacon: 156, beacon_unlit: 157,
  pebbles: 158, clover: 159, cattail: 160, lavender: 161, dawncup: 162, heather: 163, hanging_moss: 164, icicle: 165,
  lily_pad: 166, fallen_leaves: 167, twigs: 168, small_rock: 169, shell: 170, bones: 171, coral_fan: 172, sunspire: 173,
  stalagmite: 174, ember_vent: 175, crystal_cluster: 176, glow_moss: 177,
};

/** x, y (feet; null = on the generated surface), z of the player, time of day, camera yaw, pitch and distance. */
const VIEWS = {
  plaza: { x: 3.5, y: null, z: 7.5, time: 0.4, yaw: 0.35, pitch: -0.22, zoom: 7 },
  smithy: { x: 19.5, y: 71, z: 0.5, time: 0.45, yaw: HALF_PI, pitch: -0.3, zoom: 2.2 },
  cliff: { x: 263.5, y: null, z: 4.5, time: 0.55, yaw: -HALF_PI, pitch: 0.25, zoom: 5 },
  forest: { x: 196.5, y: null, z: 40.5, time: 0.4, yaw: 0.9, pitch: -0.3, zoom: 5 },
  'shore-low': { x: 8.5, y: null, z: -57.5, time: 0.45, yaw: 0.25, pitch: -0.08, zoom: 4 },
  'shore-high': { x: 8.5, y: null, z: -57.5, time: 0.45, yaw: 0.25, pitch: -0.75, zoom: 16 },
  night: { x: 3.5, y: null, z: 7.5, time: 0.97, yaw: 0.35, pitch: -0.22, zoom: 7 },
  props: { stage: 'props', x: 0, y: 0, z: 0, time: 0.42, yaw: 0, pitch: -0.42, zoom: 9 },
  'props-night': { stage: 'props', x: 0, y: 0, z: 0, time: 0.97, yaw: 0, pitch: -0.42, zoom: 9 },
  materials: { stage: 'materials', x: 0, y: 0, z: 0, time: 0.42, yaw: 0, pitch: -0.3, zoom: 9 },
};

/**
 * Stages are built in the sky far from the town so they need no particular terrain: a floor with rows of blocks.
 * Returns where the player should stand.
 */
function buildStage({ kind, ids }) {
  const w = window.__client.game.world;
  const B = (key) => {
    if (!(key in ids)) throw new Error(`unknown block ${key}`);
    return ids[key];
  };
  const ox = 400;
  const oy = 120;
  const oz = kind === 'props' ? 400 : 440;
  const set = (x, y, z, key) => w.setBlock(ox + x, oy + y, oz + z, B(key));
  if (kind === 'props') {
    for (let x = -12; x <= 12; x++) {
      for (let z = -12; z <= 4; z++) set(x, 0, z, z < -9 ? 'water' : (x + z) & 1 ? 'grass' : 'path');
      for (let y = 1; y <= 4; y++) set(x, y, -8, y === 4 ? 'planks_oak' : 'stone_bricks');
      set(x, 4, -7, 'planks_oak');
      set(x, -1, -10, 'sand');
      set(x, -1, -11, 'sand');
      set(x, -1, -12, 'sand');
    }
    const rows = [
      ['torch', 'lantern', 'campfire', 'brazier', 'crystal_lamp', 'workbench', 'forge', 'anvil', 'alchemy_table', 'cooking_pot', 'loom', 'chest', 'treasure_chest', 'treasure_chest_open', 'bed', 'waystone', 'hearthstone', 'quest_board', 'shrine', 'sealed_door', 'door_closed', 'door_open', 'ladder'],
      ['sign', 'spikes', 'rune_stone', 'rift_portal', 'boss_altar', 'beacon_unlit', 'beacon', 'stable', 'crate', 'bookshelf', 'hay_bale', 'pumpkin', 'cactus', 'pebbles', 'clover', 'cattail', 'lavender', 'dawncup', 'heather', 'fallen_leaves', 'twigs', 'small_rock', 'shell'],
      ['bones', 'coral_fan', 'sunspire', 'stalagmite', 'ember_vent', 'crystal_cluster', 'glow_moss', 'tall_grass', 'flower_red', 'fern', 'mushroom_red', 'berry_bush'],
    ];
    rows.forEach((row, r) => row.forEach((key, i) => set(i - 11, 1, -6 + r * 3, key)));
    // Hanging shapes under the eave, a wall torch and ladder, a lantern under a ceiling, lily pads on the pool.
    ['hanging_moss', 'icicle', 'hanging_moss', 'icicle', 'lantern', 'vines'].forEach((key, i) => set(i * 2 - 5, 3, -7, key));
    set(8, 2, -7, 'torch');
    set(10, 1, -7, 'ladder');
    set(10, 2, -7, 'ladder');
    for (const x of [-9, -6, -5, 0, 3, 4, 9]) set(x, 1, -10 - (x & 1), 'lily_pad');
    set(-2, 0, -10, 'stone');
    set(-2, 1, -10, 'small_rock');
    return { x: ox + 0.5, y: oy + 1, z: oz + 3.5 };
  }
  const rows = [
    ['stone', 'cobblestone', 'stone_bricks', 'mossy_bricks', 'cracked_bricks', 'dark_bricks', 'clay_bricks', 'sandstone_bricks', 'basalt_bricks', 'ice_bricks', 'marble', 'limestone', 'slate', 'sandstone', 'basalt', 'obsidian', 'mossy_stone', 'shardstone', 'ember_rock', 'bedrock', 'bone_block', 'coral', 'clay'],
    ['planks_oak', 'planks_pine', 'planks_dark', 'oak_log', 'pine_log', 'birch_log', 'palm_log', 'jungle_log', 'dead_log', 'ashen_log', 'shroom_stem', 'shroom_cap_red', 'shroom_cap_blue', 'thatch', 'roof_red', 'roof_blue', 'roof_green', 'glass', 'cloth_white', 'cloth_red', 'cloth_blue', 'cloth_yellow', 'hay_bale'],
    ['grass', 'dry_grass', 'lush_grass', 'frost_grass', 'bog_grass', 'sporeturf', 'dirt', 'mud', 'farmland', 'path', 'sand', 'red_sand', 'gravel', 'ash', 'snow', 'packed_snow', 'ice', 'iron_block', 'gold_block', 'copper_block', 'starmetal_block', 'crystal_blue', 'crystal_violet'],
    ['coal_ore', 'copper_ore', 'iron_ore', 'silver_ore', 'gold_ore', 'starmetal_ore', 'aether_crystal', 'gem_ore', 'sunstone_ore', 'voidglass_ore', 'oak_leaves', 'pine_leaves', 'birch_leaves', 'palm_leaves', 'jungle_leaves', 'autumn_leaves', 'blossom_leaves', 'snowy_leaves', 'lava', 'lava', 'water', 'water', 'crate'],
  ];
  for (let x = -13; x <= 13; x++) for (let z = -14; z <= 5; z++) set(x, 0, z, 'stone');
  // Each row is a wall two blocks high and two deep, stepped up towards the back so every top and front shows.
  rows.forEach((row, r) => row.forEach((key, i) => {
    for (let y = 1; y <= 2 + r; y++) for (let d = 0; d < 2; d++) set(i - 11, y, -2 - r * 3 - d, y >= r + 1 ? key : 'stone');
  }));
  return { x: ox + 0.5, y: oy + 1, z: oz + 3.5 };
}

(async () => {
  const tag = process.argv[2] || 'after';
  const names = process.argv.length > 3 ? process.argv.slice(3) : Object.keys(VIEWS);
  const t = await launch({ query: 'autostart=1&seed=1337' });
  let failed = false;
  const settle = () => t.page.waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending < 3, null, { timeout: 240000 }).catch(() => {});
  try {
    await t.ready(180000);
    await t.eval(() => {
      const g = window.__client.game;
      g.flags.ambientSpawnsOff = 1;
      window.__dbg.unlockAll();
    });
    await settle();
    const town = await t.eval(() => {
      const c = window.__client;
      const info = c.render.ctx.renderer.info.render;
      return { ...c.terrain.stats(), calls: info.calls, drawn: info.triangles };
    });
    console.log('town', JSON.stringify(town));
    const built = new Set();
    for (const name of names) {
      const view = VIEWS[name];
      if (!view) {
        console.log(`unknown view ${name}`);
        failed = true;
        continue;
      }
      if (view.stage && !built.has(view.stage)) {
        // Load the chunks of the stage first, then build it.
        await t.eval(() => window.__dbg.teleport(400.5, 150, 420.5));
        await t.step(2);
        await settle();
        view.at = await t.eval(buildStage, { kind: view.stage, ids: IDS });
        built.add(view.stage);
      }
      const at = view.stage ? (view.at || VIEWS[Object.keys(VIEWS).find((k) => VIEWS[k].stage === view.stage && VIEWS[k].at)].at) : view;
      await t.eval(({ v, p }) => {
        const c = window.__client;
        const g = c.game;
        const y = p.y == null ? g.world.generator.surfaceHeight(Math.floor(p.x), Math.floor(p.z)) + 1 : p.y;
        g.player.vitals.hp = g.player.vitals.maxHp;
        window.__dbg.teleport(p.x, y, p.z);
        window.__dbg.setTime(v.time);
        c.render.getLayer('atmosphere').setWeather('clear', true);
        c.input.yaw = v.yaw;
        c.input.pitch = v.pitch;
        c.input.zoom = v.zoom;
        g.player.yaw = v.yaw;
      }, { v: view, p: at });
      await t.step(3);
      await settle();
      await t.eval((time) => window.__dbg.setTime(time), view.time);
      await t.step(40);
      await t.eval((time) => window.__dbg.setTime(time), view.time);
      await t.page.waitForTimeout(2500);
      const stats = await t.eval(() => {
        const c = window.__client;
        const info = c.render.ctx.renderer.info.render;
        return { tris: c.terrain.stats().triangles, calls: info.calls, drawn: info.triangles, pos: c.game.player.pos };
      });
      console.log(name, JSON.stringify(stats), await t.shot(`surfaces-${tag}-${name}`));
    }
    const errors = await t.allErrors();
    if (errors.length) {
      failed = true;
      console.log(`ERRORS: ${errors.join(' | ').slice(0, 3000)}`);
    } else {
      console.log('no errors');
    }
  } catch (e) {
    failed = true;
    console.log('FAIL', e.message, (await t.allErrors()).join(' | ').slice(0, 2000));
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
