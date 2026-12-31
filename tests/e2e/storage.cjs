/**
 * Saving and loading in a real browser with real IndexedDB: play, save, reload the page, continue
 * from the title screen with real clicks and find everything as it was; then a second character,
 * export and import through a real download and file chooser, and deleting a journey.
 * Run after `npm run build`.
 */
const path = require('path');
const { launch, FAST, OUT } = require('./harness.cjs');

const STONE = 2;

(async () => {
  const t = await launch({ query: 'autostart=1&seed=4321&name=Maren&class=wayfarer', settings: FAST });
  const { page } = t;
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  const listSaves = () => t.eval(() => window.__client.storage.list());
  /** Ask for a save the way a pause-menu button would, and wait until it is written. */
  const saveNow = () =>
    t.eval(async () => {
      const c = window.__client;
      const saved = new Promise((resolve) => c.game.events.once('game:saved', (e) => resolve(e.slot)));
      c.game.events.emit('game:saveRequest', {});
      const slot = await saved;
      await c.storage.flush();
      return slot;
    });
  const snapshot = () =>
    t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      return {
        x: p.pos.x, y: p.pos.y, z: p.pos.z, level: p.player.level, xp: p.player.xp, name: p.player.name,
        potions: g.items.count(p, 'minor_health_potion'), gold: p.inventory.gold, tick: g.time.tick, slot: window.__client.slot,
      };
    });
  const openTitle = async () => {
    await page.goto(t.url);
    await page.waitForSelector('.ra-title-menu button:has-text("Continue"):not([disabled])', { timeout: 30000 });
  };

  try {
    // --- first character: change the world and the character, then save ---
    await t.ready();
    await t.step(30);
    const info = await t.eval(() => window.__client.storage.info());
    console.log('storage', JSON.stringify(info));
    check(info.backend === 'indexeddb' && info.persistent, 'IndexedDB accepted a write and is the backend');
    const start = await snapshot();
    check(typeof start.slot === 'string' && start.slot.length > 0, 'the new character got a slot id');

    await t.eval(() => {
      const g = window.__client.game;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
    });
    await page.mouse.click(640, 360);
    await page.keyboard.down('KeyW');
    await t.wait(1800);
    await page.keyboard.up('KeyW');
    await t.wait(600);
    const walked = await snapshot();
    const moved = Math.hypot(walked.x - start.x, walked.z - start.z);
    check(moved > 1, `walked with the keyboard (${moved.toFixed(1)} blocks)`);

    const block = await t.eval((stone) => {
      const g = window.__client.game;
      const p = g.player;
      const b = { x: Math.floor(p.pos.x) + 2, y: Math.floor(p.pos.y) + 4, z: Math.floor(p.pos.z) - 2 };
      const placed = g.world.setBlock(b.x, b.y, b.z, stone) && g.world.setBlock(b.x, b.y + 1, b.z, stone);
      g.items.giveKey(p, 'minor_health_potion', 5);
      g.progression.addXp(p, g.progression.xpToNext(p.player.level) + 7, 'test');
      return { ...b, placed };
    }, STONE);
    check(block.placed, 'placed two blocks');
    await t.step(10);
    // Freeze the simulation (as the pause menu does) so the state at the save is the state at the reload.
    await t.eval(() => {
      window.__client.game.paused = true;
    });
    const before = await snapshot();
    check(before.level === start.level + 1, `gained a level (${start.level} -> ${before.level})`);
    check(before.potions >= 5, `received potions (${before.potions})`);

    const savedSlot = await saveNow();
    check(savedSlot === before.slot, "'game:saveRequest' saved to the character's slot and 'game:saved' named it");
    const snapshotMs = (await t.eval(() => window.__client.storage.info())).lastSnapshotMs;
    console.log(`snapshot took ${snapshotMs.toFixed(2)} ms on the main thread`);
    await t.wait(400);
    console.log('screenshot', await t.shot('storage-saved-toast'));
    check(await page.locator('.ra-toasts', { hasText: 'Journey saved' }).count() === 1, 'a "Journey saved" toast is shown for the manual save');

    // --- reload without autostart and continue from the title screen with real clicks ---
    await openTitle();
    let saves = await listSaves();
    check(saves.length === 1 && saves[0].name === 'Maren' && saves[0].level === before.level && saves[0].classKey === 'wayfarer', `the title screen knows the journey (${JSON.stringify(saves[0])})`);
    await page.click('.ra-title-menu button:has-text("Continue")');
    await page.waitForSelector('.ra-save-list .ra-save');
    check(await page.locator('.ra-save-list .ra-save').count() === 1, 'the save list shows one journey');
    await page.click('.ra-save-list .ra-save .ra-btn-primary');
    await t.ready();
    await t.step(5);
    const after = await snapshot();
    console.log('before', JSON.stringify(before));
    console.log('after ', JSON.stringify(after));
    check(after.slot === before.slot, 'continued in the same slot');
    check(Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z) < 0.6, 'position survived');
    check(after.level === before.level && after.xp === before.xp && after.name === 'Maren', 'level, xp and name survived');
    check(after.potions === before.potions && after.gold === before.gold, 'inventory survived');
    check(after.tick >= before.tick && after.tick < before.tick + 60, 'world time continued where it stopped');
    const blocks = await t.eval((b) => {
      const w = window.__client.game.world;
      return [w.getBlock(b.x, b.y, b.z), w.getBlock(b.x, b.y + 1, b.z), w.getBlock(b.x, b.y + 2, b.z)];
    }, block);
    check(blocks[0] === STONE && blocks[1] === STONE && blocks[2] !== STONE, `the placed blocks survived (${blocks.join(',')})`);
    console.log('screenshot', await t.shot('storage-continued'));

    // --- a second character gets its own slot ---
    await page.goto(`${t.url}?autostart=1&seed=99&name=Brindle&class=shade`);
    await t.ready();
    await t.step(20);
    const second = await snapshot();
    check(second.slot && second.slot !== before.slot, `the second character has its own slot (${second.slot} vs ${before.slot})`);
    await saveNow();
    saves = await listSaves();
    check(saves.length === 2 && saves[0].name === 'Brindle' && saves[1].name === 'Maren', `both journeys are listed, most recent first (${saves.map((s) => s.name)})`);

    // --- export through a real download, import through a real file chooser ---
    await t.eval(() => window.__client.ui.openPanel('journeys'));
    await page.waitForSelector('.ra-save-list .ra-save button:has-text("Export")');
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.ra-save', { hasText: 'Maren' }).locator('button:has-text("Export")').click()]);
    const file = path.join(OUT, download.suggestedFilename());
    await download.saveAs(file);
    check(/^Maren-level-\d+\.rasave$/.test(download.suggestedFilename()), `exported as ${download.suggestedFilename()}`);
    const envelope = JSON.parse(require('fs').readFileSync(file, 'utf8'));
    check(envelope.format === 'rogue-aventures-save' && envelope.encoding === 'gzip-base64' && typeof envelope.checksum === 'string' && envelope.meta.name === 'Maren', `the file is a compressed envelope (${Object.keys(envelope)})`);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Import a journey file")')]);
    await chooser.setFiles(file);
    await page.waitForFunction(() => window.__client.storage.info().slots === 3, null, { timeout: 15000 });
    saves = await listSaves();
    const imported = saves[0];
    check(imported.name === 'Maren' && imported.level === before.level && imported.slot !== before.slot, 'the imported journey is a new slot with the same character');
    await t.wait(300);
    console.log('screenshot', await t.shot('storage-journeys-panel'));
    const tampered = JSON.stringify({ ...envelope, data: envelope.data.slice(0, 50) + (envelope.data[50] === 'A' ? 'B' : 'A') + envelope.data.slice(51) });
    check((await t.eval((text) => window.__client.storage.importData(text), tampered)) === null, 'a damaged file is refused');
    check((await listSaves()).length === 3, 'nothing was added by the refused import');

    // --- title screen with the save list; delete with real clicks ---
    await openTitle();
    await page.click('.ra-title-menu button:has-text("Continue")');
    await page.waitForSelector('.ra-save-list .ra-save');
    check(await page.locator('.ra-save-list .ra-save').count() === 3, 'the save list shows three journeys');
    await t.wait(300);
    console.log('screenshot', await t.shot('storage-save-list'));
    const row = page.locator('.ra-save-list .ra-save', { hasText: 'Brindle' });
    await row.locator('button[title="Delete journey"]').click();
    await row.locator('button').last().click();
    await page.waitForFunction(() => document.querySelectorAll('.ra-save-list .ra-save').length === 2);
    await t.eval(() => window.__client.storage.flush());
    saves = await listSaves();
    check(saves.length === 2 && saves.every((s) => s.name === 'Maren'), `the deleted journey is gone (${saves.map((s) => s.name)})`);
    check((await t.eval((slot) => window.__client.storage.load(slot), second.slot)) === null, 'the deleted journey cannot be loaded');

    await openTitle();
    saves = await listSaves();
    check(saves.length === 2 && !saves.some((s) => s.slot === second.slot), 'it is still gone after a reload');
    // The imported copy loads as well: it went through checksum verification and into its own slot.
    await page.click('.ra-title-menu button:has-text("Continue")');
    await page.waitForSelector('.ra-save-list .ra-save');
    await page.locator('.ra-save-list .ra-save .ra-btn-primary').first().click();
    await t.ready();
    const copy = await snapshot();
    check(copy.slot === imported.slot && copy.level === before.level && copy.potions === before.potions, 'the imported journey plays');

    // --- hardcore: death deletes the slot and leaves only a line among the fallen ---
    await t.eval(() => {
      window.__client.startGame({ seed: 7, character: { name: 'Ysolde', classKey: 'vanguard', hardcore: true } });
    });
    await t.ready();
    await t.step(20);
    const hardcoreSlot = await saveNow();
    saves = await listSaves();
    check(saves.length === 3 && saves[0].slot === hardcoreSlot && saves[0].hardcore === true, 'the hardcore journey is saved like any other');
    await t.eval(() => {
      const g = window.__client.game;
      g.combat.kill(g.player, null);
    });
    await t.eval(() => window.__client.storage.flush());
    saves = await listSaves();
    const fallen = await t.eval(() => window.__client.storage.fallen());
    check(saves.length === 2 && !saves.some((s) => s.slot === hardcoreSlot), 'dying deleted the hardcore slot');
    check(fallen.length === 1 && fallen[0].name === 'Ysolde' && fallen[0].level === 1 && fallen[0].classKey === 'vanguard', `the hero is remembered (${JSON.stringify(fallen[0])})`);
    await page.click('.ra-death button:has-text("Return to title")');
    await page.waitForSelector('.ra-title-menu button:has-text("Continue")');
    await t.eval(() => window.__client.storage.flush());
    check((await listSaves()).length === 2, 'leaving the dead hardcore journey saved nothing');
    await t.eval(() => window.__client.ui.openPanel('journeys'));
    await page.waitForSelector('.ra-save-name:has-text("Ysolde")');
    await t.wait(300);
    console.log('screenshot', await t.shot('storage-fallen'));
    await openTitle();
    check((await listSaves()).length === 2 && (await t.eval(() => window.__client.storage.fallen())).length === 1, 'after a reload the slot is still gone and the hero still remembered');

    const errors = await t.allErrors();
    check(errors.length === 0, `no console errors${errors.length ? `:\n  ${errors.join('\n  ')}` : ''}`);
  } catch (err) {
    console.error(err);
    await t.shot('storage-failure').catch(() => {});
    failed = true;
  } finally {
    await t.close();
  }
  console.log(failed ? 'STORAGE E2E FAILED' : 'STORAGE E2E PASSED');
  process.exit(failed ? 1 : 0);
})();
