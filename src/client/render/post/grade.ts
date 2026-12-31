import * as THREE from 'three';
import { passMaterial } from './pass';
import { TONE_MAP_GLSL } from './tonemap';

/**
 * The grading pass: glow and light shafts are added to the scene, then the tone curve, contrast,
 * split toning, saturation and vignette give the frame its look, and an ordered dither hides the
 * steps of 8-bit colour in the sky. Writes display-ready sRGB.
 */
const GRADE = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tShafts;
uniform float uBloom;
uniform vec3 uShafts;
uniform float uContrast;
uniform float uSaturation;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform float uVignette;
uniform vec3 uLiquid;
uniform float uSubmerged;
uniform float uTime;
uniform float uAspect;
varying vec2 vUv;

${TONE_MAP_GLSL}

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }

vec3 encode(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 uv = vUv;
  if (uSubmerged > 0.0) {
    // A slow swell, held still at the edges so nothing outside the frame is pulled in.
    vec2 edge = smoothstep(vec2(0.0), vec2(0.06), uv) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - uv);
    uv += uSubmerged * edge.x * edge.y * 0.0035 * vec2(
      sin(uv.y * 17.0 + uTime * 1.7) + 0.5 * sin(uv.y * 31.0 - uTime * 2.3),
      sin(uv.x * 14.0 * uAspect + uTime * 1.4));
  }
  vec3 c = texture2D(tScene, uv).rgb;
  c += texture2D(tBloom, uv).rgb * uBloom;
  c += texture2D(tShafts, uv).r * uShafts;

  if (uSubmerged > 0.0) {
    // Water swallows red first and lays its own colour over everything.
    float light = dot(c, LUMA);
    vec3 tinted = c * (uLiquid / max(max(uLiquid.r, uLiquid.g), uLiquid.b) * 0.75 + 0.25) + uLiquid * (0.12 + 0.35 * light);
    c = mix(c, tinted, uSubmerged * 0.5);
  }

  // The vignette dims the light, not the picture: lamps and the sun stay bright in the corners.
  vec2 q = (vUv - 0.5) * vec2(mix(1.0, uAspect, 0.5), 1.0);
  c *= 1.0 - uVignette * smoothstep(0.12, 0.8, dot(q, q) * 1.6);

  c = gameToneMap(c);

  // Contrast in display space around a mid grey: an S that leaves black and white where they are.
  vec3 d = encode(c);
  vec3 s = d * d * (3.0 - 2.0 * d);
  d = mix(d, s, (uContrast - 1.0) * 2.0);

  float luma = dot(d, LUMA);
  vec3 tint = mix(uShadowTint, uHighlightTint, smoothstep(0.08, 0.78, luma));
  d *= tint / dot(tint, LUMA);

  // Saturation lifts muted colours more than ones that are already strong.
  luma = dot(d, LUMA);
  float chroma = max(d.r, max(d.g, d.b)) - min(d.r, min(d.g, d.b));
  d = mix(vec3(luma), d, 1.0 + (uSaturation - 1.0) * (1.25 - 0.75 * clamp(chroma, 0.0, 1.0)));

  gl_FragColor = vec4(clamp(d + (bayer8(gl_FragCoord.xy) - 0.5) / 255.0, 0.0, 1.0), 1.0);
}
`;

export interface GradeUniforms extends Record<string, THREE.IUniform> {
  tScene: { value: THREE.Texture | null };
  tBloom: { value: THREE.Texture | null };
  tShafts: { value: THREE.Texture | null };
  uBloom: { value: number };
  /** Linear colour of the light shafts times their strength. */
  uShafts: { value: THREE.Vector3 };
  uContrast: { value: number };
  uSaturation: { value: number };
  uShadowTint: { value: THREE.Vector3 };
  uHighlightTint: { value: THREE.Vector3 };
  uVignette: { value: number };
  uLiquid: { value: THREE.Vector3 };
  uSubmerged: { value: number };
  uTime: { value: number };
  uAspect: { value: number };
}

export function createGradeMaterial(): { material: THREE.ShaderMaterial; uniforms: GradeUniforms } {
  const uniforms: GradeUniforms = {
    tScene: { value: null }, tBloom: { value: null }, tShafts: { value: null },
    uBloom: { value: 0 }, uShafts: { value: new THREE.Vector3() },
    uContrast: { value: 1 }, uSaturation: { value: 1 },
    uShadowTint: { value: new THREE.Vector3(1, 1, 1) }, uHighlightTint: { value: new THREE.Vector3(1, 1, 1) },
    uVignette: { value: 0 }, uLiquid: { value: new THREE.Vector3() }, uSubmerged: { value: 0 },
    uTime: { value: 0 }, uAspect: { value: 16 / 9 },
  };
  return { material: passMaterial('grade', GRADE, uniforms), uniforms };
}

/**
 * Edge smoothing for tiers without multisampling: finds the direction of an edge from the four
 * diagonal neighbours and averages along it. Flat areas, which are most of a blocky world, pass untouched.
 */
const EDGES = /* glsl */ `
uniform sampler2D tFrame;
uniform vec2 uTexel;
varying vec2 vUv;
const vec3 LUMA = vec3(0.299, 0.587, 0.114);
void main() {
  vec3 mid = texture2D(tFrame, vUv).rgb;
  float nw = dot(texture2D(tFrame, vUv + vec2(-1.0, 1.0) * uTexel).rgb, LUMA);
  float ne = dot(texture2D(tFrame, vUv + vec2(1.0, 1.0) * uTexel).rgb, LUMA);
  float sw = dot(texture2D(tFrame, vUv + vec2(-1.0, -1.0) * uTexel).rgb, LUMA);
  float se = dot(texture2D(tFrame, vUv + vec2(1.0, -1.0) * uTexel).rgb, LUMA);
  float m = dot(mid, LUMA);
  float low = min(m, min(min(nw, ne), min(sw, se)));
  float high = max(m, max(max(nw, ne), max(sw, se)));
  if (high - low < max(0.04, high * 0.12)) {
    gl_FragColor = vec4(mid, 1.0);
    return;
  }
  vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  float reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -6.0, 6.0) * uTexel;
  vec3 a = 0.5 * (texture2D(tFrame, vUv - dir / 6.0).rgb + texture2D(tFrame, vUv + dir / 6.0).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(tFrame, vUv - dir * 0.5).rgb + texture2D(tFrame, vUv + dir * 0.5).rgb);
  float l = dot(b, LUMA);
  gl_FragColor = vec4(l < low || l > high ? a : b, 1.0);
}
`;

export function createEdgeMaterial(): { material: THREE.ShaderMaterial; frame: { value: THREE.Texture | null }; texel: { value: THREE.Vector2 } } {
  const frame: { value: THREE.Texture | null } = { value: null };
  const texel = { value: new THREE.Vector2() };
  return { material: passMaterial('edges', EDGES, { tFrame: frame, uTexel: texel }), frame, texel };
}
