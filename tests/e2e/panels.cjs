/**
 * Game windows end-to-end check: inventory, skills, crafting, world map, journal and the HUD additions, driven with
 * real keyboard and mouse input. Run after `npm run build`:  node tests/e2e/panels.cjs
 */
const { launch, FAST } = require('./harness.cjs');

let failed = false;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) failed = true;
};

const frames = (t, n = 3) => t.wait(160 * n);
const center = (t, selector) => t.eval((s) => {
  const el = document.querySelector(s);
  if (!el) return null;
  el.scrollIntoView({ block: 'nearest' });
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
}, selector);
const isOpen = (t, id) => t.eval((p) => window.__client.ui.isOpen(p), id);
const player = (t, fn) => t.eval(fn);

async function press(t, code) {
  await t.page.keyboard.press(code, { delay: 60 });
  await frames(t, 2);
}

async function click(t, selector) {
  const c = await center(t, selector);
  if (!c) throw new Error(`no element for ${selector}`);
  await t.page.mouse.move(c.x, c.y);
  await t.page.mouse.down();
  await t.page.mouse.up();
  await frames(t, 2);
}

async function drag(t, from, to) {
  await t.page.mouse.move(from.x, from.y);
  await t.page.mouse.down();
  await t.page.mouse.move(from.x + 12, from.y + 8, { steps: 3 });
  await t.page.mouse.move(to.x, to.y, { steps: 8 });
  await t.wait(120);
  await t.page.mouse.up();
  await frames(t, 2);
}

/** The open window must fit the viewport and must not scroll sideways. */
const windowProblems = (t) => t.eval(() => {
  const out = [];
  const win = document.querySelector('.ra-modal:not(.ra-under) .ra-window');
  if (!win) return ['no window'];
  const r = win.getBoundingClientRect();
  if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`window leaves the viewport (${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)})`);
  const body = win.querySelector('.ra-window-body');
  if (body.scrollWidth > body.clientWidth + 1) out.push(`body scrolls sideways (${body.scrollWidth} > ${body.clientWidth})`);
  for (const el of body.querySelectorAll('button, .ra-item, .ra-sk-node, canvas')) {
    const b = el.getBoundingClientRect();
    if (b.width > 0 && (b.left < r.left - 1 || b.right > r.right + 1)) {
      out.push(`${el.className} sticks out sideways`);
      break;
    }
  }
  return out;
});

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard', settings: FAST });
  try {
    await t.ready();
    await t.step(30);

    // --- a character with things to show ------------------------------------------------------------
    const setup = await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      g.progression.addXp(p, 2600, 'test');
      const it = g.items;
      it.give(p, it.createGear('copper_sword', 4, 'uncommon', 11));
      it.give(p, it.createGear('copper_greatsword', 5, 'rare', 12));
      it.give(p, it.createGear('copper_plate_chest', 4, 'epic', 13));
      it.give(p, it.createGear('copper_cloth_head', 4, 'rare', 14));
      it.give(p, it.createGear('copper_staff', 4, 'legendary', 15));
      it.give(p, it.createGear('copper_ring', 3, 'common', 16));
      it.giveKey(p, 'health_potion', 4);
      it.giveKey(p, 'oak_log', 12);
      it.giveKey(p, 'planks_oak', 6);
      it.giveKey(p, 'copper_ore', 8);
      it.giveKey(p, 'coal', 6);
      it.giveKey(p, 'copper_ingot', 6);
      it.giveKey(p, 'berries', 5);
      it.giveKey(p, 'grain', 4);
      it.give(p, { key: 'gold', count: 480 });
      p.player.bestiary.dapplehare = 7;
      p.player.bestiary.cloudfleece = 2;
      p.player.bestiary.hedgeprowler = 12;
      g.progression.grantBoon(p, 'ember_hearthglow');
      g.progression.grantBoon(p, 'ember_hearthglow');
      g.progression.grantBoon(p, 'ember_forgeheart');
      const find = (key) => p.inventory.slots.findIndex((s) => s && s.key === key);
      return {
        level: p.player.level, points: p.player.skillPoints, sword: find('copper_sword'), great: find('copper_greatsword'),
        cloth: find('copper_cloth_head'), potion: find('health_potion'), quick: p.inventory.quick.slice(),
      };
    });
    console.log('setup', JSON.stringify(setup));
    check(setup.level >= 5 && setup.points >= 4, `levelled to ${setup.level} with ${setup.points} skill points`);
    // --- HUD additions -------------------------------------------------------------------------------
    // Fifteen pickups arrived at once: the feed keeps the newest five and lets the rest fade.
    await t.page.waitForFunction(() => !document.querySelector('.ra-points-badge').hidden && document.querySelectorAll('.ra-feed-line.ra-out').length >= 10, null, { timeout: 20000 });
    const hud = await t.eval(() => ({
      badge: !document.querySelector('.ra-points-badge').hidden && document.querySelector('.ra-points-badge').textContent,
      feed: [...document.querySelectorAll('.ra-feed-line:not(.ra-out)')].map((e) => e.textContent),
      xp: document.querySelector('.ra-xp-tick').textContent,
    }));
    console.log('hud', JSON.stringify(hud));
    check(typeof hud.badge === 'string' && /skill points? to spend/i.test(hud.badge) && hud.badge.includes('K'), 'unspent skill point badge shows with its hotkey');
    check(hud.feed.length > 0 && hud.feed.length <= 5, `pickup feed lists recent pickups (${hud.feed.length})`);
    check(/^\+[\d,.k]+ XP$/.test(hud.xp), `XP tick shows the gain (${hud.xp})`);
    const merged = await t.eval(() => {
      const g = window.__client.game;
      g.items.giveKey(g.player, 'berries', 2);
      g.items.giveKey(g.player, 'berries', 3);
      const lines = [...document.querySelectorAll('.ra-feed-line:not(.ra-out)')].filter((e) => e.textContent.includes('Berries'));
      return { lines: lines.length, text: lines[0] && lines[0].textContent };
    });
    check(merged.lines === 1 && /x(5|10)$/.test(merged.text), `repeated pickups merge into one line (${merged.text})`);

    // A new character who opens no window for a minute is shown the window keys, once.
    check(await t.eval(() => document.querySelector('.ra-hint').hidden), 'no window-keys hint at first');
    await t.eval(() => window.__client.ui.update(61));
    await frames(t, 2);
    const hint = await t.eval(() => ({ hidden: document.querySelector('.ra-hint').hidden, text: [...document.querySelectorAll('.ra-hint-item')].map((e) => e.textContent).join(' ') }));
    check(!hint.hidden && hint.text === 'IInventory KSkills MMap', `after a minute without opening a window the hint shows (${hint.text})`);

    // --- inventory -----------------------------------------------------------------------------------
    await press(t, 'KeyI');
    check(await isOpen(t, 'inventory'), 'I opens the inventory');
    await frames(t, 2);
    check(await t.eval(() => document.querySelector('.ra-hint').hidden && window.__client.game.player.player.flags.uiWindowKeysHint === 1), 'opening a window dismisses the hint for good');
    check(await t.eval(() => window.__client.ui.isBlocking()), 'the inventory blocks game input');
    check((await t.eval(() => document.querySelectorAll('.ra-inv-grid .ra-item').length)) === 40, '40 pack slots');
    check(await t.eval((i) => document.querySelector(`[data-slot="bag:${i}"]`).classList.contains('ra-item-blocked'), setup.cloth), 'gear of another class is marked');
    let problems = await windowProblems(t);
    check(problems.length === 0, `inventory layout fits${problems.length ? ': ' + problems.join('; ') : ''}`);

    // Hover: rich tooltip with a comparison against the equipped sword.
    const swordCell = await center(t, `[data-slot="bag:${setup.sword}"]`);
    await t.page.mouse.move(swordCell.x, swordCell.y);
    await frames(t, 2);
    const tip = await t.eval(() => {
      const el = document.querySelector('.ra-tooltip');
      const r = el.getBoundingClientRect();
      return { hidden: el.hidden, text: el.textContent, inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
    });
    check(!tip.hidden && /Item level 4/.test(tip.text) && /Power/.test(tip.text) && /Compared with/.test(tip.text) && /Sells for/.test(tip.text), 'item tooltip lists level, stats, comparison and value');
    check(tip.inView, 'item tooltip stays inside the viewport');
    console.log('screenshot', await t.shot('panels-inventory'));

    // Double-click equips.
    await t.page.mouse.dblclick(swordCell.x, swordCell.y);
    await frames(t, 3);
    check((await player(t, () => window.__client.game.player.inventory.equipment.mainhand.key)) === 'copper_sword', 'double-click equips the sword');

    // Drag a potion onto quick slot 3.
    const potionAt = await t.eval(() => window.__client.game.player.inventory.slots.findIndex((s) => s && s.key === 'health_potion'));
    await drag(t, await center(t, `[data-slot="bag:${potionAt}"]`), await center(t, '[data-slot="quick:2"]'));
    check((await player(t, () => window.__client.game.player.inventory.quick[2])) === potionAt, 'dragging a potion onto a quick slot binds it');

    // Drag between pack slots.
    const move = await t.eval(() => {
      const inv = window.__client.game.player.inventory;
      const from = inv.slots.findIndex((s) => s && s.key === 'oak_log');
      const to = inv.slots.length - 1 - [...inv.slots].reverse().findIndex((s) => !s);
      return { from, to };
    });
    await drag(t, await center(t, `[data-slot="bag:${move.from}"]`), await center(t, `[data-slot="bag:${move.to}"]`));
    check((await t.eval((m) => {
      const inv = window.__client.game.player.inventory;
      return !inv.slots[m.from] && inv.slots[m.to] && inv.slots[m.to].key === 'oak_log';
    }, move)), 'dragging moves a stack to another pack slot');

    // Drag rare gear out of the window: asks first, then drops it into the world.
    const greatAt = await t.eval(() => window.__client.game.player.inventory.slots.findIndex((s) => s && s.key === 'copper_greatsword'));
    await drag(t, await center(t, `[data-slot="bag:${greatAt}"]`), { x: 14, y: 360 });
    check(await t.eval(() => !!document.querySelector('.ra-confirm')), 'dropping rare gear asks for confirmation');
    check((await t.eval((i) => !!window.__client.game.player.inventory.slots[i], greatAt)), 'nothing is dropped before confirming');
    await click(t, '.ra-confirm-yes');
    const dropped = await t.eval((i) => {
      const g = window.__client.game;
      return { gone: !g.player.inventory.slots[i], drops: g.entities.ofKind('drop').filter((d) => d.drop.stack.key === 'copper_greatsword').length };
    }, greatAt);
    check(dropped.gone && dropped.drops === 1, 'confirmed drop puts the item into the world');

    // Unequip by double-click, and the detail pane offers the touch path.
    const ringAt = await t.eval(() => window.__client.game.player.inventory.slots.findIndex((s) => s && s.key === 'copper_ring'));
    await click(t, `[data-slot="bag:${ringAt}"]`);
    check(await t.eval(() => !!document.querySelector('.ra-inv-detail [data-act="equip"]')), 'selecting an item shows its actions');
    await click(t, '.ra-inv-detail [data-act="equip"]');
    check((await player(t, () => window.__client.game.player.inventory.equipment.ring && window.__client.game.player.inventory.equipment.ring.key)) === 'copper_ring', 'the Equip action equips');
    const ringSlot = await center(t, '[data-slot="equip:ring"]');
    await t.page.mouse.dblclick(ringSlot.x, ringSlot.y);
    await frames(t, 3);
    check((await player(t, () => !window.__client.game.player.inventory.equipment.ring)), 'double-click on an equipment slot unequips');
    check((await t.eval(() => document.querySelectorAll('.ra-inv-stat').length)) >= 20, 'stats sheet lists the final stats');
    await click(t, '[data-act="sort"]');
    check((await player(t, () => window.__client.game.player.inventory.slots[0] !== null)), 'sort packs the items to the front');
    await press(t, 'Tab');
    check(!(await isOpen(t, 'inventory')), 'Tab closes the inventory');

    // --- skills ----------------------------------------------------------------------------------------
    await press(t, 'KeyK');
    check(await isOpen(t, 'skills'), 'K opens the skills window');
    const before = await player(t, () => ({ points: window.__client.game.player.player.skillPoints, skills: { ...window.__client.game.player.player.skills } }));
    check((await t.eval(() => document.querySelectorAll('.ra-sk-node').length)) === 19 && (await t.eval(() => document.querySelectorAll('.ra-sk-lines line').length)) >= 15, 'tree shows 19 nodes joined by prerequisite lines');
    await click(t, '[data-node="van_cleave"]');
    await click(t, '[data-node="van_ironhide"]');
    await click(t, '[data-node="van_ironhide"]');
    const after = await player(t, () => ({ points: window.__client.game.player.player.skillPoints, skills: { ...window.__client.game.player.player.skills }, loadout: window.__client.game.player.player.loadout.slice() }));
    check(after.skills.van_cleave === 1 && after.skills.van_ironhide === 2 && after.points === before.points - 3, `clicking nodes spends points (${before.points} -> ${after.points})`);
    check(await t.eval(() => document.querySelector('[data-node="van_cleave"]').classList.contains('ra-sk-maxed') && document.querySelector('[data-node="van_living_rampart"]').classList.contains('ra-sk-locked')), 'nodes show their state');
    console.log('loadout after learning', JSON.stringify(after.loadout));

    // Loadout: put Cleave into slot 3.
    await click(t, '[data-loadout="2"]');
    check(await t.eval(() => !!document.querySelector('[data-choice="vanguard_cleave"]')), 'a loadout slot lists the abilities that fit it');
    const choice = await center(t, '[data-choice="vanguard_cleave"]');
    await t.page.mouse.move(choice.x, choice.y);
    await frames(t, 2);
    check(await t.eval(() => /Cooldown/.test(document.querySelector('.ra-tooltip').textContent)), 'ability tooltip shows cooldown and cost');
    await click(t, '[data-choice="vanguard_cleave"]');
    check((await player(t, () => window.__client.game.player.player.loadout[2])) === 'vanguard_cleave', 'choosing an ability sets the loadout slot');
    await t.page.mouse.move((await center(t, '[data-node="van_bastion"]')).x, (await center(t, '[data-node="van_bastion"]')).y);
    await frames(t, 2);
    problems = await windowProblems(t);
    check(problems.length === 0, `skills layout fits${problems.length ? ': ' + problems.join('; ') : ''}`);
    console.log('screenshot', await t.shot('panels-skills'));

    // World tier is limited to what is unlocked.
    await click(t, '[data-tier="2"]');
    check((await player(t, () => window.__client.game.player.player.worldTier)) === 0, 'a sealed world tier cannot be chosen');
    await t.eval(() => window.__client.game.progression.unlockWorldTier(window.__client.game.player, 1));
    await frames(t, 2);
    await click(t, '[data-tier="1"]');
    check((await player(t, () => window.__client.game.player.player.worldTier)) === 1, 'an unlocked world tier can be chosen');
    await click(t, '[data-tier="0"]');

    // Respec asks, then refunds everything.
    await click(t, '[data-act="respec"]');
    check(await t.eval(() => !!document.querySelector('.ra-confirm')), 'respec asks for confirmation');
    await click(t, '.ra-confirm-yes');
    const respec = await player(t, () => ({ points: window.__client.game.player.player.skillPoints, spent: Object.keys(window.__client.game.player.player.skills).length }));
    check(respec.points === before.points && respec.spent === 0, 'respec refunds every point');
    await click(t, '[data-node="van_cleave"]');
    await press(t, 'KeyK');
    check(!(await isOpen(t, 'skills')), 'K closes the skills window');

    // --- crafting --------------------------------------------------------------------------------------
    await press(t, 'KeyC');
    check(await isOpen(t, 'crafting'), 'C opens handcrafting');
    check((await t.eval(() => document.querySelector('.ra-modal:not(.ra-under) .ra-window-title').textContent)) === 'Handcrafting', 'the window is titled for the station');
    await click(t, '[data-recipe="planks_oak"]');
    const planksBefore = await player(t, () => window.__client.game.items.count(window.__client.game.player, 'planks_oak'));
    await click(t, '[data-act="craft"]');
    const planksAfter = await player(t, () => window.__client.game.items.count(window.__client.game.player, 'planks_oak'));
    check(planksAfter === planksBefore + 4, `Craft makes the recipe once (${planksBefore} -> ${planksAfter})`);
    await click(t, '[data-act="craft5"]');
    check((await player(t, () => window.__client.game.items.count(window.__client.game.player, 'planks_oak'))) === planksAfter + 20, 'Craft 5 makes it five times');
    check(await t.eval(() => [...document.querySelectorAll('.ra-toast')].some((e) => /Crafted Oak Planks/i.test(e.textContent))), 'crafting raises a toast');
    await t.page.fill('.ra-craft-search', 'torch');
    await frames(t, 2);
    const filtered = await t.eval(() => [...document.querySelectorAll('.ra-craft-row')].map((e) => e.dataset.recipe));
    check(filtered.length > 0 && filtered.every((k) => k.includes('torch')), `the text filter narrows the list (${filtered.join(', ')})`);
    await t.page.fill('.ra-craft-search', '');
    await click(t, '.ra-craft-only');
    const craftable = await t.eval(() => [...document.querySelectorAll('.ra-craft-row')].every((e) => e.classList.contains('ra-can')));
    check(craftable, '"Can craft now" keeps only recipes with materials in the pack');
    await click(t, '.ra-craft-only');
    check(await t.eval(() => !document.querySelector('[data-recipe="skiff_kit"]') && !document.querySelector('[data-recipe="brazier"]')), 'locked recipes stay hidden until learned');
    problems = await windowProblems(t);
    check(problems.length === 0, `crafting layout fits${problems.length ? ': ' + problems.join('; ') : ''}`);
    console.log('screenshot', await t.shot('panels-crafting'));
    await press(t, 'Escape');

    // Interacting with a forge opens its recipes and the upgrade tab.
    await t.eval(() => {
      const g = window.__client.game;
      g.events.emit('interact', { player: g.player, focus: { type: 'block', kind: 'forge', prompt: 'Forge', block: { x: 0, y: 0, z: 0, id: 0 } } });
    });
    await frames(t, 2);
    check((await isOpen(t, 'crafting')) && (await t.eval(() => document.querySelector('.ra-modal:not(.ra-under) .ra-window-title').textContent)) === 'Forge', 'interacting with a forge opens the forge window');
    check(await t.eval(() => !!document.querySelector('[data-recipe="copper_ingot"]')), 'forge recipes are listed');
    await click(t, '.ra-tab[data-tab="upgrade"]');
    await click(t, '[data-gear="mainhand"]');
    const up = await t.eval(() => ({ gold: window.__client.game.player.inventory.gold, level: window.__client.game.player.inventory.equipment.mainhand.gear.upgrade, text: document.querySelector('.ra-craft-detail').textContent }));
    check(/Upgrade to \+1/.test(up.text) && /Gold/.test(up.text) && /Power/.test(up.text), 'the upgrade tab shows cost and stat gain');
    console.log('screenshot', await t.shot('panels-upgrade'));
    await click(t, '[data-act="upgrade"]');
    const up2 = await t.eval(() => ({ gold: window.__client.game.player.inventory.gold, level: window.__client.game.player.inventory.equipment.mainhand.gear.upgrade }));
    check(up2.level === up.level + 1 && up2.gold < up.gold, `Upgrade improves the gear and charges for it (+${up2.level}, ${up.gold} -> ${up2.gold} gold)`);
    await press(t, 'Escape');

    // --- world map -------------------------------------------------------------------------------------
    // The generator has no points of interest yet: stand in a waystone so the map has one to show.
    await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      const zone = g.world.generator.zoneAt(p.pos.x, p.pos.z);
      const poi = { id: 'poi:waystone:test', type: 'waystone', name: 'Old Road Waystone', x: p.pos.x + 60, y: p.pos.y, z: p.pos.z - 40, radius: 4, zoneId: zone.id, level: zone.level };
      const hidden = { ...poi, id: 'poi:camp:test', type: 'camp', name: 'Hidden Camp', x: p.pos.x - 80 };
      g.world.generator.poisInArea = (x0, z0, x1, z1) => [poi, hidden].filter((q) => q.x >= x0 && q.x <= x1 && q.z >= z0 && q.z <= z1);
      p.player.discovered[poi.id] = 1;
      p.player.liberated[zone.id] = 1;
      window.__travel = null;
      window.__client.ui.setMapAction((q) => (q.type === 'waystone' ? 'Travel here' : null), (q) => (window.__travel = q.id));
    });
    await press(t, 'KeyM');
    check(await isOpen(t, 'map'), 'M opens the world map');
    await t.page.waitForFunction(() => {
      const c = document.querySelector('.ra-map-canvas');
      return c && c.dataset.view && c.dataset.view.endsWith(',0');
    }, null, { timeout: 30000 });
    const view0 = await t.eval(() => document.querySelector('.ra-map-canvas').dataset.view.split(',').map(Number));
    const canvas = await center(t, '.ra-map-canvas');
    const painted = await t.eval(() => {
      const c = document.querySelector('.ra-map-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const seen = new Set();
      for (let i = 0; i < d.length; i += 4 * 997) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
      return seen.size;
    });
    check(painted > 4, `the map is drawn (${painted} distinct colours sampled)`);
    console.log('screenshot', await t.shot('panels-map'));

    // Click the waystone: the action button appears and calls the handler.
    const scale = view0[2];
    await t.page.mouse.move(canvas.x + 60 * scale, canvas.y - 40 * scale);
    await frames(t, 2);
    check(await t.eval(() => /Old Road Waystone/.test(document.querySelector('.ra-tooltip').textContent) && !document.querySelector('.ra-tooltip').hidden), 'a point of interest shows its name on hover');
    await t.page.mouse.down();
    await t.page.mouse.up();
    await frames(t, 3);
    check(await t.eval(() => !!document.querySelector('[data-act="mapaction"]')), 'a place with an action shows its button');
    await click(t, '[data-act="mapaction"]');
    check((await t.eval(() => window.__travel)) === 'poi:waystone:test', 'the map action handler is called with the place');

    // Pan by dragging, zoom with the wheel, recentre with the button.
    await drag(t, { x: canvas.x - 100, y: canvas.y + 60 }, { x: canvas.x + 80, y: canvas.y - 30 });
    await frames(t, 2);
    const view1 = await t.eval(() => document.querySelector('.ra-map-canvas').dataset.view.split(',').map(Number));
    check(Math.abs(view1[0] - view0[0]) > 100 && Math.abs(view1[1] - view0[1]) > 50, `dragging pans the map (${view0.slice(0, 2)} -> ${view1.slice(0, 2)})`);
    await t.page.mouse.move(canvas.x, canvas.y);
    await t.page.mouse.wheel(0, 400);
    await frames(t, 3);
    const view2 = await t.eval(() => document.querySelector('.ra-map-canvas').dataset.view.split(',').map(Number));
    check(view2[2] < view1[2], `the wheel zooms (${view1[2]} -> ${view2[2]})`);
    await click(t, '[data-act="recentre"]');
    const view3 = await t.eval(() => {
      const v = document.querySelector('.ra-map-canvas').dataset.view.split(',').map(Number);
      const p = window.__client.game.player.pos;
      return Math.abs(v[0] - p.x) < 2 && Math.abs(v[1] - p.z) < 2;
    });
    check(view3, 'the recentre button returns to the character');
    check((await t.eval(() => document.querySelectorAll('.ra-map-legenditem').length)) >= 8, 'the map has a legend');
    await press(t, 'KeyM');

    // --- journal ---------------------------------------------------------------------------------------
    await press(t, 'KeyJ');
    check(await isOpen(t, 'journal'), 'J opens the journal');
    const bestiary = await t.eval(() => ({
      known: [...document.querySelectorAll('[data-creature]')].map((e) => e.dataset.creature),
      unknown: document.querySelectorAll('[data-unknown]').length,
      hare: document.querySelector('[data-creature="dapplehare"]').textContent,
      fleece: document.querySelector('[data-creature="cloudfleece"]').textContent,
    }));
    check(bestiary.known.length === 3 && bestiary.unknown > 0, `bestiary lists known creatures and silhouettes (${bestiary.known.length} known, ${bestiary.unknown} unknown)`);
    check(/tamed with Berries/i.test(bestiary.hare) && !/tamed with/i.test(bestiary.fleece), 'the taming food is revealed after five kills');
    console.log('screenshot', await t.shot('panels-journal'));
    await click(t, '.ra-tab[data-tab="boons"]');
    check(await t.eval(() => /2 \/ 10/.test(document.querySelector('[data-boon="ember_hearthglow"]').textContent) && /\+50 Max Health/.test(document.querySelector('[data-boon="ember_hearthglow"]').textContent)), 'boons show stacks and their summed effect');
    await click(t, '.ra-tab[data-tab="statistics"]');
    check(await t.eval(() => /Time played/.test(document.querySelector('.ra-jr-body').textContent) && !!document.querySelector('[data-counter="itemsCrafted"]')), 'statistics have readable labels');
    await click(t, '.ra-tab[data-tab="discoveries"]');
    check(await t.eval(() => /Old Road Waystone/.test(document.querySelector('.ra-jr-body').textContent) || document.querySelectorAll('[data-zone]').length > 0), 'discoveries are grouped by land');
    await t.eval(() => window.__client.ui.registerJournalTab({ id: 'quests', title: 'Quests', order: 5, render: (el) => (el.textContent = 'No quests yet.') }));
    await frames(t, 2);
    check(await t.eval(() => document.querySelector('.ra-tab').dataset.tab === 'quests'), 'another module can add a journal tab');
    await click(t, '.ra-tab[data-tab="quests"]');
    check(await t.eval(() => document.querySelector('.ra-jr-body').textContent === 'No quests yet.'), 'the added tab renders');
    await press(t, 'KeyJ');
    check(!(await t.eval(() => window.__client.ui.isBlocking())), 'closing the last window returns control to the game');

    // Action bar tooltip.
    const slot = await center(t, '.ra-slot-ability .ra-slot-box');
    await t.page.mouse.move(slot.x, slot.y);
    await frames(t, 2);
    check(await t.eval(() => /Shield Bash/.test(document.querySelector('.ra-tooltip').textContent) && /Cooldown 8s/.test(document.querySelector('.ra-tooltip').textContent)), 'action bar tooltip shows description, cooldown and cost');
    await t.page.mouse.move(640, 300);

    // --- phone ---------------------------------------------------------------------------------------
    await t.page.setViewportSize({ width: 390, height: 844 });
    await frames(t, 4);
    await press(t, 'KeyI');
    problems = await windowProblems(t);
    check(problems.length === 0, `inventory fits a 390 px phone${problems.length ? ': ' + problems.join('; ') : ''}`);
    // Tap (touch pointer) selects and the detail pane carries the actions.
    const tapAt = await t.eval(() => window.__client.game.player.inventory.slots.findIndex((s) => s && s.key === 'copper_plate_chest'));
    await t.eval((i) => {
      const el = document.querySelector(`[data-slot="bag:${i}"]`);
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      const init = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      el.dispatchEvent(new PointerEvent('pointerdown', init));
      window.dispatchEvent(new PointerEvent('pointerup', init));
    }, tapAt);
    await frames(t, 2);
    check(await t.eval(() => /Chest/.test(document.querySelector('.ra-inv-detail').textContent) && !!document.querySelector('.ra-inv-detail [data-act="equip"]')), 'a tap selects an item and shows its details and actions');
    console.log('screenshot', await t.shot('panels-inventory-phone'));
    await press(t, 'KeyK');
    problems = await windowProblems(t);
    check(problems.length === 0, `skills fit a 390 px phone${problems.length ? ': ' + problems.join('; ') : ''}`);
    // A finger previews first, then learns.
    const tapNode = (key) => t.eval((k) => {
      const el = document.querySelector(`[data-node="${k}"]`);
      el.scrollIntoView({ block: 'center' });
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 9 }));
      el.click();
    }, key);
    const ranks = () => player(t, () => window.__client.game.player.player.skills.van_whetted_edge || 0);
    await tapNode('van_whetted_edge');
    await frames(t, 2);
    const firstTap = await ranks();
    await tapNode('van_whetted_edge');
    await frames(t, 2);
    check(firstTap === 0 && (await ranks()) === 1, 'on touch the first tap previews a node and the second learns it');
    console.log('screenshot', await t.shot('panels-skills-phone'));
    await press(t, 'KeyK');

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 2000) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.stack || e.message}`);
    try {
      console.log('screenshot', await t.shot('panels-failure'));
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 2000));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
