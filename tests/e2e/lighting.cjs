/**
 * Lighting tour: boots the built game and screenshots the reference views of the lighting, shadow,
 * sky and post-processing work at 1280x720, then checks the pipeline's invariants.
 * Usage: node tests/e2e/lighting.cjs [label] [view ...]
 *   label  prefix of the screenshot files (default "after"): tests/e2e/out/lighting-<label>-<view>.png
 *   view   names from VIEWS to capture; all of them when none is given
 * Run after `npm run build`.
 */
const { launch } = require('./harness.cjs');

const SEED = '1337';
const WEST = Math.PI / 2;
const EAST = -Math.PI / 2;

/**
 * yaw 0 looks north (-Z); the evening sun stands in the west (-X). `y` sets the height of the feet;
 * without it the view stands on the surface.
 */
const VIEWS = [
  { name: 'town-noon', x: 0.5, z: 2.5, time: 0.5, yaw: 0.6, pitch: -0.3, zoom: 10 },
  { name: 'town-golden-sunward', x: 0.5, z: 2.5, time: 0.715, yaw: WEST, pitch: -0.12, zoom: 9 },
  { name: 'town-golden-away', x: 0.5, z: 2.5, time: 0.715, yaw: EAST, pitch: -0.22, zoom: 9 },
  { name: 'town-night', x: 0.5, z: 2.5, time: 0.02, yaw: 0.6, pitch: -0.25, zoom: 9 },
  { name: 'forest-day', x: 236.5, z: 402.5, time: 0.4, yaw: 2.2, pitch: -0.12, zoom: 5 },
  { name: 'cave-mouth', x: -141.5, y: 57, z: -111.5, time: 0.42, yaw: EAST, pitch: -0.08, zoom: 4 },
  { name: 'snow-noon', x: 85.5, z: -730.5, time: 0.5, yaw: 0.6, pitch: -0.3, zoom: 10 },
  { name: 'dawn-vista', x: -40.5, y: 122, z: 60.5, time: 0.275, yaw: -1.9, pitch: -0.2, zoom: 6, hover: true },
  { name: 'storm', x: 0.5, z: 2.5, time: 0.6, yaw: 2.4, pitch: -0.2, zoom: 10, weather: 'storm' },
];

const args = process.argv.slice(2);
const label = args[0] || 'after';
const wanted = args.slice(1);
const views = wanted.length ? VIEWS.filter((v) => wanted.includes(v.name)) : VIEWS;

let failed = false;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) failed = true;
};

async function settle(t) {
  await t.page.waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending < 8, null, { timeout: 180000 }).catch(() => {});
  await t.page.waitForTimeout(1000);
  await t.page.waitForTimeout(2500);
}

(async () => {
  const t = await launch({ query: `autostart=1&seed=${SEED}` });
  try {
    await t.ready(240000);
    await t.eval(() => {
      window.__client.game.flags.ambientSpawnsOff = 1;
    });
    for (const view of views) {
      await t.eval((v) => {
        const c = window.__client;
        const gen = c.game.world.generator;
        const y = v.y ?? Math.max(gen.surfaceHeight(Math.floor(v.x), Math.floor(v.z)) + 1, 65);
        window.__dbg.teleport(v.x, y, v.z);
        // A vista from the air: hold the player there against gravity.
        clearInterval(window.__hover);
        if (v.hover) window.__hover = setInterval(() => window.__dbg.teleport(v.x, v.y, v.z), 30);
        window.__dbg.setTime(v.time);
        c.input.yaw = v.yaw;
        c.input.pitch = v.pitch;
        c.input.zoom = v.zoom;
        c.render.getLayer('atmosphere').setWeather(v.weather || 'clear', true);
      }, view);
      await settle(t);
      // The clock keeps running while chunks stream in: pin the hour again for the picture.
      await t.eval((v) => window.__dbg.setTime(v.time), view);
      await t.page.waitForTimeout(1200);
      const info = await t.eval(() => {
        const r = window.__client.render.ctx.renderer.info.render;
        return { calls: r.calls, triangles: r.triangles, fps: Math.round(window.__client.fps) };
      });
      console.log(view.name, JSON.stringify(info), await t.shot(`lighting-${label}-${view.name}`));
    }

    const state = await t.eval(() => {
      const c = window.__client;
      const ctx = c.render.ctx;
      const post = c.render.getLayer('post');
      return {
        present: typeof ctx.present === 'function',
        shadowMap: ctx.renderer.shadowMap.enabled,
        autoReset: ctx.renderer.info.autoReset,
        triangles: ctx.renderer.info.render.triangles,
        calls: ctx.renderer.info.render.calls,
        stats: post && post.stats ? post.stats() : null,
      };
    });
    console.log('state', JSON.stringify(state));
    if (state.stats) {
      check(state.present, 'the effect pipeline presents the frame on high quality');
      check(state.shadowMap, 'the shadow map is enabled');
      check(state.autoReset === false && state.triangles > 1000 && state.calls > 5, `renderer.info holds whole-frame totals (${state.calls} calls, ${state.triangles} triangles)`);

      const low = await t.eval(async () => {
        const c = window.__client;
        c.settings.quality = 'low';
        await new Promise((r) => setTimeout(r, 1500));
        const ctx = c.render.ctx;
        const out = { present: ctx.present, shadowMap: ctx.renderer.shadowMap.enabled, toneMapping: ctx.renderer.toneMapping, triangles: ctx.renderer.info.render.triangles };
        c.settings.quality = 'high';
        c.settings.shadows = false;
        c.settings.bloom = false;
        await new Promise((r) => setTimeout(r, 1500));
        const s = c.render.getLayer('post').stats();
        const off = { present: typeof ctx.present === 'function', shadows: s.shadows, bloom: s.bloom, calls: ctx.renderer.info.render.calls };
        c.settings.shadows = true;
        c.settings.bloom = true;
        await new Promise((r) => setTimeout(r, 1500));
        const on = c.render.getLayer('post').stats();
        return { out, off, on: { shadows: on.shadows, bloom: on.bloom, calls: ctx.renderer.info.render.calls } };
      });
      console.log('tiers', JSON.stringify(low));
      check(low.out.present === null && low.out.toneMapping !== 0 && low.out.triangles > 1000, 'low quality draws directly with tone mapping on the renderer');
      check(!low.out.shadowMap, 'low quality has no shadows');
      check(low.off.present && !low.off.shadows && !low.off.bloom, 'shadows and bloom switch off live');
      check(low.on.shadows && low.on.bloom, 'shadows and bloom switch back on live');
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
