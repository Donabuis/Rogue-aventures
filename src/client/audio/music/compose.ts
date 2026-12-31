import { clamp, mod } from '../../../core/math';
import { Rng, hash2 } from '../../../core/rng';
import type { DrumKey, InstrumentKey } from './instruments';
import { MODES, type MusicStyle } from './styles';

export type MusicLayer = 'explore' | 'combat' | 'boss';

export interface NoteEvent {
  layer: MusicLayer;
  instrument: InstrumentKey | DrumKey;
  /** MIDI note. Percussion ignores it. */
  midi: number;
  /** Beats after the bar line, and length in beats. */
  beat: number;
  beats: number;
  vel: number;
}

/** MIDI note of a scale degree counted from the tonic in octave 0 (degree 7 is the next octave). */
export function degreeToMidi(style: MusicStyle, degree: number): number {
  const scale = MODES[style.mode];
  return style.tonic + scale[mod(degree, 7)] + 12 * Math.floor(degree / 7);
}

export function inScale(style: MusicStyle, midi: number): boolean {
  return (MODES[style.mode] as readonly number[]).includes(mod(midi - style.tonic, 12));
}

/** Lowest scale degree whose note is at least `midi`. */
function degreeAtLeast(style: MusicStyle, midi: number): number {
  let d = Math.floor((midi - style.tonic) / 12) * 7 - 1;
  while (degreeToMidi(style, d) < midi) d++;
  return d;
}

/** Lowest note at or above `base` that is scale degree `degree` in some octave. */
function voiceAbove(style: MusicStyle, degree: number, base: number): number {
  const pitchClass = degreeToMidi(style, mod(degree, 7)) % 12;
  return base + mod(pitchClass - base, 12);
}

/** Bass notes stay within the octave above this note, where small speakers can still follow. */
export const BASS_LOW = 38;

interface MotifNote {
  beat: number;
  beats: number;
  /** Step from the previous note in scale degrees. */
  step: number;
}

/** A one-bar rhythm with a melodic contour. Phrases repeat and vary a few of these, which makes them singable. */
function makeMotif(style: MusicStyle, rng: Rng): MotifNote[] {
  const notes: MotifNote[] = [];
  const slots = style.beats * 2;
  for (let s = 0; s < slots; s++) {
    const onBeat = s % 2 === 0;
    const strength = s === 0 ? 1.5 : onBeat ? 1.05 : 0.45;
    if (rng.chance(style.density * strength)) notes.push({ beat: s / 2, beats: 0.5, step: rng.weighted([-3, -2, -1, 0, 1, 2, 3, 4], (d) => [1, 3, 6, 1.5, 6, 3, 1.2, 0.8][d + 3]) });
  }
  if (notes.length === 0) notes.push({ beat: rng.chance(0.5) ? 0 : 1, beats: 1, step: rng.pick([-1, 1, 2]) });
  for (let i = 0; i < notes.length; i++) notes[i].beats = (notes[i + 1]?.beat ?? style.beats) - notes[i].beat;
  return notes;
}

/** Bars per section. A phrase of four bars is stated twice, the second time with another ending. */
const SECTION_BARS = 8;

/**
 * One piece of exploration music: a few bars of introduction, sections in the order A A B A ..., and
 * a closing bar. Deterministic for a style and seed. Element i holds the notes of bar i.
 */
export function composePiece(style: MusicStyle, seed: number, bars: number): NoteEvent[][] {
  const rng = new Rng(hash2(seed, bars, 0x51a7));
  const motifs = [makeMotif(style, rng), makeMotif(style, rng), makeMotif(style, rng), makeMotif(style, rng)];
  const low = degreeAtLeast(style, style.register[0]);
  const high = degreeAtLeast(style, style.register[1] + 1) - 1;
  const middle = Math.round((low + high) / 2);
  const intro = 2;
  let degree = middle;
  const out: NoteEvent[][] = [];

  for (let bar = 0; bar < bars; bar++) {
    const notes: NoteEvent[] = [];
    const closing = bar === bars - 1;
    const body = Math.max(0, bar - intro);
    const sectionB = Math.floor(body / SECTION_BARS) % 4 === 2;
    const chords = sectionB ? style.chordsB : style.chordsA;
    const root = closing || bar < intro ? 0 : chords[body % chords.length];

    // Harmony: a close triad in the pad register. Some bars add the seventh or ninth above it.
    const colour = !closing && rng.chance(0.4) ? rng.pick([6, 8]) : -1;
    for (const interval of colour < 0 ? [0, 2, 4] : [0, 2, 4, colour]) {
      notes.push({ layer: 'explore', instrument: style.pad, midi: voiceAbove(style, root + interval, interval > 4 ? style.padBase + 12 : style.padBase), beat: 0, beats: style.beats, vel: interval === 0 ? 0.9 : interval > 4 ? 0.5 : 0.75 });
    }
    if (bar >= intro || closing) {
      const bass = voiceAbove(style, root, BASS_LOW);
      notes.push({ layer: 'explore', instrument: style.bass, midi: bass, beat: 0, beats: style.beats, vel: 0.8 });
      if (!closing && rng.chance(0.35)) {
        notes.push({ layer: 'explore', instrument: style.bass, midi: voiceAbove(style, root + 4, BASS_LOW), beat: style.beats - (style.beats === 3 ? 1 : 2), beats: 1, vel: 0.5 });
      }
    }

    // Melody: the fourth bar of a phrase breathes, and whole phrases are sometimes left to the pad.
    const phraseBar = body % 4;
    const phrase = Math.floor(body / 4);
    const resting = hash2(seed, phrase, 7) % 100 < 22 - style.density * 12;
    if (closing) {
      notes.push({ layer: 'explore', instrument: style.lead, midi: voiceAbove(style, 0, style.register[0]), beat: 0, beats: style.beats, vel: 0.6 });
    } else if (bar >= intro && !resting) {
      const motif = motifs[(sectionB ? 2 : 0) + (phraseBar === 1 || phraseBar === 3 ? 1 : 0)];
      for (let i = 0; i < motif.length; i++) {
        const note = motif[i];
        if (phraseBar === 3 && note.beat >= style.beats / 2) break;
        let step = note.step + (rng.chance(0.2) ? rng.pick([-1, 1]) : 0);
        // The walk is drawn back to the middle of the register.
        if ((degree - middle) * step > 0 && rng.chance(Math.abs(degree - middle) / (high - low))) step = -step;
        degree = clamp(degree + step, low, high);
        if (note.beat === 0 || (phraseBar === 3 && i === 0)) degree = toChord(degree, root, low, high);
        notes.push({
          layer: 'explore', instrument: style.lead, midi: degreeToMidi(style, degree), beat: note.beat, beats: note.beats,
          vel: (note.beat === 0 ? 0.85 : note.beat % 1 === 0 ? 0.7 : 0.55) * rng.range(0.85, 1.05),
        });
      }
    }
    out.push(notes);
  }
  return out;
}

/** The nearest degree inside [low, high] that belongs to the triad on `root`. */
function toChord(degree: number, root: number, low: number, high: number): number {
  for (let d = 0; d < 4; d++) {
    for (const c of [degree - d, degree + d]) if (c >= low && c <= high && [0, 2, 4].includes(mod(c - root, 7))) return c;
  }
  return degree;
}

/**
 * One bar of the fighting layers: a pulsing bass, frame drum and shaker, and on the separate 'boss'
 * layer deep booms and low horns. Everything follows the style's combat progression.
 */
export function composeCombatBar(style: MusicStyle, seed: number, bar: number): NoteEvent[] {
  const rng = new Rng(hash2(seed, bar % 8, 0xc0b7));
  const notes: NoteEvent[] = [];
  const root = style.chordsCombat[bar % style.chordsCombat.length];
  const bass = voiceAbove(style, root, BASS_LOW);
  const fifth = voiceAbove(style, root + 4, BASS_LOW);
  const { beats } = style;
  const add = (layer: MusicLayer, instrument: NoteEvent['instrument'], midi: number, beat: number, length: number, vel: number): void => {
    notes.push({ layer, instrument, midi, beat, beats: length, vel });
  };

  for (const interval of [0, 2, 4]) add('combat', 'dark', voiceAbove(style, root + interval, style.padBase), 0, beats, 0.9);
  for (let s = 0; s < beats * 2; s++) {
    const beat = s / 2;
    const onBeat = s % 2 === 0;
    const last = s === beats * 2 - 1;
    add('combat', 'pulse', last && rng.chance(0.5) ? fifth : bass, beat, 0.5, s === 0 ? 1 : onBeat ? 0.8 : 0.6);
    add('combat', 'shaker', 60, beat, 0.5, onBeat ? 0.6 : 1);
    if (s === 0 || (onBeat && beat === 2) || (!onBeat && rng.chance(0.3))) add('combat', 'frame', 45, beat, 0.5, s === 0 ? 1 : 0.7);
  }
  if (bar % 4 === 3) for (const beat of [beats - 1, beats - 0.5]) add('combat', 'clack', 60, beat, 0.5, 0.8);

  add('boss', 'boom', 33, 0, 1, 1);
  add('boss', 'boom', 33, beats === 4 ? 2.5 : 1.5, 1, 0.75);
  if (bar % 2 === 1) for (const beat of [beats - 0.75, beats - 0.5, beats - 0.25]) add('boss', 'boom', 33, beat, 0.25, 0.5);
  add('boss', 'horn', bass + 12, 0, beats * 0.75, 1);
  add('boss', 'horn', fifth + 12, 0, beats * 0.75, 0.8);
  if (bar % 4 >= 2) add('boss', 'horn', voiceAbove(style, root + rng.pick([1, 2, 6]), BASS_LOW + 24), beats * 0.75, beats * 0.25, 0.7);
  return notes;
}

export type StingerKey = 'levelup' | 'discover' | 'quest' | 'liberated' | 'death';

/** Short musical answers to big moments, as absolute chords and lines. They rank by `priority` when they collide. */
export const STINGERS: Record<StingerKey, { priority: number; seconds: number; notes: ReadonlyArray<{ instrument: InstrumentKey; midi: number; at: number; length: number; vel: number }> }> = {
  discover: {
    priority: 1, seconds: 4,
    notes: [...chord('air', [52, 59, 66], 0, 2.2, 1), ...line('glass', [71, 76, 83], 0.15, 0.32, 0.8)],
  },
  quest: {
    priority: 2, seconds: 4,
    notes: [...chord('warm', [48, 55, 64], 0, 1, 1.1), ...chord('warm', [55, 62, 71], 1, 1.6, 1.1), ...line('harp', [72, 76, 79, 83, 86], 0.1, 0.22, 0.85)],
  },
  levelup: {
    priority: 3, seconds: 4.5,
    notes: [...chord('warm', [50, 57, 66], 0.1, 0.9, 1.2), ...chord('air', [50, 57, 62, 66, 69], 1, 2, 1.3), ...line('celeste', [74, 78, 81, 86, 90], 0.75, 0.15, 0.7)],
  },
  death: {
    priority: 4, seconds: 6,
    notes: [...chord('dark', [50, 57, 65], 0, 1.8, 1.2), ...chord('dark', [46, 53, 62], 1.9, 2.8, 1.2), ...line('glass', [77, 74, 69, 65], 0.3, 0.75, 0.6), { instrument: 'deep', midi: 38, at: 0, length: 4, vel: 0.9 }],
  },
  liberated: {
    priority: 5, seconds: 9,
    notes: [
      ...chord('warm', [50, 57, 66], 0, 1.4, 1.2), ...chord('warm', [55, 62, 71], 1.5, 1.4, 1.2), ...chord('warm', [57, 64, 73], 3, 1.4, 1.3), ...chord('air', [50, 57, 62, 66, 74], 4.5, 3, 1.5),
      ...line('harp', [69, 74, 78, 79, 83, 86, 85, 88, 81, 86, 90, 93], 0.1, 0.47, 0.9), { instrument: 'deep', midi: 38, at: 0, length: 1.4, vel: 0.9 }, { instrument: 'deep', midi: 43, at: 1.5, length: 1.4, vel: 0.9 },
      { instrument: 'deep', midi: 45, at: 3, length: 1.4, vel: 0.9 }, { instrument: 'deep', midi: 38, at: 4.5, length: 3, vel: 1 }, ...chord('horn', [62, 69], 4.5, 2, 0.8),
    ],
  },
};

function chord(instrument: InstrumentKey, midis: number[], at: number, length: number, vel: number): Array<{ instrument: InstrumentKey; midi: number; at: number; length: number; vel: number }> {
  return midis.map((midi) => ({ instrument, midi, at, length, vel }));
}

function line(instrument: InstrumentKey, midis: number[], at: number, spacing: number, vel: number): Array<{ instrument: InstrumentKey; midi: number; at: number; length: number; vel: number }> {
  return midis.map((midi, i) => ({ instrument, midi, at: at + i * spacing, length: spacing, vel }));
}
