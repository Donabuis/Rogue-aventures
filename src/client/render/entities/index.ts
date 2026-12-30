/**
 * Entity rendering: turns `entity.visual` into animated voxel characters.
 *
 * Models are built in code from small coloured boxes (see voxel.ts and the models-*.ts files),
 * merged into one geometry per body part and cached per model + colour set. Each visible entity
 * owns a small hierarchy of meshes that share those buffers and a handful of pooled materials;
 * its pose comes from the procedural animators in anim.ts.
 *
 * Visual fields read: model, scale, colors, locomotion, action {name, t, duration}, flash, hidden,
 * opacity, heldMain, heldOff, attachment. Also read: kind, def, name, pos/prevPos, yaw/prevYaw,
 * vel (projectiles), body (height, onGround, inWater, mode, gravityScale), vitals.hp, stats.maxHp,
 * player.appearance / classKey / level, npc.role / npcId, creature.level / rank / ownerId / petName,
 * drop.stack, projectile.dtype.
 */
import * as THREE from 'three';
import { TICK_DT } from '../../../core/constants';
import type { Entity } from '../../../core/entity';
import { angleDiff, yawFromDir } from '../../../core/math';
import { hash32 } from '../../../core/rng';
import { RARITY_COLORS } from '../../../sim/items/types';
import { getStat } from '../../../sim/stats/stats';
import type { World } from '../../../sim/world/world';
import type { RenderContext, RenderLayer } from '../core';
import { entityRenderPos, entityRenderYaw } from '../core';
import { POSE_STRIDE, PoseController, resolveRoles, virtualSlot } from './anim';
import { findModel } from './catalog';
import { CARRY_ANGLE, itemHold } from './models-items';
import { HEALTH_STEPS, type Nameplate, NameplatePool, type PlateTone, threatBucket } from './nameplate';
import { resolveEntityModel, resolveItemModel } from './resolve';
import { type AnchorDef, type ModelDef, type PartDef, type Rig, buildPartGeometry, buildRig, paletteKey, resolvePalette } from './voxel';

export { CREATURE_MODEL_KEYS, MODEL_KEYS, findModel, modelInfo, registerModel } from './catalog';
export type { ModelGroup, ModelInfo } from './catalog';
export { HAIR_STYLE_COUNT, HUMANOID_OUTFITS, BUILD_COUNT } from './models-humanoid';
export { ACTION_NAMES } from './anim';

const NAMEPLATE_RANGE = 24;
const NAMEPLATE_KEEP = 27;
const SHADOW_PROBE = 12;
const OPACITY_STEPS = 10;
const FLASH_STEPS = 3;
/** Geometry sets nobody uses are kept around up to this many, so common creatures do not rebuild. */
const IDLE_GEOMETRY_LIMIT = 48;

interface ModelGeometry {
  key: string;
  parts: THREE.BufferGeometry[];
  refs: number;
}

/** Shared geometry per model + colour set. A hundred hounds use one set of buffers. */
class GeometryCache {
  private readonly map = new Map<string, ModelGeometry>();
  private readonly idle: ModelGeometry[] = [];

  acquire(def: ModelDef, colors: Record<string, number> | null): ModelGeometry {
    const key = paletteKey(def, colors);
    let g = this.map.get(key);
    if (!g) {
      const palette = resolvePalette(def, colors);
      g = { key, refs: 0, parts: def.parts.map((part) => this.build(part, def.voxel, palette)) };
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

  get size(): number {
    return this.map.size;
  }

  private build(part: PartDef, voxel: number, palette: Record<string, number>): THREE.BufferGeometry {
    const data = buildPartGeometry(part, voxel, palette);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
    return geo;
  }

  private destroy(g: ModelGeometry): void {
    for (const p of g.parts) p.dispose();
    this.map.delete(g.key);
  }

  dispose(): void {
    for (const g of this.map.values()) for (const p of g.parts) p.dispose();
    this.map.clear();
    this.idle.length = 0;
  }
}

/**
 * A few shared materials instead of one per entity: lit or unlit, by opacity step and hit-flash
 * step. Entities switch between them when their state changes.
 */
class MaterialPool {
  private readonly materials: Array<THREE.Material | undefined> = [];

  static index(unlit: boolean, opacity: number, flash: number): number {
    const o = Math.max(1, Math.min(OPACITY_STEPS, Math.round(opacity * OPACITY_STEPS)));
    const f = flash <= 0 ? 0 : flash > 0.1 ? 3 : flash > 0.05 ? 2 : 1;
    return ((unlit ? 1 : 0) * (OPACITY_STEPS + 1) + o) * (FLASH_STEPS + 1) + f;
  }

  get(index: number): THREE.Material {
    let m = this.materials[index];
    if (m) return m;
    const flash = (index % (FLASH_STEPS + 1)) / FLASH_STEPS;
    const rest = Math.floor(index / (FLASH_STEPS + 1));
    const opacity = (rest % (OPACITY_STEPS + 1)) / OPACITY_STEPS;
    const unlit = rest >= OPACITY_STEPS + 1;
    const transparent = opacity < 1;
    if (unlit) {
      const basic = new THREE.MeshBasicMaterial({ vertexColors: true, transparent, opacity });
      basic.color.setScalar(1 + flash * 2.5);
      m = basic;
    } else {
      const lambert = new THREE.MeshLambertMaterial({ vertexColors: true, transparent, opacity });
      lambert.emissive.setScalar(flash * 0.85);
      m = lambert;
    }
    this.materials[index] = m;
    return m;
  }

  dispose(): void {
    for (const m of this.materials) m?.dispose();
    this.materials.length = 0;
  }
}

interface RigInfo {
  rig: Rig;
  roles: Int16Array;
}

interface Attached {
  mesh: THREE.Mesh;
  geo: ModelGeometry;
  /** Pose slot that says how far the item is raised to its carry angle, or -1. */
  wrist: number;
  carry: number;
  /** Rest pitch from the anchor. */
  baseRx: number;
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
  meshes: THREE.Mesh[] = [];
  controller: PoseController | null = null;
  /** What the current model was resolved from, to notice changes cheaply. */
  modelKey: string | null = null;
  colorsRef: Record<string, number> | null | undefined = undefined;
  lookSig = 0;
  lookKey = '';
  heldMainKey: string | null = null;
  heldOffKey: string | null = null;
  attachmentKey: string | null = null;
  heldMain: Attached | null = null;
  heldOff: Attached | null = null;
  attachment: Attached | null = null;
  material = -1;
  stamp = 0;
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
  colors[3] = 0.42;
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

const applyAnchor = (mesh: THREE.Object3D, anchor: AnchorDef, pivot: readonly number[], voxel: number): void => {
  mesh.position.set((anchor.pos[0] - (pivot[0] as number)) * voxel, (anchor.pos[1] - (pivot[1] as number)) * voxel, (anchor.pos[2] - (pivot[2] as number)) * voxel);
  mesh.rotation.set(anchor.rot[0], anchor.rot[1], anchor.rot[2]);
  mesh.updateMatrix();
};

const ROOT_PIVOT = [0, 0, 0];

export function createEntityLayer(ctx: RenderContext): RenderLayer {
  const root = new THREE.Group();
  root.name = 'entities';
  ctx.scene.add(root);
  const plateRoot = new THREE.Group();
  plateRoot.name = 'nameplates';
  ctx.scene.add(plateRoot);

  const geometries = new GeometryCache();
  const materials = new MaterialPool();
  const plates = new NameplatePool(plateRoot);
  const rigs = new WeakMap<ModelDef, RigInfo>();
  const views = new Map<number, View>();
  const viewList: View[] = [];

  const glowTexture = makeGlowTexture();
  const shadowGeometry = makeShadowGeometry();
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  let shadowCapacity = 128;
  let shadows = makeShadowMesh(shadowCapacity);
  let shadowCount = 0;

  const pos = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const projView = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  let frame = 0;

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

  /** Hang a single-part model on one of the view's anchors. */
  function attach(view: View, def: ModelDef, colors: Record<string, number> | null, anchorName: string, carry = 0): Attached | null {
    const host = view.def;
    if (!host || !view.rig) return null;
    const anchor = host.anchors[anchorName];
    if (!anchor) return null;
    const geo = geometries.acquire(def, colors);
    const mesh = new THREE.Mesh(geo.parts[0], materials.get(Math.max(0, view.material)));
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    const partIndex = anchor.part === null ? -1 : view.rig.names.indexOf(anchor.part);
    const parent = partIndex < 0 ? view.group : (view.meshes[partIndex] as THREE.Mesh);
    const pivot = partIndex < 0 ? ROOT_PIVOT : (host.parts[partIndex] as PartDef).pivot;
    // Items are authored in blocks at their own voxel size; the host's scale applies on top.
    applyAnchor(mesh, anchor, pivot, host.voxel);
    parent.add(mesh);
    const wrist = carry > 0 ? virtualSlot(host.archetype, `@${anchorName}`, host.parts.length) : -1;
    return { mesh, geo, wrist, carry, baseRx: anchor.rot[0] };
  }

  function clearModel(view: View): void {
    detach(view, 'heldMain');
    detach(view, 'heldOff');
    detach(view, 'attachment');
    view.heldMainKey = null;
    view.heldOffKey = null;
    view.attachmentKey = null;
    for (const m of view.meshes) m.removeFromParent();
    view.meshes.length = 0;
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
    const geo = geometries.acquire(def, resolved.colors);
    view.def = def;
    view.rig = rig;
    view.geo = geo;
    view.material = MaterialPool.index(def.unlit, 1, 0);
    const material = materials.get(view.material);
    for (let i = 0; i < def.parts.length; i++) {
      const mesh = new THREE.Mesh(geo.parts[i], material);
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.rotation.order = (def.parts[i] as PartDef).order;
      mesh.position.set((rig.rest[i * 3] as number) * def.voxel, (rig.rest[i * 3 + 1] as number) * def.voxel, (rig.rest[i * 3 + 2] as number) * def.voxel);
      mesh.updateMatrix();
      view.meshes.push(mesh);
      const parent = rig.parents[i] as number;
      (parent < 0 ? view.group : (view.meshes[parent] as THREE.Mesh)).add(mesh);
    }
    view.mode = e.kind === 'drop' ? 'drop' : e.kind === 'projectile' ? 'projectile' : def.archetype === 'static' ? 'static' : 'animated';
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
    const lookKey = e.player ? e.player.classKey : e.npc ? e.npc.role : e.drop ? e.drop.stack.key : '';
    if (view.def && modelKey === view.modelKey && colorsRef === view.colorsRef && sig === view.lookSig && lookKey === view.lookKey) return;
    view.modelKey = modelKey;
    view.colorsRef = colorsRef;
    view.lookSig = sig;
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
      if (main) {
        const item = resolveItemModel(main);
        const hold = itemHold(item.def.key);
        leftFree = hold !== 'bow' && hold !== 'shield';
        view.heldMain = attach(view, item.def, item.colors, hold === 'bow' ? 'handL' : hold === 'shield' ? 'shieldL' : 'handR', CARRY_ANGLE[hold]);
      }
      // A bow or a main-hand shield already occupies the left arm.
      if (off && leftFree) {
        const item = resolveItemModel(off);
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

  function syncMaterial(view: View, unlit: boolean, opacity: number, flash: number): void {
    const index = MaterialPool.index(unlit, opacity, flash);
    if (index === view.material) return;
    view.material = index;
    const material = materials.get(index);
    for (const m of view.meshes) m.material = material;
    if (view.heldMain) view.heldMain.mesh.material = material;
    if (view.heldOff) view.heldOff.mesh.material = material;
    if (view.attachment) view.attachment.mesh.material = material;
  }

  function applyPose(view: View, e: Entity, p: Float32Array, x: number, y: number, z: number, yaw: number): void {
    const def = view.def as ModelDef;
    const rig = view.rig as Rig;
    const voxel = def.voxel;
    const s = e.visual ? e.visual.scale : 1;
    const unit = voxel * s;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const ox = (p[3] as number) * unit;
    const oz = (p[5] as number) * unit;
    const g = view.group;
    g.position.set(x + ox * cos + oz * sin, y + (p[4] as number) * unit, z - ox * sin + oz * cos);
    g.rotation.set(p[0] as number, yaw + (p[1] as number), p[2] as number, 'YXZ');
    g.scale.set(s * (p[6] as number), s * (p[7] as number), s * (p[8] as number));
    g.updateMatrix();
    const meshes = view.meshes;
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i] as THREE.Mesh;
      const o = (i + 1) * POSE_STRIDE;
      m.position.set(
        ((rig.rest[i * 3] as number) + (p[o + 3] as number)) * voxel,
        ((rig.rest[i * 3 + 1] as number) + (p[o + 4] as number)) * voxel,
        ((rig.rest[i * 3 + 2] as number) + (p[o + 5] as number)) * voxel,
      );
      m.rotation.set(p[o] as number, p[o + 1] as number, p[o + 2] as number);
      m.scale.set(p[o + 6] as number, p[o + 7] as number, p[o + 8] as number);
      m.updateMatrix();
    }
    raiseHeld(view.heldMain, p);
    raiseHeld(view.heldOff, p);
  }

  function raiseHeld(held: Attached | null, p: Float32Array): void {
    if (!held || held.wrist < 0) return;
    held.mesh.rotation.x = held.baseRx + held.carry * (p[held.wrist * POSE_STRIDE] as number);
    held.mesh.updateMatrix();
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
    plate.place(x, y + top + 0.42, z, Math.min(2.2, Math.max(1, dist / 9)));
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

  function updateGlow(view: View, e: Entity, time: number): void {
    const gear = e.drop ? e.drop.stack.gear : undefined;
    if (!gear) {
      if (view.glow) view.glow.visible = false;
      return;
    }
    if (!view.glow) {
      const material = new THREE.SpriteMaterial({ map: glowTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      material.color.set(RARITY_COLORS[gear.rarity] ?? '#ffffff');
      view.glow = new THREE.Sprite(material);
      view.glow.position.set(0, 0.35, 0);
      view.group.add(view.glow);
    }
    const glow = view.glow;
    glow.visible = true;
    glow.material.opacity = 0.55 + Math.sin(time * 3 + view.seed * 6) * 0.15;
    glow.scale.setScalar(1.5 + Math.sin(time * 2.1 + view.seed * 6) * 0.12);
  }

  return {
    name: 'entities',

    update(dt: number): void {
      const game = ctx.game;
      frame++;
      shadowCount = 0;
      if (game) {
        const env = ctx.env;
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
          let shown = !(v && v.hidden) && opacity > 0.02 && camera.position.distanceToSquared(pos) < cullSq;
          if (shown) {
            syncModel(view, e);
            const size = (view.def as ModelDef).size;
            const s = v ? v.scale : 1;
            sphere.center.set(x, y + size.height * s * 0.5, z);
            sphere.radius = (Math.max(size.width, size.length) * 0.75 + size.height * 0.6 + 1) * s;
            shown = frustum.intersectsSphere(sphere);
          }
          view.group.visible = shown;
          if (!shown) {
            releasePlate(view);
            continue;
          }
          const def = view.def as ModelDef;
          const scale = v ? v.scale : 1;
          syncMaterial(view, def.unlit, opacity, v ? v.flash : 0);
          const time = ctx.time;
          if (view.mode === 'animated') {
            syncHeld(view, e);
            const yaw = entityRenderYaw(e, ctx.alpha);
            const body = e.body;
            const speed = Math.hypot(e.pos.x - e.prevPos.x, e.pos.z - e.prevPos.z) / TICK_DT;
            const vy = (e.pos.y - e.prevPos.y) / TICK_DT;
            const act = v ? v.action : null;
            const airborne = !!body && !body.onGround && (body.mode === 'fly' || body.gravityScale === 0);
            const pose = (view.controller as PoseController).update(
              dt, time, v ? v.locomotion : 'idle', act ? act.name : null, act ? act.t : 0, act ? act.duration : 0,
              speed, vy, angleDiff(e.prevYaw, e.yaw) / TICK_DT, airborne,
            );
            applyPose(view, e, pose, x, y, z, yaw);
            const top = Math.max(body ? body.height : 0, (def.size.height + def.anim.hover * def.voxel) * scale);
            updatePlate(view, e, x, y, z, top);
            if (opacity > 0.3 && !(body && body.inWater && !body.onGround)) {
              const ground = !body || body.onGround ? y : groundBelow(world, x, y, z);
              if (ground === ground) {
                const fade = 1 - Math.min(1, Math.max(0, y - ground) / SHADOW_PROBE) * 0.6;
                const hw = Math.min(3, Math.max(0.22, def.size.width * 0.5 * scale)) * fade;
                const hl = Math.min(3, Math.max(0.22, def.size.length * 0.5 * scale)) * fade;
                pushShadow(x, ground, z, yaw, Math.max(hw, hl * 0.6), Math.max(hl, hw * 0.6));
              }
            }
          } else if (view.mode === 'drop') {
            const t = time + view.seed * 10;
            placeStatic(view, x, y + 0.32 + Math.sin(t * 2.2) * 0.07, z, 0, t * 1.6, 0.3, 0.85 * scale);
            updateGlow(view, e, time);
          } else if (view.mode === 'projectile') {
            const flat = Math.hypot(e.vel.x, e.vel.z);
            const moving = flat > 1e-3 || Math.abs(e.vel.y) > 1e-3;
            const yaw = flat > 1e-3 ? yawFromDir(e.vel.x, e.vel.z) : entityRenderYaw(e, ctx.alpha);
            const pitch = moving ? Math.atan2(e.vel.y, flat) : e.pitch;
            placeStatic(view, x, y, z, pitch, yaw, def.unlit ? (time * 9 + view.seed * 6) % (Math.PI * 2) : 0, scale);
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
    },

    onGameEnd(): void {
      clearViews();
    },

    dispose(): void {
      clearViews();
      plates.dispose();
      geometries.dispose();
      materials.dispose();
      shadows.dispose();
      shadowGeometry.dispose();
      shadowMaterial.dispose();
      glowTexture.dispose();
      ctx.scene.remove(root);
      ctx.scene.remove(plateRoot);
    },
  };
}
