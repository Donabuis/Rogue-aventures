import { describe, expect, it } from 'vitest';
import { difficultyRead, landsToNextTier } from './read';

describe('Warden difficulty read', () => {
  it('gets more alarming as the Warden pulls ahead', () => {
    const labels = [-10, -4, 0, 4, 8].map((d) => difficultyRead(20 + d, 20).tone);
    expect(labels).toEqual(['trivial', 'easy', 'even', 'hard', 'deadly']);
    expect(difficultyRead(28, 20).text).toContain('later');
  });

  it('counts down to the next world tier', () => {
    expect([0, 1, 3, 4, 7].map(landsToNextTier)).toEqual([4, 3, 1, 4, 1]);
  });
});
