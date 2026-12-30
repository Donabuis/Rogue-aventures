/** Title flow: title screen, character creation and the saved-journey list. No game runs behind it. */
import { GAME_TITLE } from '../../core/constants';
import { rand2 } from '../../core/rng';
import { classes } from '../../content';
import { loadContent } from '../../content/load';
import type { Appearance, ClassDef } from '../../sim/progression/types';
import type { UiContext } from './context';
import { button, h, icon } from './dom';
import { cssColor, formatPlaytime, NAME_MAX, parseSeed, sanitizeName, titleCase } from './format';
import { generateName } from './names';
import { attachTooltip } from './tooltip';
import type { SaveSource, SaveSummary } from './types';

export interface TitleFlow {
  show(): void;
  hide(): void;
  readonly visible: boolean;
  update(dt: number): void;
  /** Escape: step back from a sub-screen to the title menu. True when it did. */
  back(): boolean;
  setSaveSource(source: SaveSource | null): void;
  dispose(): void;
}

type View = 'main' | 'create' | 'saves';

const SKIN_TONES = [0xf6d7b8, 0xe8b88a, 0xd19a6a, 0xb97a4e, 0x8d5a38, 0x5f3b25, 0xa9b996, 0x9fb0d0];
const HAIR_COLORS = [0x1b1614, 0x4a3222, 0x7a4a26, 0xb5762f, 0xe0c068, 0xf1ead8, 0x9a9a9a, 0xb33a2a, 0x3f6fb5, 0x6a3f8f, 0x3f8f5a];
const OUTFIT_COLORS = [0x8a8f98, 0x4f7a3a, 0x3f4f9a, 0x2f2a3a, 0x9a3a32, 0x7a5536, 0xe8e2d0, 0x2f7f86, 0x6a3f8f, 0xc86a2a, 0x39424f];
const TRIM_COLORS = [0xd9a441, 0x7a5536, 0xc9b458, 0xb76bff, 0xe8e2d0, 0x9a3a32, 0x2f7f86, 0x6fb04a, 0x4c8fff, 0x1e222b, 0xff8b3d];
export const HAIR_STYLES = ['Cropped', 'Tousled', 'Long', 'Topknot', 'Braid', 'Shaved'];
export const BUILDS = ['Lean', 'Sturdy', 'Broad'];

const CARD_STATS: Array<[stat: string, label: string, color: string]> = [
  ['maxHp', 'Health', 'var(--ra-hp)'], ['maxMp', 'Mana', 'var(--ra-mp)'], ['maxStamina', 'Stamina', 'var(--ra-st)'],
  ['power', 'Power', 'var(--ra-ember)'], ['armor', 'Armor', 'var(--ra-steel)'],
];

// --- animated backdrop ------------------------------------------------------

const SKY: Array<[at: number, r: number, g: number, b: number]> = [
  [0, 10, 13, 24], [0.35, 26, 24, 46], [0.62, 78, 36, 52], [0.82, 190, 78, 34], [1, 255, 176, 92],
];
const LAYERS: Array<{ speed: number; base: number; amp: number; freq: number; color: string; trees: boolean }> = [
  { speed: 1.2, base: 0.03, amp: 0.13, freq: 0.021, color: '#5e3444', trees: false },
  { speed: 2.6, base: 0.1, amp: 0.1, freq: 0.033, color: '#3c2a3e', trees: false },
  { speed: 5.2, base: 0.19, amp: 0.08, freq: 0.047, color: '#231f31', trees: true },
  { speed: 9.5, base: 0.3, amp: 0.06, freq: 0.07, color: '#11131b', trees: true },
];

/** Smooth 1D value noise in 0..1. */
function noise1(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = rand2(seed, i, 0);
  const b = rand2(seed, i + 1, 0);
  return a + (b - a) * f * f * (3 - 2 * f);
}

function createBackdrop(): { canvas: HTMLCanvasElement; resize(): void; draw(time: number): void } {
  const canvas = document.createElement('canvas');
  canvas.className = 'ra-title-backdrop';
  const ctx = canvas.getContext('2d');
  let cols = 0;
  let rows = 0;

  function ridge(layer: number, wx: number): number {
    const l = LAYERS[layer];
    const n = 0.62 * noise1(wx * l.freq, 11 + layer * 7) + 0.38 * noise1(wx * l.freq * 2.7, 31 + layer * 7);
    const step = layer < 2 ? 2 : 1;
    return Math.floor((rows * (0.6 + l.base) - rows * l.amp * n) / step) * step;
  }

  return {
    canvas,
    resize(): void {
      const pixel = Math.max(3, Math.round(innerHeight / 144));
      cols = Math.max(1, Math.ceil(innerWidth / pixel));
      rows = Math.max(1, Math.ceil(innerHeight / pixel));
      canvas.width = cols;
      canvas.height = rows;
    },
    draw(time: number): void {
      if (!ctx || rows === 0) return;
      const horizon = rows * 0.66;
      for (let y = 0; y < rows; y += 2) {
        const t = Math.min(1, y / horizon);
        let k = 1;
        while (k < SKY.length - 1 && SKY[k][0] < t) k++;
        const a = SKY[k - 1];
        const b = SKY[k];
        const f = (t - a[0]) / (b[0] - a[0]);
        ctx.fillStyle = `rgb(${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)},${Math.round(a[3] + (b[3] - a[3]) * f)})`;
        ctx.fillRect(0, y, cols, 2);
      }
      for (let i = 0; i < 70; i++) {
        const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(time * (0.4 + rand2(5, i, 2)) + i));
        ctx.fillStyle = `rgba(255,236,200,${(twinkle * (1 - rand2(5, i, 1)) * 0.9).toFixed(2)})`;
        ctx.fillRect(Math.floor(rand2(5, i, 0) * cols), Math.floor(rand2(5, i, 1) * rows * 0.45), 1, 1);
      }
      // Sun: a pixel disc sitting on the horizon, with a soft outer ring.
      const sunX = Math.round(cols * 0.7);
      const sunY = Math.round(horizon - rows * 0.02);
      for (const [radius, color] of [[rows * 0.17, 'rgba(255,170,90,0.16)'], [rows * 0.115, '#ffd08a']] as const) {
        ctx.fillStyle = color;
        for (let dy = -Math.floor(radius); dy <= radius; dy++) {
          const half = Math.floor(Math.sqrt(radius * radius - dy * dy));
          ctx.fillRect(sunX - half, sunY + dy, half * 2 + 1, 1);
        }
      }
      for (let layer = 0; layer < LAYERS.length; layer++) {
        const l = LAYERS[layer];
        const scroll = Math.floor(time * l.speed);
        ctx.fillStyle = l.color;
        for (let x = 0; x < cols; x++) {
          const wx = x + scroll;
          const top = ridge(layer, wx);
          ctx.fillRect(x, top, 1, rows - top);
          if (!l.trees) continue;
          // Blocky trees: a one-wide trunk under a three-wide canopy, placed by a per-column hash.
          for (let o = -1; o <= 1; o++) {
            if (rand2(77 + layer, wx + o, 3) >= 0.05) continue;
            const ground = ridge(layer, wx + o);
            const tall = 6 + Math.floor(rand2(78 + layer, wx + o, 4) * 3);
            if (o === 0) ctx.fillRect(x, ground - tall, 1, tall);
            else ctx.fillRect(x, ground - tall + 1, 1, 3);
          }
        }
      }
      for (let i = 0; i < 46; i++) {
        const rise = (time * (3 + rand2(9, i, 1) * 6) + rand2(9, i, 2) * rows) % (rows * 0.75);
        const x = rand2(9, i, 0) * cols + Math.sin(time * 0.6 + i) * 3;
        ctx.fillStyle = `rgba(255,${150 + Math.floor(rand2(9, i, 3) * 70)},70,${(0.85 * (1 - rise / (rows * 0.75))).toFixed(2)})`;
        ctx.fillRect(Math.floor(x), Math.floor(rows - rise), 1, 1);
      }
    },
  };
}

// --- character preview --------------------------------------------------------

const PREVIEW_COLS = 14;
const PREVIEW_ROWS = 23;
const PREVIEW_CELL = 8;

function drawPreview(canvas: HTMLCanvasElement, look: Appearance): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const cell = (x: number, y: number, w: number, hgt: number, color: number, brightness = 1): void => {
    const r = Math.min(255, ((color >> 16) & 255) * brightness);
    const g = Math.min(255, ((color >> 8) & 255) * brightness);
    const b = Math.min(255, (color & 255) * brightness);
    ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    ctx.fillRect(x * PREVIEW_CELL, y * PREVIEW_CELL, w * PREVIEW_CELL, hgt * PREVIEW_CELL);
  };
  const wide = look.build === 2 ? 1 : 0;
  const lean = look.build === 0 ? 1 : 0;
  const torsoX = 4 - wide;
  const torsoW = 6 + wide * 2;
  const armW = 2 - lean;
  // legs and boots
  cell(4, 15, 3, 6, look.secondary, 0.85);
  cell(7, 15, 3, 6, look.secondary, 0.7);
  cell(4 - wide, 21, 3 + wide, 2, 0x2a2622);
  cell(7, 21, 3 + wide, 2, 0x221f1c);
  // torso, belt and arms
  cell(torsoX, 8, torsoW, 7, look.primary);
  cell(torsoX + torsoW / 2, 8, torsoW / 2, 7, look.primary, 0.82);
  cell(torsoX, 13, torsoW, 1, look.secondary);
  cell(6, 13, 2, 1, 0xecbb4c);
  cell(torsoX - armW, 8, armW, 6, look.primary, 0.9);
  cell(torsoX + torsoW, 8, armW, 6, look.primary, 0.72);
  cell(torsoX - armW, 14, armW, 1, look.skin);
  cell(torsoX + torsoW, 14, armW, 1, look.skin, 0.85);
  // head
  cell(4, 2, 6, 6, look.skin);
  cell(7, 2, 3, 6, look.skin, 0.9);
  cell(5, 5, 1, 1, 0x1c1a1f);
  cell(8, 5, 1, 1, 0x1c1a1f);
  // hair
  const hair = look.hair;
  switch (look.hairStyle) {
    case 0:
      cell(4, 1, 6, 2, hair);
      cell(4, 3, 1, 1, hair);
      cell(9, 3, 1, 1, hair, 0.85);
      break;
    case 1:
      cell(3, 1, 8, 2, hair);
      cell(4, 0, 2, 1, hair);
      cell(7, 0, 3, 1, hair, 0.85);
      cell(4, 3, 2, 1, hair);
      cell(9, 3, 1, 2, hair, 0.85);
      break;
    case 2:
      cell(4, 1, 6, 2, hair);
      cell(3, 2, 1, 8, hair);
      cell(10, 2, 1, 8, hair, 0.82);
      cell(4, 3, 1, 2, hair);
      break;
    case 3:
      cell(4, 1, 6, 2, hair);
      cell(6, 0, 2, 1, hair, 0.85);
      break;
    case 4:
      cell(4, 1, 6, 2, hair);
      cell(10, 2, 1, 3, hair, 0.85);
      cell(10, 5, 2, 7, hair, 0.8);
      cell(10, 12, 2, 1, look.secondary);
      break;
    default:
      cell(4, 1, 6, 1, hair, 0.7);
      break;
  }
}

// --- title flow -----------------------------------------------------------------

export function createTitleFlow(ui: UiContext): TitleFlow {
  const { client } = ui;
  const backdrop = createBackdrop();
  const stage = h('div', 'ra-title-stage');
  const el = h('div', 'ra-title', backdrop.canvas, h('div', 'ra-title-shade'), stage);
  el.hidden = true;
  ui.root.append(el);

  let visible = false;
  let view: View = 'main';
  let time = 0;
  let frameTimer = 0;
  let saveSource: SaveSource | null = null;

  const click = (fn: () => void) => (): void => {
    ui.sfx('ui_click');
    fn();
  };

  function listSaves(): SaveSummary[] {
    try {
      return saveSource?.list() ?? [];
    } catch (err) {
      console.error('[ui] could not list saved journeys', err);
      return [];
    }
  }

  // --- main menu ---
  function renderMain(): void {
    const saves = listSaves();
    const words = GAME_TITLE.split(' ');
    const wordmark = h('h1', 'ra-wordmark', h('span', 'ra-wordmark-a', words[0] ?? GAME_TITLE), h('span', 'ra-wordmark-b', words.slice(1).join(' ')));
    const cont = button('Continue', click(() => setView('saves')), { icon: 'play' });
    cont.disabled = saves.length === 0;
    const hint = h('div', 'ra-title-hint', saves.length ? `${saves.length} saved ${saves.length === 1 ? 'journey' : 'journeys'}` : 'No saved journeys yet');
    const menu = h(
      'nav',
      'ra-title-menu',
      button('New Journey', click(() => setView('create')), { icon: 'flag', variant: 'primary' }),
      cont,
      hint,
      button('Journeys', click(() => ui.api.openPanel('journeys')), { icon: 'book' }),
      button('Settings', click(() => ui.api.openPanel('settings')), { icon: 'gear' }),
      button('How to Play', click(() => ui.api.openPanel('help')), { icon: 'book' }),
    );
    stage.replaceChildren(
      h('div', 'ra-title-main', wordmark, h('p', 'ra-title-tagline', 'An endless voxel world that remembers every step you take.'), menu),
      h('div', 'ra-title-foot', 'Dig, build, glide and fight across seeded lands. Nothing you earn is ever taken back.'),
    );
  }

  // --- saved journeys ---
  function renderSaves(): void {
    const saves = listSaves();
    const list = h('div', 'ra-save-list');
    for (const save of saves) {
      const cls = classes.find(save.classKey);
      const meta = [
        `Level ${save.level} ${cls?.name ?? titleCase(save.classKey)}`,
        save.zone,
        save.playtime !== undefined ? formatPlaytime(save.playtime) : undefined,
        save.savedAt !== undefined ? new Date(save.savedAt).toLocaleDateString() : undefined,
      ].filter(Boolean).join('  ·  ');
      const row = h(
        'div',
        'ra-save ra-frame',
        icon(cls?.icon ?? 'flag', cls?.color ?? 0xff8b3d, 34),
        h('div', 'ra-save-text', h('div', 'ra-save-name', save.name, save.hardcore ? h('span', 'ra-chip ra-chip-bad', 'Hardcore') : null), h('div', 'ra-save-meta', meta)),
        button('Continue', click(() => saveSource?.load(save.slot)), { variant: 'primary' }),
      );
      const remove = saveSource?.remove;
      if (remove) {
        let armed = false;
        const del = button('', () => {
          if (!armed) {
            armed = true;
            del.classList.add('ra-btn-danger');
            del.title = 'Press again to delete this journey forever';
            return;
          }
          ui.sfx('ui_click');
          remove.call(saveSource, save.slot);
          renderSaves();
        }, { icon: 'cross', variant: 'ghost', title: 'Delete journey' });
        row.append(del);
      }
      list.append(row);
    }
    if (!saves.length) list.append(h('p', 'ra-note', 'No saved journeys yet.'));
    stage.replaceChildren(
      h('section', 'ra-create ra-frame ra-saves',
        h('header', 'ra-create-head', button('Back', click(() => setView('main')), { variant: 'ghost' }), h('h2', null, 'Continue a journey')),
        h('div', 'ra-create-body ra-create-single', list)),
    );
  }

  // --- character creation ---
  const draft = {
    name: '',
    classKey: '',
    seed: '',
    hardcore: false,
    outfitTouched: false,
    look: { skin: SKIN_TONES[1], hair: HAIR_COLORS[1], hairStyle: 0, primary: OUTFIT_COLORS[0], secondary: TRIM_COLORS[0], build: 1 } as Appearance,
  };
  const randomSeed = (): string => String(1 + Math.floor(Math.random() * 0x7ffffffe));

  function classCard(cls: ClassDef, all: readonly ClassDef[], onPick: () => void): HTMLButtonElement {
    const stats = h('div', 'ra-class-stats');
    for (const [stat, label, color] of CARD_STATS) {
      const value = cls.baseStats[stat] ?? 0;
      let max = 1;
      for (const other of all) max = Math.max(max, other.baseStats[stat] ?? 0);
      const fill = h('span', 'ra-class-stat-fill');
      fill.style.width = `${Math.round((value / max) * 100)}%`;
      fill.style.background = color;
      stats.append(h('span', 'ra-class-stat-label', label), h('span', 'ra-class-stat-bar', fill), h('span', 'ra-class-stat-value', String(Math.round(value))));
    }
    const weapons = h('div', 'ra-class-weapons');
    for (const w of cls.weaponTypes) {
      const chip = icon(w, 0xc5ccd8, 18, 'ra-class-weapon');
      attachTooltip(chip, titleCase(w));
      weapons.append(chip);
    }
    const card = h(
      'button',
      'ra-class-card ra-frame',
      h('div', 'ra-class-head', icon(cls.icon, cls.color, 34), h('div', 'ra-class-name', cls.name)),
      h('p', 'ra-class-desc', cls.description),
      stats,
      weapons,
    );
    card.type = 'button';
    card.dataset.class = cls.key;
    card.style.setProperty('--ra-class', cssColor(cls.color));
    card.addEventListener('click', click(onPick));
    return card;
  }

  function renderCreate(): void {
    const all = classes.all();
    if (!classes.has(draft.classKey)) draft.classKey = all[0]?.key ?? '';
    if (!draft.name) draft.name = generateName(Math.random);
    if (!draft.seed) draft.seed = randomSeed();

    const preview = document.createElement('canvas');
    preview.className = 'ra-preview';
    preview.width = PREVIEW_COLS * PREVIEW_CELL;
    preview.height = PREVIEW_ROWS * PREVIEW_CELL;
    const summary = h('div', 'ra-create-summary');
    const refresh = (): void => {
      drawPreview(preview, draft.look);
      const cls = classes.find(draft.classKey);
      summary.textContent = `${sanitizeName(draft.name) || 'A nameless wanderer'}, ${cls?.name ?? 'adventurer'}${draft.hardcore ? ' (hardcore)' : ''}`;
    };

    // Classes
    const grid = h('div', 'ra-class-grid');
    const cards: HTMLButtonElement[] = [];
    const appearanceBox = h('div', 'ra-swatch-rows');
    const pickClass = (cls: ClassDef): void => {
      draft.classKey = cls.key;
      if (!draft.outfitTouched) {
        draft.look.primary = cls.outfit.primary;
        draft.look.secondary = cls.outfit.secondary;
      }
      for (const c of cards) c.classList.toggle('ra-selected', c.dataset.class === cls.key);
      renderSwatches();
      refresh();
    };
    for (const cls of all) {
      const card = classCard(cls, all, () => pickClass(cls));
      cards.push(card);
      grid.append(card);
    }

    // Appearance
    const swatchRow = (label: string, colors: number[], key: 'skin' | 'hair' | 'primary' | 'secondary'): HTMLElement => {
      const row = h('div', 'ra-swatches');
      const list = colors.includes(draft.look[key]) ? colors : [draft.look[key], ...colors];
      for (const color of list) {
        const sw = h('button', `ra-swatch${draft.look[key] === color ? ' ra-selected' : ''}`);
        sw.type = 'button';
        sw.style.background = cssColor(color);
        sw.setAttribute('aria-label', `${label} ${cssColor(color)}`);
        sw.addEventListener('click', click(() => {
          draft.look[key] = color;
          if (key === 'primary' || key === 'secondary') draft.outfitTouched = true;
          renderSwatches();
          refresh();
        }));
        row.append(sw);
      }
      return h('div', 'ra-field-row', h('span', 'ra-field-label', label), row);
    };
    const choiceRow = (label: string, names: string[], key: 'hairStyle' | 'build'): HTMLElement => {
      const row = h('div', 'ra-segment');
      names.forEach((name, index) => {
        const b = h('button', `ra-segment-btn${draft.look[key] === index ? ' ra-selected' : ''}`, name);
        b.type = 'button';
        b.addEventListener('click', click(() => {
          draft.look[key] = index;
          renderSwatches();
          refresh();
        }));
        row.append(b);
      });
      return h('div', 'ra-field-row', h('span', 'ra-field-label', label), row);
    };
    function renderSwatches(): void {
      appearanceBox.replaceChildren(
        swatchRow('Skin', SKIN_TONES, 'skin'),
        swatchRow('Hair', HAIR_COLORS, 'hair'),
        choiceRow('Style', HAIR_STYLES, 'hairStyle'),
        swatchRow('Outfit', OUTFIT_COLORS, 'primary'),
        swatchRow('Trim', TRIM_COLORS, 'secondary'),
        choiceRow('Build', BUILDS, 'build'),
      );
    }

    // Name and seed
    const nameInput = h('input', 'ra-input');
    nameInput.type = 'text';
    nameInput.maxLength = NAME_MAX;
    nameInput.value = draft.name;
    nameInput.spellcheck = false;
    nameInput.autocomplete = 'off';
    nameInput.setAttribute('aria-label', 'Character name');
    nameInput.addEventListener('input', () => {
      draft.name = nameInput.value;
      refresh();
    });
    const seedInput = h('input', 'ra-input');
    seedInput.type = 'text';
    seedInput.maxLength = 24;
    seedInput.value = draft.seed;
    seedInput.spellcheck = false;
    seedInput.autocomplete = 'off';
    seedInput.setAttribute('aria-label', 'World seed');
    seedInput.addEventListener('input', () => {
      draft.seed = seedInput.value;
    });
    const diceName = button('', click(() => {
      draft.name = generateName(Math.random);
      nameInput.value = draft.name;
      refresh();
    }), { icon: 'dice', title: 'Random name', className: 'ra-btn-square' });
    diceName.setAttribute('aria-label', 'Random name');
    const diceSeed = button('', click(() => {
      draft.seed = randomSeed();
      seedInput.value = draft.seed;
    }), { icon: 'dice', title: 'Random seed', className: 'ra-btn-square' });
    diceSeed.setAttribute('aria-label', 'Random seed');

    // Hardcore
    const hardcoreBox = h('input', 'ra-check');
    hardcoreBox.type = 'checkbox';
    hardcoreBox.checked = draft.hardcore;
    const warning = h('p', 'ra-hardcore-warning', icon('alert', '#ef5a47', 16), 'One life. When this character dies the journey is over for good: no respawn, no reload.');
    warning.hidden = !draft.hardcore;
    hardcoreBox.addEventListener('change', () => {
      ui.sfx('ui_click');
      draft.hardcore = hardcoreBox.checked;
      warning.hidden = !draft.hardcore;
      hardcoreLabel.classList.toggle('ra-on', draft.hardcore);
      refresh();
    });
    const hardcoreLabel = h('label', `ra-toggle ra-hardcore${draft.hardcore ? ' ra-on' : ''}`, hardcoreBox, h('span', 'ra-toggle-box'), icon('skull', '#ef5a47', 18), h('span', null, 'Hardcore journey'));

    const begin = button('Begin Journey', () => {
      ui.sfx('ui_click');
      client.audio.unlock();
      const name = sanitizeName(draft.name) || generateName(Math.random);
      const classKey = draft.classKey;
      const seed = parseSeed(draft.seed);
      const character = { name, classKey, appearance: { ...draft.look }, hardcore: draft.hardcore };
      draft.name = '';
      draft.seed = '';
      client.startGame({ seed, character });
    }, { icon: 'play', variant: 'primary', className: 'ra-begin' });
    begin.disabled = all.length === 0;

    stage.replaceChildren(
      h('section', 'ra-create ra-frame',
        h('header', 'ra-create-head', button('Back', click(() => setView('main')), { variant: 'ghost' }), h('h2', null, 'New Journey')),
        h('div', 'ra-create-body',
          h('div', 'ra-create-col', h('h3', 'ra-heading', 'Choose a class'), grid),
          h('div', 'ra-create-col',
            h('h3', 'ra-heading', 'Name'),
            h('div', 'ra-input-row', nameInput, diceName),
            h('h3', 'ra-heading', 'Appearance'),
            h('div', 'ra-appearance', h('div', 'ra-preview-box', preview), appearanceBox),
            h('h3', 'ra-heading', 'World seed'),
            h('div', 'ra-input-row', seedInput, diceSeed),
            h('p', 'ra-note', 'The same seed always grows the same world.'),
            hardcoreLabel,
            warning)),
        h('footer', 'ra-create-foot', summary, begin)),
    );
    const current = classes.find(draft.classKey);
    if (current) pickClass(current);
    else {
      renderSwatches();
      refresh();
    }
  }

  function setView(next: View): void {
    view = next;
    if (next === 'main') renderMain();
    else if (next === 'create') renderCreate();
    else renderSaves();
  }

  const onResize = (): void => {
    if (!visible) return;
    backdrop.resize();
    backdrop.draw(time);
  };
  globalThis.addEventListener('resize', onResize);

  return {
    get visible(): boolean {
      return visible;
    },
    show(): void {
      // No Game exists yet on the title screen, so make sure the class registry is filled.
      loadContent();
      visible = true;
      el.hidden = false;
      backdrop.resize();
      backdrop.draw(time);
      setView('main');
    },
    hide(): void {
      if (!visible) return;
      visible = false;
      el.hidden = true;
      stage.replaceChildren();
    },
    update(dt: number): void {
      if (!visible) return;
      time += dt;
      frameTimer -= dt;
      if (frameTimer > 0) return;
      frameTimer = 1 / 14;
      backdrop.draw(time);
    },
    back(): boolean {
      if (!visible || view === 'main') return false;
      ui.sfx('ui_close');
      setView('main');
      return true;
    },
    setSaveSource(source: SaveSource | null): void {
      saveSource = source;
      if (visible && view !== 'create') setView(view === 'saves' && listSaves().length === 0 ? 'main' : view);
    },
    dispose(): void {
      globalThis.removeEventListener('resize', onResize);
      el.remove();
    },
  };
}
