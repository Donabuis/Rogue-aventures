/**
 * Living places in a real browser: a camp fills when the player comes near and is cleared, the town waystone is
 * attuned with the real interact key and opens the travel window, travel works, and a rune stone can be read.
 * Run after `npm run build`.
 */
const { launch, FAST } = require('./harness.cjs');

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard', settings: FAST });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  const until = (fn, arg, timeout = 60000) => t.page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);

  /** Stand beside a block, look at it and wait until the game offers the interaction. */
  const face = async (block, kind) => {
    await t.eval((b) => window.__dbg.teleport(b.x + 0.5, b.y + 3, b.z + 3.5), block);
    await until((b) => window.__client.game.world.isLoaded(b.x, b.z), block);
    await t.eval((b) => {
      const g = window.__client.game;
      const at = g.physics.findStandable(b.x, b.z + 2, b.y + 2) || { x: b.x + 0.5, y: b.y, z: b.z + 2.5 };
      window.__dbg.teleport(at.x, at.y, at.z);
    }, block);
    // The crosshair ray starts at the camera behind the shoulder: turn until it meets the block, as a player would.
    for (let i = 0; i < 25; i++) {
      const offered = await t.eval(({ b, k }) => {
        const g = window.__client.game;
        if (g.focus && g.focus.kind === k) return true;
        const o = g.input.aimOrigin;
        const d = { x: b.x + 0.5 - o.x, y: b.y + 0.5 - o.y, z: b.z + 0.5 - o.z };
        window.__client.input.yaw = Math.atan2(-d.x, -d.z);
        window.__client.input.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
        return false;
      }, { b: block, k: kind });
      if (offered) return true;
      await t.wait(300);
    }
    return false;
  };
  const press = async (panel) => {
    await t.page.keyboard.press('KeyE', { delay: 250 });
    return until((id) => window.__client.ui.isOpen(id), panel, 20000);
  };

  try {
    await t.ready();
    // Collect what stands in the starting land.
    const land = await t.eval(() => {
      const g = window.__client.game;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      g.player.vitals.hp = g.player.stats.final.maxHp;
      const gen = g.world.generator;
      const zone = gen.zoneAt(0, 0);
      const pois = gen.poisInArea(-200, -200, 200, 200).filter((p) => p.zoneId === zone.id);
      const find = (type, marker) => {
        const near = pois.filter((p) => type.includes(p.type)).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
        if (!near) return null;
        const markers = gen.poiDetail(near.id).markers;
        const m = markers.find((k) => k.type === marker);
        return { ...near, markers, block: m ? { x: Math.floor(m.x), y: m.y - 1, z: Math.floor(m.z) } : null };
      };
      return { camp: find(['camp'], 'chest'), town: find(['town', 'village'], 'waystone'), way: find(['waystone'], 'waystone'), rune: find(['landmark', 'ruin'], 'lore') };
    });
    const { camp, town, way, rune } = land;
    const expected = camp.markers.filter((m) => m.type === 'spawner').reduce((n, m) => n + (m.n || 1), 0);

    // --- the camp. An observer that nothing can hurt or find, so the count stays what the camp made it.
    await t.eval((c) => {
      const g = window.__client.game;
      g.combat.applyStatus(null, g.player, 'stealth', { duration: 600 });
      window.__dbg.setTime(0.4);
      window.__dbg.teleport(c.x + 0.5, c.y + 9, c.z + 13.5);
    }, camp);
    const filled = await until(({ id, n }) => {
      const s = window.__client.game.places.status(id);
      const alive = window.__client.game.entities.ofKind('creature').filter((e) => (e.creature.spawnId || '').startsWith(`place:${id}#`));
      return s && s.total === n && alive.length === n;
    }, { id: camp.id, n: expected });
    check(filled, `${camp.name} holds the ${expected} creatures its markers ask for`);
    await t.eval((c) => {
      const g = window.__client.game;
      const at = g.physics.findStandable(c.x, c.z + 11, c.y + 6) || { x: c.x, y: c.y + 2, z: c.z + 11 };
      window.__dbg.teleport(at.x, at.y, at.z);
      window.__client.input.yaw = 0;
      window.__client.input.pitch = -0.25;
    }, camp);
    await until((id) => window.__client.game.places.tracked()?.poiId === id, camp.id);
    await t.wait(3000);
    check(await t.eval(() => /0 \/ \d+ defeated/.test(document.querySelector('.ra-pl-tracker.ra-on .ra-pl-count')?.textContent ?? '')), 'progress notice shown');
    check(await t.eval(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2) === window.__client.canvas), 'mouse clicks still reach the game');
    console.log('screenshot', await t.shot('places-camp'));

    const cleared = await t.eval((id) => {
      const g = window.__client.game;
      const seen = { cleared: 0, banner: null };
      g.events.on('place:cleared', (e) => { if (e.poiId === id) seen.cleared++; });
      g.events.on('ui:banner', (e) => { if (/cleared/.test(e.title)) seen.banner = e.title; });
      const xp = g.player.player.xp + g.player.player.level * 10000;
      for (const e of g.entities.ofKind('creature')) {
        if ((e.creature.spawnId || '').startsWith(`place:${id}#`)) g.combat.dealDamage(g.player, e, { amount: 1e6, type: 'true' });
      }
      return { ...seen, flag: g.flags[`cleared:${id}`], now: g.places.isCleared(id), gained: g.player.player.xp + g.player.player.level * 10000 > xp };
    }, camp.id);
    check(cleared.cleared === 1 && cleared.flag === 1 && cleared.now && cleared.gained, `camp cleared once, flag set, rewarded ${JSON.stringify(cleared)}`);
    check(!!cleared.banner && await until((name) => document.querySelector('.ra-banner:not([hidden]) .ra-banner-title')?.textContent === name, cleared.banner, 20000), 'clear banner shown');
    await t.wait(700);
    console.log('screenshot', await t.shot('places-cleared'));

    // --- waystones: attune the wayside one, then the town's, with the real key.
    check(await face(way.block, 'waystone') && await press('travel'), 'wayside waystone opens the travel window');
    await t.eval(() => window.__client.ui.closePanel('travel'));
    check(await face(town.block, 'waystone'), 'town waystone in focus');
    check(await press('travel'), 'interact key opens the travel window');
    const at = await t.eval((id) => {
      const g = window.__client.game;
      return { attuned: g.places.isAttuned(g.player, id), respawn: g.player.player.respawn, rows: document.querySelectorAll('.ra-pl-row').length };
    }, town.id);
    check(at.attuned && at.rows === 2 && Math.hypot(at.respawn.x - town.block.x, at.respawn.z - town.block.z) < 6, `attuned, respawn moved, ${at.rows} waystones listed`);
    await t.wait(6000);
    // The way out of the last fight must have cooled down before a journey can start.
    await until(() => !document.querySelector('.ra-pl-row button')?.disabled, null, 30000);
    console.log('screenshot', await t.shot('places-travel'));
    await t.page.click(`.ra-pl-row[data-poi="${way.id}"] button`);
    check(await until(() => document.querySelector('.ra-pl-channel.ra-on') !== null, null, 10000), 'travel channel shown');
    check(await until((w) => {
      const g = window.__client.game;
      return Math.hypot(g.player.pos.x - w.x, g.player.pos.z - w.z) < 6 && g.player.body.onGround;
    }, way.block), 'arrived beside the other waystone');

    // --- and back again from the world map
    await t.wait(1500);
    await t.eval(() => window.__client.ui.openPanel('map'));
    await until(() => /,0$/.test(document.querySelector('.ra-map-canvas')?.dataset.view ?? ''), null, 30000);
    const spot = await t.eval((p) => {
      const canvas = document.querySelector('.ra-map-canvas');
      const [cx, cz, scale] = canvas.dataset.view.split(',').map(Number);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + r.width / 2 + (p.x - cx) * scale, y: r.top + r.height / 2 + (p.z - cz) * scale };
    }, town);
    await t.page.mouse.click(spot.x, spot.y);
    check(await until(() => document.querySelector('[data-act="mapaction"]')?.textContent === 'Travel here', null, 10000), 'map offers travel to the town');
    await t.page.click('[data-act="mapaction"]');
    check(await until((w) => Math.hypot(window.__client.game.player.pos.x - w.x, window.__client.game.player.pos.z - w.z) < 6, town.block), 'travelled from the map');

    // --- a rune stone
    if (rune && rune.block) {
      check(await face(rune.block, 'rune') && await press('inscription'), 'rune stone opens the reading window');
      await t.wait(800);
      console.log('screenshot', await t.shot('places-rune'));
      check(await t.eval(() => window.__client.game.places.lore().length) === 1, 'inscription recorded');
      await t.eval(() => window.__client.ui.closePanel('inscription'));
      await t.eval(() => window.__client.ui.openPanel('journal', { tab: 'inscriptions' }));
      check(await until(() => document.querySelector('.ra-pl-entry') !== null, null, 10000), 'journal lists it');
      await t.wait(500);
      console.log('screenshot', await t.shot('places-journal'));
    }

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 1500) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('places-fail'));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
