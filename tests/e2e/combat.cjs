/**
 * Combat test: real mouse and keyboard input drive two classes against hand-made hostile dummies on a
 * platform built for the test. Checks the basic chain, an active ability with its cooldown, the special,
 * damage events and statuses, and saves screenshots to look at. Run after `npm run build`.
 */
const { launch, FAST } = require('./harness.cjs');

const RADIUS = 20;
const STONE = 2;

/** Runs in the page: build the platform, stand the player on it, record combat events. */
function setupStage({ radius, stone }) {
  const c = window.__client;
  const g = c.game;
  const p = g.player;
  const cx = Math.floor(p.pos.x);
  const cz = Math.floor(p.pos.z);
  let top = 0;
  for (let z = -radius; z <= radius; z++) for (let x = -radius; x <= radius; x++) top = Math.max(top, g.world.topSolidY(cx + x, cz + z));
  const y = Math.min(top + 10, 180);
  for (let z = -radius; z <= radius; z++) for (let x = -radius; x <= radius; x++) g.world.setBlock(cx + x, y - 1, cz + z, stone, { transient: true });
  window.__dbg.teleport(cx + 0.5, y, cz + 0.5);
  window.__dbg.setTime(0.5);
  g.time.timeScale = 0;
  c.input.yaw = 0;
  c.input.pitch = -0.1;
  c.input.zoom = 7;
  window.__log = { damage: [], started: [], status: [], sfx: [], vfx: [], projectiles: 0, deaths: 0 };
  const log = window.__log;
  g.events.on('combat:damage', (e) => log.damage.push({ ability: e.ability, amount: e.amount, target: e.target.id, source: e.source ? e.source.id : null, crit: e.crit, blocked: e.blocked, dot: e.dot }));
  g.events.on('combat:abilityStarted', (e) => log.started.push(e.ability));
  g.events.on('combat:status', (e) => log.status.push({ key: e.key, target: e.target.id, applied: e.applied }));
  g.events.on('combat:death', () => log.deaths++);
  g.events.on('sfx', (e) => log.sfx.push(e.name));
  g.events.on('vfx', (e) => log.vfx.push(e.name));
  g.events.on('entity:added', (e) => {
    if (e.entity.kind === 'projectile') log.projectiles++;
  });
  // The test advances the simulation itself, so what a screenshot shows is exactly the tick that was checked.
  g.paused = true;
  return { x: cx + 0.5, y, z: cz + 0.5 };
}

/** Runs in the page: a hostile creature that stands still. Offsets are relative to the player; -z is in front. */
function spawnDummies(specs) {
  const g = window.__client.game;
  const p = g.player;
  return specs.map((s) => {
    const hp = s.hp || 600;
    const e = g.entities.create('creature', 'dummy', { x: p.pos.x + s.x, y: p.pos.y, z: p.pos.z + s.z }, {
      name: 'Training Dummy',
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
        team: 'hostile', targetId: null, cooldowns: {}, action: null, iframes: 0, stagger: 0, poise: 100, blocking: false, combatTimer: 999, combo: 0,
        comboTimer: 0, statuses: [], lastHitBy: null,
      },
      creature: { level: 1, rank: 'normal', spawnId: null, ownerId: null, petXp: 0, petName: null, idleTime: 0 },
      visual: { model: s.model || 'boar', scale: 1, locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: 1, heldMain: null, heldOff: null, attachment: null },
    });
    return e.id;
  });
}

async function run(classKey, body) {
  const t = await launch({ query: `autostart=1&seed=1337&class=${classKey}`, settings: FAST });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} [${classKey}] ${msg}`);
    if (!ok) failed = true;
  };
  /** Advance exactly n ticks, then let a frame render the result. */
  const step = async (n) => {
    await t.eval((k) => {
      const g = window.__client.game;
      g.paused = false;
      g.run(k);
      g.paused = true;
    }, n);
    await t.page.waitForTimeout(150);
  };
  /** Let the frame loop pick up the mouse and keyboard state. */
  const settle = () => t.page.waitForTimeout(350);
  const state = () =>
    t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      const creatures = {};
      for (const e of g.entities.ofKind('creature')) creatures[e.id] = { hp: e.vitals.hp, max: e.stats.final.maxHp, statuses: e.combat.statuses.map((s) => s.key), stagger: e.combat.stagger };
      return {
        x: p.pos.x, y: p.pos.y, z: p.pos.z, hp: p.vitals.hp, mp: p.vitals.mp, stamina: p.vitals.stamina, maxMp: p.stats.final.maxMp,
        action: p.combat.action ? p.combat.action.ability : null, anim: p.visual.action ? p.visual.action.name : null, blocking: p.combat.blocking,
        cooldowns: { ...p.combat.cooldowns }, statuses: p.combat.statuses.map((s) => s.key), loadout: p.player.loadout.slice(), held: { ...g.input.held },
        creatures, log: JSON.parse(JSON.stringify(window.__log)),
      };
    });
  const mouse = {
    async down(button) {
      await t.page.mouse.move(640, 300);
      await t.page.mouse.down({ button });
      await settle();
    },
    async up(button) {
      await t.page.mouse.up({ button });
      await settle();
    },
  };
  /** Screenshot from an orbited camera, so the action is not hidden behind the character. The simulation is paused meanwhile. */
  const shot = async (name, yaw) => {
    await t.eval((y) => (window.__client.input.yaw = y), yaw);
    await t.page.waitForTimeout(250);
    const file = await t.shot(name);
    await t.eval(() => (window.__client.input.yaw = 0));
    await t.page.waitForTimeout(250);
    return file;
  };
  const tapKey = async (code) => {
    await t.page.keyboard.down(code);
    await settle();
    await t.page.keyboard.up(code);
  };
  try {
    await t.ready();
    await t.eval(setupStage, { radius: RADIUS, stone: STONE });
    await step(30);
    await body({ t, check, step, state, mouse, tapKey, shot });
    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 800) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot(`combat-${classKey}-fail`));
    } catch {}
  }
  await t.close();
  return failed;
}

const vanguard = async ({ t, check, step, state, mouse, tapKey, shot }) => {
  const [front, side, back] = await t.eval(spawnDummies, [{ x: 0, z: -2.1 }, { x: 1.7, z: -2.3, model: 'slime' }, { x: -1.2, z: -6.5 }]);
  await step(10);
  let s = await state();
  check(s.loadout[0] === 'vanguard_bash', `loadout starts with ${s.loadout[0]}`);

  // Hold the attack button: the three-step chain plays out.
  await mouse.down('left');
  s = await state();
  check(s.held.attack, 'the left mouse button holds attack');
  await step(9);
  s = await state();
  check(s.action === 'vanguard_slash1' && s.anim === 'slash1', `swinging (${s.action}, ${s.anim})`);
  console.log('screenshot', await shot('combat-vanguard-slash', -1.1));
  await step(80);
  await mouse.up('left');
  await step(40);
  s = await state();
  const chain = s.log.started.slice(0, 3).join(' > ');
  check(chain === 'vanguard_slash1 > vanguard_slash2 > vanguard_slash3', `basic chain: ${chain}`);
  const slashes = s.log.damage.filter((d) => d.ability && d.ability.startsWith('vanguard_slash'));
  check(slashes.length >= 3 && slashes.every((d) => d.amount > 0), `${slashes.length} slash hits landed`);
  check(s.creatures[front].hp < s.creatures[front].max, `front dummy at ${s.creatures[front].hp}/${s.creatures[front].max}`);
  check(s.creatures[side].hp < s.creatures[side].max, 'the wide third swing reached the dummy at the side');
  check(s.creatures[back].hp === s.creatures[back].max, 'the far dummy is untouched');
  check(s.log.sfx.includes('swing_light') && s.log.sfx.includes('hit_flesh') && s.log.vfx.includes('hit_spark'), 'swing and hit cues were requested');
  check(s.action === null, 'idle again after releasing attack');

  // Ability 1: shield bash. Stuns, costs stamina and goes on cooldown.
  const stamina = s.stamina;
  await tapKey('Digit1');
  await step(22);
  s = await state();
  const bash = s.log.damage.filter((d) => d.ability === 'vanguard_bash');
  check(s.log.started.includes('vanguard_bash'), 'key 1 started the shield bash');
  check(bash.length >= 1, `shield bash hit ${bash.length} dummies`);
  check(s.log.status.some((e) => e.key === 'stun' && e.applied), 'the bash stunned');
  check(s.cooldowns.vanguard_bash > 6 && s.cooldowns.vanguard_bash <= 8, `bash cooldown running: ${(s.cooldowns.vanguard_bash || 0).toFixed(2)} s`);
  check(s.stamina < stamina, `bash cost stamina (${stamina.toFixed(0)} -> ${s.stamina.toFixed(0)})`);
  console.log('screenshot', await shot('combat-vanguard-bash', -1.1));
  await step(60);

  // A second press during the cooldown is refused quietly.
  const startedBefore = s.log.started.length;
  await tapKey('Digit1');
  await step(10);
  s = await state();
  check(s.log.started.length === startedBefore && s.log.sfx.includes('ui_error'), 'pressing it again during the cooldown only clicks');

  // Special: hold the right mouse button to guard, and take a hit on the shield.
  await mouse.down('right');
  await step(30);
  s = await state();
  check(s.blocking && s.action === 'vanguard_guard', `guarding (${s.action}, blocking ${s.blocking})`);
  const hit = await t.eval((id) => {
    const g = window.__client.game;
    const res = g.combat.dealDamage(g.entities.get(id), g.player, { amount: 30, type: 'physical', canCrit: false });
    return { blocked: res.blocked, dealt: res.dealt };
  }, back);
  check(hit.blocked && hit.dealt < 15, `a frontal hit was blocked (took ${hit.dealt} of 30)`);
  await mouse.up('right');
  await step(20);
  s = await state();
  check(!s.blocking && s.action === null, 'the guard drops when the button is released');
};

const runeweaver = async ({ t, check, step, state, mouse, tapKey, shot }) => {
  const [front, beside, far] = await t.eval(spawnDummies, [{ x: 0, z: -6 }, { x: 1.9, z: -6.4, model: 'slime' }, { x: -4.5, z: -11 }]);
  await step(10);
  let s = await state();
  check(s.loadout[0] === 'runeweaver_fireball', `loadout starts with ${s.loadout[0]}`);

  // Basic attack: bolts fly to the crosshair.
  await mouse.down('left');
  await step(21);
  s = await state();
  const flying = await t.eval(() => window.__client.game.entities.ofKind('projectile').map((e) => ({ model: e.visual.model, z: e.pos.z - window.__client.game.player.pos.z })));
  check(flying.length >= 1 && flying[0].model === 'proj:radiant', `a bolt is in flight (${JSON.stringify(flying)})`);
  console.log('screenshot', await shot('combat-runeweaver-bolt', -1.2));
  await step(90);
  await mouse.up('left');
  await step(40);
  s = await state();
  const chain = s.log.started.slice(0, 3).join(' > ');
  check(chain === 'runeweaver_bolt1 > runeweaver_bolt2 > runeweaver_bolt3', `basic chain: ${chain}`);
  const bolts = s.log.damage.filter((d) => d.ability && d.ability.startsWith('runeweaver_bolt'));
  check(bolts.length >= 3 && bolts.some((d) => d.target === front), `${bolts.length} bolt hits, the front dummy among them`);
  check(s.log.projectiles >= 3, `${s.log.projectiles} projectiles were launched`);
  check(s.creatures[far].hp === s.creatures[far].max, 'the dummy off to the side is untouched');

  // Ability 1: fireball. Explodes, burns, costs mana and goes on cooldown.
  const mp = s.mp;
  const damageBefore = s.log.damage.length;
  await tapKey('Digit1');
  let burst = false;
  for (let i = 0; i < 12 && !burst; i++) {
    await step(4);
    s = await state();
    burst = s.log.damage.slice(damageBefore).some((d) => d.ability === 'runeweaver_fireball');
  }
  console.log('screenshot', await shot('combat-runeweaver-fireball', -0.9));
  const blast = s.log.damage.slice(damageBefore).filter((d) => d.ability === 'runeweaver_fireball');
  check(burst, 'the fireball hit');
  check(new Set(blast.map((d) => d.target)).size >= 2, `the explosion caught ${new Set(blast.map((d) => d.target)).size} dummies`);
  check(s.creatures[front].statuses.includes('burn') && s.creatures[beside].statuses.includes('burn'), 'both are burning');
  check(s.cooldowns.runeweaver_fireball > 4 && s.cooldowns.runeweaver_fireball <= 6, `fireball cooldown running: ${(s.cooldowns.runeweaver_fireball || 0).toFixed(2)} s`);
  check(s.mp < mp - 10, `fireball cost mana (${mp.toFixed(0)} -> ${s.mp.toFixed(0)})`);
  check(s.log.vfx.includes('explosion_fire') && s.log.sfx.includes('cast_fire'), 'fire cues were requested');
  await step(90);
  s = await state();
  check(s.log.damage.some((d) => d.dot && d.ability === 'status:burn'), 'the burn ticked');

  // Special: blink forward.
  const from = { x: s.x, z: s.z };
  await mouse.down('right');
  await step(12);
  await mouse.up('right');
  await step(10);
  s = await state();
  const moved = Math.hypot(s.x - from.x, s.z - from.z);
  check(s.log.started.includes('runeweaver_blink') && moved > 2, `blinked ${moved.toFixed(1)} blocks`);
  check(s.cooldowns.runeweaver_blink > 3, `blink cooldown running: ${(s.cooldowns.runeweaver_blink || 0).toFixed(2)} s`);
};

(async () => {
  const a = await run('vanguard', vanguard);
  const b = await run('runeweaver', runeweaver);
  process.exit(a || b ? 1 : 0);
})();
