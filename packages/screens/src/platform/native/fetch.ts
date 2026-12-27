import { fetch as expoFetch } from 'expo/fetch';

/** React Native's own waits for the end of an answer, and a stream has none. */
export const streamFetch = expoFetch as unknown as typeof fetch;
