import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../../core/rng';
import { BIOMES } from '../../sim/world/biomes';
import { BED_KEYS, CRITTERS, CRITTER_KEYS, type BedKey, type CritterKey, bedLevels, critterRates } from './ambience';
import { OUTPUT_CEILING, ceilingCurve } from './bus';
import { FAR_DISTANCE, NEAR_DISTANCE, airCutoff, attenuation, crossFade, panFor, volumeCurve } from './maths';
import { isMood } from './music/styles';
import { type Scene, THREAT_HOLD_SECONDS, ThreatMeter, chooseMusic, createScene, undergroundness, waterNearness } from './scene';
import { NEUTRAL_BLIP, PITCH_VARIATION, SFX, buildCue, groundTimbre, isKnownSfx, sourcePitch } from './sfx';
import { type Layer, soundLength } from './spec';
import { CUE_LOG_LENGTH, CueLog, RateLimiter, VoicePool } from './voices';

function checkLayers(layers: Layer[], label: string): void {
  expect(layers.length, label).toBeGreaterThan(0);
  expect(layers.length, label).toBeLessThan(40);
  for (const l of layers) {
    expect(l.at, label).toBeGreaterThanOrEqual(0);
    expect(l.env.a, label).toBeGreaterThan(0);
    expect(l.env.d, label).toBeGreaterThan(0);
    expect(l.env.level, label).toBeGreaterThan(0);
    expect(l.env.level, label).toBeLessThanOrEqual(1.2);
    const curves = [l.filter?.freq ?? [], l.kind === 'tone' ? l.freq : []];
    for (const curve of curves) {
      curve.forEach(([time, value], i) => {
        expect(Number.isFinite(value) && value > 0, label).toBe(true);
        if (i > 0) expect(time, label).toBeGreaterThan(curve[i - 1][0]);
      });
    }
  }
}

describe('sound effects', () => {
  it('has a valid recipe for every name in SfxName', () => {
    const source = readFileSync(new URL('../../core/event-types.ts', import.meta.url), 'utf8');
    const union = source.slice(source.indexOf('export type SfxName'), source.indexOf('(string & {})'));
    const names = [...union.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(55);
    for (const name of names) {
      expect(isKnownSfx(name), name).toBe(true);
      if (!isKnownSfx(name)) continue;
      for (const pitch of [0.6, 1, 1.5]) checkLayers(buildCue(SFX[name], pitch, new Rng(5)), name);
      expect(soundLength(buildCue(SFX[name], 1, new Rng(5))), name).toBeLessThan(7);
      expect(SFX[name].gap, name).toBeGreaterThan(0);
    }
    expect(Object.keys(SFX).sort()).toEqual([...names].sort());
    checkLayers(buildCue(NEUTRAL_BLIP, 1, new Rng(1)), 'blip');
    expect(isKnownSfx('toString')).toBe(false);
  });

  it('gives every cue its own sound', () => {
    const shapes = new Set(Object.values(SFX).map((r) => JSON.stringify(buildCue(r, 1, new Rng(9)))));
    expect(shapes.size).toBe(Object.keys(SFX).length);
  });

  it('varies each play a little and follows the pitch', () => {
    const rng = new Rng(3);
    const first = (pitch: number): number => {
      const l = buildCue(SFX.ui_click, pitch, rng)[0];
      return l.kind === 'tone' ? l.freq[0][1] : 0;
    };
    const plays = Array.from({ length: 30 }, () => first(1));
    expect(new Set(plays).size).toBeGreaterThan(20);
    expect(Math.max(...plays) / Math.min(...plays)).toBeLessThan(((1 + PITCH_VARIATION) / (1 - PITCH_VARIATION)) * 1.001);
    expect(first(2)).toBeGreaterThan(Math.max(...plays) * 1.5);
    const melody = SFX.levelup;
    expect(buildCue(melody, 1, new Rng(1))).toEqual(buildCue(melody, 1, new Rng(2)));
  });

  it('reads the ground from the footstep pitch', () => {
    const [snow, sand, grass, stone, wood, glass] = [0.74, 0.8, 0.9, 1, 1.15, 1.4].map(groundTimbre);
    expect(snow.crunch).toBeGreaterThan(Math.max(sand.crunch, grass.crunch, stone.crunch, wood.crunch) * 2);
    expect(sand.rustle).toBeGreaterThan(Math.max(snow.rustle, stone.rustle, wood.rustle) * 2);
    expect(stone.click).toBeGreaterThan(Math.max(snow.click, sand.click, grass.click, wood.click) * 1.8);
    expect(wood.body).toBeGreaterThan(Math.max(snow.body, sand.body, grass.body, stone.body));
    expect(glass.bodyHz).toBeGreaterThan(wood.bodyHz * 2);
    expect(groundTimbre(0.1)).toEqual(groundTimbre(0.62));
  });

  it('gives each creature kind one voice, deeper for big bodies', () => {
    expect(sourcePitch('hedgeprowler')).toBe(sourcePitch('hedgeprowler'));
    const voices = ['hedgeprowler', 'mossback', 'dunewisp', 'emberling', 'reedstalker'].map((k) => sourcePitch(k));
    expect(new Set(voices).size).toBe(voices.length);
    for (const v of voices) expect(v > 0.79 && v < 1.26).toBe(true);
    expect(sourcePitch('mossback', 4)).toBeLessThan(sourcePitch('mossback', 0.6));
  });
});

describe('voices', () => {
  it('steals the quietest voice, and the oldest among equally quiet ones', () => {
    const released: string[] = [];
    const pool = new VoicePool<string>(3, (h) => released.push(h));
    const play = (name: string, gain: number, now: number, end = 100): boolean => {
      const ok = pool.reserve(gain, now);
      if (ok) pool.add(gain, now, end, name);
      return ok;
    };
    play('loud', 0.9, 0);
    play('quiet-old', 0.2, 1);
    play('quiet-new', 0.2, 2);
    expect(play('mid', 0.5, 3)).toBe(true);
    expect(released).toEqual(['quiet-old']);
    expect(play('mid2', 0.5, 4)).toBe(true);
    expect(released).toEqual(['quiet-old', 'quiet-new']);
    expect(play('whisper', 0.1, 5)).toBe(false);
    expect(pool.voices.length).toBe(3);
  });

  it('never exceeds the cap and frees ended voices', () => {
    const pool = new VoicePool<number>(8, () => undefined);
    const rng = new Rng(1);
    for (let i = 0; i < 500; i++) {
      const gain = rng.next();
      if (pool.reserve(gain, i * 0.01)) pool.add(gain, i * 0.01, i * 0.01 + 1, i);
      expect(pool.voices.length).toBeLessThanOrEqual(8);
    }
    pool.sweep(1000);
    expect(pool.voices.length).toBe(0);
  });

  it('stops only the matching voices', () => {
    const released: string[] = [];
    const pool = new VoicePool<string>(4, (h) => released.push(h));
    for (const h of ['ui', 'world', 'world2']) pool.add(1, 0, 9, h);
    pool.stop((h) => h !== 'ui', 1);
    expect(released).toEqual(['world', 'world2']);
    expect(pool.voices.map((v) => v.handle)).toEqual(['ui']);
  });

  it('limits bursts per cue but lets a clearly louder one through', () => {
    const limiter = new RateLimiter();
    let played = 0;
    for (let i = 0; i < 100; i++) if (limiter.allow('hit', 0.05, 0.5, i * 0.001)) played++;
    expect(played).toBe(2);
    expect(limiter.allow('other', 0.05, 0.5, 0.1)).toBe(true);
    expect(limiter.allow('step', 0.1, 0.1, 1)).toBe(true);
    expect(limiter.allow('step', 0.1, 0.4, 1.01)).toBe(true);
    expect(limiter.allow('step', 0.1, 0.4, 1.02)).toBe(false);
    expect(limiter.allow('step', 0.1, 0.1, 1.2)).toBe(true);
  });

  it('logs the last cues only', () => {
    const log = new CueLog();
    for (let i = 0; i < 80; i++) log.push(`c${i}`, i, true);
    expect(log.list().length).toBe(CUE_LOG_LENGTH);
    expect(log.list()[0].name).toBe('c30');
  });
});

describe('placement', () => {
  it('attenuates with distance and is silent beyond the audible range', () => {
    expect(attenuation(0)).toBe(1);
    expect(attenuation(NEAR_DISTANCE)).toBe(1);
    expect(attenuation(FAR_DISTANCE)).toBe(0);
    expect(attenuation(500)).toBe(0);
    for (let d = 8; d < 40; d++) expect(attenuation(d)).toBeLessThan(attenuation(d - 1));
    expect(airCutoff(38)).toBeLessThan(airCutoff(15));
  });

  it('pans along the right vector of the camera', () => {
    expect(panFor(10, 0, 0, 1, 0, 0)).toBeGreaterThan(0.7);
    expect(panFor(-10, 0, 0, 1, 0, 0)).toBeLessThan(-0.7);
    // Facing south, east is on the left.
    expect(panFor(10, 0, 0, -1, 0, 0)).toBeLessThan(-0.7);
    expect(panFor(0, 0, -10, 1, 0, 0)).toBeCloseTo(0);
    expect(panFor(0, 0, 0, 1, 0, 0)).toBe(0);
    expect(Math.abs(panFor(0.5, 0, 0, 1, 0, 0))).toBeLessThan(0.1);
    expect(Math.abs(panFor(100, 0, 0, 1, 0, 0))).toBeLessThanOrEqual(1);
  });

  it('keeps power constant through a cross-fade', () => {
    for (let x = 0; x <= 1; x += 0.1) {
      const f = crossFade(x);
      expect(f.in * f.in + f.out * f.out).toBeCloseTo(1);
    }
    expect(crossFade(-1).in).toBe(0);
    expect(crossFade(2).out).toBeCloseTo(0);
  });

  it('maps volume sliders and never lets the output pass the ceiling', () => {
    expect(volumeCurve(0)).toBe(0);
    expect(volumeCurve(1)).toBe(1);
    expect(volumeCurve(Number.NaN)).toBe(0);
    expect(volumeCurve(0.4)).toBeLessThan(volumeCurve(0.5));
    const curve = ceilingCurve(1025);
    expect(Math.max(...curve)).toBeLessThan(OUTPUT_CEILING);
    expect(Math.min(...curve)).toBeGreaterThan(-OUTPUT_CEILING);
    expect(curve[512]).toBe(0);
    expect(curve[640]).toBeCloseTo(0.25);
    for (let i = 1; i < curve.length; i++) expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1]);
  });
});

const scene = (over: Partial<Scene>): Scene => ({ ...createScene(), ...over });

describe('scene', () => {
  it('chooses music from biome, time, place and danger', () => {
    for (const b of BIOMES) {
      expect(isMood(b.mood), b.key).toBe(true);
      expect(chooseMusic(scene({ biomeMood: b.mood })).mood).toBe(b.mood);
    }
    expect(chooseMusic(scene({ biomeMood: 'snow', night: true }))).toEqual({ mood: 'snow', night: true, threat: 'none' });
    expect(chooseMusic(scene({ biomeMood: 'snow', settlement: true })).mood).toBe('hearth');
    expect(chooseMusic(scene({ settlement: true, underground: 1, night: true }))).toEqual({ mood: 'deep', night: false, threat: 'none' });
    expect(chooseMusic(scene({ biomeMood: 'unheard of' })).mood).toBe('meadow');
    expect(chooseMusic(scene({ threat: 'combat' }))).toEqual({ mood: 'meadow', night: false, threat: 'combat' });
    expect(chooseMusic(scene({ settlement: true, threat: 'boss' }))).toEqual({ mood: 'hearth', night: false, threat: 'boss' });
  });

  it('holds the threat for a few seconds after a fight', () => {
    const meter = new ThreatMeter();
    expect(meter.update('combat', 0.25)).toBe('combat');
    expect(meter.update('boss', 0.25)).toBe('boss');
    let t = 0;
    while (meter.update('none', 0.25) !== 'none') t += 0.25;
    expect(t).toBeGreaterThan(THREAT_HOLD_SECONDS - 0.6);
    expect(t).toBeLessThan(THREAT_HOLD_SECONDS + 0.5);
    meter.update('combat', 0.25);
    meter.update('none', 3);
    meter.update('combat', 0.25);
    expect(meter.update('none', 3)).toBe('combat');
  });

  it('measures depth and open water', () => {
    expect(undergroundness(70, 72)).toBe(0);
    expect(undergroundness(70, 55)).toBe(1);
    expect(waterNearness(1, 66)).toBe(1);
    expect(waterNearness(1, 140)).toBe(0);
    expect(waterNearness(0, 66)).toBe(0);
  });
});

describe('ambience', () => {
  const beds = (over: Partial<Scene>): Record<BedKey, number> => bedLevels(scene(over), {} as Record<BedKey, number>);
  const rates = (over: Partial<Scene>): Record<CritterKey, number> => critterRates(scene(over), {} as Record<CritterKey, number>);

  it('builds every one-shot', () => {
    for (const key of CRITTER_KEYS) for (let i = 0; i < 8; i++) checkLayers(CRITTERS[key].build(new Rng(i + 1)), key);
  });

  it('keeps every level between 0 and 1', () => {
    const rng = new Rng(4);
    for (let i = 0; i < 300; i++) {
      const levels = beds({
        biomeMood: rng.pick(BIOMES).mood, night: rng.chance(0.5), settlement: rng.chance(0.3), underwater: rng.chance(0.2), wind: rng.range(0, 3), underground: rng.next(), water: rng.next(),
        altitude: rng.range(-60, 120), weather: rng.pick(['clear', 'rain', 'storm', 'snow', 'fog', 'sandstorm', 'ashfall'] as const), weatherIntensity: rng.next(),
      });
      for (const key of BED_KEYS) expect(levels[key] >= 0 && levels[key] <= 1, key).toBe(true);
    }
  });

  it('follows weather, wind, height and depth', () => {
    expect(beds({}).rain).toBe(0);
    expect(beds({ weather: 'rain', weatherIntensity: 1 }).rain).toBeGreaterThan(0.5);
    expect(beds({ weather: 'storm', weatherIntensity: 1 }).downpour).toBe(1);
    expect(beds({ weather: 'rain', weatherIntensity: 1, underground: 1 }).rain).toBeLessThan(0.1);
    expect(beds({ wind: 1.5 }).wind).toBeGreaterThan(beds({ wind: 0.2 }).wind);
    expect(beds({ altitude: 80 }).wind).toBeGreaterThan(beds({ altitude: 2 }).wind);
    const cave = beds({ underground: 1 });
    expect(cave.cave).toBe(1);
    expect(cave.wind).toBe(0);
    expect(beds({ water: 1 }).surf).toBeGreaterThan(0.5);
    expect(beds({ underwater: true, water: 1, weather: 'storm', weatherIntensity: 1 })).toMatchObject({ deepwater: 1, surf: 0, rain: 0, wind: 0 });
    expect(beds({ biomeMood: 'volcanic' }).magma).toBeGreaterThan(0);
    expect(beds({ biomeMood: 'crystal' }).shimmer).toBe(1);
    expect(beds({ settlement: true }).murmur).toBe(1);
    expect(beds({ settlement: true, night: true }).murmur).toBe(0);
  });

  it('puts the right creatures in the right places', () => {
    for (const mood of ['meadow', 'forest']) {
      expect(rates({ biomeMood: mood }).bird).toBeGreaterThan(5);
      expect(rates({ biomeMood: mood }).cricket).toBe(0);
      expect(rates({ biomeMood: mood, night: true }).bird).toBe(0);
      expect(rates({ biomeMood: mood, night: true }).cricket).toBeGreaterThan(5);
      expect(rates({ biomeMood: mood, night: true }).owl).toBeGreaterThan(0);
    }
    expect(rates({ weather: 'storm', weatherIntensity: 1 }).bird).toBeLessThan(2);
    expect(rates({ biomeMood: 'swamp' }).frog).toBeGreaterThan(0);
    expect(rates({ biomeMood: 'volcanic' }).ember).toBeGreaterThan(0);
    expect(rates({ underground: 1 })).toMatchObject({ bird: 0 });
    expect(rates({ underground: 1 }).drip).toBeGreaterThan(0);
    expect(rates({ settlement: true }).hammer).toBeGreaterThan(0);
    expect(rates({ settlement: true, night: true }).hammer).toBe(0);
    expect(rates({ underwater: true })).toMatchObject({ bird: 0, drip: 0 });
  });
});
