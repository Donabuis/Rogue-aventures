/**
 * A Warden fight in a real browser: wake the altar with the interact key, confirm, fight with real input,
 * finish the Warden, and choose a boon with a real click. Run after `npm run build`.
 */
const { launch } = require('./harness.cjs');

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard', settings: { quality: 'medium', viewDistance: 5 } });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  /** Turn the camera to a point, as a player would with the mouse. */
  const lookAt = (p, pitch) => t.eval(([to, down]) => {
    const c = window.__client;
    const me = c.game.player.pos;
    c.input.yaw = Math.atan2(-(to.x - me.x), -(to.z - me.z));
    c.input.pitch = down;
  }, [p, pitch]);

  try {
    await t.ready();
    // The lair of the starting land, taken from the generator the way the simulation does.
    const lair = await t.eval(() => {
      const g = window.__client.game;
      const gen = g.world.generator;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      g.time.dayTime = 0.42;
      const zone = gen.zoneById('z:0:0');
      const pois = gen.poisInArea(-200, -200, 200, 200).filter((p) => p.zoneId === zone.id);
      const poi = pois.find((p) => p.type === 'boss_lair');
      const markers = gen.poiDetail(poi.id).markers;
      const altar = markers.find((m) => m.type === 'boss');
      const gate = markers.find((m) => m.type === 'entrance');
      return { zoneId: zone.id, altar, gate, dungeon: pois.find((p) => p.type === 'dungeon').id };
    });
    console.log('lair', JSON.stringify(lair));

    // Level 6 in rare gear: comfortable, not trivial.
    await t.eval((d) => {
      const g = window.__client.game;
      const p = g.player;
      let xp = 0;
      for (let l = 1; l < 6; l++) xp += g.progression.xpToNext(l);
      g.progression.addXp(p, xp);
      for (const key of ['copper_sword', 'copper_shield']) {
        g.items.give(p, g.items.createGear(key, 6, 'rare', 5));
        const at = p.inventory.slots.findIndex((s) => s && s.key === key);
        if (at >= 0) g.items.equip(p, at);
      }
      g.flags[`cleared:${d}`] = 1;
    }, lair.dungeon);

    const dir = { x: lair.gate.x - lair.altar.x, z: lair.gate.z - lair.altar.z };
    const len = Math.hypot(dir.x, dir.z);
    const at = (n) => ({ x: lair.altar.x + (dir.x / len) * n, y: lair.altar.y + 1, z: lair.altar.z + (dir.z / len) * n });
    await t.eval((p) => window.__dbg.teleport(p.x, p.y, p.z), at(13));
    await t.page.waitForFunction((p) => window.__client.game.world.isLoaded(p.x, p.z), lair.altar, { timeout: 60000 });
    await t.eval((p) => window.__dbg.teleport(p.x, p.y, p.z), at(13));
    await lookAt(lair.altar, -0.12);
    await t.wait(9000);
    console.log('screenshot', await t.shot('wardens-lair'));

    // Walk up to the altar and press the real interact key.
    await t.eval((p) => window.__dbg.teleport(p.x, p.y, p.z), at(2.6));
    await lookAt(lair.altar, -0.3);
    await t.wait(1200);
    let focused = false;
    for (let i = 0; i < 12 && !focused; i++) {
      // The camera looks over the shoulder, so correct by what the crosshair ray misses.
      await t.eval((a) => {
        const c = window.__client;
        const { aimOrigin: o, aimDir: d } = c.game.input;
        const x = a.x - o.x;
        const y = a.y - 0.5 - o.y;
        const z = a.z - o.z;
        c.input.yaw += Math.atan2(-x, -z) - Math.atan2(-d.x, -d.z);
        c.input.pitch += Math.atan2(y, Math.hypot(x, z)) - Math.asin(d.y);
      }, lair.altar);
      await t.wait(700);
      focused = await t.eval(() => window.__client.game.focus && window.__client.game.focus.kind === 'boss_altar');
    }
    check(focused, 'the altar can be focused');
    await t.page.keyboard.press('KeyE', { delay: 250 });
    await t.page.waitForSelector('.ra-window[data-panel="warden-summon"]', { timeout: 8000 });
    console.log('screenshot', await t.shot('wardens-summon'));
    await t.page.click('.ra-wd-wake');
    await t.page.waitForFunction((z) => !!window.__client.game.wardens.activeWarden(z), lair.zoneId, { timeout: 8000 });
    check(true, 'confirming summons the Warden');
    await t.page.waitForFunction((z) => {
      const w = window.__client.game.wardens.activeWarden(z);
      return w && !w.visual.hidden;
    }, lair.zoneId, { timeout: 30000 });
    const start = await t.eval((z) => {
      const w = window.__client.game.wardens.activeWarden(z);
      return { id: w.id, name: w.name, hp: w.vitals.hp, level: w.creature.level };
    }, lair.zoneId);
    console.log('warden', JSON.stringify(start));

    // Fight for real: face it, swing, roll now and then. The player is topped up so the fight lasts.
    await t.page.mouse.move(640, 360);
    let shot = false;
    const used = new Set();
    for (let i = 0; i < 40; i++) {
      const s = await t.eval((z) => {
        const g = window.__client.game;
        const w = g.wardens.activeWarden(z);
        const p = g.player;
        p.vitals.hp = Math.max(p.vitals.hp, p.stats.final.maxHp * 0.6);
        if (!w) return null;
        window.__client.input.yaw = Math.atan2(-(w.pos.x - p.pos.x), -(w.pos.z - p.pos.z));
        window.__client.input.pitch = -0.18;
        const a = w.combat.action;
        return { dist: Math.hypot(w.pos.x - p.pos.x, w.pos.z - p.pos.z), ability: a && a.ability, windup: a && a.phase === 'windup' ? a.t : -1 };
      }, lair.zoneId);
      if (!s) break;
      if (s.ability) used.add(s.ability);
      if (!shot && s.windup > 0.05 && !/sweep|call/.test(s.ability) && s.dist > 4) {
        shot = true;
        console.log('screenshot', s.ability, await t.shot('wardens-fight'));
      }
      if (s.dist > 4.4) {
        await t.page.keyboard.down('KeyW');
        await t.wait(350);
        await t.page.keyboard.up('KeyW');
      } else {
        await t.page.mouse.down();
        await t.wait(160);
        await t.page.mouse.up();
        await t.wait(260);
      }
      if (i % 9 === 8) await t.page.keyboard.press('ControlLeft', { delay: 120 });
    }
    const mid = await t.eval((z) => {
      const w = window.__client.game.wardens.activeWarden(z);
      return w ? { hp: w.vitals.hp, bar: !document.querySelector('.ra-boss').hidden } : null;
    }, lair.zoneId);
    console.log('used', [...used].join(' '), JSON.stringify(mid));
    check(!!mid && mid.hp < start.hp, 'real attacks wound the Warden');
    check(!!mid && mid.bar, 'the boss bar is shown');
    check(used.size >= 2, 'the Warden uses several attacks');
    if (!shot) console.log('screenshot', await t.shot('wardens-fight'));

    await t.eval((z) => {
      const g = window.__client.game;
      g.combat.dealDamage(g.player, g.wardens.activeWarden(z), { amount: 1e7, type: 'true' });
    }, lair.zoneId);
    const won = await t.eval(([z, a]) => {
      const g = window.__client.game;
      const p = g.player.player;
      let lit = 0;
      for (let y = -6; y <= 8; y++) for (let x = -22; x <= 22; x++) for (let k = -22; k <= 22; k++) if (g.world.getBlock(Math.floor(a.x) + x, Math.floor(a.y) + y, Math.floor(a.z) + k) === 156) lit++;
      return { lit, liberated: p.liberated[z], flag: g.flags[`liberated:${z}`], jump: p.unlocks.doubleJump, offer: g.wardens.pendingBoon() };
    }, [lair.zoneId, lair.altar]);
    console.log('won', JSON.stringify(won));
    check(won.lit === 1, 'the beacon is lit');
    check(won.liberated === 1 && won.flag === 1, 'the land is liberated');
    check(won.jump === 1, 'the first land grants the double jump');

    await t.page.waitForSelector('.ra-wd-boon', { timeout: 15000 });
    await t.page.keyboard.press('Escape');
    await t.wait(600);
    check(await t.page.isVisible('.ra-wd-boon'), 'the choice cannot be dismissed with Escape');
    await t.page.hover('.ra-wd-boon:nth-child(2)');
    await t.wait(400);
    console.log('screenshot', await t.shot('wardens-boon'));
    await t.page.click('.ra-wd-boon:nth-child(2)');
    await t.wait(600);
    const chosen = await t.eval(() => ({ boons: window.__client.game.player.player.boons, open: window.__client.ui.isBlocking(), paused: window.__client.game.paused }));
    check(chosen.boons.length === 1 && chosen.boons[0] === won.offer.options[1], `the clicked boon is granted (${chosen.boons})`);
    check(!chosen.open && !chosen.paused, 'the game goes on');

    await t.eval(() => window.__client.ui.openPanel('journal', { tab: 'wardens' }));
    await t.wait(500);
    check(await t.page.isVisible('.ra-jr-card[data-warden="warden_orrowmane"][data-known="defeated"]'), 'the journal records the victory');
    console.log('screenshot', await t.shot('wardens-journal'));

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 1500) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('screenshot', await t.shot('wardens-error'));
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
