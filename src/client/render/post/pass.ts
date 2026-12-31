import * as THREE from 'three';

/** Vertex shader of every full-screen pass: one oversized triangle, with vUv 0..1 over the target. */
const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Draws full-screen passes with one shared triangle, and keeps the renderer state they touch out of the way. */
export class PassRunner {
  private readonly geometry = new THREE.BufferGeometry();
  private readonly mesh: THREE.Mesh;
  private readonly camera = new THREE.Camera();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.mesh = new THREE.Mesh(this.geometry);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  /** Draw a pass into a target, or into the canvas with null. The target is overwritten or blended into, never cleared. */
  run(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.mesh.material = material;
    const renderer = this.renderer;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, this.camera);
    renderer.autoClear = autoClear;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

export function passMaterial(name: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, additive = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name, uniforms, vertexShader: FULLSCREEN_VERTEX, fragmentShader, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    ...(additive ? { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } : { blending: THREE.NoBlending }),
  });
}

/** A half-float colour target without depth, filtered linearly. */
export function colorTarget(name: string): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  target.texture.name = name;
  target.texture.generateMipmaps = false;
  return target;
}
