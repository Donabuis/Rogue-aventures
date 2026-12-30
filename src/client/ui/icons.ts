/**
 * Procedural icon renderer. Every icon is a short list of flat shapes on a 16x16 grid, drawn as inline
 * SVG with a dark outline so it reads on any panel. Shapes are coloured by role: the caller's colour and
 * two shades derived from it, plus a few fixed material colours (steel, wood, gold, parchment).
 * Pure string building: no DOM, so it also runs in tests and workers.
 */

type Role = 'm' | 'd' | 'l' | 'k' | 'w' | 's' | 'b' | 'g' | 'r';

type Shape =
  | { t: 'poly'; role: Role; pts: string }
  | { t: 'rect'; role: Role; x: number; y: number; w: number; h: number }
  | { t: 'circle'; role: Role; cx: number; cy: number; r: number }
  | { t: 'path'; role: Role; d: string }
  | { t: 'stroke'; role: Role; d: string; width: number }
  | { t: 'ring'; role: Role; cx: number; cy: number; r: number; width: number };

const P = (role: Role, pts: string): Shape => ({ t: 'poly', role, pts });
const R = (role: Role, x: number, y: number, w: number, h: number): Shape => ({ t: 'rect', role, x, y, w, h });
const C = (role: Role, cx: number, cy: number, r: number): Shape => ({ t: 'circle', role, cx, cy, r });
const D = (role: Role, d: string): Shape => ({ t: 'path', role, d });
const S = (role: Role, d: string, width: number): Shape => ({ t: 'stroke', role, d, width });
const O = (role: Role, cx: number, cy: number, r: number, width: number): Shape => ({ t: 'ring', role, cx, cy, r, width });

const n2 = (v: number): string => String(Math.round(v * 100) / 100);

/** Points of a star with `points` tips, alternating between the outer and inner radius. */
function starPts(cx: number, cy: number, points: number, outer: number, inner: number, rotation = -Math.PI / 2): string {
  const out: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / points;
    out.push(`${n2(cx + Math.cos(a) * r)},${n2(cy + Math.sin(a) * r)}`);
  }
  return out.join(' ');
}

/** Outline of a cog wheel with square teeth. */
function gearPts(cx: number, cy: number, teeth: number, outer: number, inner: number): string {
  const out: string[] = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step - Math.PI / 2;
    for (const [da, r] of [[-0.3, inner], [-0.18, outer], [0.18, outer], [0.3, inner]] as const) {
      out.push(`${n2(cx + Math.cos(a + da * step * 1.6) * r)},${n2(cy + Math.sin(a + da * step * 1.6) * r)}`);
    }
  }
  return out.join(' ');
}

const DROPLET = 'M8,1.5 Q13,8 13,10.5 Q13,15 8,15 Q3,15 3,10.5 Q3,8 8,1.5 Z';
const SHIELD = '2,2 14,2 14,8 8,15 2,8';

const ICONS: Record<string, Shape[]> = {
  // --- weapons
  sword: [P('m', '12,1 15,1 15,4 8,11 5,8'), P('l', '12,1 15,1 6.5,9.5 5,8'), P('d', '4,6 10,12 9,13 3,7'), P('b', '5,10 6,11 3,14 2,13'), R('g', 1, 13, 2, 2)],
  greatsword: [P('m', '5.5,3 8,0.5 10.5,3 10.5,10 5.5,10'), P('l', '8,0.5 10.5,3 10.5,10 8,10'), R('d', 7.6, 3, 0.8, 6.5), R('d', 2.5, 10, 11, 2), R('b', 7, 12, 2, 2.5), R('g', 6.3, 14, 3.4, 1.6)],
  axe: [R('b', 7, 2, 2, 13), P('m', '9,2 13,1 15,5 13,9 9,8'), P('l', '13,1 15,5 13,9 13.4,5'), P('d', '7,3 4.5,4 4.5,6.5 7,7')],
  mace: [R('b', 7, 8, 2, 6.5), P('m', '5,1 11,1 13,3 13,7 11,9 5,9 3,7 3,3'), R('l', 5, 2.6, 2, 2), R('d', 3, 4.6, 10, 1.1), R('g', 6.4, 14, 3.2, 1.6)],
  dagger: [P('m', '11,3 14,2 13,5 8,10 6,8'), P('l', '14,2 13,5 7,9 6,8'), P('d', '4.5,6.5 9.5,11.5 8.5,12.5 3.5,7.5'), P('b', '5.5,10 6.5,11 4,13.5 3,12.5'), C('g', 3, 13.5, 1.2)],
  spear: [P('b', '2,13 3,14 11,6 10,5'), P('m', '9,4 15,1 12,7'), P('l', '15,1 12,7 11.6,4.4'), P('g', '9,5.6 10.4,7 9.6,7.8 8.2,6.4')],
  bow: [S('w', 'M5,1.5 L5,14.5', 0.6), S('m', 'M5,1.5 Q14,8 5,14.5', 1.9), R('d', 8.6, 6.8, 1.8, 2.4), S('s', 'M2,8 L12,8', 0.9), P('l', '11.5,6.2 15,8 11.5,9.8')],
  crossbow: [R('b', 7, 3, 2, 11), S('w', 'M2,7.5 L14,7.5', 0.6), S('m', 'M2,7.5 Q8,1 14,7.5', 1.9), R('s', 7.6, 1.5, 0.8, 6), P('l', '6.8,2.4 8,0.4 9.2,2.4'), R('d', 6.3, 13.4, 3.4, 1.8)],
  staff: [P('b', '3,14 4.2,15 10.5,6.5 9.3,5.5'), P('g', '8.6,6.2 10.4,7.6 9.6,8.6 7.8,7.2'), C('m', 11.3, 4.5, 3.2), C('l', 10.3, 3.5, 1.1)],
  wand: [P('b', '2.5,12.5 3.5,13.5 9.5,7.5 8.5,6.5'), P('m', starPts(11.3, 4.7, 4, 3.8, 1.3)), R('l', 3, 3, 1.2, 1.2), R('l', 13, 10.5, 1.2, 1.2), R('l', 5.6, 6, 1, 1)],
  shield: [P('m', SHIELD), P('d', '4,4 12,4 12,8 8,12.5 4,8'), P('l', '4,4 8,4 8,12.5 4,8')],
  tome: [R('m', 3, 2, 10.5, 12), R('d', 3, 2, 2, 12), R('w', 12.4, 3, 1.3, 10), P('g', '8.6,5 11,8 8.6,11 6.2,8')],
  fists: [R('b', 5, 10.5, 6, 4.5), R('g', 5, 10.5, 6, 1.2), R('m', 3, 3.5, 10, 7), R('d', 5.3, 3.5, 0.6, 4), R('d', 7.8, 3.5, 0.6, 4), R('d', 10.3, 3.5, 0.6, 4), P('l', '3,7.6 8.4,7.6 8.4,10.5 4,10.5')],
  // --- armour slots
  head: [P('m', '3,13 3,5 5,2 11,2 13,5 13,13 10,13 10,8 6,8 6,13'), P('l', '5,2 8,2 8,4.5 4,5.5'), R('d', 3, 6.6, 10, 1.2), R('d', 7.4, 7.8, 1.2, 3.4)],
  chest: [P('m', '3,2 6,2 8,4 10,2 13,2 15,5 13,7 12,6 12,14 4,14 4,6 3,7 1,5'), P('l', '5,6 8,6 8,11 5,11'), R('d', 4, 11.4, 8, 1.3), R('g', 7.2, 11.2, 1.6, 1.7)],
  legs: [P('m', '4,2 12,2 13,14 9,14 8,7 7,14 3,14'), R('d', 4, 2, 8, 1.8), R('l', 3.8, 8.6, 3, 1.5), R('l', 9.2, 8.6, 3, 1.5)],
  feet: [P('m', '5,2 10,2 10,9 14,11 14,14 5,14'), R('l', 5, 2, 5, 1.8), R('d', 4.5, 13, 10, 1.6)],
  ring: [O('m', 8, 10, 4, 2), P('l', '8,1 10.6,3.6 8,6.2 5.4,3.6'), P('w', '8,2.2 9.2,3.6 8,3.6')],
  amulet: [S('s', 'M3,1 L8,8 L13,1', 0.9), P('m', '8,6.5 11.5,10.5 8,15 4.5,10.5'), P('l', '8,6.5 9.8,10.5 8,10.5 6.2,10.5')],
  // --- consumables
  potion: [P('w', '6.5,5 9.5,5 13,10 12,14 4,14 3,10'), P('m', '4.2,8.6 11.8,8.6 13,10.4 12,14 4,14 3,10.4'), R('l', 5.4, 10.2, 1.4, 2.2), R('w', 6.5, 2.4, 3, 2.8), R('b', 6.3, 1, 3.4, 1.6)],
  food: [S('w', 'M9,9 L13.2,13.2', 1.8), C('w', 13.6, 12.4, 1.2), C('w', 12.4, 13.6, 1.2), C('m', 6.2, 6.2, 4.6), C('l', 4.8, 4.8, 1.3)],
  scroll: [R('w', 3.2, 3, 9.6, 10), R('d', 5, 5.6, 6, 0.8), R('d', 5, 7.4, 6, 0.8), R('d', 5, 9.2, 4, 0.8), R('m', 2, 2, 12, 2.4), R('m', 2, 11.6, 12, 2.4)],
  herb: [S('d', 'M8,15 L8,7', 1.2), P('m', '8,8 3,6.5 2,2 6.5,3'), P('m', '8,7 13,5.5 14,1 9.5,2'), P('l', '8,12.5 12,12 13,9.5 10,10')],
  // --- materials
  ore: [P('r', '2,10 4,4 9,2 14,6 14,12 10,14 4,14'), R('m', 5, 6, 2.2, 2.2), R('m', 9, 4.6, 2.2, 2.2), R('m', 8, 9, 3, 2.2), R('m', 4, 10.4, 2, 1.8), R('l', 9, 4.6, 1, 1), R('l', 5, 6, 1, 1)],
  ingot: [P('l', '4,5.5 12,5.5 14,9 2,9'), P('m', '2,9 14,9 13,13 3,13'), R('d', 3, 12, 10, 1)],
  wood: [R('m', 5, 4, 9, 8), R('d', 9, 5.8, 3.4, 0.8), R('d', 10, 9, 3, 0.8), C('l', 5, 8, 4), O('d', 5, 8, 2, 0.7)],
  stone: [P('m', '2,11 4,5 8,3 13,5 14,10 11,14 5,14'), P('l', '4,5 8,3 10.5,5 6,7.4'), S('d', 'M8,8.4 L10,10.4 L9,12.4', 0.7)],
  gem: [P('m', '5,2 11,2 14,6 8,15 2,6'), P('l', '5,2 11,2 9.6,6 6.4,6'), P('d', '6.4,6 9.6,6 8,15'), R('w', 4.4, 3.6, 1.1, 1.1)],
  cloth: [P('m', '2,5 12,3 14,5 14,8 4,10 2,8'), P('d', '2,8 4,10 14,8 14,10 4,12 2,10'), P('m', '2,10 4,12 14,10 14,12.4 4,14.4 2,12.4'), P('l', '2,5 12,3 14,5 4,7')],
  leather: [P('m', '4,2 6,3 10,3 12,2 13,5 15,7 13,9 13,12 15,14 11,13 8,14 5,13 1,14 3,12 3,9 1,7 3,5'), P('l', '6,5.5 10,5.5 10.6,10 5.4,10')],
  bone: [S('m', 'M5,11 L11,5', 2.2), C('m', 3.9, 10, 1.6), C('m', 6, 12.1, 1.6), C('m', 10, 3.9, 1.6), C('m', 12.1, 6, 1.6)],
  essence: [P('m', '8,1 11,6 13,9.4 11,13.6 8,15 5,13.6 3,9.4 5,6'), P('l', '8,6 10,9 9.6,12 8,13 6.4,12 6,9'), C('w', 8, 10.4, 1.2)],
  // --- tools
  pickaxe: [S('b', 'M9.6,5 L3,14', 1.8), S('m', 'M3,5.4 Q9,0.6 14,8', 2.2)],
  hatchet: [S('b', 'M4,14.4 L10.6,4.4', 1.8), P('m', '8.6,2 13,3 14.4,7.4 11,8.4 9.6,6.2'), P('l', '13,3 14.4,7.4 12.8,7.8')],
  shovel: [S('b', 'M12.4,2.4 L6.6,8.6', 1.6), S('b', 'M10.8,1.2 L13.8,3.8', 1.4), P('m', '6,6.6 9.4,10 6,14 2,14 2,10'), P('l', '6,6.6 7.6,8.2 4,12 2,10')],
  sickle: [S('b', 'M4,15 L6.4,10', 1.8), D('m', 'M5.4,10.6 Q2,2 12.4,1.4 Q6.6,4.6 7.6,10 Z')],
  torch: [P('b', '6.6,8 9.4,8 9,15 7,15'), D('m', 'M8,1 Q12.4,5 10.6,8 L5.4,8 Q3.6,5 8,1 Z'), D('l', 'M8,4 Q10,6 9,8 L7,8 Q6,6 8,4 Z'), R('d', 6.2, 8, 3.6, 1.2)],
  hammer: [S('b', 'M4,14.4 L9.6,6.6', 1.8), P('m', '7,3.4 11,1 15,6 11.4,8.6'), P('l', '11,1 15,6 13.6,7')],
  // --- abilities and statuses
  slash: [D('m', 'M2,14 Q2,3 14,2 Q6.4,6 5.4,14 Z'), R('l', 10.6, 9.6, 1.6, 1.6), R('l', 13, 12.6, 1.1, 1.1)],
  thrust: [P('m', '2,7 9,7 9,4 15,8 9,12 9,9 2,9'), R('l', 1, 3.8, 4.4, 1), R('l', 1, 11.2, 4.4, 1)],
  spin: [S('m', 'M8,3 A5,5 0 1,1 3,8', 2), P('m', '0.4,8.6 5.6,8.6 3,5')],
  guard: [P('m', SHIELD), P('d', '4,4 12,4 12,8 8,12.5 4,8'), P('l', '4,5.6 8,8.6 12,5.6 12,7.8 8,10.8 4,7.8')],
  arrow: [S('b', 'M3,13 L12,4', 1.2), P('m', '9.8,2 14,2 14,6.2'), P('l', '2,10 6,14 3,14 2,13')],
  trap: [R('d', 2, 11, 12, 2.2), P('m', '2,11 3.4,6 5,11 6.4,6 8,11 9.6,6 11,11 12.6,6 14,11'), C('l', 8, 12.1, 1.1)],
  fire: [D('m', 'M8,1 Q13,6 12,10 Q12,15 8,15 Q4,15 4,10 Q4,7 6,5 Q6,8 8,8 Q7,4 8,1 Z'), D('l', 'M8,8.4 Q10.4,10.6 10,12.6 Q9.4,14 8,14 Q6.6,14 6,12.6 Q6,10.6 8,8.4 Z')],
  frost: [S('m', 'M8,1 L8,15 M2,4.5 L14,11.5 M2,11.5 L14,4.5', 1.4), S('m', 'M6,2.4 L8,4.4 L10,2.4 M6,13.6 L8,11.6 L10,13.6', 1), P('l', '8,6.2 9.8,8 8,9.8 6.2,8')],
  shock: [P('m', '9.4,1 3,9 7,9 6,15 13,6.4 9,6.4'), P('l', '9.4,1 5.6,5.8 8,5.8')],
  nature: [D('m', 'M3,13 Q2,4 13,2 Q14,12 5,13 Z'), S('d', 'M3,14 L11,5', 0.8)],
  shadow: [C('d', 8, 8, 6.4), C('m', 8, 8, 4.2), C('k', 8, 8, 2.1), R('l', 12.6, 2, 1.1, 1.1), R('l', 2.2, 12.4, 1.1, 1.1)],
  radiant: [P('m', starPts(8, 8, 4, 7.6, 2.2)), P('l', '8,5 11,8 8,11 5,8'), C('w', 8, 8, 1.3)],
  heal: [P('m', '6,2 10,2 10,6 14,6 14,10 10,10 10,14 6,14 6,10 2,10 2,6 6,6'), R('l', 6.8, 2.8, 1.2, 3.6)],
  speed: [P('m', '2,3 6,3 10,8 6,13 2,13 6,8'), P('l', '8,3 11,3 15,8 11,13 8,13 12,8')],
  poison: [D('m', DROPLET), C('l', 6.4, 10.4, 1.2), C('l', 9.6, 12, 0.8), C('m', 13.2, 3, 1), C('m', 3, 4, 0.8)],
  bleed: [
    D('m', 'M8,2 Q11.5,7 11.5,9 Q11.5,12 8,12 Q4.5,12 4.5,9 Q4.5,7 8,2 Z'),
    D('m', 'M3,10 Q4.5,12.5 4.5,13.3 Q4.5,14.8 3,14.8 Q1.5,14.8 1.5,13.3 Q1.5,12.5 3,10 Z'),
    D('m', 'M13,10 Q14.5,12.5 14.5,13.3 Q14.5,14.8 13,14.8 Q11.5,14.8 11.5,13.3 Q11.5,12.5 13,10 Z'),
    C('l', 6.8, 8.8, 0.9),
  ],
  stun: [P('m', starPts(8, 4.2, 4, 3.4, 1.1)), P('m', starPts(3.8, 11.2, 4, 3, 1)), P('l', starPts(12.2, 11.2, 4, 3, 1))],
  stealth: [D('m', 'M1,8 Q8,1.6 15,8 Q8,14.4 1,8 Z'), C('k', 8, 8, 2.6), C('l', 7.2, 7.2, 0.8), S('w', 'M3,14 L13,2', 1.3)],
  roar: [P('m', '2,6 6,6 10,2 10,14 6,10 2,10'), S('l', 'M12,5.4 Q13.8,8 12,10.6', 1.2), S('l', 'M13.6,3 Q16.4,8 13.6,13', 1.2)],
  leap: [R('l', 1, 14.4, 4, 1), S('m', 'M2,14 Q5,2 12,7', 2), P('m', '14.6,8.8 10.6,9 13.4,5')],
  blink: [P('d', '4,5 7,8 4,11 1,8'), P('m', '11.5,4 15,8 11.5,12 8,8'), P('l', '11.5,6 13.4,8 11.5,10 9.6,8'), R('l', 6.6, 3, 1, 1), R('l', 7, 12.4, 1, 1)],
  // --- interface
  heart: [P('m', '8,14 2,8 2,4.5 4.5,2 6.5,2 8,4 9.5,2 11.5,2 14,4.5 14,8'), R('l', 4, 4, 2, 2)],
  star: [P('m', starPts(8, 8.6, 5, 7.4, 3.1))],
  skull: [P('m', '3,3 5,1 11,1 13,3 13,9 11,11 11,14 5,14 5,11 3,9'), R('k', 5, 5.4, 2.2, 2.6), R('k', 8.8, 5.4, 2.2, 2.6), P('k', '8,9 8.8,10.6 7.2,10.6'), R('k', 6.8, 12, 0.5, 2), R('k', 8.7, 12, 0.5, 2)],
  coin: [C('m', 8, 8, 6.5), O('d', 8, 8, 4.4, 0.8), R('l', 7.4, 5, 1.2, 6)],
  map: [P('m', '1,4 6,2 6,12 1,14'), P('l', '6,2 10,4 10,14 6,12'), P('m', '10,4 15,2 15,12 10,14'), S('d', 'M2.6,10.4 L4.4,7.4 L7.6,9', 0.8), S('d', 'M11.4,6 L13.4,8 M13.4,6 L11.4,8', 0.8)],
  bag: [S('m', 'M5.4,6 Q8,0 10.6,6', 1.4), P('m', '3,6 13,6 14,14 2,14'), P('d', '3,6 13,6 12,9 4,9'), R('g', 7, 8, 2, 2.4)],
  book: [P('m', '0.6,5 8,4.4 15.4,5 15.4,14 8,13.4 0.6,14'), P('w', '1.6,4 7,3 8,4 9,3 14.4,4 14.4,12.6 9,11.8 8,12.8 7,11.8 1.6,12.6'), R('d', 7.6, 4, 0.8, 8.8), R('d', 2.8, 6, 3.4, 0.7), R('d', 2.8, 8, 3.4, 0.7), R('d', 9.8, 6, 3.4, 0.7), R('d', 9.8, 8, 3.4, 0.7)],
  gear: [P('m', gearPts(8, 8, 8, 7.4, 5.4)), C('k', 8, 8, 2.2)],
  paw: [P('m', '8,8 11,10.5 11,13 9.5,14 8,13.2 6.5,14 5,13 5,10.5'), C('m', 3.5, 7.5, 1.6), C('m', 6.3, 4.3, 1.7), C('m', 9.7, 4.3, 1.7), C('m', 12.5, 7.5, 1.6)],
  key: [S('m', 'M7,7 L14,14', 1.8), S('m', 'M11.6,11.6 L13.4,9.8 M13.8,13.8 L15.2,12.4', 1.4), O('m', 5, 5, 3, 1.8)],
  home: [R('d', 11, 2.4, 1.6, 3.4), R('l', 3.5, 8, 9, 6.5), R('d', 7, 10.4, 2.2, 4.1), P('m', '8,1 15,8 13,8 13,9 3,9 3,8 1,8')],
  flag: [R('b', 3, 1, 1.4, 14), P('m', '4.4,2 13,3.5 10.5,6 13,8.5 4.4,9.5')],
  lock: [S('s', 'M5,8 L5,5 Q5,2 8,2 Q11,2 11,5 L11,8', 1.6), R('m', 3, 7.4, 10, 7.4), C('k', 8, 10.4, 1.2), R('k', 7.5, 11, 1, 2)],
  check: [P('m', '2,8.5 4.5,6 7,8.5 12,3 14.5,5.5 7,13')],
  cross: [P('m', '3,5 5,3 8,6 11,3 13,5 10,8 13,11 11,13 8,10 5,13 3,11 6,8')],
  compass: [C('m', 8, 8, 7), C('k', 8, 8, 5.4), P('l', '8,3 9.6,8 6.4,8'), P('s', '8,13 9.6,8 6.4,8')],
  quest: [P('m', '6.4,1 9.6,1 9,10 7,10'), R('m', 6.8, 12, 2.4, 2.6)],
  sun: [S('m', 'M8,0.6 L8,3 M8,13 L8,15.4 M0.6,8 L3,8 M13,8 L15.4,8 M2.8,2.8 L4.4,4.4 M11.6,11.6 L13.2,13.2 M2.8,13.2 L4.4,11.6 M11.6,4.4 L13.2,2.8', 1.4), C('m', 8, 8, 3.5), C('l', 7, 7, 1.2)],
  moon: [D('m', 'M10,1.5 A6.6,6.6 0 1,0 14.5,10 A5.2,5.2 0 0,1 10,1.5 Z'), R('l', 3.6, 7.6, 1.2, 1.2)],
  alert: [P('m', '8,1.5 15,14 1,14'), R('k', 7.3, 5.6, 1.4, 4.4), R('k', 7.3, 11, 1.4, 1.5)],
  info: [C('m', 8, 8, 6.5), R('k', 7.2, 7, 1.6, 5), R('k', 7.2, 3.8, 1.6, 1.8)],
  dice: [R('m', 2, 2, 12, 12), C('k', 5, 5, 1.1), C('k', 11, 5, 1.1), C('k', 8, 8, 1.1), C('k', 5, 11, 1.1), C('k', 11, 11, 1.1)],
  cube: [P('l', '8,1 14.5,4.5 8,8 1.5,4.5'), P('m', '1.5,4.5 8,8 8,15 1.5,11.5'), P('d', '8,8 14.5,4.5 14.5,11.5 8,15')],
  drop: [D('m', DROPLET), C('l', 6.4, 10, 1.3)],
  treasure: [R('m', 2, 7, 12, 7), P('d', '2,7 3,3 13,3 14,7'), R('g', 7, 3, 2, 11), R('k', 7.4, 8, 1.2, 2)],
  tent: [R('b', 7.6, 0.5, 0.8, 2.2), P('m', '8,2 15,14 1,14'), P('k', '8,7 10.5,14 5.5,14')],
  tower: [R('m', 5, 5, 6, 10), R('m', 4, 2, 2, 3.4), R('m', 7, 2, 2, 3.4), R('m', 10, 2, 2, 3.4), R('d', 4, 4.6, 8, 1.2), R('k', 7, 11, 2, 4), R('k', 7.4, 7, 1.2, 2)],
  cave: [P('m', '1,14 3,7 6,3 10,2 13,5 15,14'), D('k', 'M5,14 Q5,8 8,8 Q11,8 11,14 Z')],
  pillar: [R('m', 5, 3, 6, 10), R('d', 7, 4, 0.6, 8), R('d', 9, 4, 0.6, 8), R('l', 4, 2, 8, 1.6), R('l', 4, 12.4, 8, 1.6)],
  portal: [D('m', 'M8,1 Q13,4 13,8 Q13,12 8,15 Q3,12 3,8 Q3,4 8,1 Z'), D('k', 'M8,4 Q11,6 11,8 Q11,10 8,12 Q5,10 5,8 Q5,6 8,4 Z'), C('l', 8, 8, 1.2)],
  waystone: [R('d', 3, 13, 10, 2), P('m', '5,13 5,5 8,1 11,5 11,13'), P('l', '8,5 9.6,7.6 8,10.2 6.4,7.6')],
  crown: [P('m', '2,12 2,4 5,8 8,3 11,8 14,4 14,12'), R('d', 2, 11.4, 12, 2.2), C('l', 8, 9, 1)],
  feather: [D('m', 'M3,14 Q3,5 13,2 Q13,10 5,13 Z'), S('w', 'M2,15 L11,5', 0.8)],
  pause: [R('m', 3, 2, 4, 12), R('m', 9, 2, 4, 12)],
  play: [P('m', '4,2 13,8 4,14')],
};

const UNKNOWN: Shape[] = [R('d', 2.5, 2.5, 11, 11), R('k', 4.2, 4.2, 7.6, 7.6), R('m', 6.6, 6.6, 2.8, 2.8)];

/** Other spellings that content authors are likely to use, mapped onto the drawn set. */
const ALIASES: Record<string, string> = {
  helmet: 'head', helm: 'head', armor: 'chest', armour: 'chest', chestplate: 'chest', pants: 'legs', greaves: 'legs',
  boots: 'feet', boot: 'feet', necklace: 'amulet', mainhand: 'sword', offhand: 'shield', weapon: 'sword',
  lightning: 'shock', ice: 'frost', holy: 'radiant', light: 'radiant', dark: 'shadow', leaf: 'nature', flame: 'fire',
  gold: 'coin', backpack: 'bag', inventory: 'bag', settings: 'gear', pet: 'paw', x: 'cross', close: 'cross',
  exclamation: 'quest', warning: 'alert', mana: 'drop', water: 'drop', block: 'cube', chest_box: 'treasure', loot: 'bag',
  town: 'home', village: 'home', camp: 'tent', ruin: 'pillar', rift: 'portal', glider: 'feather', sound: 'roar',
  skills: 'star', xp: 'star', crafting: 'hammer', dungeon: 'lock', boss: 'skull', meat: 'food', plank: 'wood', log: 'wood',
  rock: 'stone', hide: 'leather', crystal: 'gem', dash: 'speed', haste: 'speed', axe2h: 'axe', pick: 'pickaxe', bolt: 'arrow',
};

/** Every icon id the renderer draws (aliases not included). */
export const ICON_IDS: readonly string[] = Object.keys(ICONS);

export const DEFAULT_ICON_COLOR = '#f0e4c8';
const OUTLINE = '#10131b';
const FIXED: Partial<Record<Role, string>> = { k: OUTLINE, w: '#f6eeda', s: '#c5ccd8', b: '#8d5c36', g: '#ecbb4c', r: '#7c8595' };

const own = <T>(table: Record<string, T>, key: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;

function lookup(id: string): Shape[] | undefined {
  return own(ICONS, id) ?? own(ICONS, own(ALIASES, id) ?? '');
}

export function hasIcon(id: string): boolean {
  return lookup(id) !== undefined;
}

/** Normalize a caller colour to "#rrggbb", or null when it is not a plain hex colour. */
function toHex(color: string | number | undefined): string | null {
  if (typeof color === 'number' && Number.isFinite(color)) return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
  if (typeof color !== 'string') return null;
  const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  if (m3) return `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}`.toLowerCase();
  return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : null;
}

/** Mix a "#rrggbb" colour towards white (amount > 0) or black (amount < 0). */
export function shade(hex: string, amount: number): string {
  const v = parseInt(hex.slice(1), 16);
  const target = amount > 0 ? 255 : 0;
  const t = Math.min(1, Math.abs(amount));
  const ch = (c: number): number => Math.round(c + (target - c) * t);
  const r = ch((v >> 16) & 255);
  const g = ch((v >> 8) & 255);
  const b = ch(v & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function draw(shape: Shape, fill: string): string {
  const outlined = shape.role !== 'k';
  const edge = outlined ? ` stroke="${OUTLINE}" stroke-width="1.1" stroke-linejoin="round" paint-order="stroke"` : '';
  switch (shape.t) {
    case 'poly':
      return `<polygon points="${shape.pts}" fill="${fill}"${edge}/>`;
    case 'rect':
      return `<rect x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}" fill="${fill}"${edge}/>`;
    case 'circle':
      return `<circle cx="${shape.cx}" cy="${shape.cy}" r="${shape.r}" fill="${fill}"${edge}/>`;
    case 'path':
      return `<path d="${shape.d}" fill="${fill}"${edge}/>`;
    case 'stroke': {
      const base = `d="${shape.d}" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
      return `<path ${base} stroke="${OUTLINE}" stroke-width="${n2(shape.width + 1.1)}"/><path ${base} stroke="${fill}" stroke-width="${shape.width}"/>`;
    }
    case 'ring': {
      const base = `cx="${shape.cx}" cy="${shape.cy}" r="${shape.r}" fill="none"`;
      return `<circle ${base} stroke="${OUTLINE}" stroke-width="${n2(shape.width + 1.1)}"/><circle ${base} stroke="${fill}" stroke-width="${shape.width}"/>`;
    }
  }
}

const cache = new Map<string, string>();
const CACHE_LIMIT = 600;

function remember(key: string, value: string): string {
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, value);
  return value;
}

/** The drawn shapes of an icon, without the <svg> wrapper. */
function iconBody(id: string, main: string): string {
  const shapes = lookup(id) ?? UNKNOWN;
  const dark = shade(main, -0.42);
  const light = shade(main, 0.45);
  let body = '';
  for (const s of shapes) body += draw(s, s.role === 'm' ? main : s.role === 'd' ? dark : s.role === 'l' ? light : (FIXED[s.role] as string));
  return body;
}

/**
 * Inline SVG markup for an icon.
 * @param id     icon id (see ICON_IDS); unknown ids draw a neutral placeholder glyph
 * @param color  main colour as "#rrggbb", "#rgb" or 0xRRGGBB; defaults to parchment
 * @param size   edge length in UI design pixels (scales with the interface); omit for 1em
 */
export function iconSvg(id: string, color?: string | number, size?: number): string {
  const main = toHex(color) ?? DEFAULT_ICON_COLOR;
  const px = typeof size === 'number' && Number.isFinite(size) && size > 0 ? Math.round(size * 100) / 100 : 0;
  const cacheKey = `${id}|${main}|${px}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  const dim = px ? `calc(var(--u, 1px) * ${px})` : '1em';
  return remember(
    cacheKey,
    `<svg xmlns="http://www.w3.org/2000/svg" class="ra-icon" viewBox="0 0 16 16" style="width:${dim};height:${dim}" ` +
      `aria-hidden="true" focusable="false">${iconBody(id, main)}</svg>`,
  );
}

/** The same icon as a data: URL with a fixed pixel size, for drawing onto a 2D canvas through an Image. */
export function iconDataUrl(id: string, color?: string | number, pixels = 32): string {
  const main = toHex(color) ?? DEFAULT_ICON_COLOR;
  const px = Math.max(1, Math.round(pixels));
  const cacheKey = `url|${id}|${main}|${px}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="${px}" height="${px}">${iconBody(id, main)}</svg>`;
  return remember(cacheKey, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
}
