/**
 * Structures in the browser: visits the starting town (plaza, from above, inside a building), the
 * land's Warden lair, a dungeon chamber and a settlement of another biome, checks that the player
 * can stand at each marker and that the marked blocks are really there, and screenshots each stop.
 * Usage: node tests/e2e/structures.cjs [seed]
 */
const { launch } = require('./harness.cjs');

const seed = process.argv[2] || '1337';

(async () => {
  const t = await launch({ query: `autostart=1&seed=${seed}` });
  const problems = [];
  try {
    await t.ready();
    const spots = await t.eval(() => {
      const g = window.__client.game;
      const gen = g.world.generator;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      // Dungeons are inhabited: whoever only looks around must not be seen, hurt or thrown about.
      g.combat.applyStatus(null, g.player, 'stealth', { duration: 3600 });
      g.player.combat.iframes = 3600;
      const zone = gen.zoneAt(0, 0);
      const inZone = (z) => gen.poisInArea(z.center.x - 200, z.center.z - 200, z.center.x + 200, z.center.z + 200).filter((p) => p.zoneId === z.id);
      const settlementOf = (pois) => pois.find((p) => p.type === 'town' || p.type === 'village' || p.type === 'outpost');
      const here = inZone(zone);
      const town = settlementOf(here);
      const townMarkers = gen.poiDetail(town.id).markers;
      const vendor = townMarkers.find((m) => m.type === 'npc' && m.key === 'vendor');
      const lair = here.find((p) => p.type === 'boss_lair');
      const lairEntrance = gen.poiDetail(lair.id).markers.find((m) => m.type === 'entrance');
      const dungeon = here.find((p) => p.type === 'dungeon');
      const dungeonMarkers = gen.poiDetail(dungeon.id).markers;
      const boss = dungeonMarkers.find((m) => m.type === 'boss');
      const epic = dungeonMarkers.find((m) => m.type === 'chest' && m.key === 'chest:epic');
      // The nearest settlement in a clearly different style: first try past the timber-built temperate lands.
      let other = null;
      let otherZone = null;
      for (const skip of [['meadow', 'forest', 'pinewood'], [zone.biome]]) {
        for (let r = 1; r <= 4 && !other; r++) {
          for (let cz = -r; cz <= r && !other; cz++) {
            for (let cx = -r; cx <= r && !other; cx++) {
              if (Math.max(Math.abs(cx), Math.abs(cz)) !== r) continue;
              const z = gen.zoneById(`z:${cx}:${cz}`);
              if (!z || z.biome === 'ocean' || skip.includes(z.biome)) continue;
              other = settlementOf(inZone(z)) || null;
              otherZone = z;
            }
          }
        }
      }
      const spawn = gen.findSpawn();
      const face = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
      return {
        spots: [
          { name: 'town-plaza', x: spawn.x, y: spawn.y, z: spawn.z, yaw: 0.7, pitch: -0.22, zoom: 13, time: 0.42 },
          { name: 'town-above', x: spawn.x, y: spawn.y, z: spawn.z, yaw: 0.5, pitch: -1.05, zoom: 78, time: 0.45 },
          { name: 'town-store-inside', x: vendor.x, y: vendor.y, z: vendor.z, yaw: vendor.yaw + Math.PI, pitch: -0.3, zoom: 5, time: 0.45 },
          { name: 'town-dusk', x: spawn.x, y: spawn.y, z: spawn.z, yaw: 2.6, pitch: -0.3, zoom: 16, time: 0.8 },
          { name: 'lair', x: lairEntrance.x, y: lairEntrance.y, z: lairEntrance.z, yaw: face(lairEntrance, lair), pitch: -0.5, zoom: 20, time: 0.5 },
          { name: 'dungeon-final-chamber', x: boss.x + 1, y: boss.y, z: boss.z + 2, yaw: face(boss, epic) + 0.5, pitch: -0.35, zoom: 7, time: 0.5 },
          { name: `settlement-${otherZone.biome}`, x: other.x + 0.5, y: other.y, z: other.z + 2.5, yaw: 0.9, pitch: -0.3, zoom: 16, time: 0.45 },
          { name: `settlement-${otherZone.biome}-above`, x: other.x + 0.5, y: other.y, z: other.z + 2.5, yaw: 0.5, pitch: -1.0, zoom: 70, time: 0.45 },
        ],
        checks: [
          ...townMarkers.filter((m) => ['waystone', 'questboard', 'bed', 'station'].includes(m.type)),
          ...gen.poiDetail(lair.id).markers.filter((m) => m.type === 'boss'),
          ...dungeonMarkers.filter((m) => m.type === 'chest'),
        ],
        town: town.name,
        other: `${other.name} (${other.type}, ${otherZone.biome})`,
        lair: `${lair.name} (${lair.variant})`,
        dungeon: `${dungeon.name} (${dungeon.variant})`,
      };
    });
    console.log(`town: ${spots.town} | lair: ${spots.lair} | dungeon: ${spots.dungeon} | other: ${spots.other}`);

    for (const s of spots.spots) {
      await t.eval((spot) => {
        const c = window.__client;
        window.__dbg.teleport(spot.x, spot.y, spot.z);
        window.__dbg.setTime(spot.time);
        c.input.yaw = spot.yaw;
        c.input.pitch = spot.pitch;
        c.input.zoom = spot.zoom;
        c.game.spawner.clearCreatures();
      }, s);
      await t.page.waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending < 40, null, { timeout: 180000 }).catch(() => {});
      await t.step(120);
      await t.page.waitForFunction(() => window.__client.terrain.stats().pending === 0, null, { timeout: 120000 }).catch(() => {});
      await t.wait(1500);
      const state = await t.eval(() => {
        const p = window.__client.game.player;
        return { x: p.pos.x, y: p.pos.y, z: p.pos.z, hp: p.vitals ? p.vitals.hp : -1, fps: Math.round(window.__client.fps) };
      });
      // A marker is a place to stand: the player must still be there, at that height, after two seconds of simulation.
      if (Math.abs(state.y - s.y) > 0.6 || Math.hypot(state.x - s.x, state.z - s.z) > 1.5) {
        problems.push(`${s.name}: player moved from ${s.x.toFixed(1)},${s.y},${s.z.toFixed(1)} to ${state.x.toFixed(1)},${state.y.toFixed(1)},${state.z.toFixed(1)}`);
      }
      console.log(s.name, JSON.stringify(state), await t.shot(`structures-${s.name}`));
    }

    // With the starting land loaded again, the marked blocks must be in the simulated world.
    await t.eval((s) => window.__dbg.teleport(s.x, s.y, s.z), spots.spots[0]);
    await t.page.waitForFunction(() => window.__client.terrain.isReady() && window.__client.terrain.stats().pending === 0, null, { timeout: 180000 }).catch(() => {});
    await t.step(30);
    const blocks = await t.eval((checks) => {
      const world = window.__client.game.world;
      return checks.map((m) => ({ type: m.type, key: m.key || '', id: world.getBlock(Math.floor(m.x), m.y - 1, Math.floor(m.z)), above: world.getBlock(Math.floor(m.x), m.y, Math.floor(m.z)) }));
    }, spots.checks);
    const EXPECT = { waystone: 137, questboard: 139, bed: 136, chest: 142, boss: 155 };
    let loaded = 0;
    for (const b of blocks) {
      if (b.id === 255) continue; // not loaded around the player
      loaded++;
      if (EXPECT[b.type] !== undefined && b.id !== EXPECT[b.type]) problems.push(`${b.type}:${b.key} marker stands on block ${b.id}`);
      if (b.above !== 0) problems.push(`${b.type}:${b.key} marker is blocked by block ${b.above}`);
    }
    if (loaded < 10) problems.push(`only ${loaded} marked blocks were loaded`);
    console.log(`checked ${loaded} marked blocks of ${blocks.length}`);

    const errors = await t.allErrors();
    if (errors.length) problems.push(`page errors: ${errors.join(' | ').slice(0, 1500)}`);
  } catch (e) {
    problems.push(`exception: ${e.message} ${(await t.allErrors()).join(' | ').slice(0, 800)}`);
  }
  await t.close();
  if (problems.length) {
    console.log(`FAIL\n${problems.join('\n')}`);
    process.exit(1);
  }
  console.log('PASS structures');
})();
