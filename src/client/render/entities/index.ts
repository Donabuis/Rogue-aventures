import * as THREE from 'three';
import type { RenderContext, RenderLayer } from '../core';
import { entityRenderPos, entityRenderYaw } from '../core';

/**
 * PLACEHOLDER entity rendering: one coloured box per entity.
 * The entity rendering module owns and replaces this file (voxel models, rigs, animation).
 */
export function createEntityLayer(ctx: RenderContext): RenderLayer {
  const group = new THREE.Group();
  group.name = 'entities';
  ctx.scene.add(group);
  const meshes = new Map<number, THREE.Mesh>();
  const colors: Record<string, number> = { player: 0xd9a441, creature: 0xc23b3b, npc: 0x5fd35f, projectile: 0xffffff, drop: 0xffd24a, object: 0x9a9aa5 };
  const tmp = new THREE.Vector3();

  return {
    name: 'entities',
    update(): void {
      const game = ctx.game;
      const seen = new Set<number>();
      if (game) {
        for (const e of game.entities.all()) {
          if (e.removed || !e.visual || e.visual.hidden) continue;
          seen.add(e.id);
          let m = meshes.get(e.id);
          if (!m) {
            const r = e.body?.radius ?? 0.2;
            const h = e.body?.height ?? 0.4;
            const geo = new THREE.BoxGeometry(r * 2, h, r * 2);
            geo.translate(0, h / 2, 0);
            m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: colors[e.kind] ?? 0xffffff }));
            const nose = new THREE.Mesh(new THREE.BoxGeometry(r * 0.6, r * 0.6, r), new THREE.MeshLambertMaterial({ color: 0x222222 }));
            nose.position.set(0, h * 0.8, -r);
            m.add(nose);
            meshes.set(e.id, m);
            group.add(m);
          }
          m.position.copy(entityRenderPos(e, ctx.alpha, tmp));
          m.rotation.y = entityRenderYaw(e, ctx.alpha);
        }
      }
      for (const [id, m] of meshes) {
        if (seen.has(id)) continue;
        group.remove(m);
        m.geometry.dispose();
        meshes.delete(id);
      }
    },
    dispose(): void {
      ctx.scene.remove(group);
    },
  };
}
