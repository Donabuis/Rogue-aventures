import * as THREE from 'three';
import { type PassRunner, colorTarget, passMaterial } from './pass';

/**
 * Light shafts of a low sun: a picture of the open sky around the sun, taken from the depth of the
 * scene and smeared away from the sun, so hills, trees and roofs cast beams through the haze. Two
 * passes at a quarter of the frame's width. The amount is one number per pixel; the grading pass
 * colours and adds it.
 */
const SCALE = 4;

const MARCH = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uSun;
uniform float uAspect;
varying vec2 vUv;
const int STEPS = 20;
void main() {
  vec2 toSun = uSun - vUv;
  // Never march further than this share of the frame: far pixels still catch the beam's direction.
  vec2 stride = toSun * min(1.0, 0.62 / max(length(toSun * vec2(uAspect, 1.0)), 1e-3)) / float(STEPS);
  // A fixed 4 by 4 order hides the steps; the second pass smooths it away.
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  float jitter = fract((cell.x * 5.0 + cell.y * 7.0) / 16.0);
  vec2 at = vUv + stride * jitter;
  float sum = 0.0;
  float weight = 1.0;
  float total = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float open = step(0.99999, texture2D(tDepth, at).r);
    float near = 1.0 - smoothstep(0.03, 0.5, length((uSun - at) * vec2(uAspect, 1.0)));
    sum += open * near * weight;
    total += weight;
    weight *= 0.965;
    at += stride;
  }
  gl_FragColor = vec4(vec3(sum / total), 1.0);
}
`;

const SMOOTH = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  float sum = 0.0;
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    sum += texture2D(tSource, vUv + (vec2(float(x), float(y)) * 2.0 - 1.0) * uTexel).r;
  }
  gl_FragColor = vec4(vec3(sum * 0.25), 1.0);
}
`;

export class LightShafts {
  private readonly raw = colorTarget('shafts-raw');
  private readonly done = colorTarget('shafts');
  private readonly depth: { value: THREE.Texture | null } = { value: null };
  /** Where the sun is on the frame, 0..1 inside it. */
  readonly sun = new THREE.Vector2();
  private readonly aspect = { value: 1 };
  private readonly texel = { value: new THREE.Vector2() };
  private readonly march = passMaterial('shafts-march', MARCH, { tDepth: this.depth, uSun: { value: this.sun }, uAspect: this.aspect });
  private readonly smooth = passMaterial('shafts-smooth', SMOOTH, { tSource: { value: this.raw.texture }, uTexel: this.texel });

  get texture(): THREE.Texture {
    return this.done.texture;
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width / SCALE));
    const h = Math.max(1, Math.round(height / SCALE));
    if (this.raw.width === w && this.raw.height === h) return;
    this.raw.setSize(w, h);
    this.done.setSize(w, h);
    this.texel.value.set(1 / w, 1 / h);
    this.aspect.value = width / height;
  }

  render(passes: PassRunner, depth: THREE.Texture): void {
    this.depth.value = depth;
    passes.run(this.march, this.raw);
    passes.run(this.smooth, this.done);
  }

  /** Free the targets' memory; they come back with the next frame that needs them. */
  release(): void {
    this.raw.dispose();
    this.done.dispose();
  }

  dispose(): void {
    this.release();
    this.march.dispose();
    this.smooth.dispose();
  }
}
