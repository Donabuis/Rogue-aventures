import * as THREE from 'three';

/**
 * Clouds: flat sheets of square cells high above the world, cut out of blocky noise. Up to three
 * sheets are stacked, each a little larger and lighter than the one below, so a cloud reads as a
 * stepped slab with a dark underside and a bright rim. The sheets follow the camera; the pattern
 * is anchored to the world and drifts with the wind.
 */
export interface CloudLayers {
  readonly group: THREE.Group;
  readonly uniforms: {
    /** World position of the camera plus the wind drift, wrapped to the pattern size. */
    uOffset: { value: THREE.Vector2 };
    /** Share of the sky covered, 0..1. */
    uCover: { value: number };
    uTop: { value: THREE.Vector3 };
    uBottom: { value: THREE.Vector3 };
    uGlow: { value: THREE.Vector3 };
    uGlowAmount: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uOpacity: { value: number };
    /** Height of the lowest sheet above the camera. */
    uLift: { value: number };
  };
  /** Number of sheets drawn, 0..3. */
  setLayers(count: number): void;
  dispose(): void;
}

/** Side of a cloud cell in blocks, and the number of cells after which the pattern repeats. */
export const CLOUD_CELL = 14;
export const CLOUD_WRAP_CELLS = 1024;
/** Height of the lowest sheet in the world. */
export const CLOUD_HEIGHT = 218;
const RADIUS = 1500;
const LAYER_GAP = 6;
const MAX_LAYERS = 3;

const VERTEX = /* glsl */ `
uniform float uLift;
uniform float uLayer;
varying vec2 vLocal;
varying vec3 vView;
void main() {
  vLocal = position.xz;
  vView = vec3(position.x, uLift + uLayer * ${LAYER_GAP.toFixed(1)}, position.z);
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vView, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec2 uOffset;
uniform float uCover;
uniform vec3 uTop;
uniform vec3 uBottom;
uniform vec3 uGlow;
uniform float uGlowAmount;
uniform vec3 uSunDir;
uniform float uOpacity;
uniform float uLayer;
uniform float uGrow;
uniform float uShade;
varying vec2 vLocal;
varying vec3 vView;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Value noise that repeats after 'period' lattice steps.
float noise(vec2 x, float period) {
  vec2 i = mod(floor(x), period);
  vec2 j = mod(i + 1.0, period);
  vec2 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(vec2(j.x, i.y)), f.x), mix(hash(vec2(i.x, j.y)), hash(j), f.x), f.y);
}

void main() {
  float dist = length(vLocal);
  float fade = 1.0 - smoothstep(${(RADIUS * 0.4).toFixed(1)}, ${(RADIUS * 0.95).toFixed(1)}, dist);
  if (fade <= 0.0) discard;
  vec2 cell = mod(floor((vLocal + uOffset) / ${CLOUD_CELL.toFixed(1)}), ${CLOUD_WRAP_CELLS.toFixed(1)}) + 0.5;
  float n = 0.62 * noise(cell / 8.0, ${(CLOUD_WRAP_CELLS / 8).toFixed(1)})
    + 0.30 * noise(cell / 4.0 + 37.0, ${(CLOUD_WRAP_CELLS / 4).toFixed(1)})
    + 0.08 * hash(cell);
  float threshold = 0.76 - 0.56 * uCover - uGrow;
  if (n < threshold) discard;
  vec3 col = mix(uBottom, uTop, uShade);
  // Thick middles are darker from below.
  col *= 1.0 - 0.22 * (1.0 - uShade) * smoothstep(threshold, threshold + 0.2, n);
  float sunward = max(dot(normalize(vView), uSunDir), 0.0);
  col += uGlow * uGlowAmount * 0.35 * pow(sunward, 6.0);
  gl_FragColor = vec4(col, fade * uOpacity);
}
`;

export function createCloudLayers(): CloudLayers {
  const uniforms: CloudLayers['uniforms'] = {
    uOffset: { value: new THREE.Vector2() },
    uCover: { value: 0.3 },
    uTop: { value: new THREE.Vector3(1, 1, 1) },
    uBottom: { value: new THREE.Vector3(0.76, 0.8, 0.87) },
    uGlow: { value: new THREE.Vector3(1, 0.9, 0.7) },
    uGlowAmount: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uOpacity: { value: 1 },
    uLift: { value: 150 },
  };
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-RADIUS, 0, -RADIUS, RADIUS, 0, -RADIUS, RADIUS, 0, RADIUS, -RADIUS, 0, RADIUS]), 3));
  geometry.setIndex([0, 2, 1, 0, 3, 2]);
  const group = new THREE.Group();
  group.name = 'clouds';
  const materials: THREE.ShaderMaterial[] = [];
  const meshes: THREE.Mesh[] = [];
  for (let i = 0; i < MAX_LAYERS; i++) {
    const material = new THREE.ShaderMaterial({
      name: `clouds-${i}`,
      uniforms: { ...uniforms, uLayer: { value: i }, uGrow: { value: 0 }, uShade: { value: 0 } },
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    // Before water and glass (-1), highest sheet first: the camera is always below the clouds.
    mesh.renderOrder = -2 - i * 0.1;
    materials.push(material);
    meshes.push(mesh);
    group.add(mesh);
  }

  return {
    group,
    uniforms,
    setLayers(count: number): void {
      const n = Math.max(0, Math.min(MAX_LAYERS, count));
      for (let i = 0; i < MAX_LAYERS; i++) {
        const mesh = meshes[i] as THREE.Mesh;
        const u = (materials[i] as THREE.ShaderMaterial).uniforms as { uGrow: { value: number }; uShade: { value: number } };
        mesh.visible = i < n;
        // Each sheet above the lowest reaches a little further and is lighter.
        u.uGrow.value = i * 0.035;
        u.uShade.value = n > 1 ? i / (n - 1) : 0.45;
      }
    },
    dispose(): void {
      geometry.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
