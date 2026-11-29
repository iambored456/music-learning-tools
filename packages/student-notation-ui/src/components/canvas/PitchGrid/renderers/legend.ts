// js/components/Canvas/PitchGrid/renderers/legend.js
//
// Terminology note:
// This renderer draws the PitchGrid's pitch-to-Y-axis labels (left/right sidebars).
// Historically these were referred to as "legend" columns/canvases, but semantically they
// behave like the Y-axis of a graph: pitch -> Y, time -> X.
import store from '@state/initStore.ts'; // <-- UPDATED PATH
import { getColumnX, getRowY } from './rendererUtils.ts';
import { Scale, Note } from 'tonal';
import { getPlacedTonicSigns } from '@state/selectors.ts';
import logger from '@utils/logger.ts';
import { getCanvasPixelRatio, getLogicalCanvasHeight, getLogicalCanvasWidth } from '@utils/canvasDimensions.ts';
import type { PitchRowData } from '@mlt/types';
import { getLegendTotalWidthPx } from '@utils/legendSizing.ts';
import {
  resolveLegendTextLayout,
  snapToDevicePixel
} from './legendTextRendering.ts';
import { getSemanticTextColor } from '@services/typographyService.ts';
import { getPitchLegendPalette } from '@services/pitchLegendPreferences.ts';
import type { PitchLegendPalette } from '@utils/pitchLegendPalette.ts';

type ExtendedPitchRow = PitchRowData & { isDummy?: boolean };

interface LegendOptions {
  fullRowData: ExtendedPitchRow[];
  columnWidths: number[];
  cellWidth: number;
  cellHeight: number;
  colorMode?: string;
  showOctaveLabels?: boolean;
  zoomLevel?: number;
}

// Import MODE_NAMES for modal scale support
const MODE_NAMES = ['major', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'minor', 'locrian'] as const;

function stripOctaveSuffix(label: string): string {
  const withoutOctave = label.replace(/\d+$/, '');
  return withoutOctave.length > 0 ? withoutOctave : label;
}

function splitLegendLabel(label: string): { body: string; octave: string } {
  const octaveMatch = label.match(/\d+$/);
  const octave = octaveMatch?.[0] ?? '';
  return {
    body: octave ? label.slice(0, -octave.length) : label,
    octave
  };
}

function drawLegendText(
  ctx: CanvasRenderingContext2D,
  label: string,
  textX: number,
  textY: number,
  textAlpha: string,
  _pixelRatio: number,
  options: {
    font: string;
    outlineWidthPx: number;
  }
): void {
  if (textAlpha === '00') {
    return;
  }

  ctx.font = options.font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const alpha = Math.max(0, Math.min(1, Number.parseInt(textAlpha, 16) / 255));

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.lineWidth = options.outlineWidthPx;
  ctx.strokeStyle = getSemanticTextColor('notation-outline');
  ctx.strokeText(label, textX, textY);

  ctx.fillStyle = getSemanticTextColor('notation-inverse');
  ctx.fillText(label, textX, textY);
  ctx.restore();
}

function fillLegendCell(
  ctx: CanvasRenderingContext2D,
  x: number,
  centerY: number,
  width: number,
  height: number,
  pixelRatio: number
): void {
  if (!Number.isFinite(x) || !Number.isFinite(centerY) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return;
  }

  const ratio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
  const left = snapToDevicePixel(x, ratio);
  const right = snapToDevicePixel(x + width, ratio);
  const top = Math.floor((centerY - height / 2) * ratio) / ratio;
  const bottom = Math.ceil((centerY + height / 2) * ratio) / ratio;
  const snappedWidth = Math.max(0, right - left);
  const snappedHeight = Math.max(0, bottom - top);

  if (snappedWidth <= 0 || snappedHeight <= 0) {
    return;
  }

  ctx.fillRect(left, top, snappedWidth, snappedHeight);
}

function drawLegendEndCaps(
  ctx: CanvasRenderingContext2D,
  options: LegendOptions,
  startRow: number,
  endRow: number,
  x: number,
  columns: readonly ('A' | 'B')[],
  columnWidth: number,
  pixelRatio: number,
  palette: PitchLegendPalette
): void {
  const { fullRowData, cellHeight, colorMode } = options;
  const lastRow = fullRowData.length - 1;
  const ends = [
    { row: 0, step: -1, colour: colorMode === 'bw' ? '#ffffff' : palette.aboveC8 },
    { row: lastRow, step: 1, colour: colorMode === 'bw' ? '#000000' : palette.belowA0 }
  ];
  for (const { row, step, colour } of ends) {
    const pitch = fullRowData[row];
    if (row < startRow || row > endRow || !pitch || pitch.isBoundary || pitch.isDummy) { continue; }
    const column = columns.indexOf(pitch.column === 'A' ? 'B' : 'A');
    ctx.fillStyle = colour;
    fillLegendCell(ctx, x + column * columnWidth, getRowY(row + step, options), columnWidth, cellHeight, pixelRatio);
  }
}

// Helper function to extract tonic note from pitch at given row
function getTonicNoteFromRow(rowIndex: number, fullRowData: ExtendedPitchRow[]): string | null {
  const pitchEntry = fullRowData[rowIndex];
  if (!pitchEntry) {return null;}

  // Extract the base note name (without octave) from the pitch
  const pitch = pitchEntry.pitch;
  const noteWithoutOctave = pitch.replace(/\d+$/, ''); // Remove octave number

  // Handle enharmonic equivalents - take the first part if it's a slash notation
  const basePitch = noteWithoutOctave.includes('/') ?
    (noteWithoutOctave.split('/')[0] ?? noteWithoutOctave) :
    noteWithoutOctave;

  // Normalize flats and sharps for tonal library
  const normalizedPitch = basePitch.replace(/♭/g, 'b').replace(/♯/g, '#');

  return normalizedPitch;
}

// Helper function to get modal scale notes for a tonic
function getModalScaleNotes(tonicNote: string | null, tonicNumber?: number | null): string[] {
  if (!tonicNote || !tonicNumber) {return [];}

  // Map tonic number to mode name (tonicNumber is 1-indexed)
  const modeIndex = tonicNumber - 1;
  if (modeIndex < 0 || modeIndex >= MODE_NAMES.length) {
    logger.warn('LegendRenderer', `Invalid tonic number: ${tonicNumber}`, null, 'grid');
    return [];
  }

  const modeName = MODE_NAMES[modeIndex];

  try {
    const scaleQuery = `${tonicNote} ${modeName}`;
    const scale = Scale.get(scaleQuery);
    return scale.notes || [];
  } catch (error) {
    logger.warn('LegendRenderer', `Could not generate ${modeName} scale`, { tonic: tonicNote, error }, 'grid');
    return [];
  }
}

// Normalize notation used across the app into standard b/# spellings without octave numbers
function normalizeNoteName(note: string | null | undefined): string {
  if (!note) {return '';}

  return note
    .replace(/\d+$/, '') // strip octave
    .replace(/ƒT-/g, 'b')
    .replace(/ƒT_/g, '#')
    .replace(/サ-/g, 'b')
    .replace(/サ_/g, '#')
    .replace(/♭/g, 'b')
    .replace(/♯/g, '#');
}

// Build a lookup set for quick focus checks, including enharmonic equivalents
function buildFocusSet(scaleNotes: string[]): Set<string> {
  const focusSet = new Set<string>();

  scaleNotes.forEach(note => {
    const normalized = normalizeNoteName(note);
    if (!normalized) {return;}
    focusSet.add(normalized);

    try {
      const enharmonic = normalizeNoteName(Note.enharmonic(normalized));
      if (enharmonic) {
        focusSet.add(enharmonic);
      }
    } catch {
      // tonal can throw on unexpected spellings; ignore and continue
    }
  });

  return focusSet;
}

// Determine if a given legend row should be treated as focused
function isRowFocused(row: ExtendedPitchRow, focusSet: Set<string>): boolean {
  if (!focusSet.size) {return true;}

  const normalizedPitch = normalizeNoteName(row.toneNote || row.pitch);
  if (!normalizedPitch) {return false;}

  if (focusSet.has(normalizedPitch)) {return true;}

  try {
    const enharmonic = normalizeNoteName(Note.enharmonic(normalizedPitch));
    if (enharmonic && focusSet.has(enharmonic)) {
      return true;
    }
  } catch {
    // Ignore tonal parsing errors
  }

  // Support combined slash spellings just in case
  if (normalizedPitch.includes('/')) {
    return normalizedPitch.split('/').some(part => focusSet.has(part));
  }

  return false;
}

export function drawLegends(ctx: CanvasRenderingContext2D, options: LegendOptions, startRow: number, endRow: number): void {
  const { fullRowData, columnWidths, cellWidth, cellHeight, colorMode: rawColorMode } = options;
  const colorMode = rawColorMode ?? 'color';
  const palette = getPitchLegendPalette();
  const { sharp, flat } = store.state.accidentalMode;
  const { focusColours, showFrequencyLabels } = store.state;
  const showOctaveLabels = options.showOctaveLabels ?? true;
  const finalizeLabel = (value: string): string => showOctaveLabels ? value : stripOctaveSuffix(value);

  // Focus colours logic - union of all tonic scales
  let focusScale: string[] = [];
  let focusSet: Set<string> = new Set<string>();
  let tonicCount = 0;

  if (focusColours) {
    const tonics = getPlacedTonicSigns(store.state);
    tonicCount = tonics.length;
    const allNotes = new Set<string>();

    tonics.forEach(tonic => {
      const tonicNote = getTonicNoteFromRow(tonic.row, fullRowData);
      const scaleNotes = getModalScaleNotes(tonicNote, tonic.tonicNumber);
      scaleNotes.forEach(note => allNotes.add(note));
    });

    focusScale = Array.from(allNotes);
    focusSet = buildFocusSet(focusScale);
  }



  const processLabel = (
    label: string,
    _relevantScale: string[] = [],
    rowData: ExtendedPitchRow | null = null
  ): string | null => {
    // When Hz mode is on, optionally gate the numeric display to focus pitches
    if (showFrequencyLabels) {
      const focusGateActive = focusColours && focusSet.size > 0;
      const isScalePitch = rowData ? isRowFocused(rowData, focusSet) : false;

      if (focusGateActive && rowData && !isScalePitch) {
        // Non-focus pitches are hidden entirely when focus colours are active
        return null;
      }

      if (rowData && rowData.frequency) {
        return String(rowData.frequency);
      }
      return label;
    }

    // If no rowData provided, use the new direct field access
    if (!rowData) {
      // Fallback to old string parsing if rowData not available
      if (!label.includes('/')) {return finalizeLabel(label);}
      const octave = label.slice(-1);
      const pitches = label.substring(0, label.length - 1);
      const [flatName, sharpName] = pitches.split('/');

      if (sharp && flat) {return finalizeLabel(`${flatName}/${sharpName}${octave}`);}
      if (sharp) {return finalizeLabel(`${sharpName}${octave}`);}
      if (flat) {return finalizeLabel(`${flatName}${octave}`);}
      return finalizeLabel(`${sharpName}${octave}`);
    }

    // NEW: Use direct field access from expanded pitchData structure
    const { flatName, sharpName, isAccidental } = rowData;

    // For natural notes, flatName === sharpName === pitch
    if (!isAccidental) {
      return finalizeLabel(flatName); // or sharpName, they're identical for naturals
    }

    // Accidental button logic
    let result;
    if (sharp && flat) {result = rowData.pitch;} // Combined notation like 'Bb/A#7'
    else if (sharp && !flat) {result = sharpName;} // e.g., 'A#7'
    else if (flat && !sharp) {result = flatName;} // e.g., 'Bb7'
    else {result = sharpName;} // Default fallback

    return finalizeLabel(result);
  };

  const isAccidentalHidden = (): boolean => !sharp && !flat;

  function drawLegendColumn(startCol: number, columnsOrder: readonly ('A' | 'B')[]): void {
    const xStart = getColumnX(startCol, options);
    // Legend columns have fixed width (not in columnWidths after Step 1)
    // Total legend width, split 50/50 between columns A and B
    const totalLegendWidth = getLegendTotalWidthPx(cellWidth, cellHeight);
    const colWidthsPx = [totalLegendWidth / 2, totalLegendWidth / 2];
    let cumulativeX = xStart;
    const pixelRatio = getCanvasPixelRatio(ctx.canvas);
    const snap = (value: number): number => snapToDevicePixel(value, pixelRatio);

    drawLegendEndCaps(ctx, options, startRow, endRow, xStart, columnsOrder, totalLegendWidth / 2, pixelRatio, palette);

    let filteredCount = 0;
    let totalCount = 0;

    columnsOrder.forEach((colLabel: 'A' | 'B', colIndex: number) => {
      const colWidth = colWidthsPx[colIndex] ?? 0;
      // Only process rows within the visible viewport bounds
      for (let rowIndex = startRow; rowIndex <= endRow; rowIndex++) {
        const row: ExtendedPitchRow | undefined = fullRowData[rowIndex];
        // Hide boundary padding rows (top/bottom) from the legends.
        if (!row || row.isDummy || row.isBoundary) {continue;}

        if (row.column === colLabel) {
          const y = getRowY(rowIndex, options);
          const isAccidental = row.isAccidental ?? row.pitch.includes('/');
          const shouldHideAccidental = !showFrequencyLabels && isAccidental && isAccidentalHidden();

          const isFocused = isRowFocused(row, focusSet);

          const pitchToDraw = processLabel(row.pitch, focusScale, row);
          if (pitchToDraw === null) {
            continue;
          }

          let bgColor = colorMode === 'bw' ? '#ffffff' : (palette.rows[rowIndex] ?? '#ffffff');
          if (focusColours && focusSet.size > 0 && !isFocused && !showFrequencyLabels) {
            bgColor = '#ffffff';
          }

          let textAlpha = 'FF';
          if (shouldHideAccidental) {
            textAlpha = '00';
          } else if (focusColours && focusSet.size > 0 && !isFocused) {
            textAlpha = '00';
          }

          ctx.fillStyle = shouldHideAccidental ? 'rgba(255,255,255,0)' : bgColor;
          fillLegendCell(ctx, cumulativeX, y, colWidth, cellHeight, pixelRatio);

          const textLayout = resolveLegendTextLayout(ctx, pitchToDraw, {
            cellHeight,
            colWidth,
            pixelRatio
          });

          const textX = snap(cumulativeX + colWidth / 2);
          const textY = snap(y);

          drawLegendText(ctx, pitchToDraw, textX, textY, textAlpha, pixelRatio, {
            font: textLayout.font,
            outlineWidthPx: textLayout.outlineWidthPx
          });

          if (focusColours && focusSet.size > 0) {
            totalCount += 1;
            if (!isFocused) {filteredCount += 1;}
          }
        }
      }
      cumulativeX += colWidth;
    });

    if (focusColours && focusSet.size > 0) {
      logger.debug('LegendRenderer', 'Focus filter summary', {
        side: startCol === 0 ? 'left' : 'right',
        startCol,
        relevantScale: focusScale,
        totalLabels: totalCount,
        filteredLabels: filteredCount
      }, 'grid');
    }
  }


  drawLegendColumn(0, ['B', 'A'] as const);
  // Right legend starts after all musical columns
  drawLegendColumn(columnWidths.length, ['A', 'B'] as const);
}

/**
 * Draws legends to separate left and right canvas contexts.
 * This is the new approach that renders legends independently from the main grid.
 */
export function drawLegendsToSeparateCanvases(
  leftCtx: CanvasRenderingContext2D | null,
  rightCtx: CanvasRenderingContext2D | null,
  options: LegendOptions,
  startRow: number,
  endRow: number
): void {
  const { fullRowData, columnWidths, cellWidth, cellHeight, colorMode: rawColorMode } = options;
  const colorMode = rawColorMode ?? 'color';
  const palette = getPitchLegendPalette();
  const { sharp, flat } = store.state.accidentalMode;
  const { focusColours, showFrequencyLabels } = store.state;
  const showOctaveLabels = options.showOctaveLabels ?? true;
  const finalizeLabel = (value: string): string => showOctaveLabels ? value : stripOctaveSuffix(value);

  const logCoverage = (ctx: CanvasRenderingContext2D, side: 'left' | 'right'): void => {
    void ctx;
    void side;
  };

  // Focus colours logic - union of all tonic scales
  let focusScale: string[] = [];
  let focusSet: Set<string> = new Set<string>();
  let tonicCount = 0;

  if (focusColours) {
    const tonics = getPlacedTonicSigns(store.state);
    tonicCount = tonics.length;
    const allNotes = new Set<string>();

    if (!tonics.length) {
      logger.info('LegendRenderer', 'Focus Colours ON but no tonic placements found', null, 'grid');
    }

    tonics.forEach(tonic => {
      const tonicNote = getTonicNoteFromRow(tonic.row, fullRowData);
      const scaleNotes = getModalScaleNotes(tonicNote, tonic.tonicNumber);
      logger.debug('LegendRenderer', 'Focus Colours tonic scale', {
        tonicNote,
        tonicNumber: tonic.tonicNumber,
        scaleNotes
      }, 'grid');
      scaleNotes.forEach(note => allNotes.add(note));
    });

    focusScale = Array.from(allNotes);
    logger.debug('LegendRenderer', 'Focus Colours combined scale', { focusScale }, 'grid');

    focusSet = buildFocusSet(focusScale);
  }

  const processLabel = (
    label: string,
    _relevantScale: string[] = [],
    rowData: ExtendedPitchRow | null = null
  ): string | null => {
    // When Hz mode is on, optionally gate the numeric display to focus pitches
    if (showFrequencyLabels) {
      const focusGateActive = focusColours && focusSet.size > 0;
      const isScalePitch = rowData ? isRowFocused(rowData, focusSet) : false;

      if (focusGateActive && rowData && !isScalePitch) {
        // Non-focus pitches are hidden entirely when focus colours are active
        return null;
      }

      if (rowData && rowData.frequency) {
        return String(rowData.frequency);
      }
      return label;
    }

    // If no rowData provided, use the new direct field access
    if (!rowData) {
      // Fallback to old string parsing if rowData not available
      if (!label.includes('/')) {return finalizeLabel(label);}
      const octave = label.slice(-1);
      const pitches = label.substring(0, label.length - 1);
      const [flatName, sharpName] = pitches.split('/');

      if (sharp && flat) {return finalizeLabel(`${flatName}/${sharpName}${octave}`);}
      if (sharp) {return finalizeLabel(`${sharpName}${octave}`);}
      if (flat) {return finalizeLabel(`${flatName}${octave}`);}
      return finalizeLabel(`${sharpName}${octave}`);
    }

    // NEW: Use direct field access from expanded pitchData structure
    const { flatName, sharpName, isAccidental } = rowData;

    // For natural notes, flatName === sharpName === pitch
    if (!isAccidental) {
      return finalizeLabel(flatName); // or sharpName, they're identical for naturals
    }

    // Accidental button logic
    let result;
    if (sharp && flat) {result = rowData.pitch;} // Combined notation like 'Bb/A#7'
    else if (sharp && !flat) {result = sharpName;} // e.g., 'A#7'
    else if (flat && !sharp) {result = flatName;} // e.g., 'Bb7'
    else {result = sharpName;} // Default fallback

    return finalizeLabel(result);
  };

  const isAccidentalHidden = (): boolean => !sharp && !flat;

  const clearLegend = (ctx: CanvasRenderingContext2D): void => {
    const canvasWidth = getLogicalCanvasWidth(ctx.canvas);
    const canvasHeight = getLogicalCanvasHeight(ctx.canvas);

    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  };

  function drawSingleLegend(
    ctx: CanvasRenderingContext2D,
    startCol: number,
    columnsOrder: readonly ('A' | 'B')[],
    relevantScale: string[]
  ): void {
    // After Phase 8: Legend columns have fixed width, split 50/50 between A and B
    // Total legend width for both columns combined
    const totalLegendWidth = getLegendTotalWidthPx(cellWidth, cellHeight);
    const colWidthsPx = [totalLegendWidth / 2, totalLegendWidth / 2];
    const pixelRatio = getCanvasPixelRatio(ctx.canvas);
    const snap = (value: number): number => snapToDevicePixel(value, pixelRatio);

    drawLegendEndCaps(ctx, options, startRow, endRow, 0, columnsOrder, totalLegendWidth / 2, pixelRatio, palette);

    let cumulativeX = 0; // Start at 0 for separate canvas
    let filteredCount = 0;
    let totalCount = 0;

    columnsOrder.forEach((colLabel: 'A' | 'B', colIndex: number) => {
      const colWidth = colWidthsPx[colIndex] ?? 0;

      for (let rowIndex = startRow; rowIndex <= endRow; rowIndex++) {
        const row: ExtendedPitchRow | undefined = fullRowData[rowIndex];
        if (!row || row.isDummy) {continue;}

        if (row.column === colLabel) {
          const y = getRowY(rowIndex, options);

          const isAccidental = row.isAccidental ?? row.pitch.includes('/');
          const shouldHideAccidental = !showFrequencyLabels && isAccidental && isAccidentalHidden();

          const isFocused = isRowFocused(row, focusSet);

          const pitchToDraw = processLabel(row.pitch, relevantScale, row);
          if (pitchToDraw === null) {
            continue;
          }

          // BOUNDARY ROW DETECTION
          // Boundary rows are visual-only padding rows (e.g., the top boundary used to show C8's top half-cell).
          // Their backgrounds render normally, but text labels are hidden (textAlpha='00').
          const isBoundaryRow = Boolean(row.isBoundary);

          let bgColor = colorMode === 'bw' ? '#ffffff' : (palette.rows[rowIndex] ?? '#ffffff');
          if (focusColours && focusSet.size > 0 && !isFocused && !showFrequencyLabels) {
            bgColor = '#ffffff';
          }

          // Hide text for boundary rows, hidden accidentals, and unfocused rows when using focus colours.
          const textAlpha = (shouldHideAccidental || isBoundaryRow)
            ? '00'
            : (focusColours && focusSet.size > 0 && !isFocused ? '00' : 'FF');

          const textLayout = resolveLegendTextLayout(ctx, pitchToDraw, {
            cellHeight,
            colWidth,
            pixelRatio
          });

          if (focusColours && focusSet.size > 0) {
            totalCount += 1;
            if (!isFocused) {filteredCount += 1;}
          }

          ctx.fillStyle = shouldHideAccidental ? 'rgba(255,255,255,0)' : bgColor;
          fillLegendCell(ctx, cumulativeX, y, colWidth, cellHeight, pixelRatio);

          const textX = snap(cumulativeX + colWidth / 2);
          const textY = snap(y);

          drawLegendText(ctx, pitchToDraw, textX, textY, textAlpha, pixelRatio, {
            font: textLayout.font,
            outlineWidthPx: textLayout.outlineWidthPx
          });
        }
      }
      cumulativeX += colWidth;
    });

    if (focusColours && focusSet.size > 0) {
      logger.debug('LegendRenderer', 'Focus filter summary (separate)', {
        side: startCol === 0 ? 'left' : 'right',
        startCol,
        relevantScale,
        totalLabels: totalCount,
        filteredLabels: filteredCount
      }, 'grid');
    }
  }

  // Draw left legend if context is available
  if (leftCtx) {
    clearLegend(leftCtx);
    drawSingleLegend(leftCtx, 0, ['B', 'A'] as const, focusScale);
  }

  // Draw right legend if context is available
  if (rightCtx) {
    // Right legend starts after all musical columns
    clearLegend(rightCtx);
    drawSingleLegend(rightCtx, columnWidths.length, ['A', 'B'] as const, focusScale);
  }
}
