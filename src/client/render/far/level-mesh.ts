import * as THREE from 'three';
import type { BuiltLevel } from './builder';

const STRIDE = 4;
/** Room for this many more quads than needed, so a level that shifts rarely has to reallocate. */
const HEADROOM = 1.2;

const CORNERS = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
const INDEX = [0, 1, 2, 0, 2, 3];

function noRaycast(): void {}

interface Buffer {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;
  attributes: THREE.InstancedBufferAttribute[];
  capacity: number;
}

/**
 * Double-buffered instanced mesh of one level. A new build is copied into the hidden buffer a few
 * hundred kilobytes per frame and shown in one step once all of it is on the GPU.
 */
export class LevelMesh {
  shown = false;
  originX = 0;
  originZ = 0;
  count = 0;

  private front: Buffer;
  private back: Buffer;
  private pending: BuiltLevel | null = null;
  private uploaded = 0;

  constructor(private readonly group: THREE.Group, private readonly material: THREE.Material) {
    this.front = this.create();
    this.back = this.create();
  }

  get uploading(): boolean {
    return this.pending !== null;
  }

  begin(level: BuiltLevel): void {
    this.pending = level;
    this.uploaded = 0;
    const back = this.back;
    if (back.capacity < level.count) this.allocate(back, Math.ceil(level.count * HEADROOM));
    back.mesh.position.set(level.originX, 0, level.originZ);
    back.mesh.updateMatrix();
    back.mesh.geometry.instanceCount = 0;
    // Drawn with no instances: that is what makes three.js upload the ranges.
    back.mesh.visible = true;
  }

  /** Queue up to `maxQuads` more for upload. Returns how many were queued. */
  advance(maxQuads: number): number {
    const level = this.pending;
    if (!level) return 0;
    if (this.uploaded >= level.count) {
      // The last ranges went to the GPU with the previous frame.
      this.swap(level);
      return 0;
    }
    const from = this.uploaded;
    const n = Math.min(maxQuads, level.count - from);
    const sources = [level.cells, level.tints, level.shades];
    for (let i = 0; i < sources.length; i++) {
      const attribute = this.back.attributes[i] as THREE.InstancedBufferAttribute;
      const start = from * STRIDE;
      attribute.array.set((sources[i] as Int16Array | Uint8Array).subarray(start, start + n * STRIDE), start);
      attribute.addUpdateRange(start, n * STRIDE);
      attribute.needsUpdate = true;
    }
    this.uploaded += n;
    return n;
  }

  hide(): void {
    this.shown = false;
    this.count = 0;
    this.front.mesh.visible = false;
  }

  /** Forget a build that is still being uploaded. */
  abort(): void {
    this.pending = null;
    this.back.mesh.visible = false;
  }

  dispose(): void {
    for (const b of [this.front, this.back]) {
      this.group.remove(b.mesh);
      b.mesh.geometry.dispose();
    }
  }

  private swap(level: BuiltLevel): void {
    const shown = this.back;
    this.back = this.front;
    this.front = shown;
    shown.mesh.geometry.instanceCount = level.count;
    shown.mesh.visible = true;
    this.back.mesh.visible = false;
    this.pending = null;
    this.shown = true;
    this.originX = level.originX;
    this.originZ = level.originZ;
    this.count = level.count;
  }

  private create(): Buffer {
    const mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), this.material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.raycast = noRaycast;
    // After the detailed terrain, so hidden parts fail the depth test before they are shaded.
    mesh.renderOrder = 1;
    this.group.add(mesh);
    return { mesh, attributes: [], capacity: 0 };
  }

  private allocate(buffer: Buffer, capacity: number): void {
    buffer.mesh.geometry.dispose();
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(CORNERS, 3));
    geometry.setIndex(INDEX);
    const cells = new THREE.InstancedBufferAttribute(new Int16Array(capacity * STRIDE), STRIDE);
    const tints = new THREE.InstancedBufferAttribute(new Uint8Array(capacity * STRIDE), STRIDE);
    const shades = new THREE.InstancedBufferAttribute(new Uint8Array(capacity * STRIDE), STRIDE);
    geometry.setAttribute('aCell', cells);
    geometry.setAttribute('aTint', tints);
    geometry.setAttribute('aShade', shades);
    buffer.attributes = [cells, tints, shades];
    for (const a of buffer.attributes) a.setUsage(THREE.DynamicDrawUsage);
    geometry.instanceCount = 0;
    buffer.mesh.geometry = geometry;
    buffer.capacity = capacity;
  }
}
