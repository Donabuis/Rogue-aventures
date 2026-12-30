import * as THREE from 'three';
import { BLOCK_BY_ID, BLOCK_SOLID } from '../../../content/blocks';
import { TICK_DT } from '../../../core/constants';
import type { Entity } from '../../../core/entity';
import type { VfxCue } from '../../../core/event-types';
import type { GameEvents } from '../../../core/events';
import type { Game } from '../../../core/game';
import { GOLD_KEY } from '../../../sim/items/types';
import { type RenderContext, entityRenderPos } from '../core';
import { Ambient } from './ambient';
import { Arcs } from './arcs';
import { Auras } from './auras';
import { type CueSink, playCue } from './cues';
import { Emitter } from './emitters';
import { ParticleRenderer } from './particle-mesh';
import { ParticlePool } from './particles';
import { Projectiles } from './projectiles';
import { Streams } from './streams';
import { Decals } from './telegraphs';
import { TextRenderer } from './text';
import { TEXT_CRIT, TEXT_DOT, TEXT_GOLD, TEXT_HEAL, TEXT_HIT, TEXT_HURT, TEXT_LABEL, TEXT_MUTED, TEXT_XP, TextPool } from './text-model';
import type { FxApi, FxStats } from './types';
import { FxRandom } from './util';

export type { FxApi, FxStats } from './types';

const MAX_PARTICLES = 4000;
/** Cubes that can be submitted for a single frame (shells, stun stars, vines, projectile glows). */
const MAX_FRAME_CUBES = 384;
/** Cues, combat text, auras and projectile trails farther than this from the camera are not drawn, in blocks. */
const CUE_RANGE = 80;
const TEXT_RANGE = 46;
const AURA_RANGE = 40;
const PROJECTILE_RANGE = 70;
/** The particle origin follows the camera in steps of this size, keeping 32-bit positions precise. */
const REBASE_DISTANCE = 128;
/** Height above an entity's head of the words and gains shown there, in blocks: each kind has its own row above the damage numbers. */
const WORD_HEIGHT = 0.55;
const GOLD_HEIGHT = 0.95;
const XP_HEIGHT = 1.3;
/** The longest step effects take in one frame, in seconds. */
const MAX_STEP = 0.1;

type Unsubscribe = () => void;

/**
 * The effects layer. One pooled particle system, ground decals for telegraphs, slash crescents and
 * floating combat text, driven by the game's events and by the state of nearby entities.
 *
 * Effects run on the game clock: they freeze while the game is paused and telegraphs stay in step
 * with the windups they announce.
 */
export function createFxLayer(ctx: RenderContext): FxApi {
  const rng = new FxRandom(0x51f15e);
  const pool = new ParticlePool(MAX_PARTICLES, rng);
  const emit = new Emitter(pool, rng);
  const renderer = new ParticleRenderer(pool, MAX_FRAME_CUBES);
  const decals = new Decals(emit);
  const arcs = new Arcs();
  const streams = new Streams(emit);
  const auras = new Auras(emit, renderer);
  const projectiles = new Projectiles(emit, renderer);
  const ambient = new Ambient(emit);
  const texts = new TextPool();
  let textRenderer: TextRenderer | null = null;

  const root = new THREE.Group();
  root.name = 'fx';
  root.visible = false;
  root.add(renderer.mesh, decals.group, arcs.group);
  ctx.scene.add(root);

  const stats: FxStats = { particles: 0, drawn: 0, decals: 0, streams: 0, texts: 0, lastMs: 0, averageMs: 0 };
  const scratch = new THREE.Vector3();
  let game: Game | null = null;
  let unsubscribe: Unsubscribe[] = [];
  /** Game time, including the fraction of the tick being rendered, at the last update. */
  let clock = 0;

  const camera = ctx.camera.position;
  const within = (x: number, y: number, z: number, range: number): boolean => {
    const dx = x - camera.x;
    const dy = y - camera.y;
    const dz = z - camera.z;
    return dx * dx + dy * dy + dz * dz <= range * range;
  };
  const solidAt = (x: number, y: number, z: number): boolean => (game ? game.world.isSolid(Math.floor(x), Math.floor(y), Math.floor(z)) : false);

  const sink: CueSink = {
    emit,
    decal(mode, shape, x, y, z, dx, dz, radius, halfAngle, length, duration, color, entityId) {
      // The cue's own tick, not the last frame: the fill then completes on the tick the attack lands.
      decals.add(mode, shape, x, y, z, dx, dz, radius, halfAngle, length, duration, color, entityId, game ? game.time.elapsed : clock);
    },
    arc(x, y, z, dx, dz, radius, angle, color, duration) {
      arcs.add(x, y, z, dx, dz, radius, angle, color, duration);
    },
    label(x, y, z, text, color, scale) {
      texts.add(TEXT_LABEL, x, y, z, text, color, scale);
    },
    stream(kind, x, y, z, dx, dz, radius, length, duration, color, scale, entityId) {
      streams.add(kind, x, y, z, dx, dz, radius, length, duration, color, scale, entityId >= 0 && game ? game.entities.get(entityId) : undefined);
    },
    blockColor(blockId, top) {
      const def = blockId > 0 ? BLOCK_BY_ID[blockId] : undefined;
      if (!def) return -1;
      return top && def.colorTop !== undefined ? def.colorTop : def.color;
    },
    groundColor(x, y, z) {
      if (!game) return -1;
      const bx = Math.floor(x);
      const bz = Math.floor(z);
      for (let by = Math.floor(y + 0.5), end = by - 4; by > end; by--) {
        const id = game.world.getBlock(bx, by, bz);
        if (BLOCK_SOLID[id] !== 1) continue;
        const def = BLOCK_BY_ID[id];
        return def ? (def.colorTop ?? def.color) : -1;
      }
      return -1;
    },
  };

  const play = (cue: VfxCue): void => {
    if (game && within(cue.pos.x, cue.pos.y, cue.pos.z, CUE_RANGE)) playCue(sink, cue);
  };

  /** Where combat text for an entity appears: just above its head. */
  const overhead = (e: Entity, out: THREE.Vector3): THREE.Vector3 => out.set(e.pos.x, e.pos.y + (e.body ? e.body.height : 1) + 0.15, e.pos.z);

  function onDamage(ev: GameEvents['combat:damage']): void {
    const target = ev.target;
    auras.hit(target.id);
    const at = overhead(target, scratch);
    if (!within(at.x, at.y, at.z, TEXT_RANGE)) return;
    if (ev.blocked) texts.add(TEXT_MUTED, at.x, at.y + WORD_HEIGHT, at.z, 'Blocked');
    if (ev.amount < 0.5) return;
    const kind = ev.dot ? TEXT_DOT : target === game?.player ? TEXT_HURT : ev.crit ? TEXT_CRIT : TEXT_HIT;
    texts.addAmount(kind, at.x, at.y, at.z, ev.amount, target.id);
  }

  function onHeal(ev: GameEvents['combat:heal']): void {
    const at = overhead(ev.target, scratch);
    if (ev.amount >= 0.5 && within(at.x, at.y, at.z, TEXT_RANGE)) texts.addAmount(TEXT_HEAL, at.x, at.y, at.z, ev.amount, ev.target.id);
  }

  function onEvade(ev: GameEvents['combat:evade']): void {
    const at = overhead(ev.entity, scratch);
    if (within(at.x, at.y, at.z, TEXT_RANGE)) texts.add(TEXT_MUTED, at.x, at.y + WORD_HEIGHT, at.z, 'Dodged');
  }

  function onXp(ev: GameEvents['player:xp']): void {
    if (ev.amount < 0.5) return;
    const at = overhead(ev.player, scratch);
    texts.addAmount(TEXT_XP, at.x, at.y + XP_HEIGHT, at.z, ev.amount, ev.player.id);
  }

  function onPickup(ev: GameEvents['item:pickup']): void {
    if (ev.stack.key !== GOLD_KEY || ev.entity !== game?.player) return;
    const at = overhead(ev.entity, scratch);
    texts.addAmount(TEXT_GOLD, at.x, at.y + GOLD_HEIGHT, at.z, ev.stack.count, ev.entity.id);
  }

  function onRemoved(ev: GameEvents['entity:removed']): void {
    const e = ev.entity;
    if (e.kind === 'projectile' && within(e.pos.x, e.pos.y, e.pos.z, PROJECTILE_RANGE)) projectiles.impact(e);
  }

  function reset(): void {
    pool.clear();
    decals.clear();
    arcs.clear();
    streams.clear();
    auras.clear();
    texts.clear();
    if (textRenderer) textRenderer.mesh.visible = false;
    root.visible = false;
  }

  return {
    name: 'fx',

    onGameStart(started: Game): void {
      game = started;
      clock = started.time.elapsed;
      if (!textRenderer) {
        textRenderer = new TextRenderer();
        root.add(textRenderer.mesh);
      }
      const events = started.events;
      unsubscribe = [
        events.on('vfx', play), events.on('combat:damage', onDamage), events.on('combat:heal', onHeal), events.on('combat:evade', onEvade),
        events.on('player:xp', onXp), events.on('item:pickup', onPickup), events.on('entity:removed', onRemoved),
      ];
    },

    onGameEnd(): void {
      for (const off of unsubscribe) off();
      unsubscribe = [];
      game = null;
      reset();
    },

    update(_dt: number): void {
      if (!game) return;
      const started = performance.now();
      root.visible = true;

      // While paused only ticks run by hand (tests, debugging) move the clock.
      const now = game.time.elapsed + (game.paused ? 0 : ctx.alpha * TICK_DT);
      const dt = Math.min(MAX_STEP, Math.max(0, now - clock));
      clock = now;

      if (Math.abs(camera.x - pool.originX) > REBASE_DISTANCE || Math.abs(camera.z - pool.originZ) > REBASE_DISTANCE) {
        pool.rebase(Math.floor(camera.x), 0, Math.floor(camera.z));
      }

      renderer.begin();
      streams.update(dt, game, ctx.alpha);
      auras.update(dt);
      const all = game.entities.all();
      for (let i = 0; i < all.length; i++) {
        const e = all[i] as Entity;
        if (e.removed) continue;
        const projectile = e.kind === 'projectile';
        if (!projectile && !(e.combat && e.combat.statuses.length > 0)) continue;
        const pos = entityRenderPos(e, ctx.alpha, scratch);
        if (projectile) {
          if (within(pos.x, pos.y, pos.z, PROJECTILE_RANGE)) projectiles.draw(e, pos.x, pos.y, pos.z, dt, ctx.time);
        } else if (!(e.visual && e.visual.hidden) && within(pos.x, pos.y, pos.z, AURA_RANGE)) {
          auras.entity(e, pos.x, pos.y, pos.z, dt, ctx.time);
        }
      }
      if (dt > 0) {
        ctx.camera.getWorldDirection(scratch);
        ambient.update(dt, game, ctx.env, ctx.client.settings.quality, camera.x, camera.y, camera.z, Math.atan2(scratch.z, scratch.x));
        pool.update(dt, solidAt, ctx.env.wind.x, ctx.env.wind.y);
        arcs.update(dt);
        texts.update(dt);
      }
      decals.update(now, ctx.time, game, ctx.alpha);
      if (textRenderer) textRenderer.update(texts, camera, pool.originX, pool.originY, pool.originZ);
      renderer.flush(ctx.env, camera);

      stats.particles = pool.count;
      stats.drawn = renderer.drawn;
      stats.decals = decals.shown;
      stats.streams = streams.active;
      stats.texts = texts.count;
      stats.lastMs = performance.now() - started;
      stats.averageMs += (stats.lastMs - stats.averageMs) * 0.1;
    },

    dispose(): void {
      for (const off of unsubscribe) off();
      unsubscribe = [];
      game = null;
      ctx.scene.remove(root);
      renderer.dispose();
      decals.dispose();
      arcs.dispose();
      textRenderer?.dispose();
    },

    play,
    stats: () => stats,
  };
}
