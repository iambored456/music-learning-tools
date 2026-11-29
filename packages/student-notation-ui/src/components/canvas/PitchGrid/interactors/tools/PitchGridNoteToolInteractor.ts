import store from '@state/initStore.ts';
import { getNoteEndColumn } from '@mlt/types';
import { canPlaceIndividualSixteenth } from '@/rhythm/individualSixteenthPlacement.ts';
import audioPreviewService from '@services/audioPreviewService.ts';
import { triggerAdsrPlayhead } from '@components/audio/adsr/adsrPlayheadCanvas.ts';
import rhythmPlaybackService from '@services/rhythmPlaybackService.ts';
import { isNotePlayableAtColumn } from '@/utils/tonicColumnUtils.ts';
import type { CanvasSpaceColumn, PlacedNote } from '@mlt/types';

export interface PitchGridNoteToolState {
  activeNote: PlacedNote | null;
  lastDragRow: number | null;
  activePreviewPitches: string[];
}

export class PitchGridNoteToolInteractor {
  private dragStartShape: PlacedNote['shape'] = 'circle';
  handleExistingNoteMouseDown(
    colIndex: number,
    rowIndex: number,
    state: PitchGridNoteToolState,
    opts: {
      getPitchForRow: (rowIndex: number) => string | null;
    }
  ): { handled: boolean; state: PitchGridNoteToolState } {
    if (store.state.selectedTool !== 'note') {
      return { handled: false, state };
    }

    // Other voices must not intercept placement, even when their noteheads or
    // sustained tails cover the selected voice's new note.
    const existingNote = store.state.placedNotes.find(note =>
      !note.isDrum &&
      note.color === store.state.selectedNote?.color &&
      note.row === rowIndex &&
      colIndex >= note.startColumnIndex &&
      colIndex < getNoteEndColumn(note)
    );

    if (!existingNote) {
      return { handled: false, state };
    }

    const pitch = opts.getPitchForRow(rowIndex);
    if (!pitch) {
      return { handled: true, state };
    }

    const stamp = rhythmPlaybackService.getSixteenthStampAtPosition(colIndex, rowIndex);
    if (stamp && existingNote.shape !== 'diamond') {
      rhythmPlaybackService.playRhythmPattern(stamp.sixteenthStampId, pitch, existingNote.color, existingNote.shape, stamp);
      return {
        handled: true,
        state: {
          ...state,
          activePreviewPitches: [],
          activeNote: null,
          lastDragRow: null
        }
      };
    }

    this.dragStartShape = existingNote.shape;
    audioPreviewService.triggerAttack(pitch, existingNote.color, { kind: 'single', bypassThrottle: true });
    const pitchColor = store.state.fullRowData[rowIndex]?.hex || '#888888';
    const adsr = store.state.timbres[existingNote.color]?.adsr;
    if (adsr) {
      triggerAdsrPlayhead(existingNote.uuid, 'attack', pitchColor, adsr, existingNote.color);
    }

    return {
      handled: true,
      state: {
        ...state,
        activePreviewPitches: [pitch],
        activeNote: existingNote,
        lastDragRow: rowIndex
      }
    };
  }

  attemptPlaceNoteAt(
    colIndex: number,
    rowIndex: number,
    state: PitchGridNoteToolState,
    placementFillNoteIds: Set<string>,
    opts: {
      getPitchForRow: (rowIndex: number) => string | null;
    }
  ): { placed: boolean; state: PitchGridNoteToolState; shouldStartDragging: boolean } {
    if (store.state.selectedTool !== 'note') {
      return { placed: false, state, shouldStartDragging: false };
    }

    if (!isNotePlayableAtColumn(colIndex, store.state)) {
      return { placed: false, state, shouldStartDragging: false };
    }

    const selectedNote = store.state.selectedNote;
    if (!selectedNote) {
      return { placed: false, state, shouldStartDragging: false };
    }

    const { shape, color } = selectedNote;
    if (shape === 'diamond' && !canPlaceIndividualSixteenth(store.state, colIndex, rowIndex, color)) {
      return { placed: false, state, shouldStartDragging: false };
    }

    // For circle notes (2-column span), also check the second column.
    if (shape === 'circle' && !isNotePlayableAtColumn(colIndex + 1, store.state)) {
      return { placed: false, state, shouldStartDragging: false };
    }

    const defaultEndColumn = (shape === 'circle' ? colIndex + 1 : colIndex) as CanvasSpaceColumn;
    const newNote: Partial<PlacedNote> = {
      row: rowIndex,
      startColumnIndex: colIndex as CanvasSpaceColumn,
      endColumnIndex: defaultEndColumn,
      color,
      shape,
      ...(shape === 'diamond' ? { durationMicrobeats: 0.5 } : {}),
      isDrum: false
    };

    const addedNote = store.addNote(newNote);
    if (!addedNote) {
      return { placed: false, state, shouldStartDragging: false };
    }

    this.dragStartShape = addedNote.shape;
    const nextState: PitchGridNoteToolState = {
      ...state,
      activeNote: addedNote,
      lastDragRow: rowIndex
    };

    if (addedNote.uuid) {
      store.emit('noteInteractionStart', { noteId: addedNote.uuid, color: addedNote.color });
    }

    const pitch = opts.getPitchForRow(rowIndex);
    if (pitch) {
      if (addedNote.uuid) {
        placementFillNoteIds.add(addedNote.uuid);
        store.emit('noteAttack', { noteId: addedNote.uuid, color: addedNote.color });
      }

      nextState.activePreviewPitches = [pitch];
      audioPreviewService.triggerAttack(pitch, addedNote.color, { kind: 'single', bypassThrottle: true });

      const pitchColor = store.state.fullRowData[rowIndex]?.hex || '#888888';
      const adsr = store.state.timbres[addedNote.color]?.adsr;
      if (adsr) {
        triggerAdsrPlayhead(
          addedNote.uuid,
          'attack',
          pitchColor,
          adsr,
          addedNote.color
        );
      }

    }

    return { placed: true, state: nextState, shouldStartDragging: true };
  }

  handleActiveNoteDrag(
    colIndex: number,
    rowIndex: number,
    state: PitchGridNoteToolState,
    opts: {
      getPitchForRow: (rowIndex: number) => string | null;
    }
  ): PitchGridNoteToolState {
    const activeNote = state.activeNote;
    if (!activeNote) {
      return state;
    }

    const pitchChanged = rowIndex !== state.lastDragRow;
    const pitch = pitchChanged ? opts.getPitchForRow(rowIndex) : null;
    if (pitchChanged && !pitch) return state;

    const start = activeNote.startColumnIndex;
    const distance = Math.max(0, colIndex - start);
    if (this.dragStartShape === 'circle') {
      const end = (start + Math.max(1, Math.floor(distance))) as CanvasSpaceColumn;
      if (end !== activeNote.endColumnIndex) store.updateNoteTail(activeNote, end);
    } else {
      const shape = distance >= 1 ? 'circle'
        : distance >= 0.5 ? 'oval' : this.dragStartShape;
      const end = (start + Math.floor(distance)) as CanvasSpaceColumn;
      const duration = shape === 'diamond' ? 0.5 : end - start + 1;
      for (let offset = 0; offset < duration; offset += 0.5) {
        if (!canPlaceIndividualSixteenth(store.state, start + offset, rowIndex, activeNote.color, activeNote.uuid)) {
          return state;
        }
      }

      store.setNoteDuration(activeNote, shape, end);
    }

    if (!pitch) return state;
    if (state.activePreviewPitches.length > 0) {
      audioPreviewService.quickReleasePitches(state.activePreviewPitches, activeNote.color);
    }

    store.updateNoteRow(activeNote, rowIndex);
    const attacked = audioPreviewService.triggerAttack(pitch, activeNote.color, { kind: 'single' });
    const pitchColor = store.state.fullRowData[rowIndex]?.hex || '#888888';
    const adsr = store.state.timbres[activeNote.color]?.adsr;
    if (adsr) triggerAdsrPlayhead(activeNote.uuid, 'attack', pitchColor, adsr, activeNote.color);

    return {
      ...state,
      lastDragRow: rowIndex,
      activePreviewPitches: attacked ? [pitch] : state.activePreviewPitches
    };
  }
}
