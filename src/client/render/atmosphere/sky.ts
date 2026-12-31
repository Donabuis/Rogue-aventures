import * as THREE from 'three';
import { AERIAL_SKY_GLSL, aerialUniform } from './aerial';

/**
 * The sky dome: the gradient and sun glow shared with the aerial perspective of the terrain (so a
 * hazed hill and the sky behind it are the same colour), the sun and the moon as square pixel discs
 * with a halo, and stars with a faint band. One box drawn behind everything, centred on the camera.
 *
 * Colours are linear and may exceed 1: the sun's disc is far brighter than the sky, which is what
 * makes it bloom in the effect pipeline.
 */
export interface SkyDome {
  readonly mesh: THREE.Mesh;
  readonly uniforms: {
    uSunDir: { value: THREE.Vector3 };
    uMoonDir: { value: THREE.Vector3 };
    /** Linear colour of the sun's disc, and of the moon's, at full brightness. */
    uSunColor: { value: THREE.Vector3 };
    uMoonColor: { value: THREE.Vector3 };
    /** Brightness of the sun and moon discs and of the stars, 0..1. */
    uSunShow: { value: number };
    uMoonShow: { value: number };
    uStars: { value: number };
    /** Lit share of the moon's disc, 0..1. */
    uMoonLit: { value: number };
    /** Rotation of the star field in radians. */
    uTurn: { value: number };
    uTime: { value: number };
    /** Multiplier on the stars, the moon and the halos: the inverse of the exposure the sky was authored for. */
    uScale: { value: number };
    /** The y of a view direction below which only ground can be: the dome is dark there. */
    uGround: { value: number };
  };
  dispose(): void;
}

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.9999, p.w);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uSunColor;
uniform vec3 uMoonColor;
uniform float uSunShow;
uniform float uMoonShow;
uniform float uStars;
uniform float uMoonLit;
uniform float uTurn;
uniform float uTime;
uniform float uScale;
uniform float uGround;
varying vec3 vDir;

${AERIAL_SKY_GLSL}

float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

// Position on a square disc facing the viewer: xy in -1..1 inside the disc, z > 0 in front.
vec3 discCoords(vec3 d, vec3 axis, float size) {
  vec3 right = normalize(cross(axis, vec3(0.0, 0.0, 1.0)));
  vec3 up = cross(right, axis);
  float along = dot(d, axis);
  return vec3(dot(d, right), dot(d, up), along) / vec3(max(along, 1e-4) * size, max(along, 1e-4) * size, 1.0);
}

// A direction as a place on the face of a cube: xy in -1..1, z the number of the face.
vec3 cubeFace(vec3 r) {
  vec3 a = abs(r);
  if (a.x >= a.y && a.x >= a.z) return vec3(r.yz / a.x, r.x > 0.0 ? 0.0 : 1.0);
  if (a.y >= a.z) return vec3(r.xz / a.y, r.y > 0.0 ? 2.0 : 3.0);
  return vec3(r.xy / a.z, r.z > 0.0 ? 4.0 : 5.0);
}

// One layer of square stars on a cube grid of 'cells' per face; 'share' of the cells hold a star.
vec3 starLayer(vec3 at3, float cells, float share, float minSize, float maxSize, float seed) {
  vec2 g = at3.xy * cells;
  vec3 cell = vec3(floor(g), at3.z + seed);
  float pick = hash(cell);
  if (pick > share) return vec3(0.0);
  vec2 f = fract(g);
  // Most stars are faint; a few are bright.
  float bright = hash(cell + 7.1);
  bright *= bright * bright;
  vec2 at = 0.2 + 0.6 * vec2(hash(cell + 13.7), hash(cell + 29.3));
  float size = mix(minSize, maxSize, bright);
  float on = step(max(abs(f.x - at.x), abs(f.y - at.y)), size);
  float twinkle = 0.7 + 0.3 * sin(uTime * (1.0 + 3.0 * hash(cell + 3.3)) + pick * 251.0);
  float warmth = hash(cell + 41.9);
  vec3 tint = warmth < 0.6 ? vec3(0.74, 0.84, 1.0) : warmth < 0.88 ? vec3(1.0, 0.95, 0.84) : vec3(1.0, 0.76, 0.58);
  return on * tint * (0.22 + 1.1 * bright) * twinkle;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 col = aerialSky(d);
  float above = smoothstep(0.0, 0.035, d.y);

  if (uStars > 0.003) {
    float c = cos(uTurn);
    float s = sin(uTurn);
    vec3 r = vec3(d.x * c - d.y * s, d.x * s + d.y * c, d.z);
    // A band of denser, fainter stars round the sky, with a blocky glow of its own.
    float lat = dot(r, vec3(0.42, 0.26, 0.87));
    float band = exp(-lat * lat * 16.0);
    vec3 at = cubeFace(r);
    float cloud = 0.6 + 0.25 * hash(vec3(floor(at.xy * 34.0), at.z)) + 0.15 * hash(vec3(floor(at.xy * 90.0), at.z + 9.0));
    vec3 stars = starLayer(at, 30.0, 0.09 + 0.05 * band, 0.04, 0.085, 0.0);
    stars += starLayer(at, 74.0, 0.05 + 0.3 * band * cloud, 0.055, 0.1, 11.0) * 0.6;
    stars += vec3(0.13, 0.17, 0.3) * band * cloud * 0.16;
    col += stars * uStars * uScale * smoothstep(0.0, 0.26, d.y);
  }

  if (uSunShow > 0.003) {
    vec3 q = discCoords(d, uSunDir, 0.05);
    float m = max(abs(q.x), abs(q.y));
    float around = max(dot(d, uSunDir), 0.0);
    col += uSunColor * (0.05 * pow(around, 420.0) + 0.012 * pow(around, 60.0)) * uSunShow * above;
    if (q.z > 0.0 && m < 1.0) col = mix(col, uSunColor, uSunShow * above);
  }

  if (uMoonShow > 0.003) {
    float halo = pow(max(dot(d, uMoonDir), 0.0), 180.0) * 0.1 + pow(max(dot(d, uMoonDir), 0.0), 18.0) * 0.025;
    col += vec3(0.5, 0.64, 1.0) * halo * uMoonShow * uMoonLit * uScale * above;
    vec3 q = discCoords(d, uMoonDir, 0.044);
    if (q.z > 0.0 && max(abs(q.x), abs(q.y)) < 1.0) {
      vec2 px = floor((q.xy * 0.5 + 0.5) * 8.0);
      float lit = step(8.0 - px.x - 0.5, uMoonLit * 8.0);
      float crater = hash(vec3(px, 3.0));
      float shade = crater > 0.78 ? 0.66 : 0.9 + 0.1 * crater;
      vec3 dark = col + vec3(0.012, 0.016, 0.03) * uScale;
      col = mix(col, mix(dark, uMoonColor * shade, lit), uMoonShow * above);
    }
  }

  // Hairline gaps between terrain faces show the dome: under the ground it must not shine through them.
  col *= 1.0 - 0.85 * smoothstep(uGround, uGround - 0.12, d.y);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSkyDome(): SkyDome {
  const uniforms: SkyDome['uniforms'] & { aerial: { value: Float32Array } } = {
    aerial: aerialUniform,
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
    uSunColor: { value: new THREE.Vector3(8, 7, 5) },
    uMoonColor: { value: new THREE.Vector3(0.7, 0.8, 1) },
    uSunShow: { value: 1 },
    uMoonShow: { value: 0 },
    uStars: { value: 0 },
    uMoonLit: { value: 1 },
    uTurn: { value: 0 },
    uTime: { value: 0 },
    uScale: { value: 1 },
    uGround: { value: -1 },
  };
  const geometry = new THREE.BoxGeometry(2, 2, 2);
  const material = new THREE.ShaderMaterial({
    name: 'sky-dome', uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'sky-dome';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.matrixAutoUpdate = false;
  return {
    mesh,
    uniforms,
    dispose(): void {
      geometry.dispose();
      material.dispose();
    },
  };
}
