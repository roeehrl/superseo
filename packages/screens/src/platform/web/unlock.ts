import type { Unlocker } from '../types.ts';

/** A browser has no lock of its own. What is sensitive there asks for a fresh sign-in instead. */
export const unlocker: Unlocker = { needed: false, unlock: async () => 'yes' };
