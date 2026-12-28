/** Every link of a notice is a page of the main app, where the person is asked for their own sign-in. */
import { screenPath } from '@superseo/api-contract/ops';
import type { Page } from './things.ts';

export function pageUrl(appOrigin: string, { name, params }: Page): string {
  const path = screenPath('main', name, params);
  if (path === undefined)
    throw new Error(`The main app has no page ${name} for ${Object.keys(params).join(', ')}`);
  return new URL(path, appOrigin).href;
}
