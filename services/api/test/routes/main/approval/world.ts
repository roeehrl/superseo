/** A product of Codonic with a place that takes posts through its API, for the tests of approvals and of scopes. */
import { randomUUID } from 'node:crypto';
import { codonic, people, type TestApp } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { buildDraft } from '@superseo/testing/builders/draft';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { asJob } from '../../../../src/domain/machines/call.ts';
import { deskFor, finishReading } from '../../../../src/domain/release/index.ts';

const org_id = codonic.id;
const day = 86_400_000;

export type Table =
  | 'accounts'
  | 'approvals'
  | 'drafts'
  | 'draft_versions'
  | 'guardrail_checks'
  | 'mailboxes'
  | 'org_settings'
  | 'standing_approvals'
  | 'tasks'
  | 'feature_switches'
  | 'venues';

/** What the row of a request holds after a yes that a person gave at this moment. */
export const yes = (app: TestApp) => ({
  decided_at: app.build.at(),
  decided_by: people.dana.membershipId,
  decided_channel: 'app',
  decided_session_id: randomUUID(),
  leaves_at: app.build.at(),
  use_by: app.build.at(day),
});

export async function createPlaces(app: TestApp) {
  const { build } = app;
  const product = await buildProduct(build, { org_id, name: `Editor ${build.next()}` });
  const network = `network-${build.next()}`;
  const whole = await buildVenue(build, { network });
  const placeWith = (values: object = {}) =>
    buildVenue(build, {
      network,
      community: `community-${build.next()}`,
      text_tier: 'draft_ok',
      verify_state: 'verified',
      post_route: 'api',
      reply_route: 'api',
      ...values,
    });
  const place = await placeWith();
  const accountWith = (values: object = {}) =>
    build.row('accounts', {
      org_id,
      venue_id: whole.id,
      handle: `codonic-${build.next()}`,
      standing: 'good',
      first_used_at: build.at(-60 * day),
      owner_id: people.dana.membershipId,
      ...values,
    });
  const account = await accountWith();

  const change = (table: Table, id: string, set: object) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .updateTable(table as 'approvals')
        .set(set as never)
        .where((table === 'org_settings' ? 'org_id' : 'id') as 'id', '=', id)
        .execute();
    });
  const recheck = (versionId: string, check_key: string, result: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .updateTable('guardrail_checks')
        .set({ result, ...(result === 'not_run' ? { not_run_reason: 'The model did not answer' } : {}) })
        .where('draft_version_id', '=', versionId)
        .where('check_key', '=', check_key)
        .execute();
    });

  /** An agent's text for the place, ready to be asked for, from the account that it was written for. */
  async function text(set: object = {}, values: object = {}) {
    const made = await buildDraft(build, { org_id, product_id: product.id, venue_id: place.id, ...values });
    await change('drafts', made.draft.id, { account_id: account.id, ...set });
    return made;
  }
  const ask = async (more: Partial<MainInput<'approval.request'>> = {}, set: object = {}) => {
    const { draft, version } = await text(set);
    const answer = await app.agent.operate.call('approval.request', {
      draft_version_id: version.id,
      ...more,
    });
    return { draft, version, answer };
  };
  /** A request that waits, by its id. */
  async function waiting(more: Partial<MainInput<'approval.request'>> = {}, set: object = {}) {
    const { answer, ...made } = await ask(more, set);
    if (answer.status !== 'pending_approval') throw new Error(`It answered ${JSON.stringify(answer)}`);
    return { ...made, id: answer.approval.id };
  }

  const proposal = {
    product_id: product.id,
    kind: 'post_api' as const,
    venue_id: place.id,
    account_id: account.id,
    scope: { text_kinds: ['weekly_note'], campaign_id: null },
    caps: { per_day: 1 },
    budget_cents: 500,
    reason: 'It is the same note every week',
  };
  /** A proposal with three examples of its own. */
  async function propose(more: Partial<MainInput<'standing.propose'>> = {}) {
    const venue_id = more.venue_id ?? place.id;
    const kind = more.scope?.text_kinds?.[0] ?? 'weekly_note';
    const examples = [];
    for (let made = 0; made < 3; made += 1) {
      const { version } = await text({}, { venue_id, text_kind: kind });
      examples.push(version.id);
    }
    const { standing_approval } = await app.as.member.ok('standing.propose', {
      ...proposal,
      examples,
      ...more,
    });
    return standing_approval;
  }
  async function give(more: Partial<MainInput<'standing.propose'>> = {}) {
    const { id, fingerprint } = await propose(more);
    return app.as.owner.ok('standing.give', { standing_approval_id: id, fingerprint });
  }
  /** What the job `release.second_reader` writes after its reading. Answers what it released. */
  const readAgain = (
    draft_version_id: string,
    standing_approval_id: string,
    said: 'agreed' | 'disagreed',
    reason: string,
  ) => {
    const { api } = app.main;
    return asJob(
      { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
      { server: 'main', orgId: org_id, jobKind: 'release.second_reader' },
      (call) =>
        finishReading(
          deskFor(call, api.ports.machines, api.config.hard),
          { draft_version_id, standing_approval_id },
          { said, reason, words: [] },
        ),
    );
  };
  const task = (values: object = {}) =>
    buildTask(build, { org_id, product_id: product.id, venue_id: place.id, ...values });
  /** A mailbox that sends, and an audience with a campaign. */
  async function mail() {
    const connection = await build.row('connections', {
      org_id,
      provider: 'gmail',
      kind: 'mail',
      credential_kind: 'oauth',
      state: 'healthy',
      connected_at: build.at(),
    });
    const domain = `mail-${build.next()}.codonic.dev`;
    const mailbox = await build.row('mailboxes', {
      org_id,
      connection_id: connection.id,
      owner_member_id: people.dana.membershipId,
      address: `dana@${domain}`,
      domain,
      state: 'sending',
      cap_today: 20,
    });
    const audience = await build.row('audiences', {
      org_id,
      product_id: product.id,
      name: 'Tool makers',
      traits: ['makes tools'],
      roles: ['Founder'],
      state: 'confirmed',
      confirmed_at: build.at(),
    });
    const campaign = await build.row('campaigns', {
      org_id,
      product_id: product.id,
      audience_id: audience.id,
      name: 'Spring',
      state: 'active',
    });
    return { mailbox, audience, campaign };
  }
  return {
    mail,
    product,
    whole,
    place,
    account,
    placeWith,
    accountWith,
    change,
    recheck,
    text,
    ask,
    waiting,
    proposal,
    propose,
    give,
    readAgain,
    task,
  };
}
export type Places = Awaited<ReturnType<typeof createPlaces>>;
