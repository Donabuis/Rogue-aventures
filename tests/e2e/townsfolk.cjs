/**
 * Townsfolk in a real browser: the people of the starting town, a conversation opened with the interact key, and
 * buying, selling and buying back with real clicks, on a desktop and on a phone. Run after `npm run build`.
 */
const { launch, FAST } = require('./harness.cjs');

let failed = false;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) failed = true;
};

/** Stand two steps in front of a person and look at them. */
const approach = (t, role) => t.eval((r) => {
  const g = window.__client.game;
  const npc = g.entities.ofKind('npc').find((e) => e.npc.role === r);
  if (!npc) return null;
  const spots = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].flatMap(([x, z]) => [2.2, 1.5].map((d) => ({ x: npc.pos.x + x * d, y: npc.pos.y, z: npc.pos.z + z * d })));
  const at = spots.find((p) => g.physics.isBoxFree(p, 0.35, 1.8) && g.world.isSolid(Math.floor(p.x), Math.floor(p.y) - 1, Math.floor(p.z)));
  if (!at) return null;
  g.physics.teleport(g.player, at);
  const yaw = Math.atan2(-(npc.pos.x - at.x), -(npc.pos.z - at.z));
  window.__client.input.yaw = yaw;
  window.__client.input.pitch = -0.12;
  g.player.yaw = yaw;
  return { id: npc.id, name: npc.name, npcId: npc.npc.npcId };
}, role);

const state = (t) => t.eval(() => {
  const g = window.__client.game;
  const talk = g.npcs.conversation();
  return {
    gold: g.player.inventory.gold, focus: g.focus && g.focus.prompt, talk: talk && { name: talk.name, options: talk.options.map((o) => o.id) },
    dialog: window.__client.ui.isOpen('dialog'), shop: window.__client.ui.isOpen('shop'),
    items: Object.fromEntries(g.player.inventory.slots.filter(Boolean).map((s) => [s.key, g.items.count(g.player, s.key)])),
  };
});

const until = (t, fn, arg) => t.page.waitForFunction(fn, arg, { timeout: 20000 });

async function desktop() {
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard', settings: FAST });
  try {
    await t.ready();
    await t.eval(() => {
      const g = window.__client.game;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      g.time.dayTime = 0.4;
      g.player.inventory.gold = 500;
    });
    await t.step(60);
    const people = await t.eval(() => window.__client.game.entities.ofKind('npc').map((e) => e.name));
    console.log('people', people.join('; '));
    check(people.length >= 9, `the town has its people (${people.length})`);

    // The plaza, seen from its edge towards the waystone.
    await t.eval(() => {
      const g = window.__client.game;
      g.physics.teleport(g.player, { x: 0.5, y: 71, z: 7.5 });
      window.__client.input.yaw = 0;
      window.__client.input.pitch = -0.2;
      g.player.yaw = 0;
    });
    await t.step(30);
    await t.wait(1500);
    await t.shot('townsfolk-plaza');

    const vendor = await approach(t, 'vendor');
    check(!!vendor, 'a vendor to walk up to');
    await t.step(10);
    await until(t, () => window.__client.game.focus && window.__client.game.focus.kind === 'talk');
    check((await state(t)).focus.startsWith('Talk to '), 'the prompt offers to talk');
    await t.page.keyboard.press('KeyE', { delay: 250 });
    await until(t, () => window.__client.ui.isOpen('dialog'));
    const talk = await state(t);
    check(talk.talk && vendor.name.startsWith(talk.talk.name), `talking to ${talk.talk && talk.talk.name}`);
    await t.wait(700);
    await t.shot('townsfolk-dialog');

    // A digit key picks an option: ask about the land, then for its dungeons, and come back.
    const press = async (id) => {
      const at = (await state(t)).talk.options.indexOf(id);
      await t.page.keyboard.press(`Digit${at + 1}`, { delay: 60 });
    };
    await press('land');
    await until(t, () => window.__client.game.npcs.conversation().topic === 'land');
    await press('land:dungeons');
    await until(t, () => /paces from here/.test(document.querySelector('.ra-npc-text').textContent));
    check(true, 'asked the way to the dungeons with the number keys');
    await t.page.click('[data-option="back"]');
    await t.page.click('[data-option="trade"]');
    await until(t, () => window.__client.ui.isOpen('shop') && !window.__client.ui.isOpen('dialog'));
    check(true, 'the shop opened from the conversation');

    const before = await state(t);
    const torch = await t.eval((id) => window.__client.game.npcs.stock(window.__client.game.player, id).find((e) => e.stack.key === 'torch'), vendor.npcId);
    await t.page.click('[data-entry="torch"]');
    await until(t, (g) => window.__client.game.player.inventory.gold !== g, before.gold);
    const one = await state(t);
    check(one.gold === before.gold - torch.price && one.items.torch === before.items.torch + 1, `bought a torch for ${torch.price} (gold ${before.gold} -> ${one.gold})`);
    await t.page.click('[data-amount="5"]');
    await t.page.click('[data-entry="torch"]');
    await until(t, (g) => window.__client.game.player.inventory.gold !== g, one.gold);
    const six = await state(t);
    check(six.items.torch === before.items.torch + 6 && six.gold === before.gold - 6 * torch.price, 'bought five more with the amount switch');
    await until(t, (n) => document.querySelector('[data-entry="torch"] .ra-shop-note').textContent === `${n} left`, torch.left - 6);
    check(true, 'the shelf shows what is left');

    const potionSlot = await t.eval(() => window.__client.game.player.inventory.slots.findIndex((s) => s && s.key === 'minor_health_potion'));
    await t.page.click(`[data-slot="${potionSlot}"]`, { modifiers: ['Shift'] });
    await until(t, () => window.__client.game.items.count(window.__client.game.player, 'minor_health_potion') === 0);
    const sold = await state(t);
    check(sold.gold > six.gold, `sold the potions (gold ${six.gold} -> ${sold.gold})`);
    await t.page.waitForSelector('[data-back="0"]');
    await t.page.hover('[data-item$="_pickaxe"]');
    await t.wait(500);
    await t.shot('townsfolk-shop');
    await t.page.click('[data-back="0"]');
    await until(t, () => window.__client.game.items.count(window.__client.game.player, 'minor_health_potion') > 0);
    check((await state(t)).gold === six.gold, 'bought them back for the same price');
    await t.page.keyboard.press('Escape', { delay: 60 });
    await until(t, () => !window.__client.ui.isOpen('shop'));

    // The innkeeper: a night passes with one click.
    await approach(t, 'cook');
    await t.eval(() => { window.__client.game.time.dayTime = 0.9; });
    await t.step(10);
    await until(t, () => window.__client.game.focus && window.__client.game.focus.kind === 'talk');
    const day = await t.eval(() => window.__client.game.time.day);
    await t.page.keyboard.press('KeyE', { delay: 250 });
    await until(t, () => window.__client.ui.isOpen('dialog'));
    check(await t.eval(() => document.querySelector('[data-option="trade"]').disabled), 'the larder is closed at night');
    await t.page.click('[data-option="rest"]');
    await until(t, (d) => window.__client.game.time.day === d + 1 && window.__client.game.time.dayTime < 0.3, day);
    check(true, 'rested until morning');
    const errors = await t.allErrors();
    check(errors.length === 0, `no errors ${errors.join(' | ').slice(0, 600)}`);
  } finally {
    await t.close();
  }
}

async function phone() {
  const t = await launch({ query: 'autostart=1&seed=1337&class=shade', viewport: { width: 390, height: 844 }, settings: FAST });
  try {
    await t.ready();
    await t.eval(() => {
      const g = window.__client.game;
      g.flags.ambientSpawnsOff = 1;
      g.time.dayTime = 0.4;
      g.player.inventory.gold = 500;
    });
    await t.step(60);
    const smith = await approach(t, 'smith');
    await t.step(10);
    await t.eval((id) => {
      const g = window.__client.game;
      g.npcs.talk(g.player, g.entities.get(id));
    }, smith.id);
    await until(t, () => window.__client.ui.isOpen('dialog'));
    await t.wait(700);
    await t.shot('townsfolk-dialog-phone');
    await t.page.click('[data-option="trade"]');
    await until(t, () => window.__client.ui.isOpen('shop'));
    await t.wait(500);
    await t.shot('townsfolk-shop-phone');
    const wide = await t.eval(() => {
      const body = document.querySelector('[data-panel="shop"] .ra-window-body');
      return body.scrollWidth - body.clientWidth;
    });
    check(wide <= 0, 'the shop fits the width of a phone');
    // A finger has no hover: the first tap on gear shows it, the button buys it.
    const gold = (await state(t)).gold;
    await t.eval(() => {
      const row = [...document.querySelectorAll('.ra-shop-row:not(.ra-shop-off):not(.ra-shop-poor)')][0];
      row.dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'touch' }));
    });
    check((await state(t)).gold === gold && (await t.page.isVisible('.ra-shop-sheet')), 'a tap on gear shows its details first');
    await t.page.click('.ra-shop-sheet .ra-btn-primary');
    await until(t, (g) => window.__client.game.player.inventory.gold < g, gold);
    check(true, 'and the button buys it');
    await t.page.click('.ra-shop-tabs [data-tab="sell"]');
    await t.wait(400);
    await t.shot('townsfolk-sell-phone');
    const errors = await t.allErrors();
    check(errors.length === 0, `no errors ${errors.join(' | ').slice(0, 600)}`);
  } finally {
    await t.close();
  }
}

(async () => {
  try {
    await desktop();
    await phone();
  } catch (err) {
    console.error(err);
    failed = true;
  }
  process.exit(failed ? 1 : 0);
})();
