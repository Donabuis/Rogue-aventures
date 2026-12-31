/**
 * Character and creature look-book: stages the classes, armour families and tiers, weapon tiers,
 * townsfolk, creatures of every rank and two action shots close to the camera, and saves 1280x720
 * screenshots to look at. Also measures the cost of 60 characters and creatures on screen.
 *
 * Run after `npm run build`:  node tests/e2e/characters.cjs
 *   SHOTS=classes-front,armour   only these views
 *   TAG=before                   file name prefix (default "characters"), to keep a set for comparison
 *   SUNSHADOWS=1                  draw with a plain shadow-mapped sun when the renderer has none
 *   TIME=0.86                    day time of the stage (default 0.45; 0.74 dusk, 0.0 night)
 */
const { launch } = require('./harness.cjs');

const ONLY = process.env.SHOTS ? process.env.SHOTS.split(',') : null;
const wants = (name) => !ONLY || ONLY.includes(name);
const TAG = process.env.TAG || 'characters';
const TIME = Number(process.env.TIME || 0.45);

const TIERS = ['worn', 'copper', 'iron', 'silver', 'starmetal', 'sunstone', 'voidglass'];

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337' });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  try {
    await t.ready();

    // A flat, dry and open patch of ground for the stage: the flattest one near the spawn.
    const candidates = await t.eval(() => {
      const g = window.__client.game;
      const p = g.player.pos;
      const list = [];
      for (let ox = -240; ox <= 240; ox += 8) {
        for (let oz = -240; oz <= 240; oz += 8) {
          if (Math.hypot(ox, oz) < 48) continue;
          let lo = Infinity;
          let hi = -Infinity;
          for (let x = -14; x <= 14; x += 2) {
            for (let z = -10; z <= 14; z += 2) {
              const y = g.world.generator.surfaceHeight(Math.floor(p.x + ox + x), Math.floor(p.z + oz + z));
              lo = Math.min(lo, y);
              hi = Math.max(hi, y);
            }
          }
          if (lo >= 66) list.push({ score: hi - lo + Math.hypot(ox, oz) / 400, x: Math.floor(p.x + ox) + 0.5, z: Math.floor(p.z + oz) + 0.5 });
        }
      }
      return list.sort((a, b) => a.score - b.score).slice(0, 12);
    });
    const terrainReady = () => t.page.waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending < 8, null, { timeout: 180000 }).catch(() => {});
    const stage = candidates[0];
    if (!stage) throw new Error('no flat, dry stage found');
    await t.eval((c) => window.__dbg.teleport(c.x, 90, c.z), stage);
    await terrainReady();
    // Clear the stage: trees, ruins and markers on it go, and the ground they replaced becomes the lawn around it again.
    await t.eval((c) => {
      const w = window.__client.game.world;
      const tops = new Map();
      const cols = [];
      for (let x = -16; x <= 16; x++) {
        for (let z = -12; z <= 16; z++) {
          const bx = Math.floor(c.x + x);
          const bz = Math.floor(c.z + z);
          const y = w.generator.surfaceHeight(bx, bz);
          const id = w.getBlock(bx, y, bz);
          tops.set(id, (tops.get(id) || 0) + 1);
          cols.push([bx, y, bz]);
        }
      }
      const lawn = [...tops.entries()].sort((a, b) => b[1] - a[1])[0][0];
      for (const [bx, y, bz] of cols) {
        for (let dy = 1; dy <= 26; dy++) if (w.getBlock(bx, y + dy, bz) !== 0) w.setBlock(bx, y + dy, bz, 0);
        if (w.getBlock(bx, y, bz) !== lawn) w.setBlock(bx, y, bz, lawn);
      }
    }, stage);
    await terrainReady();
    await t.eval(({ stage, time }) => {
      const c = window.__client;
      const g = c.game;
      window.__stage = stage;
      window.__made = [];
      g.flags.ambientSpawnsOff = 1;
      window.__dbg.setTime(time);
      c.render.getLayer('atmosphere').setWeather('clear', true);
      c.settings.fov = 40;
      g.time.timeScale = 0;
      document.getElementById('ui').style.visibility = 'hidden';
    }, { stage, time: TIME });
    console.log('stage', JSON.stringify(stage));
    await t.step(30);
    await t.page.waitForTimeout(3000);

    if (process.env.SUNSHADOWS) {
      await t.eval(() => {
        const { renderer, scene } = window.__client.render.ctx;
        if (renderer.shadowMap.enabled) return;
        renderer.shadowMap.enabled = true;
        scene.traverse((o) => {
          if (!o.isDirectionalLight) return;
          o.castShadow = true;
          o.shadow.mapSize.set(2048, 2048);
          Object.assign(o.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 600 });
          o.shadow.camera.updateProjectionMatrix();
          o.shadow.normalBias = 0.03;
        });
      });
    }

    /** Replace the staged entities. Each spec: { kind, def, x, z, lift, yaw, speed, visual, init }. */
    const populate = (specs, camera) => t.eval(({ specs, camera }) => {
      const c = window.__client;
      const g = c.game;
      const s = window.__stage;
      for (const e of window.__made) g.entities.remove(e);
      for (const e of g.entities.all()) if (e.kind === 'creature' && !window.__made.includes(e)) g.entities.remove(e);
      window.__made = [];
      for (const spec of specs) {
        const x = s.x + spec.x;
        const z = s.z + spec.z;
        const y = g.world.surfaceY(x, z) + (spec.lift || 0);
        const visual = {
          model: spec.def, scale: 1, locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: 1, heldMain: null, heldOff: null,
          attachment: null, ...(spec.visual || {}),
        };
        const e = g.entities.create(spec.kind || 'creature', spec.def, { x, y, z }, { name: spec.name || spec.def, ...(spec.init || {}), visual });
        e.yaw = e.prevYaw = spec.yaw || 0;
        e.__speed = spec.speed || 0;
        e.__vy = spec.vy || 0;
        window.__made.push(e);
      }
      const p = g.player;
      p.visual.hidden = true;
      const cx = s.x + camera.x;
      const cz = s.z + camera.z;
      window.__dbg.teleport(cx, g.world.surfaceY(cx, cz) + (camera.lift || 0), cz);
      p.body.gravityScale = 0;
      // The camera looks at the hidden player's eyes: lower them to centre the line-up in frame.
      p.body.eyeHeight = camera.eye ?? 0.55;
      c.input.yaw = camera.yaw;
      c.input.pitch = camera.pitch;
      c.input.zoom = camera.zoom;
      return window.__made.length;
    }, { specs, camera });

    /** Step the simulation, then freeze it with the staged speeds baked into the last tick's displacement. */
    const settle = async (ticks = 18) => {
      for (let i = 0; i < 3; i++) {
        await t.eval(() => { window.__client.game.paused = false; });
        await t.step(Math.ceil(ticks / 3));
        await t.eval(() => {
          for (const e of window.__made) {
            if (e.__speed) {
              e.prevPos.x = e.pos.x + (Math.sin(e.yaw) * e.__speed) / 60;
              e.prevPos.z = e.pos.z + (Math.cos(e.yaw) * e.__speed) / 60;
            }
            if (e.__vy) e.prevPos.y = e.pos.y - e.__vy / 60;
          }
          window.__client.game.paused = true;
        });
        await t.page.waitForTimeout(500);
      }
    };

    const shoot = async (name, makeSpecs, camera, ticks = 18) => {
      if (!wants(name)) return;
      const specs = makeSpecs();
      await populate(specs, camera);
      await settle(ticks);
      const models = await t.eval(() => window.__client.render.ctx.scene.getObjectByName('entities').children.filter((g) => g.visible && !g.isInstancedMesh && g.children.length > 0).length);
      check(models >= specs.length * 0.8, `${name}: ${models} of ${specs.length} models in view`);
      console.log('screenshot', await t.shot(`${TAG}-${name}`));
    };

    const playerComponent = await t.eval(() => JSON.parse(JSON.stringify(window.__client.game.player.player)));
    const look = (skin, hair, hairStyle, primary, secondary, build) => ({ skin, hair, hairStyle, primary, secondary, build });
    const gear = (rarity = 'common') => ({ level: 10, rarity, affixes: [], seed: 7, upgrade: 0 });
    const stack = (key, rarity) => ({ key, count: 1, gear: gear(rarity) });
    const CLASS_LOOKS = {
      vanguard: look(0xe8b88a, 0x4a3222, 1, 0x8a8f98, 0x3a4a6a, 1),
      wayfarer: look(0xb9804f, 0x2a1e18, 3, 0x4f7a3a, 0x7a5536, 0),
      runeweaver: look(0xf2c9a0, 0xd9b45a, 2, 0x3f4f9a, 0xc9b458, 2),
      shade: look(0x8f5d3a, 0x9a9a9a, 4, 0x3a3046, 0x6a2a4a, 0),
    };
    /** A staged player character: class look, optional equipment (slot -> [key, rarity]). */
    const hero = (cls, x, z, opts = {}) => {
      const equipment = {};
      for (const slot in opts.equipment || {}) equipment[slot] = stack(opts.equipment[slot][0], opts.equipment[slot][1]);
      return {
        kind: 'player', def: cls, x, z, name: opts.name || cls, yaw: opts.yaw || 0, lift: opts.lift, speed: opts.speed, vy: opts.vy,
        visual: {
          model: 'player', heldMain: equipment.mainhand ? equipment.mainhand.key : opts.main || null,
          heldOff: equipment.offhand ? equipment.offhand.key : opts.off || null, ...(opts.visual || {}),
        },
        init: {
          player: { ...playerComponent, classKey: cls, appearance: opts.look || CLASS_LOOKS[cls], level: 30 },
          inventory: { slots: [], equipment, gold: 0, quick: [null, null, null, null] },
        },
      };
    };

    // The stage looks along -Z; characters face the camera when their yaw is PI.
    const FACE = Math.PI;
    const front = (zoom, x = 0, pitch = -0.12, lift = 0, eye = 0.55) => ({ x, z: 0, yaw: 0, pitch, zoom, lift, eye });

    // 1 and 2: the four classes in their starting outfits, from the front and from behind.
    const classKeys = ['vanguard', 'wayfarer', 'runeweaver', 'shade'];
    const starter = { vanguard: ['worn_sword', 'worn_shield'], wayfarer: ['worn_bow', null], runeweaver: ['worn_staff', null], shade: ['worn_dagger', null] };
    const classRow = (yaw) => classKeys.map((cls, i) => hero(cls, (i - 1.5) * 1.5, 0, { yaw, main: starter[cls][0], off: starter[cls][1] }));
    await shoot('classes-front', () => classRow(FACE - 0.25), front(5.4));
    await shoot('classes-back', () => classRow(0.7), front(5.4));

    // 3: every armour family at three tiers, full sets.
    const families = [['plate', 'vanguard'], ['leather', 'wayfarer'], ['cloth', 'runeweaver']];
    const armourTiers = [['worn', 'common'], ['silver', 'rare'], ['voidglass', 'legendary']];
    const armourSpecs = () => {
      const out = [];
      families.forEach(([family, cls], f) => armourTiers.forEach(([tier, rarity], k) => {
        const equipment = { ring: [`${tier}_ring`, rarity], amulet: [`${tier}_amulet`, rarity] };
        for (const slot of ['head', 'chest', 'legs', 'feet']) equipment[slot] = [`${tier}_${family}_${slot}`, rarity];
        out.push(hero(cls, (f * 3 + k - 4) * 1.25 + (f - 1) * 0.5, 0, { yaw: FACE - 0.3, equipment, name: `${tier} ${family}` }));
      }));
      return out;
    };
    await shoot('armour', armourSpecs, front(8.6));

    // 4: weapon tiers. Front row: sword and shield of every tier. Back row: other weapon types and uniques.
    const others = [
      ['wayfarer', 'worn_bow', null], ['vanguard', 'copper_axe', null], ['shade', 'iron_spear', null], ['runeweaver', 'silver_staff', null],
      ['vanguard', 'starmetal_greatsword', null], ['runeweaver', 'sunstone_wand', 'sunstone_tome'], ['shade', 'voidglass_dagger', null],
      ['vanguard', 'unique_dawnsplitter', 'unique_cinderwall'], ['wayfarer', 'unique_thornwake', null],
    ];
    const weaponSpecs = () => [
      ...TIERS.map((tier, i) => hero('vanguard', (i - 3) * 1.45, 1.1, {
        yaw: FACE - 0.35, name: tier, equipment: { mainhand: [`${tier}_sword`, i > 3 ? 'epic' : 'common'], offhand: [`${tier}_shield`, 'common'] },
      })),
      ...others.map(([cls, main, off], i) => hero(cls, (i - 4) * 1.45, -1.3, {
        yaw: FACE - 0.35, name: main, equipment: off ? { mainhand: [main, 'rare'], offhand: [off, 'rare'] } : { mainhand: [main, 'rare'] },
      })),
    ];
    await shoot('weapons', weaponSpecs, front(9.4, 0, -0.2));

    // 5: townsfolk by role.
    const roles = ['vendor', 'smith', 'alchemist', 'cook', 'trainer', 'questgiver', 'villager', 'guard', 'stablemaster', 'wanderer'];
    const townSpecs = () => roles.map((r, i) => ({
      kind: 'npc', def: r, x: ((i % 5) - 2) * 1.5 + (i < 5 ? 0 : 0.75), z: i < 5 ? 1 : -1.1, yaw: FACE - 0.25, name: `${r[0].toUpperCase()}${r.slice(1)}`,
      visual: { model: 'npc' },
      init: { npc: { role: r, poiId: null, npcId: `stage:${r}:${i}`, dialog: '', shop: null } },
    }));
    await shoot('townsfolk', townSpecs, front(6.6, 0.3, -0.2));

    // 6 and 7: creatures, with an elite, a champion and a boss among them.
    const creature = (key, x, z, opts = {}) => ({
      kind: 'creature', def: key, x, z, yaw: opts.yaw ?? FACE - 0.6, name: opts.name || key, lift: opts.lift,
      visual: { model: key, scale: opts.scale || 1, ...(opts.colors ? { colors: opts.colors } : {}), ...(opts.visual || {}) },
      init: {
        creature: { level: opts.level || 5, rank: opts.rank || 'normal', spawnId: null, ownerId: null, petXp: 0, petName: null, idleTime: 0 },
        vitals: { hp: 100, mp: 0, stamina: 0, hpDelay: 999, mpDelay: 999, staminaDelay: 999 },
      },
    });
    const creaturesA = () => [
      creature('hound', -5.2, 1.4), creature('fox', -3.6, 1.6), creature('hare', -2.4, 1.8), creature('boar', -0.9, 1.4, { rank: 'elite', scale: 1.15, name: 'Elite Boar' }),
      creature('stag', 1.2, 1.2), creature('ram', 3.2, 1.4), creature('lizard', 5, 1.6),
      creature('bear', -4.6, -1.6), creature('owl', -2.4, -1.4), creature('hawk', -1, -1.4), creature('slime', 0.5, -1.2),
      creature('spider', 2.3, -1.4), creature('shroomling', 4, -1.2), creature('toad', 5.4, -1.2),
    ];
    await shoot('creatures-a', creaturesA, front(8.6, 0, -0.26));
    const creaturesB = () => [
      creature('golem', -4.6, -1.2, { rank: 'boss', scale: 1.5, name: 'Warden of Slate', level: 30 }),
      creature('drake', 3.6, -2.2, { rank: 'champion', scale: 0.9, name: 'Champion Drake', level: 24, yaw: FACE - 0.9 }),
      creature('bonewalker', -1.6, -0.6), creature('imp', 0, -0.4), creature('wisp', 1.2, -0.4),
      creature('crab', -4.4, 2), creature('beetle', -2.8, 2), creature('scorpion', -1, 2), creature('serpent', 1, 2.2), creature('emberling', 2.6, 1.8),
      creature('snapbloom', 4.2, 1.8), creature('wyrmling', 5.8, 1.4), creature('frostling', 0.4, 0.8), creature('mantis', -6, 0.2),
    ];
    await shoot('creatures-b', creaturesB, front(10.5, 0, -0.26));

    // Close-ups of the commonest beasts.
    const closeups = () => [
      creature('hound', -2.4, 0.3, { yaw: FACE - 0.8 }), creature('fox', -0.7, 0.8, { yaw: FACE + 0.7 }), creature('wyrmling', 0.9, 0.3, { yaw: FACE - 0.5 }),
      creature('golem', 2.9, -0.8, { scale: 0.8, rank: 'elite', name: 'Elite Golem', yaw: FACE + 0.4 }), creature('owl', -1.6, -1.2, { yaw: FACE - 0.3 }),
      creature('yeti', 0.4, -2, { yaw: FACE + 0.3 }),
    ];
    await shoot('closeups', closeups, front(5.6, 0, -0.16));

    // 8: an attack caught mid-swing against a creature.
    const attackSpecs = () => [
      hero('vanguard', -0.7, 0.2, {
        yaw: -Math.PI / 2 - 0.5, equipment: { mainhand: ['iron_sword', 'rare'], offhand: ['iron_shield', 'common'] },
        visual: { action: { name: 'slash1', t: 0.4, duration: 1 } },
      }),
      creature('hound', 0.9, -0.2, { yaw: Math.PI / 2 - 0.3, visual: { action: { name: 'bite', t: 0.36, duration: 1 } } }),
    ];
    await shoot('attack', attackSpecs, front(4.6, 0, -0.14));

    // 9: gliding.
    const glideSpecs = () => [hero('wayfarer', 0, 0, {
      yaw: FACE - 0.9, lift: 2.4, speed: 9, vy: -1.5, visual: { locomotion: 'glide', attachment: 'glider' },
    })];
    await shoot('glide', glideSpecs, front(5.2, 0, -0.05, 2.4), 30);

    // Cost: 60 characters and creatures on screen, half of them moving.
    if (wants('cost')) {
      const keys = ['hound', 'fox', 'boar', 'stag', 'bear', 'hare', 'ram', 'lizard', 'toad', 'golem', 'yeti', 'bonewalker', 'imp', 'hawk', 'owl', 'slime', 'beetle', 'spider', 'crab', 'serpent', 'wisp', 'emberling', 'shroomling', 'snapbloom', 'wyrmling'];
      const crowd = [];
      for (let i = 0; i < 60; i++) {
        const x = ((i % 10) - 4.5) * 1.9;
        const z = (Math.floor(i / 10) - 2.5) * 2.2;
        if (i % 3 === 0) {
          const cls = classKeys[(i / 3) % 4];
          const tier = TIERS[(i / 3) % 7];
          const family = ['plate', 'leather', 'cloth'][(i / 3) % 3];
          const equipment = { mainhand: [`${tier}_sword`, 'rare'] };
          if (i % 2) for (const slot of ['head', 'chest', 'legs', 'feet']) equipment[slot] = [`${tier}_${family}_${slot}`, 'rare'];
          crowd.push(hero(cls, x, z, { yaw: FACE, equipment, speed: i % 2 ? 5 : 0, visual: { locomotion: i % 2 ? 'run' : 'idle' } }));
        } else {
          crowd.push(creature(keys[i % keys.length], x, z, { yaw: FACE, rank: i % 20 === 1 ? 'elite' : 'normal', visual: { locomotion: i % 2 ? 'run' : 'idle' } }));
        }
      }
      await populate(crowd, { x: 0, z: 2, yaw: 0, pitch: -0.7, zoom: 30, eye: 1.6 });
      await settle();
      const perf = await t.eval(() => {
        const c = window.__client;
        const layer = c.render.getLayer('entities');
        const ctx = c.render.ctx;
        const root = ctx.scene.getObjectByName('entities');
        const plates = ctx.scene.getObjectByName('nameplates');
        const count = () => {
          c.render.render(1 / 60, 1);
          return { calls: ctx.renderer.info.render.calls, tris: ctx.renderer.info.render.triangles };
        };
        for (let i = 0; i < 10; i++) layer.update(1 / 60, ctx);
        const n = 100;
        const t0 = performance.now();
        for (let i = 0; i < n; i++) layer.update(1 / 60, ctx);
        const ms = (performance.now() - t0) / n;
        const withAll = count();
        root.visible = false;
        plates.visible = false;
        const without = count();
        root.visible = true;
        plates.visible = true;
        let visible = 0;
        let meshes = 0;
        root.children.forEach((g) => {
          if (!g.visible || g.isInstancedMesh) return;
          visible++;
          g.traverse((o) => { if (o.isMesh && o.visible) meshes++; });
        });
        return { updateMs: ms, visible, meshes, calls: withAll.calls - without.calls, tris: withAll.tris - without.tris, geometries: ctx.renderer.info.memory.geometries };
      });
      console.log('cost', JSON.stringify(perf));
      check(perf.visible >= 55, `${perf.visible} of 60 staged entities in view`);
      check(perf.updateMs < 6, `entity layer update takes ${perf.updateMs.toFixed(3)} ms for ${perf.visible} entities`);
      console.log('screenshot', await t.shot(`${TAG}-cost`));
    }

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 1200) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.stack || e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
