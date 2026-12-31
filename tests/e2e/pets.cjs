/**
 * Companions in a real browser: win over a wild animal with the interact key, have it follow and take
 * orders, manage it in the companions window, tame a mount and ride it. Run after `npm run build`.
 */
const { launch } = require('./harness.cjs');

let failed = false;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) failed = true;
};

/** Spawn a creature on open ground a few blocks in front of the player and give the player its food. */
const stage = (t, key) => t.eval((k) => {
  const g = window.__client.game;
  const p = g.player;
  const input = window.__client.input;
  for (let turn = 0; turn < 16; turn++) {
    const yaw = p.yaw + (turn * Math.PI) / 8;
    const at = g.physics.findStandable(p.pos.x - Math.sin(yaw) * 3, p.pos.z - Math.cos(yaw) * 3, p.pos.y + 2, 0.6, 2.3);
    if (!at || Math.abs(at.y - p.pos.y) > 1.1) continue;
    const e = g.spawner.spawnCreature(k, at, { level: 1, yaw: yaw + Math.PI });
    if (!e) continue;
    input.yaw = yaw;
    input.pitch = -0.25;
    const food = window.__foods[k];
    g.items.giveKey(p, food, 12);
    return { id: e.id, name: e.name, team: e.combat.team };
  }
  return null;
}, key);

/** Turn the camera to the heading with the longest walkable run. Returns its length in blocks. */
const faceOpenGround = (t) => t.eval(() => {
  const g = window.__client.game;
  const p = g.player;
  let best = 0;
  let bestRun = -1;
  for (let i = 0; i < 16; i++) {
    const yaw = (i * Math.PI) / 8;
    let run = 0;
    let y = p.pos.y;
    for (; run < 40; run++) {
      const x = p.pos.x - Math.sin(yaw) * run;
      const z = p.pos.z - Math.cos(yaw) * run;
      const top = g.world.topSolidY(x, z) + 1;
      if (Math.abs(top - y) > 1.2 || g.world.isLiquid(Math.floor(x), top, Math.floor(z))) break;
      y = top;
    }
    if (run > bestRun) {
      bestRun = run;
      best = yaw;
    }
  }
  window.__client.input.yaw = best;
  window.__client.input.pitch = -0.2;
  return bestRun;
});

const faceEntity = (t, id, off = 0) => t.eval(([i, o]) => {
  const g = window.__client.game;
  const e = g.entities.get(i);
  const p = g.player;
  if (e) window.__client.input.yaw = Math.atan2(-(e.pos.x - p.pos.x), -(e.pos.z - p.pos.z)) + o;
}, [id, off]);

/** Offer food with the real interact key until the creature is ours. */
async function feed(t, id, shot) {
  for (let i = 0; i < 24; i++) {
    await faceEntity(t, id, 0.4);
    await t.wait(250);
    await t.page.keyboard.press('KeyE', { delay: 140 });
    await t.wait(350);
    const s = await t.eval((k) => {
      const g = window.__client.game;
      const e = g.entities.get(k);
      const bar = document.querySelector('.ra-pet-trust');
      return { owned: !!e && e.creature.ownerId === g.player.id, progress: e ? g.pets.tameProgress(g.player, e) : 0, bar: !!bar && bar.getClientRects().length > 0 };
    }, id);
    if (shot && s.progress > 0.5 && !s.owned) {
      check(s.bar, `trust meter shown while taming (${Math.round(s.progress * 100)}%)`);
      console.log('screenshot', await t.shot(shot));
      shot = null;
    }
    if (s.owned) return true;
    // Let it finish chewing without waiting for a slow renderer.
    await t.step(125);
  }
  return false;
}

const state = (t) => t.eval(() => {
  const g = window.__client.game;
  const p = g.player;
  const pet = g.pets.active(p);
  return {
    pos: { ...p.pos }, mode: p.body.mode, order: g.pets.currentOrder(p), mounted: g.pets.isMounted(p),
    pet: pet && { name: pet.name, dist: Math.hypot(pet.pos.x - p.pos.x, pet.pos.z - p.pos.z), pos: { ...pet.pos }, hp: pet.vitals.hp },
    frame: !!document.querySelector('.ra-pet-frame')?.getClientRects().length,
  };
});

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337&class=wayfarer', settings: { quality: 'low', viewDistance: 6 } });
  try {
    await t.ready();
    await t.eval(() => {
      const g = window.__client.game;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      window.__dbg.setTime(0.42);
      window.__foods = { cloudfleece: 'grain', mosshorn: 'sweetroot' };
    });
    // Out of the village, onto open grass.
    const meadow = await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      let best = null;
      let bestScore = Infinity;
      for (let r = 45; r <= 90; r += 5) {
        for (let i = 0; i < 24; i++) {
          const x = p.pos.x + Math.cos((i * Math.PI) / 12) * r;
          const z = p.pos.z + Math.sin((i * Math.PI) / 12) * r;
          if (!g.world.isLoaded(x + 14, z + 14) || !g.world.isLoaded(x - 14, z - 14)) continue;
          const y = g.world.topSolidY(x, z) + 1;
          let score = 0;
          for (let dx = -14; dx <= 14; dx += 2) {
            for (let dz = -14; dz <= 14; dz += 2) {
              const top = g.world.topSolidY(x + dx, z + dz) + 1;
              score += Math.abs(top - y) + (g.world.isLiquid(Math.floor(x + dx), top, Math.floor(z + dz)) ? 5 : 0);
            }
          }
          if (score < bestScore) {
            bestScore = score;
            best = { x, y, z };
          }
        }
      }
      if (best) window.__dbg.teleport(best.x, best.y, best.z);
      return best;
    });
    console.log('meadow', JSON.stringify(meadow));
    await t.step(60);

    // --- taming with the interact key
    const wild = await stage(t, 'cloudfleece');
    check(!!wild && wild.team === 'neutral', `wild creature staged: ${JSON.stringify(wild)}`);
    await t.wait(1200);
    const prompt = await t.eval(() => document.querySelector('.ra-prompt')?.textContent ?? '');
    check(prompt.includes('Offer') && prompt.includes('Cloudfleece'), `prompt names the food: "${prompt}"`);
    check(await feed(t, wild.id, 'pets-feeding'), 'fed until it became a companion');
    let s = await state(t);
    check(!!s.pet && s.frame, `companion out with its HUD frame: ${JSON.stringify(s.pet)}`);

    // --- following, with real movement keys
    await t.wait(2500);
    await faceOpenGround(t);
    const from = (await state(t)).pos;
    await t.page.keyboard.down('KeyW');
    for (let i = 0; i < 40; i++) {
      await t.wait(400);
      const now = (await state(t)).pos;
      if (Math.hypot(now.x - from.x, now.z - from.z) > 12) break;
    }
    await t.page.keyboard.up('KeyW');
    await t.wait(300);
    await t.step(120);
    s = await state(t);
    const walked = Math.hypot(s.pos.x - from.x, s.pos.z - from.z);
    check(walked > 5, `player walked ${walked.toFixed(1)} blocks`);
    check(s.pet.dist < 7, `pet kept up (${s.pet.dist.toFixed(1)} blocks away)`);
    await faceEntity(t, wild.id, 0.35);
    await t.wait(700);
    console.log('screenshot', await t.shot('pets-following'));

    // --- orders with the pet key, the window by holding it
    await t.page.keyboard.press('KeyF', { delay: 60 });
    await t.wait(700);
    s = await state(t);
    check(s.order === 'stay', `pet key orders it to stay (${s.order})`);
    await t.page.keyboard.press('KeyF', { delay: 60 });
    await t.wait(700);
    check((await state(t)).order === 'follow', 'and to follow again when there is nothing to attack');

    // --- riding needs the unlock
    await t.page.keyboard.press('KeyR', { delay: 140 });
    await t.wait(500);
    check(!(await state(t)).mounted, 'no riding before it is learned');
    await t.eval(() => window.__dbg.unlockAll());
    const stag = await stage(t, 'mosshorn');
    check(!!stag, 'wild mount staged');
    check(await feed(t, stag.id, null), 'mount tamed');
    await t.step(60);
    await t.page.keyboard.press('KeyR', { delay: 140 });
    await t.wait(900);
    s = await state(t);
    check(s.mounted && s.mode === 'mounted', `mounted with the mount key (${s.mode})`);
    // Ride towards open ground.
    await faceOpenGround(t);
    await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      window.__ride = { top: 0, gap: 0 };
      window.__rideTimer = setInterval(() => {
        const pet = g.pets.active(p);
        if (!pet || !g.pets.isMounted(p)) return;
        window.__ride.top = Math.max(window.__ride.top, Math.hypot(pet.vel.x, pet.vel.z));
        window.__ride.gap = Math.max(window.__ride.gap, Math.hypot(pet.pos.x - p.pos.x, pet.pos.z - p.pos.z));
      }, 30);
    });
    await t.page.keyboard.down('ShiftLeft');
    await t.page.keyboard.down('KeyW');
    for (let i = 0; i < 40; i++) {
      await t.wait(250);
      if (await t.eval(() => window.__ride.top > 12)) break;
    }
    await t.wait(400);
    await t.page.keyboard.up('KeyW');
    await t.page.keyboard.up('ShiftLeft');
    const ride = await t.eval(() => {
      clearInterval(window.__rideTimer);
      return window.__ride;
    });
    check(ride.top > 8.9, `gallops faster than a sprint (${ride.top.toFixed(1)} blocks/s)`);
    check(ride.gap < 0.01, 'the rider stays on its back');
    await t.eval(() => (window.__client.input.yaw += 1.4));
    await t.wait(900);
    console.log('screenshot', await t.shot('pets-riding'));
        await t.page.keyboard.press('KeyR', { delay: 140 });
    await t.wait(700);
    s = await state(t);
    check(!s.mounted && s.mode !== 'mounted', `dismounted (${s.mode})`);

    // --- the window
    await t.page.keyboard.down('KeyF');
    for (let i = 0; i < 40 && !(await t.eval(() => window.__client.ui.isOpen('companions'))); i++) await t.wait(250);
    await t.page.keyboard.up('KeyF');
    await t.wait(400);
    check(await t.eval(() => window.__client.ui.isOpen('companions')), 'holding the pet key opens the companions window');
    console.log('screenshot', await t.shot('pets-window'));
    check((await t.eval(() => document.querySelectorAll('.ra-pet-card').length)) === 2, 'both companions are listed');
    await t.page.click('.ra-pet-card.ra-pet-stabled button:has-text("Rename")');
    await t.page.fill('.ra-pet-rename input', 'Thistledown');
    await t.page.keyboard.press('Enter');
    await t.wait(300);
    check(await t.eval(() => window.__client.game.pets.pets(window.__client.game.player).some((r) => r.name === 'Thistledown')), 'renamed');
    await t.page.click('.ra-pet-card.ra-pet-out button:has-text("Release")');
    await t.page.click('.ra-confirm-yes');
    await t.wait(300);
    check((await t.eval(() => window.__client.game.pets.pets(window.__client.game.player).length)) === 1, 'released after confirming');
    await t.page.click('.ra-pet-card button:has-text("Call")');
    await t.wait(800);
    s = await state(t);
    check(s.pet && s.pet.name === 'Thistledown', 'called back out');

    await t.eval(() => window.__client.ui.openPanel('journal', { tab: 'companions' }));
    await t.wait(500);
    const tab = await t.eval(() => document.querySelector('.ra-jr-body')?.textContent ?? '');
    check(tab.includes('Cloudfleece') && tab.includes('Loves') && tab.includes('Mosshorn'), 'the journal lists what was tamed and what it loves');
    console.log('screenshot', await t.shot('pets-journal'));

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 1500) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.stack || e}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
