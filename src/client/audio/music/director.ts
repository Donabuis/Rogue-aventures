import { Rng, hash2 } from '../../../core/rng';
import { barSeconds } from '../maths';
import type { MusicChoice, Threat } from '../scene';
import { type NoteEvent, composeCombatBar, composePiece } from './compose';
import { type MoodKey, type MusicStyle, styleFor } from './styles';

/**
 * What the music does: 'off' before the first piece, 'explore' while a piece plays, 'combat' and
 * 'boss' while the fighting layers are up, 'rest' in the silence between pieces.
 */
export type MusicState = 'off' | 'explore' | 'combat' | 'boss' | 'rest';

/** Bars are handed out this long before they sound, which covers slow frames. */
export const LOOKAHEAD_SECONDS = 0.45;
/** A new mood has to last this long before the music follows it, so walking along a border does not flip it. */
export const MOOD_SETTLE_SECONDS = 6;
const FIRST_PIECE_DELAY = 3;
const PIECE_SECONDS: readonly [number, number] = [100, 150];
const REST_SECONDS: readonly [number, number] = [60, 130];
/** Longest rest left after arriving somewhere with a different mood. */
const REST_AFTER_ARRIVAL = 12;
/** Level of the exploration layer under the fighting layers. */
const EXPLORE_UNDER_COMBAT = 0.35;
const LEAD_IN = 0.06;

export interface BarPlan {
  start: number;
  seconds: number;
  /** Seconds per beat. */
  beat: number;
  /** Changes when a new piece begins: its layers fade in over this bar while the previous piece's fade out. */
  piece: number;
  state: MusicState;
  mood: MoodKey;
  night: boolean;
  /** Layer levels to reach by the end of this bar. */
  levels: { explore: number; combat: number; boss: number };
  notes: NoteEvent[];
}

interface Piece {
  id: number;
  seed: number;
  mood: MoodKey;
  night: boolean;
  style: MusicStyle;
  bars: NoteEvent[][];
  bar: number;
  combatBar: number;
}

/**
 * Decides what to play and when, one bar at a time. It never touches audio: `advance` returns the bars
 * that are due, and every change (mood, night, fight, end of a piece) takes effect on a bar line.
 */
export class MusicDirector {
  state: MusicState = 'off';
  bars = 0;
  /** Mood of the current or most recent piece. */
  mood: MoodKey | null = null;
  night = false;
  private readonly rng: Rng;
  private piece: Piece | null = null;
  private pieces = 0;
  private nextBar = 0;
  /** When the silence ends, or null before the clock has started. */
  private restUntil: number | null = null;
  private settled: MusicChoice | null = null;
  private pendingSince = 0;
  private pending = '';

  constructor(private readonly seed: number) {
    this.rng = new Rng(hash2(seed, 0x3a, 0x7f));
  }


  /** Bars that have to be scheduled now, given the wanted music. Call at least a few times per second. */
  advance(now: number, want: MusicChoice): BarPlan[] {
    this.settle(now, want);
    const out: BarPlan[] = [];
    if (this.restUntil === null) this.restUntil = now + FIRST_PIECE_DELAY;
    if (!this.piece) {
      const fighting = want.threat !== 'none';
      if (!fighting && now < this.restUntil) return out;
      this.nextBar = now + LEAD_IN;
      this.begin(this.settled ?? want);
    }
    // After a long stall (loading, a sleeping tab) the clock goes on from here instead of catching up.
    if (this.nextBar < now) this.nextBar = now + LEAD_IN;
    while (this.piece && this.nextBar - now < LOOKAHEAD_SECONDS) {
      const plan = this.planBar(now, want.threat);
      if (plan) out.push(plan);
    }
    return out;
  }

  /** Silence now, and a fresh start after `delay` seconds. */
  reset(now: number, delay = FIRST_PIECE_DELAY): void {
    this.piece = null;
    this.settled = null;
    this.pending = '';
    this.restUntil = now + delay;
    this.state = this.bars > 0 ? 'rest' : 'off';
  }

  private settle(now: number, want: MusicChoice): void {
    const key = `${want.mood}:${want.night}`;
    if (!this.settled) {
      this.settled = { ...want };
      this.pending = key;
      return;
    }
    if (key !== this.pending) {
      this.pending = key;
      this.pendingSince = now;
    }
    if ((this.settled.mood !== want.mood || this.settled.night !== want.night) && now - this.pendingSince >= MOOD_SETTLE_SECONDS) {
      const arrived = this.settled.mood !== want.mood;
      this.settled = { ...want };
      if (arrived && !this.piece && this.restUntil !== null) this.restUntil = Math.min(this.restUntil, now + REST_AFTER_ARRIVAL);
    }
  }

  private begin(choice: MusicChoice): void {
    const style = styleFor(choice.mood, choice.night);
    const seconds = this.rng.range(PIECE_SECONDS[0], PIECE_SECONDS[1]);
    const phrases = Math.max(4, Math.round(seconds / barSeconds(style.tempo, style.beats) / 4));
    const id = ++this.pieces;
    const seed = hash2(this.seed, id, 0x9d);
    // Two bars of introduction, whole phrases, and a closing bar.
    this.piece = { id, seed, mood: choice.mood, night: choice.night, style, bars: composePiece(style, seed, phrases * 4 + 3), bar: 0, combatBar: 0 };
    this.mood = choice.mood;
    this.night = choice.night;
  }

  /** Plan the bar at `nextBar` and move the clock on. Null when the piece is over and the rest begins. */
  private planBar(now: number, threat: Threat): BarPlan | null {
    const fighting = threat !== 'none';
    const choice = this.settled as MusicChoice;
    let piece = this.piece as Piece;
    if (piece.mood !== choice.mood || piece.night !== choice.night) {
      this.begin(choice);
      piece = this.piece as Piece;
    } else if (piece.bar >= piece.bars.length) {
      if (!fighting) {
        this.piece = null;
        this.state = 'rest';
        this.restUntil = now + this.rng.range(REST_SECONDS[0], REST_SECONDS[1]);
        return null;
      }
      piece.bar = 2;
    }

    const { style } = piece;
    const seconds = barSeconds(style.tempo, style.beats);
    // One more bar of the fighting layers is written after the fight, for them to fade out over.
    const fading = !fighting && (this.state === 'combat' || this.state === 'boss');
    const notes = (piece.bars[piece.bar] as NoteEvent[]).slice();
    if (fighting || fading) {
      const boss = threat === 'boss' || this.state === 'boss';
      for (const n of composeCombatBar(style, piece.seed, piece.combatBar)) if (boss || n.layer !== 'boss') notes.push(n);
      piece.combatBar++;
    } else {
      piece.combatBar = 0;
    }
    // Under a fight the piece keeps only its melody on the beat: the fighting layers bring their own chords and bass.
    const heard = fighting ? notes.filter((n) => n.layer !== 'explore' || (n.instrument === style.lead && n.beat % 1 === 0)) : notes;
    this.state = fighting ? threat : 'explore';
    const plan: BarPlan = {
      start: this.nextBar, seconds, beat: 60 / style.tempo, piece: piece.id, state: this.state, mood: piece.mood, night: piece.night, notes: heard,
      levels: { explore: fighting ? EXPLORE_UNDER_COMBAT : 1, combat: fighting ? 1 : 0, boss: threat === 'boss' ? 1 : 0 },
    };
    piece.bar++;
    this.bars++;
    this.nextBar += seconds;
    return plan;
  }
}
