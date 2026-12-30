import { describe, expect, it } from 'vitest';
import { FEED_FADE, FEED_MAX, FEED_SECONDS, type FeedLine, PickupFeed } from './feed';

interface Line extends FeedLine {
  name: string;
}

const noop = (): void => {};

describe('PickupFeed', () => {
  it('merges repeats of the same item into one line and keeps it alive', () => {
    const feed = new PickupFeed<Line>();
    const first = feed.push('berries', 2, () => ({ name: 'Berries' }));
    feed.update(3, noop, noop);
    const again = feed.push('berries', 3, () => {
      throw new Error('a merged pickup must not create a line');
    });
    expect(again).toBe(first);
    expect(feed.lines).toHaveLength(1);
    expect(first.count).toBe(5);
    expect(first.life).toBe(FEED_SECONDS);
  });

  it('gives different items (and each piece of gear) their own line', () => {
    const feed = new PickupFeed<Line>();
    feed.push('sword#1', 1, () => ({ name: 'Sword' }));
    feed.push('sword#2', 1, () => ({ name: 'Sword' }));
    feed.push('gold', 40, () => ({ name: 'Gold' }));
    expect(feed.lines.map((l) => l.mergeKey)).toEqual(['sword#1', 'sword#2', 'gold']);
  });

  it('fades a line when its time is up and removes it after the fade', () => {
    const feed = new PickupFeed<Line>();
    const line = feed.push('log', 1, () => ({ name: 'Log' }));
    const faded: Line[] = [];
    const removed: Line[] = [];
    const step = (dt: number): void => feed.update(dt, (l) => faded.push(l), (l) => removed.push(l));
    step(FEED_SECONDS - 0.1);
    expect(faded).toEqual([]);
    step(0.2);
    expect(faded).toEqual([line]);
    expect(feed.lines).toHaveLength(1);
    // A pickup of the same item while the old line fades starts a new line.
    const fresh = feed.push('log', 1, () => ({ name: 'Log' }));
    expect(fresh).not.toBe(line);
    step(FEED_FADE);
    expect(removed).toEqual([line]);
    expect(feed.lines).toEqual([fresh]);
  });

  it('starts fading the oldest line when the feed is full', () => {
    const feed = new PickupFeed<Line>();
    for (let i = 0; i <= FEED_MAX; i++) feed.push(`item${i}`, 1, () => ({ name: `Item ${i}` }));
    const faded: string[] = [];
    feed.update(0.016, (l) => faded.push(l.mergeKey), noop);
    expect(faded).toEqual(['item0']);
    expect(feed.lines).toHaveLength(FEED_MAX + 1);
    feed.update(FEED_FADE, noop, noop);
    expect(feed.lines.map((l) => l.mergeKey)).not.toContain('item0');
  });

  it('clears everything', () => {
    const feed = new PickupFeed<Line>();
    feed.push('a', 1, () => ({ name: 'A' }));
    feed.push('b', 1, () => ({ name: 'B' }));
    const removed: string[] = [];
    feed.clear((l) => removed.push(l.mergeKey));
    expect(removed).toEqual(['a', 'b']);
    expect(feed.lines).toEqual([]);
  });
});
