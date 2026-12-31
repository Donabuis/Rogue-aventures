import * as THREE from 'three';

/**
 * The game's tone curve. Colours below SHOULDER pass through unchanged, so the palette on screen is
 * the palette that was authored; above it a soft shoulder rolls highlights off towards white. The
 * curve works on the brightest channel, which keeps the hue of a bright colour, blended with a
 * per-channel version of itself so that very bright lights still burn to a hot, paler core.
 */
export const SHOULDER = 0.52;
/** Share of the per-channel curve: 0 keeps hues exactly, 1 bleaches every highlight. */
const BLEACH = 0.45;

/** The curve for one channel. */
export function toneCurve(x: number): number {
  if (x <= SHOULDER) return Math.max(0, x);
  return SHOULDER + (1 - SHOULDER) * (1 - Math.exp(-(x - SHOULDER) / (1 - SHOULDER)));
}

/** GLSL twin of the curve; defines `vec3 gameToneMap(vec3)`. */
export const TONE_MAP_GLSL = /* glsl */ `
vec3 gameToneCurve(vec3 x) {
  const float s = ${SHOULDER.toFixed(4)};
  vec3 high = s + (1.0 - s) * (1.0 - exp(-(x - s) / (1.0 - s)));
  return mix(x, high, step(s, x));
}
vec3 gameToneMap(vec3 color) {
  color = max(color, 0.0);
  float peak = max(max(color.r, color.g), max(color.b, 1e-5));
  vec3 hue = color * (gameToneCurve(vec3(peak)).r / peak);
  return mix(hue, gameToneCurve(color), ${BLEACH.toFixed(3)});
}
`;

let installed = false;

/**
 * Make the curve available as THREE.CustomToneMapping, for frames drawn straight to the canvas.
 * Must run before the first material compiles.
 */
export function installToneMapping(renderer: THREE.WebGLRenderer): void {
  if (!installed) {
    installed = true;
    const chunks = THREE.ShaderChunk as Record<string, string>;
    const source = chunks.tonemapping_pars_fragment ?? '';
    const stub = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
    if (!source.includes(stub)) throw new Error('post: three.js custom tone mapping stub not found');
    chunks.tonemapping_pars_fragment = source.replace(stub, `${TONE_MAP_GLSL}\nvec3 CustomToneMapping( vec3 color ) { return gameToneMap( color * toneMappingExposure ); }`);
  }
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 1;
}
