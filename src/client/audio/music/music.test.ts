import { describe, expect, it } from 'vitest';
import type { MusicChoice } from '../scene';
import { type NoteEvent, BASS_LOW, STINGERS, composeCombatBar, composePiece, inScale } from './compose';
import { type BarPlan, LOOKAHEAD_SECONDS, MOOD_SETTLE_SECONDS, MusicDirector } from './director';
import { INSTRUMENTS, isDrum } from './instruments';
import { type MoodKey, STYLES, styleFor } from './styles';

const MOODS = Object.keys(STYLES) as MoodKey[];
const lead = (bars: NoteEvent[][], instrument: string): NoteEvent[] => bars.flat().filter((n) => n.instrument === instrument);

describe('composition', () => {
  it('is deterministic for a seed and different for another', () => {
    for (const mood of MOODS) {
      expect(composePiece(STYLES[mood], 42, 35)).toEqual(composePiece(STYLES[mood], 42, 35));
      expect(composePiece(STYLES[mood], 42, 35)).not.toEqual(composePiece(STYLES[mood], 43, 35));
    }
    expect(composeCombatBar(STYLES.forest, 9, 5)).toEqual(composeCombatBar(STYLES.forest, 9, 5));
  });

  it('stays in the scale and in range', () => {
    for (const mood of MOODS) {
      for (const night of [false, true]) {
        const style = styleFor(mood, night);
        for (let seed = 1; seed <= 12; seed++) {
          const bars = composePiece(style, seed, 39);
          expect(bars.length).toBe(39);
          const fight = Array.from({ length: 8 }, (_, i) => composeCombatBar(style, seed, i)).flat();
          for (const n of [...bars.flat(), ...fight]) {
            if (isDrum(n.instrument)) continue;
            expect(inScale(style, n.midi), `${mood} ${n.instrument} ${n.midi}`).toBe(true);
            expect(n.midi).toBeGreaterThanOrEqual(BASS_LOW);
            expect(n.midi).toBeLessThanOrEqual(92);
            expect(n.beat >= 0 && n.beat < style.beats).toBe(true);
            expect(n.beats).toBeGreaterThan(0);
            expect(n.vel > 0 && n.vel <= 1).toBe(true);
          }
          for (const n of lead(bars, style.lead)) {
            expect(n.midi).toBeGreaterThanOrEqual(style.register[0]);
            // The closing tonic may sit anywhere in the lowest octave of the register.
            expect(n.midi).toBeLessThanOrEqual(style.register[1]);
          }
        }
      }
    }
  });

  it('gives every mood its own phrases', () => {
    const phrases = MOODS.map((m) => JSON.stringify(lead(composePiece(STYLES[m], 7, 19), STYLES[m].lead).map((n) => [n.midi, n.beat])));
    expect(new Set(phrases).size).toBe(MOODS.length);
    const flavours = MOODS.map((m) => `${STYLES[m].mode}/${STYLES[m].tonic}/${STYLES[m].tempo}/${STYLES[m].lead}`);
    expect(new Set(flavours).size).toBe(MOODS.length);
  });

  it('moves mostly by small steps and leaves room to breathe', () => {
    for (const mood of MOODS) {
      const bars = composePiece(STYLES[mood], 3, 43);
      const melody = lead(bars, STYLES[mood].lead);
      expect(melody.length).toBeGreaterThan(12);
      let wide = 0;
      for (let i = 1; i < melody.length; i++) if (Math.abs(melody[i].midi - melody[i - 1].midi) > 9) wide++;
      expect(wide / melody.length, mood).toBeLessThan(0.05);
      const empty = bars.filter((b) => !b.some((n) => n.instrument === STYLES[mood].lead)).length;
      expect(empty, mood).toBeGreaterThan(2);
    }
  });

  it('is calmer at night', () => {
    for (const mood of MOODS) {
      expect(styleFor(mood, true).tempo).toBeLessThan(STYLES[mood].tempo);
      let day = 0;
      let night = 0;
      for (let seed = 1; seed < 20; seed++) {
        day += lead(composePiece(STYLES[mood], seed, 35), STYLES[mood].lead).length;
        night += lead(composePiece(styleFor(mood, true), seed, 35), STYLES[mood].lead).length;
      }
      expect(night, mood).toBeLessThan(day);
    }
  });

  it('has instruments and stingers that end by themselves', () => {
    for (const [key, play] of Object.entries(INSTRUMENTS)) {
      const layers = play(440, 1, 1);
      expect(layers.length, key).toBeGreaterThan(0);
      for (const l of layers) for (const v of [l.env.a, l.env.d, l.env.level]) expect(v, key).toBeGreaterThan(0);
    }
    for (const s of Object.values(STINGERS)) {
      for (const n of s.notes) {
        expect(n.at).toBeLessThan(s.seconds);
        expect(n.midi >= 36 && n.midi <= 96).toBe(true);
      }
    }
  });
});

const calm: MusicChoice = { mood: 'meadow', night: false, threat: 'none' };

/** Run the director like the game does and collect the bars. */
function run(director: MusicDirector, from: number, to: number, want: (t: number) => MusicChoice, step = 0.1): BarPlan[] {
  const out: BarPlan[] = [];
  for (let t = from; t < to; t += step) out.push(...director.advance(t, want(t)));
  return out;
}

describe('director', () => {
  it('plays gapless bars, ahead of time', () => {
    const director = new MusicDirector(1);
    const planned: Array<{ at: number; bar: BarPlan }> = [];
    for (let t = 0; t < 60; t += 0.1) for (const bar of director.advance(t, calm)) planned.push({ at: t, bar });
    expect(planned.length).toBeGreaterThan(15);
    for (let i = 1; i < planned.length; i++) {
      expect(planned[i].bar.start).toBeCloseTo(planned[i - 1].bar.start + planned[i - 1].bar.seconds, 6);
      expect(planned[i].bar.start - planned[i].at).toBeGreaterThan(0.2);
      expect(planned[i].bar.start - planned[i].at).toBeLessThanOrEqual(LOOKAHEAD_SECONDS);
    }
  });

  it('alternates pieces of a couple of minutes with silence', () => {
    const director = new MusicDirector(2);
    const bars = run(director, 0, 900, () => calm);
    const gaps: number[] = [];
    const lengths: number[] = [];
    let begin = bars[0].start;
    for (let i = 1; i < bars.length; i++) {
      const end = bars[i - 1].start + bars[i - 1].seconds;
      if (bars[i].start - end > 1) {
        gaps.push(bars[i].start - end);
        lengths.push(end - begin);
        begin = bars[i].start;
        expect(bars[i].piece).toBe(bars[i - 1].piece + 1);
      }
    }
    expect(gaps.length).toBeGreaterThanOrEqual(2);
    for (const g of gaps) expect(g > 50 && g < 140).toBe(true);
    for (const l of lengths) expect(l > 80 && l < 180).toBe(true);
  });

  it('changes mood on a bar line, with a new piece, and only once the mood has settled', () => {
    const director = new MusicDirector(3);
    const bars = run(director, 0, 60, (t) => ({ ...calm, mood: t >= 30 ? 'snow' : 'meadow' }));
    const i = bars.findIndex((b) => b.mood === 'snow');
    expect(i).toBeGreaterThan(0);
    expect(bars[i].start).toBeCloseTo(bars[i - 1].start + bars[i - 1].seconds, 6);
    expect(bars[i].start).toBeGreaterThan(30 + MOOD_SETTLE_SECONDS);
    expect(bars[i].start).toBeLessThan(30 + MOOD_SETTLE_SECONDS + 5);
    expect(bars[i].piece).not.toBe(bars[i - 1].piece);

    const flicker = run(new MusicDirector(3), 0, 60, (t) => ({ ...calm, mood: Math.floor(t / 2) % 2 ? 'snow' : 'meadow' }));
    expect(new Set(flicker.map((b) => b.piece)).size).toBe(1);
  });

  it('brings in the fight on the next bar line and lets it go again without restarting the piece', () => {
    const director = new MusicDirector(4);
    const bars = run(director, 0, 80, (t) => ({ ...calm, threat: t >= 20 && t < 50 ? (t >= 35 ? 'boss' : 'combat') : 'none' }));
    expect(new Set(bars.map((b) => b.piece)).size).toBe(1);
    for (const b of bars) {
      const planned = b.start - LOOKAHEAD_SECONDS;
      const state = planned < 19.9 || planned > 50.2 ? 'explore' : planned > 20.2 && planned < 34.8 ? 'combat' : planned > 35.2 && planned < 49.8 ? 'boss' : null;
      if (!state) continue;
      expect(b.state).toBe(state);
      expect(b.levels.combat).toBe(state === 'explore' ? 0 : 1);
      expect(b.levels.boss).toBe(state === 'boss' ? 1 : 0);
      expect(b.notes.some((n) => n.layer === 'boss')).toBe(state === 'boss' || (state === 'explore' && b === bars.find((x) => x.start > 50 && x.state === 'explore')));
    }
    const first = bars.find((b) => b.state === 'combat') as BarPlan;
    expect(first.start).toBeLessThan(20 + first.seconds + LOOKAHEAD_SECONDS);
    // The first bar after the fight still carries fighting notes to fade out over.
    const after = bars.findIndex((b) => b.start > 50 && b.state === 'explore');
    expect(bars[after].notes.some((n) => n.layer === 'combat')).toBe(true);
    expect(bars[after + 1].notes.some((n) => n.layer !== 'explore')).toBe(false);
  });

  it('breaks the silence for a fight at once, and survives long stalls', () => {
    const director = new MusicDirector(5);
    expect(director.advance(0, calm)).toEqual([]);
    const bars = director.advance(0.5, { ...calm, threat: 'combat' });
    expect(bars.length).toBe(1);
    expect(bars[0].start - 0.5).toBeLessThan(0.2);
    const late = director.advance(30, { ...calm, threat: 'combat' });
    expect(late.length).toBe(1);
    expect(late[0].start).toBeGreaterThan(30);
    director.reset(31);
    expect(director.advance(32, calm)).toEqual([]);
    expect(director.advance(34.5, calm).length).toBe(1);
  });
});
