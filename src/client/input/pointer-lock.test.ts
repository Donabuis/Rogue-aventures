import { describe, expect, it } from 'vitest';
import { LockPolicy } from './pointer-lock';

describe('pointer lock fallback', () => {
  it('drags from the start when the browser has no pointer lock', () => {
    expect(new LockPolicy(false).mode).toBe('drag');
    expect(new LockPolicy(true).mode).toBe('lock');
  });

  it('falls back for good when the first clicked request is refused', () => {
    const p = new LockPolicy(true);
    p.requested(true);
    p.refused('NotAllowedError');
    expect(p.mode).toBe('drag');
  });

  it('counts a refusal reported twice (promise and event) once, and ignores refusals nobody asked for', () => {
    const p = new LockPolicy(true);
    p.refused(undefined);
    expect(p.mode).toBe('lock');
    p.requested(true);
    p.granted();
    for (let i = 0; i < 2; i++) {
      p.requested(true);
      p.refused('NotAllowedError');
      p.refused(undefined);
    }
    expect(p.mode).toBe('lock');
    p.requested(true);
    p.refused(undefined);
    expect(p.mode).toBe('drag');
  });

  it('a grant clears earlier refusals', () => {
    const p = new LockPolicy(true);
    p.requested(true);
    p.granted();
    for (let round = 0; round < 3; round++) {
      p.requested(true);
      p.refused(undefined);
      p.requested(true);
      p.refused(undefined);
      p.requested(true);
      p.granted();
    }
    expect(p.mode).toBe('lock');
  });

  it('does not hold it against the browser when a request without a click is refused', () => {
    const p = new LockPolicy(true);
    for (let i = 0; i < 10; i++) {
      p.requested(false);
      p.refused('NotAllowedError');
    }
    expect(p.mode).toBe('lock');
  });

  it('gives up at once where pointer lock is forbidden or unsupported', () => {
    for (const reason of ['SecurityError', 'NotSupportedError']) {
      const p = new LockPolicy(true);
      p.requested(true);
      p.granted();
      p.requested(false);
      p.refused(reason);
      expect(p.mode).toBe('drag');
    }
  });
});
