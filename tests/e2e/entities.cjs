/**
 * Entity rendering check: lays out every creature model, the classes, NPC roles, action and
 * locomotion poses, drops and projectiles next to the player, and saves screenshots to look at.
 * Run after `npm run build`:  node tests/e2e/entities.cjs
 */
const { launch } = require('./harness.cjs');

const ACTIONS = ['slash1', 'slash2', 'slash3', 'heavy', 'thrust', 'spin', 'shoot', 'cast', 'cast_up', 'block', 'hurt', 'eat', 'interact', 'bite', 'slam', 'roar'];
const LOCOS = ['idle', 'walk', 'run', 'sit', 'sleep', 'dead', 'roll', 'swim', 'jump', 'fall', 'climb', 'glide', 'fly', 'mounted', 'sail'];

/** Optional filter for quick iteration: SHOTS=people,misc node tests/e2e/entities.cjs */
const ONLY = process.env.SHOTS ? process.env.SHOTS.split(',') : null;
const wants = (name) => !ONLY || ONLY.includes(name);

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337', viewport: { width: 1600, height: 900 } });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  try {
    await t.ready();

    // Find a flat, dry patch of ground for the stage and move the player there.
    const stage = await t.eval(({ zoom, panX }) => {
      const g = window.__client.game;
      const p = g.player.pos;
      let best = null;
      for (let ox = -160; ox <= 160 && !(best && best.score === 0); ox += 8) {
        for (let oz = -160; oz <= 160; oz += 8) {
          let lo = Infinity;
          let hi = -Infinity;
          for (let x = -14; x <= 14; x += 2) {
            for (let z = -8; z <= 8; z += 2) {
              const y = g.world.generator.surfaceHeight(Math.floor(p.x + ox + x), Math.floor(p.z + oz + z));
              lo = Math.min(lo, y);
              hi = Math.max(hi, y);
            }
          }
          const score = hi - lo + (lo < 66 ? 100 : 0);
          if (!best || score < best.score) best = { score, x: Math.floor(p.x + ox) + 0.5, z: Math.floor(p.z + oz) + 0.5 };
        }
      }
      window.__stage = best;
      // Manual inspection aids: ZOOM=0.5 PANX=-3 node tests/e2e/entities.cjs
      window.__zoom = zoom;
      window.__panX = panX;
      window.__made = [];
      window.__dbg.teleport(best.x, 80, best.z);
      window.__dbg.setTime(0.45);
      // A narrow lens keeps the line-up large in frame and free of wide-angle distortion.
      window.__client.settings.fov = 40;
      g.time.timeScale = 0;
      return best;
    }, { zoom: process.env.ZOOM || 1, panX: process.env.PANX || 0 });
    console.log('stage', JSON.stringify(stage));
    await t.page.waitForFunction(() => window.__client.terrain.isReady(), null, { timeout: 90000 });
    await t.step(30);
    await t.page.waitForTimeout(4000);

    /** Replace the test entities. Each spec: { kind, def, x, z, lift, init }. */
    const populate = (specs, camera) => t.eval(({ specs, camera }) => {
      const c = window.__client;
      const g = c.game;
      const s = window.__stage;
      for (const e of window.__made) g.entities.remove(e);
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
        e.__speed = spec.speed || 0;
        window.__made.push(e);
      }
      const p = g.player;
      p.visual.hidden = true;
      const cx = s.x + camera.x + Number(window.__panX || 0);
      window.__dbg.teleport(cx, g.world.surfaceY(cx, s.z + camera.z), s.z + camera.z);
      p.body.gravityScale = 0;
      c.input.yaw = camera.yaw;
      c.input.pitch = camera.pitch;
      c.input.zoom = camera.zoom * Number(window.__zoom || 1);
      return window.__made.length;
    }, { specs, camera });

    /**
     * Step the simulation, then freeze it with a velocity on the "moving" entities: the renderer reads
     * speed from the last tick's displacement, and a paused game keeps that displacement in place.
     */
    const settle = async (ticks = 20) => {
      for (let i = 0; i < 3; i++) {
        await t.eval(() => { window.__client.game.paused = false; });
        await t.step(Math.ceil(ticks / 3));
        await t.eval(() => {
          for (const e of window.__made) if (e.__speed) e.prevPos.z = e.pos.z + e.__speed / 60;
          window.__client.game.paused = true;
        });
        await t.page.waitForTimeout(450);
      }
    };

    /** How many test entities currently have a visible model, and how many nameplates are showing. */
    const drawn = () => t.eval(() => {
      const scene = window.__client.render.ctx.scene;
      const models = scene.getObjectByName('entities').children.filter((g) => g.visible && !g.isInstancedMesh && g.children.length > 0).length;
      const plates = scene.getObjectByName('nameplates').children.filter((p) => p.visible).length;
      const shadows = scene.getObjectByName('entities').children.find((g) => g.isInstancedMesh).count;
      return { models, plates, shadows };
    });

    const shoot = async (name, makeSpecs, camera, ticks = 20) => {
      if (!wants(name)) return;
      const specs = makeSpecs();
      await populate(specs, camera);
      await settle(ticks);
      const d = await drawn();
      check(d.models >= specs.length * 0.8, `${name}: ${d.models} of ${specs.length} models in view, ${d.plates} nameplates, ${d.shadows} shadows`);
      console.log('screenshot', await t.shot(`entities-${name}`));
    };

    const row = (keys, sizes, z, gap) => {
      const widths = keys.map((k) => Math.max(1.3, (sizes[k] ? sizes[k].width : 1) + gap));
      const total = widths.reduce((a, b) => a + b, 0);
      let x = -total / 2;
      return keys.map((k, i) => {
        const cx = x + widths[i] / 2;
        x += widths[i];
        return { key: k, x: cx, z };
      });
    };

    const creatureKeys = [
      'hound', 'fox', 'boar', 'stag', 'bear', 'hare', 'ram', 'lizard', 'toad', 'tortoise', 'crystalback', 'golem', 'yeti', 'bonewalker',
      'imp', 'treant', 'hawk', 'vulture', 'owl', 'bat', 'slime', 'beetle', 'spider', 'scorpion', 'mantis', 'crab', 'serpent', 'fish', 'eel',
      'razorfin', 'wisp', 'emberling', 'frostling', 'stormmote', 'shroomling', 'vinecreeper', 'snapbloom', 'thornbulb', 'drake', 'wyrmling',
    ];
    const big = { bear: 1.6, golem: 2.6, yeti: 2.4, treant: 2.6, drake: 4.4, stag: 1.2, razorfin: 1.4, vulture: 2.6, crystalback: 1.6, hawk: 1.8, wyrmling: 1.6, boar: 1.2, crab: 1.4, spider: 1.6, owl: 1.6, bat: 1.4, scorpion: 1.4 };
    const sizes = {};
    for (const k of creatureKeys) sizes[k] = { width: big[k] || 0.9 };
    const ranks = ['normal', 'normal', 'elite', 'normal', 'champion', 'normal', 'boss'];
    const creatureSpecs = (keys, visual, speed) => {
      const half = Math.ceil(keys.length / 2);
      const placed = [...row(keys.slice(0, half), sizes, -1.7, 0.7), ...row(keys.slice(half), sizes, 1.9, 0.7)];
      return placed.map((p, i) => ({
        kind: 'creature', def: p.key, x: p.x, z: p.z, speed, visual,
        init: {
          creature: { level: 1 + i * 2, rank: ranks[i % ranks.length], spawnId: null, ownerId: null, petXp: 0, petName: null, idleTime: 0 },
          vitals: { hp: i % 3 === 0 ? 55 : 100, mp: 0, stamina: 0, hpDelay: 999, mpDelay: 999, staminaDelay: 999 },
        },
      }));
    };
    const front = { x: 0, z: 0, yaw: Math.PI + 0.5, pitch: -0.3, zoom: 13 };

    // Four groups of ten: idle, running, mid-attack and resting / dead.
    await shoot('creatures-1', () => creatureSpecs(creatureKeys.slice(0, 10), {}, 0), front);

    await shoot('creatures-2', () => creatureSpecs(creatureKeys.slice(10, 20), { locomotion: 'run' }, 6), { ...front, yaw: Math.PI - 0.9 });

    await shoot('creatures-3', () => creatureSpecs(creatureKeys.slice(20, 30), { action: { name: 'bite', t: 380, duration: 1000 } }, 0), front);

    await shoot('creatures-4', () => creatureSpecs(creatureKeys.slice(30), { locomotion: 'walk' }, 3), { ...front, yaw: Math.PI + 0.9 });

    // Characters: the four classes with their own looks and weapons, then every NPC role.
    const look = (skin, hair, hairStyle, primary, secondary, build) => ({ skin, hair, hairStyle, primary, secondary, build });
    const classes = [
      { cls: 'vanguard', a: look(0xe8b88a, 0x4a3222, 1, 0x8a8f98, 0x3a4a6a, 1), main: 'item:sword', off: 'item:shield' },
      { cls: 'wayfarer', a: look(0xb9804f, 0x2a1e18, 3, 0x4f7a3a, 0x7a5536, 0), main: 'item:bow', off: null },
      { cls: 'runeweaver', a: look(0xf2c9a0, 0xd9b45a, 2, 0x3f4f9a, 0xc9b458, 2), main: 'item:staff', off: 'item:tome' },
      { cls: 'shade', a: look(0x8f5d3a, 0x9a9a9a, 4, 0x3a3046, 0x6a2a4a, 0), main: 'item:dagger', off: 'item:dagger' },
      { cls: 'vanguard', a: look(0x6b432b, 0x8a2f1e, 5, 0x9a4a3a, 0x4a3a2a, 1), main: 'item:greatsword', off: null },
      { cls: 'wayfarer', a: look(0xe8b88a, 0xb07a3a, 6, 0x7a6a3a, 0x3a3a3a, 2), main: 'item:crossbow', off: null },
      { cls: 'runeweaver', a: look(0xd59f6f, 0x2a1e18, 7, 0x7a2f5a, 0x2e2a3a, 0), main: 'item:wand', off: 'item:torch' },
      { cls: 'shade', a: look(0xf2c9a0, 0x4a3222, 0, 0x2e3a3a, 0x8a6a2a, 2), main: 'item:spear', off: null },
    ];
    const roles = ['vendor', 'smith', 'alchemist', 'cook', 'trainer', 'questgiver', 'villager', 'guard', 'stablemaster', 'wanderer'];
    const tools = ['item:axe', 'item:mace', 'item:pickaxe', 'item:hatchet', 'item:shovel', 'item:sickle', null, 'item:spear', null, 'item:generic'];
    const playerComponent = await t.eval(() => JSON.parse(JSON.stringify(window.__client.game.player.player)));
    const people = [
      ...classes.map((c, i) => ({
        kind: 'player', def: c.cls, x: (i - 3.5) * 1.5, z: -1.4, name: c.cls,
        visual: { model: 'player', heldMain: c.main, heldOff: c.off },
        init: { player: { ...playerComponent, classKey: c.cls, appearance: c.a, level: 3 + i } },
      })),
      ...roles.map((r, i) => ({
        kind: 'npc', def: r, x: (i - 4.5) * 1.5, z: 1.4, name: `${r[0].toUpperCase()}${r.slice(1)} Odalys`,
        visual: { model: 'npc', heldMain: tools[i] },
        init: { npc: { role: r, poiId: null, npcId: `stage:${r}:${i}`, dialog: '', shop: null } },
      })),
    ];
    await shoot('people', () => people, { x: 0, z: 0, yaw: Math.PI + 0.35, pitch: -0.28, zoom: 15 });

    // Every action clip, frozen mid-swing, with a weapon that suits it.
    const actionWeapon = { shoot: ['item:bow', null], cast: ['item:staff', null], cast_up: ['item:wand', 'item:tome'], block: ['item:sword', 'item:shield'], heavy: ['item:greatsword', null], thrust: ['item:spear', null], eat: [null, null], interact: [null, null], hurt: ['item:mace', null], bite: [null, null], roar: ['item:axe', null] };
    const actionAt = { shoot: 0.5, block: 0.5, cast_up: 0.5, hurt: 0.15, spin: 0.3, slash1: 0.36, slash2: 0.36, slash3: 0.26, heavy: 0.4, slam: 0.56, thrust: 0.47, cast: 0.45, eat: 0.5, interact: 0.5, bite: 0.42, roar: 0.5 };
    const actionSpecs = ACTIONS.map((name, i) => {
      const held = actionWeapon[name] || ['item:sword', null];
      return {
        kind: 'npc', def: classes[i % 4].cls, name, x: ((i % 8) - 3.5) * 1.9, z: i < 8 ? -1.6 : 1.6,
        visual: { model: `humanoid:${classes[i % 4].cls}`, heldMain: held[0], heldOff: held[1], action: { name, t: actionAt[name] * 1000, duration: 1000 } },
        init: { npc: { role: 'villager', poiId: null, npcId: `stage:act:${i}`, dialog: '', shop: null } },
      };
    });
    await shoot('actions', () => actionSpecs, { x: -1, z: 0, yaw: Math.PI + 0.3, pitch: -0.26, zoom: 13 });

    // Every locomotion state.
    const locoSpecs = LOCOS.map((loco, i) => ({
      kind: 'npc', def: 'villager', name: loco, x: ((i % 8) - 3.5) * 2.1, z: i < 8 ? -1.8 : 2,
      lift: loco === 'glide' || loco === 'fly' || loco === 'jump' || loco === 'fall' ? 1.2 : 0, speed: loco === 'walk' ? 4 : loco === 'run' || loco === 'glide' ? 8 : loco === 'swim' || loco === 'fly' ? 5 : 0,
      visual: { model: `humanoid:${classes[i % 4].cls}`, locomotion: loco, attachment: loco === 'glide' ? 'glider' : null, heldMain: loco === 'run' ? 'item:sword' : null },
      init: { npc: { role: 'villager', poiId: null, npcId: `stage:loco:${i}`, dialog: '', shop: null } },
    }));
    await shoot('locomotion', () => locoSpecs, { x: -1, z: 0.2, yaw: Math.PI + 0.35, pitch: -0.26, zoom: 14 }, 40);

    // Drops, projectiles, feedback states and the fallback for an unknown model.
    const gear = (rarity) => ({ level: 5, rarity, affixes: [], seed: 1, upgrade: 0 });
    const dropItems = [['iron_sword', 'common'], ['oak_bow', 'uncommon'], ['item:staff', 'rare'], ['item:shield', 'epic'], ['item:axe', 'legendary'], ['item:tome', 'mythic'], ['red_potion', null], ['gold_coin', null], ['item:gem', null], ['item:food', null], ['stone_block', null], ['item:key', null]];
    const projs = ['proj:arrow', 'proj:bolt', 'proj:fire', 'proj:frost', 'proj:shock', 'proj:nature', 'proj:shadow', 'proj:radiant'];
    const creature = (level, rank, hp) => ({
      creature: { level, rank, spawnId: null, ownerId: null, petXp: 0, petName: null, idleTime: 0 },
      vitals: { hp, mp: 0, stamina: 0, hpDelay: 999, mpDelay: 999, staminaDelay: 999 },
    });
    const misc = [
      ...dropItems.map(([key, rarity], i) => ({
        kind: 'drop', def: key, x: (i - 5.5) * 1.3, z: -3, visual: { model: '' },
        init: { drop: { stack: rarity ? { key, count: 1, gear: gear(rarity) } : { key, count: 1 }, pickupDelay: 0, ownerId: null, ttl: 999 } },
      })),
      ...projs.map((key, i) => ({
        kind: 'projectile', def: key, x: (i - 3.5) * 1.5, z: -1, lift: 1.1, visual: { model: key },
        init: { vel: { x: 4, y: i % 2 ? 1.5 : 0, z: -3 } },
      })),
      { kind: 'creature', def: 'hound', name: 'Ashmaw Hound', x: -6, z: 1.6, visual: { flash: 5 }, init: creature(1, 'normal', 100) },
      { kind: 'creature', def: 'slime', name: 'Glimmer Slime', x: -4, z: 1.6, visual: { opacity: 0.4, colors: { body: 0x6fa8ff, belly: 0x3f6fd0, accent: 0xd0e4ff } }, init: creature(3, 'normal', 40) },
      { kind: 'creature', def: 'boar', name: 'Bristleback', x: -1.8, z: 1.6, visual: { colors: { body: 0x8a2f2f } }, init: creature(9, 'elite', 70) },
      { kind: 'creature', def: 'spider', name: 'Thread Matron', x: 0.6, z: 1.6, visual: { scale: 1.5 }, init: creature(14, 'champion', 30) },
      { kind: 'creature', def: 'golem', name: 'Warden of Slate', x: 4, z: 2.6, visual: {}, init: creature(22, 'boss', 88) },
      { kind: 'creature', def: 'fox', name: 'Ember', x: 6.6, z: 1.2, visual: {}, init: { ...creature(4, 'normal', 100), creature: { level: 4, rank: 'normal', spawnId: null, ownerId: 1, petXp: 0, petName: 'Ember', idleTime: 0 } } },
      { kind: 'creature', def: 'not_a_real_model', name: 'Mystery', x: 8, z: -1, visual: {}, init: creature(1, 'normal', 100) },
      { kind: 'object', def: 'crate', x: -8, z: -1, visual: { model: 'object:generic' } },
      { kind: 'creature', def: 'bonewalker', name: 'Hollow Reaver', x: 2, z: -0.2, visual: { heldMain: 'item:axe', action: { name: 'slash1', t: 360, duration: 1000 } }, init: creature(6, 'normal', 100) },
    ];
    await shoot('misc', () => misc, { x: 0, z: 0, yaw: Math.PI + 0.25, pitch: -0.32, zoom: 15 });

    // Cost: a crowd of 120 animated creatures, timed on the CPU side.
    const crowd = [];
    for (let i = 0; i < 120; i++) {
      crowd.push({
        kind: 'creature', def: creatureKeys[i % creatureKeys.length], x: ((i % 15) - 7) * 1.8, z: (Math.floor(i / 15) - 3.5) * 2.2, speed: i % 2 ? 5 : 0,
        visual: { locomotion: i % 2 ? 'run' : 'idle', action: i % 5 === 0 ? { name: ACTIONS[i % ACTIONS.length], t: 300, duration: 1000 } : null },
        init: creature(1 + (i % 9), 'normal', 100),
      });
    }
    await populate(crowd, { x: 0, z: -4, yaw: Math.PI, pitch: -0.75, zoom: 34 });
    await settle();
    const perf = await t.eval(() => {
      const c = window.__client;
      const layer = c.render.getLayer('entities');
      const ctx = c.render.ctx;
      for (let i = 0; i < 20; i++) layer.update(1 / 60, ctx);
      const n = 200;
      const t0 = performance.now();
      for (let i = 0; i < n; i++) layer.update(1 / 60, ctx);
      const ms = (performance.now() - t0) / n;
      let visible = 0;
      let meshes = 0;
      ctx.scene.getObjectByName('entities').children.forEach((g) => {
        if (!g.visible || g.isInstancedMesh) return;
        visible++;
        g.traverse((o) => { if (o.isMesh) meshes++; });
      });
      c.render.render(1 / 60, 1);
      const info = ctx.renderer.info;
      return { ms, visible, meshes, calls: info.render.calls, tris: info.render.triangles, geometries: info.memory.geometries, entities: c.game.entities.count };
    });
    console.log('perf', JSON.stringify(perf));
    check(perf.visible >= 100, `${perf.visible} animated entities in view`);
    check(perf.ms < 6, `entity layer update takes ${perf.ms.toFixed(3)} ms for ${perf.visible} entities`);

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 800) : ''}`);
  } catch (e) {
    check(false, `exception: ${e.stack || e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
