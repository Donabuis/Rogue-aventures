import { describe, expect, it } from 'vitest';
import { DEFAULT_ICON_COLOR, ICON_IDS, hasIcon, iconDataUrl, iconSvg, shade } from './icons';

const REQUIRED = [
  // weapons
  'sword', 'greatsword', 'axe', 'mace', 'dagger', 'spear', 'bow', 'crossbow', 'staff', 'wand', 'shield', 'tome', 'fists',
  // armour slots
  'head', 'chest', 'legs', 'feet', 'ring', 'amulet',
  // consumables
  'potion', 'food', 'scroll', 'herb',
  // materials
  'ore', 'ingot', 'wood', 'stone', 'gem', 'cloth', 'leather', 'bone', 'essence',
  // tools
  'pickaxe', 'hatchet', 'shovel', 'sickle', 'torch',
  // abilities and statuses
  'slash', 'thrust', 'spin', 'guard', 'arrow', 'trap', 'fire', 'frost', 'shock', 'nature', 'shadow', 'radiant', 'heal', 'speed',
  'poison', 'bleed', 'stun', 'stealth', 'roar', 'leap', 'blink',
  // interface
  'heart', 'star', 'skull', 'coin', 'map', 'bag', 'book', 'gear', 'paw', 'key', 'home', 'flag', 'lock', 'check', 'cross', 'compass', 'quest',
];

/** Minimal well-formedness check: tags balance and every attribute value is quoted. */
function assertValidSvg(svg: string): void {
  expect(svg.startsWith('<svg ')).toBe(true);
  expect(svg.endsWith('</svg>')).toBe(true);
  expect(svg).toContain('viewBox="0 0 16 16"');
  const inner = svg.slice(svg.indexOf('>') + 1, -'</svg>'.length);
  expect(inner.length).toBeGreaterThan(20);
  const tags = inner.match(/<[^>]+>/g) ?? [];
  expect(tags.join('')).toBe(inner);
  for (const tag of tags) {
    expect(tag).toMatch(/^<(polygon|rect|circle|path)( [a-z-]+="[^"<>]*")+\/>$/);
    expect(tag).not.toMatch(/NaN|undefined|Infinity/);
  }
}

describe('icons', () => {
  it('draws at least 60 icons including every required id', () => {
    expect(ICON_IDS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(ICON_IDS).size).toBe(ICON_IDS.length);
    for (const id of REQUIRED) expect(ICON_IDS, id).toContain(id);
  });

  it('renders every icon to well-formed SVG', () => {
    for (const id of ICON_IDS) assertValidSvg(iconSvg(id, '#ff8b3d', 24));
  });

  it('renders distinct art for distinct ids', () => {
    const bodies = new Set(ICON_IDS.map((id) => iconSvg(id)));
    expect(bodies.size).toBe(ICON_IDS.length);
  });

  it('draws a neutral placeholder for unknown ids, including object prototype keys', () => {
    const unknown = iconSvg('definitely-not-an-icon');
    assertValidSvg(unknown);
    expect(iconSvg('constructor')).toBe(unknown);
    expect(iconSvg('__proto__')).toBe(unknown);
    expect(unknown).not.toBe(iconSvg('sword'));
    expect(hasIcon('sword')).toBe(true);
    expect(hasIcon('helmet')).toBe(true);
    expect(hasIcon('toString')).toBe(false);
  });

  it('resolves aliases to the drawn icon', () => {
    expect(iconSvg('helmet')).toBe(iconSvg('head'));
    expect(iconSvg('lightning', '#ffffff')).toBe(iconSvg('shock', '#ffffff'));
  });

  it('accepts hex strings and numbers, and ignores anything else', () => {
    expect(iconSvg('heart', 0xe0503f)).toBe(iconSvg('heart', '#e0503f'));
    expect(iconSvg('heart', '#f00')).toBe(iconSvg('heart', '#ff0000'));
    expect(iconSvg('heart', '#E0503F')).toContain('#e0503f');
    const hostile = iconSvg('heart', '"/><script>alert(1)</script>');
    expect(hostile).toBe(iconSvg('heart'));
    expect(hostile).toContain(DEFAULT_ICON_COLOR);
    expect(hostile).not.toContain('script');
  });

  it('sizes in design pixels or falls back to 1em', () => {
    expect(iconSvg('coin', undefined, 32)).toContain('width:calc(var(--u, 1px) * 32)');
    expect(iconSvg('coin')).toContain('width:1em');
    expect(iconSvg('coin', undefined, -5)).toContain('width:1em');
    expect(iconSvg('coin', undefined, Number.NaN)).toContain('width:1em');
  });

  it('builds data URLs with an explicit pixel size for canvas drawing', () => {
    const url = iconDataUrl('home', '#ffc27a', 48);
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1));
    expect(svg).toContain('width="48" height="48"');
    expect(svg).toContain('#ffc27a');
  });

  it('shades colours towards white and black', () => {
    expect(shade('#808080', 0)).toBe('#808080');
    expect(shade('#808080', 1)).toBe('#ffffff');
    expect(shade('#808080', -1)).toBe('#000000');
    expect(shade('#102030', 0.5)).toBe('#889098');
  });
});
