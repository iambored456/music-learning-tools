export type MotionPreference = 'full' | 'system' | 'reduced';

export interface MotionState {
  preference: MotionPreference;
  systemReducedMotion: boolean;
  reducedMotion: boolean;
}

export const motionStorageKey = 'music-learning-tools.motion-preference';
const defaultPreference: MotionPreference = 'full';
const validPreference = (value: unknown): value is MotionPreference =>
  value === 'full' || value === 'system' || value === 'reduced';

/** One controller per page; the browser argument also permits isolated non-DOM tests. */
export function createMotionPreference(browser?: Window) {
  const media = browser?.matchMedia?.('(prefers-reduced-motion: reduce)');
  const listeners = new Set<(state: MotionState) => void>();
  let unsavedChoice = false;

  function readStoredPreference(fallback = defaultPreference): MotionPreference {
    try {
      const value = browser?.localStorage.getItem(motionStorageKey);
      return validPreference(value) ? value : defaultPreference;
    } catch {
      return fallback;
    }
  }

  let preference = readStoredPreference();

  function getMotionState(): MotionState {
    const systemReducedMotion = media?.matches ?? false;
    return {
      preference,
      systemReducedMotion,
      reducedMotion: preference === 'system' ? systemReducedMotion : preference === 'reduced',
    };
  }

  function publish() {
    const state = getMotionState();
    if (browser) {
      browser.document.documentElement.dataset.motionPreference = state.preference;
      browser.document.documentElement.dataset.reducedMotion = String(state.reducedMotion);
    }
    listeners.forEach(listener => listener(state));
  }

  /** Apply immediately; false means the current-page choice could not be saved. */
  function setMotionPreference(next: MotionPreference): boolean {
    if (!validPreference(next)) throw new Error('Unknown motion preference');
    preference = next;
    let saved = false;
    try {
      if (browser) {
        browser.localStorage.setItem(motionStorageKey, next);
        saved = true;
      }
    } catch {
      // Keep working when browser storage is blocked or full.
    }
    unsavedChoice = !saved;
    publish();
    return saved;
  }

  function watchMotionPreference(listener: (state: MotionState) => void): () => void {
    listeners.add(listener);
    listener(getMotionState());
    return () => { listeners.delete(listener); };
  }

  function handleStorage(event: StorageEvent) {
    if (event.key !== motionStorageKey && event.key !== null) return;
    if (event.storageArea && event.storageArea !== browser?.localStorage) return;
    preference = readStoredPreference(preference);
    unsavedChoice = false;
    publish();
  }

  function handlePageShow() {
    if (!unsavedChoice) preference = readStoredPreference(preference);
    publish();
  }

  publish();
  media?.addEventListener('change', publish);
  browser?.addEventListener('storage', handleStorage);
  browser?.addEventListener('pageshow', handlePageShow);

  return {
    getMotionState,
    setMotionPreference,
    watchMotionPreference,
    shouldReduceMotion: () => getMotionState().reducedMotion,
    destroy() {
      media?.removeEventListener('change', publish);
      browser?.removeEventListener('storage', handleStorage);
      browser?.removeEventListener('pageshow', handlePageShow);
      listeners.clear();
    },
  };
}
