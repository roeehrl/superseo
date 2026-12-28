import type { OpenSocket } from '../types.ts';

/** The one that gives the body of an answer while it still arrives. A browser's own does. */
export const streamFetch: typeof fetch = (...request) => globalThis.fetch(...request);

/** Opens a live socket connection using the browser's native implementation. */
export const openSocket: OpenSocket | null =
  typeof globalThis.WebSocket === 'function'
    ? (url, protocol) => new globalThis.WebSocket(url, protocol)
    : null;
