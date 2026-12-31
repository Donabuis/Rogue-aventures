const { launch } = require('./harness.cjs');
(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337' });
  try {
    await t.ready();
    await t.page.waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending < 5, null, { timeout: 180000 }).catch(() => {});
    const info = await t.eval(() => {
      const c = window.__client, g = c.game, gen = g.world.generator;
      const out = {};
      const dump = (cx, cz, y, r) => { const rows = []; for (let z = cz - r; z <= cz + r; z++) { let s = ''; for (let x = cx - r; x <= cx + r; x++) s += g.world.getBlock(x, y, z).toString(36).padStart(3, ' '); rows.push(s); } return rows; };
      out.forge72 = dump(15, 0, 72, 7); out.forge73 = dump(15, 0, 73, 7); out.forge71 = dump(15, 0, 71, 7);
      out.plaza72 = dump(2, 2, 72, 9);
      const forest = [];
      for (let r = 60; r < 900 && forest.length < 4; r += 20) for (let a = 0; a < 6.28; a += 0.1) { const x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r); const bk = gen.biomeAt(x, z); if ((bk === 'forest' || bk === 'pinewood') && forest.length < 4) forest.push([bk, x, z, gen.surfaceHeight(x, z)]); }
      out.forest = forest;
      out.cliff = []; for (let y = 86; y < 98; y++) { let s = ''; for (let x = 258; x <= 274; x++) s += g.world.getBlock(x, y, 4).toString(36).padStart(3, ' '); out.cliff.push(y + ':' + s); }
      out.shore = []; for (let z = -72; z <= -54; z++) { let s = ''; for (let x = -4; x <= 20; x++) { const h = gen.surfaceHeight(x, z); s += (g.world.getBlock(x, h + 1, z) === 10 ? '~' : ' ') + (h % 100).toString().padStart(2, '0'); } out.shore.push(s); }
      out.stats = c.terrain.stats(); out.info = { ...c.render.ctx.renderer.info.render };
      return out;
    });
    for (const k of Object.keys(info)) console.log(k, Array.isArray(info[k]) ? '\n' + info[k].join('\n') : JSON.stringify(info[k]));
  } catch (e) { console.log('FAIL', e.message); }
  await t.close();
})();
