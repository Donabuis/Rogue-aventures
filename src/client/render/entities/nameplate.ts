/**
 * Nameplates: one small canvas texture per visible entity, redrawn only when what it shows changes.
 * Plates are pooled, so walking through a crowd does not create and destroy canvases.
 */
import * as THREE from 'three';

const W = 320;
const H = 80;
const BAR_W = 168;
const BAR_H = 11;
/** World size of a plate at close range, in blocks. */
const PLATE_W = 2.3;
const PLATE_H = (PLATE_W * H) / W;
const FONT = 'bold 26px system-ui, "Segoe UI", sans-serif';

/** Health bar resolution: the plate redraws only when the fill moves by a pixel. */
export const HEALTH_STEPS = BAR_W;

/** Threat buckets for the level colour, from far below the player to far above. */
export const THREAT_COLORS = ['#9a9a9a', '#ffffff', '#ffd84a', '#ff5a4a'] as const;

/** Bucket index into THREAT_COLORS for a level difference (target minus player). */
export function threatBucket(levelDiff: number): number {
  if (levelDiff <= -6) return 0;
  if (levelDiff <= 2) return 1;
  if (levelDiff <= 5) return 2;
  return 3;
}

export type PlateTone = 'hostile' | 'friendly' | 'pet';
const NAME_COLORS: Record<PlateTone, string> = { hostile: '#ffffff', friendly: '#c9f0b0', pet: '#9fd8ff' };
const BAR_COLORS: Record<PlateTone, string> = { hostile: '#e2483c', friendly: '#5fd35f', pet: '#5fb8ff' };

function diamond(c: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  c.beginPath();
  c.moveTo(x, y - r);
  c.lineTo(x + r * 0.8, y);
  c.lineTo(x, y + r);
  c.lineTo(x - r * 0.8, y);
  c.closePath();
  c.fill();
  c.stroke();
}

function crown(c: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  c.beginPath();
  c.moveTo(x - r, y + r * 0.7);
  c.lineTo(x - r, y - r * 0.6);
  c.lineTo(x - r * 0.45, y);
  c.lineTo(x, y - r);
  c.lineTo(x + r * 0.45, y);
  c.lineTo(x + r, y - r * 0.6);
  c.lineTo(x + r, y + r * 0.7);
  c.closePath();
  c.fill();
  c.stroke();
}

export class Nameplate {
  readonly sprite: THREE.Sprite;
  private readonly canvas: HTMLCanvasElement;
  private readonly c2d: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private name = '';
  private level = -1;
  private rank = '';
  private threat = -1;
  private hp = -2;
  private tone: PlateTone = 'hostile';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.c2d = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    const material = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false });
    this.sprite = new THREE.Sprite(material);
    this.sprite.renderOrder = 10;
    this.sprite.visible = false;
  }

  /**
   * Describe what the plate shows. Cheap when nothing changed.
   * @param level creature level, or -1 for none
   * @param hp health bar fill in 0..HEALTH_STEPS, or -1 to hide the bar
   */
  set(name: string, level: number, rank: string, threat: number, hp: number, tone: PlateTone): void {
    if (name === this.name && level === this.level && rank === this.rank && threat === this.threat && hp === this.hp && tone === this.tone) return;
    this.name = name;
    this.level = level;
    this.rank = rank;
    this.threat = threat;
    this.hp = hp;
    this.tone = tone;
    this.draw();
  }

  /** Place the plate. `grow` enlarges it with distance so it stays readable. */
  place(x: number, y: number, z: number, grow: number): void {
    this.sprite.position.set(x, y, z);
    this.sprite.scale.set(PLATE_W * grow, PLATE_H * grow, 1);
  }

  private draw(): void {
    const c = this.c2d;
    c.clearRect(0, 0, W, H);
    c.font = FONT;
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    const marks = this.rank === 'boss' ? 1 : this.rank === 'champion' ? 2 : this.rank === 'elite' ? 1 : 0;
    const markW = this.rank === 'boss' ? 34 : marks * 20;
    const levelText = this.level >= 0 ? `${this.level}` : '';
    const levelW = levelText ? c.measureText(levelText).width + 10 : 0;
    let name = this.name;
    const room = W - markW - levelW - 12;
    if (c.measureText(name).width > room) {
      while (name.length > 3 && c.measureText(`${name}...`).width > room) name = name.slice(0, -1);
      name += '...';
    }
    const nameW = c.measureText(name).width;
    let x = (W - (markW + levelW + nameW)) / 2;
    const y = 30;
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(20, 14, 10, 0.9)';
    if (this.rank === 'boss') {
      c.fillStyle = '#ff7a3a';
      crown(c, x + 14, y - 1, 13);
    } else {
      c.fillStyle = this.rank === 'champion' ? '#ffb03a' : '#ffd84a';
      for (let i = 0; i < marks; i++) diamond(c, x + 9 + i * 20, y - 1, 10);
    }
    x += markW;
    c.lineWidth = 5;
    c.strokeStyle = 'rgba(16, 12, 10, 0.85)';
    if (levelText) {
      c.strokeText(levelText, x, y);
      c.fillStyle = THREAT_COLORS[this.threat] ?? '#ffffff';
      c.fillText(levelText, x, y);
      x += levelW;
    }
    c.strokeText(name, x, y);
    c.fillStyle = NAME_COLORS[this.tone];
    c.fillText(name, x, y);
    if (this.hp >= 0) {
      const bx = (W - BAR_W) / 2;
      const by = 56;
      c.fillStyle = 'rgba(16, 12, 10, 0.85)';
      c.fillRect(bx - 3, by - 3, BAR_W + 6, BAR_H + 6);
      c.fillStyle = 'rgba(70, 56, 50, 0.9)';
      c.fillRect(bx, by, BAR_W, BAR_H);
      c.fillStyle = BAR_COLORS[this.tone];
      c.fillRect(bx, by, this.hp, BAR_H);
      c.fillStyle = 'rgba(255, 255, 255, 0.22)';
      c.fillRect(bx, by, this.hp, 3);
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.sprite.material.dispose();
  }
}

export class NameplatePool {
  private readonly free: Nameplate[] = [];
  private readonly all: Nameplate[] = [];

  constructor(private readonly parent: THREE.Object3D) {}

  acquire(): Nameplate {
    let plate = this.free.pop();
    if (!plate) {
      plate = new Nameplate();
      this.all.push(plate);
      this.parent.add(plate.sprite);
    }
    plate.sprite.visible = true;
    return plate;
  }

  release(plate: Nameplate): void {
    plate.sprite.visible = false;
    this.free.push(plate);
  }

  dispose(): void {
    for (const p of this.all) {
      this.parent.remove(p.sprite);
      p.dispose();
    }
    this.all.length = 0;
    this.free.length = 0;
  }
}
