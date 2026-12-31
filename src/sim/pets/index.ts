import { type Entity, isAlive } from '../../core/entity';
import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import { creatures, items } from '../../content';
import { killXp, levelDiffXpMul, xpToNext } from '../balance';
import type { CreatureDef } from '../creatures/types';
import { getStat, recomputeStats } from '../stats/stats';
import { type Companion, createCompanion, spotNear } from './companion';
import { cleanPetName, generatePetName } from './names';
import { createRiding, throwsRider } from './riding';
import { createTaming } from './taming';
import { PET, PET_NAME_MAX, RIDE, TAMING, petStats } from './tuning';
import type { PetOrder, PetRecord, PetsApi } from './types';

interface PetsSave {
  records: PetRecord[];
  nextId: number;
  /** The pet that is out, or that is on its way back out after recovering. */
  current: string | null;
  order: PetOrder;
}

const ORDER_TEXT: Record<PetOrder, (name: string) => string> = {
  follow: (name) => `${name} follows you.`,
  stay: (name) => `${name} waits here.`,
  attack: (name) => `${name} attacks!`,
};
const NEXT_ORDER: Record<PetOrder, PetOrder> = { follow: 'stay', stay: 'attack', attack: 'follow' };
/** Farthest a creature under the crosshair can be sent after, and how far off the crosshair it may be (cosine). */
const POINT_RANGE = 28;
const POINT_COS = 0.985;

/**
 * Companions. The records are the truth: a stabled pet is nothing but its record, and the one that is
 * out has an ordinary creature entity owned by the player. See taming.ts, companion.ts and riding.ts
 * for winning them over, for how they behave, and for sitting on them.
 */
export function createPetSystem(game: Game): System & PetsApi {
  const records: PetRecord[] = [];
  const unsubs: Array<() => void> = [];
  const pointed: Entity[] = [];
  let nextId = 1;
  let current: string | null = null;
  let savedOrder: PetOrder = 'follow';
  let companion: Companion | null = null;
  let respawnT = 0;
  let petHeld = -1;
  let strokeT = 0;

  const riding = createRiding(game);
  const taming = createTaming(game, () => records.length, onTamed);

  const isLocal = (player: Entity): boolean => player === game.player;
  const find = (petId: string | null): PetRecord | undefined => records.find((r) => r.petId === petId);
  const toast = (text: string, kind: 'info' | 'good' | 'warn' | 'bad' = 'info'): void => game.events.emit('ui:toast', { text, kind, icon: 'paw' });

  // ---------------------------------------------------------------- the entity behind a record

  /** A pet never fights above its owner's current level, whichever class the owner is playing. */
  const fightingLevel = (record: PetRecord): number => Math.max(1, Math.min(record.level, game.player?.player?.level ?? record.level));

  function applyStats(pet: Entity, record: PetRecord, def: CreatureDef): void {
    const s = pet.stats;
    if (!s) return;
    const level = fightingLevel(record);
    const want = petStats(def, level);
    s.base.maxHp = want.maxHp;
    s.base.power = want.power;
    s.base.armor = want.armor;
    s.base.hpRegen = want.maxHp * 0.02;
    recomputeStats(pet);
    if (pet.creature) {
      pet.creature.level = level;
      pet.creature.petXp = record.xp;
    }
  }

  /** Make a creature entity the player's companion and give it a mind of its own. */
  function adopt(player: Entity, pet: Entity, record: PetRecord, def: CreatureDef): void {
    const c = pet.creature;
    if (!c) return;
    c.ownerId = player.id;
    c.petName = record.name;
    c.spawnId = null;
    c.idleTime = 0;
    pet.name = record.name;
    pet.persistent = true;
    pet.interact = undefined;
    if (pet.combat) {
      pet.combat.team = 'friendly';
      pet.combat.targetId = null;
      pet.combat.lastHitBy = null;
    }
    if (pet.visual) pet.visual.opacity = 1;
    applyStats(pet, record, def);
    record.entityId = pet.id;
    current = record.petId;
    if (player.player) player.player.activePetId = pet.id;
    companion = createCompanion(game, pet, def, {
      spare: (e) => taming.wanted(player, e),
      orderDone: () => toast(ORDER_TEXT.follow(record.name)),
    });
  }

  /** Create the entity of a stabled pet next to its owner. False while the ground there is not loaded. */
  function bringOut(player: Entity, record: PetRecord): boolean {
    const def = creatures.find(record.creatureKey);
    if (!def || !game.world.isLoaded(player.pos.x, player.pos.z)) return false;
    const spot = spotNear(game, player, def.body, 2 + def.body.radius, player.yaw - Math.PI * 0.75, def.locomotion === 'flying');
    const pet = game.spawner.spawnCreature(record.creatureKey, spot, { level: fightingLevel(record), rank: 'normal', ownerId: player.id, yaw: player.yaw });
    if (!pet) return false;
    adopt(player, pet, record, def);
    if (pet.vitals) pet.vitals.hp = Math.max(1, getStat(pet, 'maxHp') * (record.health ?? 1));
    game.events.emit('vfx', { name: 'spawn_poof', pos: { x: pet.pos.x, y: pet.pos.y + def.body.height * 0.5, z: pet.pos.z } });
    return true;
  }

  /** Take the entity out of the world; the record stays. */
  function putAway(player: Entity): void {
    const record = find(current);
    const pet = companion?.pet;
    if (riding.mounted()) riding.dismount();
    companion?.rest();
    companion = null;
    current = null;
    savedOrder = 'follow';
    if (player.player) player.player.activePetId = null;
    if (record) {
      record.entityId = null;
      if (pet?.vitals) record.health = Math.min(1, Math.max(0, pet.vitals.hp / getStat(pet, 'maxHp')));
    }
    if (!pet || pet.removed) return;
    game.events.emit('vfx', { name: 'spawn_poof', pos: { x: pet.pos.x, y: pet.pos.y + (pet.body?.height ?? 1) * 0.5, z: pet.pos.z } });
    game.entities.remove(pet);
  }

  // ---------------------------------------------------------------- taming, growth, setbacks

  function onTamed(player: Entity, creature: Entity, def: CreatureDef): void {
    const previous = find(current);
    if (previous) putAway(player);
    const record: PetRecord = {
      petId: `pet${nextId++}`, creatureKey: def.key, name: generatePetName(game.rng, (n) => records.some((r) => r.name === n)),
      level: Math.max(1, Math.min(creature.creature?.level ?? 1, player.player?.level ?? 1)), xp: 0, entityId: null, recover: 0,
    };
    records.push(record);
    adopt(player, creature, record, def);
    if (creature.vitals) creature.vitals.hp = getStat(creature, 'maxHp');
    const food = items.find(def.tame?.food)?.name ?? 'its favourite food';
    const at = { x: creature.pos.x, y: creature.pos.y + def.body.height * 0.6, z: creature.pos.z };
    game.events.emit('vfx', { name: 'heal', pos: { x: creature.pos.x, y: creature.pos.y, z: creature.pos.z }, color: 0xff8fb0, entityId: creature.id });
    game.events.emit('vfx', { name: 'sparkle', pos: at, color: 0xffd0dc, scale: 1.8 });
    game.events.emit('sfx', { name: 'unlock', pos: at });
    game.events.emit('pet:tamed', { player, pet: creature, record });
    game.events.emit('ui:banner', { title: `${record.name} joins you`, subtitle: `${def.name}, level ${record.level}`, kind: 'discover' });
    toast(`Noted in your journal: the ${def.name} loves ${food}.`, 'good');
    if (previous) toast(`${previous.name} went back to the roost.`);
  }

  function addXp(player: Entity, record: PetRecord, amount: number): void {
    const cap = player.player?.level ?? 1;
    record.xp += Math.max(0, Math.round(amount * (1 + Math.max(0, cap - record.level) * PET.catchUpPerLevel)));
    grow(player, record);
  }

  /** Turn stored XP into levels, never past the owner's. What is left at that limit waits, up to one level's worth. */
  function grow(player: Entity, record: PetRecord): void {
    const cap = player.player?.level ?? 1;
    let gained = false;
    while (record.level < cap && record.xp >= xpToNext(record.level)) {
      record.xp -= xpToNext(record.level);
      record.level++;
      gained = true;
    }
    if (record.level >= cap) record.xp = Math.min(record.xp, Number.isFinite(xpToNext(record.level)) ? xpToNext(record.level) : 0);
    const pet = companion && record.petId === current ? companion.pet : null;
    if (pet?.creature) pet.creature.petXp = record.xp;
    if (!gained) return;
    if (pet && companion) {
      applyStats(pet, record, companion.def);
      if (pet.vitals) pet.vitals.hp = getStat(pet, 'maxHp');
      game.events.emit('vfx', { name: 'levelup', pos: { x: pet.pos.x, y: pet.pos.y, z: pet.pos.z }, entityId: pet.id, scale: 0.7 });
    }
    game.events.emit('pet:levelUp', { player, record });
    toast(`${record.name} reached level ${record.level}.`, 'good');
  }

  function onDowned(player: Entity, record: PetRecord): void {
    putAway(player);
    record.health = 1;
    record.recover = PET.recover;
    // It comes back by itself once it has caught its breath, unless another one is called in the meantime.
    current = record.petId;
    game.events.emit('pet:downed', { player, record });
    toast(`${record.name} is worn out and needs ${PET.recover} seconds to recover.`, 'bad');
  }

  function onDeath(ev: { entity: Entity; killer: Entity | null }): void {
    const player = game.player;
    if (!player) return;
    const dead = ev.entity;
    if (companion && dead === companion.pet) {
      const record = find(current);
      if (record) onDowned(player, record);
      return;
    }
    const c = dead.creature;
    if (dead === player || !c || c.ownerId !== null || ev.killer !== player || !companion) return;
    const record = find(current);
    if (record) addXp(player, record, killXp(c.level, creatures.find(dead.def)?.xp ?? 1, c.rank) * levelDiffXpMul(record.level, c.level) * PET.xpShare);
  }

  function onDamage(ev: { source: Entity | null; target: Entity; amount: number; dot: boolean }): void {
    const player = game.player;
    if (!player) return;
    let source = ev.source;
    if (source?.projectile) source = game.entities.get(source.projectile.ownerId) ?? null;
    if (!source || source === ev.target) return;
    if (source === player) {
      if (!ev.target.creature || ev.target.creature.ownerId !== null) return;
      taming.hurt(ev.target);
      companion?.noteFoe(ev.target, 'owner');
      return;
    }
    if (ev.target === player && riding.mounted() && !ev.dot && throwsRider(player, ev.amount)) {
      riding.dismount();
      toast('The blow throws you from the saddle.', 'warn');
    }
    if (source.creature && (ev.target === player || ev.target === companion?.pet)) companion?.noteFoe(source, 'threat');
  }

  function rest(): void {
    for (const r of records) {
      r.recover = 0;
      r.health = 1;
    }
    const pet = companion?.pet;
    if (pet?.vitals) pet.vitals.hp = getStat(pet, 'maxHp');
  }

  // ---------------------------------------------------------------- orders

  /** The locked target, or the creature nearest the crosshair, if the pet may go for it. */
  function pointedAt(player: Entity): Entity | null {
    const ok = (e: Entity): boolean => isAlive(e) && !!e.creature && e.creature.ownerId === null && !!e.combat && e.combat.team !== 'friendly';
    const locked = game.entities.get(player.combat?.targetId);
    if (locked && ok(locked)) return locked;
    const { aimOrigin: o, aimDir: a } = game.input;
    const len = Math.hypot(a.x, a.y, a.z) || 1;
    let best: Entity | null = null;
    let bestCos = POINT_COS;
    pointed.length = 0;
    game.entities.queryRadius(player.pos, POINT_RANGE, ok, pointed);
    for (const e of pointed) {
      const dx = e.pos.x - o.x;
      const dy = e.pos.y + (e.body ? e.body.height * 0.5 : 0.5) - o.y;
      const dz = e.pos.z - o.z;
      const d = Math.hypot(dx, dy, dz);
      // Close creatures cover more of the view, so they are easier to point at.
      const cos = (dx * a.x + dy * a.y + dz * a.z) / (d * len) + (e.body ? (e.body.radius / Math.max(1, d)) ** 2 * 0.5 : 0);
      if (cos <= bestCos || !game.world.lineOfSight(o, { x: e.pos.x, y: e.pos.y + (e.body ? e.body.height * 0.6 : 0.5), z: e.pos.z })) continue;
      best = e;
      bestCos = cos;
    }
    return best;
  }

  function cycleOrder(player: Entity): void {
    const record = find(current);
    if (!companion || !record) {
      if (record && record.recover > 0) toast(`${record.name} is still recovering (${Math.ceil(record.recover)}s).`, 'warn');
      else toast(records.length ? 'No companion is out. Hold the pet button to choose one.' : 'You have no companion yet. Offer a wild animal its favourite food.', 'info');
      return;
    }
    if (riding.mounted()) return;
    let next = NEXT_ORDER[companion.order()];
    let target: Entity | null = null;
    if (next === 'attack') {
      target = pointedAt(player);
      if (!target) next = 'follow';
    }
    api.order(player, next, target?.id);
  }

  function readPetButton(player: Entity, dt: number): void {
    const input = game.input;
    if (input.blocked) {
      petHeld = -1;
      return;
    }
    if (input.pressed.pet) petHeld = 0;
    if (petHeld < 0) return;
    if (!input.held.pet) {
      petHeld = -1;
      cycleOrder(player);
      return;
    }
    petHeld += dt;
    if (petHeld < PET.holdTime) return;
    petHeld = -1;
    openWindow();
  }

  const openWindow = (): void => game.events.emit('ui:open', { panel: 'companions', data: {} });

  function onInteract(ev: { player: Entity; focus: { type: string; kind: string; entityId?: number } }): void {
    if (ev.player !== game.player) return;
    if (ev.focus.kind === 'stable') openWindow();
    if (ev.focus.kind !== 'pet' || ev.focus.type !== 'entity') return;
    const e = game.entities.get(ev.focus.entityId);
    if (!e) return;
    if (e !== companion?.pet) taming.feed(ev.player, e);
    else if (strokeT <= 0) {
      strokeT = 1.2;
      if (e.visual && !e.visual.action) e.visual.action = { name: 'eat', t: 0, duration: 0.9 };
      const at = { x: e.pos.x, y: e.pos.y + (e.body?.height ?? 1), z: e.pos.z };
      game.events.emit('vfx', { name: 'sparkle', pos: at, color: 0xff7f9e });
      game.events.emit('sfx', { name: 'tame', pos: at, volume: 0.5, pitch: 1.2 });
    }
  }

  /** The companion can be petted when looked straight at, unless there is something else to interact with. */
  function offerStroke(player: Entity, pet: Entity): void {
    const a = game.input.aimDir;
    const dx = pet.pos.x - player.pos.x;
    const dy = pet.pos.y + (pet.body?.height ?? 1) * 0.5 - (player.pos.y + (player.body?.eyeHeight ?? 1.6));
    const dz = pet.pos.z - player.pos.z;
    const d = Math.hypot(dx, dy, dz);
    const calm = !riding.mounted() && !companion?.fighting() && Math.hypot(player.vel.x, player.vel.z) < 0.5;
    const looked = calm && d < 3 && d > 0.1 && (dx * a.x + dy * a.y + dz * a.z) / d > 0.95 && !otherFocus(player, pet);
    if (looked && !pet.interact) pet.interact = { kind: 'pet', prompt: `Pet ${pet.creature?.petName ?? pet.name}`, range: 3 };
    else if (!looked && pet.interact) pet.interact = undefined;
  }

  /** Someone to talk to, an animal to feed or a chest to open comes before stroking the pet. */
  function otherFocus(player: Entity, pet: Entity): boolean {
    if (game.focus && game.focus.entityId !== pet.id) return true;
    pointed.length = 0;
    game.entities.queryRadius(player.pos, 5, (e) => e !== pet && e.interact !== undefined, pointed);
    return pointed.length > 0;
  }

  // ---------------------------------------------------------------- the system

  const api: System & PetsApi = {
    name: 'pets',

    init(): void {
      const on = game.events;
      unsubs.push(
        on.on('combat:damage', onDamage),
        on.on('combat:death', onDeath),
        on.on('entity:added', ({ entity }) => companion?.meet(entity)),
        on.on('interact', onInteract),
        on.on('build:slept', rest),
        on.on('npc:rested', rest),
        on.on('player:died', () => riding.dismount()),
        on.on('player:levelUp', ({ player }) => refreshLevels(player)),
        on.on('player:classChanged', ({ player }) => refreshLevels(player)),
        game.npcs.addDialogProvider((npc) => npc.npc?.role === 'stablemaster'
          ? [{ id: 'pets:stable', label: records.length ? 'I want to see my companions.' : 'How do I befriend an animal?', icon: 'paw', order: 60, run: openWindow }]
          : []),
      );
      // Physics moves the mount after this system has run, so seating the rider needs a turn at the end of the tick.
      game.addSystem({ name: 'petRiding', update: () => riding.follow() });
    },

    update(dt: number): void {
      const player = game.player;
      if (!player?.player) return;
      for (const r of records) {
        if (r.recover <= 0) continue;
        r.recover = Math.max(0, r.recover - dt);
        if (r.recover === 0) toast(`${r.name} has recovered.`, 'good');
      }
      if (strokeT > 0) strokeT -= dt;
      taming.update(player, dt);
      if (game.time.tick % TAMING.refreshTicks === 0) {
        taming.refresh(player);
        if (companion) offerStroke(player, companion.pet);
      }

      // The entity can vanish (an unloaded save, a script): the record knows it should be out.
      const record = find(current);
      if (record && (!companion || companion.pet.removed)) {
        companion = null;
        respawnT -= dt;
        if (record.recover <= 0 && respawnT <= 0 && isAlive(player)) {
          respawnT = 0.5;
          riding.reset(player);
          if (bringOut(player, record) && savedOrder !== 'follow') companionOrder(savedOrder, null);
          savedOrder = 'follow';
        }
      }
      if (isAlive(player)) {
        if (!game.input.blocked && game.input.pressed.mount) api.toggleMount(player);
        readPetButton(player, dt);
      }
      if (riding.mounted()) riding.steer();
      if (!riding.mounted()) companion?.update(player, dt);
    },

    save(): PetsSave {
      const order = companion ? companion.order() : 'follow';
      const pet = companion?.pet;
      const out = find(current);
      if (out && pet?.vitals && isAlive(pet)) out.health = Math.min(1, pet.vitals.hp / getStat(pet, 'maxHp'));
      return { records, nextId, current, order: order === 'attack' ? 'follow' : order };
    },

    load(data: unknown): void {
      const saved = data as Partial<PetsSave> | null;
      records.length = 0;
      taming.clear();
      companion = null;
      respawnT = 0;
      if (Array.isArray(saved?.records)) records.push(...saved.records.filter((r) => creatures.has(r.creatureKey)));
      nextId = saved?.nextId ?? records.length + 1;
      current = saved?.current ?? null;
      savedOrder = saved?.order ?? 'follow';
      const player = game.player;
      riding.reset(player);
      // Companions are created afresh beside the player once the ground there exists, so drop the saved bodies.
      const ids = new Set(records.map((r) => r.entityId));
      for (const e of game.entities.ofKind('creature')) if (e.persistent && player && ids.has(e.id)) game.entities.remove(e);
      for (const r of records) r.entityId = null;
      if (player?.player) player.player.activePetId = null;
    },

    dispose(): void {
      for (const off of unsubs) off();
      unsubs.length = 0;
    },

    pets: (player) => (isLocal(player) ? records : []),
    active: (player) => (isLocal(player) && companion && !companion.pet.removed ? companion.pet : null),

    call(player: Entity, petId: string): boolean {
      const record = find(petId);
      if (!isLocal(player) || !record || !isAlive(player)) return false;
      if (record.recover > 0) {
        toast(`${record.name} needs another ${Math.ceil(record.recover)} seconds.`, 'warn');
        return false;
      }
      if (companion && current === petId) return true;
      if (companion) putAway(player);
      if (!bringOut(player, record)) return false;
      game.events.emit('sfx', { name: 'pet_call', pos: player.pos });
      return true;
    },

    dismiss(player: Entity): void {
      if (isLocal(player)) putAway(player);
    },

    order(player: Entity, order: PetOrder, targetId?: number): void {
      const record = find(current);
      if (!isLocal(player) || !companion || !record) return;
      const target = order === 'attack' ? game.entities.get(targetId) : undefined;
      if (order === 'attack' && (!target?.creature || target.creature.ownerId !== null || target.combat?.team === 'friendly')) return;
      companionOrder(order, target?.id ?? null);
      game.events.emit('sfx', { name: 'pet_call', pos: player.pos, pitch: order === 'stay' ? 0.85 : order === 'attack' ? 1.2 : 1 });
      toast(ORDER_TEXT[order](record.name));
    },

    tameProgress: (_player, creature) => taming.progress(creature),
    isMounted: (player) => isLocal(player) && riding.mounted(),

    toggleMount(player: Entity): boolean {
      if (!isLocal(player)) return false;
      if (riding.mounted()) {
        riding.dismount();
        return false;
      }
      const blocker = api.rideBlocker(player);
      if (blocker || !companion) {
        if (blocker) toast(blocker, 'warn');
        game.events.emit('sfx', { name: 'ui_error', volume: 0.5 });
        return false;
      }
      const pet = companion.pet;
      companion.setOrder('follow', null);
      companion.rest();
      const away = Math.hypot(pet.pos.x - player.pos.x, pet.pos.y - player.pos.y, pet.pos.z - player.pos.z);
      if (away > RIDE.reach && pet.body) {
        game.physics.teleport(pet, spotNear(game, player, pet.body, 1 + pet.body.radius, player.yaw - Math.PI / 2, false));
        game.events.emit('sfx', { name: 'pet_call', pos: player.pos });
      }
      riding.mount(player, pet, companion.def);
      return true;
    },

    rename(player: Entity, petId: string, name: string): void {
      const record = find(petId);
      const clean = cleanPetName(name, PET_NAME_MAX);
      if (!isLocal(player) || !record || !clean) return;
      record.name = clean;
      if (!companion || current !== petId) return;
      companion.pet.name = clean;
      if (companion.pet.creature) companion.pet.creature.petName = clean;
      companion.pet.interact = undefined;
    },

    release(player: Entity, petId: string): boolean {
      const at = records.findIndex((r) => r.petId === petId);
      if (!isLocal(player) || at < 0) return false;
      const record = records[at] as PetRecord;
      if (current === petId) putAway(player);
      records.splice(at, 1);
      toast(`${record.name} returns to the wild.`);
      return true;
    },

    currentOrder: () => companion?.order() ?? 'follow',

    rideBlocker(player: Entity): string | null {
      if (game.progression.unlockTier(player, 'mount') < 1) return 'You have not learned to ride yet. Free two lands from their Wardens and the beacons will teach you.';
      const record = find(current);
      if (!companion || !record) return record && record.recover > 0 ? `${record.name} is still recovering.` : 'No companion is out for you to ride.';
      if (!companion.def.tame?.mountable) return `${record.name} cannot carry a rider.`;
      const body = player.body;
      if (!isAlive(player) || !body || (player.combat && player.combat.stagger > 0)) return 'You cannot mount right now.';
      if (body.mode === 'swim' || body.inWater && body.submerged) return 'You cannot mount in deep water.';
      if (body.mode !== 'walk' || (!body.onGround && body.airTime > 0.35)) return 'You need solid ground under your feet to mount.';
      return null;
    },

    taming: (player) => taming.view(player),
    hasMet: (player, key) => taming.hasMet(player, key),
    foodKnown: (player, key) => taming.foodKnown(player, key),
  };

  function companionOrder(order: PetOrder, targetId: number | null): void {
    if (!companion) return;
    if (order === 'stay' && riding.mounted()) riding.dismount();
    companion.setOrder(order, targetId);
  }

  /** The owner's level is the ceiling: stored XP may turn into levels, and a class change moves the fighting level. */
  function refreshLevels(player: Entity): void {
    if (!isLocal(player)) return;
    for (const r of records) grow(player, r);
    const record = find(current);
    if (companion && record) applyStats(companion.pet, record, companion.def);
  }

  return api;
}
