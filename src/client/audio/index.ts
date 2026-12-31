import type { SfxName } from '../../core/event-types';
import type { Game } from '../../core/game';
import type { Vec3 } from '../../core/math';
import type { Client } from '../app';
import type { BusLevels } from './bus';
import { AudioEngine, CENTRED, type Placement } from './engine';
import { attenuation, panFor, volumeCurve } from './maths';
import type { StingerKey } from './music/compose';
import { SceneProbe } from './probe';
import { type Scene, createScene } from './scene';
import { NEUTRAL_BLIP, SFX, isKnownSfx, sourcePitch } from './sfx';
import type { AudioApi, AudioStats, OfflineRequest, PlayOptions } from './types';
import { CueLog, MAX_VOICES, RateLimiter } from './voices';

/** The scene is read, and the ambience follows it, this often. */
const SCENE_SECONDS = 0.25;
/** Mix levels of the buses at full volume. */
const MUSIC_LEVEL = 0.48;
const AMBIENCE_LEVEL = 1.2;
/** While the game is paused. */
const PAUSED_MUSIC = 0.4;
const PAUSED_AMBIENCE = 0.25;
const LEVEL_FADE_SECONDS = 0.3;
const OFFLINE_RATE = 44100;
/** Cues whose pitch belongs to the creature that makes them. */
const CREATURE_VOICES = new Set<string>(['creature_growl', 'creature_hurt', 'creature_death']);
/** Hits that take less of a creature's health than this only sometimes make it cry out. */
const CRY_SHARE = 0.12;

const titleScene = (): Scene => ({ ...createScene(), biomeMood: 'title' });

export function createAudio(client: Client): AudioApi {
  const born = performance.now();
  const { settings } = client;
  const log = new CueLog();
  const limiter = new RateLimiter();
  const probe = new SceneProbe(client);
  const title = titleScene();
  const warned = new Set<string>();
  let ctx: AudioContext | null = null;
  let engine: AudioEngine | null = null;
  let game: Game | null = null;
  let unsubs: Array<() => void> = [];
  /** Audio time of the last look at the scene. */
  let sceneAt = -Infinity;
  let paused = false;
  let armed = false;
  let suspendTimer = 0;
  /** No sound from here on: the browser has no audio, or the client is gone. */
  let silent = false;
  const place: Placement = { gain: 1, pan: 0, distance: 0 };

  // ---------------------------------------------------------------- context

  function unlock(): void {
    if (silent || typeof AudioContext === 'undefined') return;
    if (!ctx) {
      try {
        ctx = new AudioContext({ latencyHint: 'interactive' });
      } catch (err) {
        console.warn('[audio] no sound: the browser refused an audio context', err);
        disarm();
        silent = true;
        return;
      }
      engine = new AudioEngine(ctx, (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0);
      engine.setLevels({ master: 0, music: 0, effects: 0, ambience: 0 }, 0);
      ctx.addEventListener('statechange', onStateChange);
      applyLevels();
    }
    if (ctx.state !== 'running' && !document.hidden) void ctx.resume().catch(() => arm());
  }

  /** Browsers may take the context away (a phone call, a headset change): the next gesture gets it back. */
  function onStateChange(): void {
    if (ctx?.state === 'running') disarm();
    else if (!silent && !document.hidden) arm();
  }

  function arm(): void {
    if (armed) return;
    armed = true;
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  function disarm(): void {
    armed = false;
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  }

  /** A hidden tab draws no frames, so nothing would keep the music going: fade out, then sleep. */
  function onVisibility(): void {
    if (!ctx || !engine) return;
    window.clearTimeout(suspendTimer);
    applyLevels();
    if (document.hidden) {
      engine.stopWorldVoices();
      suspendTimer = window.setTimeout(() => void ctx?.suspend().catch(() => undefined), LEVEL_FADE_SECONDS * 1500);
    } else {
      unlock();
    }
  }

  // ---------------------------------------------------------------- levels

  function levels(): BusLevels {
    return {
      master: document.hidden ? 0 : volumeCurve(settings.masterVolume), music: volumeCurve(settings.musicVolume) * MUSIC_LEVEL * (paused ? PAUSED_MUSIC : 1),
      effects: volumeCurve(settings.sfxVolume), ambience: AMBIENCE_LEVEL * (paused ? PAUSED_AMBIENCE : 1),
    };
  }

  function applyLevels(): void {
    engine?.setLevels(levels(), LEVEL_FADE_SECONDS);
  }

  // ---------------------------------------------------------------- cues

  /** Where a world position is for the listener: the camera, looking along the view. */
  function locate(pos: Vec3): Placement {
    const { camera } = client.render.ctx;
    const dx = pos.x - camera.position.x;
    const dy = pos.y - camera.position.y;
    const dz = pos.z - camera.position.z;
    const right = camera.matrixWorld.elements;
    place.distance = Math.hypot(dx, dy, dz);
    place.gain = attenuation(place.distance);
    place.pan = panFor(dx, dy, dz, right[0], right[1], right[2]);
    return place;
  }

  function play(name: SfxName, opts?: PlayOptions): void {
    let recipe = NEUTRAL_BLIP;
    if (isKnownSfx(name)) recipe = SFX[name];
    else if (!warned.has(name)) {
      warned.add(name);
      console.warn(`[audio] unknown sound "${name}"`);
    }
    let played = false;
    if (engine && ctx?.state === 'running' && (recipe.ui || !paused) && !document.hidden) {
      const at = opts?.pos ? locate(opts.pos) : CENTRED;
      const volume = Math.max(0, Math.min(1.5, opts?.volume ?? 1));
      const pitch = (opts?.pitch ?? 1) * (opts?.source ? sourcePitch(opts.source) : 1);
      if (at.gain > 0 && limiter.allow(name, recipe.gap, volume * at.gain, ctx.currentTime)) played = engine.playCue(recipe, volume, pitch, at);
    }
    log.push(name, (performance.now() - born) / 1000, played);
  }

  /** Creature cues carry only a position: the creature standing there lends its voice. */
  function creaturePitch(g: Game, pos: Vec3): number {
    const e = g.entities.nearest(pos, 1.5, (c) => c.kind === 'creature');
    return e ? sourcePitch(e.def, e.body?.height) : 1;
  }

  function stinger(key: StingerKey): void {
    if (ctx?.state === 'running') engine?.music.playStinger(key);
  }

  function subscribe(g: Game): void {
    const { events } = g;
    unsubs = [
      events.on('sfx', (cue) => {
        if (cue.pos && CREATURE_VOICES.has(cue.name)) play(cue.name, { pos: cue.pos, volume: cue.volume, pitch: (cue.pitch ?? 1) * creaturePitch(g, cue.pos) });
        else play(cue.name, cue);
      }),
      events.on('combat:damage', ({ target, amount, killed, dot, blocked }) => {
        if (target.kind !== 'creature' || killed || dot || blocked || !target.vitals) return;
        const heavy = amount >= (target.stats?.final.maxHp ?? 0) * CRY_SHARE;
        if (heavy || Math.random() < 0.3) play('creature_hurt', { pos: target.pos, volume: heavy ? 0.9 : 0.6, pitch: sourcePitch(target.def, target.body?.height) });
      }),
      events.on('player:levelUp', () => stinger('levelup')),
      events.on('player:discovered', () => stinger('discover')),
      events.on('player:died', () => stinger('death')),
      events.on('quest:completed', () => stinger('quest')),
      events.on('land:liberated', () => stinger('liberated')),
    ];
  }

  function unsubscribe(): void {
    for (const off of unsubs) off();
    unsubs = [];
  }

  // ---------------------------------------------------------------- api

  arm();
  document.addEventListener('visibilitychange', onVisibility);

  return {
    unlock,
    play,
    applySettings: applyLevels,

    onGameStart(g): void {
      unsubscribe();
      game = g;
      probe.reset();
      sceneAt = -Infinity;
      subscribe(g);
      engine?.music.reset();
    },

    onGameEnd(): void {
      unsubscribe();
      game = null;
      sceneAt = -Infinity;
      engine?.stopWorldVoices();
      engine?.music.reset();
    },

    update(): void {
      if (!engine || ctx?.state !== 'running') return;
      const now = ctx.currentTime;
      const pause = game?.paused === true;
      if (pause !== paused) {
        paused = pause;
        applyLevels();
        if (paused) engine.stopWorldVoices();
      }
      if (now - sceneAt >= SCENE_SECONDS && !paused) {
        const dt = Math.min(1, now - sceneAt);
        sceneAt = now;
        const scene = !game ? title : client.state === 'playing' ? probe.read(game, dt) : null;
        engine.follow(scene, now, dt);
      }
      engine.advance(now);
    },

    stats(): AudioStats {
      const director = engine?.music.director;
      if (engine && ctx) engine.voices.sweep(ctx.currentTime);
      const ambience: Record<string, number> = {};
      for (const [key, level] of Object.entries(engine?.ambience.levels ?? {})) if (level > 0) ambience[key] = level;
      const now = levels();
      return {
        running: ctx?.state === 'running', voices: engine?.voices.voices.length ?? 0, maxVoices: MAX_VOICES,
        music: {
          state: director?.state ?? 'off', mood: director?.mood ?? null, night: director?.night ?? false,
          bars: director?.bars ?? 0, stinger: engine && ctx ? engine.music.runningStinger(ctx.currentTime) : null,
        },
        ambience, buses: { ...now, ambience: now.ambience * now.effects }, cueLog: log.list(),
      };
    },

    async renderOffline(req: OfflineRequest): Promise<AudioBuffer> {
      const offline = new OfflineAudioContext(2, Math.ceil(req.seconds * OFFLINE_RATE), OFFLINE_RATE);
      const studio = new AudioEngine(offline, req.seed ?? 1);
      studio.setLevels(levels(), 0);
      const scene: Scene = { ...createScene(), biomeMood: req.mood, settlement: req.mood === 'hearth', underground: req.mood === 'deep' ? 1 : 0, night: req.night ?? false, threat: req.threat ?? 'none' };
      if (req.music !== false) studio.music.director.reset(0, 0);
      for (let t = 0; t < req.seconds; t += SCENE_SECONDS) {
        studio.follow(req.ambience ? scene : null, t, SCENE_SECONDS);
        if (req.music !== false) studio.music.advance(t, { mood: req.mood, night: scene.night, threat: scene.threat });
      }
      for (const cue of req.cues ?? []) studio.playCue(isKnownSfx(cue.name) ? SFX[cue.name] : NEUTRAL_BLIP, cue.volume ?? 1, cue.pitch ?? 1, CENTRED, cue.at);
      return offline.startRendering();
    },

    dispose(): void {
      silent = true;
      unsubscribe();
      disarm();
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearTimeout(suspendTimer);
      if (ctx) {
        ctx.removeEventListener('statechange', onStateChange);
        if (ctx.state !== 'closed') void ctx.close().catch(() => undefined);
      }
      ctx = null;
      engine = null;
    },
  };
}
