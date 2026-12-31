/**
 * UI shell end-to-end check: title flow, HUD, notifications, windows, death screen, phone layout.
 * Run after `npm run build`:  node tests/e2e/ui.cjs
 */
const { launch, FAST } = require('./harness.cjs');

let failed = false;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) failed = true;
};
const visible = (t, selector) => t.eval((s) => [...document.querySelectorAll(s)].some((e) => e.offsetParent !== null || e.getClientRects().length > 0), selector);
const frames = (t, n = 3) => t.page.waitForTimeout(150 * n);

/** Elements of the HUD must stay inside the viewport and the corner blocks must not overlap. */
async function layoutProblems(t) {
  return t.eval(() => {
    const out = [];
    const box = (s) => document.querySelector(s)?.getBoundingClientRect();
    const names = ['.ra-vitals', '.ra-mapwrap', '.ra-actionbar', '.ra-compass'];
    const rects = names.map(box);
    names.forEach((n, i) => {
      const r = rects[i];
      if (!r || r.width === 0) return out.push(`${n} missing`);
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`${n} leaves the viewport`);
    });
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        if (a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) out.push(`${names[i]} overlaps ${names[j]}`);
      }
    }
    return out;
  });
}

async function titleAndGame() {
  const t = await launch({ settings: FAST });
  try {
    // (a) title flow
    await t.page.waitForSelector('.ra-title-menu', { timeout: 30000 });
    await frames(t, 4);
    check(await visible(t, '.ra-wordmark'), 'title screen shows the wordmark');
    check(await t.eval(() => document.querySelectorAll('.ra-title-menu .ra-btn')[1].disabled), 'Continue is disabled without saves');
    check(await t.eval(() => window.__client.ui.isBlocking()), 'title flow blocks game input');
    console.log('screenshot', await t.shot('ui-title'));

    // Settings opens over the title and Escape closes it again.
    await t.page.click('.ra-title-menu .ra-btn:has-text("Settings")');
    check(await t.eval(() => window.__client.ui.isOpen('settings')), 'settings opens from the title screen');
    await t.page.keyboard.press('Escape');
    check(await t.eval(() => !window.__client.ui.isOpen('settings')), 'Escape closes it');

    // A save source enables Continue and lists journeys.
    await t.eval(() => {
      window.__loaded = null;
      window.__client.ui.setSaveSource({
        list: () => [{ slot: 'a', name: 'Wrenara', classKey: 'wayfarer', level: 12, zone: 'Thornmere Hollow', playtime: 11520, hardcore: true }],
        load: (slot) => (window.__loaded = slot),
      });
    });
    check(await t.eval(() => !document.querySelectorAll('.ra-title-menu .ra-btn')[1].disabled), 'a save source enables Continue');
    await t.page.click('.ra-title-menu .ra-btn:nth-of-type(2)');
    await t.page.click('.ra-save .ra-btn-primary');
    check((await t.eval(() => window.__loaded)) === 'a', 'the save list loads the chosen slot');
    await t.page.keyboard.press('Escape');
    await t.eval(() => window.__client.ui.setSaveSource(null));

    await t.page.click('.ra-title-menu .ra-btn-primary');
    await t.page.waitForSelector('.ra-class-card');
    check((await t.eval(() => document.querySelectorAll('.ra-class-card').length)) === 4, 'character creation lists four classes');
    await t.page.click('.ra-class-card[data-class="runeweaver"]');
    await t.page.click('.ra-input-row .ra-btn-square');
    const rolled = await t.eval(() => document.querySelector('.ra-input').value);
    check(/^[A-Z][a-z]{2,11}$/.test(rolled), `random name button rolled "${rolled}"`);
    await t.page.fill('.ra-input[aria-label="Character name"]', 'Isolde');
    await t.page.fill('.ra-input[aria-label="World seed"]', '4242');
    await t.page.click('.ra-swatches .ra-swatch:nth-child(4)');
    await t.page.click('.ra-hardcore');
    check(await visible(t, '.ra-hardcore-warning'), 'hardcore shows its warning');
    await t.page.click('.ra-hardcore');
    await frames(t, 2);
    console.log('screenshot', await t.shot('ui-create'));

    await t.page.click('.ra-begin');
    await t.ready();
    await t.step(30);
    const made = await t.eval(() => {
      const g = window.__client.game;
      return { seed: g.seed, name: g.player.player.name, cls: g.player.player.classKey, hardcore: g.player.player.hardcore, skin: g.player.player.appearance.skin };
    });
    check(made.seed === 4242 && made.name === 'Isolde' && made.cls === 'runeweaver' && made.hardcore === false, `Begin started the chosen character ${JSON.stringify(made)}`);
    check(!(await visible(t, '.ra-title')) && !(await visible(t, '.ra-loading')), 'title and loading screens are gone');

    // (b) HUD
    await frames(t, 4);
    check(await visible(t, '.ra-hud'), 'HUD is visible in game');
    check(!(await t.eval(() => window.__client.ui.isBlocking())), 'HUD does not block input');
    const hp = await t.eval(() => document.querySelector('.ra-bar-hp .ra-bar-label').textContent);
    check(/^\d+ \/ \d+$/.test(hp), `health bar reads "${hp}"`);
    const keys = await t.eval(() => [...document.querySelectorAll('.ra-slot-key')].map((e) => e.textContent));
    check(keys.length === 10 && keys[0] === 'LMB' && keys[2] === '1', `action bar shows bindings ${keys.join(' ')}`);
    await t.page.waitForTimeout(3600);
    let problems = await layoutProblems(t);
    check(problems.length === 0, `desktop HUD layout${problems.length ? ': ' + problems.join('; ') : ''}`);
    console.log('screenshot', await t.shot('ui-hud'));

    // Notifications, statuses, cooldowns, a boss and the damage vignette. The greetings of a new game (the land's
    // name, the first quest) have to pass first.
    await t.page.waitForFunction(() => !document.querySelector('.ra-toast') && document.querySelector('.ra-banner').hidden, null, { timeout: 60000 });
    await t.eval(() => {
      const c = window.__client;
      const g = c.game;
      const p = g.player;
      g.events.emit('ui:toast', { text: 'Found Emberglass Shard', kind: 'loot' });
      g.events.emit('ui:toast', { text: 'Found Emberglass Shard', kind: 'loot' });
      g.events.emit('ui:toast', { text: 'Quest updated: The Quiet Mill', kind: 'quest' });
      g.events.emit('ui:toast', { text: 'Inventory is full', kind: 'warn' });
      c.ui.toast('+120 XP', 'xp');
      g.events.emit('ui:banner', { title: 'Warden of Ashfen', subtitle: 'The land trembles', kind: 'boss' });
      p.combat.statuses.push({ key: 'burn', t: 7.4, stacks: 3, sourceId: null, power: 1, tickTimer: 0 });
      p.combat.statuses.push({ key: 'fortified', t: 95, stacks: 1, sourceId: null, power: 1, tickTimer: 0 });
      p.combat.cooldowns.runeweaver_blink = 6.5;
      p.player.loadout[0] = 'runeweaver_frost_nova';
      p.player.loadout[3] = 'runeweaver_starfall';
      p.combat.cooldowns.runeweaver_starfall = 42;
      p.inventory.slots[0] = { key: 'health_potion', count: 7 };
      p.inventory.quick[0] = 0;
      p.player.xp = 60;
      g.entities.create('creature', 'test_warden', { x: p.pos.x + 6, y: p.pos.y, z: p.pos.z - 6 }, {
        name: 'Cinder Warden',
        vitals: { hp: 620, mp: 0, stamina: 0, hpDelay: 99, mpDelay: 0, staminaDelay: 0 },
        stats: { base: { maxHp: 900 }, mods: {}, final: { maxHp: 900 }, dirty: false },
        combat: { team: 'hostile', targetId: null, cooldowns: {}, action: null, iframes: 0, stagger: 0, poise: 100, blocking: false, combatTimer: 0, combo: 0, comboTimer: 0, statuses: [], lastHitBy: null },
        creature: { level: 9, rank: 'boss', spawnId: null, ownerId: null, petXp: 0, petName: null, idleTime: 0 },
      });
      // Right before the player's eyes, so that she comes before the townsfolk who happen to stand around.
      const { aimDir } = g.input;
      const ahead = 1.2 / Math.hypot(aimDir.x, aimDir.z);
      g.entities.create('npc', 'villager', { x: p.pos.x + aimDir.x * ahead, y: p.pos.y, z: p.pos.z + aimDir.z * ahead }, {
        name: 'Mirelle', interact: { kind: 'talk', prompt: 'Talk to Mirelle', range: 4 },
      });
      c.settings.showFps = true;
    });
    await t.step(3);
    await frames(t, 4);
    check((await t.eval(() => document.querySelectorAll('.ra-toast').length)) === 4, 'four toasts stack (duplicates merge)');
    check((await t.eval(() => document.querySelector('.ra-toast-count').textContent)) === 'x2', 'duplicate toast shows a counter');
    check(await visible(t, '.ra-banner'), 'banner is showing');
    check(await visible(t, '.ra-boss'), 'boss bar appears for a hostile boss nearby');
    check((await t.eval(() => document.querySelectorAll('.ra-status:not([hidden])').length)) === 2, 'status effects are listed');
    check((await t.eval(() => document.querySelector('.ra-prompt-text').textContent)) === 'Talk to Mirelle' && (await visible(t, '.ra-prompt')), 'interaction prompt is shown');
    check((await t.eval(() => document.querySelectorAll('.ra-slot-cooling').length)) === 2, 'cooldown sweeps are running');
    check(await visible(t, '.ra-fps'), 'FPS read-out follows settings.showFps');

    // Idle frames must not write to the DOM, and a frame of UI work must stay cheap.
    const idle = await t.eval(() => {
      const ui = window.__client.ui;
      const observer = new MutationObserver(() => {});
      observer.observe(document.querySelector('.ra-hud'), { subtree: true, childList: true, attributes: true, characterData: true });
      for (let i = 0; i < 4; i++) ui.update(1 / 60);
      const mutations = observer.takeRecords().length;
      observer.disconnect();
      const t0 = performance.now();
      for (let i = 0; i < 600; i++) ui.update(1 / 60);
      return { mutations, msPerFrame: (performance.now() - t0) / 600 };
    });
    check(idle.mutations === 0, `idle HUD frames make no DOM writes (${idle.mutations})`);
    check(idle.msPerFrame < 1.5, `UI update costs ${idle.msPerFrame.toFixed(3)} ms per frame including minimap refreshes`);

    // A heavy hit: vignette pulse, health ghost and the low-health glow.
    await t.eval(() => {
      const g = window.__client.game;
      g.combat.dealDamage(null, g.player, { amount: 78, type: 'physical' });
    });
    check(await t.eval(() => document.querySelector('.ra-vignette').classList.contains('ra-hit')), 'damage triggers the vignette');
    console.log('screenshot', await t.shot('ui-hud-busy'));
    await frames(t, 3);
    check(await t.eval(() => document.querySelector('.ra-lowhp').classList.contains('ra-on')), 'low health turns on the edge glow');
    await t.eval(() => {
      const c = window.__client;
      c.game.player.vitals.hp = 90;
      c.settings.showFps = false;
    });
    // The read-out follows on the slow HUD tick, which takes a few frames on a software renderer.
    await t.page.waitForFunction(() => !document.querySelector('.ra-fps')?.getClientRects().length, null, { timeout: 5000 }).catch(() => {});
    check(!(await visible(t, '.ra-fps')) && !(await t.eval(() => document.querySelector('.ra-lowhp').classList.contains('ra-on'))), 'glow and read-out switch off again');

    // Windows: pause, settings, rebinding, registered panels.
    await t.page.keyboard.press('Escape');
    await frames(t, 2);
    check(await t.eval(() => window.__client.ui.isOpen('pause') && window.__client.game.paused && window.__client.ui.isBlocking()), 'Escape opens the pause menu and pauses the game');
    await t.page.click('.ra-menu .ra-btn:has-text("Settings")');
    check(await t.eval(() => window.__client.ui.isOpen('settings')), 'pause menu opens settings');
    await t.eval(() => {
      const range = document.querySelector('.ra-range[aria-label="Field of view"]');
      range.value = '84';
      range.dispatchEvent(new Event('input', { bubbles: true }));
    });
    check((await t.eval(() => window.__client.settings.fov)) === 84, 'sliders apply live');
    check((await t.eval(() => JSON.parse(localStorage.getItem('rogue-aventures:settings')).fov)) === 84, 'and persist');
    for (const [label, key] of [['Shadows', 'shadows'], ['Glow around lights', 'bloom'], ['Distant landscape', 'farTerrain']]) {
      const read = () => t.eval((k) => [window.__client.settings[k], JSON.parse(localStorage.getItem('rogue-aventures:settings'))[k]], key);
      const box = t.page.locator('.ra-setting-toggle .ra-toggle', { hasText: label });
      await box.click();
      const off = await read();
      await frames(t, 3);
      if (key === 'shadows') console.log('screenshot', await t.shot('ui-settings-graphics'));
      await box.click();
      const on = await read();
      check(off.every((v) => v === false) && on.every((v) => v === true), `the "${label}" switch turns settings.${key} off and on, and persists`);
    }
    await t.page.click('.ra-tab:nth-child(2)');
    await t.page.click('.ra-bind:has(.ra-bind-label:text-is("Jump")) .ra-bind-key');
    await t.page.keyboard.press('KeyE');
    await frames(t, 1);
    check((await t.eval(() => window.__client.input.bindingsFor('jump')[0])) === 'KeyE', 'rebinding jump to E is stored');
    check((await t.eval(() => document.querySelectorAll('.ra-bind-conflict').length)) === 2, 'the conflict with Interact is flagged');
    check(await t.eval(() => window.__client.ui.isOpen('settings')), 'the captured key did not reach the window manager');
    console.log('screenshot', await t.shot('ui-settings'));
    await t.page.click('.ra-row-end .ra-btn');
    check((await t.eval(() => window.__client.input.bindingsFor('jump')[0])) === 'Space', 'reset restores the defaults');
    await t.page.click('.ra-tab:nth-child(4)');
    await t.page.keyboard.press('Escape');
    await t.page.click('.ra-menu .ra-btn:has-text("How to Play")');
    check((await t.eval(() => document.querySelectorAll('.ra-control').length)) >= 24, 'How to Play lists the controls');
    await t.page.keyboard.press('Escape');
    await t.page.keyboard.press('Escape');
    check(await t.eval(() => !window.__client.ui.isBlocking() && !window.__client.game.paused), 'closing the pause menu resumes the game');

    const panel = await t.eval(() => {
      const ui = window.__client.ui;
      const log = [];
      ui.registerPanel({
        id: 'satchel', title: 'Satchel', icon: 'bag', hotkey: 'KeyI', blocking: true,
        render: (el, ctx) => { el.textContent = `items for ${ctx.data ? ctx.data.who : 'nobody'}`; },
        onOpen: () => log.push('open'), onClose: () => log.push('close'),
      });
      window.__client.game.events.emit('ui:open', { panel: 'satchel', data: { who: 'Isolde' } });
      const text = document.querySelector('.ra-window[data-panel="satchel"] .ra-window-body').textContent;
      const blocking = ui.isBlocking();
      ui.closePanel('satchel');
      return { text, blocking, log, open: ui.isOpen('satchel') };
    });
    check(panel.text === 'items for Isolde' && panel.blocking && !panel.open && panel.log.join() === 'open,close', `registered panel lifecycle ${JSON.stringify(panel)}`);
    await t.page.keyboard.press('KeyI');
    check(await t.eval(() => window.__client.ui.isOpen('satchel')), 'panel hotkey opens it');
    await t.page.keyboard.press('KeyI');
    check(await t.eval(() => !window.__client.ui.isOpen('satchel')), 'and closes it');

    // Death and respawn.
    await t.eval(() => {
      const g = window.__client.game;
      g.combat.kill(g.player, g.entities.all().find((e) => e.name === 'Cinder Warden') ?? null);
    });
    await t.step(2);
    await t.page.waitForTimeout(1300);
    check(await visible(t, '.ra-death'), 'death screen appears');
    check(await t.eval(() => window.__client.ui.isBlocking()), 'death screen blocks input');
    check((await t.eval(() => document.querySelector('.ra-death-cause').textContent)) === 'Slain by Cinder Warden', 'it names the killer');
    console.log('screenshot', await t.shot('ui-death'));
    await t.page.click('.ra-death .ra-btn');
    await t.step(2);
    await frames(t, 2);
    check(!(await visible(t, '.ra-death')) && (await t.eval(() => window.__client.game.player.vitals.hp > 0)), 'Respawn brings the player back');

    // Quit to title.
    await t.page.keyboard.press('Escape');
    await t.page.click('.ra-menu .ra-btn:has-text("Quit to Title")');
    await t.page.click('.ra-menu .ra-btn:has-text("Save and quit?")');
    await frames(t, 2);
    check(await t.eval(() => window.__client.game === null && window.__client.state === 'menu'), 'Quit to Title stops the game');
    check((await visible(t, '.ra-title-menu')) && !(await visible(t, '.ra-hud')), 'and returns to the title screen');

    const errors = await t.allErrors();
    check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ').slice(0, 900) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('ui-fail'));
    } catch {}
  }
  await t.close();
}

async function phone() {
  // (c) 390x844 portrait phone
  const t = await launch({ viewport: { width: 390, height: 844 }, settings: FAST });
  try {
    await t.page.waitForSelector('.ra-title-menu', { timeout: 30000 });
    await frames(t, 4);
    const fits = await t.eval(() => [...document.querySelectorAll('.ra-wordmark, .ra-title-menu')].every((e) => {
      const r = e.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    }));
    check(fits, 'phone title fits the viewport');
    console.log('screenshot', await t.shot('ui-phone-title'));
    await t.page.click('.ra-title-menu .ra-btn-primary');
    await t.page.waitForSelector('.ra-begin');
    const noSideScroll = await t.eval(() => {
      const body = document.querySelector('.ra-create-body');
      return body.scrollWidth <= body.clientWidth + 1 && document.querySelector('.ra-create').getBoundingClientRect().right <= innerWidth;
    });
    check(noSideScroll, 'phone character creation has no sideways overflow');
    await t.page.click('.ra-hardcore');
    await t.page.click('.ra-begin');
    await t.ready();
    await t.step(30);
    await t.page.waitForTimeout(4200);
    await t.eval(() => {
      const g = window.__client.game;
      g.events.emit('ui:toast', { text: 'Waystone attuned', kind: 'good' });
      g.player.combat.statuses.push({ key: 'well_fed', t: 240, stacks: 1, sourceId: null, power: 1, tickTimer: 0 });
    });
    await frames(t, 4);
    const problems = await layoutProblems(t);
    check(problems.length === 0, `phone HUD layout${problems.length ? ': ' + problems.join('; ') : ''}`);
    console.log('screenshot', await t.shot('ui-phone-hud'));

    // Hardcore: death ends the journey and returns to the title.
    await t.eval(() => {
      const g = window.__client.game;
      g.combat.kill(g.player, null);
    });
    await t.step(2);
    await frames(t, 3);
    const end = await t.eval(() => ({
      title: document.querySelector('.ra-death-title').textContent,
      button: document.querySelector('.ra-death .ra-btn').textContent,
      fits: document.querySelector('.ra-death-box').getBoundingClientRect().right <= innerWidth,
    }));
    check(end.title === 'The ember goes out' && end.button === 'Return to title' && end.fits, `hardcore death screen ${JSON.stringify(end)}`);
    await t.page.click('.ra-death .ra-btn');
    await frames(t, 2);
    check(await t.eval(() => window.__client.game === null) && (await visible(t, '.ra-title-menu')), 'hardcore death returns to the title');

    // Other screen shapes: the title must fit a landscape phone and scale up on a large desktop.
    for (const [width, height, minScale] of [[844, 390, 0.7], [2560, 1440, 1.85]]) {
      await t.page.setViewportSize({ width, height });
      await frames(t, 3);
      const fit = await t.eval(() => {
        const r = document.querySelector('.ra-title-main').getBoundingClientRect();
        const stage = document.querySelector('.ra-title-stage');
        return { scale: parseFloat(document.getElementById('ui').style.getPropertyValue('--u')), inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0, reachable: stage.scrollHeight - stage.clientHeight };
      });
      check(fit.inside && fit.scale >= minScale && fit.reachable <= 60, `title at ${width}x${height}: scale ${fit.scale}, overflow ${fit.reachable}px`);
    }
    const errors = await t.allErrors();
    check(errors.length === 0, `no console errors on phone${errors.length ? ': ' + errors.join(' | ').slice(0, 900) : ''}`);
  } catch (e) {
    check(false, `phone exception: ${e.message}`);
    try {
      console.log('screenshot', await t.shot('ui-phone-fail'));
    } catch {}
  }
  await t.close();
}

(async () => {
  await titleAndGame();
  await phone();
  process.exit(failed ? 1 : 0);
})();
