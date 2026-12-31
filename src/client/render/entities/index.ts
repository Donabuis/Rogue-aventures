/**
 * Entity rendering: turns `entity.visual` into animated voxel characters.
 *
 * Models are built in code from small coloured boxes (see voxel.ts and the models-*.ts files) and
 * merged into one geometry per look, cached and shared. Each animated entity is one skinned mesh
 * (one draw call, one more per shadow pass) whose bone matrices come from the procedural animators
 * in anim.ts; what it holds adds one plain mesh each. Materials are shared (materials.ts), rank
 * auras and contact shadows are instanced over all entities (aura.ts).
 *
 * Visual fields read: model, scale, colors, locomotion, action {name, t, duration}, flash, hidden,
 * opacity, heldMain, heldOff, attachment. Also read: kind, def, name, pos/prevPos, yaw/prevYaw,
 * vel (projectiles), body (height, onGround, inWater, mode, gravityScale), vitals.hp, stats.maxHp,
 * player.appearance / classKey / level, inventory.equipment (worn armour, trinkets, rarity of what is
 * held), npc.role / npcId, creature.level / rank / ownerId / petName, combat.targetId / ai.targetId
 * (where to look), drop.stack, projectile.dtype.
 */
import * as THREE from 'three';
import { TICK_DT } from '../../../core/constants';
import type { Entity } from '../../../core/entity';
import { angleDiff, yawFromDir } from '../../../core/math';
import { hash32 } from '../../../core/rng';
import { RARITIES, RARITY_COLORS } from '../../../sim/items/types';
import { getStat } from '../../../sim/stats/stats';
import type { World } from '../../../sim/world/world';
import type { RenderContext, RenderLayer } from '../core';
import { entityRenderPos, entityRenderYaw } from '../core';
import { type MotionHints, POSE_STRIDE, PoseController, resolveRoles, virtualSlot } from './anim';
import { AuraField } from './aura';
import { findModel } from './catalog';
import { equipmentStamp, mixColor } from './equipment';
import { EntityMaterials, RANK_COLORS } from './materials';
import { CARRY_ANGLE, itemHold } from './models-items';
import { HEALTH_STEPS, type Nameplate, NameplatePool, type PlateTone, threatBucket } from './nameplate';
import { resolveEntityModel, resolveItemModel } from './resolve';
import { type AnchorDef, type ModelDef, type PartDef, type Rig, buildModelGeometry, buildRig, paletteKey, resolvePalette } from './voxel';

export { CREATURE_MODEL_KEYS, MODEL_KEYS, findModel, modelInfo, registerModel } from './catalog';
export type { ModelGroup, ModelInfo } from './catalog';
export { HAIR_STYLE_COUNT, HUMANOID_OUTFITS, BUILD_COUNT } from './models-humanoid';
export { ACTION_NAMES } from './anim';

const NAMEPLATE_RANGE = 24;
const NAMEPLATE_KEEP = 27;
const SHADOW_PROBE = 12;
/** Geometry nobody uses is kept around up to this many looks, so common creatures do not rebuild. */
const IDLE_GEOMETRY_LIMIT = 64;
/** Beyond this many blocks entities stop casting real shadows. */
const SHADOW_CAST_RANGE = 72;
/** Distances (blocks) from which poses are refreshed every second and every third frame. */
const POSE_LOD: Record<'low' | 'medium' | 'high', readonly [number, number]> = { low: [14, 30], medium: [24, 48], high: [36, 70] };
/** How strongly a blob shadow darkens the ground: alone, and as contact shadow under a real one. */
const BLOB_STRENGTH = 0.42;
const CONTACT_STRENGTH = 0.24;
const CONTACT_SIZE = 0.72;

const RANKS: Record<string, number> = { normal: 0, elite: 1, champion: 2, boss: 3 };
/** Extra self-illumination of ranked creatures by colour slot. */
const RANK_GLOW: ReadonlyArray<Record<string, number>> = [
  {}, { eyes: 1.2, white: 1.2 }, { eyes: 1.5, white: 1.5, accent: 0.3, crystal: 0.6, core: 0.6 }, { eyes: 1.8, white: 1.8, accent: 0.45, crystal: 0.8, core: 0.9 },
];
/** How far the markings of champions and bosses take on the colour of their rank. */
const RANK_TINT = [0, 0, 0.35, 0.42];

interface ModelGeometry {
  key: string;
  geometry: THREE.BufferGeometry;
  refs: number;
}

/** One shared geometry per model, colour set and rank. A hundred hounds use one set of buffers. */
class GeometryCache {
  private readonly map = new Map<string, ModelGeometry>();
  private readonly idle: ModelGeometry[] = [];

  acquire(def: ModelDef, colors: Record<string, number> | null, rank = 0): ModelGeometry {
    const key = rank ? `${paletteKey(def, colors)}*${rank}` : paletteKey(def, colors);
    let g = this.map.get(key);
    if (!g) {
      g = { key, refs: 0, geometry: this.build(def, colors, rank) };
      this.map.set(key, g);
    } else if (g.refs === 0) {
      const at = this.idle.indexOf(g);
      if (at >= 0) this.idle.splice(at, 1);
    }
    g.refs++;
    return g;
  }

  release(g: ModelGeometry): void {
    if (--g.refs > 0) return;
    this.idle.push(g);
    while (this.idle.length > IDLE_GEOMETRY_LIMIT) this.destroy(this.idle.shift() as ModelGeometry);
  }

  private build(def: ModelDef, colors: Record<string, number> | null, rank: number): THREE.BufferGeometry {
    let palette = resolvePalette(def, colors);
    const tint = RANK_TINT[rank] as number;
    if (tint > 0 && palette.accent !== undefined) palette = { ...palette, accent: mixColor(palette.accent, RANK_COLORS[rank] as number, tint) };
    const single = def.parts.length === 1;
    const data = buildModelGeometry(def, palette, { pivotRelative: single, ...(rank ? { glowSlots: RANK_GLOW[rank] } : {}) });
    const n = data.parts.length;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geo.setAttribute('cell', new THREE.BufferAttribute(data.cells, 4));
    geo.setAttribute('glow', new THREE.BufferAttribute(data.glow, 1));
    if (!single) {
      const bones = new Uint8Array(n * 4);
      const weights = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) {
        bones[i * 4] = data.parts[i] as number;
        weights[i * 4] = 255;
      }
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4, true));
    }
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
    geo.computeBoundingSphere();
    return geo;
  }

  private destroy(g: ModelGeometry): void {
    g.geometry.dispose();
    this.map.delete(g.key);
  }

  dispose(): void {
    for (const g of this.map.values()) g.geometry.dispose();
    this.map.clear();
    this.idle.length = 0;
  }
}

const REST_BONE = new THREE.Bone();
const IDENTITY = new THREE.Matrix4();

/** A skeleton whose matrices are written directly by the pose code instead of being collected from bone objects. */
class PoseSkeleton extends THREE.Skeleton {
  dirty = true;

  constructor(parts: number) {
    super(new Array<THREE.Bone>(parts).fill(REST_BONE), new Array<THREE.Matrix4>(parts).fill(IDENTITY));
  }

  override update(): void {
    if (!this.dirty || !this.boneTexture) return;
    this.boneTexture.needsUpdate = true;
    this.dirty = false;
  }
}

interface RigInfo {
  rig: Rig;
  roles: Int16Array;
}

interface Attached {
  mesh: THREE.Mesh;
  geo: ModelGeometry;
  /** Part it hangs on (-1 for the model root) and its place there, relative to the part's pivot, in blocks. */
  part: number;
  offset: THREE.Vector3;
  rotation: THREE.Euler;
  /** Pose slot that says how far the item is raised to its carry angle, or -1. */
  wrist: number;
  carry: number;
}

type ViewMode = 'animated' | 'drop' | 'projectile' | 'static';

/** Everything the layer keeps for one entity. */
class View {
  readonly group = new THREE.Group();
  readonly seed: number;
  mode: ViewMode = 'static';
  def: ModelDef | null = null;
  rig: Rig | null = null;
  geo: ModelGeometry | null = null;
  mesh: THREE.Mesh | null = null;
  skeleton: PoseSkeleton | null = null;
  controller: PoseController | null = null;
  /** What the current model was resolved from, to notice changes cheaply. */
  modelKey: string | null = null;
  colorsRef: Record<string, number> | null | undefined = undefined;
  lookSig = 0;
  gearSig = 0;
  lookKey = '';
  rank = 0;
  heldMainKey: string | null = null;
  heldOffKey: string | null = null;
  attachmentKey: string | null = null;
  heldMain: Attached | null = null;
  heldOff: Attached | null = null;
  attachment: Attached | null = null;
  material = -1;
  casts = false;
  receives = false;
  stamp = 0;
  /** Seconds since the pose was last refreshed: distant entities skip frames. */
  waited = 0;
  plate: Nameplate | null = null;
  glow: THREE.Sprite | null = null;

  constructor(readonly id: number) {
    this.seed = hash32(id * 2654435761) / 4294967296;
    this.group.matrixAutoUpdate = false;
  }
}

function makeGlowTexture(): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - (n - 1) / 2, y - (n - 1) / 2) / (n / 2);
      const a = Math.max(0, 1 - d);
      const o = (y * n + x) * 4;
      data[o] = 255;
      data[o + 1] = 255;
      data[o + 2] = 255;
      data[o + 3] = Math.round(a * a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** A unit disc that fades to transparent at the rim: the blob shadow, drawn instanced. */
function makeShadowGeometry(): THREE.BufferGeometry {
  const segments = 16;
  const positions = new Float32Array((segments + 1) * 3);
  const colors = new Float32Array((segments + 1) * 4);
  const indices: number[] = [];
  colors[3] = 1;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    positions[(i + 1) * 3] = Math.cos(a);
    positions[(i + 1) * 3 + 2] = Math.sin(a);
    indices.push(0, 1 + ((i + 1) % segments), 1 + i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

const ROOT_PIVOT: readonly number[] = [0, 0, 0];

export function createEntityLayer(ctx: RenderContext): RenderLayer {
  const root = new THREE.Group();
  root.name = 'entities';
  ctx.scene.add(root);
  const plateRoot = new THREE.Group();
  plateRoot.name = 'nameplates';
  ctx.scene.add(plateRoot);

  const geometries = new GeometryCache();
  const materials = new EntityMaterials();
  const plates = new NameplatePool(plateRoot);
  const rigs = new WeakMap<ModelDef, RigInfo>();
  const views = new Map<number, View>();
  const viewList: View[] = [];

  const glowTexture = makeGlowTexture();
  const shadowGeometry = makeShadowGeometry();
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x000000, vertexColors: true, transparent: true, opacity: BLOB_STRENGTH, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  let shadowCapacity = 128;
  let shadows = makeShadowMesh(shadowCapacity);
  let shadowCount = 0;
  const auras = new AuraField(root);

  const pos = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const projView = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  let frame = 0;
  /** Real shadows are being drawn this frame. */
  let realShadows = false;

  const partWorld: THREE.Matrix4[] = [];
  const local = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const offset = new THREE.Vector3();
  const size3 = new THREE.Vector3();
  const lookDir = new THREE.Vector3();
  const hints: MotionHints = { forward: 0, side: 0, lookYaw: 0, lookPitch: 0 };
  const lootColors = new Map<string, THREE.Color>();
  const haloColor = new THREE.Color();

  function makeShadowMesh(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(shadowGeometry, shadowMaterial, capacity);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = 1;
    root.add(mesh);
    return mesh;
  }

  function rigOf(def: ModelDef): RigInfo {
    let info = rigs.get(def);
    if (!info) {
      const rig = buildRig(def);
      info = { rig, roles: resolveRoles(def.archetype, rig) };
      rigs.set(def, info);
    }
    return info;
  }

  function detach(view: View, slot: 'heldMain' | 'heldOff' | 'attachment'): void {
    const a = view[slot];
    if (!a) return;
    a.mesh.removeFromParent();
    geometries.release(a.geo);
    view[slot] = null;
  }

  function makeMesh(view: View, geo: ModelGeometry): THREE.Mesh {
    const mesh = new THREE.Mesh(geo.geometry, materials.get(Math.max(0, view.material)));
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = view.casts;
    mesh.receiveShadow = view.receives;
    return mesh;
  }

  /** Hang a single-part model on one of the view's anchors. */
  function attach(view: View, def: ModelDef, colors: Record<string, number> | null, anchorName: string, carry = 0): Attached | null {
    const host = view.def;
    if (!host || !view.rig) return null;
    const anchor: AnchorDef | undefined = host.anchors[anchorName];
    if (!anchor) return null;
    const geo = geometries.acquire(def, colors);
    const mesh = makeMesh(view, geo);
    view.group.add(mesh);
    const part = anchor.part === null ? -1 : view.rig.names.indexOf(anchor.part);
    const pivot = part < 0 ? ROOT_PIVOT : (host.parts[part] as PartDef).pivot;
    // Items are authored in blocks at their own voxel size; the host's scale applies on top.
    const v = host.voxel;
    return {
      mesh, geo, part, carry,
      offset: new THREE.Vector3((anchor.pos[0] - (pivot[0] as number)) * v, (anchor.pos[1] - (pivot[1] as number)) * v, (anchor.pos[2] - (pivot[2] as number)) * v),
      rotation: new THREE.Euler(anchor.rot[0], anchor.rot[1], anchor.rot[2]),
      wrist: carry > 0 ? virtualSlot(host.archetype, `@${anchorName}`, host.parts.length) : -1,
    };
  }

  function clearModel(view: View): void {
    detach(view, 'heldMain');
    detach(view, 'heldOff');
    detach(view, 'attachment');
    view.heldMainKey = null;
    view.heldOffKey = null;
    view.attachmentKey = null;
    view.mesh?.removeFromParent();
    view.mesh = null;
    view.skeleton?.dispose();
    view.skeleton = null;
    if (view.geo) geometries.release(view.geo);
    view.geo = null;
    view.def = null;
    view.rig = null;
    view.controller = null;
    view.material = -1;
  }

  function buildModel(view: View, e: Entity): void {
    clearModel(view);
    const resolved = resolveEntityModel(e);
    const def = resolved.def;
    const { rig, roles } = rigOf(def);
    const geo = geometries.acquire(def, resolved.colors, view.rank);
    view.def = def;
    view.rig = rig;
    view.geo = geo;
    view.material = EntityMaterials.index(view.rank, 1, 0);
    view.mode = e.kind === 'drop' ? 'drop' : e.kind === 'projectile' ? 'projectile' : def.archetype === 'static' ? 'static' : 'animated';
    if (def.parts.length === 1) view.mesh = makeMesh(view, geo);
    else {
      const mesh = new THREE.SkinnedMesh(geo.geometry, materials.get(view.material));
      const skeleton = new PoseSkeleton(def.parts.length);
      // Detached and bound at the identity: bone matrices take rest vertices straight to posed model space.
      mesh.bindMode = THREE.DetachedBindMode;
      mesh.bind(skeleton, IDENTITY);
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = view.casts;
      mesh.receiveShadow = view.receives;
      // Generous enough for every pose, so culling (for the camera and for each shadow map) never recomputes it.
      const rest = geo.geometry.boundingSphere as THREE.Sphere;
      mesh.boundingSphere = new THREE.Sphere(rest.center.clone(), rest.radius * 1.45 + 0.4);
      view.mesh = mesh;
      view.skeleton = skeleton;
    }
    view.group.add(view.mesh);
    view.waited = Infinity;
    view.controller = view.mode === 'animated' ? new PoseController(def.archetype, roles, def.parts.length, def.anim, view.seed) : null;
  }

  /** A number that changes whenever something the model was resolved from changes. */
  function lookSignature(e: Entity): number {
    const a = e.player?.appearance;
    if (!a) return 0;
    return a.skin * 31 + a.hair * 17 + a.primary * 13 + a.secondary * 7 + a.hairStyle * 1009 + a.build * 9973;
  }

  function syncModel(view: View, e: Entity): void {
    const v = e.visual;
    const modelKey = v ? v.model : '';
    const colorsRef = v ? v.colors ?? null : null;
    const sig = lookSignature(e);
    const gearSig = e.inventory ? equipmentStamp(e.inventory.equipment) : 0;
    const rank = e.creature && e.creature.ownerId === null ? RANKS[e.creature.rank] ?? 0 : 0;
    const lookKey = e.player ? e.player.classKey : e.npc ? e.npc.role : e.drop ? e.drop.stack.key : '';
    if (view.def && modelKey === view.modelKey && colorsRef === view.colorsRef && sig === view.lookSig && gearSig === view.gearSig && rank === view.rank && lookKey === view.lookKey) return;
    view.modelKey = modelKey;
    view.colorsRef = colorsRef;
    view.lookSig = sig;
    view.gearSig = gearSig;
    view.rank = rank;
    view.lookKey = lookKey;
    buildModel(view, e);
  }

  function syncHeld(view: View, e: Entity): void {
    const v = e.visual;
    const main = v ? v.heldMain : null;
    const off = v ? v.heldOff : null;
    const extra = v ? v.attachment : null;
    if (main !== view.heldMainKey || off !== view.heldOffKey) {
      detach(view, 'heldMain');
      detach(view, 'heldOff');
      view.heldMainKey = main;
      view.heldOffKey = off;
      let leftFree = true;
      const worn = e.inventory?.equipment;
      if (main) {
        const item = resolveItemModel(main, worn?.mainhand?.key === main ? worn.mainhand.gear : undefined);
        const hold = itemHold(item.def.key);
        leftFree = hold !== 'bow' && hold !== 'shield';
        view.heldMain = attach(view, item.def, item.colors, hold === 'bow' ? 'handL' : hold === 'shield' ? 'shieldL' : 'handR', CARRY_ANGLE[hold]);
      }
      // A bow or a main-hand shield already occupies the left arm.
      if (off && leftFree) {
        const item = resolveItemModel(off, worn?.offhand?.key === off ? worn.offhand.gear : undefined);
        const hold = itemHold(item.def.key);
        view.heldOff = attach(view, item.def, item.colors, hold === 'shield' ? 'shieldL' : 'handL', CARRY_ANGLE[hold]);
      }
    }
    if (extra !== view.attachmentKey) {
      detach(view, 'attachment');
      view.attachmentKey = extra;
      const def = extra ? findModel(`attach:${extra}`) : undefined;
      if (def) view.attachment = attach(view, def, null, 'above');
    }
  }

  function syncMaterial(view: View, opacity: number, flash: number, near: boolean): void {
    const casts = realShadows && near && opacity >= 0.5 && !(view.def as ModelDef).unlit;
    const index = EntityMaterials.index(view.rank, opacity, flash);
    if (index === view.material && casts === view.casts && realShadows === view.receives) return;
    view.material = index;
    view.casts = casts;
    view.receives = realShadows;
    const material = materials.get(index);
    // What a ranked creature holds keeps an ordinary rim.
    const heldMaterial = view.rank ? materials.get(EntityMaterials.index(0, opacity, flash)) : material;
    dress(view.mesh, material, view);
    dress(view.heldMain?.mesh, heldMaterial, view);
    dress(view.heldOff?.mesh, heldMaterial, view);
    dress(view.attachment?.mesh, heldMaterial, view);
  }

  function dress(mesh: THREE.Mesh | null | undefined, material: THREE.Material, view: View): void {
    if (!mesh) return;
    mesh.material = material;
    mesh.castShadow = view.casts;
    mesh.receiveShadow = view.receives;
  }

  /** Place the whole model: root offset, rotation and stretch from the pose. */
  function applyRoot(view: View, scale: number, p: Float32Array, x: number, y: number, z: number, yaw: number): void {
    const unit = (view.def as ModelDef).voxel * scale;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const ox = (p[3] as number) * unit;
    const oz = (p[5] as number) * unit;
    const g = view.group;
    g.position.set(x + ox * cos + oz * sin, y + (p[4] as number) * unit, z - ox * sin + oz * cos);
    g.rotation.set(p[0] as number, yaw + (p[1] as number), p[2] as number, 'YXZ');
    g.scale.set(scale * (p[6] as number), scale * (p[7] as number), scale * (p[8] as number));
    g.updateMatrix();
  }

  /** Bone matrices from the pose, and the held items along with the hands that carry them. */
  function applyParts(view: View, p: Float32Array): void {
    const def = view.def as ModelDef;
    const rig = view.rig as Rig;
    const skeleton = view.skeleton;
    const voxel = def.voxel;
    const n = def.parts.length;
    while (partWorld.length < n) partWorld.push(new THREE.Matrix4());
    for (let i = 0; i < n; i++) {
      const o = (i + 1) * POSE_STRIDE;
      const part = def.parts[i] as PartDef;
      offset.set(
        ((rig.rest[i * 3] as number) + (p[o + 3] as number)) * voxel,
        ((rig.rest[i * 3 + 1] as number) + (p[o + 4] as number)) * voxel,
        ((rig.rest[i * 3 + 2] as number) + (p[o + 5] as number)) * voxel,
      );
      quat.setFromEuler(euler.set(p[o] as number, p[o + 1] as number, p[o + 2] as number, part.order));
      size3.set(p[o + 6] as number, p[o + 7] as number, p[o + 8] as number);
      const world = partWorld[i] as THREE.Matrix4;
      const parent = rig.parents[i] as number;
      if (parent < 0) world.compose(offset, quat, size3);
      else world.multiplyMatrices(partWorld[parent] as THREE.Matrix4, local.compose(offset, quat, size3));
      if (!skeleton) continue;
      const w = world.elements;
      const b = skeleton.boneMatrices as Float32Array;
      const at = i * 16;
      const px = part.pivot[0] * voxel;
      const py = part.pivot[1] * voxel;
      const pz = part.pivot[2] * voxel;
      for (let k = 0; k < 12; k++) b[at + k] = w[k] as number;
      b[at + 12] = (w[12] as number) - (w[0] as number) * px - (w[4] as number) * py - (w[8] as number) * pz;
      b[at + 13] = (w[13] as number) - (w[1] as number) * px - (w[5] as number) * py - (w[9] as number) * pz;
      b[at + 14] = (w[14] as number) - (w[2] as number) * px - (w[6] as number) * py - (w[10] as number) * pz;
      b[at + 15] = 1;
    }
    if (skeleton) skeleton.dirty = true;
    placeAttached(view.heldMain, p);
    placeAttached(view.heldOff, p);
    placeAttached(view.attachment, p);
  }

  function placeAttached(held: Attached | null, p: Float32Array): void {
    if (!held) return;
    euler.copy(held.rotation);
    if (held.wrist >= 0) euler.x += held.carry * (p[held.wrist * POSE_STRIDE] as number);
    local.compose(held.offset, quat.setFromEuler(euler), size3.set(1, 1, 1));
    if (held.part < 0) held.mesh.matrix.copy(local);
    else held.mesh.matrix.multiplyMatrices(partWorld[held.part] as THREE.Matrix4, local);
    held.mesh.matrixWorldNeedsUpdate = true;
  }

  /** Fill the motion hints: how it moves relative to its facing, and what it looks at. */
  function readHints(e: Entity, x: number, y: number, z: number, yaw: number, top: number): void {
    const vx = (e.pos.x - e.prevPos.x) / TICK_DT;
    const vz = (e.pos.z - e.prevPos.z) / TICK_DT;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    hints.forward = -sin * vx - cos * vz;
    hints.side = cos * vx - sin * vz;
    hints.lookYaw = 0;
    hints.lookPitch = 0;
    const game = ctx.game;
    if (!game) return;
    const targetId = e.combat?.targetId ?? e.ai?.targetId ?? null;
    let target = targetId !== null ? game.entities.get(targetId) : null;
    if (!target && e === game.player) {
      ctx.camera.getWorldDirection(lookDir);
      const d = angleDiff(yaw, yawFromDir(lookDir.x, lookDir.z));
      // When the camera comes round to the front the character looks ahead again rather than over its shoulder.
      const ease = Math.max(0, Math.min(1, (2.3 - Math.abs(d)) / 0.6));
      hints.lookYaw = d * ease;
      hints.lookPitch = (Math.asin(Math.max(-1, Math.min(1, lookDir.y))) + 0.2) * ease;
      return;
    }
    // Townsfolk and passing creatures notice a player who comes close.
    if (!target && ctx.hasPlayer && e.kind !== 'player') {
      const reach = e.kind === 'npc' ? 6 : 5;
      const dx = ctx.playerPos.x - x;
      const dz = ctx.playerPos.z - z;
      if (dx * dx + dz * dz < reach * reach) target = game.player;
    }
    if (!target || target === e) return;
    const dx = target.pos.x - x;
    const dz = target.pos.z - z;
    const flat = Math.hypot(dx, dz);
    if (flat < 0.3) return;
    const d = angleDiff(yaw, yawFromDir(dx, dz));
    if (Math.abs(d) > 1.9) return;
    hints.lookYaw = d;
    hints.lookPitch = Math.atan2(target.pos.y + (target.body?.height ?? 1.6) * 0.85 - (y + top * 0.85), flat);
  }

  function placeStatic(view: View, x: number, y: number, z: number, rx: number, ry: number, rz: number, s: number): void {
    const g = view.group;
    g.position.set(x, y, z);
    g.rotation.set(rx, ry, rz, 'YXZ');
    g.scale.setScalar(s);
    g.updateMatrix();
  }

  /** Height of the ground under an airborne body, or NaN when there is none within reach. */
  function groundBelow(world: World, x: number, y: number, z: number): number {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    let by = Math.floor(y + 0.05);
    for (let i = 0; i <= SHADOW_PROBE; i++, by--) if (world.isSolid(bx, by, bz)) return by + 1;
    return NaN;
  }

  function pushShadow(x: number, groundY: number, z: number, yaw: number, halfWidth: number, halfLength: number): void {
    if (shadowCount >= shadowCapacity) {
      const old = shadows;
      shadowCapacity *= 2;
      shadows = makeShadowMesh(shadowCapacity);
      (shadows.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
      root.remove(old);
      old.dispose();
    }
    const m = shadows.instanceMatrix.array as Float32Array;
    const o = shadowCount * 16;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    m[o] = cos * halfWidth;
    m[o + 1] = 0;
    m[o + 2] = -sin * halfWidth;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = 1;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = sin * halfLength;
    m[o + 9] = 0;
    m[o + 10] = cos * halfLength;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = groundY + 0.03;
    m[o + 14] = z;
    m[o + 15] = 1;
    shadowCount++;
  }

  function releasePlate(view: View): void {
    if (!view.plate) return;
    plates.release(view.plate);
    view.plate = null;
  }

  function updatePlate(view: View, e: Entity, x: number, y: number, z: number, top: number): void {
    const local = ctx.game ? ctx.game.player : null;
    const wants = (e.kind === 'creature' || e.kind === 'npc' || (e.kind === 'player' && e !== local)) && ctx.hasPlayer;
    const alive = !e.vitals || e.vitals.hp > 0;
    const visible = !e.visual || e.visual.opacity >= 0.5;
    if (!wants || !alive || !visible) return releasePlate(view);
    const dx = x - ctx.playerPos.x;
    const dy = y - ctx.playerPos.y;
    const dz = z - ctx.playerPos.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist > (view.plate ? NAMEPLATE_KEEP : NAMEPLATE_RANGE)) return releasePlate(view);
    const plate = (view.plate ??= plates.acquire());
    const c = e.creature;
    const tame = !!c && c.ownerId !== null;
    const tone: PlateTone = tame ? 'pet' : e.kind === 'creature' ? 'hostile' : 'friendly';
    let hp = -1;
    if (e.vitals) {
      const max = getStat(e, 'maxHp');
      if (max > 0 && e.vitals.hp < max) hp = Math.max(1, Math.round((e.vitals.hp / max) * HEALTH_STEPS));
    }
    const playerLevel = local && local.player ? local.player.level : 1;
    const level = c ? c.level : e.player ? e.player.level : -1;
    plate.set((c && tame && c.petName) || e.name, level, c ? c.rank : '', c && !tame ? threatBucket(c.level - playerLevel) : 1, hp, tone);
    plate.place(x, y + top + (view.rank === 3 ? 0.95 : 0.42), z, Math.min(2.2, Math.max(1, dist / 9)));
  }

  function destroyView(view: View): void {
    clearModel(view);
    releasePlate(view);
    if (view.glow) {
      view.glow.material.dispose();
      view.glow = null;
    }
    root.remove(view.group);
    views.delete(view.id);
  }

  function clearViews(): void {
    for (let i = viewList.length - 1; i >= 0; i--) destroyView(viewList[i] as View);
    viewList.length = 0;
    shadows.count = 0;
  }

  /** The soft light around rolled gear on the ground and magic in flight. */
  function setHalo(view: View, color: string | number | null, height: number, size: number, opacity: number): void {
    if (color === null) {
      if (view.glow) view.glow.visible = false;
      return;
    }
    if (!view.glow) {
      const material = new THREE.SpriteMaterial({ map: glowTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      view.glow = new THREE.Sprite(material);
      view.group.add(view.glow);
    }
    const glow = view.glow;
    glow.visible = true;
    glow.material.color.copy(haloColor.set(color));
    glow.material.opacity = opacity;
    glow.position.set(0, height, 0);
    glow.scale.setScalar(size);
  }

  function lootColor(rarity: keyof typeof RARITY_COLORS): THREE.Color {
    let c = lootColors.get(rarity);
    if (!c) lootColors.set(rarity, (c = new THREE.Color(RARITY_COLORS[rarity])));
    return c;
  }

  return {
    name: 'entities',

    update(dt: number): void {
      const game = ctx.game;
      frame++;
      shadowCount = 0;
      auras.begin();
      if (game) {
        const env = ctx.env;
        const quality = ctx.client.settings.quality;
        realShadows = ctx.client.settings.shadows && quality !== 'low' && ctx.renderer.shadowMap.enabled;
        shadowMaterial.opacity = realShadows ? CONTACT_STRENGTH : BLOB_STRENGTH;
        const blobSize = realShadows ? CONTACT_SIZE : 1;
        const [lodNear, lodFar] = POSE_LOD[quality];
        materials.update(env.skyColor, env.ambientIntensity);
        const camera = ctx.camera;
        camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        const cull = env.fogFar + 8;
        const cullSq = cull * cull;
        const world = game.world;
        const all = game.entities.all();
        for (let n = 0; n < all.length; n++) {
          const e = all[n] as Entity;
          const v = e.visual;
          if (e.removed || (!v && e.kind !== 'drop' && e.kind !== 'projectile')) continue;
          let view = views.get(e.id);
          if (!view) {
            view = new View(e.id);
            views.set(e.id, view);
            viewList.push(view);
            root.add(view.group);
          }
          view.stamp = frame;
          const opacity = v ? v.opacity : 1;
          entityRenderPos(e, ctx.alpha, pos);
          const x = pos.x;
          const y = pos.y;
          const z = pos.z;
          const eyeSq = camera.position.distanceToSquared(pos);
          let shown = !(v && v.hidden) && opacity > 0.02 && eyeSq < cullSq;
          if (shown) {
            syncModel(view, e);
            const size = (view.def as ModelDef).size;
            const s = v ? v.scale : 1;
            sphere.center.set(x, y + size.height * s * 0.5, z);
            // With real shadows, something just outside the frame may still throw its shadow into it.
            sphere.radius = (Math.max(size.width, size.length) * 0.75 + size.height * 0.6 + 1) * s + (realShadows ? 3 : 0);
            shown = frustum.intersectsSphere(sphere);
          }
          view.group.visible = shown;
          if (!shown) {
            releasePlate(view);
            continue;
          }
          const def = view.def as ModelDef;
          const scale = v ? v.scale : 1;
          syncMaterial(view, opacity, v ? v.flash : 0, eyeSq < SHADOW_CAST_RANGE * SHADOW_CAST_RANGE);
          const time = ctx.time;
          if (view.mode === 'animated') {
            syncHeld(view, e);
            const yaw = entityRenderYaw(e, ctx.alpha);
            const body = e.body;
            const speed = Math.hypot(e.pos.x - e.prevPos.x, e.pos.z - e.prevPos.z) / TICK_DT;
            const vy = (e.pos.y - e.prevPos.y) / TICK_DT;
            const act = v ? v.action : null;
            const airborne = !!body && !body.onGround && (body.mode === 'fly' || body.gravityScale === 0);
            const controller = view.controller as PoseController;
            const every = eyeSq < lodNear * lodNear ? 1 : eyeSq < lodFar * lodFar ? 2 : 3;
            view.waited += dt;
            if (every === 1 || view.waited > 0.5 || (frame + view.id) % every === 0) {
              readHints(e, x, y, z, yaw, def.size.height * scale);
              controller.update(
                Math.min(view.waited, 0.25), time, v ? v.locomotion : 'idle', act ? act.name : null, act ? act.t : 0, act ? act.duration : 0,
                speed, vy, angleDiff(e.prevYaw, e.yaw) / TICK_DT, airborne, hints,
              );
              applyParts(view, controller.pose);
              view.waited = 0;
            }
            applyRoot(view, scale, controller.pose, x, y, z, yaw);
            const top = Math.max(body ? body.height : 0, (def.size.height + def.anim.hover * def.voxel) * scale);
            updatePlate(view, e, x, y, z, top);
            const wet = !!body && body.inWater && !body.onGround;
            const ground = wet ? NaN : !body || body.onGround ? y : groundBelow(world, x, y, z);
            if (view.rank && v && v.locomotion !== 'dead') {
              const radius = Math.max(def.size.width * 0.5, def.size.length * 0.42) * scale;
              auras.rank(view.rank, x, y, z, ground, Math.min(radius, 3), top, time, view.seed, opacity);
            }
            if (opacity > 0.3) {
              if (ground === ground) {
                const fade = 1 - Math.min(1, Math.max(0, y - ground) / SHADOW_PROBE) * 0.6;
                const hw = Math.min(3, Math.max(0.22, def.size.width * 0.5 * scale)) * fade;
                const hl = Math.min(3, Math.max(0.22, def.size.length * 0.5 * scale)) * fade;
                pushShadow(x, ground, z, yaw, Math.max(hw, hl * 0.4) * blobSize, Math.max(hl, hw * 0.5) * blobSize);
              }
            }
          } else if (view.mode === 'drop') {
            const t = time + view.seed * 10;
            placeStatic(view, x, y + 0.32 + Math.sin(t * 2.2) * 0.07, z, 0, t * 1.6, 0.3, 0.85 * scale);
            pushShadow(x, y, z, 0, 0.26 * blobSize, 0.26 * blobSize);
            const gear = e.drop ? e.drop.stack.gear : undefined;
            if (gear) {
              setHalo(view, RARITY_COLORS[gear.rarity] ?? '#ffffff', 0.1, 1.5 + Math.sin(time * 2.1 + view.seed * 6) * 0.12, 0.45 + Math.sin(time * 3 + view.seed * 6) * 0.12);
              const order = RARITIES.indexOf(gear.rarity);
              if (order > 0) auras.loot(lootColor(gear.rarity), 1 + order, x, y, z, time, view.seed);
            } else setHalo(view, null, 0, 0, 0);
          } else if (view.mode === 'projectile') {
            const flat = Math.hypot(e.vel.x, e.vel.z);
            const moving = flat > 1e-3 || Math.abs(e.vel.y) > 1e-3;
            const yaw = flat > 1e-3 ? yawFromDir(e.vel.x, e.vel.z) : entityRenderYaw(e, ctx.alpha);
            const pitch = moving ? Math.atan2(e.vel.y, flat) : e.pitch;
            placeStatic(view, x, y, z, pitch, yaw, def.unlit ? (time * 9 + view.seed * 6) % (Math.PI * 2) : 0, scale);
            if (def.unlit) setHalo(view, v?.colors?.main ?? (def.slots.main as number), 0, 1.15 + Math.sin(time * 19 + view.seed * 9) * 0.1, 0.6);
          } else {
            placeStatic(view, x, y, z, 0, entityRenderYaw(e, ctx.alpha), 0, scale);
            updatePlate(view, e, x, y, z, Math.max(e.body ? e.body.height : 0, def.size.height * scale));
          }
        }
      }
      for (let i = viewList.length - 1; i >= 0; i--) {
        const view = viewList[i] as View;
        if (view.stamp === frame) continue;
        destroyView(view);
        viewList[i] = viewList[viewList.length - 1] as View;
        viewList.pop();
      }
      shadows.count = shadowCount;
      shadows.instanceMatrix.needsUpdate = true;
      auras.flush();
    },

    onGameEnd(): void {
      clearViews();
    },

    dispose(): void {
      clearViews();
      plates.dispose();
      geometries.dispose();
      materials.dispose();
      auras.dispose();
      shadows.dispose();
      shadowGeometry.dispose();
      shadowMaterial.dispose();
      glowTexture.dispose();
      ctx.scene.remove(root);
      ctx.scene.remove(plateRoot);
    },
  };
}
