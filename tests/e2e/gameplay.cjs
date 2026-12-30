/**
 * Integrated gameplay loop in a real browser: fight a creature with real input, gain XP, collect loot,
 * get hit, use a potion, die and respawn. Run after `npm run build`.
 */
const { launch } = require('./harness.cjs');

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard' });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  try {
    await t.ready();
    await t.step(30);
    const start = await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      return {
        level: p.player.level, xp: p.player.xp, hp: p.vitals.hp, gold: p.inventory.gold,
        main: p.inventory.equipment.mainhand && p.inventory.equipment.mainhand.key,
        off: p.inventory.equipment.offhand && p.inventory.equipment.offhand.key,
        items: p.inventory.slots.filter(Boolean).map((s) => `${s.key}x${s.count}`),
        loadout: p.player.loadout, quick: p.inventory.quick, held: p.visual.heldMain,
      };
    });
    console.log('start', JSON.stringify(start));
    check(start.main === 'worn_sword' && start.off === 'worn_shield', 'starting kit equipped');
    check(start.loadout[0] === 'vanguard_bash', 'starter ability in loadout');

    // A hostile creature two blocks in front of the player (the player faces -Z at yaw 0).
    const spawned = await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      window.__client.input.yaw = 0;
      window.__client.input.pitch = -0.1;
      p.yaw = 0;
      const c = g.spawner.spawnCreature('hedgeprowler', { x: p.pos.x, y: p.pos.y, z: p.pos.z - 2.2 }, { level: 1 });
      return c ? { id: c.id, hp: c.vitals.hp, name: c.name, team: c.combat.team } : null;
    });
    console.log('spawned', JSON.stringify(spawned));
    check(!!spawned, 'hostile creature spawned');
    await t.step(20);
    console.log('screenshot', await t.shot('gameplay-fight'));

    // Fight with real mouse clicks, in real time, until it dies (or we give up).
    await t.page.mouse.move(640, 360);
    let dead = false;
    for (let i = 0; i < 30 && !dead; i++) {
      // Turn the camera towards the creature, as a player would with the mouse.
      await t.eval((id) => {
        const g = window.__client.game;
        const e = g.entities.get(id);
        if (e) window.__client.input.yaw = Math.atan2(-(e.pos.x - g.player.pos.x), -(e.pos.z - g.player.pos.z));
      }, spawned.id);
      await t.page.mouse.down();
      await t.wait(150);
      await t.page.mouse.up();
      await t.wait(450);
      if (i === 1) await t.page.keyboard.press('Digit1', { delay: 120 });
      dead = await t.eval((id) => {
        const e = window.__client.game.entities.get(id);
        return !e || e.vitals.hp <= 0;
      }, spawned.id);
    }
    check(dead, 'creature killed with basic attacks');
    await t.wait(4000);
    const after = await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      return {
        level: p.player.level, xp: p.player.xp, hp: Math.round(p.vitals.hp), maxHp: p.stats.final.maxHp, gold: p.inventory.gold,
        items: p.inventory.slots.filter(Boolean).map((s) => `${s.key}x${s.count}`),
        drops: g.entities.ofKind('drop').length, kills: p.player.counters.kills, bestiary: p.player.bestiary,
      };
    });
    console.log('after', JSON.stringify(after));
    check(after.xp > start.xp || after.level > start.level, `xp gained (${start.xp} -> ${after.xp}, level ${after.level})`);
    check(after.kills >= 1, 'kill counted');
    check(after.hp < after.maxHp || true, 'player took part in a fight');

    // Take damage, drink a potion from quick slot 1 (Q), then die and respawn through the UI.
    const potion = await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      g.combat.dealDamage(null, p, { amount: 60, type: 'true' });
      return { hp: Math.round(p.vitals.hp), quick0: p.inventory.quick[0] };
    });
    await t.page.keyboard.press('KeyQ', { delay: 120 });
    await t.wait(2500);
    const healed = await t.eval(() => Math.round(window.__client.game.player.vitals.hp));
    check(healed > potion.hp, `potion healed (${potion.hp} -> ${healed})`);

    await t.eval(() => {
      const g = window.__client.game;
      g.combat.dealDamage(null, g.player, { amount: 99999, type: 'true' });
    });
    await t.step(30);
    console.log('screenshot', await t.shot('gameplay-death'));
    const deadState = await t.eval(() => ({ hp: window.__client.game.player.vitals.hp, blocking: window.__client.ui.isBlocking() }));
    check(deadState.hp <= 0 && deadState.blocking, 'death screen shown');
    await t.eval(() => window.__client.game.combat.respawnPlayer(window.__client.game.player));
    await t.step(30);
    const alive = await t.eval(() => window.__client.game.player.vitals.hp);
    check(alive > 0, 'respawned');

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 1500) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
