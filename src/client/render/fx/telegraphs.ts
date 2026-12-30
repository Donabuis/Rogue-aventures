import * as THREE from 'three';
import type { Game } from '../../../core/game';
import type { World } from '../../../sim/world/world';
import { BLOCK_LIQUID, BLOCK_SOLID } from '../../../content/blocks';
import { type Emitter, ST } from './emitters';
import {
  type DecalShape, SHAPE_CIRCLE, SHAPE_LINE, TELEGRAPH_FLASH_OUT, shapeDistance, shapeOutline, shapeReach, telegraphFlash, telegraphOpacity,
  telegraphProgress,
} from './telegraph-shape';
import { linB, linG, linR } from './util';

/** An attack warning: an outline with a fill that grows to the full shape and flashes when the attack lands. */
export const DECAL_TELEGRAPH = 0;
/** A band that expands from the origin to the edge and fades (magic rings, shockwaves). */
export const DECAL_RING = 1;
/** A steady outline with a faint pulsing fill: an area that stays dangerous or helpful for a while. */
export const DECAL_ZONE = 2;
export type DecalMode = typeof DECAL_TELEGRAPH | typeof DECAL_RING | typeof DECAL_ZONE;

const MAX_DECALS = 24;
/** Ground cells one decal can cover. Larger shapes use coarser cells. */
const MAX_CELLS = 1024;
/** Height of a decal above the surface it lies on. */
const LIFT = 0.03;
/**
 * The decal is depth-tested as if it were this much nearer the camera, in blocks: grass and flowers
 * standing on it do not hide it, while a rise or a wall in front of it still does.
 */
const DEPTH_BIAS = 0.6;
/** How far above and below the cue's height the ground is searched for, in blocks. */
const SEARCH_UP = 3;
const SEARCH_DOWN = 5;
/** A ring that lasts longer than this repeats instead of crawling outwards. */
const RING_PERIOD = 0.8;
const ZONE_FADE_IN = 0.2;
const ZONE_FADE_OUT = 0.4;
const CANCEL_FADE = 0.15;
const OUTLINE_SPARKS = 28;

const VERTEX = /* glsl */ `
uniform vec2 uOrigin;
varying vec2 vLocal;
void main() {
  vLocal = position.xz - uOrigin;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = length(mv.xyz);
  vec4 nearer = projectionMatrix * vec4(mv.xyz * (1.0 - ${DEPTH_BIAS.toFixed(2)} / max(dist, ${(DEPTH_BIAS + 0.2).toFixed(2)})), 1.0);
  gl_Position.z = nearer.z / nearer.w * gl_Position.w;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec4 uShape;
uniform vec2 uDir;
uniform vec3 uColor;
uniform vec4 uAnim;
uniform float uEdge;
uniform float uTime;
varying vec2 vLocal;

void main() {
  float along = dot(vLocal, uDir);
  float side = abs(vLocal.x * uDir.y - vLocal.y * uDir.x);
  float dist = length(vLocal);
  float d;
  float g;
  float reach;
  if (uShape.x < 0.5) {
    d = dist - uShape.y;
    g = dist / uShape.y;
    reach = uShape.y;
  } else if (uShape.x < 1.5) {
    d = max(dist - uShape.y, (atan(side, along) - uShape.z) * dist);
    g = dist / uShape.y;
    reach = uShape.y;
  } else {
    d = max(max(-along, along - uShape.w), side - uShape.y);
    g = along / uShape.w;
    reach = uShape.w;
  }
  float aa = max(fwidth(d), 0.004);
  float inside = 1.0 - smoothstep(-aa, aa, d);
  float outline = inside * smoothstep(-uEdge - aa, -uEdge + aa, d);
  float rim = smoothstep(-aa, aa, d) * (1.0 - smoothstep(uEdge * 0.8 - aa, uEdge * 0.8 + aa, d));
  float progress = uAnim.x;
  float flash = uAnim.y;
  vec3 color = uColor;
  float alpha;
  float dark = rim * 0.6;
  if (uAnim.w < 0.5) {
    // Telegraph: the whole shape faintly, the part the fill has reached strongly, and a bright front between them.
    float ga = max(fwidth(g), 0.002);
    float grown = inside * (1.0 - smoothstep(progress - ga, progress + ga, g));
    float front = grown * smoothstep(progress - (uEdge * 1.6) / reach - ga, progress - ga, g) * step(progress, 0.999);
    alpha = inside * 0.17 + grown * 0.33 + flash * inside * 0.35;
    alpha = max(alpha, max(outline, front * 0.9));
    color = mix(color, vec3(1.0), max(front * 0.45, flash * 0.75));
  } else if (uAnim.w < 1.5) {
    // Ring: a band travelling outwards, thinning and fading as it goes.
    float width = (uEdge * 2.2 + 0.1 * reach) / reach;
    float band = inside * (1.0 - smoothstep(width * 0.5, width, abs(g - progress)));
    alpha = max(band * (1.0 - progress * progress), inside * step(g, progress) * 0.12 * (1.0 - progress));
    color = mix(color, vec3(1.0), band * 0.3);
    dark = 0.0;
  } else {
    // Zone: a steady outline and a slow pulse inside.
    alpha = max(outline * 0.9, inside * (0.13 + 0.05 * sin(uTime * 4.0 - g * 5.0)));
    dark *= 0.6;
  }
  alpha *= uAnim.z;
  dark *= uAnim.z;
  float total = alpha + dark * (1.0 - alpha);
  if (total < 0.004) discard;
  vec3 encoded = linearToOutputTexel(vec4(color, 1.0)).rgb;
  gl_FragColor = vec4(encoded * alpha, total);
}
`;

class Decal {
  active = false;
  mode: DecalMode = DECAL_TELEGRAPH;
  shape: DecalShape = SHAPE_CIRCLE;
  x = 0;
  y = 0;
  z = 0;
  dx = 0;
  dz = -1;
  radius = 1;
  halfAngle = Math.PI;
  length = 0;
  color = 0;
  /** Game time the decal appeared, and how long it runs. */
  start = 0;
  duration = 1;
  entityId = -1;
  /** Game time it was called off, or -1. */
  cancelled = -1;
  /** The attack has landed: the outline sparks have been thrown. */
  landed = false;
  /** Integer cell the ground geometry was last built around; NaN forces a rebuild. */
  builtX = NaN;
  builtY = NaN;
  builtZ = NaN;

  readonly positions = new Float32Array(MAX_CELLS * 12);
  readonly attribute = new THREE.BufferAttribute(this.positions, 3);
  readonly geometry = new THREE.BufferGeometry();
  readonly uniforms = {
    uOrigin: { value: new THREE.Vector2() },
    uShape: { value: new THREE.Vector4() },
    uDir: { value: new THREE.Vector2(0, -1) },
    uColor: { value: new THREE.Vector3(1, 1, 1) },
    uAnim: { value: new THREE.Vector4() },
    uEdge: { value: 0.08 },
    uTime: { value: 0 },
  };
  readonly material = new THREE.ShaderMaterial({
    name: 'fx-decal', uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: false,
    side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  readonly mesh = new THREE.Mesh(this.geometry, this.material);

  constructor(index: THREE.BufferAttribute) {
    this.attribute.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.attribute);
    this.geometry.setIndex(index);
    this.geometry.setDrawRange(0, 0);
    this.mesh.name = 'fx-decal';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }
}

/** Ground and water both carry a decal. */
function carries(world: World, x: number, y: number, z: number): boolean {
  const id = world.getBlock(x, y, z);
  return BLOCK_SOLID[id] === 1 || BLOCK_LIQUID[id] === 1;
}

/** The surface a decal lies on in a column, searched around a reference height: solid ground or the top of water. NaN when there is none in reach. */
export function decalSurface(world: World, x: number, yRef: number, z: number): number {
  const y = Math.floor(yRef + 0.5);
  if (carries(world, x, y, z)) {
    for (let k = 1; k <= SEARCH_UP; k++) if (!carries(world, x, y + k, z)) return y + k;
    return NaN;
  }
  for (let k = 1; k <= SEARCH_DOWN; k++) if (carries(world, x, y - k, z)) return y - k + 1;
  return NaN;
}

/**
 * Ground decals: attack telegraphs, expanding rings and lingering zones. Each decal is a patch of
 * quads, one per ground cell under the shape and each at the height of its own column, so the shape
 * drapes over steps. The shape itself is drawn by the fragment shader from the world position.
 */
export class Decals {
  readonly group = new THREE.Group();
  /** Decals shown last frame. */
  shown = 0;
  private readonly slots: Decal[] = [];
  private readonly index: THREE.BufferAttribute;
  private readonly outline = new Float32Array(OUTLINE_SPARKS * 2);
  private next = 0;

  constructor(private readonly emit: Emitter) {
    this.group.name = 'fx-decals';
    const index = new Uint16Array(MAX_CELLS * 6);
    for (let i = 0; i < MAX_CELLS; i++) {
      const v = i * 4;
      index.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
    }
    this.index = new THREE.BufferAttribute(index, 1);
  }

  /**
   * Show a decal. `halfAngle` only matters for cones and `length` for lines. With an entity id it
   * follows that entity, and a telegraph also follows the entity's aim and ends with its windup.
   */
  add(
    mode: DecalMode, shape: DecalShape, x: number, y: number, z: number, dx: number, dz: number, radius: number, halfAngle: number, length: number,
    duration: number, color: number, entityId: number, now: number,
  ): void {
    const d = this.claim();
    d.active = true;
    d.mode = mode;
    d.shape = shape;
    d.x = x;
    d.y = y;
    d.z = z;
    const len = Math.hypot(dx, dz);
    d.dx = len > 1e-5 ? dx / len : 0;
    d.dz = len > 1e-5 ? dz / len : -1;
    d.radius = Math.max(0.2, radius);
    d.halfAngle = halfAngle;
    d.length = Math.max(0.2, length);
    d.duration = Math.max(0.05, duration);
    d.color = color;
    d.entityId = entityId;
    d.start = now;
    d.cancelled = -1;
    d.landed = false;
    d.builtX = NaN;
    d.uniforms.uColor.value.set(linR(color), linG(color), linB(color));
    d.uniforms.uEdge.value = Math.min(0.14, Math.max(0.07, 0.05 + 0.02 * d.radius));
  }

  /** A free decal, or the next in rotation when all are in use. */
  private claim(): Decal {
    for (let i = 0; i < this.slots.length; i++) if (!(this.slots[i] as Decal).active) return this.slots[i] as Decal;
    if (this.slots.length < MAX_DECALS) {
      const d = new Decal(this.index);
      this.slots.push(d);
      this.group.add(d.mesh);
      return d;
    }
    const d = this.slots[this.next] as Decal;
    this.next = (this.next + 1) % MAX_DECALS;
    return d;
  }

  /** Advance every decal to game time `now` and rebuild the ground patches that moved. */
  update(now: number, time: number, game: Game, alpha: number): void {
    let shown = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const d = this.slots[i] as Decal;
      if (!d.active) continue;
      if (d.entityId >= 0 && d.cancelled < 0) this.follow(d, game, alpha, now);
      const t = now - d.start;
      let progress: number;
      let flash = 0;
      let opacity: number;
      let ended: boolean;
      if (d.mode === DECAL_TELEGRAPH) {
        progress = telegraphProgress(t, d.duration);
        flash = telegraphFlash(t, d.duration);
        opacity = telegraphOpacity(t, d.duration);
        ended = t >= d.duration + TELEGRAPH_FLASH_OUT;
        if (t >= d.duration && !d.landed && d.cancelled < 0) {
          d.landed = true;
          this.sparks(d, game.world);
        }
      } else if (d.mode === DECAL_RING) {
        const period = d.duration <= RING_PERIOD * 1.5 ? d.duration : d.duration / Math.round(d.duration / RING_PERIOD);
        progress = (t % period) / period;
        opacity = 1;
        ended = t >= d.duration;
      } else {
        progress = 1;
        opacity = Math.min(1, t / ZONE_FADE_IN, (d.duration - t) / ZONE_FADE_OUT);
        ended = t >= d.duration;
      }
      if (d.cancelled >= 0) {
        opacity *= 1 - (now - d.cancelled) / CANCEL_FADE;
        flash = 0;
        ended = ended || now - d.cancelled >= CANCEL_FADE;
      }
      if (ended || t < 0) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      this.build(d, game.world);
      const u = d.uniforms;
      u.uOrigin.value.set(d.x - d.mesh.position.x, d.z - d.mesh.position.z);
      u.uShape.value.set(d.shape, d.radius, d.halfAngle, d.length);
      u.uDir.value.set(d.dx, d.dz);
      u.uAnim.value.set(progress, flash, Math.max(0, opacity), d.mode);
      u.uTime.value = time;
      d.mesh.visible = true;
      shown++;
    }
    this.shown = shown;
  }

  /** Move a decal with its entity. A telegraph turns with the attack's aim, lands when the windup ends and is called off when the attack is. */
  private follow(d: Decal, game: Game, alpha: number, now: number): void {
    const e = game.entities.get(d.entityId);
    if (!e || e.removed) {
      d.cancelled = now;
      return;
    }
    d.x = e.prevPos.x + (e.pos.x - e.prevPos.x) * alpha;
    d.y = e.prevPos.y + (e.pos.y - e.prevPos.y) * alpha;
    d.z = e.prevPos.z + (e.pos.z - e.prevPos.z) * alpha;
    if (d.mode !== DECAL_TELEGRAPH || !e.combat || now - d.start >= d.duration) return;
    const action = e.combat.action;
    if (!action) {
      d.cancelled = now;
      return;
    }
    const len = Math.hypot(action.aim.x, action.aim.z);
    if (len > 1e-4) {
      d.dx = action.aim.x / len;
      d.dz = action.aim.z / len;
    }
    if (action.phase !== 'windup') d.start = now - d.duration;
  }

  /** Lay out one quad per ground cell under the shape. Skipped while the decal stays in the same cell. */
  private build(d: Decal, world: World): void {
    const cx = Math.floor(d.x);
    const cy = Math.floor(d.y + 0.5);
    const cz = Math.floor(d.z);
    if (cx === d.builtX && cy === d.builtY && cz === d.builtZ) return;
    d.builtX = cx;
    d.builtY = cy;
    d.builtZ = cz;
    // One cell of slack, so the patch still covers the shape while its origin moves within the cell.
    const reach = Math.ceil(shapeReach(d.shape, d.radius, d.length)) + 1;
    const side = reach * 2 + 1;
    const step = Math.max(1, Math.ceil(side / Math.floor(Math.sqrt(MAX_CELLS))));
    const x0 = cx - reach;
    const z0 = cz - reach;
    d.mesh.position.set(x0, 0, z0);
    const p = d.positions;
    // A following cone may turn, so it keeps the ground under its whole circle.
    const cull = d.entityId >= 0 && d.shape !== SHAPE_LINE ? SHAPE_CIRCLE : d.shape;
    const slack = step * 0.75 + 1;
    let o = 0;
    for (let gz = 0; gz < side; gz += step) {
      for (let gx = 0; gx < side; gx += step) {
        const mx = x0 + gx + step * 0.5;
        const mz = z0 + gz + step * 0.5;
        if (shapeDistance(cull, mx - d.x, mz - d.z, d.dx, d.dz, d.radius, d.halfAngle, d.length) > slack) continue;
        const top = decalSurface(world, Math.floor(mx), d.y, Math.floor(mz));
        if (top !== top) continue;
        const y = top + LIFT;
        p[o] = gx;
        p[o + 1] = y;
        p[o + 2] = gz;
        p[o + 3] = gx;
        p[o + 4] = y;
        p[o + 5] = gz + step;
        p[o + 6] = gx + step;
        p[o + 7] = y;
        p[o + 8] = gz + step;
        p[o + 9] = gx + step;
        p[o + 10] = y;
        p[o + 11] = gz;
        o += 12;
      }
    }
    d.geometry.setDrawRange(0, (o / 12) * 6);
    d.attribute.clearUpdateRanges();
    d.attribute.addUpdateRange(0, o);
    d.attribute.needsUpdate = true;
  }

  /** The attack landed: a row of sparks jumps off the outline. */
  private sparks(d: Decal, world: World): void {
    const n = shapeOutline(d.shape, d.dx, d.dz, d.radius, d.halfAngle, d.length, OUTLINE_SPARKS, this.outline);
    const r = linR(d.color);
    const g = linG(d.color);
    const b = linB(d.color);
    const rng = this.emit.rng;
    for (let i = 0; i < n; i++) {
      const x = d.x + (this.outline[i * 2] as number);
      const z = d.z + (this.outline[i * 2 + 1] as number);
      const top = decalSurface(world, Math.floor(x), d.y, Math.floor(z));
      if (top !== top) continue;
      this.emit.pool.spawn(ST.mote, x, top + 0.08, z, 0, rng.range(1.2, 3), 0, r, g, b, 1.1);
    }
  }

  clear(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const d = this.slots[i] as Decal;
      d.active = false;
      d.mesh.visible = false;
    }
    this.shown = 0;
  }

  dispose(): void {
    for (const d of this.slots) {
      d.geometry.dispose();
      d.material.dispose();
    }
    this.slots.length = 0;
    this.group.clear();
  }
}
