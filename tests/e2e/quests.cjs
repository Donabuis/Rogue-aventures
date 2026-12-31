/**
 * Quests in a real browser: the story starts and is tracked on the HUD, its first steps are played, and the
 * journal tab and the offer window work on a desktop and on a phone screen. Run after `npm run build`.
 */
const { launch, FAST } = require('./harness.cjs');

(async () => {
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard', settings: FAST });
  const main = () => t.eval(() => {
    const g = window.__client.game;
    const q = g.quests.active(g.player).find((a) => a.kind === 'main');
    return q && { key: q.key, progress: q.objectives.map((o) => o.progress), ready: q.ready };
  });
  const boxes = () => t.eval(() => {
    const box = (s) => {
      const e = document.querySelector(s);
      const r = e && e.getBoundingClientRect();
      return r && r.width > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
    };
    return { tracker: box('.qt-tracker'), map: box('.ra-mapwrap'), bar: box('.ra-actionbar'), compass: box('.ra-hud-tc'), vitals: box('.ra-vitals'), toast: box('.ra-toast'), w: innerWidth, h: innerHeight };
  });
  const apart = (a, b) => !a || !b || a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
  const checkLayout = async (name) => {
    const b = await boxes();
    check(!!b.tracker, `${name}: tracker is on screen`);
    if (!b.tracker) return;
    check(b.tracker.l >= 0 && b.tracker.r <= b.w && b.tracker.b <= b.h, `${name}: tracker stays inside the screen`);
    for (const other of ['map', 'bar', 'compass', 'vitals', 'toast']) check(apart(b.tracker, b[other]), `${name}: tracker is clear of the ${other}`);
  };

  try {
    await t.ready();
    await t.wait(1500);
    await t.eval(() => {
      const g = window.__client.game;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      window.__dbg.setTime(0.4);
    });
    const first = await main();
    check(first && (first.key === 'main:elder' || first.key === 'main:pack'), `the story has begun (${first && first.key})`);
    check(await t.eval(() => window.__client.game.quests.tracked(window.__client.game.player)?.kind === 'main'), 'the first step is tracked');

    // Speak with the elder.
    await t.eval(() => {
      const g = window.__client.game;
      const q = g.quests.active(g.player).find((a) => a.key === 'main:elder');
      if (!q) return;
      const { x, z, poiId } = q.objectives[0].target;
      g.events.emit('npc:talk', { player: g.player, npc: { id: -1, npc: { role: 'questgiver', poiId, npcId: 'test', dialog: '', shop: null }, pos: { x, y: 0, z } } });
    });
    check((await main()).key === 'main:pack', 'speaking with the elder leads to the next step');
    check(await t.eval(() => window.__client.game.items.count(window.__client.game.player, 'worn_ring') === 1), 'the elder left a ring in the pack');

    // Equip the ring, and eat from a quick slot with the real key.
    await t.eval(() => {
      const g = window.__client.game;
      const slots = g.player.inventory.slots;
      g.items.equip(g.player, slots.findIndex((s) => s && s.key === 'worn_ring'));
      g.items.setQuick(g.player, 1, slots.findIndex((s) => s && s.key === 'hearth_loaf'));
    });
    check((await main()).progress.join() === '1,0', 'equipping counts');
    for (let i = 0; i < 8 && (await main()).key === 'main:pack'; i++) {
      await t.page.keyboard.press('KeyZ', { delay: 200 });
      await t.wait(400);
    }
    check((await main()).key === 'main:wilds', 'eating from a quick slot finishes the step');

    // Two of three creatures, so that the tracker shows a count.
    await t.eval(() => {
      const g = window.__client.game;
      for (let i = 0; i < 2; i++) {
        const entity = { id: -2, def: 'hedgeprowler', pos: { x: g.player.pos.x + 90, y: 70, z: g.player.pos.z }, creature: { level: 1, rank: 'normal', ownerId: null } };
        g.events.emit('combat:death', { entity, killer: g.player });
      }
    });
    check((await main()).progress.join() === '2', 'kills outside the town count');
    await t.wait(5500);
    const shown = await t.eval(() => document.querySelector('.qt-tracker')?.innerText ?? '');
    check(/2 \/ 3/.test(shown) && /\d+ m (north|south|east|west)/.test(shown), `tracker shows progress and the way (${JSON.stringify(shown.slice(0, 130))})`);
    check(/\[Ctrl\]/.test(shown), 'the hint names the dodge key');
    await checkLayout('desktop');
    console.log('screenshot', await t.shot('quests-hud'));

    // The notice board.
    const board = () => t.eval(() => {
      const g = window.__client.game;
      const spawn = g.world.generator.findSpawn();
      const town = g.world.generator.poisInArea(spawn.x - 60, spawn.z - 60, spawn.x + 60, spawn.z + 60).find((p) => p.type === 'town');
      const m = g.world.generator.poiDetail(town.id).markers.find((k) => k.type === 'questboard');
      g.events.emit('interact', { player: g.player, focus: { type: 'block', kind: 'questboard', prompt: '', block: { x: Math.floor(m.x), y: Math.floor(m.y), z: Math.floor(m.z), id: 0 } } });
      return town.id;
    });
    const town = await board();
    await t.page.waitForSelector('[data-panel="quest-offers"] .qt-card', { timeout: 15000 });
    check((await t.page.locator('.qt-card').count()) === 3, 'the notice board shows three bounties');
    await t.wait(800);
    check(await t.eval(() => document.querySelector('.qt-tracker').hidden), 'the tracker hides behind windows');
    console.log('screenshot', await t.shot('quests-board'));
    await t.page.locator('.qt-card .ra-btn-primary').first().click();
    await t.wait(500);
    check((await t.page.locator('.qt-card').count()) === 2, 'accepting takes the notice down');
    check(await t.eval(() => window.__client.game.quests.active(window.__client.game.player).some((q) => q.kind === 'bounty')), 'the bounty is in the log');
    await t.page.keyboard.press('Escape');
    // A quest of the elder's, so that the journal has more than one group.
    await t.eval((poiId) => {
      const { quests, player } = window.__client.game;
      quests.accept(player, quests.offers(player, poiId, 'giver')[0].id);
    }, town);

    // The journal.
    await t.wait(400);
    await t.eval(() => window.__client.ui.openPanel('journal', { tab: 'quests' }));
    await t.page.waitForSelector('.ra-jr-body[data-tab="quests"] .qt-card', { timeout: 15000 });
    check((await t.page.locator('.ra-jr-body .qt-card').count()) === 3, 'the journal lists the story, the quest and the bounty');
    check((await t.page.locator('.qt-chronicle li').count()) === 2, 'the chronicle has the finished steps');
    await t.wait(500);
    console.log('screenshot', await t.shot('quests-journal'));
    const card = t.page.locator('.ra-jr-body .qt-card.qt-bounty');
    await card.getByRole('button', { name: 'Track', exact: true }).click();
    await t.wait(300);
    check(await t.eval(() => window.__client.game.quests.tracked(window.__client.game.player)?.kind === 'bounty'), 'the track button moves the tracker');
    await card.getByRole('button', { name: 'Abandon' }).click();
    await card.getByRole('button', { name: 'Really abandon?' }).click();
    await t.wait(300);
    check((await card.count()) === 0, 'abandoning takes two presses and empties the card');
    await t.page.keyboard.press('Escape');

    // A phone.
    await t.page.setViewportSize({ width: 390, height: 844 });
    await t.wait(6000);
    await checkLayout('phone');
    console.log('screenshot', await t.shot('quests-phone-hud'));
    await board();
    await t.page.waitForSelector('[data-panel="quest-offers"] .qt-card', { timeout: 15000 });
    await t.wait(800);
    check(await t.eval(() => {
      const body = document.querySelector('[data-panel="quest-offers"] .ra-window-body');
      return body.scrollWidth <= body.clientWidth + 1;
    }), 'phone: offers fit the width');
    console.log('screenshot', await t.shot('quests-phone-board'));

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors ${errors.slice(0, 3).join(' | ')}`);
  } catch (err) {
    console.error(err);
    failed = true;
  } finally {
    await t.close();
  }
  process.exit(failed ? 1 : 0);
})();
