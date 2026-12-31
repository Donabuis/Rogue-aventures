import type { CueLogEntry } from './types';

/** Most sound effect and ambience one-shots that may sound at once. */
export const MAX_VOICES = 32;
export const CUE_LOG_LENGTH = 50;

export interface Voice<T> {
  gain: number;
  start: number;
  end: number;
  handle: T;
}

/** Keeps at most `cap` voices. When full, the quietest voice makes room, the oldest first among equals. */
export class VoicePool<T> {
  readonly voices: Voice<T>[] = [];

  constructor(readonly cap: number, private readonly release: (handle: T, now: number) => void) {}

  /** Forget voices that have ended. */
  sweep(now: number): void {
    const list = this.voices;
    let kept = 0;
    for (const voice of list) if (voice.end > now) list[kept++] = voice;
    list.length = kept;
  }

  /**
   * Make room for a voice of this gain. False when the pool is full of louder voices: the new sound
   * would not be heard and must not be started.
   */
  reserve(gain: number, now: number): boolean {
    this.sweep(now);
    if (this.voices.length < this.cap) return true;
    let victim = 0;
    for (let i = 1; i < this.voices.length; i++) {
      const a = this.voices[i];
      const b = this.voices[victim];
      if (a.gain < b.gain || (a.gain === b.gain && a.start < b.start)) victim = i;
    }
    if (this.voices[victim].gain > gain) return false;
    this.release(this.voices[victim].handle, now);
    this.voices.splice(victim, 1);
    return true;
  }

  add(gain: number, start: number, end: number, handle: T): void {
    this.voices.push({ gain, start, end, handle });
  }

  /** Stop the voices that match. */
  stop(match: (handle: T) => boolean, now: number): void {
    const list = this.voices;
    let kept = 0;
    for (const voice of list) {
      if (match(voice.handle)) this.release(voice.handle, now);
      else list[kept++] = voice;
    }
    list.length = kept;
  }
}

/** How much louder a cue has to be than the last one to be heard within its minimum gap. */
const OVERRIDE_RATIO = 1.5;

/** Limits how often each cue may start, so a burst of identical events does not stack into noise. */
export class RateLimiter {
  private readonly last = new Map<string, { time: number; gain: number }>();

  /** May this cue start now? A clearly louder one (the player's own step among distant ones) may cut in. */
  allow(name: string, gap: number, gain: number, now: number): boolean {
    const last = this.last.get(name);
    if (!last) {
      this.last.set(name, { time: now, gain });
      return true;
    }
    if (now - last.time < gap && gain < last.gain * OVERRIDE_RATIO) return false;
    last.time = now;
    last.gain = gain;
    return true;
  }
}

/** The most recent cue requests, for diagnostics. */
export class CueLog {
  private readonly entries: CueLogEntry[] = [];

  push(name: string, time: number, played: boolean): void {
    this.entries.push({ name, time, played });
    if (this.entries.length > CUE_LOG_LENGTH) this.entries.shift();
  }

  list(): CueLogEntry[] {
    return this.entries.slice();
  }
}
