import * as THREE from 'three';
import { type PassRunner, colorTarget, passMaterial } from './pass';
import { levelSize } from './tiers';

/**
 * Bloom from genuinely bright light only. Scene colours arrive already exposed, so a sunlit white
 * wall sits near 1 and only light sources (self-lit blocks, the sun, fire, magic, glints) pass the
 * threshold. The bright picture is halved several times and added back up the chain, which gives a
 * wide soft glow from a handful of small passes.
 */

/** Brightest channel at which a pixel starts to glow, and over which the glow comes in. */
const THRESHOLD = 1.12;
const KNEE = 0.45;
/** Upper limit of what a pixel may add, so the sun does not flood the frame. */
const CEILING = 5;

const PREFILTER = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uTexel;
varying vec2 vUv;

vec4 bright(vec2 offset) {
  vec3 c = min(max(texture2D(tScene, vUv + offset * uTexel).rgb, 0.0), vec3(${CEILING.toFixed(1)}));
  float peak = max(c.r, max(c.g, c.b));
  float over = smoothstep(${THRESHOLD.toFixed(2)}, ${(THRESHOLD + KNEE).toFixed(2)}, peak);
  // Weigh bright samples down, so a single hot pixel does not flicker as it crosses the sample grid.
  return vec4(c * over, 1.0) / (1.0 + peak * over);
}

void main() {
  vec4 sum = bright(vec2(-1.0, -1.0)) + bright(vec2(1.0, -1.0)) + bright(vec2(-1.0, 1.0)) + bright(vec2(1.0, 1.0));
  gl_FragColor = vec4(sum.rgb / sum.a, 1.0);
}
`;

const DOWN = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSource, vUv).rgb * 4.0;
  c += texture2D(tSource, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}
`;

/** Tent filter; drawn additively onto the next larger level. */
const UP = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uTexel;
uniform float uWeight;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSource, vUv + uTexel * vec2(-1.0, 0.0)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(1.0, 0.0)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(0.0, -1.0)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(0.0, 1.0)).rgb;
  c *= 2.0;
  c += texture2D(tSource, vUv + uTexel * vec2(-0.7, -0.7)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(0.7, -0.7)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(-0.7, 0.7)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(0.7, 0.7)).rgb;
  gl_FragColor = vec4(c * (uWeight / 12.0), 1.0);
}
`;

/** How much of each smaller level is carried into the next larger one: the weight of the wide part of the glow. */
const SPREAD = 0.82;

export class Bloom {
  private levels: THREE.WebGLRenderTarget[] = [];
  private scale = 0;
  private width = 0;
  private height = 0;
  private readonly texel = { value: new THREE.Vector2() };
  private readonly source: { value: THREE.Texture | null } = { value: null };
  private readonly scene: { value: THREE.Texture | null } = { value: null };
  private readonly weight = { value: SPREAD };
  private readonly prefilter = passMaterial('bloom-bright', PREFILTER, { tScene: this.scene, uTexel: this.texel });
  private readonly down = passMaterial('bloom-down', DOWN, { tSource: this.source, uTexel: this.texel });
  private readonly up = passMaterial('bloom-up', UP, { tSource: this.source, uTexel: this.texel, uWeight: this.weight }, true);

  /** The finished glow, at 1 / scale of the frame. */
  get texture(): THREE.Texture | null {
    return this.levels[0]?.texture ?? null;
  }

  setSize(width: number, height: number, scale: number, count: number): void {
    if (this.width === width && this.height === height && this.scale === scale && this.levels.length === count) return;
    this.width = width;
    this.height = height;
    this.scale = scale;
    while (this.levels.length > count) this.levels.pop()?.dispose();
    while (this.levels.length < count) this.levels.push(colorTarget(`bloom-${this.levels.length}`));
    for (let i = 0; i < count; i++) (this.levels[i] as THREE.WebGLRenderTarget).setSize(levelSize(width, scale, i), levelSize(height, scale, i));
  }

  render(passes: PassRunner, scene: THREE.Texture): void {
    const levels = this.levels;
    // Sample between the pixels of the full frame; a larger step for the coarser start of 'medium'.
    this.scene.value = scene;
    this.texel.value.set((0.25 * this.scale) / this.width, (0.25 * this.scale) / this.height).multiplyScalar(this.scale > 2 ? 1 : 1.5);
    passes.run(this.prefilter, levels[0] as THREE.WebGLRenderTarget);
    for (let i = 1; i < levels.length; i++) {
      this.read(levels[i - 1] as THREE.WebGLRenderTarget, 1);
      passes.run(this.down, levels[i] as THREE.WebGLRenderTarget);
    }
    for (let i = levels.length - 1; i > 0; i--) {
      this.read(levels[i] as THREE.WebGLRenderTarget, 1);
      passes.run(this.up, levels[i - 1] as THREE.WebGLRenderTarget);
    }
  }

  private read(from: THREE.WebGLRenderTarget, step: number): void {
    this.source.value = from.texture;
    this.texel.value.set(step / from.width, step / from.height);
  }

  /** Free the targets; the next setSize creates them again. */
  release(): void {
    for (const level of this.levels) level.dispose();
    this.levels.length = 0;
    this.width = 0;
  }

  dispose(): void {
    this.release();
    this.prefilter.dispose();
    this.down.dispose();
    this.up.dispose();
  }
}
