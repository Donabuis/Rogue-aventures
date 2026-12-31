/**
 * The modules working together with nothing faked: the opening of the story from the first word with the elder to a
 * freed land, across every hand-over between townsfolk, places, wardens, quests, pets, building and items.
 */
import { describe, expect, it } from 'vitest';
import { type Entity, quarryOf } from '../../src/core/entity';
import type { Focus } from '../../src/core/event-types';
import type { GameEvents } from '../../src/core/events';
import { Game } from '../../src/core/game';
import { classes } from '../../src/content';
import { B, blockDef } from '../../src/content/blocks';
import { PLACE_SPAWN_PREFIX } from '../../src/sim/creatures/types';
import { SPAWN_TUNING } from '../../src/sim/creatures/spawner';
import { getStat } from '../../src/sim/stats/stats';
import { landPlaces } from '../../src/sim/world/structures';
import type { Poi, PoiMarker } from '../../src/sim/world/types';

const SEED = 1337;

function begin(): { game: Game; player: Entity; land: ReturnType<typeof landPlaces>; town: Poi } {
  const game = new Game({ seed: SEED });
  game.world.ensureArea(0, 0, 48);
  game.flags.ambientSpawnsOff = 1;
  game.time.dayTime = 0.4;
  const player = game.spawnPlayer({ name: 'Tester', classKey: 'vanguard' });
  const land = landPlaces(game.world.generator, game.world.generator.zoneAt(0, 0));
  game.run(60);
  return { game, player, land, town: land.settlement as Poi };
}

const markers = (game: Game, poi: Poi, type: string, key?: string): PoiMarker[] =>
  (game.world.generator.poiDetail(poi.id)?.markers ?? []).filter((m) => m.type === type && (key === undefined || m.key === key));
const first = (game: Game, poi: Poi, type: string, key?: string): PoiMarker => {
  const m = markers(game, poi, type, key)[0];
  if (!m) throw new Error(`${poi.id} has no ${type} ${key ?? ''}`);
  return m;
};

function goTo(game: Game, player: Entity, x: number, y: number, z: number): void {
  game.world.ensureArea(x, z, 48);
  const at = game.physics.findStandable(x, z, y + 3) ?? { x, y, z };
  game.physics.teleport(player, at);
  game.run(2);
}

/** Press interact on the functional block under a marker, as the focus system would. */
function use(game: Game, player: Entity, m: PoiMarker): void {
  const [x, y, z] = [Math.floor(m.x), m.y - 1, Math.floor(m.z)];
  const id = game.world.getBlock(x, y, z);
  const kind = blockDef(id).interact;
  if (!kind) throw new Error(`${blockDef(id).name} at ${x},${y},${z} has no use`);
  const focus: Focus = { type: 'block', kind, prompt: '', block: { x, y, z, id } };
  game.events.emit('interact', { player, focus });
}

function listen<K extends keyof GameEvents>(game: Game, name: K): Array<GameEvents[K]> {
  const seen: Array<GameEvents[K]> = [];
  game.events.on(name, (e) => seen.push(e));
  return seen;
}

function clear(game: Game, player: Entity, poi: Poi): void {
  // High above the place: near enough to wake it, out of reach of what lives there.
  game.world.ensureArea(poi.x, poi.z, 56);
  game.physics.teleport(player, { x: poi.x, y: poi.y + 45, z: poi.z });
  player.vitals!.hp = getStat(player, 'maxHp');
  game.run(40);
  const natives = game.entities.ofKind('creature').filter((e) => e.creature?.spawnId?.startsWith(`${PLACE_SPAWN_PREFIX}${poi.id}#`));
  expect(natives.length, poi.name).toBeGreaterThan(0);
  for (const e of natives) game.combat.kill(e, player);
  game.run(2);
  player.vitals!.hp = getStat(player, 'maxHp');
}

const step = (game: Game, player: Entity): string => game.quests.active(player).find((q) => q.kind === 'main')?.key ?? 'none';

describe('the opening of the story, with every module in place', () => {
  it('leads from the elder to a freed land, and all of it survives saving', () => {
    const { game, player, land, town } = begin();
    const pc = player.player!;
    const opened = listen(game, 'ui:open');

    // The elder.
    expect(step(game, player)).toBe('main:elder');
    const elder = game.entities.ofKind('npc').find((e) => e.npc?.role === 'questgiver') as Entity;
    expect(elder.npc?.poiId).toBe(town.id);
    goTo(game, player, elder.pos.x + 1.5, elder.pos.y, elder.pos.z);
    expect(game.npcs.talk(player, elder)).toBe(true);
    expect(step(game, player)).toBe('main:pack');
    expect(game.quests.tracked(player)?.key).toBe('main:pack');
    const topics = game.npcs.conversation()!.options.map((o) => o.id);
    expect(topics).toEqual(expect.arrayContaining(['quest:offers', 'warden:land', 'quest:skip', 'farewell']));
    expect(game.npcs.choose('quest:offers')).toBe(true);
    expect(opened.at(-1)).toMatchObject({ panel: 'quest-offers', data: { poiId: town.id, source: 'giver' } });
    expect(game.npcs.conversation()).toBeNull();

    // Pack, wilds, skill, craft.
    const slotOf = (key: string): number => player.inventory!.slots.findIndex((s) => s?.key === key);
    expect(game.items.equip(player, slotOf('worn_ring'))).toBe(true);
    expect(game.items.use(player, slotOf('hearth_loaf'))).toBe(true);
    expect(step(game, player)).toBe('main:wilds');
    const camp = land.minor.find((p) => p.type === 'camp') as Poi;
    goTo(game, player, camp.x + 30, camp.y, camp.z);
    for (let i = 0; i < 3; i++) {
      const e = game.spawner.spawnCreature('hedgeprowler', { x: player.pos.x + 3, y: player.pos.y + 1, z: player.pos.z + i }, { level: 1 }) as Entity;
      game.combat.kill(e, player);
    }
    expect(step(game, player)).toBe('main:skill');
    if (pc.level < 2) game.progression.addXp(player, game.progression.xpToNext(1));
    const node = classes.get('vanguard').skillTree.find((n) => game.progression.canUnlockSkill(player, n.key));
    expect(node && game.progression.unlockSkill(player, node.key)).toBe(true);
    expect(step(game, player)).toBe('main:craft');
    game.items.giveKey(player, 'oak_log', 4);
    game.items.giveKey(player, 'planks_oak', 1);
    game.items.giveKey(player, 'stick', 1);
    const bench = first(game, town, 'station', 'workbench');
    goTo(game, player, bench.x + 1, bench.y, bench.z + 1);
    expect(game.items.craft(player, 'sign')).toBe(true);

    // The waystone of the town.
    expect(step(game, player)).toBe('main:waystone');
    const stone = first(game, town, 'waystone');
    goTo(game, player, stone.x + 2, stone.y, stone.z + 2);
    use(game, player, stone);
    expect(game.places.isAttuned(player, town.id)).toBe(true);
    expect(opened.at(-1)?.panel).toBe('travel');

    // The camp, and back to the elder for the glider.
    expect(step(game, player)).toBe('main:camp');
    const target = game.quests.active(player).find((q) => q.kind === 'main')?.objectives[0]?.target?.poiId;
    clear(game, player, land.all.find((p) => p.id === target) as Poi);
    expect(game.flags[`cleared:${target}`]).toBe(1);
    const report = game.quests.active(player).find((q) => q.key === 'main:camp');
    expect(report?.ready).toBe(true);
    expect(pc.unlocks.glider ?? 0).toBe(0);
    goTo(game, player, stone.x + 2, stone.y, stone.z + 2);
    game.run(90);
    const again = game.npcs.find(elder.npc!.npcId) as Entity;
    goTo(game, player, again.pos.x + 1.5, again.pos.y, again.pos.z);
    game.npcs.talk(player, again);
    expect(game.npcs.conversation()!.options[0]?.id).toBe('quest:handin:main:camp');
    expect(game.npcs.choose('quest:handin:main:camp')).toBe(true);
    expect(pc.unlocks.glider).toBe(1);
    expect(game.npcs.reputation(player, town.id)).toBeGreaterThan(0);

    // A dungeon wakes the altar.
    expect(step(game, player)).toBe('main:dungeon');
    const zoneId = town.zoneId;
    expect(game.wardens.altarState(zoneId)).toBe('dormant');
    const dungeon = land.dungeons[0] as Poi;
    clear(game, player, dungeon);
    expect(game.flags[`cleared:${dungeon.id}`]).toBe(1);
    expect(game.wardens.altarState(zoneId)).toBe('awake');
    expect(step(game, player)).toBe('main:warden');

    // The Warden.
    const lair = land.lair as Poi;
    const altar = first(game, lair, 'boss');
    goTo(game, player, altar.x + 2.5, altar.y, altar.z);
    use(game, player, altar);
    expect(opened.at(-1)).toMatchObject({ panel: 'warden-summon', data: { zoneId } });
    expect(game.wardens.summon(zoneId)).toBe(true);
    game.run(240);
    // It carries no creature AI, and still everyone who asks can tell whom it is after.
    expect(quarryOf(game.wardens.activeWarden(zoneId) as Entity)).toBe(player.id);
    const before = game.npcs.reputation(player, town.id);
    game.combat.kill(game.wardens.activeWarden(zoneId) as Entity, player);
    game.run(2);
    expect(game.wardens.isLiberated(zoneId)).toBe(true);
    expect(game.flags[`liberated:${zoneId}`]).toBe(1);
    expect(game.npcs.reputation(player, town.id)).toBeGreaterThan(before);
    expect(pc.unlocks.doubleJump).toBe(1);
    const boon = game.wardens.pendingBoon()?.options[0] as string;
    expect(game.wardens.chooseBoon(boon)).toBe(true);
    expect(pc.boons).toContain(boon);
    expect(step(game, player)).toBe('main:horizon');

    // Everything again after a reload.
    game.run(10);
    const next = new Game({ seed: SEED });
    next.load(JSON.parse(JSON.stringify(game.save())));
    next.world.ensureArea(player.pos.x, player.pos.z, 48);
    next.run(10);
    const p2 = next.player as Entity;
    expect(step(next, p2)).toBe('main:horizon');
    expect(next.quests.chronicle(p2)).toEqual(game.quests.chronicle(player));
    expect(next.npcs.reputation(p2, town.id)).toBe(game.npcs.reputation(player, town.id));
    expect(next.places.isAttuned(p2, town.id)).toBe(true);
    expect(next.places.isCleared(dungeon.id)).toBe(true);
    expect(next.wardens.isLiberated(zoneId)).toBe(true);
    expect(next.wardens.pendingBoon()).toBeNull();
    const beacons = (g: Game): number => {
      let n = 0;
      for (let y = -6; y <= 8; y++) for (let x = -24; x <= 24; x++) for (let z = -24; z <= 24; z++) if (g.world.getBlock(Math.floor(altar.x) + x, altar.y + y, Math.floor(altar.z) + z) === B.BEACON) n++;
      return n;
    };
    expect(beacons(next)).toBe(1);
  });
});

describe('small hand-overs', () => {
  it('gives the prompt to the functional block under the crosshair, unless somebody stands before it', () => {
    const { game, player, town } = begin();
    const stone = first(game, town, 'waystone');
    const target = { x: Math.floor(stone.x) + 0.5, y: stone.y - 0.5, z: Math.floor(stone.z) + 0.5 };
    const spot = [[2, 2], [-2, 2], [2, -2], [-2, -2], [3, 0], [-3, 0], [0, 3], [0, -3]]
      .map(([x, z]) => game.physics.findStandable(target.x + (x as number), target.z + (z as number), stone.y + 2))
      .find((s) => s && Math.abs(s.y - stone.y) < 1.1 && game.world.raycast({ x: s.x, y: s.y + 1.6, z: s.z }, aim(s, target), 6, 'any')?.id === game.world.getBlock(Math.floor(stone.x), stone.y - 1, Math.floor(stone.z)));
    if (!spot) throw new Error('no place to look at the stone from');
    function aim(s: { x: number; y: number; z: number }, t: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
      const d = { x: t.x - s.x, y: t.y - s.y - 1.6, z: t.z - s.z };
      const n = Math.hypot(d.x, d.y, d.z);
      return { x: d.x / n, y: d.y / n, z: d.z / n };
    }
    for (const e of game.entities.ofKind('npc')) game.entities.remove(e);
    game.entities.endTick();
    game.physics.teleport(player, spot);
    const dir = aim(spot, target);
    game.input.aimOrigin = { x: spot.x, y: spot.y + 1.6, z: spot.z };
    game.input.aimDir = dir;
    const focus = game.getSystem('focus')!;
    const person = (x: number, z: number): Entity =>
      game.entities.create('npc', 'villager', { x, y: spot.y, z }, { interact: { kind: 'talk', prompt: 'Talk', range: 5 }, body: { ...player.body! } });

    focus.update(0);
    expect(game.focus?.kind).toBe('waystone');
    // Half a turn's width beside the stone: close to the line of sight, but not on it.
    const beside = person(spot.x + dir.x * 1.6 - dir.z * 1.6, spot.z + dir.z * 1.6 + dir.x * 1.6);
    focus.update(0);
    expect(game.focus?.kind).toBe('waystone');
    game.entities.remove(beside);
    person(spot.x + dir.x * 1.2, spot.z + dir.z * 1.2);
    focus.update(0);
    expect(game.focus?.kind).toBe('talk');
  });

  it('leaves the creatures of a place to the place, however far the player goes', () => {
    const { game, player } = begin();
    const spawn = (spawnId?: string): Entity =>
      game.spawner.spawnCreature('hedgeprowler', { x: player.pos.x + 30, y: player.pos.y + 3, z: player.pos.z }, { level: 1, spawnId }) as Entity;
    const wild = spawn();
    const camper = spawn(`${PLACE_SPAWN_PREFIX}poi:camp:test#0.0`);
    for (const e of [wild, camper]) e.pos.x = player.pos.x + SPAWN_TUNING.despawnRange + 5;
    game.getSystem('spawner')!.update(2);
    expect(wild.removed).toBe(true);
    expect(camper.removed).toBe(false);
  });

  it('recalls to the claimed hearth even after resting elsewhere, and an inn restores tired companions', () => {
    const { game, player, town } = begin();
    const at = { x: Math.floor(player.pos.x) + 1, y: Math.floor(player.pos.y), z: Math.floor(player.pos.z) + 1 };
    game.world.setBlock(at.x, at.y, at.z, B.HEARTHSTONE);
    game.events.emit('interact', { player, focus: { type: 'block', kind: blockDef(B.HEARTHSTONE).interact as string, prompt: '', block: { ...at, id: B.HEARTHSTONE } } });
    const home = game.building.home(player)!;
    expect(home).not.toBeNull();

    const wild = game.spawner.spawnCreature('cloudfleece', { x: player.pos.x - 2, y: player.pos.y + 0.5, z: player.pos.z }, { level: 1 }) as Entity;
    game.items.giveKey(player, 'grain', 12);
    for (let i = 0; i < 12 && wild.creature!.ownerId === null; i++) {
      game.events.emit('interact', { player, focus: { type: 'entity', kind: 'pet', prompt: '', entityId: wild.id } });
      game.run(125);
    }
    const record = game.pets.pets(player)[0]!;
    game.combat.kill(wild, null);
    game.run(2);
    expect(record.recover).toBeGreaterThan(0);

    const cook = game.npcs.idsAt(town.id, 'cook')[0] as string;
    const keeper = game.npcs.find(cook) as Entity;
    player.inventory!.gold = 1000;
    goTo(game, player, keeper.pos.x + 1, keeper.pos.y, keeper.pos.z + 1);
    expect(game.npcs.restBlocker(player, cook)).toBeNull();
    expect(game.npcs.rest(player, cook)).toBe(true);
    expect(record.recover).toBe(0);
    expect(player.player!.respawn).not.toMatchObject({ x: home.x, z: home.z });

    game.items.giveKey(player, 'recall_scroll', 1);
    expect(game.items.use(player, player.inventory!.slots.findIndex((s) => s?.key === 'recall_scroll'))).toBe(true);
    game.run(60 * 5);
    expect(Math.hypot(player.pos.x - home.x, player.pos.z - home.z)).toBeLessThan(1.5);
  });
});
