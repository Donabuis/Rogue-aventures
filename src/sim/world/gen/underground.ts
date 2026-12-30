import { CHUNK_AREA, CHUNK_SIZE, WORLD_HEIGHT } from '../../../core/constants';
import { Noise } from '../../../core/noise';
import { hash3, hash32 } from '../../../core/rng';
import { B } from '../../../content/blocks';
import { Bi } from '../biomes';

/** Cave noise is evaluated on a lattice with this spacing and interpolated in between. */
const STEP = 4;
const NXZ = CHUNK_SIZE / STEP + 1;
const NY_MAX = WORLD_HEIGHT / STEP + 1;
const LAVA_BELOW = 10;
const ORE_CELL = 16;
const ORE_TRIES = 4;

/** Blocks that count as natural rock: ore veins replace them and cave decoration grows on them. */
const IS_ROCK = new Uint8Array(256);
for (const id of [B.STONE, B.SLATE, B.LIMESTONE, B.BASALT, B.SHARDSTONE, B.SANDSTONE, B.MOSSY_STONE]) IS_ROCK[id] = 1;

/** Caves, ore veins and cave decoration: everything below the surface of a chunk. */
export class Underground {
  private readonly nA: Noise;
  private readonly nB: Noise;
  private readonly nC: Noise;
  private readonly nMod: Noise;
  private readonly oreSeed: number;
  private readonly decorSeed: number;
  private readonly fa = new Float32Array(NXZ * NXZ * NY_MAX);
  private readonly fb = new Float32Array(NXZ * NXZ * NY_MAX);
  private readonly fc = new Float32Array(NXZ * NXZ * NY_MAX);
  private readonly width = new Float32Array(NXZ * NXZ);
  /** Per column (x | z << 5): 1 when a cave was carved in it during the last `carve`. */
  readonly carved = new Uint8Array(CHUNK_AREA);

  constructor(seed: number) {
    this.nA = new Noise(hash32(seed ^ 0x0cade001));
    this.nB = new Noise(hash32(seed ^ 0x0cade002));
    this.nC = new Noise(hash32(seed ^ 0x0cade003));
    this.nMod = new Noise(hash32(seed ^ 0x0cade004));
    this.oreSeed = hash32(seed ^ 0x0cade005);
    this.decorSeed = hash32(seed ^ 0x0cade006);
  }

  /**
   * Stamp ore veins into the rock of a chunk. Veins come from per-cell hashes of a world-aligned
   * 16-block grid, so a vein crossing a chunk border is the same from both sides.
   * `biomeAt` is only consulted for the biome-bound ores.
   */
  ores(blocks: Uint8Array, x0: number, z0: number, maxGround: number, biomeAt: (x: number, z: number) => number): void {
    const cx0 = (x0 - 4) >> 4;
    const cx1 = (x0 + CHUNK_SIZE + 3) >> 4;
    const cz0 = (z0 - 4) >> 4;
    const cz1 = (z0 + CHUNK_SIZE + 3) >> 4;
    const cy1 = Math.min(WORLD_HEIGHT - 1, maxGround + 4) >> 4;
    for (let cy = 0; cy <= cy1; cy++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let a = 0; a < ORE_TRIES; a++) {
            const h = hash3(this.oreSeed + a * 7919, cx, cy, cz);
            const vx = cx * ORE_CELL + (h & 15);
            const vy = cy * ORE_CELL + ((h >>> 4) & 15);
            const vz = cz * ORE_CELL + ((h >>> 8) & 15);
            let roll = (h >>> 12) & 1023;
            let id = 0;
            let radius = 1.5 + ((h >>> 22) & 3) * 0.4;
            // Slots are consumed in order; a roll past every slot that applies at this depth leaves no vein.
            if (vy >= 24 && (roll -= 250) < 0) id = B.COAL_ORE;
            else if (vy >= 30 && (roll -= 190) < 0) id = B.COPPER_ORE;
            else if (vy >= 12 && vy <= 58 && (roll -= 210) < 0) id = B.IRON_ORE;
            else if (vy >= 6 && vy <= 36 && (roll -= 120) < 0) id = B.SILVER_ORE;
            else if (vy >= 4 && vy <= 28 && (roll -= 85) < 0) id = B.GOLD_ORE;
            else if (vy >= 3 && vy <= 18 && (roll -= 40) < 0) {
              id = B.GEM_ORE;
              radius = 1.3;
            } else if (vy <= 14 && (roll -= 28) < 0) {
              id = B.STARMETAL_ORE;
              radius = 1.4;
            } else if (roll < 130) {
              // Biome-bound slot: the same roll range means a different ore (or none) depending on the land above.
              const biome = vy <= 44 || vy >= 96 ? biomeAt(vx, vz) : -1;
              if (biome === Bi.ASHLANDS && vy <= 44) id = B.SUNSTONE_ORE;
              else if (biome === Bi.SHARDLANDS && vy <= 40 && roll < 110) id = B.VOIDGLASS_ORE;
              else if (biome === Bi.ALPINE && vy >= 96) id = B.STARMETAL_ORE;
              radius = 1.6;
            }
            if (id !== 0) this.vein(blocks, x0, z0, vx, vy, vz, radius, id, hash32(h));
          }
        }
      }
    }
  }

  private vein(blocks: Uint8Array, x0: number, z0: number, vx: number, vy: number, vz: number, radius: number, id: number, seed: number): void {
    const r = Math.ceil(radius);
    const r2 = radius * radius;
    const lx0 = Math.max(0, vx - r - x0);
    const lx1 = Math.min(CHUNK_SIZE - 1, vx + r - x0);
    const lz0 = Math.max(0, vz - r - z0);
    const lz1 = Math.min(CHUNK_SIZE - 1, vz + r - z0);
    const y0 = Math.max(1, vy - r);
    const y1 = Math.min(WORLD_HEIGHT - 1, vy + r);
    for (let y = y0; y <= y1; y++) {
      const dy = y - vy;
      for (let lz = lz0; lz <= lz1; lz++) {
        const dz = lz + z0 - vz;
        for (let lx = lx0; lx <= lx1; lx++) {
          const dx = lx + x0 - vx;
          const d2 = dx * dx + dy * dy * 1.3 + dz * dz;
          if (d2 >= r2) continue;
          if (d2 + ((hash3(seed, dx, dy, dz) & 255) / 255) * radius * 1.3 >= r2) continue;
          const i = lx | (lz << 5) | (y << 10);
          if (IS_ROCK[blocks[i]]) blocks[i] = id;
        }
      }
    }
  }

  /**
   * Carve winding tunnels (where two noise fields are both near zero) and large caverns (where a
   * third is high), up to `caveTop` in each column. Noise is sampled every 4 blocks and
   * interpolated trilinearly; lattice cells that cannot contain a cave are skipped outright.
   */
  carve(blocks: Uint8Array, x0: number, z0: number, caveTop: Int16Array, maxTop: number): void {
    const carved = this.carved;
    carved.fill(0);
    if (maxTop < 1) return;
    const ny = Math.min(NY_MAX, (maxTop >> 2) + 2);
    const fa = this.fa;
    const fb = this.fb;
    const fc = this.fc;
    const width = this.width;
    let widest = 0;
    for (let lz = 0; lz < NXZ; lz++) {
      for (let lx = 0; lx < NXZ; lx++) {
        const m = 0.5 + 0.5 * this.nMod.noise2((x0 + lx * STEP) / 310, (z0 + lz * STEP) / 310);
        const w = 0.05 + 0.09 * m;
        width[lx + lz * NXZ] = w;
        if (w > widest) widest = w;
      }
    }
    for (let ly = 0, i = 0; ly < ny; ly++) {
      const wy = ly * STEP;
      for (let lz = 0; lz < NXZ; lz++) {
        const wz = z0 + lz * STEP;
        for (let lx = 0; lx < NXZ; lx++, i++) {
          const wx = x0 + lx * STEP;
          fa[i] = this.nA.noise3(wx / 56, wy / 36, wz / 56);
          fb[i] = this.nB.noise3(wx / 56 + 31.7, wy / 36 + 11.3, wz / 56 - 47.1);
          fc[i] = this.nC.noise3(wx / 120, wy / 62, wz / 120);
        }
      }
    }

    const layer = NXZ * NXZ;
    for (let ly = 0; ly < ny - 1; ly++) {
      const yBase = ly * STEP;
      if (yBase > maxTop) break;
      // Caverns thin out towards the surface: the threshold climbs above y 40.
      const cavernAt = 0.56 + (yBase > 40 ? (yBase - 40) * 0.02 : 0);
      for (let lz = 0; lz < NXZ - 1; lz++) {
        for (let lx = 0; lx < NXZ - 1; lx++) {
          const i000 = lx + lz * NXZ + ly * layer;
          const i100 = i000 + 1;
          const i001 = i000 + NXZ;
          const i101 = i001 + 1;
          const i010 = i000 + layer;
          const i110 = i010 + 1;
          const i011 = i010 + NXZ;
          const i111 = i011 + 1;
          const a000 = fa[i000], a100 = fa[i100], a001 = fa[i001], a101 = fa[i101];
          const a010 = fa[i010], a110 = fa[i110], a011 = fa[i011], a111 = fa[i111];
          const b000 = fb[i000], b100 = fb[i100], b001 = fb[i001], b101 = fb[i101];
          const b010 = fb[i010], b110 = fb[i110], b011 = fb[i011], b111 = fb[i111];
          const c000 = fc[i000], c100 = fc[i100], c001 = fc[i001], c101 = fc[i101];
          const c010 = fc[i010], c110 = fc[i110], c011 = fc[i011], c111 = fc[i111];
          const aMin = Math.min(a000, a100, a001, a101, a010, a110, a011, a111);
          const aMax = Math.max(a000, a100, a001, a101, a010, a110, a011, a111);
          const bMin = Math.min(b000, b100, b001, b101, b010, b110, b011, b111);
          const bMax = Math.max(b000, b100, b001, b101, b010, b110, b011, b111);
          const cMax = Math.max(c000, c100, c001, c101, c010, c110, c011, c111);
          const tunnel = aMin < widest && aMax > -widest && bMin < widest && bMax > -widest;
          if (!tunnel && cMax <= cavernAt) continue;
          const wi = lx + lz * NXZ;
          const w00 = width[wi], w10 = width[wi + 1], w01 = width[wi + NXZ], w11 = width[wi + NXZ + 1];
          for (let by = 0; by < STEP; by++) {
            const y = yBase + by;
            if (y < 1 || y > maxTop) continue;
            const ty = by / STEP;
            const cavern = 0.56 + (y > 40 ? (y - 40) * 0.02 : 0);
            const a00 = a000 + (a010 - a000) * ty, a10 = a100 + (a110 - a100) * ty;
            const a01 = a001 + (a011 - a001) * ty, a11 = a101 + (a111 - a101) * ty;
            const b00 = b000 + (b010 - b000) * ty, b10 = b100 + (b110 - b100) * ty;
            const b01 = b001 + (b011 - b001) * ty, b11 = b101 + (b111 - b101) * ty;
            const c00 = c000 + (c010 - c000) * ty, c10 = c100 + (c110 - c100) * ty;
            const c01 = c001 + (c011 - c001) * ty, c11 = c101 + (c111 - c101) * ty;
            for (let bz = 0; bz < STEP; bz++) {
              const tz = bz / STEP;
              const a0 = a00 + (a01 - a00) * tz, a1 = a10 + (a11 - a10) * tz;
              const b0 = b00 + (b01 - b00) * tz, b1 = b10 + (b11 - b10) * tz;
              const c0 = c00 + (c01 - c00) * tz, c1 = c10 + (c11 - c10) * tz;
              const w0 = w00 + (w01 - w00) * tz, w1 = w10 + (w11 - w10) * tz;
              const colBase = (lx * STEP) | ((lz * STEP + bz) << 5);
              for (let bx = 0; bx < STEP; bx++) {
                const col = colBase + bx;
                if (y > caveTop[col]) continue;
                const tx = bx / STEP;
                const a = a0 + (a1 - a0) * tx;
                const b = b0 + (b1 - b0) * tx;
                const w = w0 + (w1 - w0) * tx;
                if (a * a + b * b >= w * w && c0 + (c1 - c0) * tx <= cavern) continue;
                blocks[col | (y << 10)] = y < LAVA_BELOW ? B.LAVA : B.AIR;
                carved[col] = 1;
              }
            }
          }
        }
      }
    }
  }

  /**
   * Dress cave floors and ceilings with glowshrooms, crystals and aether crystal. Every decision
   * hashes the block position and looks only up and down its own column, so it is chunk-independent.
   * `surf` is the surface biome per column.
   */
  decorate(blocks: Uint8Array, x0: number, z0: number, caveTop: Int16Array, surf: Uint8Array): void {
    const carved = this.carved;
    for (let col = 0; col < CHUNK_AREA; col++) {
      if (!carved[col]) continue;
      const top = caveTop[col];
      const x = x0 + (col & 31);
      const z = z0 + (col >> 5);
      const spores = surf[col] === Bi.SPOREWOOD;
      for (let y = LAVA_BELOW; y <= top; y++) {
        const i = col | (y << 10);
        if (blocks[i] !== B.AIR) continue;
        const floor = IS_ROCK[blocks[i - 1024]] === 1;
        const roof = IS_ROCK[blocks[i + 1024]] === 1;
        if (!floor && !roof) continue;
        const h = hash3(this.decorSeed, x, y, z);
        const roll = h % 1000;
        if (floor) {
          if (roll < (spores ? 90 : y < 48 ? 24 : 6)) {
            blocks[i] = B.GLOWSHROOM;
          } else if (roll >= 90 && roll < 96) {
            const tall = 1 + ((h >>> 12) % 3);
            for (let k = 0; k < tall && blocks[i + k * 1024] === B.AIR; k++) blocks[i + k * 1024] = B.CRYSTAL_BLUE;
          } else if (roll >= 96 && roll < 104 && y < 44) {
            blocks[i - 1024] = B.AETHER_CRYSTAL;
          }
        } else if (roll < 6 && y < 44) {
          blocks[i + 1024] = B.AETHER_CRYSTAL;
        } else if (roll < 11) {
          blocks[i] = B.CRYSTAL_BLUE;
        }
      }
    }
  }
}
