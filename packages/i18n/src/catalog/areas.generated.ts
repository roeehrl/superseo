// Generated from the files of this folder. Do not edit it by hand:
//   pnpm --filter @superseo/i18n generate
import { answer as en_answer } from './en/answer.ts';
import { notices as en_notices } from './en/notices.ts';
import { shell as en_shell } from './en/shell.ts';
import { states as en_states } from './en/states.ts';
import { ui as en_ui } from './en/ui.ts';
import { words as en_words } from './en/words.ts';

/** The files of each locale. A test looks through them for a key that two files give. */
export const areaFiles = {
  en: [en_answer, en_notices, en_shell, en_states, en_ui, en_words],
} as const;

const en = { ...en_answer, ...en_notices, ...en_shell, ...en_states, ...en_ui, ...en_words } as const;

export const areas = { en } as const;
