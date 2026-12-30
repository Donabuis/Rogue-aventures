/**
 * Colours and light levels of the sky through the day. Pure functions of the day clock and the
 * biome's tints, with no three.js, so they are easy to test. Colours are sRGB with channels 0..1.
 *
 * dayTime: 0 midnight, 0.25 sunrise, 0.5 noon, 0.75 sunset.
 */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface SkyColors {
  /** Sky gradient: straight up, and at the horizon (also the fog colour). */
  zenith: Rgb;
  horizon: Rgb;
  /** Glow around the sun on the sky dome, and its strength 0..1. */
  glow: Rgb;
  glowAmount: number;
  /** Colour and intensity of the main light: the sun by day, the moon by night. */
  light: Rgb;
  lightIntensity: number;
  /** True when the main light is the moon. */
  moonlight: boolean;
  /** Hemisphere light: colour from above, colour from below, intensity. */
  ambientSky: Rgb;
  ambientGround: Rgb;
  ambientIntensity: number;
  /** Lit and shaded side of the clouds. */
  cloudTop: Rgb;
  cloudBottom: Rgb;
  /** 0 at night .. 1 in full daylight. */
  daylight: number;
  /** 0 by day .. 1 when the stars are fully out. */
  stars: number;
}

const rgb = (): Rgb => ({ r: 0, g: 0, b: 0 });

export function createSkyColors(): SkyColors {
  return {
    zenith: rgb(), horizon: rgb(), glow: rgb(), glowAmount: 0, light: rgb(), lightIntensity: 0, moonlight: false,
    ambientSky: rgb(), ambientGround: rgb(), ambientIntensity: 0, cloudTop: rgb(), cloudBottom: rgb(), daylight: 0, stars: 0,
  };
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

export function setHex(out: Rgb, hex: number): Rgb {
  out.r = ((hex >> 16) & 255) / 255;
  out.g = ((hex >> 8) & 255) / 255;
  out.b = (hex & 255) / 255;
  return out;
}

/** out = a + (b - a) * t. `out` may be `a` or `b`. */
export function mixRgb(out: Rgb, a: Rgb, b: Rgb, t: number): Rgb {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
  return out;
}

function mixHex(out: Rgb, a: number, b: number, t: number): Rgb {
  out.r = (((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t) / 255;
  out.g = (((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t) / 255;
  out.b = ((a & 255) + ((b & 255) - (a & 255)) * t) / 255;
  return out;
}

/** Height of the sun: 1 at noon, 0 at sunrise and sunset, -1 at midnight. */
export const sunElevation = (dayTime: number): number => Math.sin((dayTime - 0.25) * Math.PI * 2);

/** 0 at night .. 1 in full daylight, with dawn and dusk in between. */
export const daylightAt = (dayTime: number): number => smooth(-0.12, 0.32, sunElevation(dayTime));

/** The sun is the main light above this elevation, the moon below; the light is at its faintest there. */
export const MOON_TAKEOVER = -0.06;

const DAY_ZENITH = 0x2a66cc;
const DAY_HORIZON = 0xc4def8;
const DUSK_ZENITH = 0x38468a;
const DUSK_HORIZON = 0xf8975a;
const DUSK_ROSE = 0xf2a2a8;
const NIGHT_ZENITH = 0x04060e;
const NIGHT_HORIZON = 0x0d1424;

const tA = rgb();
const tB = rgb();

/**
 * The sky at a time of day in a biome. `skyTint` and `fogColor` are the biome's 0xRRGGBB hints: the
 * zenith leans towards the tint and the horizon towards the fog colour, fully by day and faintly at night.
 */
export function skyColors(dayTime: number, skyTint: number, fogColor: number, out: SkyColors): SkyColors {
  const elevation = sunElevation(dayTime);
  const day = daylightAt(dayTime);
  // Dawn and dusk: strongest with the sun on the horizon, gone by mid-morning and in deep night.
  const dusk = Math.pow(clamp01(1 - Math.abs(elevation - 0.03) / 0.36), 1.6);
  const tint = setHex(tA, skyTint);
  const fog = setHex(tB, fogColor);

  // Zenith: night to day, pulled towards the biome tint, then towards dusk violet.
  mixHex(out.zenith, NIGHT_ZENITH, DAY_ZENITH, day);
  const lean = 0.08 + 0.47 * day;
  out.zenith.r += (tint.r * (0.12 + 0.88 * day) - out.zenith.r) * lean;
  out.zenith.g += (tint.g * (0.12 + 0.88 * day) - out.zenith.g) * lean;
  out.zenith.b += (tint.b * (0.12 + 0.88 * day) - out.zenith.b) * lean;
  const zr = out.zenith.r;
  const zg = out.zenith.g;
  const zb = out.zenith.b;
  mixHex(out.zenith, DUSK_ZENITH, DUSK_ZENITH, 0);
  out.zenith.r = zr + (out.zenith.r - zr) * dusk * 0.55;
  out.zenith.g = zg + (out.zenith.g - zg) * dusk * 0.55;
  out.zenith.b = zb + (out.zenith.b - zb) * dusk * 0.55;

  // Horizon: night to day, pulled towards the biome's fog colour, then towards orange and rose.
  mixHex(out.horizon, NIGHT_HORIZON, DAY_HORIZON, day);
  const haze = 0.1 + 0.6 * day;
  out.horizon.r += (fog.r * (0.14 + 0.86 * day) - out.horizon.r) * haze;
  out.horizon.g += (fog.g * (0.14 + 0.86 * day) - out.horizon.g) * haze;
  out.horizon.b += (fog.b * (0.14 + 0.86 * day) - out.horizon.b) * haze;
  const hr = out.horizon.r;
  const hg = out.horizon.g;
  const hb = out.horizon.b;
  mixHex(out.horizon, DUSK_HORIZON, DUSK_ROSE, clamp01(0.5 - elevation * 2.2));
  const warm = dusk * (0.42 + 0.3 * day);
  out.horizon.r = hr + (out.horizon.r - hr) * warm;
  out.horizon.g = hg + (out.horizon.g - hg) * warm;
  out.horizon.b = hb + (out.horizon.b - hb) * warm;

  mixHex(out.glow, 0xff7a36, 0xfff1cf, smooth(0, 0.5, elevation));
  out.glowAmount = smooth(-0.2, 0.05, elevation) * (0.35 + 0.65 * dusk);

  // Main light: white-gold sun, orange when low; bluish moon after it has set.
  out.moonlight = elevation < MOON_TAKEOVER;
  if (out.moonlight) {
    setHex(out.light, 0x9db6ff);
    out.lightIntensity = 0.42 * smooth(0, 0.3, MOON_TAKEOVER - elevation);
  } else {
    mixHex(out.light, 0xff9a52, 0xfff3de, smooth(0, 0.45, elevation));
    out.lightIntensity = 1.65 * smooth(MOON_TAKEOVER, 0.4, elevation);
  }

  mixHex(out.ambientSky, 0x5f78c4, 0xc3dcff, day);
  out.ambientSky.r += (out.horizon.r - out.ambientSky.r) * 0.25;
  out.ambientSky.g += (out.horizon.g - out.ambientSky.g) * 0.25;
  out.ambientSky.b += (out.horizon.b - out.ambientSky.b) * 0.25;
  mixHex(out.ambientGround, 0x2b3147, 0x8a7a5a, day);
  out.ambientIntensity = 0.62 + 0.48 * day;

  mixHex(out.cloudTop, 0x2a3350, 0xffffff, day);
  mixHex(out.cloudBottom, 0x141a2c, 0xc2cede, day);
  setHex(tA, 0xffb48a);
  mixRgb(out.cloudTop, out.cloudTop, tA, dusk * 0.6);
  setHex(tA, 0xd9727a);
  mixRgb(out.cloudBottom, out.cloudBottom, tA, dusk * 0.5 * (0.3 + 0.7 * day));

  out.daylight = day;
  out.stars = 1 - smooth(-0.22, -0.02, elevation);
  return out;
}

function dimColor(c: Rgb, grey: number, scale: number): void {
  const mean = (c.r + c.g + c.b) / 3;
  c.r = (c.r + (mean - c.r) * grey) * scale;
  c.g = (c.g + (mean - c.g) * grey) * scale;
  c.b = (c.b + (mean - c.b) * grey) * scale;
}

function tintColor(c: Rgb, tint: Rgb, level: number, amount: number): void {
  c.r += (tint.r * level - c.r) * amount;
  c.g += (tint.g * level - c.g) * amount;
  c.b += (tint.b * level - c.b) * amount;
}

/**
 * Weather over the sky: darken and grey the colours by `dim` (0..1), then pull them towards the
 * weather's tint by `tintAmount`. The tint is scaled by daylight so nights stay dark.
 */
export function applyWeatherToSky(sky: SkyColors, dim: number, tint: Rgb, tintAmount: number): SkyColors {
  const level = (0.1 + 0.9 * sky.daylight) * (1 - dim * 0.35);
  dimColor(sky.zenith, dim * 0.75, 1 - dim * 0.5);
  dimColor(sky.horizon, dim * 0.75, 1 - dim * 0.5);
  tintColor(sky.zenith, tint, level, tintAmount * 0.7);
  tintColor(sky.horizon, tint, level, tintAmount);
  sky.lightIntensity *= 1 - dim * 0.78;
  sky.ambientIntensity *= 1 - dim * 0.3;
  sky.glowAmount *= 1 - dim;
  dimColor(sky.cloudTop, dim, 1 - dim * 0.55);
  dimColor(sky.cloudBottom, dim, 1 - dim * 0.55);
  tintColor(sky.cloudTop, tint, level, tintAmount * 0.45);
  tintColor(sky.cloudBottom, tint, level * 0.8, tintAmount * 0.6);
  return sky;
}

/** Pack a colour into 0xRRGGBB, clamping the channels. */
export function toHex(c: Rgb): number {
  const r = Math.round(clamp01(c.r) * 255);
  const g = Math.round(clamp01(c.g) * 255);
  const b = Math.round(clamp01(c.b) * 255);
  return (r << 16) | (g << 8) | b;
}

/**
 * Directions of the sun and the moon as unit vectors (x east, y up). The sun rises in the east
 * (+X), is highest at noon and sets in the west; the moon is opposite it on a slightly different
 * arc. `out` receives six numbers: sun x, y, z, then moon x, y, z.
 */
export function celestialDirections(dayTime: number, out: Float32Array | number[]): void {
  const a = (dayTime - 0.25) * Math.PI * 2;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const sunLen = Math.hypot(1, SUN_TILT);
  out[0] = c / sunLen;
  out[1] = s / sunLen;
  out[2] = SUN_TILT / sunLen;
  const moonLen = Math.hypot(1, MOON_TILT);
  out[3] = -c / moonLen;
  out[4] = -s / moonLen;
  out[5] = MOON_TILT / moonLen;
}

const SUN_TILT = 0.34;
const MOON_TILT = -0.22;

/** Lit share of the moon's disc on a game day, 0.25..1 over an eight-day cycle (never a new moon, so nights keep their light). */
export const moonLit = (day: number): number => 0.625 + 0.375 * Math.cos((((day % 8) + 8) % 8) * (Math.PI / 4));
