import type { InstrumentKey } from './instruments';

/** Biome moods, plus 'hearth' (settlements), 'deep' (underground) and 'title' (the title screen). */
export type MoodKey = 'meadow' | 'forest' | 'snow' | 'desert' | 'swamp' | 'volcanic' | 'fey' | 'crystal' | 'ocean' | 'hearth' | 'deep' | 'title';

export const MODES = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  /** Mixolydian with a lowered sixth: bright third, wistful top. */
  duskmode: [0, 2, 4, 5, 7, 8, 10],
} as const;
export type ModeKey = keyof typeof MODES;

export interface MusicStyle {
  mode: ModeKey;
  /** Pitch class of the tonic, 0 = C. */
  tonic: number;
  /** Quarter notes per minute, and beats in a bar. */
  tempo: number;
  beats: 3 | 4;
  lead: InstrumentKey;
  pad: InstrumentKey;
  bass: InstrumentKey;
  /** Lowest and highest MIDI note of the lead. */
  register: readonly [number, number];
  /** Lowest MIDI note chords are built from. */
  padBase: number;
  /** 0..1 how busy the lead is. */
  density: number;
  /** Chord roots as scale degrees (0 = tonic), one per bar, for the A and the B sections. */
  chordsA: readonly number[];
  chordsB: readonly number[];
  /** Darker progression used while fighting. */
  chordsCombat: readonly number[];
}

export const STYLES: Record<MoodKey, MusicStyle> = {
  meadow: {
    mode: 'ionian', tonic: 7, tempo: 84, beats: 4, lead: 'thumb', pad: 'warm', bass: 'round', register: [67, 86], padBase: 50, density: 0.5,
    chordsA: [0, 4, 5, 3], chordsB: [3, 0, 1, 4], chordsCombat: [5, 3, 5, 4],
  },
  forest: {
    mode: 'dorian', tonic: 2, tempo: 76, beats: 4, lead: 'harp', pad: 'warm', bass: 'round', register: [62, 81], padBase: 50, density: 0.46,
    chordsA: [0, 3, 0, 6], chordsB: [2, 6, 3, 0], chordsCombat: [0, 6, 3, 0],
  },
  snow: {
    mode: 'lydian', tonic: 4, tempo: 72, beats: 4, lead: 'glass', pad: 'air', bass: 'round', register: [71, 90], padBase: 52, density: 0.3,
    chordsA: [0, 1, 0, 4], chordsB: [5, 1, 2, 0], chordsCombat: [5, 6, 5, 2],
  },
  desert: {
    mode: 'duskmode', tonic: 9, tempo: 88, beats: 4, lead: 'reed', pad: 'warm', bass: 'round', register: [64, 81], padBase: 50, density: 0.44,
    chordsA: [0, 6, 0, 3], chordsB: [3, 4, 6, 0], chordsCombat: [0, 3, 6, 4],
  },
  swamp: {
    mode: 'aeolian', tonic: 1, tempo: 74, beats: 3, lead: 'mallet', pad: 'dark', bass: 'round', register: [56, 74], padBase: 47, density: 0.4,
    chordsA: [0, 5, 3, 4], chordsB: [2, 6, 5, 0], chordsCombat: [0, 5, 0, 4],
  },
  volcanic: {
    mode: 'phrygian', tonic: 0, tempo: 78, beats: 4, lead: 'mallet', pad: 'dark', bass: 'deep', register: [55, 72], padBase: 46, density: 0.32,
    chordsA: [0, 1, 0, 6], chordsB: [3, 1, 2, 0], chordsCombat: [0, 1, 6, 1],
  },
  fey: {
    mode: 'lydian', tonic: 5, tempo: 92, beats: 3, lead: 'celeste', pad: 'air', bass: 'round', register: [69, 89], padBase: 51, density: 0.52,
    chordsA: [0, 1, 4, 1], chordsB: [5, 1, 2, 0], chordsCombat: [5, 1, 2, 5],
  },
  crystal: {
    mode: 'aeolian', tonic: 11, tempo: 72, beats: 4, lead: 'glass', pad: 'air', bass: 'deep', register: [66, 86], padBase: 49, density: 0.34,
    chordsA: [0, 5, 2, 6], chordsB: [3, 5, 6, 0], chordsCombat: [0, 6, 5, 6],
  },
  ocean: {
    mode: 'mixolydian', tonic: 9, tempo: 80, beats: 3, lead: 'harp', pad: 'air', bass: 'round', register: [64, 83], padBase: 50, density: 0.5,
    chordsA: [0, 6, 3, 0], chordsB: [4, 3, 6, 0], chordsCombat: [1, 6, 1, 4],
  },
  hearth: {
    mode: 'ionian', tonic: 0, tempo: 96, beats: 3, lead: 'lute', pad: 'warm', bass: 'round', register: [64, 81], padBase: 52, density: 0.58,
    chordsA: [0, 3, 0, 4], chordsB: [5, 3, 1, 4], chordsCombat: [5, 3, 1, 5],
  },
  deep: {
    mode: 'aeolian', tonic: 2, tempo: 72, beats: 4, lead: 'glass', pad: 'dark', bass: 'deep', register: [62, 79], padBase: 45, density: 0.2,
    chordsA: [0, 0, 5, 5], chordsB: [3, 3, 6, 0], chordsCombat: [0, 5, 3, 6],
  },
  title: {
    mode: 'ionian', tonic: 2, tempo: 76, beats: 4, lead: 'harp', pad: 'warm', bass: 'round', register: [66, 86], padBase: 50, density: 0.42,
    chordsA: [0, 5, 3, 4], chordsB: [1, 4, 2, 5], chordsCombat: [5, 3, 5, 4],
  },
};

/** The same music at night: slower, sparser, a little lower. */
export function nightStyle(style: MusicStyle): MusicStyle {
  const drop = style.register[0] >= 64 ? 3 : 0;
  return {
    ...style, tempo: Math.round(style.tempo * 0.88), density: style.density * 0.62,
    register: [style.register[0] - drop, style.register[1] - drop], pad: style.pad === 'warm' ? 'dark' : style.pad,
  };
}

const NIGHT = Object.fromEntries(Object.entries(STYLES).map(([k, s]) => [k, nightStyle(s)])) as Record<MoodKey, MusicStyle>;

export const styleFor = (mood: MoodKey, night: boolean): MusicStyle => (night ? NIGHT : STYLES)[mood];

export const isMood = (key: string): key is MoodKey => Object.hasOwn(STYLES, key);
