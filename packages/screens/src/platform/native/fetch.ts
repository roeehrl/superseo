import { fetch as expoFetch } from 'expo/fetch';
import type { OpenSocket } from '../types.ts';

/** React Native's own waits for the end of an answer, and a stream has none. */
export const streamFetch = expoFetch as unknown as typeof fetch;

/** Opens a live socket connection using React Native's built-in implementation. */
export const openSocket: OpenSocket | null =
  typeof globalThis.WebSocket === 'function'
    ? (url, protocol) => new globalThis.WebSocket(url, protocol)
    : null;
