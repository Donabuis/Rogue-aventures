import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { type AerialState, aerialAmountAt, aerialData, aerialUniform, installAerialPerspective, writeAerial } from './aerial';

const state = (patch: Partial<AerialState> = {}): AerialState => ({
  horizon: new THREE.Color(0.5, 0.6, 0.7), zenith: new THREE.Color(0.1, 0.2, 0.6), glow: new THREE.Color(0.3, 0.2, 0.1), anti: new THREE.Color(0.3, 0.3, 0.5),
  antiAmount: 0.4, sunDir: new THREE.Vector3(0, 1, 0), wallNear: 90, wallFar: 200, hazeDistance: 640, mistDensity: 0.01, mistHeight: 12, mistBase: 64, ...patch,
});

describe('aerial perspective', () => {
  it('hands one shared array to every fogged material, also through cloned uniforms', () => {
    installAerialPerspective();
    installAerialPerspective();
    const lambert = THREE.UniformsUtils.clone(THREE.ShaderLib.lambert.uniforms) as Record<string, THREE.IUniform>;
    expect(lambert.aerial?.value).toBe(aerialData);
    const custom = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uOwn: { value: 1 } }]) as Record<string, THREE.IUniform>;
    expect(custom.aerial?.value).toBe(aerialUniform.value);
    expect((THREE.ShaderChunk as Record<string, string>).fog_fragment).toContain('aerialFog');
  });

  it('hazes with distance and closes completely at the wall', () => {
    writeAerial(state(), 1);
    let before = 0;
    for (let d = 0; d <= 240; d += 10) {
      const amount = aerialAmountAt(d);
      expect(amount).toBeGreaterThanOrEqual(before);
      before = amount;
    }
    expect(aerialAmountAt(0)).toBe(0);
    expect(aerialAmountAt(60)).toBeLessThan(0.1);
    expect(aerialAmountAt(200)).toBe(1);
  });

  it('lets distant terrain through when the wall moves out to the horizon', () => {
    writeAerial(state({ wallNear: 640, wallFar: 1280 }), 1);
    expect(aerialAmountAt(220)).toBeLessThan(0.3);
    expect(aerialAmountAt(640)).toBeLessThan(0.75);
    expect(aerialAmountAt(1280)).toBe(1);
  });
});
