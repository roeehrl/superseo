/** English, the first catalog. A key is used once: a test fails when two files give the same one. */
import { notices } from './notices.ts';
import { states } from './states.ts';
import { words } from './words.ts';

export const enFiles = [words, states, notices] as const;
export const en = { ...words, ...states, ...notices } as const;
