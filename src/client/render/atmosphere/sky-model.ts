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
    out.lightIntensity = 0.3 * smooth(0, 0.3, MOON_TAKEOVER - elevation);
  } else {
    mixHex(out.light, 0xff9a52, 0xfff3de, smooth(0, 0.45, elevation));
    out.lightIntensity = 1.65 * smooth(MOON_TAKEOVER, 0.4, elevation);
  }

  mixHex(out.ambientSky, 0x4d63a6, 0xc3dcff, day);
  out.ambientSky.r += (out.horizon.r - out.ambientSky.r) * 0.25;
  out.ambientSky.g += (out.horizon.g - out.ambientSky.g) * 0.25;
  out.ambientSky.b += (out.horizon.b - out.ambientSky.b) * 0.25;
  mixHex(out.ambientGround, 0x1a1e2c, 0x8a7a5a, day);
  out.ambientIntensity = 0.5 + 0.6 * day;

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

/**
 * Weather over the sky: darken and grey the colours by `dim` (0..1), then pull them towards the
 * weather's tint (0xRRGGBB) by `tintAmount`. The tint is scaled by daylight so nights stay dark.
 */
export function applyWeatherToSky(sky: SkyColors, dim: number, tint: number, tintAmount: number): SkyColors {
  const t = setHex(tA, tint);
  const level = 0.1 + 0.9 * sky.daylight;
  for (const c of [sky.zenith, sky.horizon]) {
    const grey = (c.r + c.g + c.b) / 3;
    const k = dim * 0.75;
    const scale = 1 - dim * 0.5;
    c.r = (c.r + (grey - c.r) * k) * scale;
    c.g = (c.g + (grey - c.g) * k) * scale;
    c.b = (c.b + (grey - c.b) * k) * scale;
    const amount = c === sky.horizon ? tintAmount : tintAmount * 0.7;
    c.r += (t.r * level * (1 - dim * 0.35) - c.r) * amount;
    c.g += (t.g * level * (1 - dim * 0.35) - c.g) * amount;
    c.b += (t.b * level * (1 - dim * 0.35) - c.b) * amount;
  }
  sky.lightIntensity *= 1 - dim * 0.78;
  sky.ambientIntensity *= 1 - dim * 0.3;
  sky.glowAmount *= 1 - dim;
  const shade = 1 - dim * 0.55;
  for (const c of [sky.cloudTop, sky.cloudBottom]) {
    const grey = (c.r + c.g + c.b) / 3;
    c.r = (c.r + (grey - c.r) * dim) * shade;
    c.g = (c.g + (grey - c.g) * dim) * shade;
    c.b = (c.b + (grey - c.b) * dim) * shade;
  }
  return sky;
}
