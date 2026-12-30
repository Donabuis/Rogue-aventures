import * as THREE from 'three';

/**
 * The sky dome: a gradient from the horizon to the zenith, a glow around the sun, the sun and the
 * moon as square pixel discs, and stars. One box drawn behind everything, centred on the camera.
 *
 * Colours are handed over as display (sRGB) values and written unconverted, so the horizon matches
 * the scene fog exactly.
 */
export interface SkyDome {
  readonly mesh: THREE.Mesh;
  readonly uniforms: {
    uZenith: { value: THREE.Vector3 };
    uHorizon: { value: THREE.Vector3 };
    uGlow: { value: THREE.Vector3 };
    uGlowAmount: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uMoonDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Vector3 };
    /** Brightness of the sun and moon discs and of the stars, 0..1. */
    uSunShow: { value: number };
    uMoonShow: { value: number };
    uStars: { value: number };
    /** Lit share of the moon's disc, 0..1. */
    uMoonLit: { value: number };
    /** Rotation of the star field in radians. */
    uTurn: { value: number };
    uTime: { value: number };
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
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform float uGlowAmount;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uSunColor;
uniform float uSunShow;
uniform float uMoonShow;
uniform float uStars;
uniform float uMoonLit;
uniform float uTurn;
uniform float uTime;
varying vec3 vDir;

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

void main() {
  vec3 d = normalize(vDir);
  // The horizon colour holds a little above the horizon, so distant hills fade into the same colour as the sky behind them.
  float h = clamp((d.y - 0.03) / 0.97, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, 1.0 - pow(1.0 - h, 2.6));

  float sunward = max(dot(d, uSunDir), 0.0);
  float low = 1.0 - h;
  col += uGlow * uGlowAmount * (0.30 * pow(sunward, 5.0) * low * low + 0.22 * pow(sunward, 48.0));

  float above = smoothstep(0.0, 0.035, d.y);

  if (uStars > 0.003) {
    float c = cos(uTurn);
    float s = sin(uTurn);
    vec3 r = vec3(d.x * c - d.y * s, d.x * s + d.y * c, d.z);
    vec3 a = abs(r);
    vec2 uv;
    float face;
    if (a.x >= a.y && a.x >= a.z) { uv = r.yz / a.x; face = r.x > 0.0 ? 0.0 : 1.0; }
    else if (a.y >= a.z) { uv = r.xz / a.y; face = r.y > 0.0 ? 2.0 : 3.0; }
    else { uv = r.xy / a.z; face = r.z > 0.0 ? 4.0 : 5.0; }
    vec2 g = uv * 34.0;
    vec3 cell = vec3(floor(g), face);
    float pick = hash(cell);
    if (pick > 0.9) {
      vec2 f = fract(g);
      float bright = hash(cell + 7.1);
      vec2 at = 0.2 + 0.6 * vec2(hash(cell + 13.7), hash(cell + 29.3));
      float size = 0.035 + 0.05 * bright * bright;
      float on = step(max(abs(f.x - at.x), abs(f.y - at.y)), size);
      float twinkle = 0.72 + 0.28 * sin(uTime * (1.2 + 3.0 * bright) + pick * 251.0);
      vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.92, 0.78), hash(cell + 41.9));
      col += on * tint * (0.35 + 0.65 * bright) * twinkle * uStars * smoothstep(0.02, 0.3, d.y);
    }
  }

  if (uSunShow > 0.003) {
    vec3 q = discCoords(d, uSunDir, 0.052);
    float m = max(abs(q.x), abs(q.y));
    if (q.z > 0.0 && m < 1.5) {
      float core = step(m, 1.0);
      float halo = (1.0 - core) * 0.38;
      col = mix(col, uSunColor, (core + halo) * uSunShow * above);
    }
  }

  if (uMoonShow > 0.003) {
    vec3 q = discCoords(d, uMoonDir, 0.044);
    if (q.z > 0.0 && max(abs(q.x), abs(q.y)) < 1.0) {
      vec2 px = floor((q.xy * 0.5 + 0.5) * 8.0);
      float lit = step(8.0 - px.x - 0.5, uMoonLit * 8.0);
      float crater = hash(vec3(px, 3.0));
      float shade = crater > 0.78 ? 0.74 : 0.92 + 0.08 * crater;
      vec3 moon = vec3(0.86, 0.9, 1.0) * shade;
      col = mix(col, mix(col + vec3(0.03, 0.035, 0.05), moon, lit), uMoonShow * above);
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createSkyDome(): SkyDome {
  const uniforms: SkyDome['uniforms'] = {
    uZenith: { value: new THREE.Vector3(0.2, 0.4, 0.8) },
    uHorizon: { value: new THREE.Vector3(0.75, 0.85, 0.95) },
    uGlow: { value: new THREE.Vector3(1, 0.9, 0.7) },
    uGlowAmount: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
    uSunColor: { value: new THREE.Vector3(1, 0.97, 0.85) },
    uSunShow: { value: 1 },
    uMoonShow: { value: 0 },
    uStars: { value: 0 },
    uMoonLit: { value: 1 },
    uTurn: { value: 0 },
    uTime: { value: 0 },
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
