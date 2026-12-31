import * as THREE from 'three';
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { lerpAngle } from '../../core/math';
import type { Client } from '../app';

/**
 * Shared lighting and atmosphere state. The atmosphere layer writes it every frame; every other
 * layer may read it (terrain shaders, water, particles, entity lighting).
 */
export interface RenderEnv {
  /** Unit vector from the world towards the main light (sun by day, moon by night). */
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  /** Hemisphere ambient colours and strength. */
  skyColor: THREE.Color;
  groundColor: THREE.Color;
  ambientIntensity: number;
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  /** 0 at night .. 1 in full daylight. */
  daylight: number;
  /** The camera is under water. */
  underwater: boolean;
  /** Visible range of fully detailed terrain in blocks, derived from the view distance setting. */
  viewRange: number;
  /**
   * Range of the simplified distant terrain in blocks, or 0 when it is off. Written by the far-terrain
   * layer only; the atmosphere layer reads it to push the fog out to the horizon.
   */
  farRange: number;
  /** Wind direction scaled by strength, for foliage, clouds and particles. */
  wind: THREE.Vector2;
  /** 0..1 rain or snow intensity. */
  precipitation: number;
}

export interface RenderContext {
  client: Client;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  env: RenderEnv;
  /** The running game, or null on the title screen. */
  game: Game | null;
  /** Seconds since the page started, for shader animation. */
  time: number;
  /** Interpolation factor between the previous and current simulation tick, 0..1. */
  alpha: number;
  /** Interpolated feet position of the local player this frame (valid when `hasPlayer`). */
  playerPos: THREE.Vector3;
  hasPlayer: boolean;
  /**
   * When set (by the post-processing layer), called instead of the plain renderer.render(scene, camera)
   * to draw the frame through an effect pipeline. Set it to null to fall back to direct rendering.
   */
  present: ((dt: number) => void) | null;
}

/**
 * A slice of the renderer. Layers are created once, updated every frame in a fixed order
 * (camera, atmosphere, terrain, entities, fx), and add their own objects to `ctx.scene`.
 */
export interface RenderLayer {
  readonly name: string;
  onGameStart?(game: Game, ctx: RenderContext): void;
  onGameEnd?(ctx: RenderContext): void;
  update(dt: number, ctx: RenderContext): void;
  onResize?(width: number, height: number): void;
  dispose?(): void;
}

/** Interpolated render position of an entity between the last two simulation ticks. */
export function entityRenderPos(e: Entity, alpha: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(
    e.prevPos.x + (e.pos.x - e.prevPos.x) * alpha,
    e.prevPos.y + (e.pos.y - e.prevPos.y) * alpha,
    e.prevPos.z + (e.pos.z - e.prevPos.z) * alpha,
  );
}

export const entityRenderYaw = (e: Entity, alpha: number): number => lerpAngle(e.prevYaw, e.yaw, alpha);

export class RenderCore {
  readonly ctx: RenderContext;
  readonly layers: RenderLayer[] = [];
  private readonly byName = new Map<string, RenderLayer>();
  private width = 0;
  private height = 0;

  constructor(client: Client, readonly canvas: HTMLCanvasElement) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, client.settings.pixelRatioCap));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(client.settings.fov, 16 / 9, 0.1, 2000);
    scene.add(camera);
    this.ctx = {
      client, renderer, scene, camera, game: null, time: 0, alpha: 0, playerPos: new THREE.Vector3(), hasPlayer: false, present: null,
      env: {
        sunDir: new THREE.Vector3(0.4, 0.8, 0.3).normalize(), sunColor: new THREE.Color(0xfff2d9), sunIntensity: 1.6,
        skyColor: new THREE.Color(0xbfd8ff), groundColor: new THREE.Color(0x8a7a5a), ambientIntensity: 1.1,
        fogColor: new THREE.Color(0xbfd8ee), fogNear: 80, fogFar: 220, daylight: 1, underwater: false, viewRange: 220, farRange: 0,
        wind: new THREE.Vector2(0.6, 0.2), precipitation: 0,
      },
    };
    this.resize();
  }

  addLayer<T extends RenderLayer>(layer: T): T {
    this.layers.push(layer);
    this.byName.set(layer.name, layer);
    return layer;
  }

  getLayer<T extends RenderLayer = RenderLayer>(name: string): T | undefined {
    return this.byName.get(name) as T | undefined;
  }

  onGameStart(game: Game): void {
    this.ctx.game = game;
    for (const l of this.layers) l.onGameStart?.(game, this.ctx);
  }

  onGameEnd(): void {
    for (const l of this.layers) l.onGameEnd?.(this.ctx);
    this.ctx.game = null;
    this.ctx.hasPlayer = false;
  }

  /** Match the drawing buffer to the canvas' CSS size. Cheap to call every frame. */
  resize(): void {
    const w = Math.max(1, this.canvas.clientWidth || globalThis.innerWidth || 1280);
    const h = Math.max(1, this.canvas.clientHeight || globalThis.innerHeight || 720);
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.ctx.renderer.setSize(w, h, false);
    this.ctx.camera.aspect = w / h;
    this.ctx.camera.updateProjectionMatrix();
    for (const l of this.layers) l.onResize?.(w, h);
  }

  render(dt: number, alpha: number): void {
    const ctx = this.ctx;
    this.resize();
    ctx.time += dt;
    ctx.alpha = alpha;
    const player = ctx.game?.player;
    ctx.hasPlayer = !!player;
    if (player) entityRenderPos(player, alpha, ctx.playerPos);
    if (ctx.camera.fov !== ctx.client.settings.fov) {
      ctx.camera.fov = ctx.client.settings.fov;
      ctx.camera.updateProjectionMatrix();
    }
    for (const l of this.layers) l.update(dt, ctx);
    if (ctx.present) ctx.present(dt);
    else ctx.renderer.render(ctx.scene, ctx.camera);
  }

  dispose(): void {
    for (const l of this.layers) l.dispose?.();
    this.ctx.renderer.dispose();
  }
}
