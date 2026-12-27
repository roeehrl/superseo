/**
 * App Store Connect: the reports, the reviews and the listing of an app. Chapter 04 section 3, chapter 11.
 *
 * A key belongs to the developer's team and covers all of its apps. The first one reads. Changing a listing
 * and replying need a second key of the role App Manager, and a connection that only reads does not keep it.
 * Apple sends no notice of a review or a report: everything is asked for.
 */
import { type CapabilityState, type ConnectorContext, defineConnector } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import * as assets from './assets.ts';
import { apiOf, fileKey, isRefusedKey, keyOf, provider, readAppleError, readQuota, wrong } from './client.ts';
import * as events from './events.ts';
import * as experiments from './experiments.ts';
import * as listing from './listing.ts';
import * as pages from './pages.ts';
import * as reports from './reports.ts';
import * as reviews from './reviews.ts';
import * as submissions from './submissions.ts';

const changes = [
  'reviews.reply',
  'listing.write',
  'experiments.write',
  'pages.write',
  'events.write',
  'nominations.write',
] as const;

const refused = (reason: string): CapabilityState => ({ state: 'refused', reason });

/** `work` answers a reason of its own, or null when all is well. */
async function stateOf(work: () => Promise<string | null>): Promise<CapabilityState> {
  try {
    const reason = await work();
    return reason === null ? { state: 'works' } : refused(reason);
  } catch (error) {
    if (error instanceof ConnectorError && error.kind === 'forbidden') return refused(error.message);
    throw error;
  }
}

const usedOf = (quota: ReturnType<typeof readQuota>) =>
  quota === null ? null : Math.min(1, Math.max(0, 1 - quota.left / quota.limit));

/** Null when nobody can tell now: the public listing is asked too often, or does not answer. */
async function ratingsState(context: ConnectorContext, app: string): Promise<CapabilityState | null> {
  try {
    await reviews.ratingIn(context, app, 'US');
    return { state: 'works' };
  } catch (error) {
    if (error instanceof ConnectorError && error.may_pass) return null;
    throw error;
  }
}

/** The asset library, with the key that reads it. */
async function filesState(context: ConnectorContext, app: string): Promise<CapabilityState> {
  try {
    await assets.tryLibrary(apiOf(context, fileKey(context)), app);
    return { state: 'works' };
  } catch (error) {
    if (!isRefusedKey(error)) throw error;
    return refused(
      `Screenshots and previews cannot be read: Apple asks for a key of the role App Manager. ${error.message}`,
    );
  }
}

export default defineConnector({
  provider,
  hosts: [
    'api.appstoreconnect.apple.com',
    // The ratings that the store shows.
    'itunes.apple.com',
    // Files are fetched and brought by signed addresses, and the token is never sent there.
    '*.amazonaws.com',
    '*.blobstore.apple.com',
  ],
  public_fields: ['issuer_id', 'key_id', 'write_key_id', 'admin_key_id'],
  capabilities: [
    'apps.read',
    'reports.read',
    'reviews.read',
    'listing.read',
    'assets.read',
    'ratings.read',
    ...changes,
  ],
  resources: { arg: 'app_id', none: ['apps', 'asset_specs'] },
  // "user-hour-lim:3500", for each key.
  limits: [{ name: 'calls', scope: 'connection', amount: 3_500, per_ms: 3_600_000, burst: 300 }],
  connect: {
    kind: 'key',
    fields: [
      { name: 'issuer_id', label: 'Issuer ID', secret: false, required: true },
      { name: 'key_id', label: 'Key ID, for reading', secret: false, required: true },
      { name: 'private_key', label: 'Private key (.p8), for reading', secret: true, required: true },
      { name: 'write_key_id', label: 'Key ID with the role App Manager', secret: false, required: false },
      {
        name: 'write_private_key',
        label: 'Private key (.p8) with the role App Manager',
        secret: true,
        required: false,
      },
      {
        name: 'admin_key_id',
        label: 'Key ID with the role Admin: starts the analytics reports of your apps, and is not kept',
        secret: false,
        required: false,
      },
      {
        name: 'admin_private_key',
        label: 'Private key (.p8) with the role Admin: used once, and not kept',
        secret: true,
        required: false,
      },
    ],
    async accept(context, { values, can_write }) {
      const given = (name: string) => values[name]?.trim() ?? '';
      for (const role of ['write', 'admin']) {
        if ((given(`${role}_key_id`) === '') !== (given(`${role}_private_key`) === '')) {
          throw wrong('invalid', 'A key needs both its ID and its private key');
        }
      }
      const apps = await listing.appsOf(apiOf(context, 'read'));
      const [first, ...others] = apps;
      if (first === undefined) {
        throw wrong('invalid', 'The key works, and it sees no app. Give it access to all apps');
      }
      const hasWriteKey = given('write_key_id') !== '';
      if (can_write && !hasWriteKey) {
        throw wrong('invalid', 'Changing a listing and replying need a second key of the role App Manager');
      }
      if (can_write) await listing.tryKey(apiOf(context, 'write'));
      if (given('admin_key_id') !== '') {
        const admin = apiOf(context, 'admin');
        for (const { id } of apps) await reports.startReports(admin, id);
      }
      return {
        credential: {
          issuer_id: given('issuer_id'),
          key_id: given('key_id'),
          private_key: given('private_key'),
          // A key that may change things is not kept by a connection that may not.
          ...(can_write
            ? { write_key_id: given('write_key_id'), write_private_key: given('write_private_key') }
            : {}),
        },
        // A key ends when a person of the team revokes it.
        expires_at: null,
        ends_at: null,
        // The team. Another key of it is the same account.
        external_id: given('issuer_id'),
        external_name: others.length === 0 ? first.name : `${first.name} and ${others.length} more`,
        scopes: [],
        can_write,
        resources: listing.toResources(apps),
      };
    },
  },
  readError: readAppleError,
  async check(context) {
    const api = apiOf(context, 'read');
    const apps = await listing.appsOf(api);
    const resources = listing.toResources(apps);
    const selected = context.connection?.selected_resources ?? [];
    const app = (apps.find(({ id }) => selected.includes(id)) ?? apps[0])?.id;
    if (app === undefined) {
      const none = refused('The key sees no app any more');
      return { capabilities: { 'apps.read': none }, quota_used: null, resources };
    }
    const quiet = (work: Promise<unknown>) => work.then(() => null);
    let quota: ReturnType<typeof readQuota> = null;
    const capabilities: Record<string, CapabilityState> = {
      'apps.read': { state: 'works' },
      'reports.read': await stateOf(() => reports.reportsState(api, app)),
      'reviews.read': await stateOf(() => quiet(reviews.tryReviews(api, app))),
      'listing.read': await stateOf(async () => {
        const { headers } = await listing.tryListing(api, app);
        quota = readQuota(headers);
        return null;
      }),
      'assets.read': await filesState(context, app),
    };
    const ratings = await ratingsState(context, app);
    if (ratings !== null) capabilities['ratings.read'] = ratings;
    if (context.connection?.can_write === true) {
      // Apple tells the role of a key only by refusing a change. So this says that the key is good, and a
      // change that Apple refuses takes its own capability away.
      let state: CapabilityState = { state: 'works' };
      if (keyOf(context.credential, 'write') === null) {
        state = refused('Changes need a second key of the role App Manager');
      } else {
        try {
          await listing.tryKey(apiOf(context, 'write'));
        } catch (error) {
          if (!isRefusedKey(error)) throw error;
          state = refused(`The key for changes: ${error.message}`);
        }
      }
      for (const name of changes) capabilities[name] = state;
    }
    return {
      capabilities,
      quota_used: usedOf(quota),
      resources,
    };
  },
  reads: {
    ...listing.reads,
    ...reports.reads,
    ...reviews.reads,
    ...assets.reads,
    ...experiments.reads,
    ...pages.reads,
    ...events.reads,
    ...submissions.reads,
  },
  writes: {
    ...listing.writes,
    ...reviews.writes,
    ...assets.writes,
    ...experiments.writes,
    ...pages.writes,
    ...events.writes,
    ...submissions.writes,
  },
});
