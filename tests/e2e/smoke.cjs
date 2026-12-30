/** Smoke test: the game boots, terrain loads, the player can walk, nothing throws. Run after `npm run build`. */
const { launch } = require('./harness.cjs');

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337' });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  try {
    await t.ready();
    const before = await t.eval(() => ({ ...window.__client.game.player.pos }));
    await t.page.keyboard.down('KeyW');
    await t.page.waitForTimeout(300);
    await t.step(120);
    await t.page.keyboard.up('KeyW');
    const after = await t.eval(() => ({ ...window.__client.game.player.pos }));
    const moved = Math.hypot(after.x - before.x, after.z - before.z);
    check(moved > 3, `player walked ${moved.toFixed(1)} blocks`);
    const info = await t.eval(() => ({
      chunks: window.__client.game.world.chunks.size,
      entities: window.__client.game.entities.count,
      tris: window.__client.render.ctx.renderer.info.render.triangles,
      fps: window.__client.fps,
    }));
    check(info.chunks >= 9, `${info.chunks} chunks loaded`);
    check(info.tris > 1000, `${info.tris} triangles drawn`);
    console.log('info', JSON.stringify(info));
    console.log('screenshot', await t.shot('smoke'));
    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 800) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('smoke-fail'));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
