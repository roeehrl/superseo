/**
 * The pages before a session, which are not in the screen list and register no view (18a section 7.1): the sign-in
 * page, and the two that a link in an email opens (chapter 24 section 5, `services/api/src/auth`). A page has
 * its folder at `apps/<app>/src/screens/start/<Name>`. The consent page of a coding agent is served by the API.
 */
import type { ScreenManifestParam } from '@superseo/api-contract/screens';
import type { ScreenInfo } from './app.ts';
import type { Server } from './types.ts';

interface OutsidePage {
  readonly name: string;
  readonly address: string;
  readonly apps: readonly ('main' | 'admin')[];
  readonly params: readonly ScreenManifestParam[];
}

const next = { name: 'next', in: 'query', type: 'text' } as const;
/** In the address, as the link in the email writes it. The page takes it out of the address at once. */
const token = { name: 'token', in: 'query', type: 'text' } as const;

export const outsidePages = [
  {
    name: 'SignIn',
    address: '/sign-in',
    apps: ['main', 'admin'],
    params: [
      next,
      /** A signed-in person signs in again, before a sensitive act (chapter 24 section 5). */
      { name: 'fresh', in: 'query', type: 'boolean' },
      /** Why a sign-in failed, as the API sends the browser back. */
      { name: 'error', in: 'query', type: 'text' },
      { name: 'detail', in: 'query', type: 'text' },
      { name: 'retry_at', in: 'query', type: 'text' },
    ],
  },
  { name: 'SignInLink', address: '/sign-in/link', apps: ['main', 'admin'], params: [token, next] },
  { name: 'SignInInvitation', address: '/sign-in/invitation', apps: ['main'], params: [token] },
] as const satisfies readonly OutsidePage[];

export type OutsidePageName = (typeof outsidePages)[number]['name'];

/** The pages before a session, in the form of a screen. */
export const pagesBefore = (server: Server): ScreenInfo[] =>
  outsidePages
    .filter(({ apps }) => apps.some((app) => app === server))
    .map(({ name, address, params }) => ({
      name,
      group: 'start',
      shell: 'desktop',
      frame: 'bare',
      addresses: [address],
      params,
      role: 'anyone',
      acts_as: null,
      power_mode: false,
      agent_may_show: false,
      registers_view: false,
      agent_bar: null,
      marks: [],
      parent: null,
      tab: null,
      step: null,
      mirrors: null,
    }));
