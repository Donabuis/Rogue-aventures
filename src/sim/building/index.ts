import type { Entity } from '../../core/entity';
import type { ToastKind } from '../../core/event-types';
import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { Vec3 } from '../../core/math';
import { WORLD_HEIGHT } from '../../core/constants';
import { items } from '../../content';
import { B, BLOCK_LIQUID, BLOCK_REPLACEABLE, BLOCK_SOLID, blockDef } from '../../content/blocks';
import { isNight } from '../core-systems';
import type { ItemStack } from '../items/types';
import { getStat } from '../stats/stats';
import type { RaycastHit } from '../world/types';
import { createProtection } from './protection';
import { BUILD_REACH, carries, dropOf, hangs, needsGround, planBreak } from './rules';
import { type Slots, moveOnto, stow } from './storage';
import {
  type BlockSpot, type BlockUseHandler, type BuildPlacement, type BuildTarget, type BuildingApi, CHEST_SLOTS, type CarriedBlock, SIGN_MAX_LENGTH,
  SIGN_MAX_LINES, type StorageSlot,
} from './types';

/** Seconds between the sounds and swings of steady work. */
const HIT_INTERVAL = 0.26;
/** Pause between two blocks while the button stays down, so a line of flowers is not wiped by accident. */
const BREAK_PAUSE = 0.12;
/** Seconds between blocks while the place button is held. */
const PLACE_REPEAT = 0.24;
/** The crosshair ray ends here, measured from the character. */
const RAY_LENGTH = 12;
/** Using a chest or a sign: from the eyes to the centre of the block. A little more than the focus reach. */
const USE_REACH = 6.5;
/** A refusal is explained again after this long; a different one after the shorter gap. */
const REFUSE_REPEAT = 4;
const REFUSE_GAP = 1.2;
const FULL_PACK_GAP = 6;
/** Falling asleep and waking up again. The night passes half-way, when the screen is dark. */
const SLEEP_SECONDS = 3;
const DAWN = 0.25;
/** Hostile creatures this close keep the player awake. */
const SLEEP_DANGER = 24;
/** How far from a campfire its warmth reaches, and how long the mending lasts after getting up. */
const REST_RANGE = 4;
const REST_REGEN = 5;
/** Player flags: the build mode switch every module reads, and the block id last chosen for placing. */
const FLAG_MODE = 'buildMode';
const FLAG_BLOCK = 'buildBlock';

interface Home {
  /** The hearthstone. */
  x: number;
  y: number;
  z: number;
  /** Where the player stands beside it. */
  spot: Vec3;
}

interface BuildingSave {
  chests: Array<[string, Slots]>;
  signs: Array<[string, string]>;
  home: Home | null;
}

const keyOf = (x: number, y: number, z: number): string => `${x},${y},${z}`;
const isDoor = (id: number): boolean => id === B.DOOR_CLOSED || id === B.DOOR_OPEN;
const living = (e: Entity): boolean => !e.removed && (!e.vitals || e.vitals.hp > 0);

/**
 * BUILDING. Everything works on the local player: the crosshair target, the block being broken, the placement cell.
 * Edited blocks are saved by the world; this system saves what stands behind them (chest contents, sign texts, home).
 */
export function createBuildingSystem(game: Game): System & BuildingApi {
  const { world, events } = game;
  const protection = createProtection(world.generator);
  const unsubscribe: Array<() => void> = [];
  const handlers = new Map<string, BlockUseHandler>();
  const chests = new Map<string, Slots>();
  const signs = new Map<string, string>();
  /** Texts of settlement signs already worked out. They never change. */
  const townSigns = new Map<string, string>();
  let home: Home | null = null;

  // --- what the crosshair rests on, recomputed every tick it is needed
  const rayFrom = { x: 0, y: 0, z: 0 };
  const target: BuildTarget = { x: 0, y: 0, z: 0, id: 0, nx: 0, ny: 0, nz: 0 };
  let hasTarget = false;
  const place: BuildPlacement = { x: 0, y: 0, z: 0, blockId: 0, reason: null };
  let hasPlace = false;

  // --- the block being broken
  const work = { x: 0, y: 0, z: 0, id: 0, spent: 0, seconds: 0, drops: false };
  const progress = { x: 0, y: 0, z: 0, progress: 0 };
  let working = false;
  let hitTimer = 0;
  let breakPause = 0;

  let placeTimer = 0;
  /** Block the held place button lays down; another selection needs a new press. */
  let placing: number | null = null;

  let refuseGap = 0;
  let refuseRepeat = 0;
  let refused = '';
  let fullGap = 0;
  /** Seconds since falling asleep, or -1. */
  let sleep = -1;
  /** The campfire the player sits at. */
  let rest: BlockSpot | null = null;
  const nearby: Entity[] = [];

  const isLocal = (e: Entity): boolean => e === game.player;
  const toast = (e: Entity, text: string, kind: ToastKind, icon?: string): void => {
    if (isLocal(e)) events.emit('ui:toast', { text, kind, ...(icon ? { icon } : {}) });
  };
  const cue = (name: string, x: number, y: number, z: number, volume = 1, pitch = 1): void =>
    events.emit('sfx', { name, pos: { x: x + 0.5, y: y + 0.5, z: z + 0.5 }, volume, pitch });

  /** Explain why something cannot be done, without repeating it every tick the button is held. */
  function refuse(player: Entity, reason: string): void {
    if (!isLocal(player) || refuseGap > 0 || (reason === refused && refuseRepeat > 0)) return;
    refused = reason;
    refuseGap = REFUSE_GAP;
    refuseRepeat = REFUSE_REPEAT;
    events.emit('sfx', { name: 'ui_error', volume: 0.5 });
    toast(player, reason, 'warn');
  }

  function swing(player: Entity, name: string, duration: number): void {
    if (player.visual && !player.visual.action && !player.combat?.action) player.visual.action = { name, t: 0, duration };
  }

  const eyeY = (p: Entity): number => p.pos.y + (p.body?.eyeHeight ?? 1.6);

  function canUse(p: Entity, x: number, y: number, z: number): boolean {
    return living(p) && Math.hypot(x + 0.5 - p.pos.x, y + 0.5 - eyeY(p), z + 0.5 - p.pos.z) <= USE_REACH;
  }

  // ---------------------------------------------------------------- targeting

  /**
   * The first block along the crosshair ray within reach of the character's eyes. The ray starts level with the
   * character, so nothing between the camera and the character is picked.
   */
  function aim(p: Entity): RaycastHit | null {
    const { aimOrigin: o, aimDir: d } = game.input;
    const len = Math.hypot(d.x, d.y, d.z);
    if (len < 1e-6) return null;
    const ey = eyeY(p);
    const skip = Math.max(0, ((p.pos.x - o.x) * d.x + (ey - o.y) * d.y + (p.pos.z - o.z) * d.z) / len);
    rayFrom.x = o.x + (d.x / len) * skip;
    rayFrom.y = o.y + (d.y / len) * skip;
    rayFrom.z = o.z + (d.z / len) * skip;
    const hit = world.raycast(rayFrom, d, RAY_LENGTH, 'any');
    return hit && Math.hypot(hit.px - p.pos.x, hit.py - ey, hit.pz - p.pos.z) <= BUILD_REACH ? hit : null;
  }

  function updateTarget(p: Entity): void {
    const hit = aim(p);
    hasTarget = hit !== null;
    if (!hit) return;
    target.x = hit.x;
    target.y = hit.y;
    target.z = hit.z;
    target.id = hit.id;
    target.nx = hit.nx;
    target.ny = hit.ny;
    target.nz = hit.nz;
  }

  function clearTarget(): void {
    hasTarget = false;
    hasPlace = false;
    working = false;
  }

  // ---------------------------------------------------------------- selection

  /** The remembered block while the player has any of it, otherwise the first one in the pack. 0 without blocks. */
  function selectedBlock(p: Entity): number {
    const slots = p.inventory?.slots;
    if (!slots) return 0;
    const wanted = p.player?.flags[FLAG_BLOCK] ?? 0;
    let first = 0;
    for (let i = 0; i < slots.length; i++) {
      const stack = slots[i];
      const id = stack ? items.find(stack.key)?.placesBlock : undefined;
      if (id === undefined) continue;
      if (id === wanted) return id;
      if (first === 0) first = id;
    }
    return first;
  }

  function carried(p: Entity): CarriedBlock[] {
    const out: CarriedBlock[] = [];
    for (const stack of p.inventory?.slots ?? []) {
      const blockId = stack ? items.find(stack.key)?.placesBlock : undefined;
      if (!stack || blockId === undefined) continue;
      const known = out.find((c) => c.key === stack.key);
      if (known) known.count += stack.count;
      else out.push({ key: stack.key, blockId, count: stack.count });
    }
    return out;
  }

  /** Key of the carried item that places a block. */
  function itemFor(p: Entity, blockId: number): string | null {
    if (blockId === 0) return null;
    for (const stack of p.inventory?.slots ?? []) if (stack && items.find(stack.key)?.placesBlock === blockId) return stack.key;
    return null;
  }

  function choose(p: Entity, block: CarriedBlock): void {
    if (!p.player) return;
    p.player.flags[FLAG_BLOCK] = block.blockId;
    placing = null;
    events.emit('build:selected', { player: p, key: block.key });
  }

  // ---------------------------------------------------------------- breaking

  const planFor = (p: Entity, id: number) => {
    const def = blockDef(id);
    return planBreak(def, game.items.toolPower(p, def.tool), getStat(p, 'gatherSpeed'));
  };

  function toolAdvice(id: number): string {
    const def = blockDef(id);
    const tool = items.all().find((d) => d.tool?.kind === def.tool && d.tool.tier === def.toolTier);
    return tool ? `${def.name} is too hard for that. It takes a ${tool.name} or better.` : `${def.name} is too hard to break.`;
  }

  /** Hand a broken block's item over, or leave it lying where the block was when the pack is full. */
  function giveDrop(p: Entity, x: number, y: number, z: number, key: string | null): void {
    if (key === null || !items.has(key)) return;
    const left = game.items.giveKey(p, key, 1);
    if (left <= 0) return;
    game.items.spawnDrop({ x: x + 0.5, y: y + 0.3, z: z + 0.5 }, { key, count: left });
    if (fullGap > 0) return;
    fullGap = FULL_PACK_GAP;
    toast(p, 'Your pack is full. What you dig up stays on the ground.', 'warn', 'bag');
  }

  /** Take a block out of the world with its sound, dust and drop. */
  function removeBlock(p: Entity, x: number, y: number, z: number, id: number, drop: boolean): void {
    if (!world.setBlock(x, y, z, B.AIR, { by: p.id })) return;
    const pos = { x: x + 0.5, y: y + 0.5, z: z + 0.5 };
    cue('block_break', x, y, z);
    events.emit('vfx', { name: 'block_break', pos, blockId: id });
    if (drop) giveDrop(p, x, y, z, dropOf(blockDef(id)));
    events.emit('build:broke', { player: p, x, y, z, blockId: id });
  }

  /** Growth that lost its hold goes too: what stood on the block, and what hung from it. */
  function dropUnsupported(p: Entity, x: number, y: number, z: number): void {
    for (let up = y + 1; up < WORLD_HEIGHT; up++) {
      const id = world.getBlock(x, up, z);
      if (!needsGround(id)) break;
      removeBlock(p, x, up, z, id, true);
    }
    for (let down = y - 1; down > 0; down--) {
      const id = world.getBlock(x, down, z);
      if (!hangs(id)) break;
      removeBlock(p, x, down, z, id, true);
    }
  }

  function finishBreak(p: Entity): void {
    const { x, y, z, id, drops } = work;
    working = false;
    breakPause = BREAK_PAUSE;
    if (blockDef(id).interact === 'crate') {
      // Crates hold loot: the items module opens them the way the interact button does.
      events.emit('interact', { player: p, focus: { type: 'block', kind: 'crate', prompt: blockDef(id).name, block: { x, y, z, id } } });
      if (world.getBlock(x, y, z) !== B.AIR) return;
      events.emit('build:broke', { player: p, x, y, z, blockId: id });
    } else removeBlock(p, x, y, z, id, drops);
    dropUnsupported(p, x, y, z);
  }

  /** One tick with the break button down on the current target. */
  function updateBreaking(p: Entity, dt: number): void {
    if (!hasTarget) {
      working = false;
      return;
    }
    const { x, y, z, id } = target;
    if (!working || work.x !== x || work.y !== y || work.z !== z || work.id !== id) {
      working = false;
      if (breakPause > 0) return;
      const blocker = api.editBlocker(p, x, y, z);
      if (blocker !== null) return refuse(p, blocker);
      const plan = planFor(p, id);
      if (plan.seconds === Infinity) return refuse(p, toolAdvice(id));
      if (plan.gated && dropOf(blockDef(id)) !== null) refuse(p, `${toolAdvice(id)} It will crumble without yielding anything.`);
      work.x = x;
      work.y = y;
      work.z = z;
      work.id = id;
      work.spent = 0;
      work.seconds = plan.seconds;
      work.drops = plan.drops;
      working = true;
      hitTimer = 0;
    }
    work.spent += dt;
    hitTimer -= dt;
    if (hitTimer <= 0) {
      hitTimer += HIT_INTERVAL;
      cue('block_hit', x, y, z, 0.7, 0.9 + 0.25 * Math.min(1, work.spent / work.seconds));
      swing(p, 'slash1', HIT_INTERVAL);
    }
    // The epsilon keeps a run of 1/60 steps from needing one tick more than the stated time.
    if (work.spent + 1e-6 >= work.seconds) finishBreak(p);
  }

  // ---------------------------------------------------------------- placing

  function bodyInCell(p: Entity, x: number, y: number, z: number): Entity | null {
    nearby.length = 0;
    game.entities.queryRadius({ x: x + 0.5, y: y + 0.5, z: z + 0.5 }, 6, undefined, nearby);
    for (const e of nearby) {
      const body = e.body;
      if (!body || e.kind === 'drop' || e.kind === 'projectile' || !living(e)) continue;
      const r = body.radius - 0.02;
      if (e.pos.x + r > x && e.pos.x - r < x + 1 && e.pos.z + r > z && e.pos.z - r < z + 1 && e.pos.y + body.height > y + 0.01 && e.pos.y < y + 0.99) return e;
    }
    // The grid is as old as the start of the tick; the player may have moved since.
    const body = p.body;
    if (!body) return null;
    const inX = p.pos.x + body.radius > x && p.pos.x - body.radius < x + 1;
    return inX && p.pos.z + body.radius > z && p.pos.z - body.radius < z + 1 && p.pos.y + body.height > y && p.pos.y < y + 0.99 ? p : null;
  }

  function placeBlocker(p: Entity, x: number, y: number, z: number, id: number): string | null {
    if (y < 1) return 'The world ends here.';
    if (y >= WORLD_HEIGHT - 1) return 'You cannot build any higher.';
    const there = world.getBlock(x, y, z);
    const guard = protection.reason(x, y, z, there);
    if (guard !== null) return guard;
    if (BLOCK_REPLACEABLE[there] !== 1) return 'There is no room for that here.';
    if (needsGround(id) && !carries(world.getBlock(x, y - 1, z), id)) return 'That needs ground to stand on.';
    if (BLOCK_SOLID[id] === 1) {
      const body = bodyInCell(p, x, y, z);
      if (body) return body === p ? 'You are standing there.' : `${body.name || 'Something'} is in the way.`;
    }
    return null;
  }

  function updatePlacement(p: Entity): void {
    hasPlace = false;
    const id = hasTarget ? selectedBlock(p) : 0;
    if (id === 0) return;
    // Grass and flowers make way for what is built; everything else is built against.
    const over = BLOCK_REPLACEABLE[target.id] === 1;
    if (over ? target.id === id : target.nx === 0 && target.ny === 0 && target.nz === 0) return;
    place.x = target.x + (over ? 0 : target.nx);
    place.y = target.y + (over ? 0 : target.ny);
    place.z = target.z + (over ? 0 : target.nz);
    place.blockId = id;
    place.reason = placeBlocker(p, place.x, place.y, place.z, id);
    hasPlace = true;
  }

  function placeBlock(p: Entity): void {
    placeTimer = PLACE_REPEAT;
    const { x, y, z, blockId, reason } = place;
    if (reason !== null) return refuse(p, reason);
    const key = itemFor(p, blockId);
    if (key === null || !world.setBlock(x, y, z, blockId, { by: p.id })) return;
    game.items.take(p, key, 1);
    placing = blockId;
    if (p.player) p.player.flags[FLAG_BLOCK] = blockId;
    cue('block_place', x, y, z);
    swing(p, 'interact', 0.25);
    events.emit('build:placed', { player: p, x, y, z, blockId });
    // A new sign is there to be written on.
    if (blockId === B.SIGN && isLocal(p)) events.emit('ui:open', { panel: 'sign', data: { x, y, z } });
    // Carry on with the next kind of block, but only after the button was pressed again.
    if (game.items.count(p, key) === 0) {
      const next = selectedBlock(p);
      if (next !== 0) choose(p, { key: itemFor(p, next) as string, blockId: next, count: 0 });
      placing = null;
    }
  }

  function updatePlacing(p: Entity, dt: number): void {
    const input = game.input;
    placeTimer -= dt;
    if (input.pressed.special || input.pressed.place) {
      if (hasPlace) placeBlock(p);
      else if (selectedBlock(p) === 0) refuse(p, 'You carry nothing to build with.');
    } else if (!input.held.special && !input.held.place) placing = null;
    else if (placing !== null && placeTimer <= 0 && hasPlace && place.blockId === placing && place.reason === null) placeBlock(p);
  }

  // ---------------------------------------------------------------- blocks with a use

  /** A place to stand near a block: where the player is when they have ground under their feet, else beside the block. */
  function standNear(p: Entity, b: BlockSpot): Vec3 {
    if (!p.body?.onGround) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const spot = game.physics.findStandable(b.x + dx, b.z + dz, b.y + 1);
        if (spot && Math.abs(spot.y - b.y) <= 2) return spot;
      }
    }
    return { x: p.pos.x, y: p.pos.y, z: p.pos.z };
  }

  function chestAt(x: number, y: number, z: number): Slots | null {
    if (world.getBlock(x, y, z) !== B.CHEST) return null;
    const key = keyOf(x, y, z);
    let slots = chests.get(key);
    if (!slots) chests.set(key, (slots = new Array<ItemStack | null>(CHEST_SLOTS).fill(null)));
    return slots;
  }

  handlers.set('chest', (p, b) => {
    chestAt(b.x, b.y, b.z);
    cue('chest_open', b.x, b.y, b.z);
    swing(p, 'interact', 0.35);
    if (isLocal(p)) events.emit('ui:open', { panel: 'chest', data: { x: b.x, y: b.y, z: b.z } });
  });

  handlers.set('sign', (p, b) => {
    if (isLocal(p)) events.emit('ui:open', { panel: 'sign', data: { x: b.x, y: b.y, z: b.z } });
  });

  handlers.set('door', (p, b) => {
    const next = b.id === B.DOOR_CLOSED ? B.DOOR_OPEN : B.DOOR_CLOSED;
    let y0 = b.y;
    let y1 = b.y;
    if (isDoor(world.getBlock(b.x, b.y - 1, b.z))) y0--;
    else if (isDoor(world.getBlock(b.x, b.y + 1, b.z))) y1++;
    if (next === B.DOOR_CLOSED) {
      for (let y = y0; y <= y1; y++) if (bodyInCell(p, b.x, y, b.z)) return refuse(p, 'Someone is standing in the doorway.');
    }
    // Without `by`: opening a door is not building.
    for (let y = y0; y <= y1; y++) world.setBlock(b.x, y, b.z, next);
    cue('door', b.x, b.y, b.z, 1, next === B.DOOR_OPEN ? 1 : 0.9);
    swing(p, 'interact', 0.3);
  });

  handlers.set('hearth', (p, b) => {
    if (!p.player) return;
    const spot = standNear(p, b);
    const same = home !== null && home.x === b.x && home.y === b.y && home.z === b.z;
    p.player.respawn = { ...spot };
    home = { x: b.x, y: b.y, z: b.z, spot };
    writeHomeFlags(p);
    cue('shrine', b.x, b.y, b.z, 0.8);
    if (same) return toast(p, 'The fire knows you. This is your home.', 'info', 'home');
    events.emit('vfx', { name: 'ember', pos: { x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 } });
    toast(p, 'This hearth is your home now. You return here when you fall.', 'good', 'home');
    events.emit('build:home', { player: p, x: b.x, y: b.y, z: b.z });
  });

  handlers.set('campfire', (p, b) => {
    // Being hunted does not stop the cooking, only the sitting down.
    if (!game.combat.inCombat(p)) rest = { x: b.x, y: b.y, z: b.z, id: b.id };
    if (isLocal(p)) events.emit('ui:open', { panel: 'crafting', data: { station: 'cooking' } });
  });

  handlers.set('bed', (p, b) => {
    if (!p.player || sleep >= 0) return;
    p.player.respawn = standNear(p, b);
    if (!isNight(game.time.dayTime)) return toast(p, 'You will wake here if you fall. Come back after dusk to sleep.', 'info', 'home');
    nearby.length = 0;
    game.entities.queryRadius(p.pos, SLEEP_DANGER, undefined, nearby);
    if (nearby.some((e) => e !== p && living(e) && game.combat.isHostile(p, e))) {
      return toast(p, 'You will wake here if you fall, but something prowls too close for sleep.', 'warn', 'moon');
    }
    api.setBuildMode(p, false);
    rest = null;
    sleep = 0;
  });

  /** The home on the player, for everything that only reads flags (the map, other modules). */
  function writeHomeFlags(p: Entity): void {
    const flags = p.player?.flags;
    if (!flags) return;
    if (home) {
      flags.homeSet = 1;
      flags.homeX = home.x;
      flags.homeY = home.y;
      flags.homeZ = home.z;
    } else {
      delete flags.homeSet;
      delete flags.homeX;
      delete flags.homeY;
      delete flags.homeZ;
    }
  }

  function wake(p: Entity): void {
    sleep = -1;
    if (p.visual?.locomotion === 'sleep') p.visual.locomotion = 'idle';
  }

  function holdStill(p: Entity): void {
    const intent = p.intent;
    if (!intent) return;
    intent.x = 0;
    intent.z = 0;
    intent.vertical = 0;
    intent.jump = false;
    intent.jumpHeld = false;
    intent.climb = false;
    intent.faceYaw = null;
  }

  function updateSleep(p: Entity, dt: number): void {
    const before = sleep;
    sleep += dt;
    holdStill(p);
    if (p.visual) p.visual.locomotion = 'sleep';
    if (before < SLEEP_SECONDS / 2 && sleep >= SLEEP_SECONDS / 2) {
      const time = game.time;
      if (time.dayTime > 0.5) time.day++;
      time.dayTime = DAWN;
      const v = p.vitals;
      if (v) {
        v.hp = getStat(p, 'maxHp');
        v.mp = getStat(p, 'maxMp');
        v.stamina = getStat(p, 'maxStamina');
      }
      if (p.player) p.player.counters.nightsSlept = (p.player.counters.nightsSlept ?? 0) + 1;
      events.emit('build:slept', { player: p });
    }
    if (sleep >= SLEEP_SECONDS) {
      wake(p);
      toast(p, 'You wake with the dawn, well rested.', 'good', 'sun');
    }
  }

  function endRest(p: Entity): void {
    rest = null;
    if (p.visual?.locomotion === 'sit') p.visual.locomotion = 'idle';
  }

  function updateRest(p: Entity, fire: BlockSpot): void {
    const intent = p.intent;
    const { held, pressed } = game.input;
    const moved = !!intent && (Math.hypot(intent.x, intent.z) > 0.1 || intent.jump);
    const near = Math.hypot(fire.x + 0.5 - p.pos.x, fire.y - p.pos.y, fire.z + 0.5 - p.pos.z) <= REST_RANGE + 1;
    if (moved || !near || held.attack || held.special || pressed.dodge || world.getBlock(fire.x, fire.y, fire.z) !== fire.id) return endRest(p);
    if (p.visual?.locomotion === 'idle' && p.body?.onGround) p.visual.locomotion = 'sit';
    const mending = p.combat?.statuses.find((s) => s.key === 'regen');
    if (!mending || mending.t < 1) game.combat.applyStatus(p, p, 'regen', { duration: REST_REGEN });
  }

  // ---------------------------------------------------------------- signs

  const ownText = (text: string): string =>
    text.replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').split('\n').slice(0, SIGN_MAX_LINES).map((l) => l.trimEnd()).join('\n')
      .slice(0, SIGN_MAX_LENGTH).trim();

  /** What a sign put up by the townsfolk says: the trade it stands in front of and the name of the place. */
  function settlementSign(x: number, y: number, z: number): string {
    const key = keyOf(x, y, z);
    let text = townSigns.get(key);
    if (text === undefined) townSigns.set(key, (text = readSettlementSign(x, y, z)));
    return text;
  }

  function readSettlementSign(x: number, y: number, z: number): string {
    const poi = protection.placeAt(x, y, z);
    if (!poi) return '';
    let trade = '';
    let best = 9;
    for (const m of world.generator.poiDetail(poi.id)?.markers ?? []) {
      if (m.type !== 'npc' || !m.key || m.key === 'villager' || m.key === 'guard') continue;
      const d = Math.hypot(m.x - x - 0.5, m.y - y, m.z - z - 0.5);
      if (d >= best) continue;
      best = d;
      trade = m.key;
    }
    return trade ? `${TRADES[trade] ?? trade[0]?.toUpperCase() + trade.slice(1)}\n${poi.name}` : poi.name;
  }

  // ---------------------------------------------------------------- events

  unsubscribe.push(
    events.on('interact', ({ player, focus }) => {
      const b = focus.block;
      // The focus may be a tick old: act only if the block is still there and still offers this interaction.
      if (focus.type !== 'block' || !b || world.getBlock(b.x, b.y, b.z) !== b.id || blockDef(b.id).interact !== focus.kind) return;
      handlers.get(focus.kind)?.(player, b);
    }),
    // Whoever removes a block, what it held must not be lost or turn up in the next one placed there.
    events.on('world:blockChanged', ({ x, y, z, oldId, newId }) => {
      if (oldId === newId) return;
      if (oldId === B.CHEST) {
        const key = keyOf(x, y, z);
        const slots = chests.get(key);
        chests.delete(key);
        for (const stack of slots ?? []) if (stack) game.items.spawnDrop({ x: x + 0.5, y: y + 0.4, z: z + 0.5 }, stack);
      } else if (oldId === B.SIGN) signs.delete(keyOf(x, y, z));
      else if (oldId === B.HEARTHSTONE && home && home.x === x && home.y === y && home.z === z) {
        home = null;
        const p = game.player;
        if (!p) return;
        writeHomeFlags(p);
        toast(p, 'Your hearth is gone. Claim another to have a home again.', 'warn', 'home');
      }
    }),
    events.on('combat:damage', ({ target: hurt, amount }) => {
      if (!isLocal(hurt) || amount <= 0) return;
      if (rest) endRest(hurt);
      if (sleep >= 0) {
        wake(hurt);
        toast(hurt, 'You start awake!', 'warn', 'alert');
      }
    }),
    events.on('combat:death', ({ entity }) => {
      if (!isLocal(entity)) return;
      api.setBuildMode(entity, false);
      clearTarget();
      rest = null;
      sleep = -1;
    }),
    // A loaded character starts with their hands free.
    events.on('player:spawned', ({ player }) => {
      if (player.player) player.player.flags[FLAG_MODE] = 0;
      clearTarget();
    }),
  );

  // ---------------------------------------------------------------- system and API

  const api: System & BuildingApi = {
    name: 'building',

    update(dt: number): void {
      if (refuseGap > 0) refuseGap -= dt;
      if (refuseRepeat > 0) refuseRepeat -= dt;
      if (fullGap > 0) fullGap -= dt;
      if (breakPause > 0) breakPause -= dt;
      const p = game.player;
      if (!p || !p.player || !p.body || !living(p)) {
        clearTarget();
        return;
      }
      if (sleep >= 0) {
        clearTarget();
        updateSleep(p, dt);
        return;
      }
      if (rest) updateRest(p, rest);
      const input = game.input;
      if (input.blocked) {
        clearTarget();
        placing = null;
        return;
      }
      if (input.pressed.build) api.setBuildMode(p, !api.isBuildMode(p));
      const building = api.isBuildMode(p);
      const removing = input.held.remove || input.pressed.remove;
      if (!building && !removing) {
        clearTarget();
        return;
      }
      updateTarget(p);
      if (building) {
        updatePlacement(p);
        updatePlacing(p, dt);
      } else hasPlace = false;
      if (removing || input.held.attack || input.pressed.attack) {
        if (p.intent && p.body.mode === 'walk') p.intent.faceYaw = input.cameraYaw;
        updateBreaking(p, dt);
      } else working = false;
    },

    save(): BuildingSave {
      const filled: Array<[string, Slots]> = [];
      for (const [key, slots] of chests) if (slots.some((s) => s)) filled.push([key, slots]);
      return { chests: filled, signs: [...signs], home };
    },

    load(data: unknown): void {
      const saved = data as Partial<BuildingSave> | null;
      chests.clear();
      signs.clear();
      for (const [key, slots] of saved?.chests ?? []) {
        const full = new Array<ItemStack | null>(CHEST_SLOTS).fill(null);
        for (let i = 0; i < CHEST_SLOTS; i++) full[i] = slots[i] ?? null;
        chests.set(key, full);
      }
      for (const [key, text] of saved?.signs ?? []) signs.set(key, text);
      home = saved?.home ?? null;
    },

    dispose(): void {
      for (const off of unsubscribe) off();
      unsubscribe.length = 0;
    },

    isBuildMode: (player) => !!player.player?.flags[FLAG_MODE],

    setBuildMode(player, on): void {
      const pc = player.player;
      if (!pc || !!pc.flags[FLAG_MODE] === on || (on && !living(player))) return;
      pc.flags[FLAG_MODE] = on ? 1 : 0;
      if (isLocal(player)) {
        clearTarget();
        placing = null;
        events.emit('sfx', { name: on ? 'ui_equip' : 'ui_close', volume: 0.6 });
      }
      events.emit('build:mode', { player, on });
    },

    editBlocker: (_player, x, y, z) => protection.reason(x, y, z, world.getBlock(x, y, z)),

    breaking(player) {
      if (!working || !isLocal(player)) return null;
      progress.x = work.x;
      progress.y = work.y;
      progress.z = work.z;
      progress.progress = Math.min(1, work.spent / work.seconds);
      return progress;
    },

    selected: (player) => itemFor(player, selectedBlock(player)),

    container: chestAt,

    target: (player) => (hasTarget && isLocal(player) && api.isBuildMode(player) ? target : null),
    placement: (player) => (hasPlace && isLocal(player) && api.isBuildMode(player) ? place : null),
    carriedBlocks: carried,

    select(player, key): boolean {
      const block = carried(player).find((c) => c.key === key);
      if (!block) return false;
      choose(player, block);
      return true;
    },

    cycle(player, step): string | null {
      const blocks = carried(player);
      if (blocks.length === 0) return null;
      const now = selectedBlock(player);
      const at = blocks.findIndex((c) => c.blockId === now);
      const next = blocks[(((at + Math.trunc(step)) % blocks.length) + blocks.length) % blocks.length] as CarriedBlock;
      choose(player, next);
      return next.key;
    },

    breakSeconds: (player, blockId) => planFor(player, blockId).seconds,

    onUse(kind, handler): () => void {
      handlers.set(kind, handler);
      return () => {
        if (handlers.get(kind) === handler) handlers.delete(kind);
      };
    },

    focusPrompt(x, y, z, blockId): string | null {
      switch (blockId) {
        case B.DOOR_CLOSED: return 'Open door';
        case B.DOOR_OPEN: return 'Close door';
        case B.CHEST: return 'Open chest';
        case B.BED: return isNight(game.time.dayTime) ? 'Sleep' : 'Rest here';
        case B.CAMPFIRE: return 'Rest and cook';
        case B.HEARTHSTONE: return home && home.x === x && home.y === y && home.z === z ? 'Your home' : 'Claim as home';
        case B.SIGN: return api.signText(x, y, z).split('\n')[0] || 'Write on sign';
        default: return null;
      }
    },

    moveStored(player, x, y, z, from, to): boolean {
      const chest = chestAt(x, y, z);
      const pack = player.inventory?.slots;
      if (!chest || !pack || !canUse(player, x, y, z)) return false;
      if (from.side === 'pack' && to?.side === 'pack') {
        if (!pack[from.index] || from.index === to.index) return false;
        game.items.moveSlot(player, from.index, to.index);
        return true;
      }
      const side = (s: StorageSlot['side']): Slots => (s === 'chest' ? chest : pack);
      const source = side(from.side);
      const stack = source[from.index];
      if (!stack) return false;
      const packIndex = from.side === 'pack' ? from.index : to?.side === 'pack' ? to.index : -1;
      const packKey = pack[packIndex]?.key;
      if (to) {
        if (!moveOnto(source, from.index, side(to.side), to.index)) return false;
      } else {
        const before = stack.count;
        const left = stow(from.side === 'chest' ? pack : chest, stack);
        if (left === before) return false;
        if (left > 0) stack.count = left;
        else source[from.index] = null;
      }
      // A quick slot bound to what just left the pack lets go of it.
      if (packIndex >= 0 && pack[packIndex]?.key !== packKey) {
        const quick = player.inventory?.quick ?? [];
        for (let q = 0; q < quick.length; q++) if (quick[q] === packIndex) game.items.setQuick(player, q, null);
      }
      if (from.side !== to?.side) events.emit('inventory:changed', { entity: player });
      events.emit('build:stored', { x, y, z });
      return true;
    },

    signText(x, y, z): string {
      if (world.getBlock(x, y, z) !== B.SIGN) return '';
      return signs.get(keyOf(x, y, z)) ?? settlementSign(x, y, z);
    },

    setSignText(player, x, y, z, text): boolean {
      if (world.getBlock(x, y, z) !== B.SIGN || !canUse(player, x, y, z)) return false;
      const guard = api.editBlocker(player, x, y, z);
      if (guard !== null) {
        refuse(player, guard);
        return false;
      }
      const clean = ownText(text);
      if (clean) signs.set(keyOf(x, y, z), clean);
      else signs.delete(keyOf(x, y, z));
      return true;
    },

    home: (player) => (home && isLocal(player) ? { ...home.spot } : null),
    sleeping: (player) => (sleep >= 0 && isLocal(player) ? Math.min(1, sleep / SLEEP_SECONDS) : null),
    isResting: (player) => rest !== null && isLocal(player),
  };
  return api;
}

const TRADES: Record<string, string> = {
  vendor: 'General Goods', smith: 'Smithy', alchemist: 'Alchemist', cook: 'Kitchen', trainer: 'Training Hall', questgiver: 'Hall of Tasks',
  stablemaster: 'Companion Roost',
};
