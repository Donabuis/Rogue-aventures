import * as THREE from 'three';
import { BLOCK_EMISSIVE, blockDef } from '../../../content/blocks';

/**
 * Lantern light on characters. The terrain carries its torchlight baked into its vertices, but
 * creatures, items and props do not: at night they would stay black next to a lantern. This finds
 * the strongest light-giving blocks around the player and lets a few point lights follow them. It
 * also reports the mean colour of the light around, which tints the terrain's baked block light, so
 * a crystal cave glows blue and a village square amber.
 */
const RANGE = 11;
const RANGE_UP = 6;
/** Lights closer together than this count as one, so a cluster of lamps does not use up every slot. */
const MERGE = 3;
/** Reach of a point light in blocks, and its strength at full emission. */
const REACH = 12;
const STRENGTH = 6.2;
export const MAX_LOCAL_LIGHTS = 3;

export interface LightSource {
  x: number;
  y: number;
  z: number;
  /** Emission 0..1, and the colour 0xRRGGBB of the block's bright side. */
  power: number;
  color: number;
  score: number;
}

const emptySource = (): LightSource => ({ x: 0, y: 0, z: 0, power: 0, color: 0xffffff, score: 0 });

/**
 * Collects the best light sources while the world around a point is scanned layer by layer. Pure
 * data, so it can be tested without a renderer.
 */
export class LightScan {
  /** The result of the last finished scan, strongest first; `count` of them are valid. */
  readonly found: LightSource[] = Array.from({ length: MAX_LOCAL_LIGHTS }, emptySource);
  count = 0;
  /** Mean colour of all light around, weighted by strength, in 0..1 sRGB; `weight` is 0 with none. */
  readonly tint = { r: 1, g: 1, b: 1, weight: 0 };

  private readonly next: LightSource[] = Array.from({ length: MAX_LOCAL_LIGHTS }, emptySource);
  private nextCount = 0;
  private layer = -RANGE_UP;
  private cx = 0;
  private cy = 0;
  private cz = 0;
  private sumR = 0;
  private sumG = 0;
  private sumB = 0;
  private sumW = 0;

  /** Scan one layer of blocks; a full scan takes 2 * RANGE_UP + 1 calls. Returns true when it finished. */
  step(x: number, y: number, z: number, getBlock: (x: number, y: number, z: number) => number): boolean {
    if (this.layer === -RANGE_UP) {
      this.cx = Math.floor(x);
      this.cy = Math.floor(y);
      this.cz = Math.floor(z);
      this.nextCount = 0;
      this.sumR = this.sumG = this.sumB = this.sumW = 0;
    }
    const by = this.cy + this.layer;
    for (let dz = -RANGE; dz <= RANGE; dz++) {
      for (let dx = -RANGE; dx <= RANGE; dx++) {
        const id = getBlock(this.cx + dx, by, this.cz + dz);
        const emission = BLOCK_EMISSIVE[id] as number;
        if (emission > 0) this.consider(this.cx + dx, by, this.cz + dz, emission / 15, id, dx * dx + this.layer * this.layer + dz * dz);
      }
    }
    if (++this.layer <= RANGE_UP) return false;
    this.layer = -RANGE_UP;
    this.finish();
    return true;
  }

  private consider(x: number, y: number, z: number, power: number, id: number, distance2: number): void {
    const def = blockDef(id);
    const color = def.colorTop ?? def.color;
    const score = power / (distance2 + 4);
    // For the mean colour every light within a few blocks counts alike, so one odd lamp does not turn the light of a square.
    const share = power / (distance2 + 60);
    this.sumR += ((color >> 16) & 255) * share;
    this.sumG += ((color >> 8) & 255) * share;
    this.sumB += (color & 255) * share;
    this.sumW += share;
    const list = this.next;
    let at = -1;
    for (let i = 0; i < this.nextCount; i++) {
      const s = list[i] as LightSource;
      if (Math.abs(s.x - x) + Math.abs(s.y - y) + Math.abs(s.z - z) < MERGE) {
        if (s.score >= score) return;
        at = i;
        break;
      }
    }
    if (at < 0) {
      if (this.nextCount < list.length) at = this.nextCount++;
      else if ((list[list.length - 1] as LightSource).score < score) at = list.length - 1;
      else return;
    }
    const s = list[at] as LightSource;
    s.x = x;
    s.y = y;
    s.z = z;
    s.power = power;
    s.color = color;
    s.score = score;
    // Keep the list sorted, strongest first.
    for (let i = at; i > 0 && (list[i - 1] as LightSource).score < score; i--) {
      list[i] = list[i - 1] as LightSource;
      list[i - 1] = s;
    }
  }

  private finish(): void {
    this.count = this.nextCount;
    for (let i = 0; i < this.nextCount; i++) Object.assign(this.found[i] as LightSource, this.next[i]);
    const w = this.sumW;
    this.tint.weight = w;
    if (w > 0) {
      this.tint.r = this.sumR / w / 255;
      this.tint.g = this.sumG / w / 255;
      this.tint.b = this.sumB / w / 255;
    }
  }
}

interface Slot {
  readonly light: THREE.PointLight;
  readonly color: THREE.Color;
  x: number;
  y: number;
  z: number;
  power: number;
  level: number;
  phase: number;
}

export interface LocalLights {
  /** `count` is how many lights the quality setting allows; `amount` 0..1 scales them (faint in daylight). */
  update(dt: number, time: number, count: number, amount: number, centre: THREE.Vector3 | null, getBlock: (x: number, y: number, z: number) => number): void;
  readonly tint: LightScan['tint'];
  dispose(): void;
}

export function createLocalLights(scene: THREE.Scene): LocalLights {
  const scan = new LightScan();
  const slots: Slot[] = [];

  /** The number of lights is compiled into every lit material, so it only follows the quality setting. */
  function resize(count: number): void {
    while (slots.length > count) {
      const slot = slots.pop() as Slot;
      scene.remove(slot.light);
      slot.light.dispose();
    }
    while (slots.length < count) {
      const light = new THREE.PointLight(0xffffff, 0, REACH, 1);
      light.name = 'local-light';
      scene.add(light);
      slots.push({ light, color: new THREE.Color(), x: 0, y: 0, z: 0, power: 0, level: 0, phase: slots.length * 2.1 });
    }
  }

  const isAt = (slot: Slot, s: LightSource): boolean => slot.x === s.x && slot.y === s.y && slot.z === s.z;

  return {
    tint: scan.tint,

    update(dt, time, count, amount, centre, getBlock): void {
      resize(Math.min(MAX_LOCAL_LIGHTS, count));
      if (centre) scan.step(centre.x, centre.y + 1, centre.z, getBlock);
      const sources = centre ? Math.min(scan.count, slots.length) : 0;
      for (const slot of slots) {
        let target = 0;
        for (let i = 0; i < sources; i++) if (isAt(slot, scan.found[i] as LightSource)) target = (scan.found[i] as LightSource).power;
        // A slot whose light is no longer among the strongest fades out, then takes one nobody follows yet.
        if (target === 0 && slot.level < 0.02) {
          for (let i = 0; i < sources; i++) {
            const s = scan.found[i] as LightSource;
            if (slots.some((other) => isAt(other, s) && other.power > 0)) continue;
            slot.x = s.x;
            slot.y = s.y;
            slot.z = s.z;
            slot.color.setHex(s.color);
            target = s.power;
            break;
          }
        }
        slot.power = target;
        slot.level += (target - slot.level) * Math.min(1, dt * 5);
        const flicker = 1 + 0.05 * Math.sin(time * 9 + slot.phase * 3) + 0.04 * Math.sin(time * 23 + slot.phase);
        slot.light.color.copy(slot.color);
        slot.light.intensity = STRENGTH * slot.level * amount * flicker;
        slot.light.position.set(slot.x + 0.5, slot.y + 0.7, slot.z + 0.5);
      }
    },

    dispose(): void {
      resize(0);
    },
  };
}
