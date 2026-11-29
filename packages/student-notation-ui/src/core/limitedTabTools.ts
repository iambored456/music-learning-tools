export const TAB_TOOL_GROUPS = {
  timbre: [
    { label: 'Tone and effects', tools: {
      tone: ['Tone presets', '[data-preset-tab="presets"], #presets-panel'],
      delay: ['Delay', '.position-control-group:has(#delay-position)'],
      vibrato: ['Vibrato', '.position-control-group:has(#vibrato-position)'],
      tremolo: ['Tremolo', '.position-control-group:has(#tremolo-position)']
    } },
    { label: 'Sound controls', tools: {
      filter: ['Harmonic filter', '#timbre-panel .filter-container'],
      envelope: ['ADSR envelope', '#timbre-panel .adsr-container'],
      waveform: ['Waveform', '#timbre-panel .control-section:has(.waveform-section)']
    } }
  ],
  chords: [
    { label: 'Harmony controls', tools: {
      intervals: ['Intervals', '#chords-panel .intervals-grid-section'],
      chordPosition: ['Position', '#chords-panel .unified-position-section'],
      chordPresets: ['Chord presets', '#chords-panel .chords-grid-section']
    } }
  ],
  pitch: [
    { label: 'Modes and labels', tools: {
      tonicModes: ['Tonic modes', '#mode-panel .modes-section'],
      pitchLabels: ['Pitch and octave labels', '#pitch-labels-toggle, #pitch-octave-labels-toggle'],
      degreeLabels: ['Degree labels', '#degree-visibility-toggle, #degree-mode-toggle'],
      focusColours: ['Focus Colours', '#mode-panel .focus-colours-container']
    } },
    { label: 'Drawing', tools: {
      arrow: ['Arrow', '#draw-arrow-controls'],
      text: ['Text', '#draw-text-controls'],
      marker: ['Marker', '#draw-marker-controls, #marker-shortcut-button']
    } },
    { label: 'Range controls', tools: {
      rangeWheels: ['Range wheels', '#range-panel .wheels-section'],
      rangePresets: ['Range presets', '#range-panel .presets-section']
    } }
  ],
  rhythm: [
    { label: 'Rhythm controls', tools: {
      tempo: ['Tempo', '.rhythm-tempo-container'],
      pickup: ['Pickup', '#general-stamps-panel .rhythm-structure-container'],
      modulation: ['Modulation', '#general-stamps-panel .modulation-container']
    } },
    { label: 'Stamps and beats', tools: {
      fourSixteenths: ['Four-sixteenth stamps', '[data-sixteenth-sub="four"], #sixteenth-stamps-four-toolbar-container'],
      threeSixteenths: ['Three-sixteenth stamps', '[data-sixteenth-sub="three"], #sixteenth-stamps-three-toolbar-container'],
      triplets: ['Triplet stamps', '[data-rhythm-stamp-tab="triplet"], #triplet-stamps-panel'],
      beats: ['Beat previews', '[data-rhythm-stamp-tab="beats"], #beats-stamps-panel']
    } }
  ]
} as const;

type ToolsInGroup<T> = T extends { tools: infer Tools } ? keyof Tools : never;
export type TabTool = ToolsInGroup<(typeof TAB_TOOL_GROUPS)[keyof typeof TAB_TOOL_GROUPS][number]>;
export const tabToolKeys = Object.values(TAB_TOOL_GROUPS).flatMap(groups =>
  groups.flatMap(group => Object.keys(group.tools))
) as TabTool[];
