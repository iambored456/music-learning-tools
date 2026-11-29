import type { PitchRange } from '@mlt/types';
import { TAB_TOOL_GROUPS, tabToolKeys, type TabTool } from './limitedTabTools.ts';

export const MAIN_TABS = { timbre: 'Timbre', chords: 'Chords', pitch: 'Pitch', rhythm: 'Rhythm' } as const;
export const DRUM_ROWS = { H: 'High (H)', M: 'Middle (M)', L: 'Low (L)' } as const;
export const NOTE_SHAPES = { circle: 'Quarters', oval: 'Eighths', diamond: 'Sixteenths' } as const;

export type MainTab = keyof typeof MAIN_TABS;
export type DrumRow = keyof typeof DRUM_ROWS;
export type NoteShape = keyof typeof NOTE_SHAPES;
export type VoiceCount = 1 | 2 | 3 | 4;
export const NOTE_VOICES = [
  { color: '#44bcef', name: 'Blue' },
  { color: '#d293e0', name: 'Purple' },
  { color: '#ee9561', name: 'Orange' },
  { color: '#81c273', name: 'Green' }
] as const;

const PARAM = 'limited';
const PIANO_PITCH_COUNT = 88;

export interface LimitedAppOptions {
  tabs: MainTab[];
  drums: DrumRow[];
  notes: NoteShape[];
  pitchRange: PitchRange | null;
  startingPitchRange?: PitchRange;
  disabledTools?: TabTool[];
  voiceCount?: VoiceCount;
}

export function optionKeys<T extends string>(labels: Record<T, string>): T[] {
  return Object.keys(labels) as T[];
}

export function defaultLimitedAppOptions(): LimitedAppOptions {
  return {
    tabs: optionKeys(MAIN_TABS),
    drums: optionKeys(DRUM_ROWS),
    notes: optionKeys(NOTE_SHAPES),
    pitchRange: null
  };
}

export function createLimitedAppLink(base: string, options: LimitedAppOptions): string {
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  const { tabs, drums, notes, pitchRange, startingPitchRange, disabledTools, voiceCount = 4 } = options;
  const range = pitchRange ? [pitchRange.topIndex, pitchRange.bottomIndex] : null;
  const payload = startingPitchRange && !pitchRange
    ? [3, tabs, drums, notes, null, disabledTools ?? [], voiceCount, [startingPitchRange.topIndex, startingPitchRange.bottomIndex]]
    : disabledTools?.length || voiceCount !== 4
      ? [2, tabs, drums, notes, range, disabledTools ?? [], voiceCount]
      : [1, tabs, drums, notes, range];
  url.searchParams.set(PARAM, JSON.stringify(payload));
  return url.href;
}

function isSerializedRange(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every(Number.isInteger)
    && value[0] >= 0 && value[1] < PIANO_PITCH_COUNT && value[0] <= value[1];
}

export function readLimitedAppLink(search: string): LimitedAppOptions | null {
  const value = new URLSearchParams(search).get(PARAM);
  if (!value || value.length > 900) { return null; }
  try {
    const payload: unknown = JSON.parse(value);
    if (!Array.isArray(payload) || !((payload[0] === 1 && payload.length === 5)
      || (payload[0] === 2 && payload.length === 7)
      || (payload[0] === 3 && payload.length === 8))) { return null; }
    const [version, tabs, drums, notes, range, disabledTools = [], voiceCount = 4, startingRange] = payload;
    const filters = [[tabs, MAIN_TABS], [drums, DRUM_ROWS], [notes, NOTE_SHAPES]] as const;
    if (filters.some(([entries, labels]) => !Array.isArray(entries)
      || entries.some(entry => typeof entry !== 'string' || !Object.hasOwn(labels, entry)))) {
      return null;
    }
    if (range !== null && !isSerializedRange(range)) { return null; }
    if (version === 3 && (range !== null || !isSerializedRange(startingRange))) { return null; }
    if (!Array.isArray(disabledTools) || disabledTools.some(tool => !tabToolKeys.includes(tool))
      || ![1, 2, 3, 4].includes(voiceCount)) { return null; }
    return {
      tabs: optionKeys(MAIN_TABS).filter(tab => tabs.includes(tab)),
      drums: optionKeys(DRUM_ROWS).filter(row => drums.includes(row)),
      notes: optionKeys(NOTE_SHAPES).filter(note => notes.includes(note)),
      pitchRange: range ? { topIndex: range[0], bottomIndex: range[1] } : null,
      ...(version === 3 ? { startingPitchRange: { topIndex: startingRange[0], bottomIndex: startingRange[1] } } : {}),
      ...(disabledTools.length ? { disabledTools: tabToolKeys.filter(tool => disabledTools.includes(tool)) } : {}),
      ...(voiceCount !== 4 ? { voiceCount } : {})
    };
  } catch {
    return null;
  }
}

export const limitedAppOptions = readLimitedAppLink(globalThis.location?.search ?? '');
export const drumRowOrder: readonly DrumRow[] = optionKeys(DRUM_ROWS);
export const enabledDrumRows: readonly DrumRow[] = limitedAppOptions?.drums ?? drumRowOrder;
export const enabledNoteVoices = NOTE_VOICES.slice(0, limitedAppOptions?.voiceCount ?? NOTE_VOICES.length);

export function isTabToolEnabled(tool: TabTool): boolean {
  if (limitedAppOptions?.disabledTools?.includes(tool)) { return false; }
  if (tool === 'beats') { return enabledDrumRows.length > 0; }
  if (tool === 'rangeWheels' || tool === 'rangePresets') { return !limitedAppOptions?.pitchRange; }
  return true;
}

export const enabledMainTabs = (limitedAppOptions?.tabs ?? optionKeys(MAIN_TABS)).filter(tab =>
  TAB_TOOL_GROUPS[tab].some(group => Object.keys(group.tools).some(tool => isTabToolEnabled(tool as TabTool)))
);

export function isPitchAllowed(row: number): boolean {
  const range = limitedAppOptions?.pitchRange;
  return !range || (row >= range.topIndex && row <= range.bottomIndex);
}

export function applyLimitedAppControls(root: HTMLElement): void {
  if (!limitedAppOptions) { return; }
  const { drums, notes, pitchRange } = limitedAppOptions;
  const hide = (selector: string): void => {
    root.querySelectorAll<HTMLElement>(selector).forEach(element => {
      element.hidden = true;
      element.inert = true;
      element.dataset['limitedHidden'] = '';
    });
  };

  for (const tab of optionKeys(MAIN_TABS)) {
    if (!enabledMainTabs.includes(tab)) { hide(`.tab-button[data-tab="${tab}"], #${tab}-panel`); }
    for (const group of TAB_TOOL_GROUPS[tab]) {
      for (const [tool, [, selector]] of Object.entries(group.tools)) {
        if (!isTabToolEnabled(tool as TabTool)) { hide(selector); }
      }
    }
  }
  for (const note of optionKeys(NOTE_SHAPES)) {
    if (!notes.includes(note)) { hide(`.note[data-type="${note}"]`); }
  }
  for (const { color } of NOTE_VOICES.slice(enabledNoteVoices.length)) {
    hide(`.note[data-color="${color}"]`);
  }
  if (enabledMainTabs.length < 2) { hide('#mobile-tab-prev, #mobile-tab-next'); }
  if (enabledMainTabs.length === 0) { hide('#mobile-tab-chip, #toolbar-secondary'); }
  if (!enabledMainTabs.includes('pitch')) { hide('#marker-shortcut-button'); }
  if (drums.length === 0) { hide('#drum-grid-wrapper, #hide-drumgrid-toggle, label:has(#print-drums)'); }
  if (!isTabToolEnabled('rangeWheels')) { hide('#grid-zoom-in, #grid-zoom-out'); }
  if (pitchRange) { hide('.print-option-row:has(#print-pitch-range)'); }
  const none = (...tools: TabTool[]): boolean => tools.every(tool => !isTabToolEnabled(tool));
  if (none('delay', 'vibrato', 'tremolo')) { hide('[data-preset-tab="effects"], #effects-panel'); }
  if (none('tone', 'delay', 'vibrato', 'tremolo')) { hide('#timbre-panel .preset-effects-container'); }
  if (none('tonicModes', 'pitchLabels', 'degreeLabels', 'focusColours')) { hide('#mode-panel'); }
  if (none('pitchLabels', 'degreeLabels', 'focusColours')) { hide('#mode-panel .degrees-section'); }
  if (!isTabToolEnabled('pitchLabels') || !isTabToolEnabled('degreeLabels')) { hide('#mode-panel .pitch-label-divider'); }
  if (none('arrow', 'text', 'marker')) { hide('#draw-panel'); }
  if (none('rangeWheels', 'rangePresets')) { hide('#range-panel'); }
  if (none('fourSixteenths', 'threeSixteenths')) { hide('[data-rhythm-stamp-tab="sixteenth"], #sixteenth-stamps-panel'); }
  if (none('fourSixteenths', 'threeSixteenths', 'triplets', 'beats')) { hide('#rhythm-panel .rhythm-stamp-tabs-container'); }
  if (none('pickup', 'modulation')) { hide('#general-stamps-panel .rhythm-controls-content-box'); }
  if (none('tempo', 'pickup', 'modulation')) { hide('#general-stamps-panel'); }
  hide('#import-button, .sidebar-container:has(#take-to-singing-trainer-button), [data-svelte-component="limited-app-link"]');
}
