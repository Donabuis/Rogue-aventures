import * as THREE from 'three';
import { CHUNK_SIZE, SEA_LEVEL } from '../../../core/constants';
import type { Game } from '../../../core/game';
import { B } from '../../../content/blocks';
import { biomes } from '../../../content/index';
import type { RenderContext } from '../core';
import { type AerialState, installAerialPerspective, writeAerial } from './aerial';
import { CLOUD_CELL, CLOUD_HEIGHT, CLOUD_WRAP_CELLS, createCloudLayers } from './clouds';
import { applyWeatherToGrading, createGrading, easeExposure, exposureFor, gradingAt, skyCover } from './grading';
import { liquidAt } from './liquid';
import { createLocalLights } from './local-lights';
import { createPrecipitation } from './precipitation';
import { SHADOW_TIERS, createShadowRig } from './shadows';
import { createSkyDome } from './sky';
import {
  type Rgb, applyWeatherToSky, celestialDirections, createSkyColors, mixRgb, moonLit, setHex, skyColors, toHex,
} from './sky-model';
import type { AtmosphereApi, FrameLook, ShadowInfo, WeatherKind, WeatherState } from './types';
import {
  LIGHTNING_SLOT_SECONDS, type ParticleKind, WEATHER_LOOKS, fairCloudCover, isPrecipitation, lightningStrike, weatherAt, weatherStream,
} from './weather';

/** Sky and fog hints, weather weights and wind when no game is running (the title screen): a fair meadow morning. */
const TITLE_SKY_TINT = 0x7fb4ee;
const TITLE_FOG = 0xbfd8ee;
const TITLE_DAY_TIME = 0.4;
const NO_WEATHER: Readonly<Record<string, number>> = { clear: 1 };

/** Seconds for the look of the weather, and for the tints of a land, to close most of the gap to their target. */
const WEATHER_BLEND_SECONDS = 4;
const BIOME_BLEND_SECONDS = 2.5;
/** The land under the player is looked up again after this many seconds, or sooner after a jump. */
const ZONE_POLL_SECONDS = 0.4;
/** A move of this many blocks within a frame is a teleport: the tints of the new land apply at once. */
const TELEPORT_BLOCKS = 48;
/** The fog ends this far inside the view range, which is where the loaded terrain is sure to reach. */
const FOG_MARGIN = CHUNK_SIZE;
/** Weather fog is measured against at most this range, so it stays thick with a long view distance. */
const WEATHER_FOG_RANGE = 224;
const UNDERWATER_FOG_FAR = 26;
const WATER_TINT = 0x1c6c86;
const LAVA_TINT = 0xd8501a;
/** Blocks per second the clouds travel per unit of wind. */
const CLOUD_SPEED = 6;
const CLOUD_PERIOD = CLOUD_CELL * CLOUD_WRAP_CELLS;
/** The directional light never comes from lower than this, so it cannot light the ground from below. */
const MIN_LIGHT_HEIGHT = 0.14;
/** Distance in blocks at which the thin haze of clear air hides about two thirds of what is behind it. */
const HAZE_DISTANCE = 640;
/** With distant terrain drawn the air is this much clearer: the haze distance as a share of its range, so its hills stand out in layers. */
const HAZE_FAR_SHARE = 0.68;
/** With distant terrain drawn, the closing wall of haze starts this share of the way to its far edge. */
const FAR_WALL_START = 0.5;
/** Ground mist: density per block at its base (sea level) when it is thickest, and the height over which it thins out. */
const MIST_DENSITY = 0.012;
const MIST_HEIGHT = 12;
/** The cover above the camera is sampled again after this many seconds. */
const COVER_POLL_SECONDS = 0.2;
/**
 * Levels on screen relative to a block's own colour: self-lit blocks, torchlight at its source, and
 * the faint light that reaches everywhere. They do not follow the exposure, so lanterns and their
 * pools of light are as bright on screen in a cave at noon as outdoors at midnight.
 */
const GLOW_LEVEL = 1.42;
const BLOCK_LIGHT_LEVEL = { r: 1.75, g: 1.02, b: 0.44 };
const MIN_LIGHT_LEVEL = 0.04;
/** Brightness of the sun's and the moon's disc relative to a sunlit white wall: far over 1, so the sun blooms. */
const SUN_DISC = 12;
const MOON_DISC = 1.45;
/** The clear day sky shines this much brighter than its authored colours, so clouds and horizon stay luminous after tone mapping. */
const DAY_SKY_LIFT = 1.22;
/** Lowest ground that can still show above the haze: view directions steeper than towards it at the end of the haze meet only terrain. */
const LOWEST_GROUND = 40;
/** How much brighter than its colour suggests snow and sand read, by biome mood, for the exposure. */
const BRIGHT_LANDS: Readonly<Record<string, number>> = { snow: 1, desert: 0.75 };

/** Intensity of the full moon as the main light, as the sky model has it deep in the night. */
const MOON_LIGHT_FULL = 0.62;

const QUALITY: Record<'low' | 'medium' | 'high', { cloudLayers: number; particles: number; localLights: number }> = {
  low: { cloudLayers: 1, particles: 0.4, localLights: 0 },
  medium: { cloudLayers: 2, particles: 0.7, localLights: 1 },
  high: { cloudLayers: 3, particles: 1, localLights: 3 },
};

const smooth = (e0: number, e1: number, x: number): number => {
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
};

/** Brightness of a lightning flash by its age in seconds: two quick pulses and a fading afterglow. */
function flashAt(age: number): number {
  if (age < 0.07) return 1;
  if (age < 0.13) return 0.25;
  if (age < 0.21) return 0.8;
  return Math.max(0, 0.8 * (1 - (age - 0.21) / 0.4));
}

/** The cold white of a lightning flash, added to a sky colour. */
function brighten(c: Rgb, amount: number): void {
  c.r = Math.min(1, c.r + 0.78 * amount);
  c.g = Math.min(1, c.g + 0.82 * amount);
  c.b = Math.min(1, c.b + amount);
}

/**
 * The atmosphere layer: sky dome, sun, moon, stars, clouds, aerial perspective, the scene's two
 * global lights with their shadows, and the weather. Fills `ctx.env` every frame. See AtmosphereApi.
 */
export function createAtmosphereLayer(ctx: RenderContext): AtmosphereApi {
  installAerialPerspective();
  const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x8a7a5a, 1.1);
  const sun = new THREE.DirectionalLight(0xfff2d9, 1.6);
  const localLights = createLocalLights(ctx.scene);
  const shadowRig = createShadowRig(ctx.renderer, sun);
  const fog = new THREE.Fog(0xbfd8ee, 80, 220);
  const background = new THREE.Color(0xbfd8ee);
  const dome = createSkyDome();
  const clouds = createCloudLayers();
  const rain = createPrecipitation();
  // A wash over the whole view while the camera is in a liquid; the fog alone leaves what is close untinted.
  const washMaterial = new THREE.MeshBasicMaterial({ color: WATER_TINT, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false });
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), washMaterial);
  wash.position.z = -0.2;
  wash.scale.setScalar(4);
  wash.renderOrder = 1000;
  wash.frustumCulled = false;
  wash.visible = false;
  ctx.camera.add(wash);
  ctx.scene.add(hemi, sun, sun.target, dome.mesh, clouds.group, rain.mesh);
  ctx.scene.fog = fog;
  ctx.scene.background = background;

  const sky = createSkyColors();
  const grading = createGrading();
  const frameLook: FrameLook = { ...createGrading(), shadowTint: { r: 1, g: 1, b: 1 }, highlightTint: { r: 1, g: 1, b: 1 }, liquid: { r: 0, g: 0, b: 0 }, submerged: 0 };
  const shadowInfo: ShadowInfo = { active: false, mapSize: 0, radius: 0 };
  const aerial: AerialState = {
    horizon: new THREE.Color(), zenith: new THREE.Color(), glow: new THREE.Color(), anti: new THREE.Color(), antiAmount: 0,
    sunDir: new THREE.Vector3(0, 1, 0), wallNear: 80, wallFar: 220, hazeDistance: HAZE_DISTANCE, mistDensity: 0, mistHeight: MIST_HEIGHT, mistBase: SEA_LEVEL,
  };
  const color = new THREE.Color();
  const state: WeatherState = { kind: 'clear', intensity: 0 };
  let game: Game | null = null;
  let forced: WeatherKind | null = null;
  /** Skip the blends on the next update: a new game, a teleport, or an instant weather change. */
  let snapWeather = true;
  let snapBiome = true;

  // The land under the player.
  let stream = 0;
  let weights: Readonly<Record<string, number>> = NO_WEATHER;
  let zonePoll = 0;
  let lastX = 0;
  let lastZ = 0;
  const targetTint: Rgb = setHex({ r: 0, g: 0, b: 0 }, TITLE_SKY_TINT);
  const targetFog: Rgb = setHex({ r: 0, g: 0, b: 0 }, TITLE_FOG);
  const biomeTint: Rgb = { ...targetTint };
  const biomeFog: Rgb = { ...targetFog };
  /** How bright the land reads (snow, sand) and how damp its air is, as targets and eased. */
  let targetBright = 0;
  let targetDamp = 0.6;
  let bright = 0;
  let damp = 0.6;
  /** Share of the sky above the camera that is hidden by a roof, a canopy or rock. */
  let coverTarget = 0;
  let cover = 0;
  let coverPoll = 0;
  let exposure = 1;

  // The look of the weather right now, following the weather state.
  const clear = WEATHER_LOOKS.clear;
  const look = { cloud: clear.cloud, dim: 0, fogFar: 1, fogNear: clear.fogNear, wind: clear.wind, tintAmount: 0, precipitation: 0 };
  const lookTint: Rgb = { r: 1, g: 1, b: 1 };
  const kindTint: Rgb = { r: 1, g: 1, b: 1 };
  let particleKind: ParticleKind = 'none';
  let particleAmount = 0;
  let windX = 0.3;
  let windZ = 0.15;
  let cloudX = 0;
  let cloudZ = 0;
  /** 0 in the air .. 1 with the camera in a liquid, and that liquid's tint. */
  let submerged = 0;
  const liquidTint: Rgb = setHex({ r: 0, g: 0, b: 0 }, WATER_TINT);

  let lightningSlot = -1;
  let flashAge = Infinity;
  let thunderIn = -1;
  let thunderVolume = 1;

  const celestial = new Float32Array(6);
  const lightDir = new THREE.Vector3();
  const scratch: Rgb = { r: 0, g: 0, b: 0 };

  const blockAt = (x: number, y: number, z: number): number => (game ? game.world.getBlock(x, y, z) : 0);
  const columnTop = (x: number, z: number): number => (game ? game.world.topSolidY(x, z) : -1);

  /** Find the land under the player and what it means for the sky and the weather. */
  function locate(g: Game, x: number, z: number): void {
    const zone = g.world.generator.zoneAt(Math.floor(x), Math.floor(z));
    const biome = biomes.find(zone.biome);
    stream = weatherStream(g.seed, zone.id);
    weights = biome?.weather ?? NO_WEATHER;
    setHex(targetTint, biome?.skyTint ?? TITLE_SKY_TINT);
    setHex(targetFog, biome?.fogColor ?? TITLE_FOG);
    targetBright = BRIGHT_LANDS[biome?.mood ?? ''] ?? 0;
    targetDamp = 0.3 + 0.9 * (biome?.humidity ?? 0.45);
  }

  function updateZone(dt: number, c: RenderContext): void {
    if (!game || !c.hasPlayer) {
      if (!game) {
        weights = NO_WEATHER;
        setHex(targetTint, TITLE_SKY_TINT);
        setHex(targetFog, TITLE_FOG);
        targetBright = 0;
        targetDamp = 0.6;
      }
      return;
    }
    const x = c.playerPos.x;
    const z = c.playerPos.z;
    const jumped = Math.abs(x - lastX) + Math.abs(z - lastZ) > TELEPORT_BLOCKS;
    lastX = x;
    lastZ = z;
    zonePoll -= dt;
    if (!jumped && !snapBiome && zonePoll > 0) return;
    zonePoll = ZONE_POLL_SECONDS;
    locate(game, x, z);
    if (jumped) {
      snapBiome = true;
      snapWeather = true;
    }
  }

  /** Move the look of the weather towards the weather state. */
  function updateLook(dt: number, dayTime: number, day: number): void {
    const target = WEATHER_LOOKS[state.kind];
    const i = state.intensity;
    const k = snapWeather ? 1 : 1 - Math.exp(-dt / WEATHER_BLEND_SECONDS);
    const fair = game ? fairCloudCover(stream, day, dayTime) : clear.cloud;
    look.cloud += (fair + (target.cloud - fair) * i - look.cloud) * k;
    look.dim += (target.dim * i - look.dim) * k;
    look.fogFar += (1 + (target.fogFar - 1) * i - look.fogFar) * k;
    look.fogNear += (clear.fogNear + (target.fogNear - clear.fogNear) * i - look.fogNear) * k;
    look.wind += (clear.wind + (target.wind - clear.wind) * i - look.wind) * k;
    look.precipitation += ((isPrecipitation(state.kind) ? i : 0) - look.precipitation) * k;
    if (state.kind !== 'clear') {
      setHex(kindTint, target.tint);
      // With no tint showing yet there is nothing to blend from.
      mixRgb(lookTint, lookTint, kindTint, look.tintAmount < 0.02 ? 1 : k);
    }
    look.tintAmount += (target.tintAmount * i - look.tintAmount) * k;

    // One kind of particle at a time: the old kind thins out before the new one comes in.
    const wanted = target.particles;
    const amount = wanted === 'none' ? 0 : target.amount * i;
    if (wanted === particleKind || particleKind === 'none' || snapWeather) {
      particleKind = wanted;
      particleAmount += (amount - particleAmount) * k;
    } else {
      particleAmount -= particleAmount * Math.min(1, k * 2.5) + 0.002;
      if (particleAmount <= 0) {
        particleAmount = 0;
        particleKind = 'none';
      }
    }
  }

  function updateLightning(dt: number, g: Game | null): void {
    flashAge += dt;
    if (thunderIn >= 0) {
      thunderIn -= dt;
      if (thunderIn < 0 && g) g.events.emit('sfx', { name: 'thunder', volume: thunderVolume });
    }
    if (!g || state.kind !== 'storm') return;
    const t = g.time.elapsed / LIGHTNING_SLOT_SECONDS;
    const slot = Math.floor(t);
    if (slot === lightningSlot) return;
    const at = lightningStrike(stream, slot, state.intensity * smooth(0.25, 0.6, look.dim / WEATHER_LOOKS.storm.dim));
    if (at < 0) {
      lightningSlot = slot;
    } else if (t - slot >= at) {
      lightningSlot = slot;
      flashAge = 0;
      // Thunder follows the flash by up to two seconds; nearer strikes are louder.
      const distance = ((stream ^ Math.imul(slot, 0x9e3779b1)) >>> 8) / 16777216;
      thunderIn = 0.2 + distance * 1.8;
      thunderVolume = 1 - distance * 0.5;
    }
  }

  /** The liquid the camera is in, by the block at its position. */
  function updateSubmerged(dt: number, c: RenderContext): void {
    let inLiquid = false;
    if (game && c.hasPlayer) {
      const p = c.camera.position;
      const id = liquidAt(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z), blockAt);
      if (id !== 0) {
        inLiquid = true;
        setHex(liquidTint, id === B.LAVA ? LAVA_TINT : WATER_TINT);
      }
    }
    c.env.underwater = inLiquid;
    submerged += ((inLiquid ? 1 : 0) - submerged) * Math.min(1, dt * 10);
    if (submerged < 0.004) submerged = 0;
  }

  /** How much of the sky the camera can see, for the exposure and the mist. */
  function updateCover(dt: number, c: RenderContext, snap: boolean): void {
    coverPoll -= dt;
    if (coverPoll <= 0 || snap) {
      coverPoll = COVER_POLL_SECONDS;
      const p = c.camera.position;
      coverTarget = game && c.hasPlayer ? skyCover(p.x, p.y, p.z, columnTop) : 0;
    }
    cover = snap ? coverTarget : cover + (coverTarget - cover) * Math.min(1, dt * 4);
  }

  const toLinear = (out: THREE.Color, c: Rgb): THREE.Color => out.setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace);
  const toUniform = (out: THREE.Vector3, c: Rgb, scale: number): void => {
    toLinear(color, c);
    out.set(color.r * scale, color.g * scale, color.b * scale);
  };

  function update(dt: number, c: RenderContext): void {
    const env = c.env;
    const g = game;
    const dayTime = g ? g.time.dayTime : TITLE_DAY_TIME;
    const day = g ? g.time.day : 1;
    const settings = c.client.settings;
    const quality = QUALITY[settings.quality] ?? QUALITY.high;

    updateZone(dt, c);
    if (forced) {
      state.kind = forced;
      state.intensity = forced === 'clear' ? 0 : 1;
    } else {
      weatherAt(stream, weights, day, dayTime, state);
    }
    updateLook(dt, dayTime, day);
    updateLightning(dt, g);
    updateSubmerged(dt, c);

    const snap = snapBiome;
    const kb = snap ? 1 : 1 - Math.exp(-dt / BIOME_BLEND_SECONDS);
    mixRgb(biomeTint, biomeTint, targetTint, kb);
    mixRgb(biomeFog, biomeFog, targetFog, kb);
    bright += (targetBright - bright) * kb;
    damp += (targetDamp - damp) * kb;
    updateCover(dt, c, snap);
    snapBiome = false;
    snapWeather = false;

    skyColors(dayTime, toHex(biomeTint), toHex(biomeFog), sky);
    applyWeatherToSky(sky, look.dim, lookTint, look.tintAmount);

    const flash = flashAt(flashAge);
    if (flash > 0) {
      const lift = flash * (0.25 + 0.2 * look.dim);
      brighten(sky.zenith, lift);
      brighten(sky.horizon, lift);
      brighten(sky.anti, lift);
      brighten(sky.cloudTop, lift);
      brighten(sky.cloudBottom, lift * 1.4);
    }
    if (submerged > 0) {
      // The liquid's own colour, darker at night, takes over the fog and most of the sky.
      const glow = liquidTint.r > liquidTint.b ? 1 : 0.18 + 0.82 * sky.daylight;
      scratch.r = liquidTint.r * glow;
      scratch.g = liquidTint.g * glow;
      scratch.b = liquidTint.b * glow;
      mixRgb(sky.horizon, sky.horizon, scratch, submerged);
      mixRgb(sky.anti, sky.anti, scratch, submerged);
      mixRgb(sky.zenith, sky.zenith, scratch, submerged * 0.8);
    }

    // The look of the frame. Light is exposed at its source: the lights and the sky are scaled by the
    // exposure here, not the finished picture later. So everything that shines by itself (lanterns,
    // torchlight, spells, floating numbers) keeps its brightness on screen at any hour. The sky is
    // authored for the plain exposure of the hour and weather: it keeps its colours there and
    // brightens or darkens with the eye when the situation changes it.
    gradingAt(dayTime, grading);
    applyWeatherToGrading(grading, look.dim);
    const target = exposureFor(grading.exposure, bright, cover, sky.daylight);
    exposure = snap ? target : easeExposure(exposure, target, dt);
    const skyScale = (exposure / grading.exposure) * (1 + (DAY_SKY_LIFT - 1) * sky.daylight * (1 - look.dim));
    frameLook.exposure = exposure;
    frameLook.contrast = grading.contrast;
    frameLook.saturation = grading.saturation;
    frameLook.vignette = grading.vignette;
    frameLook.bloom = grading.bloom;
    frameLook.shadowTint.r = grading.shadowTint.r;
    frameLook.shadowTint.g = grading.shadowTint.g;
    frameLook.shadowTint.b = grading.shadowTint.b;
    frameLook.highlightTint.r = grading.highlightTint.r;
    frameLook.highlightTint.g = grading.highlightTint.g;
    frameLook.highlightTint.b = grading.highlightTint.b;
    toLinear(color, liquidTint);
    frameLook.liquid.r = color.r;
    frameLook.liquid.g = color.g;
    frameLook.liquid.b = color.b;
    frameLook.submerged = submerged;

    // Sun, moon and the main light.
    celestialDirections(dayTime, celestial);
    const from = sky.moonlight ? 3 : 0;
    lightDir.set(celestial[from] as number, Math.max(celestial[from + 1] as number, MIN_LIGHT_HEIGHT), celestial[from + 2] as number).normalize();
    env.sunDir.copy(lightDir);
    toLinear(env.sunColor, sky.light);
    env.sunIntensity = sky.lightIntensity * (sky.moonlight ? moonLit(day) : 1) * (1 - 0.45 * submerged) * exposure;
    toLinear(env.skyColor, sky.ambientSky);
    toLinear(env.groundColor, sky.ambientGround);
    env.ambientIntensity = sky.ambientIntensity * exposure;
    if (flash > 0) {
      // Lightning: a burst of cold light from the whole sky.
      env.skyColor.lerp(color.setRGB(0.72, 0.8, 1), Math.min(1, flash));
      env.ambientIntensity += 4 * flash;
    }
    env.daylight = sky.daylight;

    // Air. With distant terrain behind the detailed chunks the haze only closes at the far edge of
    // that; without it the wall hides the edge of the loaded chunks. Bad weather pulls it closer.
    env.viewRange = settings.viewDistance * CHUNK_SIZE;
    const farRange = env.farRange > env.viewRange ? env.farRange : 0;
    const clearFar = farRange > 0 ? farRange : Math.max(CHUNK_SIZE * 1.5, env.viewRange - FOG_MARGIN);
    const fair = smooth(0.72, 1, look.fogFar);
    const base = Math.min(clearFar, WEATHER_FOG_RANGE + (clearFar - WEATHER_FOG_RANGE) * fair);
    const far = base * look.fogFar;
    const nearShare = farRange > 0 ? look.fogNear + (FAR_WALL_START - look.fogNear) * fair : look.fogNear;
    env.fogFar = far + (UNDERWATER_FOG_FAR - far) * submerged;
    env.fogNear = far * nearShare * (1 - submerged) + 0.5 * submerged;
    toLinear(env.fogColor, sky.horizon).multiplyScalar(skyScale);

    aerial.horizon.copy(env.fogColor);
    toLinear(aerial.zenith, sky.zenith).multiplyScalar(skyScale);
    toLinear(aerial.glow, sky.glow).multiplyScalar(sky.glowAmount * (1 - submerged) * skyScale);
    toLinear(aerial.anti, sky.anti).multiplyScalar(skyScale);
    aerial.antiAmount = sky.antiAmount * (1 - submerged);
    aerial.sunDir.set(celestial[0] as number, celestial[1] as number, celestial[2] as number);
    aerial.wallNear = env.fogNear;
    aerial.wallFar = env.fogFar;
    aerial.hazeDistance = Math.max(HAZE_DISTANCE, farRange * HAZE_FAR_SHARE) * (0.25 + 0.75 * look.fogFar);
    aerial.mistDensity = MIST_DENSITY * Math.min(1, sky.mist * damp) * (1 - cover) * (1 - submerged);
    writeAerial(aerial, 1);

    // Wind: a direction that veers slowly through the day, with gusts.
    const veer = (stream >>> 8) / 16777216 * Math.PI * 2 + 0.7 * Math.sin((day + dayTime) * 19);
    const gust = look.wind * (1 + 0.14 * Math.sin(c.time * 0.31) + 0.09 * Math.sin(c.time * 0.83 + 1.3));
    const kw = 1 - Math.exp(-dt / WEATHER_BLEND_SECONDS);
    windX += (Math.cos(veer) * gust - windX) * kw;
    windZ += (Math.sin(veer) * gust - windZ) * kw;
    env.wind.set(windX, windZ);
    env.precipitation = look.precipitation;

    hemi.color.copy(env.skyColor);
    hemi.groundColor.copy(env.groundColor);
    hemi.intensity = env.ambientIntensity;
    sun.color.copy(env.sunColor);
    sun.intensity = env.sunIntensity;
    shadowRig.update(settings.shadows ? SHADOW_TIERS[settings.quality] ?? null : null, c.camera, c.hasPlayer ? c.playerPos : c.camera.position, lightDir, Math.min(1, look.dim * 1.5));
    shadowInfo.active = shadowRig.active;
    shadowInfo.mapSize = shadowRig.mapSize;
    shadowInfo.radius = shadowRig.radius;
    fog.color.copy(env.fogColor);
    fog.near = env.fogNear;
    fog.far = env.fogFar;
    background.copy(env.fogColor);

    localLights.update(dt, c.time, quality.localLights, 1 - 0.85 * sky.daylight * (1 - cover), g && c.hasPlayer ? c.playerPos : null, blockAt);

    // The terrain's own light levels: nights get their depth from the moon and the sky, not from a
    // flat multiplier, and lanterns and torchlight hold their brightness on screen at any exposure.
    const terrainLight = c.client.terrain?.lighting;
    if (terrainLight) {
      terrainLight.nightSky = 1;
      terrainLight.minLight = MIN_LIGHT_LEVEL;
      terrainLight.glow = GLOW_LEVEL;
      // Block light is baked without a colour: give it the mean colour of the lights around, against amber.
      const tint = localLights.tint;
      const amber = BLOCK_LIGHT_LEVEL;
      const share = tint.weight > 0 ? 0.5 : 0;
      toLinear(color, tint);
      const level = (amber.r + amber.g + amber.b) / Math.max(0.2, color.r + color.g + color.b);
      const k = 1 - Math.exp(-dt * 1.5);
      const lamp = terrainLight.blockLight;
      lamp.r += (amber.r + (color.r * level - amber.r) * share - lamp.r) * k;
      lamp.g += (amber.g + (color.g * level - amber.g) * share - lamp.g) * k;
      lamp.b += (amber.b + (color.b * level - amber.b) * share - lamp.b) * k;
    }

    // Sky dome. Thick cloud, fog and dust hide the sun, the moon and the stars.
    const veil = 1 - Math.max(smooth(0.55, 0.95, look.cloud), Math.min(1, look.tintAmount * 1.25), submerged);
    const du = dome.uniforms;
    du.uSunDir.value.copy(aerial.sunDir);
    du.uMoonDir.value.set(celestial[3] as number, celestial[4] as number, celestial[5] as number);
    // The disc is the colour of the sunlight, whitened: pale gold at noon, deep orange on the horizon.
    setHex(scratch, 0xffffff);
    mixRgb(scratch, sky.moonlight ? scratch : sky.light, scratch, 0.3);
    toUniform(du.uSunColor.value, scratch, SUN_DISC * skyScale);
    du.uMoonColor.value.set(0.78, 0.86, 1).multiplyScalar(MOON_DISC * skyScale);
    du.uSunShow.value = veil;
    du.uMoonShow.value = veil * (0.35 + 0.65 * sky.stars);
    du.uStars.value = sky.stars * veil;
    du.uMoonLit.value = moonLit(day);
    du.uTurn.value = (day + dayTime) * Math.PI * 2;
    du.uTime.value = c.time;
    du.uScale.value = skyScale;
    du.uGround.value = -Math.max(0, c.camera.position.y - LOWEST_GROUND) / Math.max(40, env.fogFar) - 0.07 - 2 * submerged;

    // Clouds drift with the wind over the world.
    cloudX = (cloudX + windX * CLOUD_SPEED * dt) % CLOUD_PERIOD;
    cloudZ = (cloudZ + windZ * CLOUD_SPEED * dt) % CLOUD_PERIOD;
    const cu = clouds.uniforms;
    const cam = c.camera.position;
    cu.uOffset.value.set((((cam.x - cloudX) % CLOUD_PERIOD) + CLOUD_PERIOD) % CLOUD_PERIOD, (((cam.z - cloudZ) % CLOUD_PERIOD) + CLOUD_PERIOD) % CLOUD_PERIOD);
    cu.uCover.value = look.cloud;
    toUniform(cu.uTop.value, sky.cloudTop, skyScale);
    toUniform(cu.uBottom.value, sky.cloudBottom, skyScale);
    if (sky.moonlight) {
      cu.uGlow.value.set(0.34, 0.45, 0.72).multiplyScalar(0.1 * (sky.lightIntensity / MOON_LIGHT_FULL) * (1 - look.dim) * skyScale);
      cu.uFacing.value = Math.min(1, sky.lightIntensity / (MOON_LIGHT_FULL * 0.5));
    } else {
      toUniform(cu.uGlow.value, sky.glow, (0.16 + 1.1 * sky.glowAmount) * Math.min(1, sky.lightIntensity) * skyScale);
      cu.uFacing.value = Math.min(1, sky.lightIntensity / 1.2);
    }
    cu.uSunDir.value.copy(lightDir);
    cu.uOpacity.value = 0.95 * (1 - 0.85 * submerged);
    cu.uLift.value = CLOUD_HEIGHT - cam.y;
    clouds.setLayers(quality.cloudLayers);

    const particleLight = Math.min(1.4, (0.1 + 0.9 * sky.daylight) * (1 - 0.4 * look.dim) + 1.2 * flash) * skyScale;
    if (g && c.hasPlayer && submerged < 0.5) {
      rain.update(dt, particleKind, particleAmount * quality.particles, cam, windX, windZ, particleLight, columnTop);
    } else {
      rain.update(dt, 'none', 0, cam, windX, windZ, particleLight, columnTop);
    }

    // Under water the effect pipeline tints the frame itself; the wash is for direct rendering.
    wash.visible = submerged > 0 && c.present === null;
    if (wash.visible) {
      const glow = liquidTint.r > liquidTint.b ? 1 : 0.25 + 0.75 * sky.daylight;
      washMaterial.color.setRGB(liquidTint.r * glow, liquidTint.g * glow, liquidTint.b * glow, THREE.SRGBColorSpace);
      washMaterial.opacity = (liquidTint.r > liquidTint.b ? 0.6 : 0.3) * submerged;
    }
  }

  return {
    name: 'atmosphere',

    onGameStart(g: Game): void {
      game = g;
      forced = null;
      snapWeather = true;
      snapBiome = true;
      zonePoll = 0;
      lightningSlot = Math.floor(g.time.elapsed / LIGHTNING_SLOT_SECONDS);
      flashAge = Infinity;
      thunderIn = -1;
    },

    onGameEnd(): void {
      game = null;
      forced = null;
      stream = 0;
      snapWeather = true;
      snapBiome = true;
      flashAge = Infinity;
      thunderIn = -1;
    },

    update,

    weather(): WeatherState {
      return state;
    },

    look(): Readonly<FrameLook> {
      return frameLook;
    },

    shadows(): Readonly<ShadowInfo> {
      return shadowInfo;
    },

    setWeather(kind: WeatherKind | null, instant = false): void {
      forced = kind;
      if (instant) snapWeather = true;
    },

    dispose(): void {
      ctx.scene.remove(hemi, sun, sun.target, dome.mesh, clouds.group, rain.mesh);
      ctx.camera.remove(wash);
      ctx.scene.fog = null;
      ctx.scene.background = null;
      shadowRig.dispose();
      localLights.dispose();
      dome.dispose();
      clouds.dispose();
      rain.dispose();
      wash.geometry.dispose();
      washMaterial.dispose();
      hemi.dispose();
      sun.dispose();
    },
  };
}
