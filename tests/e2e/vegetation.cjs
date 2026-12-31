/**
 * Vegetation and biome dressing tour: screenshots one representative place per land, a beach, a
 * river bank and a cave, at 1280x720 with terrain fully streamed.
 * Run after `npm run build`:  node tests/e2e/vegetation.cjs [tag] [view,view,...]
 * `tag` names the set ("before", "after"; default "after"); the optional second argument limits the views.
 * Output: tests/e2e/out/vegetation-<tag>-<view>.png. Places are found from the world generator, so
 * the same seed gives the same views before and after a change to the flora.
 */
const { launch } = require('./harness.cjs');

const SEED = 1337;
const tag = process.argv[2] || 'after';
const only = process.argv[3] ? process.argv[3].split(',') : null;

/** name, how the place is found, time of day, camera yaw / pitch / zoom. */
const VIEWS = [
  { name: 'meadow', find: 'meadow', time: 0.4, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'forest-interior', find: 'forest', time: 0.45, yaw: 0.6, pitch: -0.2, zoom: 8 },
  { name: 'forest-edge', find: 'forest-edge', time: 0.36, yaw: 0, pitch: -0.3, zoom: 13 },
  { name: 'pinewood', find: 'pinewood', time: 0.42, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'jungle', find: 'jungle', time: 0.45, yaw: 0.6, pitch: -0.22, zoom: 9 },
  { name: 'bog', find: 'bog', time: 0.4, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'savanna', find: 'savanna', time: 0.71, yaw: 0.6, pitch: -0.22, zoom: 11 },
  { name: 'tundra', find: 'tundra', time: 0.42, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'desert', find: 'desert', time: 0.42, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'ashlands', find: 'ashlands', time: 0.8, yaw: 0.6, pitch: -0.24, zoom: 10 },
  { name: 'sporewood', find: 'sporewood', time: 0.86, yaw: 0.6, pitch: -0.2, zoom: 10 },
  { name: 'shardlands', find: 'shardlands', time: 0.42, yaw: 0.6, pitch: -0.24, zoom: 11 },
  { name: 'beach', find: 'beach', time: 0.42, yaw: 0, pitch: -0.3, zoom: 10 },
  { name: 'river', find: 'river', time: 0.42, yaw: 0, pitch: -0.34, zoom: 10 },
  { name: 'cave', find: 'cave', time: 0.5, yaw: 0.6, pitch: -0.1, zoom: 4 },
];

/** Runs in the page: resolve a view to a standing position (and a yaw where the place dictates one). */
function locate(find) {
  const SL = 64;
  const gen = window.__client.game.world.generator;
  const clear = (x, z, r) => !gen.poisInArea(x - 90, z - 90, x + 90, z + 90).some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + r);
  const zones = new Map();
  for (let z = -2940; z <= 2940; z += 420) {
    for (let x = -2940; x <= 2940; x += 420) {
      const zone = gen.zoneAt(x, z);
      const d = Math.hypot(zone.center.x, zone.center.z);
      const best = zones.get(zone.biome);
      if (!best || d < best.d) zones.set(zone.biome, { zone, d });
    }
  }
  const stand = (x, z, yaw) => ({ x: x + 0.5, y: Math.max(gen.surfaceHeight(x, z), SL - 1) + 1, z: z + 0.5, yaw });
  const flat = (x, z) => {
    const h = gen.surfaceHeight(x, z);
    return h > SL + 1 && Math.abs(gen.surfaceHeight(x + 4, z) - h) <= 2 && Math.abs(gen.surfaceHeight(x, z + 4) - h) <= 2;
  };
  /** Count of plant and tree blocks in the chunk around a column: how overgrown the place is. */
  const growth = (x, z) => {
    const blocks = gen.generateChunk(Math.floor(x / 32), Math.floor(z / 32));
    let n = 0;
    for (let i = 0; i < blocks.length; i++) if (blocks[i] >= 48 && blocks[i] <= 93) n++;
    return n;
  };

  if (find === 'cave') {
    // The roomiest cave pocket in the chunks around the origin: most air within a 9x5x9 box over a rock floor.
    let best = null;
    for (let cz = -4; cz <= 4; cz++) {
      for (let cx = -4; cx <= 4; cx++) {
        const blocks = gen.generateChunk(cx, cz);
        for (let y = 16; y <= 44; y += 3) {
          for (let lz = 6; lz < 26; lz += 4) {
            for (let lx = 6; lx < 26; lx += 4) {
              const at = (dx, dy, dz) => blocks[(lx + dx) | ((lz + dz) << 5) | ((y + dy) << 10)];
              if (at(0, 0, 0) !== 0 || at(0, 1, 0) !== 0 || at(0, -1, 0) === 0 || at(0, -1, 0) === 11) continue;
              let air = 0;
              let decor = 0;
              for (let dy = 0; dy <= 5; dy++) {
                for (let dz = -5; dz <= 5; dz++) {
                  for (let dx = -5; dx <= 5; dx++) {
                    const id = at(dx, dy, dz);
                    if (id === 0) air++;
                    else if (id === 78 || id === 66 || id >= 158) decor++;
                  }
                }
              }
              const score = air + decor * 40;
              if (air > 260 && (!best || score > best.score)) best = { score, x: cx * 32 + lx, y, z: cz * 32 + lz };
            }
          }
        }
      }
    }
    return best ? { x: best.x + 0.5, y: best.y, z: best.z + 0.5 } : null;
  }

  if (find === 'beach' || find === 'river') {
    for (let r = 60; r < 2400; r += 12) {
      for (let a = 0; a < 48; a++) {
        const x = Math.round(Math.cos((a / 48) * Math.PI * 2) * r);
        const z = Math.round(Math.sin((a / 48) * Math.PI * 2) * r);
        const h = gen.surfaceHeight(x, z);
        const biome = gen.biomeAt(x, z);
        if (!clear(x, z, 30)) continue;
        if (find === 'beach') {
          if (h < SL - 1 || h > SL || !['meadow', 'forest', 'savanna', 'jungle'].includes(biome)) continue;
          // Sea on one side within reach, dry land behind.
          for (const [dx, dz, yaw] of [[1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2], [0, 1, Math.PI], [0, -1, 0]]) {
            if (gen.biomeAt(x + dx * 30, z + dz * 30) === 'ocean' && gen.surfaceHeight(x + dx * 14, z + dz * 14) < SL - 2 && gen.surfaceHeight(x - dx * 10, z - dz * 10) > SL) {
              return stand(x - dx * 4, z - dz * 4, yaw + 0.7);
            }
          }
        } else {
          if (h >= SL - 1 || !['meadow', 'forest'].includes(biome)) continue;
          // A narrow channel: dry banks a few blocks away on both sides along one axis.
          for (const [dx, dz, yaw] of [[1, 0, Math.PI / 2], [0, 1, Math.PI]]) {
            let a0 = 0;
            let b0 = 0;
            while (a0 < 12 && gen.surfaceHeight(x + dx * a0, z + dz * a0) < SL - 1) a0++;
            while (b0 < 12 && gen.surfaceHeight(x - dx * b0, z - dz * b0) < SL - 1) b0++;
            if (a0 < 9 && b0 < 9 && gen.biomeAt(x + dx * 40, z + dz * 40) !== 'ocean') return stand(x - dx * (b0 + 3), z - dz * (b0 + 3), yaw - 0.6);
          }
        }
      }
    }
    return null;
  }

  const biome = find === 'forest-edge' ? 'forest' : find;
  const entry = zones.get(biome);
  if (!entry) return null;
  const c = entry.zone.center;
  if (find === 'forest-edge') {
    // Just outside the town clearing, looking away from the town into the trees.
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const x = Math.round(c.x + Math.sin(ang) * 58);
      const z = Math.round(c.z - Math.cos(ang) * 58);
      if (flat(x, z) && clear(x, z, 6)) return stand(x, z, -ang);
    }
    return null;
  }
  let best = null;
  for (let r = 110; r <= 230; r += 40) {
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2 + r;
      const x = Math.round(c.x + Math.cos(ang) * r);
      const z = Math.round(c.z + Math.sin(ang) * r);
      if (gen.biomeAt(x, z) !== biome || gen.biomeAt(x + 30, z - 30) !== biome || !flat(x, z) || !clear(x, z, 24)) continue;
      const score = find === 'meadow' ? 1 : growth(x, z);
      if (!best || score > best.score) best = { score, x, z };
    }
    if (best && find !== 'forest' && find !== 'jungle') break;
  }
  return best ? stand(best.x, best.z) : null;
}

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
      const spot = await t.eval(locate, v.find);
      if (!spot) {
        console.log(`FAIL ${v.name}: no such place near the origin`);
        failed = true;
        continue;
      }
      await t.eval(({ spot, v }) => {
        const c = window.__client;
        window.__dbg.teleport(spot.x, spot.y, spot.z);
        window.__dbg.setTime(v.time);
        c.input.yaw = spot.yaw === undefined ? v.yaw : spot.yaw;
        c.input.pitch = v.pitch;
        c.input.zoom = v.zoom;
        const weather = c.render.getLayer('atmosphere');
        if (weather && weather.setWeather) weather.setWeather('clear', true);
      }, { spot, v });
      await t.page
        .waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending === 0, null, { timeout: 240000, polling: 250 })
        .catch(() => console.log(`${v.name}: terrain still streaming after 240 s`));
      await t.step(60);
      await t.page.waitForTimeout(2500);
      const stats = await t.eval(() => {
        const c = window.__client;
        const s = c.terrain.stats();
        return { triangles: s.triangles, meshed: s.meshed, pending: s.pending, calls: c.render.ctx.renderer.info.render.calls };
      });
      const file = await t.shot(`vegetation-${tag}-${v.name}`);
      console.log(`${v.name} at ${Math.floor(spot.x)},${Math.floor(spot.y)},${Math.floor(spot.z)} ${JSON.stringify(stats)} ${file}`);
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
