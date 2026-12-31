/**
 * Building end-to-end check: build mode, breaking, placing, chests and signs, driven with the real keyboard and mouse.
 * Run after `npm run build`:  node tests/e2e/building.cjs
 */
const { launch } = require('./harness.cjs');

let failed = false;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) failed = true;
};

const center = (t, selector) => t.eval((s) => {
  const el = document.querySelector(s);
  if (!el) return null;
  el.scrollIntoView({ block: 'nearest' });
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, selector);

async function until(t, fn, arg, timeout = 20000, polling = 100) {
  try {
    await t.page.waitForFunction(fn, arg, { timeout, polling });
    return true;
  } catch {
    return false;
  }
}

async function press(t, code) {
  await t.page.keyboard.press(code, { delay: 250 });
  await t.wait(400);
}

/** Click a mouse button the way a slow frame rate needs it: down until the game has seen it, then up again. */
async function clickButton(t, button) {
  const action = button === 'left' ? 'attack' : 'special';
  await t.page.mouse.down({ button });
  await until(t, (a) => window.__client.game.input.held[a] || window.__client.ui.isBlocking(), action, 8000);
  await t.page.mouse.up({ button });
  await until(t, (a) => !window.__client.game.input.held[a], action, 8000);
  await t.wait(200);
}

const state = (t) => t.eval(() => {
  const g = window.__client.game;
  const p = g.player;
  const b = g.building;
  return {
    on: b.isBuildMode(p), target: b.target(p) && { ...b.target(p) }, place: b.placement(p) && { ...b.placement(p) }, selected: b.selected(p),
    planks: g.items.count(p, 'planks_oak'), dirt: g.items.count(p, 'dirt'), chests: g.items.count(p, 'chest'), signs: g.items.count(p, 'sign'),
    zoom: window.__client.input.zoom,
  };
});
const blockAt = (t, at) => t.eval((b) => window.__client.game.world.getBlock(b.x, b.y, b.z), at);
/** Turn the camera and wait until the crosshair has settled on a block. */
async function look(t, yaw, pitch) {
  await t.eval(([a, b]) => {
    window.__client.input.yaw = a;
    window.__client.input.pitch = b;
    window.__aim = '';
  }, [yaw, pitch]);
  await t.wait(300);
  await until(t, () => {
    const { game } = window.__client;
    const now = JSON.stringify([game.input.aimOrigin, game.input.aimDir]);
    const still = now === window.__aim && (!game.building.isBuildMode(game.player) || game.building.target(game.player) !== null);
    window.__aim = now;
    return still;
  }, null, 8000, 400);
}

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard', settings: { quality: 'low', viewDistance: 5 } });
  try {
    await t.ready();

    // --- out of the town's protection, onto level ground -------------------------------------------------
    const spot = await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      window.__dbg.setTime(0.42);
      const gen = g.world.generator;
      const inTown = g.building.editBlocker(p, Math.floor(p.pos.x), Math.floor(p.pos.y) - 1, Math.floor(p.pos.z));
      let best = null;
      for (let r = 60; r < 200; r += 6) {
        for (let a = 0; a < 24; a++) {
          const x = Math.round(Math.cos((a / 12) * Math.PI) * r);
          const z = Math.round(Math.sin((a / 12) * Math.PI) * r);
          if (gen.poisInArea(x - 60, z - 60, x + 60, z + 60).some((q) => Math.hypot(q.x - x, q.z - z) < q.radius + 8)) continue;
          const h = gen.surfaceHeight(x, z);
          let rough = h < 65 ? 99 : 0;
          for (let d = -5; d <= 5; d++) rough += Math.abs(gen.surfaceHeight(x + d, z) - h) + Math.abs(gen.surfaceHeight(x, z + d) - h);
          if (!best || rough < best.rough) best = { x, z, y: h + 1, rough };
        }
      }
      window.__dbg.teleport(best.x + 0.5, best.y + 1, best.z + 0.5);
      return { ...best, inTown };
    });
    check(!!spot.inTown, `the town is protected (${spot.inTown})`);
    await until(t, (s) => window.__client.terrain.isReady() && window.__client.game.world.isLoaded(s.x, s.z), spot, 60000);
    await t.wait(1500);
    await t.eval((s) => {
      const g = window.__client.game;
      const p = g.player;
      // Clear the growth and trees off the building site.
      for (let dx = -6; dx <= 6; dx++) for (let dz = -6; dz <= 6; dz++) for (let y = 1; y < 14; y++) {
        const by = s.y - 1 + y;
        g.world.setBlock(s.x + dx, by, s.z + dz, 0);
      }
      window.__dbg.teleport(s.x + 0.5, s.y, s.z + 0.5);
      p.inventory.slots.fill(null);
      p.inventory.quick.fill(null);
      for (const [key, n] of [['stone_pickaxe', 1], ['iron_pickaxe', 1], ['planks_oak', 20], ['cobblestone', 12], ['chest', 1], ['sign', 1], ['torch', 5], ['glass', 6], ['health_potion', 3]]) {
        if (g.items.giveKey(p, key, n) > 0) console.log(`no item ${key}`);
      }
    }, spot);
    await look(t, 0, -0.45);
    await t.page.mouse.move(640, 300);
    await t.wait(800);

    // --- build mode -------------------------------------------------------------------------------------
    await press(t, 'KeyB');
    await until(t, () => window.__client.game.building.placement(window.__client.game.player) !== null, null, 8000);
    let s = await state(t);
    check(s.on && s.selected === 'planks_oak', `B turns build mode on (${JSON.stringify(s)})`);
    check(!!s.target && !!s.place && s.place.reason === null, 'a block and a free cell are targeted');
    check(await t.eval(() => !document.querySelector('.ra-build-bar').hidden && document.querySelectorAll('.ra-build-cell:not([hidden])').length === 6), 'the build bar lists the carried blocks');
    await t.shot('building-mode');

    // --- break ------------------------------------------------------------------------------------------
    const dug = s.target;
    const before = await blockAt(t, dug);
    await t.page.mouse.down();
    const ring = await until(t, () => !document.querySelector('.ra-build-ring').hidden, null, 6000);
    const gone = await until(t, (b) => window.__client.game.world.getBlock(b.x, b.y, b.z) === 0, dug);
    await t.page.mouse.up();
    await t.wait(400);
    const after = await state(t);
    check(before !== 0 && gone, `holding the left button breaks the block (${before} at ${dug.x},${dug.y},${dug.z})`);
    check(ring, 'the break ring shows');
    check(after.dirt > s.dirt, 'its drop is in the pack');

    // --- place ------------------------------------------------------------------------------------------
    await look(t, 0.5, -0.4);
    s = await state(t);
    await clickButton(t, 'right');
    check((await blockAt(t, s.place)) === s.place.blockId && (await state(t)).planks < s.planks, 'the right button places planks and uses them up');
    await look(t, 0.75, -0.4);
    await clickButton(t, 'right');

    // --- choosing -----------------------------------------------------------------------------------------
    await t.page.mouse.wheel(0, 120);
    await t.wait(800);
    let now = await state(t);
    check(now.selected === 'cobblestone' && now.zoom === s.zoom, `the wheel chooses the next block and leaves the camera alone (${now.selected})`);
    await press(t, 'Digit3');
    now = await state(t);
    check(now.selected === 'chest', `number keys choose a block (${now.selected})`);

    // --- a chest ------------------------------------------------------------------------------------------
    await look(t, -0.6, -0.62);
    const chestAt = (await state(t)).place;
    await clickButton(t, 'right');
    check((await blockAt(t, chestAt)) === 135, 'a chest stands where the preview was');
    await press(t, 'KeyB');
    check(!(await state(t)).on, 'B turns build mode off again');

    // --- open the chest and move things -------------------------------------------------------------------
    const focus = await until(t, () => window.__client.game.focus?.kind === 'chest', null, 5000);
    check(focus, 'the chest is in focus');
    await press(t, 'KeyE');
    check(await until(t, () => window.__client.ui.isOpen('chest')), 'E opens the chest window');
    const potion = await t.eval(() => window.__client.game.player.inventory.slots.findIndex((q) => q?.key === 'health_potion'));
    const from = await center(t, `[data-store="pack:${potion}"]`);
    await t.page.mouse.click(from.x, from.y);
    await t.wait(800);
    const contents = () => t.eval((c) => window.__client.game.building.container(c.x, c.y, c.z).map((q) => q && `${q.key}x${q.count}`), chestAt);
    check((await contents())[0] === 'health_potionx3', 'clicking a stack stores it');
    const cob = await t.eval(() => window.__client.game.player.inventory.slots.findIndex((q) => q?.key === 'cobblestone'));
    const a = await center(t, `[data-store="pack:${cob}"]`);
    const b = await center(t, '[data-store="chest:9"]');
    await t.page.mouse.move(a.x, a.y);
    await t.page.mouse.down();
    await t.page.mouse.move(a.x - 14, a.y + 6, { steps: 3 });
    await t.page.mouse.move(b.x, b.y, { steps: 6 });
    await t.wait(200);
    await t.page.mouse.up();
    await t.wait(800);
    check((await contents())[9] === 'cobblestonex12', 'dragging puts a stack in the chosen slot');
    check(await t.eval(() => window.__client.game.items.count(window.__client.game.player, 'cobblestone') === 0), 'and it left the pack');
    await t.page.mouse.move(640, 700);
    await t.wait(200);
    await t.shot('building-chest');
    const close = await center(t, '.ra-window[data-panel="chest"] .ra-window-close');
    await t.page.mouse.click(close.x, close.y);
    check(await until(t, () => !window.__client.ui.isBlocking(), null, 5000), 'the window closes');
    await t.wait(400);

    // --- write a sign ---------------------------------------------------------------------------------------
    await press(t, 'KeyB');
    await t.eval(() => window.__client.game.building.select(window.__client.game.player, 'sign'));
    await look(t, 0.1, -0.5);
    const signAt = (await state(t)).place;
    await clickButton(t, 'right');
    check(await until(t, () => window.__client.ui.isOpen('sign'), null, 6000), 'a new sign asks for its text');
    await t.wait(300);
    await t.page.keyboard.type('Bramble Camp\nmind the pit', { delay: 20 });
    await t.wait(300);
    await t.shot('building-sign-window');
    const write = await center(t, '[data-act="write"]');
    await t.page.mouse.click(write.x, write.y);
    await until(t, () => !window.__client.ui.isOpen('sign'), null, 5000);
    check((await t.eval((q) => window.__client.game.building.signText(q.x, q.y, q.z), signAt)) === 'Bramble Camp\nmind the pit', 'the sign keeps what was typed');

    // --- cracks and a refused placement ------------------------------------------------------------------------
    await t.eval((q) => {
      const g = window.__client.game;
      g.building.select(g.player, 'planks_oak');
      g.world.setBlock(q.x, q.y, q.z, 0);
      for (let dx = -1; dx <= 1; dx++) for (let y = 0; y < 2; y++) g.world.setBlock(q.x + dx, q.y + y, q.z, 112);
    }, signAt);
    await t.wait(600);
    await t.page.mouse.down();
    await until(t, () => (window.__client.game.building.breaking(window.__client.game.player)?.progress ?? 0) > 0.55, null, 15000);
    await t.shot('building-cracks');
    await t.page.mouse.up();
    // Looking straight down over the right shoulder, from the edge of the next cell.
    await t.eval((q) => window.__dbg.teleport(q.x + 0.9, q.y, q.z + 0.5), spot);
    await look(t, 0, -1.4);
    await t.wait(800);
    s = await state(t);
    check(!!s.place && s.place.reason !== null, `building under your own feet is refused (${s.place?.reason})`);
    await t.shot('building-refused');

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? `: ${errors.slice(0, 5).join(' | ')}` : ''}`);
  } catch (err) {
    console.error(err);
    failed = true;
    await t.shot('building-failure').catch(() => {});
  } finally {
    await t.close();
  }
  process.exit(failed ? 1 : 0);
})();
