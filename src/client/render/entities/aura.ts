/**
 * Rank auras and loot motes: small glowing voxels that circle, rise and crown what they belong to,
 * plus a ring of light on the ground. All of them in the world are two instanced draws.
 */
import * as THREE from 'three';
import { RANK_COLORS } from './materials';

const TAU = Math.PI * 2;
/** Orbiting chips, rising motes and crown shards by rank: normal, elite, champion, boss. */
const CHIPS = [0, 5, 7, 10];
const MOTES = [0, 0, 5, 9];
const CROWN = [0, 0, 0, 7];

/** A ring of flat tiles, broken into dashes so it reads as pixels rather than a smooth circle. */
function ringGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const tile = (x: number, z: number, a: number, w: number, d: number): void => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const at = positions.length / 3;
    for (const [u, v] of [[-w, -d], [w, -d], [w, d], [-w, d]] as const) positions.push(x + u * c - v * s, 0, z + u * s + v * c);
    indices.push(at, at + 2, at + 1, at, at + 3, at + 2);
  };
  // Four arcs of small tiles with a diamond between them and a fine inner ring.
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU;
    const c = Math.cos(a);
    const z = Math.sin(a);
    if (i % 8 === 0) tile(c * 1.02, z * 1.02, a + Math.PI / 4, 0.055, 0.055);
    else tile(c, z, a, 0.022, 0.07);
    if (i % 2 === 0) tile(c * 0.88, z * 0.88, a, 0.012, 0.05);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  return g;
}

/** An instanced mesh that is refilled every frame and grows when it runs out. */
class Swarm {
  mesh: THREE.InstancedMesh;
  count = 0;

  constructor(private readonly parent: THREE.Object3D, private readonly geometry: THREE.BufferGeometry, private readonly material: THREE.Material, private capacity: number) {
    this.mesh = this.make();
  }

  private make(): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, this.capacity);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.count = 0;
    this.parent.add(mesh);
    return mesh;
  }

  push(m: THREE.Matrix4, color: THREE.Color, strength: number): void {
    if (this.count >= this.capacity) {
      const old = this.mesh;
      this.capacity *= 2;
      this.mesh = this.make();
      (this.mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
      ((this.mesh.instanceColor as THREE.InstancedBufferAttribute).array as Float32Array).set((old.instanceColor as THREE.InstancedBufferAttribute).array as Float32Array);
      this.parent.remove(old);
      old.dispose();
    }
    m.toArray(this.mesh.instanceMatrix.array as Float32Array, this.count * 16);
    const c = (this.mesh.instanceColor as THREE.InstancedBufferAttribute).array as Float32Array;
    c[this.count * 3] = color.r * strength;
    c[this.count * 3 + 1] = color.g * strength;
    c[this.count * 3 + 2] = color.b * strength;
    this.count++;
  }

  flush(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    (this.mesh.instanceColor as THREE.InstancedBufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

export class AuraField {
  private readonly voxels: Swarm;
  private readonly rings: Swarm;
  private readonly colors = RANK_COLORS.map((c) => new THREE.Color(c));
  private readonly matrix = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly size = new THREE.Vector3();

  constructor(parent: THREE.Object3D) {
    this.voxels = new Swarm(parent, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), 256);
    this.rings = new Swarm(parent, ringGeometry(), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.7, blending: THREE.NormalBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }), 32);
  }

  begin(): void {
    this.voxels.count = 0;
    this.rings.count = 0;
  }

  private voxel(x: number, y: number, z: number, w: number, h: number, spin: number, tilt: number, color: THREE.Color, strength: number): void {
    this.turn.setFromEuler(this.euler.set(tilt, spin, 0));
    this.voxels.push(this.matrix.compose(this.at.set(x, y, z), this.turn, this.size.set(w, h, w)), color, strength);
  }

  /**
   * The aura of a ranked creature standing at (x, y, z).
   * @param ground height of the ground ring, or NaN when it is too far up to have one
   * @param radius half extent of the model on the ground, and `height` its height, in blocks
   */
  rank(rank: number, x: number, y: number, z: number, ground: number, radius: number, height: number, time: number, seed: number, opacity: number): void {
    const color = this.colors[rank];
    if (!color || rank <= 0) return;
    const r = radius + 0.18 + 0.1 * rank;
    const s = (0.04 + 0.01 * rank) * Math.min(1.6, 0.7 + height * 0.25);
    const pulse = 1 + Math.sin(time * 2.6 + seed * 9) * 0.15;
    if (ground === ground) {
      this.turn.setFromEuler(this.euler.set(0, time * (0.35 + 0.1 * rank) + seed * 6, 0));
      this.rings.push(this.matrix.compose(this.at.set(x, ground + 0.045, z), this.turn, this.size.setScalar(r)), color, (0.85 + 0.15 * rank) * pulse * opacity);
    }
    const chips = CHIPS[rank] as number;
    for (let i = 0; i < chips; i++) {
      const a = (i / chips) * TAU - time * (0.9 + 0.1 * rank) + seed * 9;
      const bob = Math.sin(time * 1.9 + i * 2.4) * 0.5 + 0.5;
      this.voxel(x + Math.cos(a) * r, y + 0.1 + bob * height * 0.22, z + Math.sin(a) * r, s, s * 1.3, a, bob, color, 1.5 * opacity);
    }
    const motes = MOTES[rank] as number;
    for (let i = 0; i < motes; i++) {
      const life = (time * 0.42 + seed * 5 + i * 0.382) % 1;
      const a = i * 2.4 + Math.floor(time * 0.42 + seed * 5 + i * 0.382) * 1.7;
      const rr = r * (0.55 + 0.4 * ((i * 0.618) % 1));
      const k = s * (1 - life) * 1.1;
      this.voxel(x + Math.cos(a) * rr, y + life * (height + 0.5), z + Math.sin(a) * rr, k, k, a, life * 3, color, 1.7 * opacity);
    }
    const crown = CROWN[rank] as number;
    const cr = Math.max(0.22, Math.min(radius * 0.38, 0.6));
    for (let i = 0; i < crown; i++) {
      const a = (i / crown) * TAU + time * 0.6;
      const tall = i % 2 ? 1 : 1.6;
      const cy = y + height + 0.24 + Math.sin(time * 1.7) * 0.05;
      const cx = x + Math.cos(a) * cr;
      const cz = z + Math.sin(a) * cr;
      this.voxel(cx, cy + tall * s, cz, s, s * 2 * tall, -a, 0, color, 1.2 * opacity);
      this.voxel(cx, cy + tall * s * 2.3, cz, s * 0.5, s * 0.9, -a, 0, color, 2 * opacity);
    }
  }

  /** Motes rising from a dropped item of note: more and higher the rarer it is. */
  loot(color: THREE.Color, amount: number, x: number, y: number, z: number, time: number, seed: number): void {
    for (let i = 0; i < amount; i++) {
      const life = (time * 0.55 + seed * 7 + i / amount) % 1;
      const a = i * 2.4 + seed * 20 + time * 0.8;
      const s = 0.05 * (1 - life * 0.8);
      this.voxel(x + Math.cos(a) * 0.32, y + 0.1 + life * (0.7 + amount * 0.12), z + Math.sin(a) * 0.32, s, s, a, life * 4, color, 1.5);
    }
  }

  flush(): void {
    this.voxels.flush();
    this.rings.flush();
  }

  dispose(): void {
    this.voxels.dispose();
    this.rings.dispose();
  }
}
