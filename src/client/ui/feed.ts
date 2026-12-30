/**
 * Pickup feed state, free of DOM: recent pickups with repeats merged into one line. The HUD mirrors it into
 * elements and only touches them when a line appears, changes its count or leaves.
 */

export const FEED_SECONDS = 4.5;
export const FEED_FADE = 0.35;
export const FEED_MAX = 5;
const FADE_NOW = 1e-9;

export interface FeedLine {
  /** Lines with the same merge key add up instead of repeating. Gear is unique, so every piece gets its own. */
  mergeKey: string;
  count: number;
  /** Seconds left before the line starts to fade; negative while fading. */
  life: number;
}

export class PickupFeed<T extends FeedLine = FeedLine> {
  readonly lines: T[] = [];

  constructor(private readonly max = FEED_MAX, private readonly seconds = FEED_SECONDS) {}

  /**
   * Record a pickup. Returns the line that now shows it: an existing one with its count raised, or `create()`
   * appended as a new line. When the feed is full the oldest line starts to fade.
   */
  push(mergeKey: string, count: number, create: () => Omit<T, keyof FeedLine>): T {
    for (const line of this.lines) {
      if (line.mergeKey === mergeKey && line.life > FADE_NOW) {
        line.count += count;
        line.life = this.seconds;
        return line;
      }
    }
    const line = { ...create(), mergeKey, count, life: this.seconds } as T;
    this.lines.push(line);
    let live = 0;
    for (const l of this.lines) if (l.life > FADE_NOW) live++;
    for (let i = 0; live > this.max && i < this.lines.length; i++) {
      const old = this.lines[i] as T;
      if (old.life > FADE_NOW) {
        // Just above zero: the next update sees it cross and starts the fade.
        old.life = FADE_NOW;
        live--;
      }
    }
    return line;
  }

  /** Advance time. Calls `onFade` when a line starts to fade and `onRemove` when it is gone. */
  update(dt: number, onFade: (line: T) => void, onRemove: (line: T) => void): void {
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const line = this.lines[i] as T;
      const before = line.life;
      line.life -= dt;
      if (before > 0 && line.life <= 0) onFade(line);
      if (line.life <= -FEED_FADE) {
        this.lines.splice(i, 1);
        onRemove(line);
      }
    }
  }

  clear(onRemove: (line: T) => void): void {
    for (const line of this.lines) onRemove(line);
    this.lines.length = 0;
  }
}
