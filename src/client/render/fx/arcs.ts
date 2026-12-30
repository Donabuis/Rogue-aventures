import * as THREE from 'three';
import { linB, linG, linR } from './util';

const MAX_ARCS = 12;
const SEGMENTS = 24;
/** Thickness of the crescent at its middle, as a share of its radius. */
const THICKNESS = 0.36;

const VERTEX = /* glsl */ `
uniform vec3 uArc;
varying vec2 vUv;
void main() {
  vUv = uv;
  float a = (uv.x - 0.5) * uArc.y;
  // A crescent: full width in the middle of the sweep, tapering to a point at both ends.
  float r = uArc.x * (1.0 - uArc.z * (1.0 - uv.y) * pow(sin(3.14159265 * uv.x), 0.7));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(sin(a) * r, 0.0, -cos(a) * r, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec2 uSweep;
varying vec2 vUv;
void main() {
  float u = uSweep.y > 0.5 ? 1.0 - vUv.x : vUv.x;
  float head = uSweep.x * 1.4;
  float a = (1.0 - smoothstep(head - 0.03, head, u)) * smoothstep(head - 0.85, head - 0.15, u);
  a *= (1.0 - uSweep.x * uSweep.x) * (0.3 + 0.7 * vUv.y);
  if (a < 0.01) discard;
  vec3 color = mix(uColor, vec3(1.0), vUv.y * vUv.y * 0.75);
  gl_FragColor = vec4(linearToOutputTexel(vec4(color, 1.0)).rgb * a, a * 0.6);
}
`;

interface Arc {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  age: number;
  life: number;
}

/**
 * Melee slash crescents: a flat blade-trail swept through an arc in front of the attacker, alive
 * for a fraction of a second. A small fixed set of meshes shares one strip of geometry.
 */
export class Arcs {
  readonly group = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly arcs: Arc[] = [];
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private cursor = 0;
  private swings = 0;

  constructor() {
    this.group.name = 'fx-arcs';
    const uv = new Float32Array((SEGMENTS + 1) * 4);
    const index: number[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      uv[i * 4] = uv[i * 4 + 2] = i / SEGMENTS;
      uv[i * 4 + 1] = 0;
      uv[i * 4 + 3] = 1;
      if (i < SEGMENTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    // Positions are computed in the vertex shader from the uv; the attribute only sets the vertex count.
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEGMENTS + 1) * 6), 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geometry.setIndex(index);
  }

  /** Sweep a crescent of `radius` through `angle` radians around the horizontal direction (dx, dz), centred on a world position. */
  add(x: number, y: number, z: number, dx: number, dz: number, radius: number, angle: number, color: number, duration: number): void {
    const arc = this.claim();
    // Successive slashes alternate their direction and lean, like a left-right combo.
    const turn = this.swings++ % 2 === 0 ? 1 : -1;
    arc.age = 0;
    arc.life = Math.max(0.08, duration);
    arc.mesh.position.set(x, y, z);
    this.euler.set(0, Math.atan2(-dx, -dz), turn * 0.42);
    arc.mesh.quaternion.setFromEuler(this.euler);
    arc.mesh.visible = true;
    const u = arc.material.uniforms as { uArc: { value: THREE.Vector3 }; uColor: { value: THREE.Vector3 }; uSweep: { value: THREE.Vector2 } };
    u.uArc.value.set(radius, Math.min(angle, Math.PI * 2), THICKNESS);
    u.uColor.value.set(linR(color), linG(color), linB(color));
    u.uSweep.value.set(0, turn > 0 ? 0 : 1);
  }

  /** A crescent that is not showing, a new one while there is room, or else the next in rotation. */
  private claim(): Arc {
    for (let i = 0; i < this.arcs.length; i++) if (!(this.arcs[i] as Arc).mesh.visible) return this.arcs[i] as Arc;
    if (this.arcs.length === MAX_ARCS) {
      this.cursor = (this.cursor + 1) % MAX_ARCS;
      return this.arcs[this.cursor] as Arc;
    }
    const material = new THREE.ShaderMaterial({
      name: 'fx-arc', vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uArc: { value: new THREE.Vector3() }, uColor: { value: new THREE.Vector3() }, uSweep: { value: new THREE.Vector2() } },
    });
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    const arc: Arc = { mesh, material, age: 0, life: 0 };
    this.arcs.push(arc);
    this.group.add(mesh);
    return arc;
  }

  update(dt: number): void {
    for (let i = 0; i < this.arcs.length; i++) {
      const arc = this.arcs[i] as Arc;
      if (!arc.mesh.visible) continue;
      arc.age += dt;
      if (arc.age >= arc.life) arc.mesh.visible = false;
      else (arc.material.uniforms.uSweep as { value: THREE.Vector2 }).value.x = arc.age / arc.life;
    }
  }

  clear(): void {
    for (const arc of this.arcs) arc.mesh.visible = false;
  }

  dispose(): void {
    this.geometry.dispose();
    for (const arc of this.arcs) arc.material.dispose();
    this.arcs.length = 0;
    this.group.clear();
  }
}
