import * as THREE from 'three';

/** Height of the marker as a fraction of the view at the default field of view. */
const MARKER_SCALE = 0.075;
const TEXTURE_SIZE = 96;

export interface LockMarker {
  readonly object: THREE.Object3D;
  place(x: number, y: number, z: number): void;
  /** Slow rotation and pulse; `time` is the render clock in seconds. */
  spin(time: number): void;
  dispose(): void;
}

/** Four ember corner brackets around a small diamond, drawn once. */
function drawMarker(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXTURE_SIZE;
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  const c = TEXTURE_SIZE / 2;
  g.translate(c, c);
  g.lineCap = 'square';
  for (const [width, color] of [[9, '#10131b'], [4.5, '#ff8b3d']] as const) {
    g.lineWidth = width;
    g.strokeStyle = color;
    for (let i = 0; i < 4; i++) {
      g.rotate(Math.PI / 2);
      g.beginPath();
      g.moveTo(c - 26, c - 9);
      g.lineTo(c - 9, c - 9);
      g.lineTo(c - 9, c - 26);
      g.stroke();
    }
  }
  g.rotate(Math.PI / 4);
  g.fillStyle = '#10131b';
  g.fillRect(-7, -7, 14, 14);
  g.fillStyle = '#ffc27a';
  g.fillRect(-4.5, -4.5, 9, 9);
  return canvas;
}

/** The reticle shown on a locked target: a sprite of constant screen size that draws over everything. */
export function createLockMarker(): LockMarker {
  const texture = new THREE.CanvasTexture(drawMarker());
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false, toneMapped: false });
  const sprite = new THREE.Sprite(material);
  sprite.visible = false;
  sprite.renderOrder = 1000;
  sprite.frustumCulled = false;
  return {
    object: sprite,
    place(x: number, y: number, z: number): void {
      sprite.position.set(x, y, z);
    },
    spin(time: number): void {
      material.rotation = time * 0.9;
      const scale = MARKER_SCALE * (1 + Math.sin(time * 5) * 0.06);
      sprite.scale.set(scale, scale, 1);
    },
    dispose(): void {
      texture.dispose();
      material.dispose();
    },
  };
}
