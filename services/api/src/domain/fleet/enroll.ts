/**
 * The one-time code that enrols a runner. Chapter 24 section 11: it is typed on the machine, lasts 10 minutes and
 * works once. The database holds its hash alone, and `app.runner_by_enroll_code` finds the runner by it.
 */
import { createHash, randomInt } from 'node:crypto';

export const enrollCodeLasts = 10 * 60_000;

/** No letter or digit that is read as another: no 0, 1, I, L, O or U. */
const letters = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const length = 12;

/** 30 letters in 12 places are 58 bits, and nobody has more than 10 minutes to guess. */
export function newEnrollCode(): string {
  const code = Array.from({ length }, () => letters[randomInt(letters.length)]).join('');
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
}

/** A person may type it in small letters, with spaces or without the lines. */
export const enrollCodeHash = (code: string): Buffer =>
  createHash('sha256')
    .update(code.toUpperCase().replace(/[^0-9A-Z]/g, ''))
    .digest();
