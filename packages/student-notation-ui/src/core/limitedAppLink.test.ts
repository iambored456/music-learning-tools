import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLimitedAppLink, defaultLimitedAppOptions, readLimitedAppLink } from './limitedAppLink.ts';

const page = 'https://example.test/music-learning-tools/student-notation/?old=1#fragment';
const limits = {
  tabs: ['rhythm'],
  drums: ['M'],
  notes: ['oval'],
  pitchRange: { topIndex: 43, bottomIndex: 43 }
} satisfies Parameters<typeof createLimitedAppLink>[1];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('limited Student Notation links', () => {
  it('round-trips a nested deployment path, a one-pitch range and independently enabled tools', () => {
    const url = new URL(createLimitedAppLink(page, limits));
    expect(url.pathname).toBe('/music-learning-tools/student-notation/');
    expect(url.searchParams.has('old')).toBe(false);
    expect(url.hash).toBe('');
    expect(readLimitedAppLink(url.search)).toEqual(limits);
  });

  it('round-trips an empty set of tools and distinguishes it from a regular app URL', () => {
    const options = { ...defaultLimitedAppOptions(), tabs: [], drums: [], notes: [] };
    expect(readLimitedAppLink(new URL(createLimitedAppLink(page, options)).search)).toEqual(options);
    expect(readLimitedAppLink('?old=1')).toBeNull();
  });

  it('round-trips subtab restrictions and voice count while older links retain their defaults', () => {
    const options = { ...limits, disabledTools: ['tempo', 'pickup'] as const, voiceCount: 2 as const };
    const expanded = { ...options, disabledTools: [...options.disabledTools] };
    expect(readLimitedAppLink(new URL(createLimitedAppLink(page, expanded)).search)).toEqual(expanded);
    expect(readLimitedAppLink(new URLSearchParams({ limited: '[1,["rhythm"],["M"],["oval"],[43,43]]' }).toString())).toEqual(limits);
  });

  it.each([
    '[2,[],[],[],null]',
    '[2,[],[],[],null,["unknown"],2]',
    '[2,[],[],[],null,[],0]',
    '[3,[],[],[],[20,30],[],4,[20,30]]',
    '[3,[],[],[],null,[],4,[87,88]]',
    '[1,["unknown"],[],[],null]',
    '[1,[],["__proto__"],[],null]',
    '[1,[],[],[],[0,88]]',
    '[1,[],[],[],[9,8]]'
  ])('ignores an unsupported configuration %s', payload => {
    expect(readLimitedAppLink(new URLSearchParams({ limited: payload }).toString())).toBeNull();
  });

  it('enforces the selected note tool and fixed range without using ordinary score storage', async () => {
    const url = new URL(createLimitedAppLink(page, limits));
    const storage = { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('location', url);
    vi.stubGlobal('localStorage', storage);
    vi.resetModules();
    const { default: store } = await import('../state/initStore.ts');
    const { enabledDrumRows, isTabToolEnabled } = await import('./limitedAppLink.ts');

    expect(enabledDrumRows).toEqual(['M']);
    expect(isTabToolEnabled('rangeWheels')).toBe(false);
    expect(isTabToolEnabled('rangePresets')).toBe(false);
    expect(store.state.pitchRange).toEqual(limits.pitchRange);
    store.setPitchRange({ topIndex: 0, bottomIndex: 87 });
    expect(store.state.pitchRange).toEqual(limits.pitchRange);
    store.setSelectedNote('circle', '#44bcef');
    expect(store.state.selectedNote.shape).toBe('oval');
    expect(store.addNote({ row: limits.pitchRange.topIndex + 1 })).toBeNull();
    expect(storage.getItem).toHaveBeenCalledWith(expect.stringMatching(/^limited:.*:studentNotationState$/));
    expect(storage.getItem).not.toHaveBeenCalledWith('studentNotationState');
  });

  it('applies nested Rhythm limits and exposes only the first two voice colours', async () => {
    vi.stubGlobal('location', new URL(createLimitedAppLink(page, {
      ...limits, disabledTools: ['modulation', 'fourSixteenths'], voiceCount: 2
    })));
    vi.stubGlobal('localStorage', { getItem: () => null });
    vi.resetModules();
    const { applyLimitedAppControls, enabledNoteVoices } = await import('./limitedAppLink.ts');
    const { default: store } = await import('../state/initStore.ts');
    const query = vi.fn(() => []);
    applyLimitedAppControls({ querySelectorAll: query } as unknown as HTMLElement);

    expect(query).toHaveBeenCalledWith('#general-stamps-panel .modulation-container');
    expect(query).toHaveBeenCalledWith('[data-sixteenth-sub="four"], #sixteenth-stamps-four-toolbar-container');
    expect(query).not.toHaveBeenCalledWith('[data-rhythm-stamp-tab="sixteenth"], #sixteenth-stamps-panel');
    expect(query).toHaveBeenCalledWith('.note[data-color="#81c273"]');
    expect(enabledNoteVoices.map(voice => voice.name)).toEqual(['Blue', 'Purple']);
    store.setSelectedNote('oval', '#81c273');
    expect(store.state.selectedNote.color).toBe('#44bcef');
    store.setSelectedNote('oval', '#d293e0');
    expect(store.state.selectedNote.color).toBe('#d293e0');
    store.setSelectedTool('note');
    store.setSelectedTool('modulation');
    expect(store.state.selectedTool).toBe('note');
    store.setSelectedTool('sixteenthThreeStamp');
    expect(store.state.selectedTool).toBe('sixteenthThreeStamp');
  });

  it('opens in the selected editable range and allows the recipient to change it', async () => {
    const options = {
      ...defaultLimitedAppOptions(),
      startingPitchRange: { topIndex: 28, bottomIndex: 48 },
      voiceCount: 2 as const
    };
    const url = new URL(createLimitedAppLink(page, options));
    expect(readLimitedAppLink(url.search)).toEqual(options);
    vi.stubGlobal('location', url);
    vi.stubGlobal('localStorage', { getItem: () => null });
    vi.resetModules();
    const { isTabToolEnabled, isPitchAllowed } = await import('./limitedAppLink.ts');
    const { default: store } = await import('../state/initStore.ts');

    expect(store.state.pitchRange).toEqual(options.startingPitchRange);
    expect(isTabToolEnabled('rangeWheels')).toBe(true);
    expect(isTabToolEnabled('rangePresets')).toBe(true);
    expect(isPitchAllowed(20)).toBe(true);
    store.setPitchRange({ topIndex: 20, bottomIndex: 48 });
    expect(store.state.pitchRange).toEqual({ topIndex: 20, bottomIndex: 48 });
  });
});
