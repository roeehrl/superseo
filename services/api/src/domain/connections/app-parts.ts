/**
 * What the credential of each of the platform's own apps is made of, so that `connector.key_set` refuses one that
 * no adapter could sign in with, before it takes the place of one that works. Chapter 18b section 5.7, chapter 24
 * section 8.
 */
import { isOwnInstance } from '@superseo/api-contract/manifest/providers';
import { refuse } from '@superseo/api-contract/ops';
import type { Adapters } from './adapters.ts';

export interface AppPart {
  readonly name: string;
  readonly required: boolean;
}

export interface AppParts {
  /** What one plain text is, where the app takes one. Null: it takes named parts alone. */
  readonly text: { readonly says: string; readonly fits: RegExp } | null;
  /** Empty: whatever its adapter reads. With no text either: it takes no credential at all. */
  readonly parts: readonly AppPart[];
}

const needed = (...names: string[]): AppPart[] => names.map((name) => ({ name, required: true }));
const beside = (...names: string[]): AppPart[] => names.map((name) => ({ name, required: false }));
const oauthClient = needed('client_id', 'client_secret');
const oneKey = { says: 'one key', fits: /\S/ };

/** By the key of the app in `provider_apps`. The adapters under `packages/connectors` read these names. */
const byApp: Readonly<Record<string, AppParts>> = {
  google: {
    text: null,
    // The key of the public reads, and where Gmail sends its notices to and signs them as.
    parts: [...oauthClient, ...beside('api_key', 'push_topic', 'push_audience', 'push_account')],
  },
  github: {
    text: null,
    parts: [...oauthClient, ...needed('slug', 'private_key'), ...beside('webhook_secret')],
  },
  linkedin: { text: null, parts: [...oauthClient, ...beside('more_scopes')] },
  mastodon: { text: null, parts: oauthClient },
  threads: { text: null, parts: oauthClient },
  product_hunt: { text: oneKey, parts: needed('developer_token') },
  stack_exchange: { text: oneKey, parts: needed('api_key') },
  nimerpay: { text: null, parts: [...needed('api_key', 'webhook_secret'), ...beside('api_host')] },
  store_rank_vendor: {
    text: { says: '`login:password`', fits: /^[^:]+:.+$/s },
    parts: needed('login', 'password'),
  },
};

/** An app with a consent page has the two parts of an OAuth client, also where it is not named above. */
export function partsOf(app: string, known: Adapters): AppParts {
  if (isOwnInstance(app)) return { text: null, parts: [] };
  const named = byApp[app];
  if (named !== undefined) return named;
  const hasConsent = [...known.values()].some(
    (adapter) => adapter.app === app && adapter.connect.kind === 'oauth',
  );
  return hasConsent ? { text: null, parts: oauthClient } : { text: oneKey, parts: [] };
}

/** Refuses what the adapters of the app cannot use. No message repeats a value. */
export function checkCredential(
  { text, parts }: AppParts,
  credential: string | Readonly<Record<string, string>>,
): void {
  const required = parts.filter((part) => part.required).map(({ name }) => name);
  if (typeof credential === 'string') {
    if (text?.fits.test(credential) === true) return;
    const byName = required.length === 0 ? '' : `the parts by name: ${required.join(', ')}`;
    const says = [text?.says, byName].filter(Boolean).join(', or ');
    throw refuse.invalid('credential', `Give ${says}.`);
  }
  if (parts.length === 0) return;
  const missing = required.filter((name) => !Object.hasOwn(credential, name));
  if (missing.length > 0) {
    throw refuse.invalid('credential', `These parts are missing: ${missing.join(', ')}.`);
  }
  if (Object.keys(credential).some((name) => !parts.some((part) => part.name === name))) {
    const names = parts.map(({ name }) => name).join(', ');
    throw refuse.invalid('credential', `This app has these parts and no other: ${names}.`);
  }
}
