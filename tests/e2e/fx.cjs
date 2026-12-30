/**
 * Effects test: every vfx cue in front of the camera, telegraphs draped over stepped ground and snow,
 * a real fight with a telegraphed attack and damage numbers on both sides, status auras, fireflies at
 * night, and the cost of the layer with about 2000 particles alive. Saves screenshots to look at.
 * Run after `npm run build`.
 */
const { launch } = require('./harness.cjs');

const SNOW = 8;
const STONE = 2;
/** The most ambient motes the daytime meadow keeps in the air. */
const AMBIENT_BUDGET = 45;

/** Runs in the page: stop wildlife, clear the weather, fix the time of day, aim the camera and record what the test asks about. */
function setup() {
  const c = window.__client;
  const g = c.game;
  g.flags.ambientSpawnsOff = 1;
  g.spawner.clearCreatures();
  c.render.getLayer('atmosphere').setWeather('clear', true);
  window.__dbg.setTime(0.5);
  g.time.timeScale = 0;
  c.input.yaw = 0;
  c.input.pitch = -0.5;
  c.input.zoom = 8;
  window.__fx = c.render.getLayer('fx');
  window.__log = { vfx: [], damage: [], warnings: [] };
  const log = window.__log;
  g.events.on('vfx', (e) => log.vfx.push({ name: e.name, radius: e.radius, duration: e.duration, entityId: e.entityId }));
  g.events.on('combat:damage', (e) => log.damage.push({ target: e.target.id, source: e.source ? e.source.id : null, amount: e.amount, crit: e.crit }));
  const warn = console.warn;
  console.warn = (...args) => {
    log.warnings.push(args.join(' '));
    warn.apply(console, args);
  };
  g.paused = true;
  const p = g.player;
  return { x: p.pos.x, y: p.pos.y, z: p.pos.z, id: p.id };
}

/** Runs in the page: a level stage of `block` high above the player's column, to stand on. Returns the centre of its floor. */
function buildStage({ radius, block }) {
  const g = window.__client.game;
  const p = g.player;
  const cx = Math.floor(p.pos.x);
  const cz = Math.floor(p.pos.z);
  let top = 0;
  for (let z = -radius; z <= radius; z++) for (let x = -radius; x <= radius; x++) top = Math.max(top, g.world.topSolidY(cx + x, cz + z));
  const y = Math.min(top + 12, 170);
  for (let z = -radius; z <= radius; z++) for (let x = -radius; x <= radius; x++) g.world.setBlock(cx + x, y - 1, cz + z, block, { transient: true });
  window.__dbg.teleport(cx + 0.5, y, cz + 0.5);
  return { x: cx + 0.5, y, z: cz + 0.5 };
}

/** Runs in the page: two steps up on the left of the stage and a patch of snow on its right, for the telegraphs to lie on. */
function buildSteps({ base, block, snow }) {
  const g = window.__client.game;
  const cx = Math.floor(base.x);
  const cz = Math.floor(base.z);
  for (let z = -11; z <= -3; z++) {
    for (let x = -12; x <= -3; x++) {
      g.world.setBlock(cx + x, base.y, cz + z, block, { transient: true });
      if (x <= -6) g.world.setBlock(cx + x, base.y + 1, cz + z, block, { transient: true });
    }
    for (let x = 3; x <= 13; x++) g.world.setBlock(cx + x, base.y - 1, cz + z, snow, { transient: true });
  }
}

/** Runs in the page: emit cues at offsets from a base point. Each entry is [name, dx, dy, dz, extra fields]. */
function emitCues({ base, cues }) {
  const g = window.__client.game;
  for (const [name, dx, dy, dz, extra] of cues) {
    g.events.emit('vfx', { name, pos: { x: base.x + dx, y: base.y + dy, z: base.z + dz }, ...(extra || {}) });
  }
  return window.__fx.stats().particles;
}

/** Runs in the page: a creature that stands still and can carry statuses. Offsets are relative to the player. */
function spawnDummy({ x, z, model, team }) {
  const g = window.__client.game;
  const p = g.player;
  const hp = 5000;
  const e = g.entities.create('creature', 'dummy', { x: p.pos.x + x, y: p.pos.y, z: p.pos.z + z }, {
    name: 'Dummy',
    yaw: Math.PI,
    body: {
      radius: 0.5, height: 1.3, eyeHeight: 1.1, mode: 'walk', onGround: false, inWater: false, submerged: false, againstWall: false, groundBlock: 0,
      gravityScale: 1, stepHeight: 1.05, noClip: false, pushable: true, walkSpeed: 3, jumpSpeed: 11.6, canSwim: true, canClimb: false, canGlide: false,
      canFly: false, airTime: 0, fallPeakY: 0, dashTime: 0, dashVelX: 0, dashVelZ: 0, jumpsUsed: 0,
    },
    intent: { x: 0, z: 0, jump: false, jumpHeld: false, sprint: false, vertical: 0, glide: false, climb: false, faceYaw: null },
    stats: {
      base: { maxHp: hp, maxMp: 0, maxStamina: 0, power: 5, armor: 0, resist: 0, critChance: 0, critDamage: 1.5, haste: 0, moveSpeed: 1, hpRegen: 0, mpRegen: 0, staminaRegen: 0 },
      mods: {}, final: {}, dirty: true,
    },
    vitals: { hp, mp: 0, stamina: 0, hpDelay: 0, mpDelay: 0, staminaDelay: 0 },
    combat: {
      team: team || 'hostile', targetId: null, cooldowns: {}, action: null, iframes: 0, stagger: 0, poise: 100, blocking: false, combatTimer: 999, combo: 0,
      comboTimer: 0, statuses: [], lastHitBy: null,
    },
    creature: { level: 1, rank: 'normal', spawnId: null, ownerId: null, petXp: 0, petName: null, idleTime: 0 },
    visual: { model: model || 'boar', scale: 1, locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: 1, heldMain: null, heldOff: null, attachment: null },
  });
  return e.id;
}

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard' });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  /** Advance exactly n ticks with the game otherwise paused, then let frames render the result. */
  const run = async (n, settle = 200) => {
    await t.eval((k) => {
      const g = window.__client.game;
      g.paused = false;
      g.run(k);
      g.paused = true;
    }, n);
    await t.page.waitForTimeout(settle);
  };
  const stats = () => t.eval(() => ({ ...window.__fx.stats() }));
  /**
   * Let the game run in real time until every decal, stream and label is gone and only the meadow's
   * few drifting seeds and petals are left in the air (effects advance at most 0.1 s per rendered frame).
   */
  const drain = async (timeout = 20000) => {
    await t.eval(() => (window.__client.game.paused = false));
    const end = Date.now() + timeout;
    let s = await stats();
    while ((s.particles > AMBIENT_BUDGET || s.decals > 0 || s.texts > 0 || s.streams > 0) && Date.now() < end) {
      await t.page.waitForTimeout(250);
      s = await stats();
    }
    await t.eval(() => (window.__client.game.paused = true));
    await t.page.waitForTimeout(150);
    return s;
  };
  /** Screenshot, optionally from an orbited camera. The game is paused, so only the view changes. */
  const shot = async (name, yaw = 0, pitch = -0.5) => {
    await t.eval(([y, p]) => {
      window.__client.input.yaw = y;
      window.__client.input.pitch = p;
    }, [yaw, pitch]);
    await t.page.waitForTimeout(300);
    console.log('screenshot', await t.shot(name));
    await t.eval(() => {
      window.__client.input.yaw = 0;
      window.__client.input.pitch = -0.5;
    });
    await t.page.waitForTimeout(200);
  };

  try {
    await t.ready();
    await t.eval(setup);
    const base = await t.eval(buildStage, { radius: 22, block: STONE });
    await run(30, 400);
    // The zone banner of the first seconds would cover the view.
    await t.page.waitForTimeout(6000);

    // ---- every cue once, in two groups. Short runs with frames in between let the bursts open up before the picture.
    const groupA = [
      ['hit_spark', -6, 1.2, -3], ['hit_crit', -3, 1.2, -3], ['hit_puff', 0.5, 1.6, -3], ['dust', 3.5, 0, -3, { radius: 2 }], ['footstep_dust', 6.5, 0, -3],
      ['splash', -7, 0.2, -6.5, { scale: 1.5 }], ['block_break', -3.5, 0.5, -6.5, { blockId: 4 }], ['levelup', 0, 0, -7], ['heal', 3.5, 0, -6.5],
      ['pickup', 7, 0.2, -6.5], ['spawn_poof', -6, 1, -10.5], ['death_poof', -2, 1, -10.5],
      ['slash_arc', 2.5, 1.1, -10, { dir: { x: 0, y: 0, z: -1 }, radius: 2.6, color: 0xffd9a0 }], ['sparkle', 7, 1.2, -10.5],
    ];
    await t.eval(emitCues, { base, cues: groupA });
    let s = await stats();
    await run(3, 150);
    s = await stats();
    check(s.particles > 200, `group A spawned ${s.particles} particles`);
    await run(4, 250);
    await shot('fx-cues-a');
    s = await drain();
    check(s.particles <= AMBIENT_BUDGET && s.decals === 0 && s.streams === 0, `effects end by themselves (${s.particles} ambient motes, ${s.decals} decals, ${s.streams} streams left)`);

    const groupB = [
      ['ember', -7, 0.8, -3], ['smoke', -4.5, 0.6, -3], ['explosion_fire', -1, 0.2, -4, { radius: 2 }], ['explosion_frost', 4, 0.2, -4, { radius: 2 }],
      ['shock_burst', -6, 0.2, -8.5, { radius: 2 }], ['nature_burst', -1.5, 0.2, -8.5, { radius: 2 }], ['shadow_burst', 3, 0.2, -8.5, { radius: 2 }],
      ['radiant_burst', 7.5, 0.2, -8.5, { radius: 2 }], ['magic_ring', 8, 0.05, -3.5, { radius: 1.6, duration: 0.6 }],
      ['trail', -8, 1, -12.5, { dir: { x: 1, y: 0, z: 0 }, length: 6 }], ['beam', 0, 1.2, -13, { dir: { x: 1, y: 0.1, z: 0 }, length: 8, duration: 0.5 }],
      ['float_text', -3, 2.4, -12, { text: 'Float text', color: 0x7fe0ff }], ['no_such_cue', 10, 1, -6],
    ];
    await t.eval(emitCues, { base, cues: groupB });
    await run(4, 150);
    await run(4, 250);
    await shot('fx-cues-b');
    let log = await t.eval(() => window.__log);
    check(log.warnings.filter((w) => w.includes('no_such_cue')).length === 1, 'the unknown cue warned once');
    await t.eval(emitCues, { base, cues: [['no_such_cue', 10, 1, -6]] });
    log = await t.eval(() => window.__log);
    check(log.warnings.length === 1, `no other warnings (${log.warnings.length} in all)`);
    await drain();

    // ---- telegraphs: draped over the steps on the left, on flat stone in the middle, on snow on the right.
    await t.eval(buildSteps, { base, block: STONE, snow: SNOW });
    await run(2, 1200);
    const telegraphs = [
      ['telegraph_circle', -5, 1.05, -6.5, { radius: 3.4, duration: 1 }],
      ['telegraph_cone', 0, 0.05, -2.5, { dir: { x: 0, y: 0, z: -1 }, radius: 4.5, angle: 1.5, duration: 1 }],
      ['telegraph_line', 4.5, 0.05, -11, { dir: { x: 0.2, y: 0, z: 1 }, radius: 0.9, length: 8, duration: 1 }],
      ['telegraph_circle', 9.5, 0.05, -5.5, { radius: 2.6, duration: 1 }],
      ['telegraph_circle', 0, 0.05, -11, { radius: 2, duration: 1, color: 0x6cc8ff }],
    ];
    await t.eval(emitCues, { base, cues: telegraphs });
    await run(36, 300);
    s = await stats();
    check(s.decals === 5, `${s.decals} telegraphs on the ground`);
    await shot('fx-telegraphs', 0, -0.62);
    await run(25, 300);
    s = await stats();
    check(s.decals === 5, 'telegraphs flash as they land');
    await drain();
    s = await stats();
    check(s.decals === 0, 'telegraphs are gone after they land');

    // ---- a real fight: a boar with a headbutt, a stomp and a charge. Hold attack, step until one of its attacks is winding up.
    const foe = await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      const e = g.spawner.spawnCreature('thornhide', { x: p.pos.x + 0.5, y: p.pos.y, z: p.pos.z - 3 }, { level: 1, yaw: Math.PI });
      return e ? e.id : -1;
    });
    check(foe >= 0, 'spawned a hostile creature');
    await t.page.mouse.move(640, 300);
    await t.page.mouse.down({ button: 'left' });
    await t.eval(() => (window.__client.game.paused = false));
    await t.page.waitForTimeout(350);
    await t.eval(() => (window.__client.game.paused = true));
    let windup = null;
    for (let i = 0; i < 300 && !windup; i++) {
      await run(2, 30);
      windup = await t.eval((id) => {
        const g = window.__client.game;
        const e = g.entities.get(id);
        const a = e && e.combat.action;
        const cue = window.__log.vfx.filter((v) => v.name.startsWith('telegraph_')).pop();
        return a && a.phase === 'windup' && cue && a.t > cue.duration * 0.55 ? { ability: a.ability, t: a.t, cue } : null;
      }, foe);
    }
    check(!!windup, `caught a telegraphed windup: ${windup ? `${windup.ability} (${windup.cue.name}, ${windup.cue.duration.toFixed(2)} s)` : 'none'}`);
    await t.page.waitForTimeout(300);
    s = await stats();
    check(s.decals >= 1, `the telegraph is on the ground mid-windup (${s.decals} decal)`);
    await shot('fx-combat-telegraph', -1.0, -0.6);

    // Step on until both sides have just taken a hit, then look at the numbers.
    const playerId = await t.eval(() => window.__client.game.player.id);
    let both = false;
    for (let i = 0; i < 400 && !both; i++) {
      await run(2, 30);
      const d = (await t.eval(() => window.__log.damage)).filter((x) => x.amount > 0);
      const recent = d.slice(-3).map((x) => x.target);
      both = recent.includes(playerId) && recent.includes(foe) && (await stats()).texts >= 2;
    }
    s = await stats();
    check(both && s.texts >= 2, `damage numbers on both sides (${s.texts} labels showing)`);
    // The other kinds of label in the same picture: a crit, a heal, a dodge, experience and gold.
    const before = s.texts;
    await t.eval((id) => {
      const g = window.__client.game;
      const p = g.player;
      const e = g.entities.get(id);
      g.combat.dealDamage(p, e, { amount: 40, type: 'physical', critBonus: 10 });
      p.vitals.hp = Math.max(1, p.vitals.hp - 30);
      g.combat.heal(p, p, 25);
      g.events.emit('combat:evade', { entity: e });
      g.events.emit('player:xp', { player: p, amount: 120, source: 'test' });
      g.events.emit('player:xp', { player: p, amount: 130, source: 'test' });
      g.events.emit('item:pickup', { entity: p, stack: { key: 'gold', count: 37 } });
    }, foe);
    await run(4, 300);
    s = await stats();
    check(s.texts >= before + 5, `crit, heal, dodge, experience and gold labels (${s.texts} labels showing)`);
    const crit = (await t.eval(() => window.__log.damage)).pop();
    check(crit.crit && crit.amount > 0, `the forced hit was a crit for ${crit.amount}`);
    await shot('fx-combat-numbers', -1.0, -0.45);
    await t.page.mouse.up({ button: 'left' });
    await t.eval(() => (window.__client.game.paused = false));
    await t.page.waitForTimeout(350);
    await t.eval(() => {
      const g = window.__client.game;
      g.paused = true;
      g.spawner.clearCreatures();
      g.player.vitals.hp = g.player.stats.final.maxHp;
    });
    await drain();

    // ---- status auras: one status on each of a line-up of dummies, and two on the player.
    const keys = ['burn', 'bleed', 'poison', 'chill', 'frozen', 'shock', 'stun', 'root', 'stealth', 'fortified', 'shielded', 'haste', 'regen', 'enraged', 'marked'];
    await t.eval(({ keys: list, spawn }) => {
      const g = window.__client.game;
      const spawnDummy = new Function(`return (${spawn})`)();
      list.forEach((key, i) => {
        const row = i < 8 ? 0 : 1;
        const col = row === 0 ? i : i - 8;
        // The second row stands on the lower step, so it shows above the first.
        const id = spawnDummy({ x: (col - (row === 0 ? 3.5 : 3)) * 2.3 + (row === 0 ? 0 : -7.5), z: row === 0 ? -3.5 : -7, model: i % 2 ? 'slime' : 'boar' });
        g.combat.applyStatus(null, g.entities.get(id), key, { duration: 60 });
      });
      g.combat.applyStatus(null, g.player, 'shielded', { duration: 60 });
      g.combat.applyStatus(null, g.player, 'regen', { duration: 60 });
    }, { keys, spawn: spawnDummy.toString() });
    for (let i = 0; i < 14; i++) await run(6, 80);
    const carried = await t.eval(() => window.__client.game.entities.ofKind('creature').map((e) => e.combat.statuses.map((x) => x.key).join('+')));
    check(carried.filter((k) => k.length > 0).length >= 14, `dummies carry statuses: ${carried.join(', ')}`);
    s = await stats();
    check(s.drawn > s.particles && s.particles > 20, `auras drawing (${s.particles} particles, ${s.drawn - s.particles} attached cubes)`);
    await shot('fx-auras', 0, -0.55);
    await t.eval(() => {
      const g = window.__client.game;
      g.spawner.clearCreatures();
      g.combat.removeStatus(g.player, 'shielded');
      g.combat.removeStatus(g.player, 'regen');
    });
    await drain();

    // ---- projectiles: a trail and a glow by model without any cue, and a burst when they are removed.
    const flying = await t.eval((b) => {
      const g = window.__client.game;
      const models = ['proj:fire', 'proj:frost', 'proj:shock', 'proj:radiant', 'proj:orb', 'proj:arrow'];
      window.__projectiles = models.map((model, i) => g.entities.create('projectile', 'test', { x: b.x - 8 + i * 1.6, y: b.y + 2.6, z: b.z - 3 - i * 1.5 }, {
        vel: { x: 9, y: 0, z: 0 },
        projectile: {
          ownerId: null, team: 'neutral', ability: 'test', damage: 0, dtype: 'physical', radius: 0.2, ttl: 60, pierce: 0, knockback: 0, hitIds: [],
          homing: 0, targetId: null,
        },
        visual: { model, scale: 1, locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: 1, heldMain: null, heldOff: null, attachment: null },
      }).id);
      return window.__projectiles.length;
    }, base);
    for (let i = 0; i < 6; i++) await run(6, 90);
    s = await stats();
    const travelled = await t.eval((b) => window.__client.game.entities.get(window.__projectiles[0]).pos.x - (b.x - 8), base);
    check(travelled > 3, `projectiles flew ${travelled.toFixed(1)} blocks`);
    check(s.particles > 60 + AMBIENT_BUDGET && s.drawn > s.particles, `${flying} projectiles leave trails and glow (${s.particles} particles, ${s.drawn - s.particles} glow cubes)`);
    await shot('fx-projectiles', 0, -0.55);
    const quiet = (await stats()).particles;
    await t.eval(() => {
      const g = window.__client.game;
      for (const id of window.__projectiles) g.entities.remove(g.entities.get(id));
    });
    await run(1, 250);
    s = await stats();
    check(s.particles >= quiet + 40, `removed projectiles burst (${quiet} -> ${s.particles} particles)`);
    await drain();

    // ---- cost with about 2000 particles alive: tick the game by hand and time the layer's update after each tick.
    const perf = await t.eval(({ base: b }) => {
      const c = window.__client;
      const g = c.game;
      const fx = window.__fx;
      const names = ['explosion_fire', 'explosion_frost', 'nature_burst', 'shadow_burst', 'radiant_burst', 'death_poof', 'block_break', 'hit_crit'];
      let emitted = 0;
      g.paused = false;
      const times = [];
      const counts = [];
      for (let i = 0; i < 90; i++) {
        // Top up in small batches: the count is only known after an update.
        for (let k = 0; k < 6 && fx.stats().particles < 2000; k++, emitted++) {
          const a = emitted * 2.4;
          const d = 3 + (emitted % 9);
          g.events.emit('vfx', { name: names[emitted % names.length], pos: { x: b.x + Math.cos(a) * d, y: b.y + 0.3, z: b.z - 6 + Math.sin(a) * d }, radius: 2.5, blockId: 2 });
        }
        g.run(1);
        const t0 = performance.now();
        fx.update(1 / 60, c.render.ctx);
        const ms = performance.now() - t0;
        if (i >= 30) {
          times.push(ms);
          counts.push(fx.stats().particles);
        }
      }
      g.paused = true;
      times.sort((x, y) => x - y);
      return {
        median: times[times.length >> 1], worst: times[times.length - 1], best: times[0],
        particles: Math.round(counts.reduce((x, y) => x + y, 0) / counts.length), peak: Math.max(...counts),
      };
    }, { base });
    console.log(`info fx layer update with ~${perf.particles} particles alive (peak ${perf.peak}): median ${perf.median.toFixed(2)} ms, best ${perf.best.toFixed(2)} ms, worst ${perf.worst.toFixed(2)} ms`);
    check(perf.particles >= 1700 && perf.particles <= 2600, `${perf.particles} particles alive during the measurement`);
    check(perf.median <= 2, `layer update stays within 2 ms (median ${perf.median.toFixed(2)} ms)`);
    check(perf.peak <= 4000, `the pool is bounded (peak ${perf.peak})`);
    await drain();

    // ---- night: down on the natural ground of the meadow the fireflies come out, and a telegraph must still read.
    const night = await t.eval((b) => {
      const g = window.__client.game;
      const y = g.world.topSolidY(b.x, b.z + 30) + 1;
      window.__dbg.teleport(b.x, y, b.z + 30);
      window.__dbg.setTime(0.0);
      g.paused = false;
      const p = g.player;
      return { biome: g.world.generator.biomeAt(Math.floor(p.pos.x), Math.floor(p.pos.z)) };
    }, base);
    await t.wait(10000);
    s = await stats();
    check(s.particles >= 12, `ambient motes at night in the ${night.biome}: ${s.particles} alive`);
    await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      g.events.emit('vfx', { name: 'telegraph_circle', pos: { x: p.pos.x + 3, y: p.pos.y + 0.05, z: p.pos.z - 5 }, radius: 3, duration: 1.2 });
      g.events.emit('vfx', { name: 'telegraph_cone', pos: { x: p.pos.x - 3, y: p.pos.y + 0.05, z: p.pos.z - 1 }, dir: { x: -0.3, y: 0, z: -1 }, radius: 4, angle: 1.4, duration: 1.2 });
    });
    await t.wait(650);
    await t.eval(() => (window.__client.game.paused = true));
    await shot('fx-night', 0, -0.35);

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 800) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('fx-fail'));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
