import * as THREE from 'three';
import type { ParticleKind } from './weather';

/**
 * Rain, snow, blown sand and falling ash: particles in a box around the camera, simulated on the
 * CPU and drawn as one instanced mesh. A particle knows the top of the column it is over, so it
 * stops at roofs, treetops and the ground and never shows up inside a building or a cave.
 */
export interface Precipitation {
  readonly mesh: THREE.Mesh;
  /**
   * Advance and draw `amount` (0..1) of the particle budget of `kind`. `topSolidY` is the world's
   * column height lookup; `light` scales the colour (daylight and flashes).
   */
  update(
    dt: number, kind: ParticleKind, amount: number, camera: THREE.Vector3, windX: number, windZ: number, light: number,
    topSolidY: (x: number, z: number) => number,
  ): void;
  /** Number of particles drawn last frame. */
  count(): number;
  dispose(): void;
}

interface Style {
  /** Particles at full amount and quality. */
  count: number;
  /** Fall speed, and the horizontal speed per unit of wind, in blocks per second. */
  fall: number;
  drift: number;
  /** Sideways wander of a single particle, blocks per second. */
  flutter: number;
  /** Half the width of a particle, and the seconds of travel a streak covers (0 for a square flake). */
  size: number;
  streak: number;
  color: number;
  alpha: number;
}

const STYLES: Record<Exclude<ParticleKind, 'none'>, Style> = {
  rain: { count: 1500, fall: 24, drift: 5, flutter: 0, size: 0.014, streak: 0.04, color: 0xb9cbe0, alpha: 0.5 },
  snow: { count: 1100, fall: 2.3, drift: 2.4, flutter: 0.7, size: 0.045, streak: 0, color: 0xffffff, alpha: 0.92 },
  sand: { count: 1400, fall: 0.8, drift: 9, flutter: 1.2, size: 0.026, streak: 0.03, color: 0xe2c485, alpha: 0.7 },
  ash: { count: 800, fall: 1.3, drift: 1.6, flutter: 0.5, size: 0.05, streak: 0, color: 0x3d3838, alpha: 0.88 },
};
const MAX_COUNT = 1500;
/** Half the side of the particle box, and how far it reaches above and below the camera. */
const RANGE = 20;
const ABOVE = 15;
const BELOW = 13;

const VERTEX = /* glsl */ `
attribute vec4 aParticle;
uniform vec3 uStreak;
uniform float uSize;
uniform float uFlake;
varying float vAlpha;
void main() {
  vec3 center = aParticle.xyz;
  vec3 toCamera = cameraPosition - center;
  float dist = length(toCamera);
  vec3 view = toCamera / max(dist, 1e-3);
  float vary = 0.7 + 0.6 * aParticle.w;
  vec3 pos;
  if (uFlake > 0.5) {
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), view));
    vec3 up = cross(view, right);
    pos = center + (right * position.x + up * (position.y * 2.0 - 1.0)) * uSize * vary;
  } else {
    vec3 side = normalize(cross(uStreak, view));
    pos = center + side * position.x * uSize + uStreak * position.y * vary;
  }
  vAlpha = (1.0 - smoothstep(${(RANGE * 0.55).toFixed(1)}, ${(RANGE * 0.98).toFixed(1)}, dist)) * smoothstep(1.5, 4.5, dist);
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(uColor, uAlpha * vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createPrecipitation(): Precipitation {
  const uniforms = {
    uStreak: { value: new THREE.Vector3(0, -1, 0) },
    uSize: { value: 0.03 },
    uFlake: { value: 0 },
    uColor: { value: new THREE.Vector3(1, 1, 1) },
    uAlpha: { value: 1 },
  };
  const scratch = new THREE.Color();
  /** x, y, z and a fixed random 0..1 per particle. */
  const particles = new Float32Array(MAX_COUNT * 4);
  /** Lowest y a particle may fall to in its column. */
  const floors = new Float32Array(MAX_COUNT);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const attribute = new THREE.InstancedBufferAttribute(particles, 4);
  attribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aParticle', attribute);
  geometry.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    name: 'precipitation', uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'precipitation';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  mesh.renderOrder = 5;

  let seed = 0x2f6e2b1;
  const random = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  for (let i = 0; i < MAX_COUNT; i++) particles[i * 4 + 3] = random();

  /** Particles that have a valid position, and the kind they belong to. */
  let alive = 0;
  let shown: ParticleKind = 'none';
  let drawn = 0;
  let clock = 0;

  return {
    mesh,
    update(dt, kind, amount, camera, windX, windZ, light, topSolidY): void {
      if (kind === 'none' || amount <= 0.002) {
        mesh.visible = false;
        drawn = 0;
        alive = 0;
        return;
      }
      const style = STYLES[kind];
      if (kind !== shown) {
        shown = kind;
        alive = 0;
      }
      const count = Math.min(MAX_COUNT, Math.round(style.count * amount));
      const step = Math.min(dt, 0.1);
      clock += step;
      const vx = windX * style.drift;
      const vz = windZ * style.drift;
      const top = camera.y + ABOVE;
      const bottom = camera.y - BELOW;
      for (let i = 0; i < count; i++) {
        const o = i * 4;
        const vary = 0.75 + 0.5 * (particles[o + 3] as number);
        let x = particles[o] as number;
        let y = particles[o + 1] as number;
        let z = particles[o + 2] as number;
        let moved = false;
        if (i >= alive) {
          // New particle: anywhere in the box, so the weather does not start as a sheet coming down.
          x = camera.x + (random() * 2 - 1) * RANGE;
          z = camera.z + (random() * 2 - 1) * RANGE;
          y = bottom + random() * (ABOVE + BELOW);
          moved = true;
        } else {
          y -= style.fall * vary * step;
          x += vx * step;
          z += vz * step;
          if (style.flutter > 0) {
            const phase = clock * (0.9 + vary) + i * 1.7;
            x += Math.sin(phase) * style.flutter * step;
            z += Math.cos(phase * 0.83) * style.flutter * step;
          }
          if (x - camera.x > RANGE) { x -= RANGE * 2; moved = true; } else if (x - camera.x < -RANGE) { x += RANGE * 2; moved = true; }
          if (z - camera.z > RANGE) { z -= RANGE * 2; moved = true; } else if (z - camera.z < -RANGE) { z += RANGE * 2; moved = true; }
          // A wrap after a long jump of the camera (a teleport) can still be outside: start over.
          if (Math.abs(x - camera.x) > RANGE || Math.abs(z - camera.z) > RANGE || y > top + 8) {
            x = camera.x + (random() * 2 - 1) * RANGE;
            z = camera.z + (random() * 2 - 1) * RANGE;
            y = bottom + random() * (ABOVE + BELOW);
            moved = true;
          }
        }
        if (moved) floors[i] = topSolidY(x, z) + 1;
        if (y < (floors[i] as number) || y < bottom) {
          x = camera.x + (random() * 2 - 1) * RANGE;
          z = camera.z + (random() * 2 - 1) * RANGE;
          const floor = topSolidY(x, z) + 1;
          floors[i] = floor;
          // From the top of the box, or from just above a roof that is higher than the box.
          y = Math.max(top - random() * 2, floor + random() * 5);
        }
        particles[o] = x;
        particles[o + 1] = y;
        particles[o + 2] = z;
      }
      alive = count;
      drawn = count;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * 4);
      attribute.needsUpdate = true;
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      uniforms.uFlake.value = style.streak > 0 ? 0 : 1;
      uniforms.uSize.value = style.size;
      uniforms.uStreak.value.set(vx * style.streak, -style.fall * style.streak, vz * style.streak);
      scratch.setHex(style.color);
      uniforms.uColor.value.set(scratch.r, scratch.g, scratch.b).multiplyScalar(light);
      uniforms.uAlpha.value = style.alpha;
    },
    count: () => drawn,
    dispose(): void {
      geometry.dispose();
      material.dispose();
    },
  };
}
