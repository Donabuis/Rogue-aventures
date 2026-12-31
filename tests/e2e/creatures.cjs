/**
 * Creature check: lets the ambient spawner populate the land around the player by day and at night,
 * in the starting meadow and in a second biome, reports what lives there, verifies that everything
 * stands on valid ground, and saves screenshots to look at.
 * Run after `npm run build`:  node tests/e2e/creatures.cjs
 */
const { launch } = require('./harness.cjs');

/** Centre of the pinewood east of the starting meadow in world 1337. */
const SECOND_BIOME = { x: 318, z: 61 };

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337' });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };

  /** Run the simulation for a while in slices, so the page stays responsive. */
  const simulate = async (seconds) => {
    for (let left = Math.round(seconds * 60); left > 0; left -= 300) await t.step(Math.min(300, left));
  };

  /** Who is alive within 120 blocks of the player, and is anyone floating, buried or badly sized? */
  const census = () => t.eval(() => {
    const g = window.__client.game;
    const p = g.player;
    const kinds = {};
    const problems = [];
    let total = 0;
    let hostile = 0;
    let elite = 0;
    let champion = 0;
    for (const e of g.entities.ofKind('creature')) {
      if (!e.creature || !e.body || (e.vitals && e.vitals.hp <= 0)) continue;
      if (Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) > 120) continue;
      total++;
      kinds[e.def] = (kinds[e.def] || 0) + 1;
      if (e.combat.team === 'hostile') hostile++;
      if (e.creature.rank === 'elite') elite++;
      if (e.creature.rank === 'champion') champion++;
      const b = e.body;
      const where = `${e.def} at ${e.pos.x.toFixed(1)},${e.pos.y.toFixed(1)},${e.pos.z.toFixed(1)}`;
      if (!g.world.isLoaded(e.pos.x, e.pos.z)) continue;
      if (!g.physics.isBoxFree(e.pos, b.radius * 0.8, b.height * 0.8)) problems.push(`${where} (${e.name}, ${e.ai.state}) is inside terrain`);
      const walker = b.gravityScale > 0;
      // A jump's apex and a step up a ledge are also airborne with no vertical speed, but only for an instant.
      if (walker && !b.onGround && !b.inWater && b.airTime > 1.5 && Math.abs(e.vel.y) < 0.01) problems.push(`${where} hangs in the air`);
      if (!walker && !b.canFly && e.age > 2 && !b.inWater) problems.push(`${where} is a fish out of water`);
      if (b.canFly && b.inWater && e.age > 2) problems.push(`${where} is a flyer in the water`);
      if (!e.visual || !(e.visual.scale > 0.3 && e.visual.scale < 3.2)) problems.push(`${where} has an odd scale`);
      if (![e.pos.x, e.pos.y, e.pos.z, e.yaw].every(Number.isFinite)) problems.push(`${where} has a broken transform`);
    }
    const zone = g.world.generator.zoneAt(p.pos.x, p.pos.z);
    return { zone: `${zone.name} (${zone.biome}, level ${zone.level}${zone.safe ? ', safe' : ''})`, total, hostile, elite, champion, kinds, problems };
  });

  const report = (label, c) => {
    const list = Object.entries(c.kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} x${n}`).join(', ');
    console.log(`${label}: ${c.total} creatures in ${c.zone}; ${c.hostile} hostile, ${c.elite} elite, ${c.champion} champion\n    ${list}`);
    check(c.problems.length === 0, `${label}: every creature is placed soundly${c.problems.length ? ': ' + c.problems.slice(0, 6).join(' | ') : ''}`);
  };

  /** Stand the player a few blocks from the nearest creature matching `want` and point the camera at it. */
  const lookAt = (want, distance, zoom, pitch = -0.22) => t.eval(({ want, distance, zoom, pitch }) => {
    const c = window.__client;
    const g = c.game;
    const p = g.player;
    const ranked = [];
    for (const e of g.entities.ofKind('creature')) {
      if (!e.body || e.body.gravityScale === 0 || e.body.inWater || (want === 'hostile') !== (e.combat.team === 'hostile')) continue;
      // An ambusher lies still until somebody steps on it: no hunter to wait for.
      if (want === 'hostile' && e.ai.state === 'dormant') continue;
      const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
      // Prefer company: a creature with others of its kind around it.
      const friends = g.entities.queryRadius(e.pos, 6, (o) => o.kind === 'creature' && o.def === e.def).length;
      ranked.push({ e, score: d - friends * 12 });
    }
    ranked.sort((a, b) => a.score - b.score);
    for (const { e: best } of ranked) {
      for (const angle of [0, 1.57, 3.14, 4.71, 0.79, 2.36, 3.93, 5.5]) {
        const x = best.pos.x + Math.cos(angle) * distance;
        const z = best.pos.z + Math.sin(angle) * distance;
        const spot = g.physics.findStandable(x, z, best.pos.y + 4);
        if (!spot || Math.abs(spot.y - best.pos.y) > 1.5 || g.world.isLiquid(Math.floor(x), Math.floor(spot.y), Math.floor(z))) continue;
        // Trunks and boulders stand between many spots and the subject; it has to be in sight, and a hunter has to see the player.
        if (!g.world.lineOfSight({ x: spot.x, y: spot.y + 1.5, z: spot.z }, { x: best.pos.x, y: best.pos.y + 0.6, z: best.pos.z })) continue;
        g.physics.teleport(p, spot);
        // Look a little past the subject, so the player's own back does not hide it.
        c.input.yaw = Math.atan2(-(best.pos.x - spot.x), -(best.pos.z - spot.z)) + 0.32;
        p.yaw = c.input.yaw;
        c.input.pitch = pitch;
        c.input.zoom = zoom;
        return { def: best.def, name: best.name, level: best.creature.level, rank: best.creature.rank, state: best.ai.state };
      }
    }
    return null;
  }, { want, distance, zoom, pitch });

  const frame = async (name, ticks) => {
    await t.step(ticks);
    await t.eval(() => { window.__client.game.paused = true; });
    await t.page.waitForTimeout(2500);
    const file = await t.shot(name);
    await t.eval(() => { window.__client.game.paused = false; });
    return file;
  };

  /** All of the land in view, not only the chunks next to the player: the spawner fills what is loaded. */
  const waitForTerrain = () => t.page.waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending === 0, null, { timeout: 240000 });

  try {
    await t.ready();
    await t.eval(() => {
      window.__client.game.time.timeScale = 0;
      window.__dbg.setTime(0.45);
      // A pack kills a level 1 player within seconds, and then nobody hunts them any more.
      window.__client.game.player.combat.iframes = 3600;
    });
    await waitForTerrain();

    // --- the starting meadow by day
    await simulate(25);
    const day = await census();
    report('meadow by day', day);
    check(day.total >= 15, `meadow by day: the spawner populated the area (${day.total})`);
    check(day.hostile === 0, `meadow by day: nothing hostile near the first town (${day.hostile})`);
    check(Object.keys(day.kinds).length >= 3, `meadow by day: ${Object.keys(day.kinds).length} kinds of creature`);

    const subject = await lookAt('peaceful', 4, 6, -0.3);
    check(subject !== null, `found wildlife to look at: ${JSON.stringify(subject)}`);
    // Let the zone banner fade before the picture.
    await t.page.waitForTimeout(5000);
    console.log('screenshot', await frame('creatures-meadow-day', 6));

    // --- the same land at night
    await t.eval(() => {
      window.__dbg.setTime(0.02);
      window.__client.game.spawner.clearCreatures();
    });
    await simulate(25);
    const night = await census();
    report('meadow by night', night);
    check(night.total >= 15, `meadow by night: populated (${night.total})`);
    const dayOnly = ['cloudfleece', 'thistlewing', 'tawnystride'].filter((k) => night.kinds[k]);
    check(dayOnly.length === 0, `meadow by night: day creatures stay away${dayOnly.length ? ': ' + dayOnly.join(', ') : ''}`);

    // --- a second biome: the pinewood to the east, by day
    await t.eval(({ x, z }) => {
      const g = window.__client.game;
      window.__dbg.setTime(0.45);
      g.spawner.clearCreatures();
      window.__dbg.teleport(x + 0.5, g.world.generator.surfaceHeight(x, z) + 30, z + 0.5);
    }, SECOND_BIOME);
    await t.page.waitForTimeout(1500);
    await waitForTerrain();
    await simulate(30);
    const wood = await census();
    report('pinewood by day', wood);
    check(wood.total >= 15, `pinewood by day: populated (${wood.total})`);
    check(wood.hostile > 0, `pinewood by day: hostile creatures roam here (${wood.hostile})`);
    check(Object.keys(wood.kinds).some((k) => !day.kinds[k] && !night.kinds[k]), 'pinewood by day: creatures the meadow does not have');

    const hunter = await lookAt('hostile', 9, 8);
    check(hunter !== null, `found a hostile creature to look at: ${JSON.stringify(hunter)}`);
    // Let it notice the player and close in, so the shot shows it facing its target at the player's scale.
    console.log('screenshot', await frame('creatures-pinewood-hostile', 150));
    const fight = await t.eval(() => {
      const g = window.__client.game;
      const after = g.entities.ofKind('creature').filter((e) => e.ai && e.ai.targetId === g.player.id);
      return { hunting: after.length, nearest: Math.min(...after.map((e) => Math.hypot(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z))) };
    });
    check(fight.hunting > 0, `pinewood: ${fight.hunting} creature(s) took the player as their target, the nearest ${fight.nearest.toFixed(1)} blocks away`);

    // --- and the pinewood at night
    await t.eval(() => {
      window.__dbg.setTime(0.9);
      window.__client.game.spawner.clearCreatures();
    });
    await simulate(30);
    const woodNight = await census();
    report('pinewood by night', woodNight);
    check(woodNight.total > 15, `pinewood by night: populated (${woodNight.total})`);
    check(woodNight.hostile >= wood.hostile, `pinewood by night: at least as dangerous as by day (${woodNight.hostile} against ${wood.hostile})`);
    await t.eval(() => window.__dbg.setTime(0.745));
    const dusk = await lookAt('hostile', 8, 9, -0.4);
    console.log(`dusk subject: ${JSON.stringify(dusk)}`);
    console.log('screenshot', await frame('creatures-pinewood-dusk', 150));

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 800) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('creatures-fail'));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
