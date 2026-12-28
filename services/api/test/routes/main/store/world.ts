/** A product with a listing, its pictures and its text, for the tests of the listing experiments. */
import { codonic, people, type TestApp } from '@superseo/api/testing';
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import { json } from '@superseo/db';
import { buildBrowserProfile, buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildAsset, buildStoreExperiment, buildStoreListing } from '@superseo/testing/builders/stores_oss';
import { buildAccount } from '@superseo/testing/builders/venue';

export const org_id = codonic.id;
export const day = 86_400_000;
export const matters = 'Ten in a hundred more installs';

export interface Listed {
  readonly product_id: string;
  readonly store: string;
  readonly source_id: string;
}

export function storeWorld(app: TestApp) {
  const patch = (
    table: 'drafts' | 'draft_versions' | 'tasks' | 'assets' | 'approvals' | 'store_experiments',
    id: string,
    values: object,
  ) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable(table)
        .set(values as never)
        .where('id', '=', id)
        .execute(),
    );

  /** With a reading in en-US. `connected`: Apple's API may write to it. */
  async function listed(store = 'google_play', { connected = false } = {}): Promise<Listed> {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const connection = connected
      ? await buildConnection(app.build, {
          org_id,
          provider: 'app_store_connect',
          credential_kind: 'api_key',
          state: 'healthy',
          can_write: true,
          capabilities: json({ 'experiments.write': { state: 'works' } }) as never,
        })
      : null;
    const source = await buildProductSource(app.build, {
      org_id,
      product_id,
      kind: 'store_listing',
      store,
      store_item_id: `item-${app.build.next()}`,
      storefront: 'us',
      connection_id: connection?.id ?? null,
    });
    await buildStoreListing(app.build, {
      org_id,
      product_id,
      store,
      product_source_id: source.id,
      fields: json({ short_description: 'Draw on any screen' }) as never,
    });
    return { product_id, store, source_id: source.id };
  }

  /** Current, and with a passed check. */
  const shot = async (of: Listed, values: object = {}) =>
    buildAsset(app.build, {
      org_id,
      product_id: of.product_id,
      kind: 'screenshot',
      store: of.store,
      demo_check_result: 'pass',
      ...values,
    });

  /** All of its eight checks say `result`. */
  async function checked(draftId: string, result = 'pass'): Promise<void> {
    const versions = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('draft_versions')
        .select(['id', 'org_id'])
        .where('draft_id', '=', draftId)
        .orderBy('version', 'desc')
        .limit(1)
        .execute(),
    );
    const version = versions[0]?.id ?? '';
    const draft = await app.find('drafts', draftId);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.deleteFrom('guardrail_checks').where('draft_version_id', '=', version).execute(),
    );
    for (const { key } of guardrailChecks) {
      await app.build.row('guardrail_checks', {
        org_id,
        product_id: draft?.product_id as string,
        draft_version_id: version,
        check_key: key,
        result,
      });
    }
    await patch('draft_versions', version, { check_state: result === 'pass' ? 'passed' : 'flagged' });
    await patch('drafts', draftId, { state: result === 'pass' ? 'ready' : 'flagged' });
  }

  /** A test of the screenshots, which is ready to start. */
  async function planned(of: Listed, more: object = {}) {
    return app.as.member.ok('store.experiment_save', {
      product_id: of.product_id,
      store: of.store,
      element: 'screenshots',
      size_that_matters: matters,
      ...(of.store === 'google_play' ? { confidence_level: 90 } : {}),
      variant: { asset_ids: [(await shot(of)).id, (await shot(of)).id] },
      ...more,
    });
  }

  /** A test of the short description, whose text passed its checks. */
  async function withText(of: Listed, text = 'Draw with any pen', more: object = {}) {
    const made = await planned(of, { element: 'description', variant: { text }, ...more });
    await checked(made.variant.draft?.id ?? '');
    return made;
  }

  /** An experiment that is stored in a later state, on a listing of its own. */
  async function stored(state: string, values: object = {}, of?: Listed) {
    const on = of ?? (await listed());
    return buildStoreExperiment(app.build, {
      org_id,
      product_id: on.product_id,
      product_source_id: on.source_id,
      store: on.store,
      element: 'screenshots',
      size_that_matters: matters,
      confidence_level: 90 as never,
      variants: json([{ name: 'Variant B', asset_ids: [(await shot(on)).id] }]) as never,
      state,
      ...values,
    });
  }

  async function ask(name: 'store.experiment_start' | 'store.experiment_stop', experiment_id: string) {
    const asked = await app.as.member.call(name, { experiment_id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    return asked.approval.id;
  }
  /** Asks, says yes, and runs what was approved. */
  async function released(name: 'store.experiment_start' | 'store.experiment_stop', experiment_id: string) {
    const approval_id = await ask(name, experiment_id);
    await app.approve(approval_id);
    return { approval_id, answer: await app.runApproved(approval_id) };
  }

  /** An account that is signed in to the console in the platform's cloud, where that is allowed. */
  async function signedIn(venue_id: string) {
    const account = await buildAccount(app.build, {
      org_id,
      venue_id,
      owner_id: people.lin.membershipId,
      runs_on: 'cloud_only',
    });
    await buildBrowserProfile(app.build, { org_id, account_id: account.id, state: 'ready' });
    await app.build.row('feature_switches', {
      key: 'cloud_signed_in',
      org_id,
      is_on: true,
      reason: 'A test',
    });
    return account;
  }

  const tasksOf = (id: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('tasks')
        .selectAll()
        .where('record_id', '=', id)
        .orderBy('created_at')
        .orderBy('id')
        .execute(),
    );

  const archive = (product_id: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('products').set({ state: 'archived' }).where('id', '=', product_id).execute(),
    );

  return {
    patch,
    listed,
    shot,
    checked,
    planned,
    withText,
    stored,
    ask,
    released,
    signedIn,
    tasksOf,
    archive,
  };
}
export type StoreWorld = ReturnType<typeof storeWorld>;
