import * as THREE from 'three';
import type { RenderEnv } from '../core';
import { INSTANCE_STRIDE, type ParticlePool } from './particles';

const VERTEX = /* glsl */ `
attribute vec4 aPos;
attribute vec4 aColor;
attribute vec4 aAxis;
attribute vec2 aMisc;
uniform vec3 uSunDir;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform vec3 uGroundLight;
varying vec3 vColor;
varying float vAlpha;
varying float vGlow;
varying float vDist;

vec3 turn(vec3 v, vec3 k, float c, float s) {
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

void main() {
  vec3 p;
  vec3 n;
  float len = length(aAxis.xyz);
  float c = cos(aAxis.w);
  float s = sin(aAxis.w);
  if (len > 1e-5) {
    // A box whose local z runs along the axis, at least as long as it is wide, rolled about it.
    vec3 f = aAxis.xyz / len;
    vec3 ref = abs(f.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 r0 = normalize(cross(ref, f));
    vec3 u0 = cross(f, r0);
    vec3 r = r0 * c + u0 * s;
    vec3 u = u0 * c - r0 * s;
    p = (r * position.x + u * position.y) * aPos.w + f * (position.z * max(len, aPos.w));
    n = r * normal.x + u * normal.y + f * normal.z;
  } else {
    const vec3 TUMBLE = vec3(0.4575, 0.5719, 0.6805);
    p = turn(position, TUMBLE, c, s) * aPos.w;
    n = turn(normal, TUMBLE, c, s);
  }
  vec4 mv = modelViewMatrix * vec4(aPos.xyz + p, 1.0);
  vDist = length(mv.xyz);
  float up = n.y * 0.5 + 0.5;
  vec3 lit = aColor.rgb * (mix(uGroundLight, uSkyLight, up) + uSunLight * max(dot(n, uSunDir), 0.0));
  vec3 unlit = aColor.rgb * (0.78 + 0.22 * up);
  vColor = mix(lit, unlit, aMisc.x);
  vAlpha = aColor.a;
  vGlow = aMisc.y;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vColor;
varying float vAlpha;
varying float vGlow;
varying float vDist;

void main() {
  float fog = smoothstep(uFogNear, uFogFar, vDist);
  float a = vAlpha * (1.0 - fog * fog);
  vec3 encoded = linearToOutputTexel(vec4(mix(vColor, uFogColor, fog), 1.0)).rgb;
  // Premultiplied: the glow share of a particle is added to what is behind it instead of covering it.
  gl_FragColor = vec4(encoded * a, a * (1.0 - vGlow));
}
`;

/**
 * Draws the particle pool, plus cubes submitted for a single frame (auras that follow an entity),
 * as one instanced mesh of unit cubes: one draw call for every particle in the game.
 */
export class ParticleRenderer {
  readonly mesh: THREE.Mesh;
  /** Cubes drawn last frame. */
  drawn = 0;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly data: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly sphere = new THREE.Sphere();
  private readonly uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunLight: { value: new THREE.Vector3() },
    uSkyLight: { value: new THREE.Vector3() },
    uGroundLight: { value: new THREE.Vector3() },
    uFogColor: { value: new THREE.Vector3() },
    uFogNear: { value: 80 },
    uFogFar: { value: 220 },
  };
  private immediates = 0;
  private minX = 0;
  private minY = 0;
  private minZ = 0;
  private maxX = 0;
  private maxY = 0;
  private maxZ = 0;

  constructor(private readonly pool: ParticlePool, private readonly immediateCapacity: number) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.geometry.setIndex(box.getIndex());
    this.geometry.setAttribute('position', box.getAttribute('position'));
    this.geometry.setAttribute('normal', box.getAttribute('normal'));
    this.data = new Float32Array((pool.capacity + immediateCapacity) * INSTANCE_STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, INSTANCE_STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aPos', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    this.geometry.setAttribute('aColor', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    this.geometry.setAttribute('aAxis', new THREE.InterleavedBufferAttribute(this.buffer, 4, 8));
    this.geometry.setAttribute('aMisc', new THREE.InterleavedBufferAttribute(this.buffer, 2, 12));
    this.geometry.instanceCount = 0;
    this.geometry.boundingSphere = this.sphere;
    this.material = new THREE.ShaderMaterial({
      name: 'fx-particles', uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'fx-particles';
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  /** Start a frame: forget the single-frame cubes of the previous one. */
  begin(): void {
    this.immediates = 0;
    this.minX = this.minY = this.minZ = Infinity;
    this.maxX = this.maxY = this.maxZ = -Infinity;
  }

  /**
   * Draw one cube this frame only, at a world position with a linear-light colour. A non-zero axis
   * turns it into a box that long along the axis; `roll` spins it (about the axis, or tumbling).
   */
  cube(
    x: number, y: number, z: number, size: number, r: number, g: number, b: number, alpha: number,
    ax: number, ay: number, az: number, roll: number, emissive: number, glow: number,
  ): void {
    if (this.immediates >= this.immediateCapacity) return;
    const d = this.data;
    const o = this.immediates++ * INSTANCE_STRIDE;
    const lx = x - this.pool.originX;
    const ly = y - this.pool.originY;
    const lz = z - this.pool.originZ;
    d[o] = lx;
    d[o + 1] = ly;
    d[o + 2] = lz;
    d[o + 3] = size;
    d[o + 4] = r;
    d[o + 5] = g;
    d[o + 6] = b;
    d[o + 7] = alpha;
    d[o + 8] = ax;
    d[o + 9] = ay;
    d[o + 10] = az;
    d[o + 11] = roll;
    d[o + 12] = emissive;
    d[o + 13] = glow;
    if (lx < this.minX) this.minX = lx;
    if (lx > this.maxX) this.maxX = lx;
    if (ly < this.minY) this.minY = ly;
    if (ly > this.maxY) this.maxY = ly;
    if (lz < this.minZ) this.minZ = lz;
    if (lz > this.maxZ) this.maxZ = lz;
  }

  /** Upload this frame's cubes and the pool, and set the lighting. Hidden as a whole when nothing is in range. */
  flush(env: RenderEnv, camera: THREE.Vector3): void {
    const pool = this.pool;
    const total = this.immediates + pool.pack(this.data, this.immediates);
    this.drawn = total;
    if (total === 0) {
      this.mesh.visible = false;
      return;
    }
    if (pool.count > 0) {
      if (pool.minX < this.minX) this.minX = pool.minX;
      if (pool.maxX > this.maxX) this.maxX = pool.maxX;
      if (pool.minY < this.minY) this.minY = pool.minY;
      if (pool.maxY > this.maxY) this.maxY = pool.maxY;
      if (pool.minZ < this.minZ) this.minZ = pool.minZ;
      if (pool.maxZ > this.maxZ) this.maxZ = pool.maxZ;
    }
    const cx = (this.minX + this.maxX) * 0.5;
    const cy = (this.minY + this.maxY) * 0.5;
    const cz = (this.minZ + this.maxZ) * 0.5;
    // Half the diagonal, padded for the size of a cube or the length of a streak at the edge.
    const radius = Math.hypot(this.maxX - this.minX, this.maxY - this.minY, this.maxZ - this.minZ) * 0.5 + 4;
    this.sphere.center.set(cx, cy, cz);
    this.sphere.radius = radius;
    const nearest = Math.hypot(cx + pool.originX - camera.x, cy + pool.originY - camera.y, cz + pool.originZ - camera.z) - radius;
    if (nearest > env.fogFar) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    this.mesh.position.set(pool.originX, pool.originY, pool.originZ);
    this.geometry.instanceCount = total;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, total * INSTANCE_STRIDE);
    this.buffer.needsUpdate = true;

    const u = this.uniforms;
    const sun = env.sunIntensity / Math.PI;
    const ambient = env.ambientIntensity / Math.PI;
    u.uSunDir.value.copy(env.sunDir);
    u.uSunLight.value.set(env.sunColor.r * sun, env.sunColor.g * sun, env.sunColor.b * sun);
    u.uSkyLight.value.set(env.skyColor.r * ambient, env.skyColor.g * ambient, env.skyColor.b * ambient);
    u.uGroundLight.value.set(env.groundColor.r * ambient, env.groundColor.g * ambient, env.groundColor.b * ambient);
    u.uFogColor.value.set(env.fogColor.r, env.fogColor.g, env.fogColor.b);
    u.uFogNear.value = env.fogNear;
    u.uFogFar.value = env.fogFar;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
