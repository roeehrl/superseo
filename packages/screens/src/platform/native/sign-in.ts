import { CryptoDigestAlgorithm, digest, getRandomBytes } from 'expo-crypto';
import { openAuthSessionAsync } from 'expo-web-browser';
import type { SignInWay } from '../types.ts';

/** Where the API gives back to the app. The scheme is that of `app.config.ts`. */
const back = 'superseo://sign-in';

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Base64 for an address (RFC 4648 section 5). The phone's engine has no function for it. */
export function base64url(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 3) {
    const [one = 0, two = 0, three = 0] = bytes.subarray(at, at + 3);
    const all = (one << 16) | (two << 8) | three;
    const count = Math.min(bytes.length - at, 3) + 1;
    for (let place = 0; place < count; place++) text += letters[(all >> (18 - 6 * place)) & 63];
  }
  return text;
}

export const signInWay: SignInWay = {
  kind: 'phone',
  leaveFor: () => {
    throw new Error('A phone signs in through the browser of the system');
  },
  /**
   * The verifier never leaves this phone but in the exchange for the session, so another app that caught the
   * code could do nothing with it (RFC 7636).
   */
  async withGoogle(apiOrigin) {
    const verifier = base64url(getRandomBytes(32));
    const hash = await digest(CryptoDigestAlgorithm.SHA256, new TextEncoder().encode(verifier));
    const challenge = base64url(new Uint8Array(hash));
    const result = await openAuthSessionAsync(`${apiOrigin}/auth/google/phone?challenge=${challenge}`, back);
    if (result.type !== 'success') return null;
    let searchParams: URLSearchParams;
    try {
      ({ searchParams } = new URL(result.url));
    } catch {
      return { error: 'google_refused', detail: null, retryAt: null };
    }
    const code = searchParams.get('code');
    if (code !== null) return { code, verifier };
    return {
      error: searchParams.get('error') ?? 'google_refused',
      detail: searchParams.get('detail'),
      retryAt: searchParams.get('retry_at'),
    };
  },
};
