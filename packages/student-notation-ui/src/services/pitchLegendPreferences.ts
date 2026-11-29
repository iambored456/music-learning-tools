import {
  createPitchLegendPalette,
  DEFAULT_PITCH_LEGEND_SETTINGS,
  normalizePitchLegendSettings,
  type PitchLegendPalette,
  type PitchLegendSettings
} from '../utils/pitchLegendPalette.ts';

const STORAGE_KEY = 'student-notation.pitch-legend';

function loadSettings(): PitchLegendSettings {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (saved) { return normalizePitchLegendSettings(JSON.parse(saved)); }
  } catch {
    // Storage can be unavailable or contain an invalid preference.
  }
  return { ...DEFAULT_PITCH_LEGEND_SETTINGS };
}

let settings: Readonly<PitchLegendSettings> = loadSettings();
let palette: PitchLegendPalette | undefined;

export function getPitchLegendSettings(): Readonly<PitchLegendSettings> {
  return settings;
}

export function getPitchLegendPalette(): PitchLegendPalette {
  return palette ??= createPitchLegendPalette(settings);
}

export function setPitchLegendSettings(next: PitchLegendSettings): Readonly<PitchLegendSettings> {
  const updated = normalizePitchLegendSettings(next);
  if (updated.minLightness === settings.minLightness && updated.maxLightness === settings.maxLightness
      && updated.perHueMaxChroma === settings.perHueMaxChroma) {
    return settings;
  }
  settings = updated;
  palette = undefined;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // The current session can still use the new palette.
  }
  return settings;
}
