import { describe, expect, it } from 'vitest';
import {
  MAX_CHARS, MAX_TEXTS, TEXT_CRIT, TEXT_DOT, TEXT_GOLD, TEXT_HEAL, TEXT_HIT, TEXT_HURT, TEXT_LABEL, TEXT_LOOKS, TEXT_MUTED, TEXT_XP, TextPool, amountText,
  formatAmount, textAlpha, textPop, textRise,
} from './text-model';

/** The text a slot shows. */
function textOf(pool: TextPool, slot: number): string {
  const codes = pool.chars.subarray(slot * MAX_CHARS, slot * MAX_CHARS + (pool.length[slot] as number));
  return String.fromCharCode(...codes);
}

describe('combat text formatting', () => {
  it('formats amounts compactly', () => {
    expect(formatAmount(7)).toBe('7');
    expect(formatAmount(7.4)).toBe('7');
    expect(formatAmount(7.5)).toBe('8');
    expect(formatAmount(0.2)).toBe('1');
    expect(formatAmount(0)).toBe('0');
    expect(formatAmount(-3)).toBe('0');
    expect(formatAmount(NaN)).toBe('0');
    expect(formatAmount(999)).toBe('999');
    expect(formatAmount(1234)).toBe('1,234');
    expect(formatAmount(9007)).toBe('9,007');
    expect(formatAmount(12345)).toBe('12.3k');
    expect(formatAmount(20000)).toBe('20k');
    expect(formatAmount(123456)).toBe('123k');
    expect(formatAmount(4500000)).toBe('4.5M');
  });

  it('labels each kind of amount', () => {
    expect(amountText(TEXT_HIT, 42)).toBe('42');
    expect(amountText(TEXT_CRIT, 42)).toBe('42!');
    expect(amountText(TEXT_HURT, 42)).toBe('42');
    expect(amountText(TEXT_HEAL, 18)).toBe('+18');
    expect(amountText(TEXT_XP, 250)).toBe('+250 XP');
    expect(amountText(TEXT_GOLD, 1300)).toBe('+1,300 gold');
  });

  it('makes crits larger and yellow, player damage red, heals green and ticks small and muted', () => {
    expect(TEXT_LOOKS[TEXT_HIT].color).toBe(0xffffff);
    expect(TEXT_LOOKS[TEXT_CRIT].size).toBeGreaterThan(TEXT_LOOKS[TEXT_HIT].size);
    expect(TEXT_LOOKS[TEXT_CRIT].pop).toBeGreaterThan(TEXT_LOOKS[TEXT_HIT].pop);
    const channels = (hex: number): [number, number, number] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    const [cr, cg, cb] = channels(TEXT_LOOKS[TEXT_CRIT].color);
    expect(cr > 200 && cg > 180 && cb < 120).toBe(true);
    const [hr, hg, hb] = channels(TEXT_LOOKS[TEXT_HURT].color);
    expect(hr > 200 && hg < 120 && hb < 120).toBe(true);
    const [gr, gg] = channels(TEXT_LOOKS[TEXT_HEAL].color);
    expect(gg > 200 && gr < 150).toBe(true);
    expect(TEXT_LOOKS[TEXT_DOT].size).toBeLessThan(TEXT_LOOKS[TEXT_HIT].size);
    expect(TEXT_LOOKS[TEXT_MUTED].size).toBeLessThan(TEXT_LOOKS[TEXT_HIT].size);
  });

  it('rises, pops and fades within bounds', () => {
    const look = TEXT_LOOKS[TEXT_CRIT];
    expect(textRise(look, 0)).toBe(0);
    expect(textRise(look, 1)).toBeCloseTo(look.rise);
    expect(textRise(look, 0.5)).toBeGreaterThan(look.rise * 0.5);
    expect(textPop(look, 0)).toBeCloseTo(1 + look.pop);
    expect(textPop(look, 1)).toBe(1);
    expect(textAlpha(0)).toBe(1);
    expect(textAlpha(0.5)).toBe(1);
    expect(textAlpha(0.9)).toBeLessThan(1);
    expect(textAlpha(1)).toBe(0);
  });
});

describe('combat text pool', () => {
  it('merges damage-over-time ticks on the same target into one running total', () => {
    const pool = new TextPool();
    const first = pool.addAmount(TEXT_DOT, 0, 0, 0, 4, 7);
    pool.update(0.5);
    const second = pool.addAmount(TEXT_DOT, 1, 0, 0, 4, 7);
    pool.update(0.5);
    const third = pool.addAmount(TEXT_DOT, 2, 0, 0, 5, 7);
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(pool.count).toBe(1);
    expect(textOf(pool, first)).toBe('13');
    // The label moved with the target and started over.
    expect(pool.x[first]).toBe(2);
    expect(pool.age[first]).toBe(0);
  });

  it('keeps ticks on different targets, and ticks that come too late, apart', () => {
    const pool = new TextPool();
    const a = pool.addAmount(TEXT_DOT, 0, 0, 0, 4, 1);
    const b = pool.addAmount(TEXT_DOT, 0, 0, 0, 4, 2);
    expect(b).not.toBe(a);
    pool.update(TEXT_LOOKS[TEXT_DOT].merge + 0.05);
    pool.addAmount(TEXT_DOT, 0, 0, 0, 6, 1);
    expect(pool.count).toBe(1);
    expect(textOf(pool, a) === '6' || textOf(pool, b) === '6').toBe(true);
  });

  it('starts a new total once a merged label has run for a while', () => {
    const pool = new TextPool();
    const first = pool.addAmount(TEXT_DOT, 0, 0, 0, 1, 1);
    let slots = new Set([first]);
    for (let i = 0; i < 12; i++) {
      pool.update(0.5);
      slots = slots.add(pool.addAmount(TEXT_DOT, 0, 0, 0, 1, 1));
    }
    expect(slots.size).toBeGreaterThan(1);
    expect(pool.count).toBeLessThanOrEqual(2);
  });

  it('never merges direct hits, and merges heals and experience', () => {
    const pool = new TextPool();
    expect(pool.addAmount(TEXT_HIT, 0, 0, 0, 10, 1)).not.toBe(pool.addAmount(TEXT_HIT, 0, 0, 0, 10, 1));
    expect(pool.addAmount(TEXT_CRIT, 0, 0, 0, 10, 1)).not.toBe(pool.addAmount(TEXT_CRIT, 0, 0, 0, 10, 1));
    const heal = pool.addAmount(TEXT_HEAL, 0, 0, 0, 10, 1);
    expect(pool.addAmount(TEXT_HEAL, 0, 0, 0, 5, 1)).toBe(heal);
    expect(textOf(pool, heal)).toBe('+15');
    const xp = pool.addAmount(TEXT_XP, 0, 0, 0, 40, 1);
    expect(pool.addAmount(TEXT_XP, 0, 0, 0, 60, 1)).toBe(xp);
    expect(textOf(pool, xp)).toBe('+100 XP');
    // A heal and a tick on the same target are different labels.
    expect(pool.addAmount(TEXT_DOT, 0, 0, 0, 3, 1)).not.toBe(heal);
  });

  it('holds at most its capacity and replaces the oldest label', () => {
    const pool = new TextPool();
    for (let i = 0; i < MAX_TEXTS; i++) pool.add(TEXT_LABEL, i, 0, 0, `n${i}`);
    expect(pool.count).toBe(MAX_TEXTS);
    const slot = pool.add(TEXT_LABEL, 99, 0, 0, 'new');
    expect(pool.count).toBe(MAX_TEXTS);
    expect(textOf(pool, slot)).toBe('new');
    const texts = Array.from({ length: MAX_TEXTS }, (_, i) => textOf(pool, i));
    expect(texts).not.toContain('n0');
    expect(texts).toContain('n1');
    const next = pool.add(TEXT_LABEL, 99, 0, 0, 'newer');
    expect(textOf(pool, next)).toBe('newer');
    expect(Array.from({ length: MAX_TEXTS }, (_, i) => textOf(pool, i))).not.toContain('n1');
  });

  it('expires labels and frees their slots', () => {
    const pool = new TextPool();
    pool.add(TEXT_MUTED, 0, 0, 0, 'Blocked');
    pool.add(TEXT_LABEL, 0, 0, 0, 'Hello');
    pool.update(TEXT_LOOKS[TEXT_MUTED].life + 0.01);
    expect(pool.count).toBe(1);
    pool.update(5);
    expect(pool.count).toBe(0);
    pool.add(TEXT_LABEL, 0, 0, 0, 'again');
    expect(pool.count).toBe(1);
  });

  it('truncates long text, replaces characters outside the atlas and applies colour and scale', () => {
    const pool = new TextPool();
    const long = pool.add(TEXT_LABEL, 0, 0, 0, 'x'.repeat(80));
    expect(textOf(pool, long)).toHaveLength(MAX_CHARS);
    const odd = pool.add(TEXT_LABEL, 0, 0, 0, 'Zo\u00eb \u2605', 0x123456, 2);
    expect(textOf(pool, odd)).toBe('Zo? ?');
    expect(pool.color[odd]).toBe(0x123456);
    expect(pool.size[odd]).toBeCloseTo(TEXT_LOOKS[TEXT_LABEL].size * 2);
    expect(pool.color[long]).toBe(TEXT_LOOKS[TEXT_LABEL].color);
  });

  it('spreads simultaneous labels sideways', () => {
    const pool = new TextPool();
    const lanes = new Set<number>();
    for (let i = 0; i < 5; i++) lanes.add(pool.lane[pool.addAmount(TEXT_HIT, 0, 0, 0, 10, 1)] as number);
    expect(lanes.size).toBe(5);
  });
});
