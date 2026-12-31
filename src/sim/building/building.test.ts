import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from '../../core/game';
import { B, blockDef } from '../../content/blocks';
import { record, spawnDummy } from '../combat/test-rig';
import { recomputeStats, setStatMods } from '../stats/stats';
import { landPlaces, structuresOf } from '../world/structures';
import { planBreak } from './rules';
import { FLOOR, type Site, createSite, dig, lookAt, tap } from './test-rig';
import { CHEST_SLOTS } from './types';

let site: Site;
beforeEach(() => {
  site = createSite();
});

/** Put a block two cells north of the player at eye-friendly height, look at it, and return its position. */
function setUp(id: number, dy = 0): { x: number; y: number; z: number } {
  const at = { x: site.x, y: FLOOR + dy, z: site.z - 2 };
  site.game.world.setBlock(at.x, at.y, at.z, id, { transient: true });
  lookAt(site.game, site.p, at.x + 0.5, at.y + 0.5, at.z + 0.5);
  return at;
}
const useBlock = (x: number, y: number, z: number): void => {
  const id = site.game.world.getBlock(x, y, z);
  site.game.events.emit('interact', { player: site.p, focus: { type: 'block', kind: blockDef(id).interact as string, prompt: '', block: { x, y, z, id } } });
};
const drops = () => site.game.entities.all().filter((e) => e.kind === 'drop' && !e.removed);

describe('break times', () => {
  it('follow hardness, the right tool and gather speed', () => {
    const { game, p } = site;
    expect(game.building.breakSeconds(p, B.STONE)).toBeCloseTo(2.4);
    expect(game.building.breakSeconds(p, B.DIRT)).toBeCloseTo(0.7);
    game.items.giveKey(p, 'iron_pickaxe');
    const speed = game.items.toolPower(p, 'pick').speed;
    expect(speed).toBeGreaterThan(1);
    expect(game.building.breakSeconds(p, B.STONE)).toBeCloseTo(2.4 / speed);
    expect(game.building.breakSeconds(p, B.DIRT)).toBeCloseTo(0.7);
    setStatMods(p, 'test', [{ stat: 'gatherSpeed', add: 1 }]);
    recomputeStats(p);
    expect(game.building.breakSeconds(p, B.STONE)).toBeCloseTo(2.4 / speed / 2);
    expect(game.building.breakSeconds(p, B.BEDROCK)).toBe(Infinity);
    expect(game.building.breakSeconds(p, B.WATER)).toBe(Infinity);
  });

  it('gate blocks by tool tier: soft ones crumble without a drop, hard ones refuse', () => {
    const bare = { tier: 0, speed: 1 };
    expect(planBreak(blockDef(B.BASALT), bare, 1)).toEqual({ seconds: 3, drops: false, gated: true });
    expect(planBreak(blockDef(B.IRON_ORE), { tier: 0, speed: 2.2 }, 1).seconds).toBe(Infinity);
    expect(planBreak(blockDef(B.IRON_ORE), { tier: 1, speed: 3 }, 1)).toMatchObject({ drops: true, gated: false });
  });

  it('match the time a held button really takes', () => {
    const { game, p } = site;
    game.building.setBuildMode(p, true);
    const at = setUp(B.DIRT);
    const seconds = dig(game, at.x, at.y, at.z);
    expect(seconds).toBeGreaterThan(0.68);
    expect(seconds).toBeLessThan(0.74);
  });
});

describe('breaking', () => {
  it('gives the drop, counts it and announces it', () => {
    const { game, p } = site;
    const broke = record(game, 'build:broke');
    const vfx = record(game, 'vfx');
    const sfx = record(game, 'sfx');
    game.building.setBuildMode(p, true);
    const at = setUp(B.GRASS);
    dig(game, at.x, at.y, at.z);
    expect(game.world.getBlock(at.x, at.y, at.z)).toBe(B.AIR);
    expect(game.items.count(p, 'dirt')).toBe(1);
    expect(broke).toEqual([{ player: p, ...at, blockId: B.GRASS }]);
    expect(p.player?.counters.blocksRemoved).toBe(1);
    expect(vfx.some((v) => v.name === 'block_break' && v.blockId === B.GRASS)).toBe(true);
    expect(sfx.filter((s) => s.name === 'block_hit').length).toBeGreaterThanOrEqual(3);
  });

  it('starts over when the target changes or the button is released', () => {
    const { game, p } = site;
    game.building.setBuildMode(p, true);
    const at = setUp(B.STONE);
    game.input.held.attack = true;
    game.run(60);
    expect(game.building.breaking(p)?.progress).toBeCloseTo(1 / 2.4, 1);
    setUp(B.STONE, 1);
    game.run(2);
    expect(game.building.breaking(p)).toMatchObject({ y: at.y + 1 });
    expect(game.building.breaking(p)?.progress).toBeLessThan(0.05);
    game.input.held.attack = false;
    game.tick();
    expect(game.building.breaking(p)).toBeNull();
  });

  it('stops when a window opens, build mode ends or the player dies', () => {
    const { game, p } = site;
    setUp(B.STONE);
    const start = (): void => {
      game.building.setBuildMode(p, true);
      game.input.held.attack = true;
      game.run(20);
      expect(game.building.breaking(p)).not.toBeNull();
    };
    start();
    game.input.blocked = true;
    game.tick();
    expect(game.building.breaking(p)).toBeNull();
    game.input.blocked = false;
    start();
    game.building.setBuildMode(p, false);
    expect(game.building.breaking(p)).toBeNull();
    start();
    game.combat.dealDamage(null, p, { amount: 1e6, type: 'physical' });
    game.tick();
    expect(game.building.breaking(p)).toBeNull();
    expect(game.building.isBuildMode(p)).toBe(false);
  });

  it('works outside build mode with the remove action, and only with that', () => {
    const { game } = site;
    const at = setUp(B.DIRT);
    game.input.held.attack = true;
    game.run(80);
    game.input.held.attack = false;
    expect(game.world.getBlock(at.x, at.y, at.z)).toBe(B.DIRT);
    game.input.held.remove = true;
    game.run(50);
    expect(game.world.getBlock(at.x, at.y, at.z)).toBe(B.AIR);
  });

  it('leaves the drop on the ground when the pack is full', () => {
    const { game, p } = site;
    for (let i = 0; i < 40; i++) p.inventory!.slots[i] = { key: 'planks_oak', count: 99 };
    game.building.setBuildMode(p, true);
    const at = setUp(B.DIRT);
    dig(game, at.x, at.y, at.z);
    expect(game.items.count(p, 'dirt')).toBe(0);
    expect(drops().map((e) => e.drop?.stack)).toEqual([{ key: 'dirt', count: 1 }]);
  });

  it('refuses ore that is too hard and explains it once', () => {
    const { game, p } = site;
    const toasts = record(game, 'ui:toast');
    game.building.setBuildMode(p, true);
    const at = setUp(B.IRON_ORE);
    expect(dig(game, at.x, at.y, at.z, 3)).toBe(Infinity);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]!.text).toContain('Pickaxe');
    game.items.giveKey(p, 'iron_pickaxe');
    expect(dig(game, at.x, at.y, at.z)).toBeLessThan(2);
    expect(game.items.count(p, 'iron_ore')).toBe(1);
  });

  it('takes plants above along and opens crates through the items module', () => {
    const { game, p } = site;
    game.building.setBuildMode(p, true);
    const at = setUp(B.DIRT);
    game.world.setBlock(at.x, at.y + 1, at.z, B.FLOWER_RED);
    dig(game, at.x, at.y, at.z);
    expect(game.world.getBlock(at.x, at.y + 1, at.z)).toBe(B.AIR);
    expect(game.items.count(p, 'flower_red')).toBe(1);
    const crates = record(game, 'item:crateBroken');
    setUp(B.CRATE);
    dig(game, at.x, at.y, at.z);
    expect(crates).toHaveLength(1);
  });

  it('needs the block within reach of the character, not of the camera', () => {
    const { game, p, x, z } = site;
    game.building.setBuildMode(p, true);
    game.world.setBlock(x, FLOOR + 1, z - 8, B.DIRT);
    lookAt(game, p, x + 0.5, FLOOR + 1.6, z - 7.5);
    game.tick();
    expect(game.building.target(p)).toBeNull();
    // A block between the camera and the character is not picked either.
    game.world.setBlock(x, FLOOR + 1, z + 2, B.DIRT);
    game.tick();
    expect(game.building.target(p)).toBeNull();
    game.world.setBlock(x, FLOOR + 1, z - 4, B.DIRT);
    game.tick();
    expect(game.building.target(p)).toMatchObject({ x, z: z - 4, nz: 1 });
  });
});

describe('placing', () => {
  it('puts the selected block on the targeted face and uses it up', () => {
    const { game, p, x, z } = site;
    const placed = record(game, 'build:placed');
    game.items.giveKey(p, 'planks_oak', 2);
    game.building.setBuildMode(p, true);
    lookAt(game, p, x + 0.5, FLOOR, z - 1.5);
    game.tick();
    expect(game.building.placement(p)).toMatchObject({ x, y: FLOOR, z: z - 2, blockId: B.PLANKS_OAK, reason: null });
    tap(game, 'special');
    expect(game.world.getBlock(x, FLOOR, z - 2)).toBe(B.PLANKS_OAK);
    expect(game.items.count(p, 'planks_oak')).toBe(1);
    expect(placed).toHaveLength(1);
    expect(p.player?.counters.blocksPlaced).toBe(1);
    game.tick();
    tap(game, 'place');
    expect(game.items.count(p, 'planks_oak')).toBe(0);
    tap(game, 'special');
    expect(placed).toHaveLength(2);
  });

  it('replaces plants, but not blocks, and never builds into a body', () => {
    const { game, p, x, z } = site;
    game.items.giveKey(p, 'planks_oak', 9);
    game.building.setBuildMode(p, true);
    const at = setUp(B.TALL_GRASS);
    tap(game, 'special');
    expect(game.world.getBlock(at.x, at.y, at.z)).toBe(B.PLANKS_OAK);
    // The floor under the player's own feet.
    lookAt(game, p, x + 0.5, FLOOR, z + 0.45);
    game.tick();
    expect(game.building.placement(p)?.reason).toMatch(/standing/);
    tap(game, 'special');
    expect(game.world.getBlock(x, FLOOR, z)).toBe(B.AIR);
    spawnDummy(game, x + 2.5, z + 0.5).pos.y = FLOOR;
    game.tick();
    lookAt(game, p, x + 2.5, FLOOR, z + 0.5);
    game.tick();
    expect(game.building.placement(p)?.reason).toMatch(/in the way/);
    // A torch has no body to get in the way of.
    game.items.giveKey(p, 'torch', 1);
    game.building.select(p, 'torch');
    game.tick();
    expect(game.building.placement(p)?.reason).toBeNull();
  });

  it('keeps building while the button is held, but not with another block', () => {
    const { game, p, x, z } = site;
    game.items.giveKey(p, 'planks_oak', 2);
    game.items.giveKey(p, 'cobblestone', 5);
    game.building.setBuildMode(p, true);
    lookAt(game, p, x + 0.5, FLOOR + 0.2, z - 3.5);
    game.input.pressed.special = true;
    game.input.held.special = true;
    game.run(90);
    expect(game.items.count(p, 'planks_oak')).toBe(0);
    expect(game.items.count(p, 'cobblestone')).toBe(5);
    expect(game.building.selected(p)).toBe('cobblestone');
  });

  it('asks for ground under plants', () => {
    const { game, p, x, z } = site;
    game.items.giveKey(p, 'flower_red', 1);
    game.building.setBuildMode(p, true);
    game.world.setBlock(x, FLOOR + 1, z - 3, B.STONE);
    lookAt(game, p, x + 0.5, FLOOR + 1.5, z - 2.5);
    game.tick();
    expect(game.building.placement(p)?.reason).toMatch(/ground/);
  });

  it('cycles through what is carried and remembers the choice', () => {
    const { game, p } = site;
    expect(game.building.selected(p)).toBeNull();
    expect(game.building.cycle(p, 1)).toBeNull();
    for (const key of ['planks_oak', 'torch', 'cobblestone']) game.items.giveKey(p, key, 3);
    game.items.giveKey(p, 'health_potion', 1);
    expect(game.building.carriedBlocks(p).map((c) => [c.key, c.count])).toEqual([['planks_oak', 3], ['torch', 3], ['cobblestone', 3]]);
    expect(game.building.selected(p)).toBe('planks_oak');
    expect(game.building.cycle(p, 1)).toBe('torch');
    expect(game.building.cycle(p, 2)).toBe('planks_oak');
    expect(game.building.cycle(p, -1)).toBe('cobblestone');
    expect(game.building.select(p, 'marble')).toBe(false);
    game.items.take(p, 'planks_oak', 3);
    expect(game.building.selected(p)).toBe('cobblestone');
  });
});

describe('build mode', () => {
  it('is toggled by its button and keeps combat out of the attack button', () => {
    const { game, p } = site;
    const modes = record(game, 'build:mode');
    const attacks = record(game, 'combat:abilityStarted');
    tap(game, 'build');
    expect(p.player?.flags.buildMode).toBe(1);
    game.input.held.attack = true;
    tap(game, 'attack');
    game.run(20);
    expect(attacks).toHaveLength(0);
    game.input.held.attack = false;
    tap(game, 'build');
    expect(p.player?.flags.buildMode).toBe(0);
    expect(modes.map((m) => m.on)).toEqual([true, false]);
    tap(game, 'attack');
    game.run(20);
    expect(attacks.length).toBeGreaterThan(0);
  });
});

describe('protection', () => {
  it('covers settlements, lairs and dungeon volumes, and leaves the wild alone', () => {
    const { game, p, x, z } = site;
    const gen = game.world.generator;
    const can = (bx: number, by: number, bz: number): string | null => game.building.editBlocker(p, bx, by, bz);
    const land = landPlaces(gen, gen.zoneAt(0, 0));
    const town = land.settlement!;
    game.world.ensureArea(town.x, town.z, 12);
    expect(can(town.x + 11, town.y, town.z)).toContain(town.name);
    const edge = town.radius + 1;
    game.world.ensureArea(town.x + edge, town.z, 1);
    expect(can(town.x + edge, town.y, town.z)).toContain(town.name);
    const lair = land.lair!;
    game.world.ensureArea(lair.x + 10, lair.z, 1);
    expect(can(lair.x + 10, lair.y + 30, lair.z)).not.toBeNull();

    const dungeon = land.dungeons[0]!;
    const field = structuresOf(gen);
    const rooms = field.blueprint(field.find(dungeon.id)!).dungeon!.rooms;
    for (const r of rooms) {
      game.world.ensureArea(r.x, r.z, 1);
      expect(can(r.x, r.floor, r.z)).toContain(dungeon.name);
      expect(can(r.x, r.floor + 2, r.z)).toContain(dungeon.name);
    }
    const lowest = Math.min(...rooms.map((r) => r.floor));
    expect(can(rooms[0]!.x, lowest - 6, rooms[0]!.z)).toBeNull();

    for (const y of [40, 60, FLOOR - 1]) expect(can(x, y, z)).toBeNull();
  });

  it('covers bedrock and world fixtures everywhere, for breaking and placing', () => {
    const { game, p, x, z } = site;
    expect(game.building.editBlocker(p, x, -1, z)).not.toBeNull();
    for (const id of [B.WAYSTONE, B.QUEST_BOARD, B.SHRINE, B.BOSS_ALTAR, B.BEACON, B.BEACON_UNLIT, B.RUNE_STONE, B.SEALED_DOOR, B.TREASURE_CHEST, B.BEDROCK]) {
      const at = setUp(id);
      expect(game.building.editBlocker(p, at.x, at.y, at.z), blockDef(id).name).not.toBeNull();
    }
    game.world.setBlock(x, FLOOR, z - 2, B.WATER);
    expect(game.building.editBlocker(p, x, FLOOR, z - 2)).toBeNull();
    const toasts = record(game, 'ui:toast');
    game.building.setBuildMode(p, true);
    const at = setUp(B.SHRINE);
    expect(dig(game, at.x, at.y, at.z, 3)).toBe(Infinity);
    expect(toasts).toHaveLength(1);
  });
});

describe('chests', () => {
  it('store stacks, give them back and spill when broken', () => {
    const { game, p } = site;
    const opened = record(game, 'ui:open');
    const at = setUp(B.CHEST);
    useBlock(at.x, at.y, at.z);
    expect(opened).toEqual([{ panel: 'chest', data: at }]);
    game.items.giveKey(p, 'planks_oak', 30);
    game.items.give(p, game.items.createGear('copper_sword', 4, 'rare', 11));
    const chest = game.building.container(at.x, at.y, at.z)!;
    expect(chest).toHaveLength(CHEST_SLOTS);
    const move = (from: ['chest' | 'pack', number], to?: ['chest' | 'pack', number]): boolean =>
      game.building.moveStored(p, at.x, at.y, at.z, { side: from[0], index: from[1] }, to ? { side: to[0], index: to[1] } : null);
    expect(move(['pack', 0], ['chest', 5])).toBe(true);
    expect(chest[5]).toEqual({ key: 'planks_oak', count: 30 });
    expect(move(['pack', 1])).toBe(true);
    expect(chest[0]?.gear?.seed).toBe(11);
    expect(move(['pack', 1])).toBe(false);
    // Merging tops the stack up and leaves the rest; different items swap.
    game.items.giveKey(p, 'planks_oak', 90);
    expect(move(['pack', 0], ['chest', 5])).toBe(true);
    expect([chest[5]?.count, p.inventory!.slots[0]?.count]).toEqual([99, 21]);
    expect(move(['chest', 0], ['pack', 0])).toBe(true);
    expect(chest[0]).toEqual({ key: 'planks_oak', count: 21 });
    expect(p.inventory!.slots[0]?.gear?.seed).toBe(11);
    expect(move(['chest', 5])).toBe(true);
    expect(game.items.count(p, 'planks_oak')).toBe(99);

    const pickups = game.items.count(p, 'chest');
    game.building.setBuildMode(p, true);
    dig(game, at.x, at.y, at.z);
    expect(game.items.count(p, 'chest') - pickups).toBe(1);
    expect(game.items.count(p, 'planks_oak') + drops().reduce((n, e) => n + (e.drop?.stack.count ?? 0), 0)).toBe(120);
    expect(game.building.container(at.x, at.y, at.z)).toBeNull();
  });

  it('let go of quick slots and need the player close by', () => {
    const { game, p } = site;
    const at = setUp(B.CHEST);
    game.items.giveKey(p, 'health_potion', 3);
    expect(p.inventory!.quick[0]).toBe(0);
    expect(game.building.moveStored(p, at.x, at.y, at.z, { side: 'pack', index: 0 }, null)).toBe(true);
    expect(p.inventory!.quick[0]).toBeNull();
    p.pos.z += 9;
    expect(game.building.moveStored(p, at.x, at.y, at.z, { side: 'chest', index: 0 }, null)).toBe(false);
  });
});

describe('blocks with a use', () => {
  it('beds set the respawn point and skip the night only when it is safe', () => {
    const { game, p, x, z } = site;
    const slept = record(game, 'build:slept');
    const at = setUp(B.BED);
    game.time.dayTime = 0.5;
    p.player!.respawn = null;
    useBlock(at.x, at.y, at.z);
    expect(p.player!.respawn).toEqual(p.pos);
    expect(game.building.sleeping(p)).toBeNull();
    game.time.dayTime = 0.9;
    const wolf = spawnDummy(game, x + 6.5, z + 0.5);
    game.tick();
    useBlock(at.x, at.y, at.z);
    expect(game.building.sleeping(p)).toBeNull();
    game.entities.remove(wolf);
    game.tick();
    p.vitals!.hp = 5;
    const day = game.time.day;
    useBlock(at.x, at.y, at.z);
    game.input.moveZ = 1;
    const from = { ...p.pos };
    game.run(100);
    expect(game.building.sleeping(p)).toBeGreaterThan(0.5);
    expect(p.pos.z).toBeCloseTo(from.z, 1);
    expect(slept).toHaveLength(1);
    expect(game.time.day).toBe(day + 1);
    expect(game.time.dayTime).toBeCloseTo(0.25, 2);
    expect(p.vitals!.hp).toBeGreaterThan(50);
    game.run(100);
    expect(game.building.sleeping(p)).toBeNull();
  });

  it('wakes a sleeper who is hurt before the night has passed', () => {
    const { game, p } = site;
    const slept = record(game, 'build:slept');
    const at = setUp(B.BED);
    game.time.dayTime = 0.9;
    useBlock(at.x, at.y, at.z);
    game.run(20);
    game.combat.dealDamage(null, p, { amount: 3, type: 'physical' });
    game.run(120);
    expect(slept).toHaveLength(0);
    expect(game.building.sleeping(p)).toBeNull();
  });

  it('doors open and close as a pair and never onto somebody', () => {
    const { game, p, x, z } = site;
    const at = setUp(B.DOOR_CLOSED);
    game.world.setBlock(at.x, at.y + 1, at.z, B.DOOR_CLOSED);
    const both = (): number[] => [game.world.getBlock(at.x, at.y, at.z), game.world.getBlock(at.x, at.y + 1, at.z)];
    useBlock(at.x, at.y + 1, at.z);
    expect(both()).toEqual([B.DOOR_OPEN, B.DOOR_OPEN]);
    useBlock(at.x, at.y, at.z);
    expect(both()).toEqual([B.DOOR_CLOSED, B.DOOR_CLOSED]);
    useBlock(at.x, at.y, at.z);
    const guest = spawnDummy(game, x + 0.5, z - 1.5);
    guest.pos.y = FLOOR;
    game.tick();
    useBlock(at.x, at.y, at.z);
    expect(both()).toEqual([B.DOOR_OPEN, B.DOOR_OPEN]);
    expect(p.player?.counters.blocksPlaced ?? 0).toBe(0);
  });

  it('hearthstones claim a home until they are taken away', () => {
    const { game, p } = site;
    const at = setUp(B.HEARTHSTONE);
    expect(game.building.home(p)).toBeNull();
    useBlock(at.x, at.y, at.z);
    expect(game.building.home(p)).toEqual(p.player!.respawn);
    expect(p.player!.flags).toMatchObject({ homeSet: 1, homeX: at.x, homeY: at.y, homeZ: at.z });
    game.world.setBlock(at.x, at.y, at.z, B.AIR);
    expect(game.building.home(p)).toBeNull();
    expect(p.player!.flags.homeSet).toBeUndefined();
  });

  it('campfires mend whoever sits by them and open the cooking station', () => {
    const { game, p } = site;
    const opened = record(game, 'ui:open');
    const at = setUp(B.CAMPFIRE);
    useBlock(at.x, at.y, at.z);
    expect(opened).toEqual([{ panel: 'crafting', data: { station: 'cooking' } }]);
    p.vitals!.hp = 10;
    game.run(60 * 8);
    expect(game.building.isResting(p)).toBe(true);
    expect(p.visual?.locomotion).toBe('sit');
    expect(game.combat.hasStatus(p, 'regen')).toBe(true);
    game.input.moveZ = -1;
    game.run(5);
    expect(game.building.isResting(p)).toBe(false);
    game.input.moveZ = 0;
    game.run(60 * 6);
    expect(game.combat.hasStatus(p, 'regen')).toBe(false);
  });

  it('signs hold a short text, and town signs cannot be rewritten', () => {
    const { game, p } = site;
    const at = setUp(B.SIGN);
    expect(game.building.signText(at.x, at.y, at.z)).toBe('');
    expect(game.building.setSignText(p, at.x, at.y, at.z, 'Mine\nKeep\tout\n\n\n\nx'.padEnd(300, 'x'))).toBe(true);
    expect(game.building.signText(at.x, at.y, at.z)).toBe('Mine\nKeep out');
    expect(game.building.focusPrompt(at.x, at.y, at.z, B.SIGN)).toBe('Mine');
    game.world.setBlock(at.x, at.y, at.z, B.AIR);
    game.world.setBlock(at.x, at.y, at.z, B.SIGN);
    expect(game.building.signText(at.x, at.y, at.z)).toBe('');

    const gen = game.world.generator;
    const town = landPlaces(gen, gen.zoneAt(0, 0)).settlement!;
    game.world.ensureArea(town.x, town.z, 3);
    game.world.setBlock(town.x, town.y + 1, town.z, B.SIGN);
    game.physics.teleport(p, { x: town.x + 1.5, y: town.y + 1, z: town.z + 0.5 });
    expect(game.building.signText(town.x, town.y + 1, town.z)).toContain(town.name);
    expect(game.building.setSignText(p, town.x, town.y + 1, town.z, 'Mine now')).toBe(false);
  });

  it('other modules can add their own', () => {
    const { game, p } = site;
    const seen: unknown[] = [];
    const off = game.building.onUse('stable', (player, block) => seen.push([player.id, block.id]));
    const at = setUp(B.STABLE);
    useBlock(at.x, at.y, at.z);
    off();
    useBlock(at.x, at.y, at.z);
    expect(seen).toEqual([[p.id, B.STABLE]]);
  });
});

describe('saving', () => {
  it('keeps chests, signs, home and the selected block', () => {
    const { game, p, x, z } = site;
    const put = (dx: number, id: number): [number, number, number] => {
      game.world.setBlock(x + dx, FLOOR, z - 2, id);
      return [x + dx, FLOOR, z - 2];
    };
    const chest = put(0, B.CHEST);
    const sign = put(1, B.SIGN);
    const hearth = put(-1, B.HEARTHSTONE);
    game.items.giveKey(p, 'planks_oak', 5);
    game.items.giveKey(p, 'torch', 5);
    game.items.giveKey(p, 'coal', 7);
    game.building.select(p, 'torch');
    game.building.moveStored(p, ...chest, { side: 'pack', index: 2 }, null);
    game.building.setSignText(p, ...sign, 'North gate');
    useBlock(...hearth);
    game.building.setBuildMode(p, true);

    const copy = new Game({ seed: game.seed });
    copy.load(game.save());
    copy.world.ensureArea(x, z, 4);
    const q = copy.player!;
    expect(copy.building.container(...chest)?.[0]).toEqual({ key: 'coal', count: 7 });
    expect(copy.building.signText(...sign)).toBe('North gate');
    expect(copy.building.home(q)).toEqual(game.building.home(p));
    expect(copy.building.selected(q)).toBe('torch');
    expect(copy.building.isBuildMode(q)).toBe(false);
  });
});
