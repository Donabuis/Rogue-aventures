/**
 * The modules together, in a real browser: one character lives through a whole opening chapter. The townsfolk and the
 * story, a shop and the notice board, the waystone, a camp, a dungeon's key and door, the Warden and its boon,
 * building, a companion and the sound engine; then the page is reloaded, the journey continued from the title
 * screen, and everything has to be as it was. What the player presses or clicks is pressed and clicked here;
 * long walks and long fights are cut short. Run after `npm run build`.
 */
const { launch, FAST } = require('./harness.cjs');

const B = { AIR: 0, CHEST: 135, SEALED_DOOR: 141, BEACON: 156 };

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard&name=Tamsin', settings: FAST });
  const { page } = t;
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
    return ok;
  };
  const section = (name) => console.log(`--- ${name}`);
  const until = (fn, arg, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
  const isOpen = (id) => until((p) => window.__client.ui.isOpen(p), id, 20000);
  const closeAll = async () => {
    for (let i = 0; i < 5 && (await t.eval(() => window.__client.ui.isBlocking())); i++) {
      await page.keyboard.press('Escape', { delay: 60 });
      await t.wait(400);
    }
  };
  const press = async (code) => {
    await page.keyboard.press(code, { delay: 250 });
    await t.wait(300);
  };
  const story = () => t.eval(() => window.__client.game.quests.active(window.__client.game.player).find((q) => q.kind === 'main')?.key);
  /** Nothing may kill the traveller between two steps of the script. */
  const heal = () => t.eval(() => {
    const p = window.__client.game.player;
    p.vitals.hp = p.stats.final.maxHp;
  });
  /** Load the ground around a point and stand there. */
  const goTo = async (to) => {
    await t.eval((p) => window.__dbg.teleport(p.x, p.y + 1, p.z), to);
    await until((p) => {
      const w = window.__client.game.world;
      return [-24, 0, 24].every((dx) => [-24, 0, 24].every((dz) => w.isLoaded(p.x + dx, p.z + dz)));
    }, to, 60000);
    await t.eval((p) => {
      const at = window.__client.game.physics.findStandable(p.x, p.z, p.y + 2) || p;
      window.__dbg.teleport(at.x, at.y, at.z);
    }, to);
    await heal();
  };
  /** Turn until the crosshair, which looks over the shoulder, rests on the block and the game offers its use. */
  const face = async (block, kind) => {
    for (const [dx, dz] of [[0, 2], [2, 0], [0, -2], [-2, 0], [2, 2], [-2, -2], [2, -2], [-2, 2], [0, 3], [0, -3], [3, 0], [-3, 0]]) {
      const placed = await t.eval(({ b, dx: x, dz: z }) => {
        const g = window.__client.game;
        const at = g.physics.findStandable(b.x + x + 0.5, b.z + z + 0.5, b.y + 1);
        if (!at || Math.abs(at.y - b.y) > 1.2) return false;
        const clear = g.world.raycast({ x: at.x, y: at.y + 1.6, z: at.z }, (() => {
          const d = { x: b.x + 0.5 - at.x, y: b.y + 0.5 - at.y - 1.6, z: b.z + 0.5 - at.z };
          const n = Math.hypot(d.x, d.y, d.z);
          return { x: d.x / n, y: d.y / n, z: d.z / n };
        })(), 6, 'any');
        if (!clear || Math.abs(clear.x - b.x) + Math.abs(clear.z - b.z) + Math.abs(clear.y - b.y) > 1) return false;
        window.__dbg.teleport(at.x, at.y, at.z);
        return true;
      }, { b: block, dx, dz });
      if (!placed) continue;
      for (let i = 0; i < 8; i++) {
        await t.wait(350);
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
      }
    }
    return false;
  };
  /** Walk up to a townsperson and look at them until the game offers to talk. */
  const meet = async (role) => {
    const id = await t.eval((r) => {
      const g = window.__client.game;
      const npc = g.entities.ofKind('npc').find((e) => e.npc.role === r);
      if (!npc) return null;
      const spots = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]
        .flatMap(([x, z]) => [2.2, 1.5].map((d) => ({ x: npc.pos.x + x * d, y: npc.pos.y, z: npc.pos.z + z * d })));
      const at = spots.find((p) => g.physics.isBoxFree(p, 0.35, 1.8) && g.world.isSolid(Math.floor(p.x), Math.floor(p.y) - 1, Math.floor(p.z)));
      if (!at) return null;
      window.__dbg.teleport(at.x, at.y, at.z);
      window.__client.input.yaw = Math.atan2(-(npc.pos.x - at.x), -(npc.pos.z - at.z));
      window.__client.input.pitch = -0.12;
      return npc.id;
    }, role);
    if (id === null) return false;
    return until((n) => window.__client.game.focus?.kind === 'talk' && window.__client.game.focus.entityId === n, id, 15000);
  };
  const talkTo = async (role) => (await meet(role)) && (await press('KeyE'), isOpen('dialog'));
  const pick = async (option) => {
    await page.click(`[data-option="${option}"]`);
    await t.wait(300);
  };
  /** Bring a populated place to life from close by, unseen, then defeat everything in it. */
  const clearPlace = async (poi) => {
    await t.eval(() => window.__client.game.combat.applyStatus(null, window.__client.game.player, 'stealth', { duration: 120 }));
    const filled = await until((id) => {
      const s = window.__client.game.places.status(id);
      const alive = window.__client.game.entities.ofKind('creature').filter((e) => (e.creature.spawnId || '').startsWith(`place:${id}#`)).length;
      return s && s.total > 0 && alive === s.total - s.defeated ? s.total : 0;
    }, poi.id, 60000);
    const total = await t.eval((id) => window.__client.game.places.status(id)?.total ?? 0, poi.id);
    check(filled && total > 0, `${poi.name} is held by ${total} creatures`);
    await t.eval((id) => {
      const g = window.__client.game;
      for (const e of g.entities.ofKind('creature')) if ((e.creature.spawnId || '').startsWith(`place:${id}#`)) g.combat.dealDamage(g.player, e, { amount: 1e6, type: 'true' });
    }, poi.id);
    check(await until((id) => window.__client.game.flags[`cleared:${id}`] === 1 && window.__client.game.places.isCleared(id), poi.id, 10000), `${poi.name} is cleared`);
    await heal();
  };
  const under = (m) => ({ x: Math.floor(m.x), y: m.y - 1, z: Math.floor(m.z) });

  try {
    // ------------------------------------------------------------------------------------------ arriving
    section('the town');
    await t.ready();
    const land = await t.eval(() => {
      const g = window.__client.game;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      window.__dbg.setTime(0.35);
      const gen = g.world.generator;
      const zone = gen.zoneAt(g.player.pos.x, g.player.pos.z);
      const pois = gen.poisInArea(-220, -220, 220, 220).filter((p) => p.zoneId === zone.id).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
      const get = (...types) => {
        const p = pois.find((q) => types.includes(q.type));
        return p && { ...p, markers: gen.poiDetail(p.id).markers };
      };
      return { zoneId: zone.id, town: get('town', 'village'), camp: get('camp'), dungeon: get('dungeon'), lair: get('boss_lair'), way: get('waystone') };
    });
    const { town, camp, dungeon, lair, way, zoneId } = land;
    check(!!town && !!camp && !!dungeon && !!lair && !!way, `the land has all it needs: ${[town, camp, dungeon, lair, way].map((p) => p && p.name).join(', ')}`);

    check(!(await t.eval(() => window.__client.audio.stats().running)), 'silence before the first click');
    await page.mouse.click(640, 360);
    check(await until(() => window.__client.audio.stats().running, null, 10000), 'the first click starts the sound');

    check(await until(() => window.__client.game.entities.ofKind('npc').length >= 9), 'people live in the town');
    check((await story()) === 'main:elder', 'the story begins with the elder');
    check(await until(() => /Speak with the elder/.test(document.querySelector('.qt-tracker:not([hidden])')?.innerText ?? '')), 'and the tracker says so');

    // ------------------------------------------------------------------------------------------ the elder
    section('the elder');
    check(await talkTo('questgiver'), 'the elder can be talked to with the interact key');
    check((await story()) === 'main:pack', 'speaking with the elder moves the story on');
    const offered = await t.eval(() => window.__client.game.npcs.conversation().options.map((o) => o.id));
    check(['quest:offers', 'warden:land', 'quest:skip', 'land'].every((id) => offered.includes(id)), `the elder speaks of quests, the Warden and the land (${offered.join(' ')})`);
    await t.wait(500);
    console.log('screenshot', await t.shot('journey-elder'));
    await pick('warden:land');
    check((await isOpen('warden-word')) && (await until(() => !window.__client.ui.isOpen('dialog'), null, 5000)), 'the word about the Warden follows the conversation');
    await closeAll();
    await talkTo('questgiver');
    await pick('quest:offers');
    check(await isOpen('quest-offers'), 'the elder has work');
    await page.click('[data-panel="quest-offers"] .qt-card .ra-btn-primary');
    await t.wait(400);
    check(await t.eval(() => window.__client.game.quests.active(window.__client.game.player).some((q) => q.kind === 'side')), 'and it can be taken');
    await closeAll();
    check((await t.eval(() => window.__client.game.quests.tracked(window.__client.game.player)?.kind)) === 'main', 'the tracker stays with the story');

    // ------------------------------------------------------------------------------------------ shop and board
    section('trade and bounties');
    await t.eval(() => { window.__client.game.player.inventory.gold = 300; });
    check(await talkTo('vendor'), 'the trader can be talked to');
    await pick('trade');
    check(await isOpen('shop'), 'the shop opens');
    const purse = () => t.eval(() => ({ gold: window.__client.game.player.inventory.gold, torches: window.__client.game.items.count(window.__client.game.player, 'torch') }));
    const rich = await purse();
    await page.click('[data-entry="torch"]');
    await until((g) => window.__client.game.player.inventory.gold !== g, rich.gold);
    const bought = await purse();
    check(bought.torches === rich.torches + 1 && bought.gold < rich.gold, `bought a torch (${rich.gold} -> ${bought.gold} gold)`);
    const slot = await t.eval(() => window.__client.game.player.inventory.slots.findIndex((s) => s && s.key === 'minor_health_potion'));
    await page.click(`[data-slot="${slot}"]`, { modifiers: ['Shift'] });
    check(await until((g) => window.__client.game.player.inventory.gold > g, bought.gold), 'and sold some potions');
    await closeAll();

    const board = town.markers.find((m) => m.type === 'questboard');
    check(await face(under(board), 'questboard'), 'the notice board is offered under the crosshair');
    await press('KeyE');
    check(await isOpen('quest-offers'), 'and opens');
    check((await page.locator('[data-panel="quest-offers"] .qt-card').count()) === 3, 'with three bounties');
    await page.click('[data-panel="quest-offers"] .qt-card .ra-btn-primary');
    await t.wait(400);
    check(await t.eval(() => window.__client.game.quests.active(window.__client.game.player).some((q) => q.kind === 'bounty')), 'a bounty is taken');
    await closeAll();

    // ------------------------------------------------------------------------------------------ first steps
    section('the first lessons');
    await t.eval((c) => {
      const g = window.__client.game;
      const p = g.player;
      const slotOf = (key) => p.inventory.slots.findIndex((s) => s && s.key === key);
      g.items.equip(p, slotOf('worn_ring'));
      g.items.use(p, slotOf('hearth_loaf'));
      window.__dbg.teleport(c.x + 40, c.y + 3, c.z);
    }, camp);
    check(await until(() => window.__client.game.quests.active(window.__client.game.player).some((q) => q.key === 'main:wilds')), 'the pack is in order');
    await goTo({ x: camp.x + 40, y: camp.y, z: camp.z });
    await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      for (let i = 0; i < 3; i++) {
        const e = g.spawner.spawnCreature('hedgeprowler', { x: p.pos.x + 2, y: p.pos.y + 1, z: p.pos.z + i - 1 }, { level: 1 });
        g.combat.dealDamage(p, e, { amount: 1e5, type: 'true' });
      }
      if (p.player.level < 2) g.progression.addXp(p, g.progression.xpToNext(1));
    });
    check((await story()) === 'main:skill', 'creatures beaten outside the town count');
    await press('KeyK');
    check(await isOpen('skills'), 'the skills window opens');
    await closeAll();
    await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      // The first node that can be learned; asking for one that cannot changes nothing.
      for (const node of ['vanguard_hardened', ...[...document.querySelectorAll('[data-node]')].map((e) => e.dataset.node)]) g.progression.unlockSkill(p, node);
    });
    if ((await story()) === 'main:skill') {
      await press('KeyK');
      await page.waitForSelector('.ra-sk-node', { timeout: 10000 });
      const nodes = page.locator('.ra-sk-node');
      for (let i = 0; i < (await nodes.count()) && (await story()) === 'main:skill'; i++) {
        await nodes.nth(i).click();
        await t.wait(200);
        const learn = page.locator('[data-panel="skills"] .ra-btn-primary:not([disabled])');
        if (await learn.count()) await learn.first().click();
        await t.wait(200);
      }
      await closeAll();
    }
    check((await story()) === 'main:craft', 'a skill point is spent');
    const bench = town.markers.find((m) => m.type === 'station' && m.key === 'workbench');
    await goTo({ x: bench.x, y: bench.y, z: bench.z });
    check(await face(under(bench), 'workbench'), 'the workbench is in reach');
    await press('KeyE');
    check(await isOpen('crafting'), 'and opens the crafting window');
    await closeAll();
    await t.eval(() => {
      const { items, player } = window.__client.game;
      items.giveKey(player, 'oak_log', 4);
      items.giveKey(player, 'planks_oak', 1);
      items.giveKey(player, 'stick', 1);
      items.craft(player, 'sign');
    });
    check((await story()) === 'main:waystone', 'something was made at it');

    // ------------------------------------------------------------------------------------------ waystones
    section('waystones');
    const stone = town.markers.find((m) => m.type === 'waystone');
    check(await face(under(stone), 'waystone'), 'the town waystone is offered');
    await press('KeyE');
    check((await isOpen('travel')) && (await t.eval((id) => window.__client.game.places.isAttuned(window.__client.game.player, id), town.id)), 'touching it attunes it and opens the travel window');
    check((await story()) === 'main:camp', 'the story moves on to the camp');
    await closeAll();
    const wayStone = way.markers.find((m) => m.type === 'waystone');
    await goTo({ x: wayStone.x + 2, y: wayStone.y, z: wayStone.z + 2 });
    check(await face(under(wayStone), 'waystone'), 'so is the wayside stone');
    await press('KeyE');
    await isOpen('travel');
    check(await until((id) => {
      const b = document.querySelector(`.ra-pl-row[data-poi="${id}"] button`);
      return b && !b.disabled;
    }, town.id, 30000), 'which offers the way back to the town');
    await page.click(`.ra-pl-row[data-poi="${town.id}"] button`);
    check(await until((m) => Math.hypot(window.__client.game.player.pos.x - m.x, window.__client.game.player.pos.z - m.z) < 6, stone), 'and takes it');

    // ------------------------------------------------------------------------------------------ the camp
    section('the camp');
    await t.eval(() => window.__client.ui.openPanel('map'));
    check(await until(() => /Smoke at/.test(document.querySelector('.ra-map-canvas')?.dataset.markers ?? ''), null, 15000), 'the map marks the goal of the story');
    await t.wait(1500);
    console.log('screenshot', await t.shot('journey-map'));
    await closeAll();
    const target = await t.eval(() => window.__client.game.quests.active(window.__client.game.player).find((q) => q.key === 'main:camp').objectives[0].target.poiId);
    check(target === camp.id, 'the story sends the player to the nearest camp');
    await goTo({ x: camp.x, y: camp.y + 4, z: camp.z + 12 });
    await clearPlace(camp);
    check(await until(() => document.querySelector('.ra-banner:not([hidden]) .ra-banner-kicker')?.textContent === 'Victory', null, 60000), 'the victory is announced');
    check(await t.eval(() => window.__client.game.quests.active(window.__client.game.player).find((q) => q.key === 'main:camp').ready), 'the story knows of it');
    await goTo({ x: stone.x + 2, y: stone.y, z: stone.z + 2 });
    await until(() => window.__client.game.entities.ofKind('npc').some((e) => e.npc.role === 'questgiver'));
    check(await talkTo('questgiver'), 'back with the elder');
    await pick('quest:handin:main:camp');
    check(await t.eval(() => window.__client.game.player.player.unlocks.glider === 1), 'who hands over the glider');
    check((await story()) === 'main:dungeon', 'and speaks of the dungeon');
    await closeAll();

    // ------------------------------------------------------------------------------------------ the dungeon
    section('the dungeon');
    const keyChest = under(dungeon.markers.find((m) => m.type === 'chest' && m.key === 'key'));
    await t.eval(() => window.__client.game.combat.applyStatus(null, window.__client.game.player, 'stealth', { duration: 300 }));
    await goTo({ x: keyChest.x + 0.5, y: keyChest.y, z: keyChest.z + 1.5 });
    const door = await t.eval(({ d, id }) => {
      const w = window.__client.game.world;
      for (let y = 20; y < d.y; y++) for (let z = d.z - 45; z <= d.z + 45; z++) for (let x = d.x - 45; x <= d.x + 45; x++) if (w.isLoaded(x, z) && w.getBlock(x, y, z) === id) return { x, y, z };
      return null;
    }, { d: dungeon, id: B.SEALED_DOOR });
    check(!!door, 'the last door is sealed');
    check(await face(door, 'sealed_door'), 'the door can be tried');
    await press('KeyE');
    check((await t.eval((b) => window.__client.game.world.getBlock(b.x, b.y, b.z), door)) === B.SEALED_DOOR, 'it stays shut without the key');
    await heal();
    check(await face(keyChest, 'treasure'), 'the key chest is found');
    await press('KeyE');
    check(await until((id) => window.__client.game.places.hasKey(window.__client.game.player, id), dungeon.id, 10000), 'and holds the key');
    console.log('screenshot', await t.shot('journey-dungeon'));
    await heal();
    check(await face(door, 'sealed_door'), 'back at the door');
    await press('KeyE');
    check(await until(({ b, id }) => window.__client.game.world.getBlock(b.x, b.y, b.z) !== id, { b: door, id: B.SEALED_DOOR }, 10000), 'the key opens it');
    check((await t.eval((z) => window.__client.game.wardens.altarState(z), zoneId)) === 'dormant', 'the altar of the Warden still sleeps');
    await clearPlace(dungeon);
    check((await t.eval((z) => window.__client.game.wardens.altarState(z), zoneId)) === 'awake', 'and wakes with the dungeon cleared');
    check((await story()) === 'main:warden', 'the story calls for the Warden');

    // ------------------------------------------------------------------------------------------ the Warden
    section('the Warden');
    await t.eval(() => window.__client.game.combat.removeStatus(window.__client.game.player, 'stealth'));
    const altar = lair.markers.find((m) => m.type === 'boss');
    await goTo({ x: altar.x + 3, y: altar.y, z: altar.z });
    const altarBlock = under(altar);
    check(await face(altarBlock, 'boss_altar'), 'the altar is offered');
    await press('KeyE');
    check(await isOpen('warden-summon'), 'and asks before it calls');
    await page.click('.ra-wd-wake');
    check(await until((z) => !!window.__client.game.wardens.activeWarden(z), zoneId, 10000), 'the Warden is called');
    await until((z) => window.__client.game.wardens.activeWarden(z)?.visual.hidden === false, zoneId, 30000);
    let music = '';
    for (let i = 0; i < 60 && music !== 'boss'; i++) {
      await heal();
      await t.wait(400);
      music = await t.eval(() => window.__client.audio.stats().music.state);
    }
    check(music === 'boss', `the music rises to it (${music})`);
    await t.eval((z) => {
      const g = window.__client.game;
      const w = g.wardens.activeWarden(z);
      w.combat.iframes = 0;
      g.combat.dealDamage(g.player, w, { amount: 1e8, type: 'true' });
    }, zoneId);
    const won = await t.eval(({ z, a, id }) => {
      const g = window.__client.game;
      let lit = 0;
      for (let y = -6; y <= 8; y++) for (let x = -24; x <= 24; x++) for (let k = -24; k <= 24; k++) if (g.world.getBlock(a.x + x, a.y + y, a.z + k) === id) lit++;
      return { lit, free: g.wardens.isLiberated(z), jump: g.player.player.unlocks.doubleJump, flag: g.flags[`liberated:${z}`] };
    }, { z: zoneId, a: altarBlock, id: B.BEACON });
    check(won.free && won.flag === 1 && won.lit === 1 && won.jump === 1, `the land is free, its beacon burns and the double jump is learned ${JSON.stringify(won)}`);
    check((await story()) === 'main:horizon', 'the story looks to the next land');
    await page.waitForSelector('.ra-wd-boon', { timeout: 30000 });
    await t.wait(600);
    await page.click('.ra-wd-boon:nth-child(1)');
    check(await until(() => window.__client.game.player.player.boons.length === 1, null, 10000), 'a boon is chosen');
    await closeAll();

    // ------------------------------------------------------------------------------------------ building
    section('building');
    await goTo({ x: stone.x + 2, y: stone.y, z: stone.z + 2 });
    await t.eval(() => {
      const g = window.__client.game;
      window.__client.input.pitch = -0.6;
      for (const [key, n] of [['planks_oak', 20], ['chest', 1], ['iron_pickaxe', 1]]) g.items.giveKey(g.player, key, n);
    });
    await press('KeyB');
    check(await until(() => window.__client.game.building.isBuildMode(window.__client.game.player), null, 8000), 'build mode turns on in the town');
    await until(() => window.__client.game.building.target(window.__client.game.player) !== null, null, 8000);
    const townBlock = await t.eval(() => ({ ...window.__client.game.building.target(window.__client.game.player) }));
    await page.mouse.move(640, 360);
    await page.mouse.down();
    await t.wait(2500);
    await page.mouse.up();
    check((await t.eval((b) => window.__client.game.world.getBlock(b.x, b.y, b.z), townBlock)) === townBlock.id, 'but the town may not be dug up');
    await press('KeyB');

    const site = await t.eval(() => {
      const g = window.__client.game;
      const gen = g.world.generator;
      let best = null;
      for (let r = 60; r < 200; r += 6) {
        for (let a = 0; a < 24; a++) {
          const x = Math.round(Math.cos((a / 12) * Math.PI) * r);
          const z = Math.round(Math.sin((a / 12) * Math.PI) * r);
          if (gen.poisInArea(x - 60, z - 60, x + 60, z + 60).some((q) => Math.hypot(q.x - x, q.z - z) < q.radius + 8)) continue;
          const h = gen.surfaceHeight(x, z);
          let rough = h < 65 ? 99 : 0;
          for (let d = -5; d <= 5; d++) rough += Math.abs(gen.surfaceHeight(x + d, z) - h) + Math.abs(gen.surfaceHeight(x, z + d) - h);
          if (!best || rough < best.rough) best = { x, z, y: h + 1, rough };
        }
      }
      return best;
    });
    await goTo(site);
    await t.eval((s) => {
      const g = window.__client.game;
      for (let dx = -6; dx <= 6; dx++) for (let dz = -6; dz <= 6; dz++) for (let y = 0; y < 14; y++) g.world.setBlock(s.x + dx, s.y + y, s.z + dz, 0);
      window.__dbg.teleport(s.x + 0.5, s.y, s.z + 0.5);
      window.__client.input.yaw = 0;
      window.__client.input.pitch = -0.45;
    }, site);
    await t.wait(1200);
    await press('KeyB');
    await until(() => window.__client.game.building.target(window.__client.game.player) !== null, null, 8000);
    const dug = await t.eval(() => ({ ...window.__client.game.building.target(window.__client.game.player) }));
    await page.mouse.down();
    check(await until((b) => window.__client.game.world.getBlock(b.x, b.y, b.z) === 0, dug, 30000), 'outside the town a block breaks');
    await page.mouse.up();
    await t.eval(() => {
      window.__client.game.building.select(window.__client.game.player, 'chest');
      window.__client.input.yaw = 0.6;
    });
    await t.wait(1200);
    const chest = await t.eval(() => ({ ...window.__client.game.building.placement(window.__client.game.player) }));
    await page.mouse.down({ button: 'right' });
    check(await until(({ b, id }) => window.__client.game.world.getBlock(b.x, b.y, b.z) === id, { b: chest, id: B.CHEST }, 15000), 'and a chest is placed');
    await page.mouse.up({ button: 'right' });
    await press('KeyB');
    check(await t.eval((c) => {
      const g = window.__client.game;
      const at = g.player.inventory.slots.findIndex((s) => s && s.key === 'planks_oak');
      return g.building.moveStored(g.player, c.x, c.y, c.z, { side: 'pack', index: at }, null);
    }, chest), 'planks go into the chest');

    // ------------------------------------------------------------------------------------------ a companion
    section('a companion');
    const wild = await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      g.items.giveKey(p, 'grain', 12);
      const at = g.physics.findStandable(p.pos.x + 2, p.pos.z + 2, p.pos.y + 2, 0.6, 1.5) || { x: p.pos.x + 2, y: p.pos.y, z: p.pos.z + 2 };
      return g.spawner.spawnCreature('cloudfleece', at, { level: 1 }).id;
    });
    let tamed = false;
    for (let i = 0; i < 24 && !tamed; i++) {
      await t.eval((id) => {
        const g = window.__client.game;
        const e = g.entities.get(id);
        window.__client.input.yaw = Math.atan2(-(e.pos.x - g.player.pos.x), -(e.pos.z - g.player.pos.z)) + 0.4;
        window.__client.input.pitch = -0.25;
      }, wild);
      await t.wait(250);
      await page.keyboard.press('KeyE', { delay: 140 });
      await t.wait(350);
      tamed = await t.eval((id) => window.__client.game.entities.get(id)?.creature.ownerId === window.__client.game.player.id, wild);
      if (!tamed) await t.step(125);
    }
    check(tamed, 'a cloudfleece is won over with its favourite food');
    await t.eval((s) => window.__dbg.teleport(s.x + 0.5, s.y, s.z + 0.5), site);
    await t.step(200);
    check(await t.eval(() => {
      const g = window.__client.game;
      const pet = g.pets.active(g.player);
      return !!pet && Math.hypot(pet.pos.x - g.player.pos.x, pet.pos.z - g.player.pos.z) < 8;
    }), 'and follows');
    await t.wait(1200);
    console.log('screenshot', await t.shot('journey-companion'));

    const cues = await t.eval(() => {
      const s = window.__client.audio.stats();
      return s.cueLog.filter((c) => c.played).length;
    });
    check(cues > 0, `the sound engine played the cues of all this (${cues} in its log)`);

    // ------------------------------------------------------------------------------------------ save, reload, continue
    section('after a reload');
    /** Everything the modules have to remember, as plain data. */
    const remembered = () => t.eval(({ townId, wayId, z, c, dungeonId, campId, d }) => {
      const g = window.__client.game;
      const p = g.player;
      return {
        name: p.player.name, level: p.player.level, gold: p.inventory.gold,
        quests: g.quests.active(p).map((q) => [q.id, q.key, q.ready, q.objectives.map((o) => o.progress)]),
        tracked: g.quests.tracked(p)?.id ?? null, chronicle: g.quests.chronicle(p).length,
        reputation: g.npcs.reputation(p, townId), attuned: [townId, wayId].map((id) => g.places.isAttuned(p, id)),
        cleared: [campId, dungeonId].map((id) => [g.places.isCleared(id), g.flags[`cleared:${id}`]]), key: g.places.hasKey(p, dungeonId),
        free: g.wardens.isLiberated(z), altar: g.wardens.altarState(z), boons: [...p.player.boons], unlocks: { ...p.player.unlocks },
        pets: g.pets.pets(p).map((r) => [r.petId, r.creatureKey, r.name, r.level]),
        chest: g.world.isLoaded(c.x, c.z) ? (g.building.container(c.x, c.y, c.z) ?? []).filter(Boolean).map((s) => [s.key, s.count]) : 'not loaded',
        dug: g.world.getBlock(d.x, d.y, d.z), respawn: p.player.respawn && Math.round(p.player.respawn.x),
      };
    }, { townId: town.id, wayId: way.id, z: zoneId, c: chest, dungeonId: dungeon.id, campId: camp.id, d: dug });
    await t.eval(() => { window.__client.game.paused = true; });
    const before = await remembered();
    console.log('before', JSON.stringify(before));
    check(before.reputation > 0 && before.pets.length === 1 && before.chest.length === 1 && before.attuned.every(Boolean), 'there is something to remember');
    await t.eval(async () => {
      const c = window.__client;
      const saved = new Promise((resolve) => c.game.events.once('game:saved', (e) => resolve(e.slot)));
      c.game.events.emit('game:saveRequest', {});
      await saved;
      await c.storage.flush();
    });
    const earlier = await t.allErrors();
    await page.goto(t.url);
    await page.waitForSelector('.ra-title-menu button:has-text("Continue"):not([disabled])', { timeout: 30000 });
    await page.click('.ra-title-menu button:has-text("Continue")');
    await page.click('.ra-save-list .ra-save .ra-btn-primary');
    await t.ready();
    await until((c) => window.__client.game.world.isLoaded(c.x, c.z), chest, 60000);
    await until(() => window.__client.game.pets.active(window.__client.game.player) !== null, null, 30000);
    const after = await remembered();
    for (const key of Object.keys(before)) {
      const [a, b] = [JSON.stringify(before[key]), JSON.stringify(after[key])];
      check(a === b, `${key} survived${a === b ? '' : `: ${a} became ${b}`}`);
    }
    check(await t.eval(() => window.__client.game.pets.active(window.__client.game.player) !== null), 'the companion is back at the player\'s side');
    await page.mouse.click(640, 360);
    check(await until(() => /Next Dark Hill/.test(document.querySelector('.qt-tracker:not([hidden])')?.innerText ?? ''), null, 15000), 'the tracker picks the story up again');
    const beacon = await t.eval(({ a, id }) => {
      const g = window.__client.game;
      window.__dbg.teleport(a.x + 0.5, a.y + 30, a.z + 0.5);
      return { a, id, tick: g.time.tick };
    }, { a: altarBlock, id: B.BEACON });
    check(await until(({ a, id }) => {
      const w = window.__client.game.world;
      if (![-24, 24].every((dx) => [-24, 24].every((dz) => w.isLoaded(a.x + dx, a.z + dz)))) return false;
      for (let y = -6; y <= 8; y++) for (let x = -24; x <= 24; x++) for (let k = -24; k <= 24; k++) if (w.getBlock(a.x + x, a.y + y, a.z + k) === id) return true;
      return false;
    }, beacon, 60000), 'the beacon still burns');

    // Every tab of the journal, filled by the module it belongs to.
    await t.eval(() => window.__client.ui.openPanel('journal'));
    await page.waitForSelector('.ra-jr-body', { timeout: 15000 });
    const tabs = await t.eval(() => [...document.querySelectorAll('[data-panel="journal"] [data-tab]')].filter((e) => e.tagName === 'BUTTON').map((e) => e.dataset.tab));
    check(['quests', 'wardens', 'companions', 'inscriptions'].every((id) => tabs.includes(id)), `the journal has every module's tab (${tabs.join(' ')})`);
    for (const id of tabs) {
      await page.click(`[data-panel="journal"] button[data-tab="${id}"]`);
      if (!(await until((x) => document.querySelector('.ra-jr-body')?.dataset.tab === x && document.querySelector('.ra-jr-body').childElementCount > 0, id, 10000))) check(false, `journal tab ${id} is empty`);
    }
    console.log('screenshot', await t.shot('journey-journal'));

    const errors = [...earlier, ...(await t.allErrors())];
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 1500) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.stack}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('journey-fail'));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
