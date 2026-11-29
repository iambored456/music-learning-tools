// js/services/spacebarHandler.ts
import store from '@state/initStore.ts';
import SynthEngine from './initAudio.ts';
import { triggerAdsrPlayhead } from '@components/audio/adsr/adsrPlayheadCanvas.ts';
import { Note } from 'tonal';
import type { PlacedNote } from '@mlt/types';
import { isPitchAllowed, limitedAppOptions } from '@/core/limitedAppLink.ts';

interface TriggeredNotes {
  pitches: string[];
  rootNote: string;
  color: string;
  noteId?: string;
}

let spacebarPressed = false;
let currentSpacebarNote = 'C4';
let ghostNotePosition: { col: number; row: number } | null = null; // { col, row } when cursor is on pitchGrid
function createEmptyTriggeredNotes(): TriggeredNotes {
  return {
    pitches: [],
    rootNote: currentSpacebarNote,
    color: store.state.selectedNote?.color || '#000000'
  };
}

let triggeredNotes: TriggeredNotes = createEmptyTriggeredNotes();

function isKeyboardShortcutContextActive(): boolean {
  const activeElement = document.activeElement;
  if (!(activeElement instanceof HTMLElement)) {return true;}

  const tagName = activeElement.tagName.toLowerCase();
  if (['input', 'textarea', 'select'].includes(tagName)) {return false;}
  if (activeElement.isContentEditable) {return false;}
  return true;
}

/**
 * Gets the pitch (toneNote) for a placed note.
 * Uses globalRow for pitch lookup since fullRowData contains the complete gamut.
 * Falls back to note.row when a note does not have globalRow set.
 *
 * See src/utils/rowCoordinates.ts for coordinate system documentation.
 */
function getPitchForNote(note: PlacedNote): string {
  // Use globalRow for pitch lookup (fullRowData is never sliced)
  const rowIndex = note.globalRow ?? note.row;
  const rowData = store.state.fullRowData[rowIndex];
  return rowData ? rowData.toneNote : 'C4';
}

function updateSpacebarNote(): void {
  const lastPitchNote = store.state.placedNotes
    .slice()
    .reverse()
    .find(note => !note.isDrum);

  const fixedRange = limitedAppOptions?.pitchRange;
  const middleC = store.state.fullRowData.findIndex(row => row.toneNote === 'C4');
  const defaultRow = fixedRange ? Math.max(fixedRange.topIndex, Math.min(middleC, fixedRange.bottomIndex)) : middleC;
  currentSpacebarNote = lastPitchNote ? getPitchForNote(lastPitchNote) : (store.state.fullRowData[defaultRow]?.toneNote ?? 'C4');
}

// NEW: Helper function to get chord notes based on the current active chord shape
function getChordNotesFromIntervals(rootNote: string): string[] {
  const { activeChordIntervals } = store.state;
  if (!rootNote || !activeChordIntervals?.length) {return [];}

  return activeChordIntervals.map(interval => {
    const transposedNote = Note.transpose(rootNote, interval);
    return Note.simplify(transposedNote);
  });
}

export function initSpacebarHandler(): void {
  updateSpacebarNote();
  store.on('notesChanged', updateSpacebarNote);

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.code !== 'Enter' || spacebarPressed || e.repeat) {return;}
    if (!isKeyboardShortcutContextActive()) {return;}

    e.preventDefault();
    spacebarPressed = true;

    const toolColor = store.state.selectedNote?.color;

    // Determine which note(s) to play based on cursor position
    let noteToPlay: string | undefined;
    let pitchesToPlay: string[] = [];

    if (ghostNotePosition && toolColor) {
      // Case 1: Cursor is on pitchGrid - use ghost note position
      const rowData = store.state.fullRowData[ghostNotePosition.row];
      noteToPlay = rowData ? rowData.toneNote : currentSpacebarNote;

      const toolType = store.state.selectedTool;
      if (toolType === 'chord') {
        pitchesToPlay = getChordNotesFromIntervals(noteToPlay);
      } else {
        pitchesToPlay = [noteToPlay];
      }
    } else if (toolColor && currentSpacebarNote) {
      // Case 2: Cursor is off pitchGrid - use current spacebar note (original behavior)
      noteToPlay = currentSpacebarNote;
      const toolType = store.state.selectedTool;

      if (toolType === 'chord') {
        pitchesToPlay = getChordNotesFromIntervals(currentSpacebarNote);
      } else {
        pitchesToPlay = [currentSpacebarNote];
      }
    }

    if (limitedAppOptions?.pitchRange) {
      pitchesToPlay = pitchesToPlay.filter(pitch => {
        const midi = Note.midi(pitch);
        return midi !== null && isPitchAllowed(store.state.fullRowData.findIndex(row => row.midi === midi));
      });
    }

    if (pitchesToPlay.length > 0 && toolColor && noteToPlay) {
      // Store the triggered notes and metadata for proper release
      triggeredNotes = {
        pitches: [...pitchesToPlay],
        rootNote: noteToPlay,
        color: toolColor
      };

      pitchesToPlay.forEach(pitch => {
        (SynthEngine as { triggerAttack: (pitch: string, color: string) => void }).triggerAttack(pitch, toolColor);
      });

      // The ADSR visual uses the root note for a compact chord preview.
      const rowData = store.state.fullRowData.find(row => row.toneNote === noteToPlay);
      const pitchColor = rowData ? rowData.hex : '#888888';
      const timbre = store.state.timbres[toolColor];
      if (!timbre) {return;}
      const adsr = timbre.adsr;

      triggerAdsrPlayhead('spacebar', 'attack', pitchColor, adsr, toolColor);
      store.emit('spacebarPlayback', {
        note: noteToPlay,
        color: toolColor,
        isPlaying: true
      });

      // Emit noteAttack for animation service to track
      const noteId = `spacebar-${Date.now()}`;
      store.emit('noteAttack', { noteId, color: toolColor });

      // Store noteId for release
      triggeredNotes.noteId = noteId;
    }
  });

  document.addEventListener('keyup', (e: KeyboardEvent) => {
    if (e.code !== 'Enter' || !spacebarPressed) {return;}

    e.preventDefault();
    spacebarPressed = false;

    // Release the exact notes that were triggered on keydown
    const pitchesToRelease = triggeredNotes.pitches;
    if (!Array.isArray(pitchesToRelease) || pitchesToRelease.length === 0) {
      triggeredNotes = createEmptyTriggeredNotes();
      return;
    }

    const triggerColor = triggeredNotes.color;
    if (triggerColor) {
      pitchesToRelease.forEach(pitch => {
        (SynthEngine as { triggerRelease: (pitch: string, color: string) => void }).triggerRelease(pitch, triggerColor);
      });

      const rootNote = triggeredNotes.rootNote ?? currentSpacebarNote;
      const rowData = store.state.fullRowData.find(row => row.toneNote === rootNote);
      const pitchColor = rowData ? rowData.hex : '#888888';
      const triggerTimbre = store.state.timbres[triggerColor];
      if (!triggerTimbre) {
        triggeredNotes = createEmptyTriggeredNotes();
        return;
      }
      const adsr = triggerTimbre.adsr;

      triggerAdsrPlayhead('spacebar', 'release', pitchColor, adsr, triggerColor);
      store.emit('spacebarPlayback', {
        note: rootNote,
        color: triggerColor,
        isPlaying: false
      });

      // Emit noteRelease for animation service
      if (triggeredNotes.noteId) {
        store.emit('noteRelease', { noteId: triggeredNotes.noteId, color: triggerColor });
      }
    }

    // Clear triggered notes
    triggeredNotes = createEmptyTriggeredNotes();
  });

}

export function setDefaultSpacebarNote(note: string): void {
  currentSpacebarNote = note;
}

export function setGhostNotePosition(col: number, row: number): void {
  ghostNotePosition = { col, row };

  // Emit event for animation service if we have a ghost note and tool color
  const toolColor = store.state.selectedNote?.color;
  if (toolColor) {
    store.emit('ghostNoteUpdated', { color: toolColor });
  }
}

export function clearGhostNotePosition(): void {
  ghostNotePosition = null;

  // Emit event for animation service
  store.emit('ghostNoteCleared');
}
