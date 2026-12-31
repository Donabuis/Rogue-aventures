/**
 * Input, camera and aim assist in a real browser: keyboard, mouse (pointer lock or drag-look), wheel zoom, a mocked
 * gamepad, touch controls on a phone-sized touch context, camera collision, melee aim assist and lock-on.
 * Run after `npm run build`. Screenshots: tests/e2e/out/input-*.png
 */
const path = require('path');
const { launch, startWith, FAST, OUT } = require('./harness.cjs');

/** Helpers installed in the page as window.__t. */
function installHelpers() {
  const c = window.__client;
  window.__t = {
    /** A flat, empty square with open air above it and the player standing on it; `lift` raises it that many blocks, out of reach of the townsfolk. */
    arena(half, lift = 0) {
      const g = c.game;
      const w = g.world;
      const p = g.player;
      const cx = Math.floor(p.pos.x);
      const cz = Math.floor(p.pos.z);
      const y0 = Math.floor(p.pos.y) - 1 + lift;
      const ground = w.getBlock(cx, y0 - lift, cz) || 1;
      for (let z = -half; z <= half; z++) {
        for (let x = -half; x <= half; x++) {
          if (w.getBlock(cx + x, y0, cz + z) !== ground) w.setBlock(cx + x, y0, cz + z, ground, { transient: true });
          for (let y = 1; y <= 14; y++) if (w.getBlock(cx + x, y0 + y, cz + z) !== 0) w.setBlock(cx + x, y0 + y, cz + z, 0, { transient: true });
        }
      }
      g.physics.teleport(p, { x: cx + 0.5, y: y0 + 1, z: cz + 0.5 });
      return { x: cx + 0.5, y: y0 + 1, z: cz + 0.5, ground };
    },
    /** Screen position of a world point in normalized device coordinates (x right, y up, both -1..1), w > 0 in front. */
    project(x, y, z) {
      const cam = c.render.ctx.camera;
      const v = cam.matrixWorldInverse.elements;
      const m = cam.projectionMatrix.elements;
      const vx = v[0] * x + v[4] * y + v[8] * z + v[12];
      const vy = v[1] * x + v[5] * y + v[9] * z + v[13];
      const vz = v[2] * x + v[6] * y + v[10] * z + v[14];
      const px = m[0] * vx + m[4] * vy + m[8] * vz + m[12];
      const py = m[1] * vx + m[5] * vy + m[9] * vz + m[13];
      const pw = m[3] * vx + m[7] * vy + m[11] * vz + m[15];
      return { x: px / pw, y: py / pw, w: pw };
    },
    /** Rectangle the player's body covers on screen, in NDC. */
    bodyRect() {
      const p = c.game.player;
      const r = p.body.radius;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const dx of [-r, r]) for (const dz of [-r, r]) for (const dy of [0, p.body.height]) {
        const s = this.project(p.pos.x + dx, p.pos.y + dy, p.pos.z + dz);
        minX = Math.min(minX, s.x);
        maxX = Math.max(maxX, s.x);
        minY = Math.min(minY, s.y);
        maxY = Math.max(maxY, s.y);
      }
      return { minX, maxX, minY, maxY };
    },
    /** A creature that stands still (no AI), for aiming at. */
    dummy(dx, dz, key) {
      const g = c.game;
      const p = g.player;
      const e = g.spawner.spawnCreature(key || 'hedgeprowler', { x: p.pos.x + dx, y: p.pos.y, z: p.pos.z + dz }, { level: 1 });
      if (!e) return null;
      delete e.ai;
      e.vitals.hp = e.stats.final.maxHp = Math.max(e.vitals.hp, 400);
      return { id: e.id, hp: e.vitals.hp, team: e.combat.team };
    },
    state() {
      const g = c.game;
      const p = g.player;
      const cam = c.render.ctx.camera.position;
      return {
        x: p.pos.x, y: p.pos.y, z: p.pos.z, vy: p.vel.y, yaw: p.yaw, onGround: p.body.onGround,
        camYaw: c.input.yaw, camPitch: c.input.pitch, zoom: c.input.zoom,
        cam: { x: cam.x, y: cam.y, z: cam.z }, camDist: Math.hypot(cam.x - p.pos.x, cam.y - (p.pos.y + p.body.eyeHeight), cam.z - p.pos.z),
        moveX: g.input.moveX, moveZ: g.input.moveZ, blocked: g.input.blocked, locked: c.input.pointerLocked, mode: c.input.lookMode,
        target: p.combat.targetId, fov: c.render.ctx.camera.fov,
      };
    },
  };
}

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard', settings: FAST });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  const state = () => t.eval(() => window.__t.state());
  const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  /** Displacement of `b` from `a` along the camera's forward and right for a camera yaw. */
  const along = (a, b, yaw) => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    return { forward: -Math.sin(yaw) * dx - Math.cos(yaw) * dz, right: Math.cos(yaw) * dx - Math.sin(yaw) * dz, dist: Math.hypot(dx, dz) };
  };

  try {
    await t.ready();
    await t.eval(installHelpers);
    await t.eval(() => {
      const g = window.__client.game;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      window.__dbg.setTime(0.5);
      window.__ctx = [];
      window.addEventListener('contextmenu', (e) => window.__ctx.push(e.defaultPrevented));
    });
    await t.step(30);
    const arena = await t.eval(() => window.__t.arena(28, 40)); // Out of reach: next to a villager, A on the pad means talking.
    await t.eval(() => {
      window.__client.input.yaw = 0;
      window.__client.game.player.yaw = 0;
    });
    await t.wait(2500);

    // --- default view: over the shoulder, the crosshair clear of the character ---
    const view = await t.eval(() => {
      const c = window.__client;
      const g = c.game;
      const hit = g.world.raycast(g.input.aimOrigin, g.input.aimDir, 80, 'solid');
      const p = g.player;
      return {
        rect: window.__t.bodyRect(), pitch: c.input.pitch, zoom: c.input.zoom,
        aimDist: hit ? Math.hypot(hit.px - p.pos.x, hit.pz - p.pos.z) : null,
        aim: { ...g.input.aimDir }, origin: { ...g.input.aimOrigin }, camPos: { ...c.render.ctx.camera.position },
      };
    });
    console.log('default view', JSON.stringify(view));
    const r = view.rect;
    const margin = 0.04;
    const clear = r.maxX < -margin || r.minX > margin || r.maxY < -margin || r.minY > margin;
    check(clear, `character does not cover the crosshair (body spans x ${r.minX.toFixed(2)}..${r.maxX.toFixed(2)}, y ${r.minY.toFixed(2)}..${r.maxY.toFixed(2)} of the screen)`);
    check(r.maxX < 0, 'character sits left of the crosshair (camera over the right shoulder)');
    check(Math.abs(view.pitch) < 0.2, `default pitch is near level (${view.pitch.toFixed(2)})`);
    check(view.aimDist === null || view.aimDist > 12, `crosshair ray reaches far ahead (${view.aimDist === null ? 'open sky' : view.aimDist.toFixed(1) + ' blocks'})`);
    check(Math.hypot(view.origin.x - view.camPos.x, view.origin.y - view.camPos.y, view.origin.z - view.camPos.z) < 0.2, 'aim ray starts at the camera');
    console.log('screenshot', await t.shot('input-default'));

    // --- pointer lock on a canvas click, and looking with the mouse either way ---
    await t.page.mouse.move(640, 360);
    await t.page.mouse.down({ button: 'right' });
    await t.wait(400);
    const held = await t.eval(() => ({ special: window.__client.game.input.held.special, ctx: window.__ctx.slice() }));
    check(held.special, 'right mouse button reads as the special action');
    check(held.ctx.length === 0 || held.ctx.every(Boolean), `no context menu on right click (${held.ctx.length} contextmenu events, all prevented)`);
    const lockState = await state();
    console.log(`pointer lock: headless Chromium ${lockState.locked ? 'GRANTED' : 'did NOT grant'} the lock; look mode is "${lockState.mode}"`);
    // Drag with the button held: turns the camera whether the pointer is captured or not.
    const yaw0 = lockState.camYaw;
    for (let i = 1; i <= 8; i++) {
      await t.page.mouse.move(640 - i * 78.5, 360, { steps: 2 });
      await t.wait(60);
    }
    await t.wait(300);
    await t.page.mouse.up({ button: 'right' });
    await t.wait(300);
    const turned = await state();
    const turn = angle(yaw0, turned.camYaw);
    console.log('turned', turn.toFixed(3), 'rad; locked now', turned.locked);
    check(Math.abs(turn - Math.PI / 2) < 0.12, `dragging 628 px left turned the camera 90 degrees left (${((turn * 180) / Math.PI).toFixed(1)} deg)`);
    if (turned.locked) {
      // Captured: the mouse turns the camera without any button.
      await t.page.mouse.move(640 - 628 + 100, 360, { steps: 4 });
      await t.wait(300);
      const free = await state();
      check(Math.abs(angle(turned.camYaw, free.camYaw)) > 0.15, 'captured pointer turns the camera without a button held');
      // A menu releases the pointer; the next canvas click captures it again.
      await t.page.keyboard.press('Escape');
      await t.wait(500);
      const paused = await t.eval(() => ({ open: window.__client.ui.isOpen('pause'), locked: window.__client.input.pointerLocked, blocked: window.__client.game.input.blocked }));
      check(paused.open && !paused.locked && paused.blocked, 'opening the pause menu releases the pointer and blocks gameplay input');
      await t.eval(() => window.__client.ui.closePanel('pause'));
      await t.wait(1500);
      await t.page.mouse.click(640, 360);
      await t.wait(500);
      check((await state()).locked, 'clicking the canvas again re-captures the pointer');
    } else {
      // Not captured: without a button the camera must stay put.
      await t.page.mouse.move(300, 300, { steps: 4 });
      await t.wait(300);
      const still = await state();
      check(Math.abs(angle(turned.camYaw, still.camYaw)) < 0.01, 'uncaptured pointer does not turn the camera without a button');
    }

    // --- W walks forward relative to the turned camera ---
    await t.eval(() => {
      window.__client.input.yaw = Math.PI / 2;
      window.__client.input.pitch = -0.12;
    });
    await t.wait(200);
    const w0 = await state();
    await t.page.keyboard.down('KeyW');
    await t.wait(1500);
    await t.page.keyboard.up('KeyW');
    await t.wait(300);
    const w1 = await state();
    const walked = along(w0, w1, Math.PI / 2);
    check(walked.forward > 2.5 && Math.abs(walked.right) < walked.forward * 0.2, `W moved ${walked.forward.toFixed(1)} blocks forward relative to the camera (west), ${walked.right.toFixed(2)} sideways`);
    check(w1.x < w0.x - 2.5, 'which is -X in the world after turning 90 degrees left');
    await t.page.keyboard.down('ArrowRight');
    await t.wait(900);
    await t.page.keyboard.up('ArrowRight');
    await t.wait(200);
    const w2 = await state();
    const strafed = along(w1, w2, Math.PI / 2);
    check(strafed.right > 1.2, `the arrow keys move too (right arrow strafed ${strafed.right.toFixed(1)} blocks right)`);

    // --- space jumps; a tap shorter than a frame is not lost ---
    let peak = -Infinity;
    const ground = (await state()).y;
    await t.page.keyboard.press('Space');
    for (let i = 0; i < 8; i++) {
      await t.wait(70);
      peak = Math.max(peak, (await state()).y);
    }
    check(peak > ground + 0.5, `space jumped (rose ${(peak - ground).toFixed(2)} blocks from a key tap between frames)`);
    await t.wait(900);

    // --- held keys are dropped on blur; menus read neutral ---
    await t.page.keyboard.down('KeyW');
    await t.wait(250);
    const before = await state();
    await t.eval(() => window.dispatchEvent(new Event('blur')));
    await t.wait(250);
    const blurred = await state();
    check(before.moveZ > 0.9 && blurred.moveZ === 0, 'window blur clears held keys');
    await t.page.keyboard.up('KeyW');

    // --- wheel zoom ---
    await t.eval(() => {
      window.__client.input.yaw = 0;
    });
    await t.page.mouse.move(640, 360);
    const z0 = await state();
    await t.page.mouse.wheel(0, 400);
    await t.wait(900);
    const z1 = await state();
    check(z1.zoom > z0.zoom * 1.3 && z1.camDist > z0.camDist + 2, `wheel down zooms out (${z0.zoom.toFixed(1)} -> ${z1.zoom.toFixed(1)}, camera ${z0.camDist.toFixed(1)} -> ${z1.camDist.toFixed(1)} blocks away)`);
    for (let i = 0; i < 12; i++) await t.page.mouse.wheel(0, -500);
    await t.wait(900);
    const z2 = await state();
    check(Math.abs(z2.zoom - 3) < 0.01 && z2.camDist < 4.5, `wheel up zooms in to the 3 block limit (${z2.zoom.toFixed(2)}, camera ${z2.camDist.toFixed(1)} away)`);
    const near = await t.eval(() => window.__t.bodyRect());
    check(near.maxX < -0.02 || near.minY > 0.02 || near.maxY < -0.02, `zoomed in, the crosshair is still clear of the body (x ..${near.maxX.toFixed(2)})`);
    for (let i = 0; i < 20; i++) await t.page.mouse.wheel(0, 500);
    await t.wait(400);
    check(Math.abs((await state()).zoom - 20) < 0.01, 'and out to the 20 block limit');
    await t.eval(() => {
      window.__client.input.zoom = 9;
    });

    // --- field of view widens while sprinting and eases back ---
    const fov0 = (await state()).fov;
    await t.page.keyboard.down('ShiftLeft');
    await t.page.keyboard.down('KeyW');
    await t.wait(1300);
    const fov1 = (await state()).fov;
    await t.page.keyboard.up('KeyW');
    await t.page.keyboard.up('ShiftLeft');
    await t.wait(1800);
    const fov2 = (await state()).fov;
    check(fov1 > fov0 + 2.5 && fov1 < fov0 + 6 && Math.abs(fov2 - fov0) < 0.3, `sprinting widens the field of view and it eases back (${fov0.toFixed(1)} -> ${fov1.toFixed(1)} -> ${fov2.toFixed(1)})`);

    // --- camera shake: the API, a heavy hit, and the setting that turns it off ---
    const roll = () => t.eval(() => Math.abs(window.__client.render.ctx.camera.rotation.z));
    /** Largest roll over the next frames, sampled once per rendered frame in the page. */
    const rollPeak = (frames) => t.eval(async (n) => {
      const cam = window.__client.render.ctx.camera;
      let peak = 0;
      for (let i = 0; i < n; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        peak = Math.max(peak, Math.abs(cam.rotation.z));
      }
      return peak;
    }, frames);
    check((await roll()) === 0, 'the camera is level at rest');
    // The shake is noise that fades within a second: a few slow frames can all fall near its zero, so take the peak of three.
    let apiShake = 0;
    for (let i = 0; i < 3; i++) {
      await t.eval(() => window.__client.render.getLayer('camera').shake(0.9));
      apiShake = Math.max(apiShake, await rollPeak(6));
    }
    await t.wait(1200);
    check(apiShake > 0.004 && (await roll()) === 0, `CameraApi.shake() shakes the view and the trauma decays (peak roll ${apiShake.toFixed(4)} rad)`);
    let hitShake = 0;
    for (let i = 0; i < 3; i++) {
      await t.eval(() => {
        const g = window.__client.game;
        g.player.vitals.hp = g.player.stats.final.maxHp;
        g.combat.dealDamage(null, g.player, { amount: g.player.stats.final.maxHp * 0.3, type: 'true', canCrit: false });
      });
      hitShake = Math.max(hitShake, await rollPeak(6));
    }
    check(hitShake > 0.002, `a hit for 30% of the player's health shakes the camera (peak roll ${hitShake.toFixed(4)} rad)`);
    await t.wait(1200);
    await t.eval(() => {
      const c = window.__client;
      c.settings.cameraShake = false;
      c.render.getLayer('camera').shake(1);
    });
    const offShake = await rollPeak(5);
    check(offShake === 0, 'with the camera shake setting off nothing shakes');
    await t.eval(() => {
      const c = window.__client;
      c.settings.cameraShake = true;
      c.game.player.vitals.hp = c.game.player.stats.final.maxHp;
    });
    await t.wait(900);

    // --- gamepad (mocked, connected mid-game) ---
    await t.eval(() => {
      const pad = { id: 'mock', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
      window.__pad = pad;
      navigator.getGamepads = () => [pad, null, null, null];
      window.__client.input.yaw = 0;
    });
    await t.wait(900);
    const g0 = await state();
    await t.eval(() => {
      window.__pad.axes[1] = -1;
    });
    await t.wait(1400);
    const g1 = await state();
    const padMove = along(g0, g1, 0);
    check(padMove.forward > 2.5 && Math.abs(padMove.right) < 0.5, `left stick forward moved the player ${padMove.forward.toFixed(1)} blocks forward`);
    check(await t.eval(() => window.__client.input.gamepadActive), 'gamepad is reported as the active device');
    await t.eval(() => {
      window.__pad.axes[1] = -0.5;
    });
    await t.wait(300);
    const half = (await state()).moveZ;
    check(half > 0.3 && half < 0.6, `half deflection gives analog movement (${half.toFixed(2)})`);
    await t.eval(() => {
      window.__pad.axes[1] = 0;
      window.__pad.axes[2] = 1;
    });
    await t.wait(500);
    const g2 = await state();
    check(angle(g1.camYaw, g2.camYaw) < -0.5, `right stick turns the camera (${angle(g1.camYaw, g2.camYaw).toFixed(2)} rad to the right)`);
    await t.eval(() => {
      window.__pad.axes[2] = 0;
      window.__pad.buttons[0] = { pressed: true, touched: true, value: 1 };
    });
    // The pad is read once per rendered frame: watch every frame until the jump shows.
    const padJump = await t.eval(async (y) => {
      const start = performance.now();
      const g = window.__client.game;
      let peak = -Infinity;
      let longest = 0;
      let last = start;
      while (last - start < 5000 && peak <= y + 0.5) {
        const now = await new Promise((r) => requestAnimationFrame(() => r(performance.now())));
        longest = Math.max(longest, now - last);
        last = now;
        peak = Math.max(peak, g.player.pos.y);
      }
      return { rise: peak - y, after: Math.round(last - start), longest: Math.round(longest), focus: g.focus?.kind ?? null };
    }, g2.y);
    check(padJump.rise > 0.5, `A jumps ${JSON.stringify(padJump)}`);
    await t.eval(() => {
      window.__pad.buttons[0] = { pressed: false, touched: false, value: 0 };
      window.__pad.buttons[9] = { pressed: true, touched: true, value: 1 };
    });
    await t.wait(500);
    check(await t.eval(() => window.__client.ui.isOpen('pause')), 'Start opens the pause menu');
    await t.eval(() => {
      window.__pad.buttons[9] = { pressed: false, touched: false, value: 0 };
    });
    await t.wait(200);
    await t.eval(() => {
      window.__pad.buttons[9] = { pressed: true, touched: true, value: 1 };
    });
    await t.wait(500);
    check(!(await t.eval(() => window.__client.ui.isOpen('pause'))), 'and Start closes it again');
    await t.eval(() => {
      navigator.getGamepads = () => [null, null, null, null];
    });
    await t.wait(800);

    // --- melee aim assist ---
    await t.eval((a) => {
      const c = window.__client;
      c.game.physics.teleport(c.game.player, a);
      c.game.player.yaw = 0;
      c.input.yaw = 0;
      c.input.pitch = -0.12;
      window.__swings = [];
      c.game.events.on('combat:abilityStarted', (e) => {
        if (e.entity === c.game.player) window.__swings.push({ target: e.entity.combat.action.targetId, aim: { ...e.entity.combat.action.aim } });
      });
    }, arena);
    await t.wait(1200);
    const left = await t.eval(() => window.__t.dummy(-3, 0));
    check(!!left && left.team === 'hostile', 'hostile creature placed 3 blocks to the left');
    await t.wait(300);
    await t.page.mouse.move(640, 360);
    for (let i = 0; i < 3; i++) {
      await t.eval(() => {
        window.__client.input.yaw = 0;
      });
      await t.page.mouse.down();
      await t.wait(150);
      await t.page.mouse.up();
      await t.wait(600);
    }
    const leftAfter = await t.eval((id) => {
      const g = window.__client.game;
      const e = g.entities.get(id);
      return { hp: e ? e.vitals.hp : 0, swings: window.__swings.slice(), yaw: g.player.yaw, camYaw: window.__client.input.yaw };
    }, left.id);
    console.log('assist left', JSON.stringify(leftAfter));
    check(leftAfter.swings.length > 0 && leftAfter.swings.every((s) => s.target === left.id), 'attacks started with the camera facing forward aimed at it');
    check(leftAfter.swings.length > 0 && leftAfter.swings[0].aim.x < -0.95, 'the swing went left (-X), not along the camera');
    check(leftAfter.hp < left.hp, `and it was hit (${left.hp} -> ${leftAfter.hp.toFixed(0)} hp)`);
    check(Math.abs(angle(0, leftAfter.camYaw)) < 0.01, 'the camera itself did not turn');

    await t.eval((id) => {
      const g = window.__client.game;
      const e = g.entities.get(id);
      if (e) e.removed = true;
      window.__swings.length = 0;
      g.player.yaw = 0;
    }, left.id);
    await t.wait(800);
    const behind = await t.eval(() => window.__t.dummy(0, 3));
    await t.wait(300);
    for (let i = 0; i < 2; i++) {
      await t.eval(() => {
        window.__client.input.yaw = 0;
      });
      await t.page.mouse.down();
      await t.wait(150);
      await t.page.mouse.up();
      await t.wait(600);
    }
    const behindAfter = await t.eval((id) => {
      const e = window.__client.game.entities.get(id);
      return { hp: e ? e.vitals.hp : 0, swings: window.__swings.slice(), yaw: window.__client.game.player.yaw };
    }, behind.id);
    console.log('assist behind', JSON.stringify(behindAfter));
    check(behindAfter.swings.length > 0 && behindAfter.swings.every((s) => s.target === null && s.aim.z < -0.99), 'a creature behind the player is not targeted: the swing follows the camera');
    check(behindAfter.hp === behind.hp, 'and it is not hit');

    // --- lock-on ---
    await t.eval((id) => {
      const e = window.__client.game.entities.get(id);
      if (e) e.removed = true;
    }, behind.id);
    await t.wait(300);
    const mark = await t.eval(() => window.__t.dummy(-6, -7));
    await t.eval(() => {
      window.__client.input.yaw = 0.4;
    });
    await t.wait(400);
    await t.page.keyboard.press('Tab');
    await t.wait(1800);
    const lock = await t.eval((id) => {
      const c = window.__client;
      const e = c.game.entities.get(id);
      const s = window.__t.project(e.pos.x, e.pos.y + e.body.height * 0.72, e.pos.z);
      const marker = c.render.ctx.scene.children.find((o) => o.isSprite && o.renderOrder === 1000);
      return { target: c.game.player.combat.targetId, ndc: s, rect: window.__t.bodyRect(), marker: !!marker && marker.visible, camYaw: c.input.yaw };
    }, mark.id);
    console.log('lock', JSON.stringify(lock));
    check(lock.target === mark.id, 'Tab locks onto the hostile nearest the crosshair (stored in player.combat.targetId)');
    check(Math.abs(lock.ndc.x) < 0.06 && Math.abs(lock.ndc.y) < 0.08 && lock.ndc.w > 0, `the camera turned to put the target under the crosshair (${lock.ndc.x.toFixed(3)}, ${lock.ndc.y.toFixed(3)})`);
    check(lock.rect.minX > -1 && lock.rect.maxX < 1 && lock.rect.minY > -1.05 && lock.rect.maxY < 1, 'with the player still in frame');
    check(lock.marker, 'and a lock marker is shown');
    console.log('screenshot', await t.shot('input-lockon'));
    // Strafing around the target keeps it framed, and a swing goes at it.
    await t.page.keyboard.down('KeyD');
    await t.wait(1200);
    await t.page.keyboard.up('KeyD');
    await t.wait(500);
    const orbit = await t.eval((id) => {
      const e = window.__client.game.entities.get(id);
      return window.__t.project(e.pos.x, e.pos.y + e.body.height * 0.72, e.pos.z);
    }, mark.id);
    check(Math.abs(orbit.x) < 0.1 && Math.abs(orbit.y) < 0.1, `the target stays framed while the player moves (${orbit.x.toFixed(3)}, ${orbit.y.toFixed(3)})`);
    await t.page.keyboard.press('Tab');
    await t.wait(300);
    check((await state()).target === null, 'Tab again releases the lock');
    await t.eval((id) => {
      const e = window.__client.game.entities.get(id);
      if (e) e.removed = true;
    }, mark.id);

    // --- camera backed against a wall ---
    const wall = await t.eval((a) => {
      const c = window.__client;
      const g = c.game;
      g.physics.teleport(g.player, a);
      c.input.yaw = 0;
      c.input.pitch = -0.12;
      c.input.zoom = 9;
      g.player.yaw = 0;
      const x0 = Math.floor(a.x);
      const z = Math.floor(a.z) + 2;
      for (let x = -4; x <= 4; x++) for (let y = 0; y < 7; y++) g.world.setBlock(x0 + x, a.y + y, z, a.ground, { transient: true });
      return { z };
    }, arena);
    await t.wait(2500);
    const walled = await t.eval((z) => {
      const c = window.__client;
      const g = c.game;
      const cam = c.render.ctx.camera.position;
      const inside = (x, y, zz) => g.world.raycast({ x, y, z: zz }, { x: 0, y: 1, z: 0 }, 0.01, 'solid');
      const near = [];
      for (const dx of [-0.15, 0, 0.15]) for (const dy of [-0.1, 0, 0.1]) for (const dz of [-0.12, 0, 0.12]) near.push(!!inside(cam.x + dx, cam.y + dy, cam.z + dz));
      return { cam: { x: cam.x, y: cam.y, z: cam.z }, wallZ: z, clipped: near.some(Boolean), rect: window.__t.bodyRect(), player: { ...g.player.pos } };
    }, wall.z);
    console.log('wall', JSON.stringify(walled));
    check(walled.cam.z < walled.wallZ - 0.15, `camera stays in front of the wall behind the player (camera z ${walled.cam.z.toFixed(2)}, wall face at ${walled.wallZ})`);
    check(!walled.clipped, 'no part of the view plane is inside a block');
    console.log('screenshot', await t.shot('input-wall'));
    // The wall goes away: the camera eases back out instead of jumping.
    const pinned = (await state()).camDist;
    await t.eval((a) => {
      const g = window.__client.game;
      for (let x = -4; x <= 4; x++) for (let y = 0; y < 7; y++) g.world.setBlock(Math.floor(a.x) + x, a.y + y, Math.floor(a.z) + 2, 0, { transient: true });
    }, arena);
    await t.wait(250);
    const easing = (await state()).camDist;
    await t.wait(3000);
    const eased = (await state()).camDist;
    check(easing > pinned + 0.3 && easing < 8 && eased > 8.5, `with the wall gone the camera eases back out (${pinned.toFixed(1)} pinned, ${easing.toFixed(1)} a moment later, ${eased.toFixed(1)} after 3 s)`);

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors on desktop${errors.length ? ': ' + errors.join(' | ').slice(0, 800) : ''}`);

    // --- pointer lock refused (as in a sandboxed frame): drag-to-look, without asking again on every click ---
    {
      const context = await t.browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
      await startWith(context, FAST);
      await context.addInitScript(() => {
        window.__lockRequests = 0;
        HTMLCanvasElement.prototype.requestPointerLock = function () {
          window.__lockRequests++;
          return Promise.reject(new DOMException('blocked by the test', 'SecurityError'));
        };
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (e) => pageErrors.push(String(e.stack || e)));
      await page.goto(`${t.url}?autostart=1&seed=1337&class=vanguard`);
      await page.waitForFunction(() => window.__dbg && window.__dbg.ready(), null, { timeout: 90000 });
      await page.evaluate(() => {
        const g = window.__client.game;
        g.flags.ambientSpawnsOff = 1;
        g.spawner.clearCreatures();
        window.__client.input.yaw = 0;
      });
      await page.waitForTimeout(800);
      const look = () => page.evaluate(() => ({ yaw: window.__client.input.yaw, pitch: window.__client.input.pitch, mode: window.__client.input.lookMode, locked: window.__client.input.pointerLocked, requests: window.__lockRequests }));
      const drag = async (button, dx, dy) => {
        await page.mouse.move(640, 360);
        await page.mouse.down({ button });
        await page.waitForTimeout(150);
        for (let i = 1; i <= 5; i++) {
          await page.mouse.move(640 + (dx * i) / 5, 360 + (dy * i) / 5, { steps: 2 });
          await page.waitForTimeout(50);
        }
        await page.mouse.up({ button });
        await page.waitForTimeout(250);
      };
      const l0 = await look();
      await drag('left', -200, 0);
      const l1 = await look();
      check(!l1.locked && l1.mode === 'drag' && l1.requests === 1, `a refused pointer lock falls back to drag-to-look (mode "${l1.mode}", ${l1.requests} request)`);
      check(Math.abs(angle(l0.yaw, l1.yaw) - 0.5) < 0.06, `dragging with the left button turns the camera (${angle(l0.yaw, l1.yaw).toFixed(2)} rad)`);
      await drag('right', 0, 120);
      const l2 = await look();
      check(Math.abs(l2.pitch - l1.pitch + 0.3) < 0.05, `dragging with the right button tilts it (${(l2.pitch - l1.pitch).toFixed(2)} rad)`);
      check(l2.requests === 1, 'and pointer lock is not requested again on later clicks');
      await page.mouse.move(300, 200, { steps: 3 });
      await page.waitForTimeout(200);
      const l3 = await look();
      check(l3.yaw === l2.yaw && l3.pitch === l2.pitch, 'moving the mouse without a button does not turn the camera');
      check(pageErrors.length === 0, `no errors with pointer lock refused${pageErrors.length ? ': ' + pageErrors.join(' | ').slice(0, 600) : ''}`);
      await context.close();
    }

    // --- touch: a phone-sized context with a touch screen ---
    const context = await t.browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    await startWith(context, FAST);
    const page = await context.newPage();
    const touchErrors = [];
    page.on('pageerror', (e) => touchErrors.push(String(e.stack || e)));
    page.on('console', (m) => {
      if (m.type() === 'error') touchErrors.push(m.text());
    });
    await page.goto(t.url);
    await page.waitForTimeout(1500);
    const title = await page.evaluate(() => {
      const el = document.querySelector('.ra-touch');
      return { exists: !!el, hidden: !el || el.hidden, active: window.__client.input.touchActive };
    });
    check(title.exists && title.hidden, 'touch controls are hidden on the title screen');
    await page.goto(`${t.url}?autostart=1&seed=1337&class=vanguard`);
    await page.waitForFunction(() => window.__dbg && window.__dbg.ready(), null, { timeout: 90000 });
    await page.evaluate(installHelpers);
    await page.evaluate(() => {
      const g = window.__client.game;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      window.__dbg.setTime(0.5);
      window.__t.arena(28, 40);
      window.__client.input.yaw = 0;
    });
    await page.waitForTimeout(2500);
    const controls = await page.evaluate(() => {
      const el = document.querySelector('.ra-touch');
      const box = (sel) => {
        const b = document.querySelector(sel);
        if (!b || b.hidden) return null;
        const q = b.getBoundingClientRect();
        return { x: q.left + q.width / 2, y: q.top + q.height / 2, w: q.width, h: q.height };
      };
      const names = ['attack', 'jump', 'dodge', 'special', 'ability1', 'ability2', 'ability3', 'ultimate', 'quick1', 'interact', 'menu'];
      const boxes = {};
      for (const n of names) boxes[n] = box(`.ra-tb-${n}`);
      return { visible: !!el && !el.hidden, active: window.__client.input.touchActive, boxes, stick: box('.ra-touch-stick') };
    });
    console.log('touch controls', JSON.stringify(controls));
    check(controls.visible && controls.active, 'touch context shows the touch controls');
    const shown = ['attack', 'jump', 'dodge', 'special', 'ability1', 'ability2', 'ability3', 'ultimate', 'quick1', 'menu'];
    check(shown.every((n) => controls.boxes[n] && controls.boxes[n].w >= 32), 'all buttons are laid out and at least 32 px wide');
    check(shown.every((n) => controls.boxes[n] && controls.boxes[n].x - controls.boxes[n].w / 2 >= 0 && controls.boxes[n].x + controls.boxes[n].w / 2 <= 390 && controls.boxes[n].y + controls.boxes[n].h / 2 <= 844), 'and inside the 390x844 screen');
    const overlap = [];
    for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
      const a = controls.boxes[shown[i]];
      const b = controls.boxes[shown[j]];
      if (a && b && Math.hypot(a.x - b.x, a.y - b.y) < (a.w + b.w) / 2) overlap.push(`${shown[i]}/${shown[j]}`);
    }
    check(overlap.length === 0, `buttons do not overlap${overlap.length ? ': ' + overlap.join(', ') : ''}`);
    check(controls.boxes.attack && controls.boxes.attack.w > controls.boxes.jump.w * 1.3, 'attack is the large button');
    /** Touch buttons that leave the screen or cover a HUD action slot. */
    const misplaced = () => page.evaluate(() => {
      const bad = [];
      const slots = [...document.querySelectorAll('.ra-slot-box')].map((e) => e.getBoundingClientRect()).filter((q) => q.width > 0);
      for (const b of document.querySelectorAll('.ra-tb:not([hidden])')) {
        const q = b.getBoundingClientRect();
        if (q.left < 0 || q.top < 0 || q.right > innerWidth || q.bottom > innerHeight) bad.push(`${b.getAttribute('aria-label')} off screen`);
        if (slots.some((r) => q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top)) bad.push(`${b.getAttribute('aria-label')} over the action bar`);
      }
      return bad;
    });
    const upright = await misplaced();
    check(upright.length === 0, `upright phone: every button is on screen and clear of the action bar${upright.length ? ' - ' + upright.join(', ') : ''}`);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(600);
    const sideways = await misplaced();
    check(sideways.length === 0, `sideways phone (844x390): the same${sideways.length ? ' - ' + sideways.join(', ') : ''}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(600);
    check(controls.boxes.interact === null, 'interact is hidden while nothing is in focus');

    const cdp = await context.newCDPSession(page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })) });
    const pstate = () => page.evaluate(() => window.__t.state());
    // Stick: touch the left half and drag up.
    const s0 = await pstate();
    await touch('touchStart', [{ x: 90, y: 620, id: 1 }]);
    await page.waitForTimeout(120);
    await touch('touchMove', [{ x: 90, y: 560, id: 1 }]);
    await page.waitForTimeout(1500);
    const s1 = await pstate();
    const stickMove = along(s0, s1, 0);
    check(stickMove.forward > 2 && Math.abs(stickMove.right) < 0.6, `dragging the stick up moved the player ${stickMove.forward.toFixed(1)} blocks forward`);
    // Second finger: drag the right half to look while the stick is still held.
    await touch('touchStart', [{ x: 90, y: 560, id: 1 }, { x: 300, y: 300, id: 2 }]);
    await page.waitForTimeout(100);
    await touch('touchMove', [{ x: 90, y: 560, id: 1 }, { x: 200, y: 300, id: 2 }]);
    await page.waitForTimeout(400);
    const s2 = await pstate();
    check(angle(s1.camYaw, s2.camYaw) > 0.3, `a second finger dragging the right half turns the camera (${angle(s1.camYaw, s2.camYaw).toFixed(2)} rad)`);
    check(s2.moveZ > 0.9, 'while the stick finger keeps moving the player');
    // Third finger: the jump button.
    const jump = controls.boxes.jump;
    await touch('touchStart', [{ x: 90, y: 560, id: 1 }, { x: 200, y: 300, id: 2 }, { x: jump.x, y: jump.y, id: 3 }]);
    let touchPeak = -Infinity;
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(70);
      touchPeak = Math.max(touchPeak, (await pstate()).y);
    }
    check(touchPeak > s2.y + 0.5, 'a third finger on the jump button jumps');
    await touch('touchEnd', []);
    await page.waitForTimeout(400);
    const s3 = await pstate();
    check(s3.moveZ === 0 && s3.moveX === 0, 'lifting the fingers stops the player');

    // An ability button: fires, then dims while on cooldown.
    await page.evaluate(() => {
      window.__fired = [];
      window.__client.game.events.on('combat:abilityStarted', (e) => window.__fired.push(e.ability));
    });
    const ab = controls.boxes.ability1;
    await touch('touchStart', [{ x: ab.x, y: ab.y, id: 5 }]);
    await page.waitForTimeout(250);
    await touch('touchEnd', []);
    await page.waitForTimeout(900);
    const cd = await page.evaluate(() => ({ fired: window.__fired.slice(), dim: document.querySelector('.ra-tb-ability1').classList.contains('ra-cd'), other: document.querySelector('.ra-tb-jump').classList.contains('ra-cd') }));
    check(cd.fired.includes('vanguard_bash'), 'tapping the first ability button uses the first loadout ability');
    check(cd.dim && !cd.other, 'and the button dims while that ability is on cooldown');
    console.log('touch screenshot', path.join(OUT, 'input-touch.png'));
    await page.screenshot({ path: path.join(OUT, 'input-touch.png') });

    // Interact appears with something in focus, and works.
    await page.evaluate(() => {
      const c = window.__client;
      const g = c.game;
      const p = g.player;
      window.__interacted = [];
      g.events.on('interact', (e) => window.__interacted.push(e.focus.kind));
      c.input.yaw = 0;
      c.input.pitch = -0.2;
      g.entities.create('npc', 'villager', { x: p.pos.x + 0.4, y: p.pos.y, z: p.pos.z - 1.6 }, { name: 'Mirelle', interact: { kind: 'talk', prompt: 'Talk to Mirelle', range: 4 } });
    });
    await page.waitForTimeout(700);
    const prompt = await page.evaluate(() => {
      const b = document.querySelector('.ra-tb-interact');
      const q = b.getBoundingClientRect();
      return { focus: !!window.__client.game.focus, hidden: b.hidden, x: q.left + q.width / 2, y: q.top + q.height / 2, w: q.width };
    });
    check(prompt.focus && !prompt.hidden && prompt.w > 32, 'the interact button appears when something is in focus');
    if (!prompt.hidden) {
      await touch('touchStart', [{ x: prompt.x, y: prompt.y, id: 7 }]);
      await page.waitForTimeout(200);
      await touch('touchEnd', []);
      await page.waitForTimeout(300);
    }
    check((await page.evaluate(() => window.__interacted)).includes('talk'), 'and tapping it interacts');

    // The menu button opens the pause menu, which hides the controls.
    const menu = controls.boxes.menu;
    await touch('touchStart', [{ x: menu.x, y: menu.y, id: 6 }]);
    await page.waitForTimeout(100);
    await touch('touchEnd', []);
    await page.waitForTimeout(600);
    const menuUp = await page.evaluate(() => ({ open: window.__client.ui.isOpen('pause'), hidden: document.querySelector('.ra-touch').hidden }));
    check(menuUp.open && menuUp.hidden, 'the menu button opens the pause menu and the controls hide while it is up');
    const inPage = await page.evaluate(() => window.__dbg.errors);
    const allTouch = [...touchErrors, ...inPage];
    check(allTouch.length === 0, `no errors on touch${allTouch.length ? ': ' + allTouch.join(' | ').slice(0, 800) : ''}`);
    await context.close();
  } catch (e) {
    check(false, `exception: ${e.stack || e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('input-fail'));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
