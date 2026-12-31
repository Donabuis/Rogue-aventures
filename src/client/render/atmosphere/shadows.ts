import * as THREE from 'three';

/**
 * Sun and moon shadows: one orthographic shadow map around the player. The map only ever moves by
 * whole texels along its own axes, so shadow edges do not shimmer as the camera moves, and it fades
 * out towards its rim (see installShadowLookup) instead of ending in a line.
 */
export interface ShadowTier {
  /** Side of the square shadow map in texels. */
  readonly mapSize: number;
  /** Half the side of the square of world covered, in blocks. */
  readonly radius: number;
}

export const SHADOW_TIERS: Readonly<Record<'low' | 'medium' | 'high', ShadowTier | null>> = {
  low: null,
  medium: { mapSize: 2048, radius: 60 },
  high: { mapSize: 4096, radius: 92 },
};

/** The light stands this far from the middle of the map, and the map reaches this deep, so hills and towers beside the view still cast into it. */
const LIGHT_DISTANCE = 300;
const SHADOW_DEPTH = 600;
/** The map is centred this share of its radius ahead of the camera, where the shadows are seen. */
const LOOK_AHEAD = 0.5;

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/**
 * Snap the point a shadow map is centred on to the map's texel grid. `dir` is the unit vector towards
 * the light. The grid is the one three.js gives a directional light's shadow camera (looking along
 * -dir with world +Y up), so two focus points less than a texel apart snap to the same centre and the
 * centre only ever moves by whole texels sideways and upwards; along the light it is free.
 */
export function snapShadowFocus(focus: Vec3Like, dir: Vec3Like, radius: number, mapSize: number, out: Vec3Like): Vec3Like {
  const texel = (2 * radius) / mapSize;
  // right = normalize(up x dir), above = dir x right: the camera's own axes.
  let rx = dir.z;
  let rz = -dir.x;
  const rl = Math.hypot(rx, rz);
  if (rl < 1e-6) {
    rx = 1;
    rz = 0;
  } else {
    rx /= rl;
    rz /= rl;
  }
  const ax = dir.y * rz;
  const ay = dir.z * rx - dir.x * rz;
  const az = -dir.y * rx;
  const u = Math.round((focus.x * rx + focus.z * rz) / texel) * texel;
  const v = Math.round((focus.x * ax + focus.y * ay + focus.z * az) / texel) * texel;
  const w = focus.x * dir.x + focus.y * dir.y + focus.z * dir.z;
  out.x = rx * u + ax * v + dir.x * w;
  out.y = ay * v + dir.y * w;
  out.z = rz * u + az * v + dir.z * w;
  return out;
}

/**
 * Softness and bias of the shadows for a height of the light (the y of its unit direction): short
 * and crisp under a high sun, long and soft under a low one, with more bias as the light grazes the ground.
 */
export function shadowSoftness(lightHeight: number, texelsPerBlock: number, out: { radius: number; normalBias: number; bias: number }): typeof out {
  const low = 1 - Math.min(1, Math.max(0, (lightHeight - 0.15) / 0.6));
  // The blur is sized in blocks, so both map sizes look alike: 0.05 blocks at noon, 0.14 at sunset.
  out.radius = Math.max(1, (0.05 + 0.09 * low) * texelsPerBlock);
  // Wide enough for the reach of the blur, or sunlit ground would shade itself in stripes at sunset.
  out.normalBias = (0.9 + 1.7 * low) / texelsPerBlock;
  out.bias = -(0.6 + 1.4 * low) / (texelsPerBlock * SHADOW_DEPTH);
  return out;
}

const LOOKUP_ANCHOR = 'float getShadow( sampler2DShadow shadowMap';
const FADE_RETURN = 'return mix( 1.0, shadow, shadowIntensity );';
/** Shadows thin out over the last fifth of the map's radius; outside the map everything is lit, as three.js has it. */
const FADE_CODE = 'shadow = mix( shadow, 1.0, smoothstep( 0.78, 0.98, length( shadowCoord.xy * 2.0 - 1.0 ) ) );';

/**
 * three.js softens shadows with five samples turned by a random angle per pixel, which leaves grain
 * in the penumbra. A fixed 3 by 3 grid, joined up by the hardware's own filtering, is smooth.
 */
const FILTER_START = 'float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;';
const FILTER_END = ') * 0.2;';
const FILTER_CODE = /* glsl */ `
				vec2 tap = radius * 0.7;
				shadow = 0.0;
				for ( int ty = -1; ty <= 1; ty ++ ) for ( int tx = -1; tx <= 1; tx ++ ) {
					shadow += texture( shadowMap, vec3( shadowCoord.xy + vec2( float( tx ), float( ty ) ) * tap, shadowCoord.z ) );
				}
				shadow /= 9.0;`;

/**
 * The filtered shadow lookup of three.js with the smooth filter and the fade towards the rim of the
 * map put in, or null if its source is not as expected.
 */
export function patchShadowLookup(chunk: string): string | null {
  const at = chunk.indexOf(LOOKUP_ANCHOR);
  const start = chunk.indexOf(FILTER_START, at);
  const stop = chunk.indexOf(FILTER_END, start);
  const end = chunk.indexOf(FADE_RETURN, stop);
  if (at < 0 || start < 0 || stop < 0 || end < 0) return null;
  return `${chunk.slice(0, start)}${FILTER_CODE}${chunk.slice(stop + FILTER_END.length, end)}${FADE_CODE}\n\t\t\t${chunk.slice(end)}`;
}

let lookupInstalled = false;

/** Patch the shadow lookup of every lit material (before any compiles) so shadows are free of grain and fade out at the rim of the map. */
export function installShadowLookup(): void {
  if (lookupInstalled) return;
  lookupInstalled = true;
  const chunks = THREE.ShaderChunk as Record<string, string>;
  const patched = patchShadowLookup(chunks.shadowmap_pars_fragment ?? '');
  if (patched) chunks.shadowmap_pars_fragment = patched;
}

export interface ShadowRig {
  /**
   * Apply the tier (or switch shadows off with null) and aim the map for this frame. `overcast` 0..1
   * scatters the light: shadows blur and fade until a storm leaves only a hint of them.
   */
  update(tier: ShadowTier | null, camera: THREE.Camera, anchor: THREE.Vector3, lightDir: THREE.Vector3, overcast: number): void;
  readonly active: boolean;
  readonly mapSize: number;
  readonly radius: number;
  dispose(): void;
}

/**
 * Drives the shadow of the scene's directional light. `light.position` and `light.target` are set
 * here every frame, with or without shadows.
 */
export function createShadowRig(renderer: THREE.WebGLRenderer, light: THREE.DirectionalLight): ShadowRig {
  installShadowLookup();
  const focus = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const soft = { radius: 1, normalBias: 0, bias: 0 };
  let current: ShadowTier | null = null;

  function apply(tier: ShadowTier | null): void {
    current = tier;
    light.castShadow = tier !== null;
    renderer.shadowMap.enabled = tier !== null;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    if (!tier) {
      light.shadow.map?.dispose();
      light.shadow.map = null;
      return;
    }
    const shadow = light.shadow;
    if (shadow.mapSize.x !== tier.mapSize) {
      shadow.mapSize.set(tier.mapSize, tier.mapSize);
      shadow.map?.dispose();
      shadow.map = null;
    }
    const cam = shadow.camera;
    cam.left = -tier.radius;
    cam.right = tier.radius;
    cam.top = tier.radius;
    cam.bottom = -tier.radius;
    cam.near = LIGHT_DISTANCE - SHADOW_DEPTH / 2;
    cam.far = LIGHT_DISTANCE + SHADOW_DEPTH / 2;
    cam.updateProjectionMatrix();
  }

  return {
    get active(): boolean {
      return current !== null;
    },
    get mapSize(): number {
      return current?.mapSize ?? 0;
    },
    get radius(): number {
      return current?.radius ?? 0;
    },

    update(tier: ShadowTier | null, camera: THREE.Camera, anchor: THREE.Vector3, lightDir: THREE.Vector3, overcast: number): void {
      if (tier !== current) apply(tier);
      if (!tier) {
        light.position.copy(anchor).addScaledVector(lightDir, LIGHT_DISTANCE);
        light.target.position.copy(anchor);
        return;
      }
      // Centre the map ahead of the camera on the ground plane of the anchor (the player).
      camera.getWorldDirection(forward);
      forward.y = 0;
      const flat = forward.length();
      focus.copy(camera.position);
      focus.y = anchor.y;
      if (flat > 1e-4) focus.addScaledVector(forward, (tier.radius * LOOK_AHEAD) / flat * Math.min(1, flat * 1.5));
      snapShadowFocus(focus, lightDir, tier.radius, tier.mapSize, centre);
      light.position.copy(centre).addScaledVector(lightDir, LIGHT_DISTANCE);
      light.target.position.copy(centre);
      shadowSoftness(lightDir.y, tier.mapSize / (2 * tier.radius), soft);
      light.shadow.radius = soft.radius * (1 + 0.6 * overcast);
      light.shadow.intensity = 1 - 0.62 * overcast;
      light.shadow.normalBias = soft.normalBias;
      light.shadow.bias = soft.bias;
    },

    dispose(): void {
      light.castShadow = false;
      light.shadow.map?.dispose();
      light.shadow.map = null;
      renderer.shadowMap.enabled = false;
    },
  };
}
