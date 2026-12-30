import { describe, expect, it } from 'vitest';
import {
  abilityFallbackName, actionLabel, bearingFromYaw, compassPoint, cssColor, formatClock, formatCooldown, formatDuration, formatNumber,
  formatPlaytime, keyLabel, levelTone, parseSeed, quantize, sanitizeName, titleCase,
} from './format';
import { ACTIONS } from '../../core/input';

describe('number formatting', () => {
  it('keeps small numbers exact and groups thousands', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(7.4)).toBe('7');
    expect(formatNumber(999)).toBe('999');
    expect(formatNumber(1000)).toBe('1,000');
    expect(formatNumber(9999)).toBe('9,999');
  });

  it('abbreviates large numbers without rounding up a unit', () => {
    expect(formatNumber(10000)).toBe('10k');
    expect(formatNumber(12540)).toBe('12.5k');
    expect(formatNumber(999999)).toBe('999k');
    expect(formatNumber(1_000_000)).toBe('1M');
    expect(formatNumber(3_450_000)).toBe('3.4M');
    expect(formatNumber(2_000_000_000)).toBe('2B');
  });

  it('handles negatives and junk', () => {
    expect(formatNumber(-1500)).toBe('-1,500');
    expect(formatNumber(Number.NaN)).toBe('0');
    expect(formatNumber(Infinity)).toBe('0');
  });

  it('quantizes fractions to a fixed number of steps', () => {
    expect(quantize(0.5004, 400)).toBe(0.5);
    expect(quantize(-1, 10)).toBe(0);
    expect(quantize(3, 10)).toBe(1);
  });
});

describe('time formatting', () => {
  it('formats cooldowns: blank when ready, tenths under ten seconds, minutes when long', () => {
    expect(formatCooldown(0)).toBe('');
    expect(formatCooldown(-2)).toBe('');
    expect(formatCooldown(0.34)).toBe('0.4');
    expect(formatCooldown(7.5)).toBe('7.5');
    expect(formatCooldown(9.96)).toBe('10');
    expect(formatCooldown(12.2)).toBe('13');
    expect(formatCooldown(61)).toBe('2m');
  });

  it('formats status durations', () => {
    expect(formatDuration(0)).toBe('');
    expect(formatDuration(Infinity)).toBe('');
    expect(formatDuration(7.2)).toBe('8s');
    expect(formatDuration(59.5)).toBe('60s');
    expect(formatDuration(90)).toBe('2m');
    expect(formatDuration(7200)).toBe('2h');
  });

  it('formats the day clock from dayTime', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(0.25)).toBe('06:00');
    expect(formatClock(0.5)).toBe('12:00');
    expect(formatClock(0.75, 10)).toBe('18:00');
    expect(formatClock(0.999, 10)).toBe('23:50');
    expect(formatClock(1.25)).toBe('06:00');
  });

  it('formats play time', () => {
    expect(formatPlaytime(59)).toBe('0m');
    expect(formatPlaytime(125)).toBe('2m');
    expect(formatPlaytime(3 * 3600 + 12 * 60)).toBe('3h 12m');
  });
});

describe('labels', () => {
  it('names keys and mouse buttons', () => {
    expect(keyLabel('KeyE')).toBe('E');
    expect(keyLabel('Digit4')).toBe('4');
    expect(keyLabel('Mouse0')).toBe('LMB');
    expect(keyLabel('Mouse2')).toBe('RMB');
    expect(keyLabel('ShiftLeft')).toBe('Shift');
    expect(keyLabel('Space')).toBe('Space');
    expect(keyLabel('F5')).toBe('F5');
    expect(keyLabel('Numpad7')).toBe('Num 7');
    expect(keyLabel('IntlBackslash')).toBe('Intl Backslash');
  });

  it('has a readable label for every input action', () => {
    for (const action of ACTIONS) {
      const label = actionLabel(action);
      expect(label.length).toBeGreaterThan(2);
      expect(label.charAt(0)).toBe(label.charAt(0).toUpperCase());
    }
    expect(actionLabel('someNewAction')).toBe('Some New Action');
  });

  it('derives names from content keys', () => {
    expect(titleCase('vanguard_slash1')).toBe('Vanguard Slash');
    expect(abilityFallbackName('vanguard_slash1', 'vanguard')).toBe('Slash');
    expect(abilityFallbackName('fire_bolt')).toBe('Fire Bolt');
    expect(abilityFallbackName('shade_', 'shade')).toBe('Shade');
  });

  it('converts colours and compares levels', () => {
    expect(cssColor(0xff8b3d)).toBe('#ff8b3d');
    expect(cssColor(0x00000a)).toBe('#00000a');
    expect(levelTone(10, 10)).toBe('even');
    expect(levelTone(13, 10)).toBe('hard');
    expect(levelTone(20, 10)).toBe('deadly');
    expect(levelTone(6, 10)).toBe('easy');
    expect(levelTone(1, 10)).toBe('trivial');
  });

  it('maps yaw to compass bearings (yaw 0 is north, positive yaw turns west)', () => {
    expect(bearingFromYaw(0)).toBe(0);
    expect(bearingFromYaw(Math.PI / 2)).toBeCloseTo(270);
    expect(bearingFromYaw(-Math.PI / 2)).toBeCloseTo(90);
    expect(compassPoint(0)).toBe('N');
    expect(compassPoint(92)).toBe('E');
    expect(compassPoint(225)).toBe('SW');
    expect(compassPoint(359)).toBe('N');
  });
});

describe('creation inputs', () => {
  it('parses seeds from digits or free text', () => {
    expect(parseSeed('1337')).toBe(1337);
    expect(parseSeed('  42 ')).toBe(42);
    expect(parseSeed('')).toBe(1);
    expect(parseSeed('0')).toBe(1);
    const word = parseSeed('emberfall');
    expect(word).toBe(parseSeed('emberfall'));
    expect(word).not.toBe(parseSeed('Emberfall'));
    for (const text of ['9999999999', 'a', 'x'.repeat(24)]) {
      const seed = parseSeed(text);
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThan(0);
      expect(seed).toBeLessThan(2 ** 31);
    }
  });

  it('sanitizes character names', () => {
    expect(sanitizeName('  Kaelis   Vane ')).toBe('Kaelis Vane');
    expect(sanitizeName('<b>Tor</b>')).toBe('bTorb');
    expect(sanitizeName("D'Ara-Lin")).toBe("D'Ara-Lin");
    expect(sanitizeName('x'.repeat(40))).toHaveLength(16);
    expect(sanitizeName('   ')).toBe('');
  });
});
