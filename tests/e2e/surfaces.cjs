/**
 * Block surfaces, props and water: screenshots of fixed views at 1280x720, plus triangle and draw-call totals.
 * Run after `npm run build`.
 * Usage: node tests/e2e/surfaces.cjs [tag] [view ...]     tag defaults to "after"; with no views it takes them all.
 * Game views: plaza, shore-low, shore-high, dusk, night. Views through a free camera, without the interface:
 * smithy, cliff, forest, underwater, and the built stages stations, landmarks, scatter, lights-night, masonry, timber, ground, ores.
 * Screenshots go to tests/e2e/out/surfaces-<tag>-<view>.png.
 */
const fs = require('fs');
const path = require('path');
const { launch, OUT } = require('./harness.cjs');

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

/**
 * Views with `eye` are drawn through a free camera: in world blocks when `free` is set (the eye's y counts from the
 * ground below it), otherwise relative to their stage. The others are what the player sees:
 * x, y (feet; null = on the generated surface), z of the player, time of day, camera yaw, pitch and distance.
 */
const VIEWS = {
  plaza: { x: 3.5, y: null, z: 7.5, time: 0.4, yaw: 0.35, pitch: -0.22, zoom: 7 },
  smithy: { free: true, time: 0.45, eye: [18.1, 1.7, 1.2], look: [13.4, 71.3, -0.6] },
  cliff: { free: true, time: 0.5, eye: [261.5, 9, 0], look: [271, 91, 3] },
  forest: { free: true, time: 0.4, eye: [180, 6, 60], look: [198, 78, 42] },
  'shore-low': { x: 8.5, y: null, z: -57.5, time: 0.45, yaw: 0.25, pitch: -0.08, zoom: 4 },
  'shore-high': { x: 8.5, y: null, z: -57.5, time: 0.45, yaw: 0.25, pitch: -0.75, zoom: 16 },
  dusk: { x: -9.5, y: null, z: 12.5, time: 0.74, yaw: -0.75, pitch: -0.12, zoom: 5 },
  night: { x: 3.5, y: null, z: 7.5, time: 0.97, yaw: 0.35, pitch: -0.22, zoom: 7 },
  underwater: { free: true, time: 0.42, eye: [24, 1.2, -78], look: [14, 65, -66] },
  stations: { stage: 'props', time: 0.42, eye: [-6, 4.6, -1.5], look: [-6, 0.9, -7] },
  landmarks: { stage: 'props', time: 0.42, eye: [6, 4.6, -1.5], look: [6, 0.9, -7] },
  storage: { stage: 'props', time: 0.42, eye: [-6, 4.6, 5.5], look: [-6, 0.6, 0] },
  scatter: { stage: 'props', time: 0.42, eye: [6, 4.2, 5], look: [6, 0.4, 0.4] },
  'lights-night': { stage: 'props', time: 0.97, eye: [-1, 4.8, 3], look: [0, 0.8, -6] },
  masonry: { stage: 'materials', time: 0.42, eye: [-6, 4, 7], look: [-6, 1.8, 0] },
  timber: { stage: 'materials', time: 0.42, eye: [6, 4, 7], look: [6, 1.8, 0] },
  ground: { stage: 'materials', time: 0.42, eye: [-6, 7.5, -1], look: [-6, 4.4, -8] },
  ores: { stage: 'materials', time: 0.42, eye: [6, 7.5, -1], look: [6, 4.4, -8] },
};

/**
 * Stages are built in the sky far from the town so they need no particular terrain: a floor with rows of blocks.
 * Returns the origin that the camera positions of the stage's views refer to.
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
    for (let x = -13; x <= 13; x++) {
      for (let z = -12; z <= 5; z++) set(x, 0, z, x > 0 && z > -4 ? 'grass' : 'planks_oak');
      for (let y = 1; y <= 4; y++) set(x, y, -8, y === 4 ? 'planks_dark' : 'stone_bricks');
      set(x, 4, -7, 'planks_dark');
    }
    const rows = {
      '-7': ['workbench', 'forge', 'anvil', 'alchemy_table', 'cooking_pot', 'loom', null, null, null, null, null, 'sealed_door', 'door_closed', 'ladder'],
      '-5': ['chest', 'treasure_chest', 'treasure_chest_open', 'bed', 'stable', 'bookshelf', 'waystone', 'hearthstone', 'quest_board', 'shrine', 'boss_altar', 'beacon', 'beacon_unlit'],
      '-1': ['torch', 'lantern', 'campfire', 'brazier', 'crystal_lamp', 'crate', 'pebbles', 'clover', 'cattail', 'lavender', 'dawncup', 'heather', 'fallen_leaves'],
      '1': ['hay_bale', 'pumpkin', 'cactus', 'rune_stone', 'rift_portal', 'spikes', 'twigs', 'small_rock', 'shell', 'bones', 'coral_fan', 'sunspire', 'glow_moss'],
      '3': ['sign', 'door_open', 'stalagmite', 'ember_vent', 'crystal_cluster', null, 'tall_grass', 'flower_red', 'fern', 'mushroom_red', 'berry_bush', 'lily_pad', 'lily_pad'],
    };
    for (const z of Object.keys(rows)) rows[z].forEach((key, i) => key && set(-12 + i * 2, 1, Number(z), key));
    for (const x of [10, 11, 12]) {
      set(x, -1, 3, 'sand');
      set(x, 0, 3, 'water');
    }
    set(-8, 2, 1, 'cactus');
    set(-8, 3, 1, 'cactus');
    set(-9, 2, 1, 'cactus');
    // Hanging shapes under the eave, and a torch and a lantern on the wall.
    ['lantern', 'crystal_lamp', 'hanging_moss', 'icicle', 'vines'].forEach((key, i) => set(1 + i * 2, 3, -7, key));
    set(-1, 2, -7, 'torch');
    return { x: ox, y: oy, z: oz };
  }
  const rows = [
    ['stone', 'cobblestone', 'stone_bricks', 'mossy_bricks', 'cracked_bricks', 'dark_bricks', 'clay_bricks', 'sandstone_bricks', 'basalt_bricks', 'ice_bricks', 'marble', 'limestone',
      'planks_oak', 'planks_pine', 'planks_dark', 'oak_log', 'pine_log', 'birch_log', 'palm_log', 'jungle_log', 'dead_log', 'ashen_log', 'shroom_stem', 'shroom_cap_red'],
    ['slate', 'sandstone', 'basalt', 'obsidian', 'mossy_stone', 'shardstone', 'ember_rock', 'bedrock', 'bone_block', 'coral', 'clay', 'iron_block',
      'gold_block', 'starmetal_block', 'thatch', 'roof_red', 'roof_blue', 'roof_green', 'glass', 'cloth_white', 'cloth_red', 'cloth_blue', 'cloth_yellow', 'shroom_cap_blue'],
    ['grass', 'dry_grass', 'lush_grass', 'frost_grass', 'bog_grass', 'sporeturf', 'dirt', 'mud', 'farmland', 'path', 'sand', 'red_sand',
      'coal_ore', 'copper_ore', 'iron_ore', 'silver_ore', 'gold_ore', 'starmetal_ore', 'aether_crystal', 'gem_ore', 'sunstone_ore', 'voidglass_ore', 'crystal_blue', 'crystal_violet'],
    ['gravel', 'ash', 'snow', 'packed_snow', 'ice', 'oak_leaves', 'pine_leaves', 'birch_leaves', 'palm_leaves', 'jungle_leaves', 'autumn_leaves', 'blossom_leaves',
      'snowy_leaves', 'bookshelf', 'crate', 'hay_bale', 'copper_block', 'stone', 'lava', 'lava', 'lava', 'water', 'water', 'water'],
  ];
  for (let x = -13; x <= 13; x++) for (let z = -14; z <= 5; z++) set(x, 0, z, 'stone');
  // Each row is a wall stepped up towards the back, so its front and top show.
  rows.forEach((row, r) => row.forEach((key, i) => {
    for (let y = 1; y <= 2 + r * 2; y++) for (let d = 0; d < 2; d++) set(i - 12, y, -r * 3 - d, y >= 1 + r * 2 ? key : 'stone');
  }));
  return { x: ox, y: oy, z: oz };
}

/** Draw one frame through a camera at `eye` looking at `look` and return it as a PNG data URL. */
function shootFree({ at, eye, look }) {
  const { renderer, scene, camera } = window.__client.render.ctx;
  const cam = camera.clone(false);
  cam.fov = 60;
  cam.updateProjectionMatrix();
  cam.position.set(at.x + eye[0] + 0.5, at.y + eye[1], at.z + eye[2] + 0.5);
  cam.lookAt(at.x + look[0] + 0.5, at.y + look[1], at.z + look[2] + 0.5);
  cam.updateMatrixWorld(true);
  renderer.setRenderTarget(null);
  renderer.render(scene, cam);
  return renderer.domElement.toDataURL('image/png');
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
    const stages = {};
    for (const name of names) {
      const view = VIEWS[name];
      if (!view) {
        console.log(`unknown view ${name}`);
        failed = true;
        continue;
      }
      if (view.stage && !stages[view.stage]) {
        // Load the chunks of the stage first, then build it.
        await t.eval(() => window.__dbg.teleport(400.5, 150, 420.5));
        await t.step(2);
        await settle();
        stages[view.stage] = await t.eval(buildStage, { kind: view.stage, ids: IDS });
      }
      let at = stages[view.stage];
      if (view.free) {
        const ground = await t.eval(([x, , z]) => window.__client.game.world.generator.surfaceHeight(Math.floor(x), Math.floor(z)) + 1, view.eye);
        at = { x: 0, y: 0, z: 0 };
        view.eye[1] += ground;
      }
      await t.eval(({ v, p }) => {
        const c = window.__client;
        const g = c.game;
        const y = p.y == null ? g.world.generator.surfaceHeight(Math.floor(p.x), Math.floor(p.z)) + 1 : p.y;
        g.player.vitals.hp = g.player.vitals.maxHp;
        window.__dbg.teleport(p.x, y, p.z);
        window.__dbg.setTime(v.time);
        c.render.getLayer('atmosphere').setWeather('clear', true);
        c.input.yaw = v.yaw || 0;
        c.input.pitch = v.pitch || 0;
        c.input.zoom = v.zoom || 5;
        g.player.yaw = v.yaw || 0;
      }, { v: view, p: view.free ? { x: view.eye[0], y: view.eye[1] + 12, z: view.eye[2] } : at ? { x: at.x + 0.5, y: at.y + 6, z: at.z + 9.5 } : view });
      await t.step(3);
      await settle();
      if (!at) await t.step(40);
      await t.eval((time) => window.__dbg.setTime(time), view.time);
      await t.page.waitForTimeout(2500);
      const stats = await t.eval(() => {
        const c = window.__client;
        const info = c.render.ctx.renderer.info.render;
        return { tris: c.terrain.stats().triangles, calls: info.calls, drawn: info.triangles, pos: c.game.player.pos };
      });
      let file;
      if (at) {
        const url = await t.eval(shootFree, { at, eye: view.eye, look: view.look });
        file = path.join(OUT, `surfaces-${tag}-${name}.png`);
        fs.writeFileSync(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      } else {
        file = await t.shot(`surfaces-${tag}-${name}`);
      }
      console.log(name, JSON.stringify(stats), file);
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
