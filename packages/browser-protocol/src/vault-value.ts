/**
 * What stands inside the sealed box of a password: the name that the account signs in with, and the password. The
 * page that seals the box writes it with `packSignIn`, and the broker that opens it reads it with `readSignIn`.
 * Nobody between them can tell the two apart, or that there is a name.
 */
import { z } from 'zod';

const signInSchema = z.strictObject({
  v: z.literal(1),
  name: z.string().max(320).nullable(),
  password: z.string().min(1).max(4_000),
});
export interface SignInSecret {
  /** Null: the entry was stored with the password alone. */
  readonly name: string | null;
  readonly password: string;
}

const mark = 'superseo-sign-in:';

export function packSignIn({ name, password }: SignInSecret): string {
  const given = name?.trim() ?? '';
  return `${mark}${JSON.stringify(signInSchema.parse({ v: 1, name: given === '' ? null : given, password }))}`;
}

/** A box without the mark holds a password alone. What cannot be read is a fault, and the fault says nothing. */
export function readSignIn(text: string): SignInSecret {
  if (!text.startsWith(mark)) return { name: null, password: text };
  try {
    const { name, password } = signInSchema.parse(JSON.parse(text.slice(mark.length)));
    return { name, password };
  } catch {
    throw new Error('The stored sign-in cannot be read');
  }
}
