/**
 * Visual tour: boots the built game and screenshots a list of places.
 * Usage: node tests/e2e/tour.cjs [seed] [spot ...]   where spot = name:x:z[:dayTime[:yaw[:pitch[:zoom]]]]
 * With no spots it visits the spawn by day and night and a few distant lands.
 */
const { launch } = require('./harness.cjs');

const seed = process.argv[2] || '1337';
const spots = process.argv.slice(3).map((s) => {
  const [name, x, z, time, yaw, pitch, zoom] = s.split(':');
  return { name, x: Number(x), z: Number(z), time: time ? Number(time) : 0.45, yaw: Number(yaw || 0.6), pitch: Number(pitch || -0.35), zoom: Number(zoom || 10) };
});
if (!spots.length) {
  spots.push(
    { name: 'spawn-day', x: 0.5, z: 0.5, time: 0.42, yaw: 0.6, pitch: -0.3, zoom: 9 },
    { name: 'spawn-dusk', x: 0.5, z: 0.5, time: 0.74, yaw: 2.4, pitch: -0.25, zoom: 9 },
    { name: 'east-630', x: 630, z: 0, time: 0.5, yaw: 0.6, pitch: -0.4, zoom: 14 },
    { name: 'north-840', x: 0, z: -840, time: 0.5, yaw: 0.6, pitch: -0.4, zoom: 14 },
  );
}

(async () => {
  const t = await launch({ query: `autostart=1&seed=${seed}` });
  try {
    await t.ready();
    for (const s of spots) {
      const info = await t.eval(async (spot) => {
        const c = window.__client;
        const g = c.game;
        const gen = g.world.generator;
        const y = gen.surfaceHeight(Math.floor(spot.x), Math.floor(spot.z)) + 1;
        window.__dbg.teleport(spot.x, Math.max(y, 65), spot.z);
        window.__dbg.setTime(spot.time);
        c.input.yaw = spot.yaw;
        c.input.pitch = spot.pitch;
        c.input.zoom = spot.zoom;
        const zone = gen.zoneAt(spot.x, spot.z);
        return { zone: zone.name, biome: zone.biome, level: zone.level, y };
      }, s);
      await t.page.waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending < 40, null, { timeout: 120000 }).catch(() => {});
      await t.step(90);
      await t.page.waitForTimeout(1500);
      const stats = await t.eval(() => ({ ...window.__client.terrain.stats(), fps: Math.round(window.__client.fps), pos: window.__client.game.player.pos, mode: window.__client.game.player.body.mode }));
      console.log(s.name, JSON.stringify(info), JSON.stringify(stats), await t.shot(`tour-${s.name}`));
    }
    const errors = await t.allErrors();
    console.log(errors.length ? `ERRORS: ${errors.join(' | ').slice(0, 2000)}` : 'no errors');
  } catch (e) {
    console.log('FAIL', e.message, (await t.allErrors()).join(' | ').slice(0, 1500));
  }
  await t.close();
})();
