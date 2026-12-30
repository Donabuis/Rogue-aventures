/**
 * Terrain rendering check: chunk streaming, meshing, water, block light and edits.
 * Run after `npm run build`:  node tests/e2e/terrain.cjs
 * Prints chunk and triangle counts and saves screenshots to tests/e2e/out/terrain-*.png.
 */
const { launch } = require('./harness.cjs');

const SEA_LEVEL = 64;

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
  const stats = () => t.eval(() => ({ ...window.__client.terrain.stats(), mode: window.__client.terrain.workMode() }));
  /** Wait until nothing is left to generate, mesh or upload. Returns the elapsed milliseconds. */
  const settle = async (timeout = 180000) => {
    const start = Date.now();
    await t.page.waitForFunction(() => window.__client.terrain.stats().pending === 0, null, { timeout, polling: 100 });
    await frames(2);
    return Date.now() - start;
  };
  /** Freeze the simulation and place the player and camera. */
  const view = async (pos, yaw, pitch, zoom) => {
    await t.eval(({ pos, yaw, pitch, zoom }) => {
      const c = window.__client;
      c.game.paused = true;
      window.__dbg.teleport(pos.x, pos.y, pos.z);
      c.input.yaw = yaw;
      c.input.pitch = pitch;
      c.input.zoom = zoom;
    }, { pos, yaw, pitch, zoom });
    await settle();
  };

  try {
    await t.ready();
    const loadMs = await settle();
    const s = await stats();
    const view0 = await t.eval(() => window.__client.settings.viewDistance);
    console.log(`streamed in ${loadMs} ms after ready: ${JSON.stringify(s)}`);
    check(s.mode === 'workers', `chunk jobs run in ${s.mode} mode`);
    check(s.loaded >= 9 && s.meshed >= 9, `${s.loaded} chunks loaded, ${s.meshed} meshed (view distance ${view0})`);
    check(s.triangles > 1000, `${s.triangles} triangles in ${s.meshed} chunk meshes (${Math.round(s.triangles / s.meshed)} per chunk)`);
    const ring = await t.eval(() => {
      const c = window.__client;
      const p = c.game.player.pos;
      const pcx = Math.floor(p.x / 32);
      const pcz = Math.floor(p.z / 32);
      const r = c.settings.viewDistance;
      let missing = 0;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= r * r && !c.terrain.isChunkMeshed(pcx + dx, pcz + dz)) missing++;
      return { missing, world: c.game.world.chunks.size };
    });
    check(ring.missing === 0, `every chunk within the view distance is meshed (${ring.world} chunks in the world)`);

    const spawn = await t.eval(() => ({ ...window.__client.game.player.pos }));

    // 1. Day, from above.
    await t.eval(() => window.__dbg.setTime(0.5));
    await view({ x: spawn.x, y: spawn.y + 26, z: spawn.z }, 0.6, -0.75, 22);
    console.log('screenshot', await t.shot('terrain-day-above'));
    const draw = await t.eval(() => {
      const c = window.__client.render.ctx;
      return { calls: c.renderer.info.render.calls, meshes: c.scene.getObjectByName('terrain').children.length, drawn: c.renderer.info.render.triangles };
    });
    check(draw.calls > 0 && draw.calls < draw.meshes, `frustum culling: ${draw.calls} draw calls for ${draw.meshes} chunk meshes (${draw.drawn} triangles drawn)`);

    // 2. At water level: walk outwards from the spawn until the ground drops below the sea.
    const shore = await t.eval((sea) => {
      const gen = window.__client.game.world.generator;
      const p = window.__client.game.player.pos;
      for (let r = 4; r < 400; r += 2) {
        for (let a = 0; a < 16; a++) {
          const dx = Math.cos((a / 16) * Math.PI * 2);
          const dz = Math.sin((a / 16) * Math.PI * 2);
          const x = Math.floor(p.x + dx * r);
          const z = Math.floor(p.z + dz * r);
          if (gen.surfaceHeight(x, z) <= sea - 4) return { x: x - dx * 10 + 0.5, z: z - dz * 10 + 0.5, yaw: Math.atan2(-dx, -dz) };
        }
      }
      return null;
    }, SEA_LEVEL);
    check(shore !== null, 'found open water near the spawn');
    if (shore) {
      await view({ x: shore.x, y: SEA_LEVEL + 1.5, z: shore.z }, shore.yaw, -0.12, 7);
      console.log('screenshot', await t.shot('terrain-water'));
      await view({ x: shore.x, y: SEA_LEVEL + 9, z: shore.z }, shore.yaw, -0.5, 14);
      console.log('screenshot', await t.shot('terrain-water-above'));
      // The simulation is frozen, so anything that changes between two frames is shader animation.
      const clip = { x: 700, y: 330, width: 240, height: 120 };
      const first = await t.page.screenshot({ clip });
      await t.page.waitForTimeout(700);
      await frames(2);
      const second = await t.page.screenshot({ clip });
      check(!first.equals(second), 'the water surface animates while the simulation is paused');
    }

    // 3. Night with torches and lanterns placed through the world API.
    await view({ x: spawn.x, y: spawn.y + 5, z: spawn.z }, 0.6, -0.55, 14);
    await t.eval(() => window.__dbg.setTime(0));
    await frames(2);
    const before = await stats();
    const lights = await t.eval(() => {
      const c = window.__client;
      const w = c.game.world;
      const p = c.game.player.pos;
      const B = { TORCH: 128, LANTERN: 129 };
      const spots = [[-5, -4, B.TORCH], [4, -6, B.LANTERN], [7, 3, B.TORCH], [-3, 6, B.LANTERN], [0, -11, B.TORCH]];
      let placed = 0;
      for (const [dx, dz, id] of spots) {
        const x = Math.floor(p.x) + dx;
        const z = Math.floor(p.z) + dz;
        if (w.setBlock(x, w.surfaceY(x, z), z, id)) placed++;
      }
      return { placed, pending: c.terrain.stats().pending };
    });
    check(lights.placed === 5, `placed ${lights.placed} light blocks`);
    check(lights.pending > 0, `edits queued ${lights.pending} chunk remesh(es)`);
    let remeshFrames = 0;
    while ((await stats()).pending > 0 && remeshFrames < 60) {
      await frames(1);
      remeshFrames++;
    }
    const after = await stats();
    check(remeshFrames <= 3, `light edits were remeshed and uploaded within ${remeshFrames} frame(s)`);
    check(after.triangles > before.triangles, `remesh added geometry (${before.triangles} -> ${after.triangles} triangles)`);
    await frames(2);
    console.log('screenshot', await t.shot('terrain-night-lights'));

    // 4. Day again: dig a pit and build a small roofed shelter to show edits and sky exposure.
    await t.eval(() => window.__dbg.setTime(0.5));
    const dug = await t.eval(() => {
      const c = window.__client;
      const w = c.game.world;
      const p = c.game.player.pos;
      const px = Math.floor(p.x);
      const pz = Math.floor(p.z);
      let changed = 0;
      // Pit: 4x4 wide, 7 deep, on the slope to the left of the camera.
      for (let dx = -12; dx <= -9; dx++) {
        for (let dz = 0; dz <= 3; dz++) {
          const top = w.surfaceY(px + dx, pz + dz) - 1;
          for (let y = top; y > top - 7; y--) if (w.setBlock(px + dx, y, pz + dz, 0)) changed++;
        }
      }
      // Shelter: stone walls and roof, open towards the camera.
      const STONE_BRICKS = 99;
      const base = w.surfaceY(px + 8, pz - 6);
      for (let dx = 5; dx <= 11; dx++) {
        for (let dz = -10; dz <= -4; dz++) {
          for (let y = base; y <= base + 4; y++) {
            const wall = dx === 5 || dx === 11 || dz === -10;
            if ((wall || y === base + 4) && w.setBlock(px + dx, y, pz + dz, STONE_BRICKS)) changed++;
          }
        }
      }
      return changed;
    });
    check(dug > 100, `changed ${dug} blocks`);
    const editMs = await settle();
    console.log(`edits remeshed in ${editMs} ms`);
    console.log('screenshot', await t.shot('terrain-dig'));

    // 5. One of everything: plants, liquids, glass, crystals and a tree, at dusk.
    const stage = await t.eval(() => {
      const c = window.__client;
      const w = c.game.world;
      const p = c.game.player.pos;
      const ox = Math.floor(p.x) + 40;
      const oz = Math.floor(p.z) + 30;
      const B = {
        STONE_BRICKS: 99, GRASS: 4, BASALT: 16, WATER: 10, LAVA: 11, GLASS: 107, TALL_GRASS: 70, FLOWER_RED: 71, FLOWER_YELLOW: 72,
        FLOWER_BLUE: 73, FERN: 74, GLOWSHROOM: 78, MOONPETAL: 90, TORCH: 128, LANTERN: 129, CRYSTAL_BLUE: 66, CRYSTAL_VIOLET: 68,
        AETHER_CRYSTAL: 38, OAK_LOG: 48, OAK_LEAVES: 49,
      };
      let top = 0;
      for (let dx = -7; dx <= 7; dx++) for (let dz = -9; dz <= 2; dz++) top = Math.max(top, w.surfaceY(ox + dx, oz + dz));
      const set = (dx, dy, dz, id) => w.setBlock(ox + dx, top + dy, oz + dz, id);
      for (let dx = -7; dx <= 7; dx++) {
        for (let dz = -9; dz <= 2; dz++) {
          set(dx, -1, dz, B.STONE_BRICKS);
          set(dx, 0, dz, dz >= -4 ? B.GRASS : B.BASALT);
          for (let dy = 1; dy <= 8; dy++) set(dx, dy, dz, 0);
        }
      }
      const plants = [B.TALL_GRASS, B.FLOWER_RED, B.TALL_GRASS, B.FLOWER_YELLOW, B.FERN, B.FLOWER_BLUE, B.TALL_GRASS, B.GLOWSHROOM, B.MOONPETAL, B.TALL_GRASS, B.FERN];
      plants.forEach((id, i) => set(i - 5, 1, -3, id));
      for (let dx = -6; dx <= 6; dx += 2) set(dx, 1, -1, B.TALL_GRASS);
      for (let dx = -6; dx <= -3; dx++) for (let dz = -7; dz <= -5; dz++) set(dx, 0, dz, B.LAVA);
      for (let dx = 3; dx <= 6; dx++) for (let dz = -7; dz <= -5; dz++) set(dx, 0, dz, B.WATER);
      for (let dx = -1; dx <= 1; dx++) for (let dy = 1; dy <= 3; dy++) set(dx, dy, -6, B.GLASS);
      set(-2, 1, -8, B.CRYSTAL_BLUE);
      set(-2, 2, -8, B.CRYSTAL_BLUE);
      set(0, 1, -8, B.CRYSTAL_VIOLET);
      set(2, 1, -8, B.AETHER_CRYSTAL);
      set(7, 1, -4, B.TORCH);
      for (let dy = 1; dy <= 4; dy++) set(-7, dy, -2, B.OAK_LOG);
      for (let dx = -9; dx <= -5; dx++) for (let dz = -4; dz <= 0; dz++) for (let dy = 4; dy <= 5; dy++) if (dx !== -7 || dz !== -2 || dy === 5) set(dx, dy, dz, B.OAK_LEAVES);
      return { x: ox + 0.5, y: top + 1, z: oz + 1.5 };
    });
    await t.eval(() => window.__dbg.setTime(0.236));
    await view(stage, 0, -0.42, 7.5);
    console.log('screenshot', await t.shot('terrain-showcase'));

    // 6. Streaming follows the view distance and the player; time the layer's share of each frame while it does.
    await t.eval(() => {
      const c = window.__client;
      c.game.paused = false;
      c.settings.viewDistance = 3;
    });
    await frames(2);
    await settle();
    const small = await stats();
    check(small.loaded < s.loaded, `view distance 3 keeps ${small.loaded} chunks loaded (${small.meshed} meshed)`);
    await t.eval(() => {
      const c = window.__client;
      const layer = c.terrain;
      const update = layer.update;
      const timing = (window.__terrainTiming = { frames: 0, total: 0, max: 0, slow: 0 });
      layer.update = function (dt, ctx) {
        const t0 = performance.now();
        update.call(this, dt, ctx);
        const ms = performance.now() - t0;
        timing.frames++;
        timing.total += ms;
        if (ms > timing.max) timing.max = ms;
        if (ms > 4) timing.slow++;
      };
      c.settings.viewDistance = 7;
      window.__dbg.teleport(4000.5, 150, -2600.5);
    });
    await frames(2);
    const restreamMs = await settle();
    const far = await t.eval(() => {
      const c = window.__client;
      return {
        meshed: c.terrain.isChunkMeshed(Math.floor(4000 / 32), Math.floor(-2600 / 32)), old: c.terrain.isChunkMeshed(0, 0),
        world: c.game.world.chunks.size, timing: window.__terrainTiming, ...c.terrain.stats(),
      };
    });
    check(far.meshed && !far.old && far.world === far.loaded, `after a long teleport the new area is meshed and the old one unloaded (${far.loaded} loaded, ${far.meshed} meshed in ${restreamMs} ms)`);
    const mean = far.timing.total / far.timing.frames;
    console.log(`terrain update while streaming: mean ${mean.toFixed(2)} ms, max ${far.timing.max.toFixed(2)} ms, ${far.timing.slow} of ${far.timing.frames} frames over 4 ms`);
    check(mean < 4, `main-thread terrain work averages ${mean.toFixed(2)} ms per frame while streaming`);

    // 7. A second game without Web Workers: the old game's workers are disposed and jobs run on the main thread.
    await t.eval(() => {
      const c = window.__client;
      c.settings.viewDistance = 3;
      window.Worker = undefined;
      c.startGame({ seed: 99, character: { name: 'Fallback', classKey: 'vanguard' } });
    });
    await t.ready();
    await settle();
    const fallback = await stats();
    check(fallback.mode === 'main' && fallback.meshed >= 9, `without workers the main thread streams the world (${fallback.loaded} loaded, ${fallback.meshed} meshed)`);

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 800) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('terrain-fail'));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
