import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHADOW_TIERS, patchShadowLookup, shadowSoftness, snapShadowFocus } from './shadows';

const RADIUS = 92;
const SIZE = 4096;
const TEXEL = (2 * RADIUS) / SIZE;

/** Where a world point falls on the shadow map in texels, using the camera three.js builds for the light. */
function texelOf(centre: THREE.Vector3, dir: THREE.Vector3, point: THREE.Vector3): THREE.Vector2 {
  const camera = new THREE.OrthographicCamera(-RADIUS, RADIUS, RADIUS, -RADIUS, 0, 600);
  camera.position.copy(centre).addScaledVector(dir, 300);
  camera.lookAt(centre);
  camera.updateMatrixWorld();
  const p = point.clone().project(camera);
  return new THREE.Vector2((p.x * 0.5 + 0.5) * SIZE, (p.y * 0.5 + 0.5) * SIZE);
}

describe('shadow map placement', () => {
  const directions = [new THREE.Vector3(0.7, 0.5, 0.3), new THREE.Vector3(-0.95, 0.15, 0.32), new THREE.Vector3(0.02, 0.9, 0.43)].map((d) => d.normalize());

  it('moves by whole texels, so a still wall keeps its place between texels as the player walks', () => {
    const wall = new THREE.Vector3(12.3, 70.7, -8.1);
    for (const dir of directions) {
      let first: THREE.Vector2 | null = null;
      for (let i = 0; i < 40; i++) {
        const focus = new THREE.Vector3(i * 0.137, 68 + Math.sin(i) * 0.4, i * -0.211);
        const centre = new THREE.Vector3();
        snapShadowFocus(focus, dir, RADIUS, SIZE, centre);
        const at = texelOf(centre, dir, wall);
        first ??= at;
        for (const moved of [at.x - first.x, at.y - first.y]) expect(Math.abs(moved - Math.round(moved))).toBeLessThan(0.02);
      }
    }
  });

  it('stays within a texel of the point it is asked to follow', () => {
    const out = new THREE.Vector3();
    for (const dir of directions) {
      for (const focus of [new THREE.Vector3(1234.5, 80, -987.6), new THREE.Vector3(-3, 66, 4)]) {
        snapShadowFocus(focus, dir, RADIUS, SIZE, out);
        expect(out.distanceTo(focus)).toBeLessThan(TEXEL);
      }
    }
  });

  it('survives a light straight overhead', () => {
    const out = snapShadowFocus({ x: 5, y: 70, z: 9 }, { x: 0, y: 1, z: 0 }, RADIUS, SIZE, { x: 0, y: 0, z: 0 });
    expect(Number.isFinite(out.x + out.y + out.z)).toBe(true);
  });
});

describe('shadow settings', () => {
  it('has no shadows on low quality and a smaller map on medium', () => {
    expect(SHADOW_TIERS.low).toBeNull();
    expect(SHADOW_TIERS.medium!.mapSize).toBeLessThan(SHADOW_TIERS.high!.mapSize);
    for (const tier of [SHADOW_TIERS.medium!, SHADOW_TIERS.high!]) expect(tier.radius).toBeGreaterThanOrEqual(60);
  });

  it('is crisp under a high sun and soft under a low one, the same in blocks on every map size', () => {
    const at = (height: number, texels: number) => shadowSoftness(height, texels, { radius: 0, normalBias: 0, bias: 0 });
    expect(at(0.15, 22).radius).toBeGreaterThan(at(0.9, 22).radius * 2);
    expect(at(0.15, 22).radius / 22).toBeCloseTo(at(0.15, 40).radius / 40, 6);
    expect(at(0.15, 22).normalBias).toBeGreaterThan(at(0.9, 22).normalBias);
    // Never more than a fifth of a block, or shadows would come loose from what casts them.
    expect(at(0.15, 17).normalBias).toBeLessThan(0.2);
  });

  it('finds its place in the shadow shader of the installed three.js', () => {
    const chunk = (THREE.ShaderChunk as Record<string, string>).shadowmap_pars_fragment as string;
    const patched = patchShadowLookup(chunk);
    expect(patched).toContain('smoothstep( 0.78, 0.98');
    expect(patched).not.toContain('float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;\n\n\t\t\t\tshadow = (');
    expect(patchShadowLookup('void main() {}')).toBeNull();
  });
});
