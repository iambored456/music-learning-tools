export interface PitchLegendSettings {
  minLightness: number;
  maxLightness: number;
  perHueMaxChroma: boolean;
}

export interface PitchLegendPalette {
  rows: readonly string[];
  aboveC8: string;
  belowA0: string;
}

export const DEFAULT_PITCH_LEGEND_SETTINGS: Readonly<PitchLegendSettings> = {
  minLightness: 0.400,
  maxLightness: 0.985,
  perHueMaxChroma: false
};

export const PITCH_LEGEND_LIGHTNESS_STEP = 0.005;

const SEMITONE_SPAN = 87;
const CHROMA_STEPS_PER_UNIT = 1000;
const MAX_CHROMA_TICK = 550;
const hueDirections = Array.from({ length: 360 }, (_, hue) => {
  const radians = hue * Math.PI / 180;
  return { cos: Math.cos(radians), sin: Math.sin(radians) };
});
const coarseHueDirections = hueDirections.filter((_, hue) => hue % 5 === 0);

const clampLightness = (lightness: number): number => Math.max(0, Math.min(1, lightness));

export function normalizePitchLegendSettings(value: unknown): PitchLegendSettings {
  const settings = value as Partial<PitchLegendSettings> | null;
  const normalizeLightness = (input: unknown, fallback: number): number =>
    typeof input === 'number' && Number.isFinite(input)
      ? Math.round(clampLightness(input) / PITCH_LEGEND_LIGHTNESS_STEP) / (1 / PITCH_LEGEND_LIGHTNESS_STEP)
      : fallback;
  const maxLightness = normalizeLightness(settings?.maxLightness, DEFAULT_PITCH_LEGEND_SETTINGS.maxLightness);
  const minLightness = normalizeLightness(settings?.minLightness, DEFAULT_PITCH_LEGEND_SETTINGS.minLightness);
  return {
    minLightness: Math.min(minLightness, maxLightness),
    maxLightness,
    perHueMaxChroma: settings?.perHueMaxChroma === true
  };
}

type HueDirection = (typeof hueDirections)[number];

function toLinearSrgb(lightness: number, chroma: number, { cos, sin }: HueDirection): [number, number, number] {
  const a = chroma * cos;
  const b = chroma * sin;
  const l = (lightness + 0.3963377773761749 * a + 0.2158037573099136 * b) ** 3;
  const m = (lightness - 0.1055613458156586 * a - 0.0638541728258133 * b) ** 3;
  const s = (lightness - 0.0894841775298119 * a - 1.2914855480194092 * b) ** 3;
  return [
    4.0767416360759574 * l - 3.3077115392580616 * m + 0.2309699031821044 * s,
    -1.2684379732850317 * l + 2.6097573492876887 * m - 0.3413193760026573 * s,
    -0.0041960761386756 * l - 0.7034186179359362 * m + 1.7076146940746117 * s
  ];
}

// Classroom Tools Oklch+ converts its L/C coordinates back to OKLCH for sRGB gamut tests.
const oklchChroma = Array.from({ length: MAX_CHROMA_TICK + 1 }, (_, tick) => {
  const chroma = tick / CHROMA_STEPS_PER_UNIT;
  return 0.34 * (chroma / (1 - chroma)) ** (1 / 0.87);
});

function maxChromaTick(lightness: number, hues: readonly HueDirection[], limit: number): number {
  const inGamut = (tick: number): boolean => hues.every(hue => {
    const [r, g, b] = toLinearSrgb(lightness, oklchChroma[tick]!, hue);
    return r >= 0 && r <= 1 && g >= 0 && g <= 1 && b >= 0 && b <= 1;
  });
  if (inGamut(limit)) { return limit; }
  let low = 0;
  let high = limit;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (inGamut(middle)) { low = middle; }
    else { high = middle; }
  }
  return low;
}

function encodeSrgb(linear: number): string {
  const srgb = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.round(clampLightness(srgb) * 255).toString(16).padStart(2, '0');
}

export function createPitchLegendPalette({
  minLightness,
  maxLightness,
  perHueMaxChroma
}: Readonly<PitchLegendSettings>): PitchLegendPalette {
  function colourAt(semitonesAboveA0: number): string {
    const lightness = clampLightness(minLightness + (maxLightness - minLightness) * (semitonesAboveA0 / SEMITONE_SPAN));
    if (lightness === 0) { return '#000000'; }
    if (lightness === 1) { return '#ffffff'; }
    const hue = (270 + semitonesAboveA0 * 30) % 360;
    const direction = hueDirections[hue]!;
    const oklchLightness = lightness ** (1 / 0.73);
    const tick = perHueMaxChroma
      ? maxChromaTick(oklchLightness, [direction], MAX_CHROMA_TICK)
      : maxChromaTick(oklchLightness, hueDirections, maxChromaTick(oklchLightness, coarseHueDirections, MAX_CHROMA_TICK));
    return '#' + toLinearSrgb(oklchLightness, oklchChroma[tick]!, direction).map(encodeSrgb).join('');
  }

  return {
    // Match the pitch grid's canonical ordering, from C8 down to A0.
    rows: Array.from({ length: SEMITONE_SPAN + 1 }, (_, row) => colourAt(SEMITONE_SPAN - row)),
    aboveC8: colourAt(SEMITONE_SPAN + 1),
    belowA0: colourAt(-1)
  };
}
