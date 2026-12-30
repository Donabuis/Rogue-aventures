import * as THREE from 'three';
import { MAX_CHARS, MAX_TEXTS, TEXT_LOOKS, type TextKind, type TextPool, textAlpha, textPop, textRise } from './text-model';
import { linB, linG, linR } from './util';

const FIRST_CODE = 32;
const GLYPHS = 95;
const COLUMNS = 16;
const ROWS = 6;
const CELL = 64;
const ATLAS_W = COLUMNS * CELL;
const ATLAS_H = 512;
/** Pixel size of the atlas font, the glyph origin inside a cell, and the width of the dark outline. */
const FONT_PX = 44;
const PAD = 9;
const BASELINE = 46;
const OUTLINE_PX = 8;
/** Extra pixels between letters, so one letter's outline does not cover the next letter's face. */
const TRACKING = 3;
const STRIDE = 12;
/** Glyph height in blocks for a normal hit at DISTANCE_REF blocks; labels scale with distance between the two limits to stay readable. */
const BASE_HEIGHT = 0.34;
const DISTANCE_REF = 9;
const SCALE_MIN = 0.6;
const SCALE_MAX = 2.6;

const VERTEX = /* glsl */ `
attribute vec4 aAnchor;
attribute vec4 aGlyph;
attribute vec4 aColor;
uniform vec2 uUvCell;
uniform float uCellSize;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(aAnchor.xyz, 1.0);
  mv.xy += (aGlyph.xy + position.xy * uCellSize) * aAnchor.w;
  vUv = aGlyph.zw + position.xy * uUvCell;
  vColor = aColor;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec4 texel = texture2D(uMap, vUv);
  float a = texel.a * vColor.a;
  if (a < 0.01) discard;
  // The atlas holds white letters inside a black outline: the red channel picks the tint, the outline stays dark.
  gl_FragColor = vec4(linearToOutputTexel(vec4(vColor.rgb * texel.r, 1.0)).rgb, a);
}
`;

/** Draw the printable ASCII range once: white letters with a dark outline, one per cell. Fills `advance` with each letter's width in glyph heights. */
function buildAtlas(advance: Float32Array): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  g.font = `800 ${FONT_PX}px system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`;
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.lineWidth = OUTLINE_PX;
  g.strokeStyle = '#000';
  g.fillStyle = '#fff';
  for (let i = 0; i < GLYPHS; i++) {
    const ch = String.fromCharCode(FIRST_CODE + i);
    const x = (i % COLUMNS) * CELL + PAD;
    const y = Math.floor(i / COLUMNS) * CELL + BASELINE;
    g.strokeText(ch, x, y);
    g.fillText(ch, x, y);
    advance[i] = (Math.min(g.measureText(ch).width, CELL - PAD * 2) + TRACKING) / FONT_PX;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  return texture;
}

/**
 * Draws the labels of a TextPool as camera-facing letters from one atlas, all in a single instanced
 * draw call. Letters are drawn over everything, so a number is never hidden by what it describes.
 */
export class TextRenderer {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly texture: THREE.CanvasTexture;
  private readonly data = new Float32Array(MAX_TEXTS * MAX_CHARS * STRIDE);
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly advance = new Float32Array(GLYPHS);

  constructor() {
    this.texture = buildAtlas(this.advance);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aAnchor', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    this.geometry.setAttribute('aGlyph', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    this.geometry.setAttribute('aColor', new THREE.InterleavedBufferAttribute(this.buffer, 4, 8));
    this.geometry.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      name: 'fx-text', vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthTest: false, depthWrite: false, fog: false,
      uniforms: {
        uMap: { value: this.texture },
        uUvCell: { value: new THREE.Vector2(CELL / ATLAS_W, CELL / ATLAS_H) },
        uCellSize: { value: CELL / FONT_PX },
      },
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'fx-text';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.mesh.visible = false;
  }

  /** Lay out every live label. Positions are written relative to `origin`, which becomes the mesh position. */
  update(pool: TextPool, camera: THREE.Vector3, originX: number, originY: number, originZ: number): void {
    if (pool.count === 0) {
      this.mesh.visible = false;
      return;
    }
    const d = this.data;
    let o = 0;
    for (let i = 0; i < pool.capacity; i++) {
      const life = pool.life[i] as number;
      if (life === 0) continue;
      const look = TEXT_LOOKS[pool.kind[i] as TextKind];
      const age = pool.age[i] as number;
      const t = age / life;
      const x = pool.x[i] as number;
      const y = (pool.y[i] as number) + textRise(look, t);
      const z = pool.z[i] as number;
      const dist = Math.hypot(x - camera.x, y - camera.y, z - camera.z);
      const em = BASE_HEIGHT * (pool.size[i] as number) * textPop(look, age) * Math.min(SCALE_MAX, Math.max(SCALE_MIN, dist / DISTANCE_REF));
      const alpha = textAlpha(t);
      const hex = pool.color[i] as number;
      const r = linR(hex);
      const g = linG(hex);
      const b = linB(hex);
      const n = pool.length[i] as number;
      const base = i * MAX_CHARS;
      let width = 0;
      for (let c = 0; c < n; c++) width += this.advance[(pool.chars[base + c] as number) - FIRST_CODE] as number;
      let pen = (pool.lane[i] as number) - width * 0.5;
      // The quad covers a whole atlas cell; this puts the letters' baseline `raise` above the anchor.
      const bottom = (pool.raise[i] as number) - (CELL - BASELINE) / FONT_PX;
      for (let c = 0; c < n; c++) {
        const glyph = (pool.chars[base + c] as number) - FIRST_CODE;
        if (glyph !== 0) {
          d[o] = x - originX;
          d[o + 1] = y - originY;
          d[o + 2] = z - originZ;
          d[o + 3] = em;
          d[o + 4] = pen - PAD / FONT_PX;
          d[o + 5] = bottom;
          d[o + 6] = ((glyph % COLUMNS) * CELL) / ATLAS_W;
          d[o + 7] = 1 - ((Math.floor(glyph / COLUMNS) + 1) * CELL) / ATLAS_H;
          d[o + 8] = r;
          d[o + 9] = g;
          d[o + 10] = b;
          d[o + 11] = alpha;
          o += STRIDE;
        }
        pen += this.advance[glyph] as number;
      }
    }
    this.mesh.position.set(originX, originY, originZ);
    this.mesh.visible = o > 0;
    this.geometry.instanceCount = o / STRIDE;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, o);
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
