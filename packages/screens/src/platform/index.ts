/** The edges of the platform that the app runs on. */
import { copyText } from '#platform/clipboard.ts';
import { device } from '#platform/device.ts';
import { openSocket, streamFetch } from '#platform/fetch.ts';
import { files } from '#platform/files.ts';
import { life } from '#platform/life.ts';
import { outside } from '#platform/outside.ts';
import { push } from '#platform/push.ts';
import { signInWay } from '#platform/sign-in.ts';
import { deviceStore, keptStore, secretStore, tabStore, tabs } from '#platform/storage.ts';
import { unlocker } from '#platform/unlock.ts';
import type { Platform } from '../define/engine.ts';

export { readConfig } from '#platform/config.ts';
export * from './types.ts';
export { copyText };

export const thisPlatform = (): Platform => ({
  fetch: (...request) => globalThis.fetch(...request),
  streamFetch,
  openSocket,
  tab: tabStore,
  onDevice: deviceStore,
  tabs,
  kept: keptStore,
  secrets: secretStore,
  life,
  device,
  unlocker,
  push,
  files,
  outside,
  signInWay,
  origin: signInWay.kind === 'browser' ? window.location.origin : null,
});
