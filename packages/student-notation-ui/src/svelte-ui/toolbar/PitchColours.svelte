<script lang="ts">
  import PitchGridController from '@components/canvas/PitchGrid/pitchGrid.ts';
  import { getPitchLegendSettings, setPitchLegendSettings } from '@services/pitchLegendPreferences.ts';
  import { PITCH_LEGEND_LIGHTNESS_STEP, type PitchLegendSettings } from '@utils/pitchLegendPalette.ts';

  let settings = $state.raw(getPitchLegendSettings());

  function update(change: Partial<PitchLegendSettings>): void {
    const next = setPitchLegendSettings({ ...settings, ...change });
    if (next !== settings) {
      settings = next;
      PitchGridController.render();
    }
  }
</script>

<h4 class="sidebar-section-header" id="pitch-colours-heading">Pitch Colours</h4>
<div class="controls" role="group" aria-labelledby="pitch-colours-heading">
  <label class="lightness">
    <span>L min (A0)</span>
    <span class="value" aria-hidden="true">{settings.minLightness.toFixed(3)}</span>
    <input
      type="range"
      min="0"
      max={settings.maxLightness}
      step={PITCH_LEGEND_LIGHTNESS_STEP}
      value={settings.minLightness}
      oninput={(event) => update({ minLightness: event.currentTarget.valueAsNumber })}
    />
  </label>
  <label class="lightness">
    <span>L max (C8)</span>
    <span class="value" aria-hidden="true">{settings.maxLightness.toFixed(3)}</span>
    <input
      type="range"
      min={settings.minLightness}
      max="1"
      step={PITCH_LEGEND_LIGHTNESS_STEP}
      value={settings.maxLightness}
      oninput={(event) => update({ maxLightness: event.currentTarget.valueAsNumber })}
    />
  </label>
  <label class="chroma">
    <input
      type="checkbox"
      checked={settings.perHueMaxChroma}
      onchange={(event) => update({ perHueMaxChroma: event.currentTarget.checked })}
    />
    Per-hue max chroma
  </label>
</div>

<style>
  .controls {
    display: grid;
    gap: var(--space-025);
  }

  .lightness {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
  }

  .lightness input {
    grid-column: 1 / -1;
    width: 100%;
    margin: 0;
  }

  .value {
    font-variant-numeric: tabular-nums;
  }

  .chroma {
    display: flex;
    align-items: center;
    gap: var(--space-025);
  }

  input {
    accent-color: var(--c-accent);
  }
</style>
