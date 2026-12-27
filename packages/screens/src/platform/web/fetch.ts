/** The one that gives the body of an answer while it still arrives. A browser's own does. */
export const streamFetch: typeof fetch = (...request) => globalThis.fetch(...request);
