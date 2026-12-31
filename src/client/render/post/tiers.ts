/** What each quality setting runs. Pure data, so the choice is easy to test. */
export interface PostTier {
  /** Samples per pixel of the scene target; 0 draws without multisampling. */
  readonly samples: number;
  /** Edge smoothing on the finished picture, for tiers without multisampling. */
  readonly fxaa: boolean;
  /** The bloom starts at 1 / this of the frame's width and halves this many times. */
  readonly bloomScale: number;
  readonly bloomLevels: number;
  /** Light shafts around a low sun. */
  readonly shafts: boolean;
}

export type Quality = 'low' | 'medium' | 'high';

/** `null` bypasses the pipeline: the frame is drawn straight to the canvas with tone mapping on the renderer. */
export const POST_TIERS: Readonly<Record<Quality, PostTier | null>> = {
  low: null,
  medium: { samples: 0, fxaa: true, bloomScale: 4, bloomLevels: 4, shafts: false },
  high: { samples: 4, fxaa: false, bloomScale: 2, bloomLevels: 5, shafts: true },
};

export const postTier = (quality: string): PostTier | null => (quality in POST_TIERS ? POST_TIERS[quality as Quality] : POST_TIERS.high);

/** Side of a bloom level in pixels: never below 1, rounded so that levels stay close to half of each other. */
export const levelSize = (full: number, scale: number, level: number): number => Math.max(1, Math.round(full / (scale * 2 ** level)));

/** How strongly the light shafts show: only with the sun low, in front of the camera and in a clear sky. `height` is the y of the unit vector to the sun, `facing` its dot product with the view direction. */
export function shaftStrength(height: number, facing: number, clearness: number): number {
  const low = 1 - smooth(0.25, 0.6, height);
  const up = smooth(-0.04, 0.06, height);
  return low * up * smooth(0.25, 0.75, facing) * Math.min(1, Math.max(0, clearness));
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
