/**
 * Vegetation and biome dressing tour: one representative place per land, a beach, a river bank and
 * two caves, at 1280x720 with terrain fully streamed.
 * Run after `npm run build`:  node tests/e2e/vegetation.cjs [tag] [view,view,...]
 * `tag` names the set (default "after"); the optional second argument limits the views.
 * Output: tests/e2e/out/vegetation-<tag>-<view>.png. The places are fixed columns of seed 1337,
 * found once by sampling the lands (terrain does not depend on the flora), so sets taken before
 * and after a change to the flora show the same views.
 */
const { launch } = require('./harness.cjs');

const SEED = 1337;
const tag = process.argv[2] || 'after';
const only = process.argv[3] ? process.argv[3].split(',') : null;

/** name, land it must be in, column (and height inside caves), time of day, camera yaw / pitch / zoom. */
const VIEWS = [
  { name: 'meadow', land: 'meadow', x: -51, z: -98, time: 0.4, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'forest-interior', land: 'forest', x: 254, z: 528, time: 0.45, yaw: 0.6, pitch: -0.2, zoom: 8 },
  { name: 'forest-edge', land: 'forest', x: 259, z: 360, time: 0.36, yaw: 0, pitch: -0.3, zoom: 13 },
  { name: 'pinewood', land: 'pinewood', x: 411, z: 120, time: 0.42, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'jungle', land: 'jungle', x: -1570, z: 396, time: 0.45, yaw: 0.6, pitch: -0.22, zoom: 9 },
  { name: 'bog', land: 'bog', x: 1468, z: -101, time: 0.4, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'savanna', land: 'savanna', x: -313, z: 210, time: 0.71, yaw: 0.6, pitch: -0.22, zoom: 11 },
  { name: 'tundra', land: 'tundra', x: 144, z: -823, time: 0.42, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'desert', land: 'desert', x: -1591, z: 195, time: 0.42, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'ashlands', land: 'ashlands', x: -1626, z: -821, time: 0.8, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'sporewood', land: 'sporewood', x: 134, z: 1113, time: 0.86, yaw: 0.6, pitch: -0.2, zoom: 10 },
  { name: 'shardlands', land: 'shardlands', x: 1022, z: 1117, time: 0.42, yaw: 0.6, pitch: -0.24, zoom: 11 },
  { name: 'beach', land: null, x: 1328, z: -1324, time: 0.42, yaw: -0.87, pitch: -0.3, zoom: 10 },
  { name: 'river', land: null, x: 93, z: 89, time: 0.42, yaw: 1.1, pitch: -0.28, zoom: 10 },
  { name: 'cave-garden', land: null, x: 243, y: 32, z: 103, time: 0.5, yaw: 0.6, pitch: -0.12, zoom: 5 },
  { name: 'cave-grotto', land: null, x: -205, y: 17, z: -48, time: 0.5, yaw: 0.6, pitch: -0.12, zoom: 5 },
];

(async () => {
  const t = await launch({ query: `autostart=1&seed=${SEED}` });
  let failed = false;
  try {
    await t.ready();
    await t.eval(() => {
      window.__client.game.flags.ambientSpawnsOff = 1;
    });
    for (const v of VIEWS) {
      if (only && !only.includes(v.name)) continue;
      const land = await t.eval((v) => {
        const c = window.__client;
        const gen = c.game.world.generator;
        window.__dbg.teleport(v.x + 0.5, v.y === undefined ? gen.surfaceHeight(v.x, v.z) + 1 : v.y, v.z + 0.5);
        window.__dbg.setTime(v.time);
        c.input.yaw = v.yaw;
        c.input.pitch = v.pitch;
        c.input.zoom = v.zoom;
        const atmosphere = c.render.getLayer('atmosphere');
        if (atmosphere && atmosphere.setWeather) atmosphere.setWeather('clear', true);
        return gen.zoneAt(v.x, v.z).biome;
      }, v);
      if (v.land && land !== v.land) {
        console.log(`FAIL ${v.name}: expected ${v.land}, found ${land}`);
        failed = true;
        continue;
      }
      // Let the new surroundings be requested before waiting for the queue to drain.
      await t.step(5);
      await t.page.waitForTimeout(1500);
      await t.page
        .waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending === 0, null, { timeout: 240000, polling: 250 })
        .catch(() => console.log(`${v.name}: terrain still streaming after 240 s`));
      await t.step(60);
      await t.page.waitForTimeout(4500);
      const stats = await t.eval(() => {
        const c = window.__client;
        const s = c.terrain.stats();
        return { triangles: s.triangles, meshed: s.meshed, pending: s.pending, calls: c.render.ctx.renderer.info.render.calls };
      });
      const file = await t.shot(`vegetation-${tag}-${v.name}`);
      console.log(`${v.name} ${JSON.stringify(stats)} ${file}`);
    }
    const errors = await t.allErrors();
    if (errors.length) {
      console.log(`ERRORS: ${errors.join(' | ').slice(0, 2000)}`);
      failed = true;
    } else {
      console.log('no errors');
    }
  } catch (e) {
    console.log('FAIL', e.message, (await t.allErrors()).join(' | ').slice(0, 1500));
    failed = true;
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
