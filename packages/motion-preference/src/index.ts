import { createMotionPreference } from './preference';

export { motionStorageKey, type MotionPreference, type MotionState } from './preference';

// Initialize CSS attributes before consumers mount, including standalone tools.
const controller = createMotionPreference(typeof window === 'undefined' ? undefined : window);
export const { getMotionState, setMotionPreference, watchMotionPreference, shouldReduceMotion } = controller;

const hot = (import.meta as ImportMeta & { hot?: { dispose(callback: () => void): void } }).hot;
hot?.dispose(() => controller.destroy());
