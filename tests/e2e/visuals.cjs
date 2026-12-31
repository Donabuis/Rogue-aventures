/**
 * World visuals check: plant shapes and density, sky, sun and moon, weather, underwater and render cost.
 * Run after `npm run build`:  node tests/e2e/visuals.cjs
 * Saves screenshots to tests/e2e/out/visuals-*.png and prints the triangles drawn per frame at the spawn.
 * Set SHOTS=meadow,sunset,... to take only some of the screenshots.
 */
const { launch } = require('./harness.cjs');

const SEA_LEVEL = 64;
const ZONE_STEP = 420;
/** Triangles submitted by the terrain at the spawn with view distance 7, before this module's changes. */
const BASELINE = { submitted: 2376176, drawn: [948456, 986368, 1132272, 1109450] };
const BUDGET = 1200000;
/** Triangles of a whole frame at the spawn: the terrain, its second drawing into the shadow map, the distant landscape and everything else. */
const FRAME_BUDGET = 1800000;
const only = process.env.SHOTS ? process.env.SHOTS.split(',') : null;
const wants = (name) => !only || only.includes(name);

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337' });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  const frames = (n) => t.eval((k) => new Promise((done) => {
    const next = () => (k-- > 0 ? requestAnimationFrame(next) : done());
    next();
  }), n);
  /** Wait until nothing is left to generate, mesh or upload. */
  const settle = async (timeout = 240000) => {
    await t.page.waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending === 0, null, { timeout, polling: 200 });
    await frames(3);
  };
  /** Freeze the simulation, place the player and aim the camera. */
  const view = async (pos, yaw, pitch, zoom) => {
    await t.eval(({ pos, yaw, pitch, zoom }) => {
      const c = window.__client;
      c.game.paused = true;
      if (pos) window.__dbg.teleport(pos.x, pos.y, pos.z);
      c.input.yaw = yaw;
      c.input.pitch = pitch;
      c.input.zoom = zoom;
    }, { pos, yaw, pitch, zoom });
    await settle();
  };
  const weather = (kind) => t.eval((k) => window.__client.render.getLayer('atmosphere').setWeather(k, true), kind);
  const shot = async (name) => {
    await frames(3);
    console.log('screenshot', await t.shot(`visuals-${name}`));
  };
  const drawn = () => t.eval(() => window.__client.render.ctx.renderer.info.render.triangles);
  /** The centre of the nearest land of one of the given biomes, searched on a grid of zone-sized steps. */
  const findLand = (biomes) => t.eval(({ biomes, step }) => {
    const gen = window.__client.game.world.generator;
    let best = null;
    for (let r = 1; r <= 14 && !best; r++) {
      for (let gz = -r; gz <= r; gz++) {
        for (let gx = -r; gx <= r; gx++) {
          if (Math.max(Math.abs(gx), Math.abs(gz)) !== r) continue;
          const zone = gen.zoneAt(gx * step, gz * step);
          if (!biomes.includes(zone.biome)) continue;
          const d = Math.hypot(zone.center.x, zone.center.z);
          if (!best || d < best.d) best = { d, biome: zone.biome, name: zone.name, x: Math.round(zone.center.x), z: Math.round(zone.center.z) };
        }
      }
    }
    if (!best) return null;
    return { ...best, y: gen.surfaceHeight(best.x, best.z) + 1 };
  }, { biomes, step: ZONE_STEP });

  try {
    await t.ready();
    await settle();
    await weather('clear');
    const spawn = await t.eval(() => ({ ...window.__client.game.player.pos }));
    const settings = await t.eval(() => ({ viewDistance: window.__client.settings.viewDistance, quality: window.__client.settings.quality }));

    // 1. Render cost at the spawn, looking in four directions.
    // The detailed terrain has a budget of its own, measured without the shadow map and the distant landscape.
    await t.eval(() => window.__dbg.setTime(0.5));
    const extras = (on) => t.eval((v) => {
      const s = window.__client.settings;
      s.shadows = v;
      s.farTerrain = v;
    }, on);
    const perYaw = [];
    const wholeFrame = [];
    for (const yaw of [0, 1.57, 3.14, 4.71]) {
      await extras(false);
      await view(null, yaw, -0.2, 8);
      perYaw.push(await drawn());
      await extras(true);
      await t.page.waitForFunction(() => window.__client.render.getLayer('far').stats().ready, null, { timeout: 120000 });
      await frames(2);
      wholeFrame.push(await drawn());
    }
    const stats = await t.eval(() => window.__client.terrain.stats());
    console.log(`view distance ${settings.viewDistance}, quality ${settings.quality}: ${stats.meshed} chunks meshed`);
    console.log(`triangles before: ${BASELINE.submitted} submitted by the terrain, ${BASELINE.drawn.join(' / ')} drawn per frame facing N / W / S / E`);
    console.log(`triangles after:  ${stats.triangles} submitted by the terrain, ${perYaw.join(' / ')} drawn per frame`);
    check(settings.viewDistance === 7, 'measured at view distance 7');
    check(stats.triangles < BUDGET, `terrain submits ${stats.triangles} triangles (budget ${BUDGET})`);
    check(Math.max(...perYaw) < BUDGET, `at most ${Math.max(...perYaw)} triangles drawn per frame (budget ${BUDGET})`);
    check(Math.max(...wholeFrame) < FRAME_BUDGET, `with shadows and distant landscape ${wholeFrame.join(' / ')} triangles per frame (budget ${FRAME_BUDGET})`);

    // 2. The spawn meadow at noon: default camera, then a low angle.
    if (wants('meadow')) {
      await view(spawn, 0.5, -0.32, 9);
      await shot('meadow-noon');
      await view(spawn, 2.2, -0.04, 5);
      await shot('meadow-low');
    }

    // 3. Sunset, facing the sun.
    if (wants('sunset')) {
      await t.eval(() => window.__dbg.setTime(0.742));
      await view(spawn, 1.45, 0.12, 7);
      await shot('sunset');
    }

    // 4. Night with stars and moon.
    if (wants('night')) {
      await t.eval(() => window.__dbg.setTime(0.9));
      await view(spawn, -1.45, 0.5, 7);
      await shot('night');
    }

    // 5. Rain forced at the spawn.
    if (wants('rain')) {
      await t.eval(() => window.__dbg.setTime(0.45));
      await weather('rain');
      await view(spawn, 0.5, -0.12, 8);
      const w = await t.eval(() => ({ ...window.__client.render.getLayer('atmosphere').weather(), p: window.__client.render.ctx.env.precipitation }));
      check(w.kind === 'rain' && w.intensity === 1 && w.p > 0.5, `forced weather: ${w.kind} at intensity ${w.intensity}, precipitation ${w.p.toFixed(2)}`);
      await shot('rain');
      // A storm: lightning within a minute of game time, announced by a thunder cue.
      await weather('storm');
      const storm = await t.eval(async () => {
        const c = window.__client;
        const env = c.render.ctx.env;
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        let thunder = 0;
        let flash = 0;
        const off = c.game.events.on('sfx', (e) => {
          if (e.name === 'thunder') thunder++;
        });
        c.game.paused = false;
        await frame();
        const calm = env.ambientIntensity;
        for (let i = 0; i < 180 && thunder === 0; i++) {
          window.__dbg.step(20);
          await frame();
          flash = Math.max(flash, env.ambientIntensity - calm);
        }
        for (let i = 0; i < 40 && thunder === 0; i++) await frame();
        c.game.paused = true;
        off();
        return { thunder, flash };
      });
      check(storm.thunder > 0 && storm.flash > 0.3, `storm: lightning lit the scene (+${storm.flash.toFixed(2)} ambient) and thunder followed`);
      await weather(null);
      const natural = await t.eval(() => window.__client.render.getLayer('atmosphere').weather());
      check(typeof natural.kind === 'string' && natural.intensity >= 0 && natural.intensity <= 1, `natural weather at the spawn: ${natural.kind} ${natural.intensity.toFixed(2)}`);
      await weather('clear');
    }

    // 6. Snow in a cold land.
    if (wants('snow')) {
      const land = await findLand(['tundra', 'alpine']);
      check(!!land, `found a cold land${land ? `: ${land.name} (${land.biome}) at ${land.x}, ${land.z}` : ''}`);
      if (land) {
        await t.eval(() => window.__dbg.setTime(0.5));
        await weather('snow');
        await view(land, 0.6, -0.1, 8);
        await shot('snow');
      }
    }

    // 7. Ashfall under the red sky of the ashlands.
    if (wants('ash')) {
      const land = await findLand(['ashlands']);
      check(!!land, `found the ashlands${land ? `: ${land.name} at ${land.x}, ${land.z}` : ''}`);
      if (land) {
        await t.eval(() => window.__dbg.setTime(0.5));
        await weather('ashfall');
        await view(land, 0.6, -0.05, 8);
        await shot('ashfall');
      }
    }

    // 8. Under water: the nearest deep water around the spawn.
    if (wants('underwater')) {
      await weather('clear');
      await t.eval(() => window.__dbg.setTime(0.5));
      const pool = await t.eval(({ sea, spawn }) => {
        const gen = window.__client.game.world.generator;
        let best = null;
        for (let r = 8; r < 700 && !(best && best.depth >= 8); r += 4) {
          for (let a = 0; a < 24; a++) {
            const x = Math.round(spawn.x + Math.cos((a / 24) * Math.PI * 2) * r);
            const z = Math.round(spawn.z + Math.sin((a / 24) * Math.PI * 2) * r);
            const depth = sea - 1 - gen.surfaceHeight(x, z);
            if (depth >= 5 && depth < 20 && (!best || depth > best.depth)) best = { x: x + 0.5, y: sea - depth, z: z + 0.5, depth };
          }
        }
        return best;
      }, { sea: SEA_LEVEL, spawn });
      check(!!pool, `found deep water${pool ? ` at ${pool.x}, ${pool.z}, ${pool.depth} blocks deep` : ''}`);
      if (pool) {
        await view(pool, 0.8, 0.1, 3);
        const under = await t.eval(() => window.__client.render.ctx.env.underwater);
        check(under === true, 'the camera is under water');
        await shot('underwater');
      }
    }

    const env = await t.eval(() => {
      const e = window.__client.render.ctx.env;
      return {
        sunDir: e.sunDir.length(), sunIntensity: e.sunIntensity, ambientIntensity: e.ambientIntensity, fogNear: e.fogNear, fogFar: e.fogFar,
        daylight: e.daylight, viewRange: e.viewRange, farRange: e.farRange, wind: e.wind.length(), precipitation: e.precipitation,
      };
    });
    const finite = Object.values(env).every((v) => Number.isFinite(v));
    check(finite && Math.abs(env.sunDir - 1) < 1e-3 && env.fogFar > env.fogNear && env.fogFar <= Math.max(env.viewRange, env.farRange), `render environment is filled: ${JSON.stringify(env)}`);
    const errors = await t.allErrors();
    check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ').slice(0, 1200) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('visuals-fail'));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
