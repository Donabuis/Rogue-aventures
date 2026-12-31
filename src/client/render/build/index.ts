import * as THREE from 'three';
import { BLOCK_SHAPE, SHAPE_CROSS, blockDef } from '../../../content/blocks';
import type { RenderContext, RenderLayer } from '../core';
import { CRACK_SIZE, CRACK_STAGES, crackMask, crackStage } from './cracks';

/** Thickness of the outline, in blocks, and how far it stands off the block. */
const BEAM = 0.022;
const OUTLINE_SCALE = 1.012;
const GHOST_SCALE = 0.985;
/** Plants, torches and signs do not fill their cell; neither does their ghost. */
const GHOST_SMALL = 0.6;
const OUTLINE_COLOR = 0xfff2cf;
const BLOCKED_COLOR = 0xff3b2a;

/** The twelve edges of a unit cube centred on the origin, as thin beams, so the outline stays visible at any resolution. */
function outlineGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const v = new THREE.Vector3();
  for (let axis = 0; axis < 3; axis++) {
    for (const a of [-0.5, 0.5]) {
      for (const b of [-0.5, 0.5]) {
        const size = [BEAM, BEAM, BEAM];
        size[axis] = 1 + BEAM;
        const at = [a, a, a];
        at[axis] = 0;
        at[(axis + 1) % 3] = a;
        at[(axis + 2) % 3] = b;
        const beam = new THREE.BoxGeometry(size[0], size[1], size[2]).toNonIndexed();
        const p = beam.getAttribute('position');
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i);
          positions.push(v.x + (at[0] as number), v.y + (at[1] as number), v.z + (at[2] as number));
        }
        beam.dispose();
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

function crackTexture(): THREE.DataTexture {
  const width = CRACK_SIZE * CRACK_STAGES;
  const mask = crackMask();
  const data = new Uint8Array(mask.length * 4);
  for (let i = 0; i < mask.length; i++) data[i * 4 + 3] = mask[i] ? 215 : 0;
  const texture = new THREE.DataTexture(data, width, CRACK_SIZE);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.repeat.set(1 / CRACK_STAGES, 1);
  texture.needsUpdate = true;
  return texture;
}

/**
 * What build mode draws in the world: an outline around the block under the crosshair, a see-through preview of the
 * selected block where it would go (red when it may not), and cracks on the block being broken.
 */
export function createBuildLayer(): RenderLayer {
  const beams = outlineGeometry();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cracks = crackTexture();
  const outlineMaterial = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, transparent: true, opacity: 0.9, depthWrite: false, fog: false });
  const ghostMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false, fog: false });
  const ghostEdgeMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false, fog: false });
  const crackMaterial = new THREE.MeshBasicMaterial({ map: cracks, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

  const outline = new THREE.Mesh(beams, outlineMaterial);
  outline.scale.setScalar(OUTLINE_SCALE);
  const ghost = new THREE.Mesh(box, ghostMaterial);
  const ghostEdge = new THREE.Mesh(beams, ghostEdgeMaterial);
  const crack = new THREE.Mesh(box, crackMaterial);
  crack.scale.setScalar(1.004);
  const group = new THREE.Group();
  group.name = 'build';
  group.visible = false;
  crack.renderOrder = 20;
  ghost.renderOrder = 21;
  ghostEdge.renderOrder = 22;
  outline.renderOrder = 23;
  group.add(outline, ghost, ghostEdge, crack);
  let ghostLook = -1;

  return {
    name: 'build',
    onGameStart(_game, ctx: RenderContext): void {
      ctx.scene.add(group);
    },
    onGameEnd(ctx: RenderContext): void {
      ctx.scene.remove(group);
      group.visible = false;
    },
    update(_dt: number, ctx: RenderContext): void {
      const game = ctx.game;
      const p = game?.player;
      const target = game && p ? game.building.target(p) : null;
      group.visible = target !== null;
      if (!game || !p || !target) return;
      outline.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);

      const work = game.building.breaking(p);
      crack.visible = work !== null;
      if (work) {
        crack.position.set(work.x + 0.5, work.y + 0.5, work.z + 0.5);
        cracks.offset.x = crackStage(work.progress) / CRACK_STAGES;
      }

      // The preview would stand in front of the cracks, so it steps aside while a block is being broken.
      const place = work ? null : game.building.placement(p);
      ghost.visible = ghostEdge.visible = place !== null;
      if (place) {
        const blocked = place.reason !== null;
        const look = place.blockId * 2 + (blocked ? 1 : 0);
        if (look !== ghostLook) {
          ghostLook = look;
          const def = blockDef(place.blockId);
          ghostMaterial.color.set(blocked ? BLOCKED_COLOR : def.colorTop ?? def.color);
          ghostEdgeMaterial.color.set(blocked ? BLOCKED_COLOR : OUTLINE_COLOR);
          const wide = BLOCK_SHAPE[place.blockId] === SHAPE_CROSS ? GHOST_SMALL : GHOST_SCALE;
          ghost.scale.set(wide, GHOST_SCALE, wide);
          ghostEdge.scale.copy(ghost.scale);
        }
        ghost.position.set(place.x + 0.5, place.y + 0.5, place.z + 0.5);
        ghostEdge.position.copy(ghost.position);
        ghostMaterial.opacity = (blocked ? 0.34 : 0.5) + Math.sin(ctx.time * 4) * 0.07;
        ghostEdgeMaterial.opacity = blocked ? 0.75 : 0.45;
      }
    },
    dispose(): void {
      group.removeFromParent();
      beams.dispose();
      box.dispose();
      cracks.dispose();
      outlineMaterial.dispose();
      ghostMaterial.dispose();
      ghostEdgeMaterial.dispose();
      crackMaterial.dispose();
    },
  };
}
