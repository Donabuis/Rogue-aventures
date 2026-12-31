/**
 * Distant terrain: screenshots from high vantage points, plus checks of the far layer's budget and seam.
 * Usage: node tests/e2e/far.cjs [prefix] [view ...]      (prefix defaults to "after"; no views = all)
 * Run after `npm run build`. Screenshots go to tests/e2e/out/far-<prefix>-<view>.png.
 *
 * The scene fog is being reworked separately to follow env.farRange. Until that lands, every prefix
 * except "before" pins the fog from here (near 30%, far 100% of the far range) so the landscape shows.
 */
const { launch } = require('./harness.cjs');

const prefix = process.argv[2] || 'after';
const only = process.argv.slice(3);
const SEED = 1337;
const PEAK = { x: -40, z: -1160 };

/**
 * `lift` holds the player that many blocks above the ground, as if gliding.
 * `search` picks the highest column within that many blocks of (x, z); `look` is the point the camera faces.
 */
const VIEWS = [
  { name: 'panorama-day', ...PEAK, search: 60, look: { x: 180, z: -500 }, time: 0.45, pitch: -0.16, zoom: 14 },
  { name: 'panorama-dusk', ...PEAK, search: 60, look: { x: -600, z: -260 }, time: 0.74, pitch: -0.14, zoom: 14 },
  { name: 'panorama-night', ...PEAK, search: 60, look: { x: 180, z: -500 }, time: 0.0, pitch: -0.16, zoom: 14 },
  { name: 'morning', x: 620, z: 330, search: 40, lift: 70, look: { x: 960, z: 560 }, time: 0.285, pitch: -0.16, zoom: 14 },
  { name: 'coast', x: 700, z: -416, search: 0, lift: 60, look: { x: 1060, z: -404 }, time: 0.4, pitch: -0.2, zoom: 12 },
  { name: 'ground', x: -1158, z: -912, search: 0, lift: 4, look: { x: -300, z: -960 }, time: 0.58, pitch: -0.06, zoom: 9 },
  { name: 'lands', x: -700, z: 880, search: 120, look: { x: -1295, z: 1011 }, time: 0.55, pitch: -0.18, zoom: 14, lift: 25 },
  { name: 'loading', x: 1126, z: 606, search: 120, look: { x: 1455, z: 521 }, time: 0.45, pitch: -0.2, zoom: 14, loading: true },
];

(async () => {
  const t = await launch({ query: `autostart=1&seed=${SEED}` });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  const farStats = () => t.eval(() => {
    const far = window.__client.render.getLayer('far');
    return far && far.stats ? far.stats() : null;
  });
  const settle = async (waitTerrain) => {
    if (waitTerrain) {
      await t.page.waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending < 8, null, { timeout: 240000 }).catch(() => {});
    }
    await t.page.waitForFunction(() => {
      const far = window.__client.render.getLayer('far');
      return !far || !far.stats || far.stats().ready;
    }, null, { timeout: 120000 }).catch(() => {});
    await t.step(30);
    await t.page.waitForTimeout(1200);
  };

  try {
    await t.ready(180000);
    await t.eval((pinFog) => {
      const c = window.__client;
      c.game.flags.ambientSpawnsOff = 1;
      c.render.getLayer('atmosphere').setWeather('clear', true);
      if (!pinFog) return;
      const fog = c.render.ctx.scene.fog;
      const env = c.render.ctx.env;
      const range = () => Math.max(env.farRange, env.viewRange);
      Object.defineProperty(fog, 'near', { get: () => (env.underwater ? 0.5 : range() * 0.3), set() {} });
      Object.defineProperty(fog, 'far', { get: () => (env.underwater ? 24 : range()), set() {} });
    }, prefix !== 'before');

    for (const view of VIEWS) {
      if (only.length && !only.includes(view.name)) continue;
      const info = await t.eval((v) => {
        const c = window.__client;
        const gen = c.game.world.generator;
        let best = { x: v.x, z: v.z, h: gen.surfaceHeight(v.x, v.z) };
        for (let dz = -v.search; dz <= v.search; dz += 4) {
          for (let dx = -v.search; dx <= v.search; dx += 4) {
            const h = gen.surfaceHeight(v.x + dx, v.z + dz);
            if (h > best.h) best = { x: v.x + dx, z: v.z + dz, h };
          }
        }
        window.__dbg.teleport(best.x + 0.5, best.h + 1 + (v.lift || 0), best.z + 0.5);
        const p = c.game.player;
        const held = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
        clearInterval(window.__hold);
        window.__hold = v.lift
          ? setInterval(() => {
              Object.assign(p.pos, held);
              Object.assign(p.prevPos, held);
              Object.assign(p.vel, { x: 0, y: 0, z: 0 });
            }, 4)
          : 0;
        window.__dbg.setTime(v.time);
        c.input.yaw = Math.atan2(-(v.look.x - best.x), -(v.look.z - best.z));
        c.input.pitch = v.pitch;
        c.input.zoom = v.zoom;
        return { ...best, biome: gen.biomeAt(best.x, best.z) };
      }, view);
      await settle(!view.loading);
      const terrain = await t.eval(() => window.__client.terrain.stats());
      const far = await farStats();
      const tris = await t.eval(() => window.__client.render.ctx.renderer.info.render);
      console.log(view.name, JSON.stringify(info), 'terrain', JSON.stringify(terrain), 'far', JSON.stringify(far), 'frame', JSON.stringify({ calls: tris.calls, triangles: tris.triangles }));
      console.log('screenshot', await t.shot(`far-${prefix}-${view.name}`));
      if (view.loading && far) check(terrain.pending > 20, `far landscape shown while ${terrain.pending} detailed chunks were still loading`);
    }

    const far = await farStats();
    if (far) {
      check(far.ready && far.range >= 1300, `far terrain ready out to ${far.range} blocks`);
      check(far.triangles > 20000 && far.triangles <= 260000, `${far.triangles} far triangles in ${far.drawCalls} draw calls`);
      check(far.drawCalls <= 6, `${far.drawCalls} draw calls`);
      check(far.mode === 'worker', `built in a ${far.mode}`);
      const env = await t.eval(() => window.__client.render.ctx.env.farRange);
      check(env === far.range, `env.farRange is ${env}`);

      // The settings switch and the quality levels apply live.
      const toggled = await t.eval(async () => {
        const c = window.__client;
        const layer = c.render.getLayer('far');
        const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const until = async (fn) => {
          for (let i = 0; i < 600 && !fn(); i++) await frame();
        };
        const out = {};
        c.settings.farTerrain = false;
        await frame();
        out.off = { range: c.render.ctx.env.farRange, triangles: layer.stats().triangles };
        c.settings.farTerrain = true;
        c.settings.quality = 'low';
        await frame();
        out.low = { range: c.render.ctx.env.farRange, triangles: layer.stats().triangles };
        c.settings.quality = 'medium';
        await until(() => c.render.ctx.env.farRange < 1000 && layer.stats().range < 1000 && layer.stats().ready);
        out.medium = { range: c.render.ctx.env.farRange, ...layer.stats() };
        c.settings.quality = 'high';
        await until(() => layer.stats().range > 1000 && layer.stats().ready);
        out.high = { range: c.render.ctx.env.farRange, ...layer.stats() };
        return out;
      });
      console.log('settings', JSON.stringify(toggled));
      check(toggled.off.range === 0 && toggled.off.triangles === 0, 'farTerrain off hides the layer and clears env.farRange');
      check(toggled.low.range === 0 && toggled.low.triangles === 0, 'quality low turns the layer off');
      check(toggled.medium.range >= 700 && toggled.medium.range <= 900 && toggled.medium.triangles < toggled.high.triangles * 0.5, `quality medium reaches ${toggled.medium.range} blocks with ${toggled.medium.triangles} triangles`);
      check(toggled.high.range >= 1300, `quality high reaches ${toggled.high.range} blocks`);
    }
    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 1500) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
