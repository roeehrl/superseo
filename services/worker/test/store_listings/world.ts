/** Listings in the stores, what the stores answer, and the changes that were sent to them. */
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import { json } from '@superseo/db';
import { buildApproval, buildPlacement } from '@superseo/testing/builders/draft';
import { buildTask } from '@superseo/testing/builders/plans';
import { sql } from 'kysely';
import { storeWorld } from '../../../api/test/routes/main/store/world.ts';
import { asJob } from '../../src/api.ts';
import type { AnyStore } from '../../src/store_listings_jobs/source.ts';
import { connectProvider, scriptBrowser, webPage } from '../../src/testing.ts';
import { createWorld as createSends, hour, org_id } from '../approved_sends/world.ts';

export type Store = 'app_store' | 'google_play' | 'chrome_web_store';
export const providers = {
  app_store: 'app_store_connect',
  google_play: 'google_play',
  chrome_web_store: 'chrome_web_store',
} as const;
type Row = Record<string, unknown>;

export async function createWorld() {
  const logged: Record<string, unknown>[] = [];
  const note = (first: unknown) => {
    if (typeof first === 'object' && first !== null) logged.push(first as Record<string, unknown>);
  };
  const sends = await createSends();
  const { app, worker, query } = sends;
  Object.assign(worker.worker.services, { log: { debug: note, info: note, warn: note, error: note } });
  const stores = storeWorld(app);
  const browser = scriptBrowser(app, () => ({ tree: '' }));

  const venueOf = async (network: string): Promise<string> => {
    const [known] = await query(
      sql<{ id: string }>`select id from venues where network = ${network} and community is null limit 1`,
    );
    return known?.id ?? (await app.build.row('venues', { network, name: network } as never)).id;
  };

  /** A listing that nobody has read yet. */
  async function listing(store: Store, more: { connected?: boolean; storefront?: string | null } = {}) {
    const of = await stores.listed(store);
    await query(sql`delete from store_listings where product_source_id = ${of.source_id}`);
    const n = app.build.next();
    const item_id = {
      app_store: String(1000 + n),
      google_play: `dev.codonic.pad${n}`,
      // Its letters are a to p.
      chrome_web_store: String(n)
        .padStart(32, '0')
        .replaceAll(/\d/g, (digit) => 'abcdefghij'[Number(digit)] ?? 'a'),
    }[store];
    const connection_id =
      more.connected === false
        ? null
        : await connectProvider(app, {
            org_id,
            provider: providers[store],
            credential: { access_token: 'the-access-token' },
            values: { external_id: item_id },
          });
    await query(sql`update product_sources set store_item_id = ${item_id}, connection_id = ${connection_id},
      storefront = ${more.storefront === undefined ? 'us' : more.storefront} where id = ${of.source_id}`);
    return { ...of, store, item_id, connection_id, payload: { org_id, product_source_id: of.source_id } };
  }
  /** A listing in a store that nothing connects to. */
  async function pageListing(store: AnyStore, item_id: string, storefront: string | null = null) {
    const of = await stores.listed(store);
    await query(sql`delete from store_listings where product_source_id = ${of.source_id}`);
    await query(sql`update product_sources set store_item_id = ${item_id}, storefront = ${storefront}
      where id = ${of.source_id}`);
    return { ...of, item_id, payload: { org_id, product_source_id: of.source_id } };
  }
  type Made = Awaited<ReturnType<typeof listing>>;

  /** A change that a person typed into the console from our text, as `task.mark_done` leaves it. */
  async function typedIn(of: Made, locale: string, fields: object, more: object = {}) {
    const venue_id = await venueOf(of.store);
    const task = await buildTask(app.build, {
      org_id,
      product_id: of.product_id,
      venue_id,
      kind: 'stores.listing_change',
      engine: 'stores',
      language: locale,
      state: 'done',
    });
    const { version } = await sends.places.text(
      { task_id: task.id },
      { venue_id, product_id: of.product_id },
    );
    await query(
      sql`update draft_versions set fields = ${json(fields)}, language = ${locale} where id = ${version.id}`,
    );
    return buildPlacement(app.build, {
      org_id,
      product_id: of.product_id,
      venue_id,
      task_id: task.id,
      draft_version_id: version.id,
      state: 'recorded',
      posted_at: app.clock.now(),
      ...more,
    });
  }

  /** As if the placement had left under a standing approval, which is what its trips pause. */
  async function letGoByStanding(placementId: string): Promise<string> {
    const { id } = await sends.places.give();
    const approval = await buildApproval(app.build, {
      org_id,
      kind: 'standing',
      state: 'used',
      used_at: app.clock.now(),
      leaves_at: app.clock.now(),
      use_by: app.build.at(24 * hour),
      standing_approval_id: id,
      standing_kind: 'post_api',
      second_reader: 'agreed',
      waits_because: null,
      expires_at: null,
    });
    await query(sql`update placements set approval_id = ${approval.id} where id = ${placementId}`);
    return id;
  }

  /** The event is there, and the dispatcher hands it to the consumers. Only the jobs of `kind` are run. */
  async function emitted(name: string, record: { kind: string; id: string }, product_id: string) {
    const { api } = app.main;
    await asJob(
      { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
      { server: 'main', orgId: org_id, jobKind: 'event.dispatch' },
      (call) => call.emit({ name, record, product_id } as never),
    );
    await worker.add('event.dispatch');
    return worker.work();
  }

  return {
    ...sends,
    stores,
    browser,
    listing,
    pageListing,
    /** What was logged as an alert for the people who run the platform. */
    alerts: () => logged.filter(({ alert }) => typeof alert === 'string'),
    venueOf,
    typedIn,
    emitted,
    letGoByStanding,
    serve: (address: string, text: string, status = 200) =>
      browser.serve(address, webPage(address, text, { status })),
    /** Puts the job in the queue as its schedule does, and runs what is due. */
    async run(kind: JobKind, payload: Row, key = 'test') {
      await worker.add(kind, payload, { key: `${kind}:${key}` });
      return (await sends.moving(worker.work())).filter((end) => end.kind === kind);
    },
    rows: (table: 'store_listings' | 'store_reviews' | 'annotations', product_id: string) =>
      query(
        sql<Row>`select * from ${sql.table(table)} where product_id = ${product_id} order by created_at, id`,
      ),
    source: async (id: string) => (await app.find('product_sources', id)) as Row,
    /** The current ratings: the territory, the day and the value. */
    ratings: async (product_id: string) =>
      (
        await query(
          sql<{ day: string; value: string; dimensions: Record<string, string> }>`
            select s.day::text as day, s.value, s.dimensions from metric_snapshots s
            where s.product_id = ${product_id} and s.metric_key = 'store.rating'
              and not exists (select from metric_snapshots n where n.supersedes = s.id)
            order by s.day, s.dimensions::text`,
        )
      ).map(({ day, value, dimensions }) => [dimensions.territory ?? '', day, Number(value)]),
  };
}
export type World = Awaited<ReturnType<typeof createWorld>>;
