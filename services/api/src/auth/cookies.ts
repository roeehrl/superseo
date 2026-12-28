/** The cookies of a sign-in. Each is for this host alone, over HTTPS, and no script reads one. */
import type { Server } from '@superseo/api-contract/ops';
import { sessionCookie } from '../server/security.ts';

/**
 * `Lax`, so that the approval page finds the session of a person whom a client's page sent there. What
 * changes something is held by the app's own header and its Origin (chapter 24 section 4).
 */
const cookie = (name: string, value: string, seconds: number): string =>
  `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;

export const linkCookie = (server: Server): string =>
  server === 'main' ? '__Host-superseo_link' : '__Host-superseo_admin_link';

export const setSessionCookie = (server: Server, value: string, lastsMs: number): string =>
  cookie(sessionCookie(server), value, Math.floor(lastsMs / 1000));
export const endSessionCookie = (server: Server): string => cookie(sessionCookie(server), '', 0);
export const setLinkCookie = (server: Server, browserKey: string, lastsMs: number): string =>
  cookie(linkCookie(server), browserKey, Math.floor(lastsMs / 1000));
export const endLinkCookie = (server: Server): string => cookie(linkCookie(server), '', 0);
