/**
 * Voxel model definitions and the pure geometry builder. No three.js here: this file produces
 * typed arrays, so it runs in Node tests. A model is a hierarchy of named parts, each a list of
 * axis-aligned boxes authored in "voxel units" in model space (origin at the feet centre, +Y up,
 * front is -Z, right hand is +X). Boxes reference named colour slots instead of colours, so one
 * definition serves every colour variant.
 */

export type Archetype =
  | 'humanoid' | 'brute' | 'quadruped' | 'bird' | 'blob' | 'arachnid' | 'serpent' | 'wisp' | 'plant' | 'drake' | 'crab'
  | 'static';

export interface BoxDef {
  /** Min corner, model space, voxel units. */
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  slot: string;
  /** Brightness multiplier on the slot colour, for detail without extra slots. */
  shade: number;
  /** Self-illumination as a multiple of the box's own colour: 0 is an ordinary lit surface, 1 and above glows in the dark. */
  glow: number;
}

export interface PartDef {
  name: string;
  /** Parent part name, or null for a child of the model root. */
  parent: string | null;
  /** Joint position in model space, voxel units. The part rotates about this point. */
  pivot: [number, number, number];
  boxes: BoxDef[];
  /**
   * Euler order of the part's animated rotation. The default 'XYZ' swings limbs about the body's
   * axes; 'YXZ' rolls a part about its own length before sweeping it, which is how wings fold.
   */
  order: 'XYZ' | 'YXZ';
}

/** A named attachment point (hands, back, above the head). */
export interface AnchorDef {
  /** Part the anchor follows, or null for the model root. */
  part: string | null;
  /** Model space, voxel units. */
  pos: [number, number, number];
  rot: [number, number, number];
}

/** Tuning the animation controllers read. Lengths are voxel units unless stated. */
export interface AnimParams {
  /** Blocks travelled per full leg cycle at walking pace. */
  stride: number;
  /** Limb swing amplitude in radians. */
  swing: number;
  /** Vertical body bob in voxels. */
  bob: number;
  /** 0 trot, 1 hop, 2 sprawl (side-to-side body wave), 3 plod. */
  gait: number;
  /** Speed in blocks per second at which the run cycle reaches full amplitude. */
  runSpeed: number;
  /** Leg length: how far the body drops to sit or lie down. */
  legH: number;
  /** Height of the body centre above the feet. */
  centerY: number;
  /** Half body width: how far the root lifts when the model lies on its side. */
  halfW: number;
  /** Wing beats (radians per second) for flyers. */
  flap: number;
  /** Body-wave or sway amplitude in radians. */
  wave: number;
  /** Resting hover height in voxels for floating models. */
  hover: number;
  /** Orbit radius in voxels for floating bits. */
  orbit: number;
  /** Forward hunch of the torso in radians (brutes). */
  hunch: number;
  /** The model keeps flying even when the simulation reports ground locomotion (bats, wisps). */
  alwaysAirborne: boolean;
}

export interface ModelSize {
  /** Extent in blocks at scale 1: X, Y and Z. */
  width: number;
  height: number;
  length: number;
}

export interface ModelDef {
  key: string;
  archetype: Archetype;
  /** Blocks per voxel unit. */
  voxel: number;
  parts: PartDef[];
  /** Colour slot name -> default 0xRRGGBB. */
  slots: Record<string, number>;
  anchors: Record<string, AnchorDef>;
  size: ModelSize;
  anim: AnimParams;
  /** Drawn without lighting (glowing things). */
  unlit: boolean;
}

export const DEFAULT_ANIM: AnimParams = {
  stride: 2.4, swing: 0.6, bob: 0.5, gait: 0, runSpeed: 8, legH: 4, centerY: 8, halfW: 3, flap: 14, wave: 0.3, hover: 0,
  orbit: 4, hunch: 0, alwaysAirborne: false,
};

/** Fluent helper for authoring models in code. Box coordinates are centre-x, base-y, centre-z. */
export class ModelBuilder {
  private readonly parts: PartDef[] = [];
  private readonly byName = new Map<string, PartDef>();
  private readonly slots: Record<string, number> = {};
  private readonly anchors: Record<string, AnchorDef> = {};
  private current: PartDef | null = null;
  private animParams: Partial<AnimParams> = {};
  private isUnlit = false;

  constructor(readonly key: string, readonly archetype: Archetype, readonly voxel = 0.125) {}

  /** Declare colour slots and their default colours. */
  colors(slots: Record<string, number>): this {
    Object.assign(this.slots, slots);
    return this;
  }

  /** Start a part (or continue an existing one). Later `box` calls go into it. */
  part(name: string, parent: string | null = null, px = 0, py = 0, pz = 0): this {
    let p = this.byName.get(name);
    if (!p) {
      if (parent !== null && !this.byName.has(parent)) throw new Error(`[${this.key}] part "${name}" has unknown parent "${parent}"`);
      p = { name, parent, pivot: [px, py, pz], boxes: [], order: 'XYZ' };
      this.parts.push(p);
      this.byName.set(name, p);
    }
    this.current = p;
    return this;
  }

  /** Set the rotation order of the current part. */
  order(order: PartDef['order']): this {
    if (!this.current) throw new Error(`[${this.key}] order before part`);
    this.current.order = order;
    return this;
  }

  /** Add a box centred on (cx, cz) with its base at y. `glow` makes it self-lit (see BoxDef.glow). */
  box(slot: string, cx: number, y: number, cz: number, w: number, h: number, d: number, shade = 1, glow = 0): this {
    if (!this.current) throw new Error(`[${this.key}] box before part`);
    if (!(slot in this.slots)) throw new Error(`[${this.key}] unknown colour slot "${slot}"`);
    if (!(w > 0 && h > 0 && d > 0)) throw new Error(`[${this.key}] empty box in part "${this.current.name}"`);
    this.current.boxes.push({ x: cx - w / 2, y, z: cz - d / 2, w, h, d, slot, shade, glow });
    return this;
  }

  /** Add a box and its mirror image across the YZ plane. */
  pair(slot: string, cx: number, y: number, cz: number, w: number, h: number, d: number, shade = 1, glow = 0): this {
    return this.box(slot, cx, y, cz, w, h, d, shade, glow).box(slot, -cx, y, cz, w, h, d, shade, glow);
  }

  /** True when a part with this name has been started. */
  has(name: string): boolean {
    return this.byName.has(name);
  }

  /** Declare colour slots that are not there yet, keeping the ones that are. */
  addColors(slots: Record<string, number>): this {
    for (const k in slots) if (!(k in this.slots)) this.slots[k] = slots[k] as number;
    return this;
  }

  anchor(name: string, part: string | null, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    if (part !== null && !this.byName.has(part)) throw new Error(`[${this.key}] anchor "${name}" on unknown part "${part}"`);
    this.anchors[name] = { part, pos: [x, y, z], rot: [rx, ry, rz] };
    return this;
  }

  anim(params: Partial<AnimParams>): this {
    Object.assign(this.animParams, params);
    return this;
  }

  unlit(): this {
    this.isUnlit = true;
    return this;
  }

  build(): ModelDef {
    if (this.parts.length === 0) throw new Error(`[${this.key}] model without parts`);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of this.parts) {
      for (const b of p.boxes) {
        minX = Math.min(minX, b.x);
        maxX = Math.max(maxX, b.x + b.w);
        minY = Math.min(minY, b.y);
        maxY = Math.max(maxY, b.y + b.h);
        minZ = Math.min(minZ, b.z);
        maxZ = Math.max(maxZ, b.z + b.d);
      }
    }
    if (!Number.isFinite(minX)) throw new Error(`[${this.key}] model without boxes`);
    const v = this.voxel;
    const round = (n: number): number => Math.round(n * 100) / 100;
    const size: ModelSize = { width: round((maxX - minX) * v), height: round(maxY * v), length: round((maxZ - minZ) * v) };
    const anim: AnimParams = {
      ...DEFAULT_ANIM,
      centerY: (minY + maxY) / 2,
      halfW: (maxX - minX) / 2,
      ...this.animParams,
    };
    return {
      key: this.key, archetype: this.archetype, voxel: v, parts: this.parts, slots: { ...this.slots }, anchors: { ...this.anchors },
      size, anim, unlit: this.isUnlit,
    };
  }
}

export interface PartGeometryData {
  /** Vertex positions relative to the part pivot, in blocks. */
  positions: Float32Array;
  normals: Float32Array;
  /** Linear RGB vertex colours with face shading baked in. */
  colors: Float32Array;
  indices: Uint16Array;
}

/** A whole model merged into one buffer set: every vertex names the part (bone) it moves with. */
export interface ModelGeometryData {
  /** Vertex positions in model space, in blocks. */
  positions: Float32Array;
  normals: Float32Array;
  /** Linear RGB vertex colours with face shading baked in. */
  colors: Float32Array;
  /** Self-illumination per vertex, a multiple of the vertex colour. */
  glow: Float32Array;
  /** Index of the part each vertex belongs to. */
  parts: Uint8Array;
  indices: Uint16Array | Uint32Array;
  /** Faces kept after hidden ones were dropped, and how many the boxes had in total. */
  faces: number;
  totalFaces: number;
}

export interface ModelGeometryOptions {
  /** Colour slot name -> glow added to every box of that slot (glowing eyes of ranked creatures). */
  glowSlots?: Record<string, number>;
  /** Positions relative to each part's pivot instead of model space (single-part models drawn without a skeleton). */
  pivotRelative?: boolean;
}

// Face order: +X, -X, +Y, -Y, +Z (back), -Z (front). Four corners each as (x, y, z) selectors of min (0) / max (1),
// wound counter-clockwise seen from outside. Side faces list their two bottom corners first.
const FACE_CORNERS: ReadonlyArray<ReadonlyArray<number>> = [
  [1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1],
  [0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0],
  [0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0],
  [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1],
  [0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1],
  [1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0],
];
const FACE_NORMALS: ReadonlyArray<ReadonlyArray<number>> = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
/** Baked directional shading so forms read even in flat ambient light. */
const FACE_SHADE = [0.82, 0.82, 1, 0.55, 0.72, 0.92];
/** Lower edge of side faces is darkened slightly, a cheap ambient-occlusion gradient. */
const BOTTOM_SHADE = 0.86;

const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** Resolve a model's colour slots against per-entity overrides. Unknown override names are ignored. */
export function resolvePalette(def: ModelDef, overrides?: Record<string, number> | null): Record<string, number> {
  if (!overrides) return def.slots;
  const out: Record<string, number> = {};
  for (const k in def.slots) {
    const o = overrides[k];
    out[k] = typeof o === 'number' && Number.isFinite(o) ? o & 0xffffff : (def.slots[k] as number);
  }
  return out;
}

/** Cache key for the geometry of a model with a colour set: equal keys share buffers. */
export function paletteKey(def: ModelDef, overrides?: Record<string, number> | null): string {
  let key = def.key;
  if (!overrides) return key;
  const names = Object.keys(def.slots).sort();
  for (const k of names) {
    const o = overrides[k];
    if (typeof o === 'number' && Number.isFinite(o) && (o & 0xffffff) !== def.slots[k]) key += `|${k}=${(o & 0xffffff).toString(16)}`;
  }
  return key;
}

/** Build the merged geometry of one part: every box becomes six shaded quads. */
export function buildPartGeometry(part: PartDef, voxel: number, palette: Record<string, number>): PartGeometryData {
  const n = part.boxes.length;
  if (n * 24 > 65535) throw new Error(`part "${part.name}" has too many boxes`);
  const positions = new Float32Array(n * 72);
  const normals = new Float32Array(n * 72);
  const colors = new Float32Array(n * 72);
  const indices = new Uint16Array(n * 36);
  const [px, py, pz] = part.pivot;
  let v = 0;
  let ii = 0;
  for (let b = 0; b < n; b++) {
    const box = part.boxes[b] as BoxDef;
    const hex = palette[box.slot] ?? 0xff00ff;
    const r = srgbToLinear(((hex >> 16) & 255) / 255) * box.shade;
    const g = srgbToLinear(((hex >> 8) & 255) / 255) * box.shade;
    const bl = srgbToLinear((hex & 255) / 255) * box.shade;
    for (let f = 0; f < 6; f++) {
      const corners = FACE_CORNERS[f] as ReadonlyArray<number>;
      const normal = FACE_NORMALS[f] as ReadonlyArray<number>;
      const shade = FACE_SHADE[f] as number;
      const side = f !== 2 && f !== 3;
      const base = v / 3;
      for (let c = 0; c < 4; c++) {
        const s = side && c < 2 ? shade * BOTTOM_SHADE : shade;
        positions[v] = (box.x + (corners[c * 3] as number) * box.w - px) * voxel;
        positions[v + 1] = (box.y + (corners[c * 3 + 1] as number) * box.h - py) * voxel;
        positions[v + 2] = (box.z + (corners[c * 3 + 2] as number) * box.d - pz) * voxel;
        normals[v] = normal[0] as number;
        normals[v + 1] = normal[1] as number;
        normals[v + 2] = normal[2] as number;
        colors[v] = Math.min(1, r * s);
        colors[v + 1] = Math.min(1, g * s);
        colors[v + 2] = Math.min(1, bl * s);
        v += 3;
      }
      indices[ii++] = base;
      indices[ii++] = base + 1;
      indices[ii++] = base + 2;
      indices[ii++] = base;
      indices[ii++] = base + 2;
      indices[ii++] = base + 3;
    }
  }
  return { positions, normals, colors, indices };
}

const COVER_EPS = 1e-4;

/**
 * True when face `f` of box `b` cannot be seen because another box of the same part covers all of it.
 * Parts move as one piece, so what is buried inside a part stays buried in every pose.
 */
function faceHidden(boxes: readonly BoxDef[], b: BoxDef, f: number): boolean {
  const axis = f >> 1;
  const positive = (f & 1) === 0;
  const lo = [b.x, b.y, b.z];
  const hi = [b.x + b.w, b.y + b.h, b.z + b.d];
  const plane = positive ? (hi[axis] as number) : (lo[axis] as number);
  const u = (axis + 1) % 3;
  const v = (axis + 2) % 3;
  for (const o of boxes) {
    if (o === b) continue;
    const olo = [o.x, o.y, o.z];
    const ohi = [o.x + o.w, o.y + o.h, o.z + o.d];
    // The other box must reach across the face's plane to its outer side...
    if (positive ? !((olo[axis] as number) <= plane + COVER_EPS && (ohi[axis] as number) > plane + COVER_EPS) : !((ohi[axis] as number) >= plane - COVER_EPS && (olo[axis] as number) < plane - COVER_EPS)) continue;
    // ...and span the whole face.
    if ((olo[u] as number) <= (lo[u] as number) + COVER_EPS && (ohi[u] as number) >= (hi[u] as number) - COVER_EPS
      && (olo[v] as number) <= (lo[v] as number) + COVER_EPS && (ohi[v] as number) >= (hi[v] as number) - COVER_EPS) return true;
  }
  return false;
}

/**
 * Build one geometry for a whole model. Faces buried inside their own part are dropped, vertex
 * colours carry the baked shading, and each vertex is tagged with its part so a skeleton can pose it.
 */
export function buildModelGeometry(def: ModelDef, palette: Record<string, number>, opts: ModelGeometryOptions = {}): ModelGeometryData {
  if (def.parts.length > 255) throw new Error(`[${def.key}] too many parts`);
  const voxel = def.voxel;
  let totalFaces = 0;
  const keep: boolean[] = [];
  for (const part of def.parts) {
    for (const box of part.boxes) {
      for (let f = 0; f < 6; f++) {
        keep.push(!faceHidden(part.boxes, box, f));
        totalFaces++;
      }
    }
  }
  let faces = 0;
  for (const k of keep) if (k) faces++;
  const positions = new Float32Array(faces * 12);
  const normals = new Float32Array(faces * 12);
  const colors = new Float32Array(faces * 12);
  const glow = new Float32Array(faces * 4);
  const parts = new Uint8Array(faces * 4);
  const indices = faces * 4 > 65535 ? new Uint32Array(faces * 6) : new Uint16Array(faces * 6);
  let v = 0;
  let ii = 0;
  let k = 0;
  for (let pi = 0; pi < def.parts.length; pi++) {
    const part = def.parts[pi] as PartDef;
    const ox = opts.pivotRelative ? part.pivot[0] : 0;
    const oy = opts.pivotRelative ? part.pivot[1] : 0;
    const oz = opts.pivotRelative ? part.pivot[2] : 0;
    for (const box of part.boxes) {
      const hex = palette[box.slot] ?? 0xff00ff;
      const r = srgbToLinear(((hex >> 16) & 255) / 255) * box.shade;
      const g = srgbToLinear(((hex >> 8) & 255) / 255) * box.shade;
      const bl = srgbToLinear((hex & 255) / 255) * box.shade;
      const lit = box.glow + (opts.glowSlots?.[box.slot] ?? 0);
      for (let f = 0; f < 6; f++) {
        if (!keep[k++]) continue;
        const corners = FACE_CORNERS[f] as ReadonlyArray<number>;
        const normal = FACE_NORMALS[f] as ReadonlyArray<number>;
        // Glowing surfaces are their own light: they skip the baked shading.
        const shade = lit > 0 ? 1 : (FACE_SHADE[f] as number);
        const side = f !== 2 && f !== 3 && lit <= 0;
        const base = v / 3;
        for (let c = 0; c < 4; c++) {
          const s = side && c < 2 ? shade * BOTTOM_SHADE : shade;
          positions[v] = (box.x + (corners[c * 3] as number) * box.w - ox) * voxel;
          positions[v + 1] = (box.y + (corners[c * 3 + 1] as number) * box.h - oy) * voxel;
          positions[v + 2] = (box.z + (corners[c * 3 + 2] as number) * box.d - oz) * voxel;
          normals[v] = normal[0] as number;
          normals[v + 1] = normal[1] as number;
          normals[v + 2] = normal[2] as number;
          colors[v] = Math.min(1, r * s);
          colors[v + 1] = Math.min(1, g * s);
          colors[v + 2] = Math.min(1, bl * s);
          glow[base + c] = lit;
          parts[base + c] = pi;
          v += 3;
        }
        indices[ii++] = base;
        indices[ii++] = base + 1;
        indices[ii++] = base + 2;
        indices[ii++] = base;
        indices[ii++] = base + 2;
        indices[ii++] = base + 3;
      }
    }
  }
  return { positions, normals, colors, glow, parts, indices, faces, totalFaces };
}

/** Part hierarchy of a model in a form the renderer and the animators index by number. */
export interface Rig {
  names: string[];
  /** Parent part index, -1 for the model root. */
  parents: Int16Array;
  /** Rest offset of each part from its parent's pivot, voxel units (x, y, z per part). */
  rest: Float32Array;
}

export function buildRig(def: ModelDef): Rig {
  const names = def.parts.map((p) => p.name);
  const parents = new Int16Array(names.length);
  const rest = new Float32Array(names.length * 3);
  def.parts.forEach((p, i) => {
    const pi = p.parent === null ? -1 : names.indexOf(p.parent);
    if (pi >= i) throw new Error(`[${def.key}] part "${p.name}" is declared before its parent`);
    parents[i] = pi;
    const pp = pi >= 0 ? (def.parts[pi] as PartDef).pivot : [0, 0, 0];
    rest[i * 3] = p.pivot[0] - (pp[0] as number);
    rest[i * 3 + 1] = p.pivot[1] - (pp[1] as number);
    rest[i * 3 + 2] = p.pivot[2] - (pp[2] as number);
  });
  return { names, parents, rest };
}
