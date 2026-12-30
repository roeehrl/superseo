/**
 * Portable encoder for sign-in credentials sealed inside the vault.
 * Must stay byte-for-byte compatible with `@superseo/browser-protocol`'s `readSignIn`.
 */

export interface SignInSecret {
  /** Null when the vault entry stores a password alone. */
  readonly name: string | null;
  readonly password: string;
}

const mark = 'superseo-sign-in:';

export function packSignIn({ name, password }: SignInSecret): string {
  if (password.length === 0 || password.length > 4_000) {
    throw new Error('Password length must be between 1 and 4000 characters');
  }
  const given = name?.trim() ?? '';
  if (given.length > 320) {
    throw new Error('Sign-in username or email must be 320 characters or fewer');
  }
  return `${mark}${JSON.stringify({ v: 1, name: given === '' ? null : given, password })}`;
}
