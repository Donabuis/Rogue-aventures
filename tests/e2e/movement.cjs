/**
 * Movement test: real keyboard input drives the player on a flat platform built for the test.
 * Checks walking, sprinting, jumping and the dodge roll, and that nothing throws. Run after `npm run build`.
 */
const { launch, FAST } = require('./harness.cjs');

const RADIUS = 26;
const STONE = 2;

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337', settings: FAST });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  /** Let the frame loop pick up the keyboard state. */
  const settle = () => t.page.waitForTimeout(350);
  const state = () =>
    t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      return {
        x: p.pos.x, y: p.pos.y, z: p.pos.z,
        speed: Math.hypot(p.vel.x, p.vel.z),
        onGround: p.body.onGround, mode: p.body.mode, anim: p.visual.locomotion,
        stamina: p.vitals.stamina, iframes: p.combat.iframes,
        walk: p.body.walkSpeed * (p.stats.final.moveSpeed || 1),
        cues: window.__cues.slice(), landings: window.__landings,
      };
    });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  try {
    await t.ready();
    // A stone platform high above the terrain, centred on the player's column.
    const home = await t.eval(
      ({ radius, stone }) => {
        const g = window.__client.game;
        const p = g.player;
        const cx = Math.floor(p.pos.x);
        const cz = Math.floor(p.pos.z);
        let top = 0;
        for (let z = -radius; z <= radius; z++) for (let x = -radius; x <= radius; x++) top = Math.max(top, g.world.topSolidY(cx + x, cz + z));
        const y = Math.min(top + 12, 180);
        for (let z = -radius; z <= radius; z++) for (let x = -radius; x <= radius; x++) g.world.setBlock(cx + x, y - 1, cz + z, stone, { transient: true });
        window.__cues = [];
        window.__landings = 0;
        g.events.on('sfx', (c) => window.__cues.push(c.name));
        g.events.on('player:landed', () => window.__landings++);
        return { x: cx + 0.5, y, z: cz + 0.5 };
      },
      { radius: RADIUS, stone: STONE },
    );
    const goHome = async () => {
      await t.eval((h) => window.__dbg.teleport(h.x, h.y, h.z), home);
      await t.step(20);
    };
    await goHome();
    let s = await state();
    check(s.onGround && Math.abs(s.y - home.y) < 1e-6 && s.anim === 'idle', `standing on the platform (y ${s.y.toFixed(2)}, ${s.anim})`);

    // Walk.
    await t.page.keyboard.down('KeyW');
    await settle();
    const walkFrom = await state();
    await t.step(90);
    s = await state();
    check(dist(s, walkFrom) > 7, `walked ${dist(s, walkFrom).toFixed(1)} blocks in 1.5 s`);
    check(Math.abs(s.speed - s.walk) / s.walk < 0.1 && s.anim === 'walk', `walking at ${s.speed.toFixed(2)} blocks/s (${s.anim})`);
    check(s.cues.includes('footstep'), 'footsteps were heard');

    // Sprint.
    await goHome();
    const rested = (await state()).stamina;
    await t.page.keyboard.down('ShiftLeft');
    await settle();
    await t.step(40);
    s = await state();
    check(Math.abs(s.speed - s.walk * 1.55) / (s.walk * 1.55) < 0.1 && s.anim === 'run', `sprinting at ${s.speed.toFixed(2)} blocks/s (${s.anim})`);
    check(s.stamina < rested - 5, `sprinting used stamina (${rested.toFixed(0)} -> ${s.stamina.toFixed(0)})`);
    await t.page.keyboard.up('ShiftLeft');
    await t.page.keyboard.up('KeyW');
    await settle();
    await goHome();

    // Jump.
    const landingsBefore = (await state()).landings;
    await t.page.keyboard.down('Space');
    let apex = 0;
    for (let i = 0; i < 12; i++) {
      await t.page.waitForTimeout(60);
      await t.eval(() => window.__dbg.step(2));
      apex = Math.max(apex, (await state()).y - home.y);
    }
    await t.page.keyboard.up('Space');
    await t.step(80);
    s = await state();
    check(apex > 1.2 && apex < 2.4, `jumped ${apex.toFixed(2)} blocks high`);
    check(s.cues.includes('jump') && s.landings > landingsBefore && s.onGround, 'jump and landing were reported');

    // Dodge roll.
    await t.page.keyboard.down('KeyW');
    await settle();
    await goHome();
    const rollFrom = await state();
    await t.page.keyboard.down('ControlLeft');
    await settle();
    await t.page.keyboard.up('ControlLeft');
    await t.step(30);
    await t.page.keyboard.up('KeyW');
    s = await state();
    check(s.cues.includes('roll'), 'roll was triggered');
    check(dist(s, rollFrom) > 4.5, `rolled and ran ${dist(s, rollFrom).toFixed(1)} blocks`);
    check(s.stamina < rollFrom.stamina - 10, `rolling cost stamina (${rollFrom.stamina.toFixed(0)} -> ${s.stamina.toFixed(0)})`);
    check(s.mode === 'walk', `mode is ${s.mode}`);

    // Back down on the generated terrain under the platform: walk across it for the screenshot.
    const ground = await t.eval((h) => {
      const g = window.__client.game;
      const spot = g.physics.findStandable(h.x, h.z, h.y - 3);
      if (spot) g.physics.teleport(g.player, spot);
      return spot;
    }, home);
    check(!!ground && ground.y < home.y - 3, `found standing room on the terrain at y ${ground ? ground.y : '?'}`);
    await t.step(30);
    s = await state();
    check(s.onGround && Math.abs(s.y - ground.y) < 1e-6, `resting on the terrain (y ${s.y.toFixed(2)})`);
    await t.page.keyboard.down('KeyD');
    await settle();
    await t.step(45);
    const moved = await state();
    await t.page.keyboard.up('KeyD');
    check(dist(moved, s) > 2 && moved.mode !== 'dead', `crossed ${dist(moved, s).toFixed(1)} blocks of terrain (${moved.mode}, ${moved.anim})`);
    console.log('screenshot', await t.shot('movement'));

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 800) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('movement-fail'));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
