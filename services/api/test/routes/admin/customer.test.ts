import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { planLimits } from '@superseo/api-contract/manifest/access';
import { buildConnection, buildRunner } from '@superseo/testing/builders/connections_browser';
import { buildApproval, buildStandingApproval } from '@superseo/testing/builders/draft';
import {
  buildAgent,
  buildBudget,
  buildChatMessage,
  buildChatThread,
  buildModelCall,
  buildRun,
} from '@superseo/testing/builders/knowledge_agents';
import {
  buildAbuseFlag,
  buildCustomerNote,
  buildEvent,
  buildFeatureSwitch,
  buildPlanLimit,
  buildPlatformApproval,
} from '@superseo/testing/builders/mcp_events_platform';
import {
  buildLead,
  buildMailbox,
  buildMailHealth,
  buildMailThread,
} from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildInvitation, buildOrganization, hashOfToken } from '@superseo/testing/builders/tenancy';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

const day = 86_400_000;
/** None of these may be in an answer of the admin server. */
const secrets = {
  chat: 'The launch slips to March',
  mail: 'About your private offer',
  scope: 'only our weekly secret note',
  example: 'Dear reader, this draft is private',
  stop: 'the private account of Lin lapses',
  item: 'A private text that waits',
};
let app: TestApp;
let product: string;
let made = 0;
const next = (): number => {
  made += 1;
  return made;
};
beforeAll(async () => {
  app = await createTestApp();
  await fill();
});
afterAll(() => app.close());

const sql = (text: string, values: unknown[] = []) => app.database.pool('superseo_owner').query(text, values);
const list = async (input: object = {}, caller: 'support' | 'scoped' = 'support') =>
  app.staff[caller].ok('customer.list', input as never);
const get = (org_id: string) => app.staff.support.ok('customer.get', { org_id });

/** What the sample organization has on its screens, in small. */
async function fill() {
  const { build } = app;
  const org_id = codonic.id;
  product = (await buildProduct(build, { org_id, name: 'Pad', type: 'store_app' })).id;
  await buildProduct(build, { org_id, name: 'Old one', state: 'archived' });
  await buildPlanLimit(build, { org_id, key: 'products', value: 5 });
  await buildBudget(build, { org_id, subject: 'organization', period: 'day', amount_micros: 6_000_000 });
  await buildModelCall(build, { org_id, cost_micros: 1_840_000 });
  await buildModelCall(build, { org_id, cost_micros: 9_000_000, created_at: build.at(-day) });
  await buildRunner(build, { org_id, state: 'enrolled', online_since: build.at() });
  await buildRunner(build, { org_id, state: 'enrolled', offline_since: build.at() });
  await buildRunner(build, { org_id, state: 'revoked' });
  await buildAbuseFlag(build, { org_id });
  await buildConnection(build, { org_id, state: 'lost' });
  await buildAgent(build, { org_id, product_id: product });
  await buildAgent(build, { org_id, paused: true });
  await buildAgent(build, { org_id, removed_at: build.at() });
  await buildRun(build, { org_id, created_at: build.at() });
  await buildRun(build, { org_id, created_at: build.at(-day) });
  await sql(
    `update organizations set created_at = $1, runs_alone_until = $2, first_stop_at = $3, first_stop = $4 where id = $5`,
    [
      build.at(-70 * day),
      build.at(20 * day),
      build.at(2 * day),
      JSON.stringify({ why: secrets.stop }),
      org_id,
    ],
  );

  const venue = await buildVenue(build);
  const other = await buildVenue(build);
  const standing = (state: string, more: object = {}) =>
    buildStandingApproval(build, {
      org_id,
      product_id: product,
      venue_id: venue.id,
      state,
      scope: { text_kinds: [secrets.scope] },
      examples: JSON.stringify([1, 2, 3].map(() => ({ text: secrets.example }))) as never,
      ...more,
    });
  const active = await standing('active', given(1));
  await standing('paused', { ...given(2), venue_id: other.id, paused_at: build.at(-day), trip: 'complaint' });
  await standing('proposed', { kind: 'browser_post' });
  const released = (used_at: Date) =>
    buildApproval(build, {
      org_id,
      product_id: product,
      kind: 'standing',
      standing_approval_id: active.id,
      state: 'used',
      waits_because: null,
      second_reader: 'agreed',
      leaves_at: used_at,
      use_by: new Date(used_at.getTime() + day),
      used_at,
    });
  await released(build.at(-day));
  await released(build.at(-40 * day));
  await buildApproval(build, {
    org_id,
    product_id: product,
    held_under_id: active.id,
    waits_because: 'second_reader',
    payload: { text: secrets.item },
    created_at: build.at(-day),
  });
  const event = (name: string, at: Date, params: object = {}) =>
    buildEvent(build, { org_id, name, at, params: JSON.stringify(params) as never });
  await event('standing.paused', build.at(-day), { trip: 'complaint' });
  await event('standing.paused', build.at(-2 * day), { trip: 'complaint' });
  await event('standing.paused', build.at(-3 * day), { trip: null });
  await event('standing.paused', build.at(-60 * day), { trip: 'removed' });
  await event('decision.defaulted', build.at(-day));
  await event('decision.defaulted', build.at(-2 * day));
  await event('decision.undone', build.at(-day));
  await event('decision.undone', build.at(-40 * day));

  const connection = await buildConnection(build, { org_id, provider: 'gmail', kind: 'mail' });
  const mailbox = await buildMailbox(build, {
    org_id,
    owner_member_id: people.dana.membershipId,
    connection_id: connection.id,
    state: 'paused_itself',
  });
  await buildMailHealth(build, { org_id, mailbox_id: mailbox.id, day: '2027-01-10', sent: 101 });
  const lead = await buildLead(build, { org_id, product_id: product });
  await buildMailThread(build, { org_id, mailbox_id: mailbox.id, lead_id: lead.id, subject: secrets.mail });
  const chat = await buildChatThread(build, { org_id, owner_identity_id: people.dana.identityId });
  await buildChatMessage(build, {
    org_id,
    thread_id: chat.id,
    owner_identity_id: people.dana.identityId,
    body: secrets.chat,
  });
}
const given = (n: number) => ({
  given_by: people.dana.membershipId,
  given_at: app.build.at(-n * day),
  given_session_id: randomUUID(),
  starts_at: app.build.at(-n * day),
});

conforms('admin', 'customer', () => app, {
  'customer.list': () => ({}),
  'customer.get': () => ({ org_id: codonic.id }),
  'customer.note_add': () => ({ org_id: codonic.id, note: 'Called about the plan' }),
  'customer.invite': () => ({ name: 'Opened Works', email: `first${next()}@people.example` }),
  'customer.delete': () => ({ org_id: tidewater.id, reason: 'They asked us to close the account' }),
});

describe('customer.list', () => {
  beforeAll(async () => {
    await sql(`delete from organizations where name = 'Opened Works'`);
  });
  test('shows each organization with its plan, its state, its spend and its health', async () => {
    const { items } = await list();
    const one = items.find(({ id }) => id === codonic.id);
    expect(one).toMatchObject({
      name: 'Codonic',
      state: 'active',
      plan: { key: 'internal', name: 'Internal' },
      created_at: app.build.at(-70 * day).toISOString(),
      people: { count: 4 },
      products: { count: 1, limit: 5 },
      model_spend_today: { spent_micros: 1_840_000, budget_micros: 6_000_000, limit_micros: null },
      runners: { enrolled: 2, online: 1 },
      runs_alone_until: app.build.at(20 * day).toISOString(),
      requests_waiting: 0,
    });
    expect(one?.people.first.map(({ name, role }) => [name, role])).toEqual([
      ['Dana Reyes', 'owner'],
      ['Omar Haddad', 'admin'],
      ['Lin Wei', 'member'],
      ['Sam Okafor', 'viewer'],
    ]);
    expect(one?.health).toEqual({
      state: 'look',
      signs: [
        { sign: 'abuse_flags', count: 1 },
        { sign: 'mailboxes_paused_themselves', count: 1 },
        { sign: 'connections_failing', count: 1 },
        { sign: 'runners_offline', count: 1 },
        { sign: 'standing_approvals_paused', count: 1 },
      ],
    });
    expect(items.find(({ id }) => id === tidewater.id)).toMatchObject({
      health: { state: 'ok', signs: [] },
      products: { count: 0, limit: null },
      model_spend_today: { spent_micros: 0, budget_micros: null },
      runs_alone_until: null,
    });
  });

  test('filters by plan and state, and its totals do not', async () => {
    const team = await buildOrganization(app.build, { name: 'Harbour', plan: 'team' });
    const stop = await buildFeatureSwitch(app.build, {
      key: 'abuse.suspend',
      org_id: team.id,
      is_on: true,
      reason: 'Spam reports',
      set_by: staff.owner.identityId,
    });
    await buildInvitation(app.build, { org_id: team.id, role: 'owner' });
    await buildInvitation(app.build, { org_id: team.id, role: 'owner', expires_at: app.build.at(-1) });
    await buildInvitation(app.build, {
      org_id: codonic.id,
      role: 'owner',
      invited_by: people.dana.membershipId,
    });
    await buildPlatformApproval(app.build, { asked_by: staff.owner.identityId, org_id: team.id });
    const totals = { organizations: 3, suspended: 1, owner_invitations: 1 };
    const names = async (input: object) => {
      const answer = await list(input);
      expect(answer.totals).toEqual(totals);
      return answer.items.map(({ name }) => name).sort();
    };
    expect(await names({ plan: 'team' })).toEqual(['Harbour']);
    expect(await names({ state: 'suspended' })).toEqual(['Harbour']);
    expect(await names({ state: 'active' })).toEqual(['Codonic', 'Tidewater']);
    expect(await names({ plan: 'internal', state: 'suspended' })).toEqual([]);
    const [suspended] = (await list({ state: 'suspended' })).items;
    expect(suspended).toMatchObject({
      state: 'suspended',
      plan: { key: 'team' },
      requests_waiting: 1,
      health: { signs: [{ sign: 'suspended', count: 1 }] },
    });
    expect((await get(team.id)).suspended).toMatchObject({ reason: 'Spam reports', by: staff.owner.email });
    await sql('delete from feature_switches where id = $1', [stop.id]);
  });

  test('has pages, the newest first', async () => {
    const seen: { id: string; created_at: string }[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ limit: 1, ...(cursor === undefined ? {} : { cursor }) });
      expect(page.items).toHaveLength(1);
      seen.push(...page.items);
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    expect(seen).toHaveLength(3);
    expect(seen.map(({ created_at }) => created_at)).toEqual(
      seen.map(({ created_at }) => created_at).sort((a, b) => b.localeCompare(a)),
    );
    expect(new Set(seen.map(({ id }) => id)).size).toBe(3);
  });

  test('shows a scoped admin their own organizations, in the totals too', async () => {
    const { items, totals } = await list({}, 'scoped');
    expect(items.map(({ id }) => id)).toEqual([codonic.id]);
    expect(totals).toEqual({ organizations: 1, suspended: 0, owner_invitations: 0 });
  });
});

describe('customer.get', () => {
  test('counts what the organization has and does', async () => {
    const one = await get(codonic.id);
    expect(one).toMatchObject({
      id: codonic.id,
      time_zone: 'Europe/Berlin',
      suspended: null,
      sending_stopped: null,
      product_list: [{ id: product, name: 'Pad', type: 'store_app', is_paused: false }],
      agents: {
        logins: [
          { level: 'read_only', count: 1 },
          { level: 'operate', count: 1 },
          { level: 'administer', count: 1 },
        ],
        runs_today: 1,
        items_waiting: 1,
      },
      sent: { days: 28, counts: { email: 101 }, mailboxes: 1, mailboxes_paused_themselves: 1 },
      behind_walls: { mail_threads: 1, chats: 1, chat_messages: 1, vault_entries: 0, recordings: 0 },
      billing_connected: false,
      limits: { plan: { prices: [] } },
      plan_since: app.build.at(-70 * day).toISOString(),
    });
    // A billing_ref alone (opened checkout page) does not mean connected.
    await sql("update organizations set billing_ref = 'cus_look' where id = $1", [codonic.id]);
    expect((await get(codonic.id)).billing_connected).toBe(false);
    await sql('update organizations set billing_ref = null where id = $1', [codonic.id]);
    expect(one.agents.by_type).toEqual([
      { type: 'researcher', count: 1, paused: 1 },
      { type: 'supervisor', count: 1, paused: 0 },
    ]);
    expect(one.members).toHaveLength(4);
    expect(one.limits.limits.find(({ key }) => key === 'products')).toMatchObject({ value: 5, used: 1 });
    expect(one.level).toMatchObject({ org_id: codonic.id, level: one.ceiling });
    expect(one.switches.some(({ org_id }) => org_id === codonic.id)).toBe(true);
    expect(one.switches.every(({ org_id }) => org_id === null || org_id === codonic.id)).toBe(true);
  });

  test('says how it runs alone in counts, of the last 28 days', async () => {
    expect((await get(codonic.id)).running_alone).toEqual({
      until: app.build.at(20 * day).toISOString(),
      first_stop_at: app.build.at(2 * day).toISOString(),
      days: 28,
      standing_approvals: {
        by_state: [
          { state: 'active', count: 1 },
          { state: 'paused', count: 1 },
          { state: 'proposed', count: 1 },
        ],
        by_kind: [{ kind: 'post_api', active: 1, paused: 1 }],
        paused_themselves: [{ trip: 'complaint', count: 2 }],
      },
      released_standing: 1,
      held_for_person: 1,
      decided_by_default: 2,
      decided_by_default_undone: 1,
    });
  });

  test('never holds content', async () => {
    const answers = JSON.stringify([await get(codonic.id), await list()]);
    for (const text of Object.values(secrets)) expect(answers).not.toContain(text);
    for (const { email } of Object.values(people)) expect(answers).not.toContain(email);
  });

  test('knows since when it has its plan', async () => {
    const limits = (await app.staff.support.ok('plan.list', {})).plans[0]?.limits.map(({ key }) => [
      key,
      null,
    ]);
    await app.staff.admin.ok('plan.save', {
      key: 'studio',
      name: 'Studio',
      limits: Object.fromEntries(limits ?? []),
    } as never);
    const move = () =>
      app.staff.admin.ok('plan.assign', { org_id: tidewater.id, plan: 'studio', reason: 'They grew' });
    await move();
    const at = app.clock.now().toISOString();
    app.clock.advance(60_000);
    // The same plan again does not count.
    await move();
    expect(await get(tidewater.id)).toMatchObject({
      plan: { key: 'studio', name: 'Studio' },
      plan_since: at,
    });
    // An owner who ends the paid plan changes no plan that day. The end of the period does.
    const canceled = (details: object, when: Date) =>
      app.build.row('audit_log', {
        org_id: tidewater.id,
        operation: 'billing.cancel',
        caller_kind: 'job',
        outcome: 'ok',
        at: when,
        details: JSON.stringify(details) as never,
      });
    await canceled({ plan: 'studio', ends_on: '2027-01-31' }, app.clock.now());
    expect(await get(tidewater.id)).toMatchObject({ plan_since: at });
    app.clock.advance(60_000);
    await canceled({ before: 'studio', after: 'internal' }, app.clock.now());
    expect(await get(tidewater.id)).toMatchObject({ plan_since: app.clock.now().toISOString() });
  });

  test('leaves a row in the access log of the customer, and is not found out of scope', async () => {
    const rows = async () =>
      (await sql('select from access_log where org_id = $1 and operation = $2', [codonic.id, 'customer.get']))
        .rowCount ?? 0;
    const before = await rows();
    await get(codonic.id);
    expect(await rows()).toBe(before + 1);
    expect(await app.staff.scoped.refused('customer.get', { org_id: tidewater.id })).toMatchObject({
      reason: 'not_found',
    });
    expect(await app.staff.owner.refused('customer.get', { org_id: randomUUID() })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('customer.note_add', () => {
  test('adds the note with its author, and its text is nowhere else', async () => {
    const note = 'They will leave when the price goes up';
    const added = await app.staff.scoped.ok('customer.note_add', { org_id: codonic.id, note: `  ${note} ` });
    expect(added).toMatchObject({
      org_id: codonic.id,
      note,
      by: staff.scoped.name,
      at: app.clock.now().toISOString(),
    });
    expect(await app.find('customer_notes', added.id)).toMatchObject({ added_by: staff.scoped.identityId });
    const event = (await app.events()).at(-1);
    expect(event).toMatchObject({ name: 'customer.note_add', record_id: added.id });
    const audit = (await app.audit('customer.note_add')).findLast(({ record_id }) => record_id === added.id);
    expect(audit).toMatchObject({ org_id: codonic.id, record_id: added.id });
    const { rows } = await sql('select * from access_log where org_id = $1', [codonic.id]);
    expect(JSON.stringify([event, audit, rows])).not.toContain(note);
    expect(
      await app.staff.admin.refused('customer.note_add', { org_id: codonic.id, note: '  ' }),
    ).toMatchObject({ reason: 'invalid' });
    expect(await app.staff.scoped.refused('customer.note_add', { org_id: tidewater.id, note })).toMatchObject(
      { reason: 'not_found' },
    );
  });

  test('customer.get shows the newest 50, and how many there are', async () => {
    const { id: org_id } = await buildOrganization(app.build, { name: 'Quay' });
    for (let n = 0; n < 51; n += 1) {
      await buildCustomerNote(app.build, {
        org_id,
        added_by: staff.admin.identityId,
        note: `Number ${n}`,
        created_at: app.build.at(n * 1000),
      });
    }
    const { notes, notes_count } = await get(org_id);
    expect(notes_count).toBe(51);
    expect(notes).toHaveLength(50);
    expect(notes[0]).toMatchObject({ note: 'Number 50', by: staff.admin.name });
    expect(notes.at(-1)).toMatchObject({ note: 'Number 1' });
  });
});

describe('customer.invite', () => {
  const invitations = async (org_id: string) =>
    (await sql('select * from invitations where org_id = $1 order by sent_at, state', [org_id])).rows;

  test('opens the organization and invites its first owner', async () => {
    const events = (await app.events(null)).length;
    const opened = await app.staff.admin.ok('customer.invite', {
      name: ' Lighthouse ',
      email: ' First@Lighthouse.Example ',
      time_zone: 'europe/oslo',
      default_language: 'nb',
    });
    const { org_id, invitation } = opened;
    expect(opened).toMatchObject({
      name: 'Lighthouse',
      plan: 'internal',
      time_zone: 'Europe/Oslo',
      default_language: 'nb',
      invitation: {
        email: 'first@lighthouse.example',
        sent_at: app.clock.now().toISOString(),
        expires_at: new Date(app.clock.now().getTime() + 7 * day).toISOString(),
      },
    });
    expect(await invitations(org_id)).toMatchObject([
      { id: invitation.id, role: 'owner', state: 'open', invited_by: null },
    ]);
    expect(app.fakes.jobs.of('notify.system_mail').at(-1)).toMatchObject({
      key: `invitation:${invitation.id}`,
      payload: { invitation_id: invitation.id, org_id },
    });
    const settings = await sql('select level_ceiling from org_settings where org_id = $1', [org_id]);
    expect(settings.rows).toEqual([{ level_ceiling: 'summaries' }]);
    const agents = await sql('select kind, product_id from agents where org_id = $1', [org_id]);
    expect(agents.rows).toEqual([{ kind: 'orchestrator', product_id: null }]);

    expect((await app.events(null)).slice(events)).toMatchObject([
      { name: 'customer.invite', record_kind: 'organization', record_id: org_id },
    ]);
    expect((await app.audit('customer.invite')).find(({ record_id }) => record_id === org_id)).toMatchObject({
      record_id: org_id,
      details: { invitation_id: invitation.id, plan: 'internal', is_new: true },
    });
    const log = await sql('select operation, person_name, subject from access_log where org_id = $1', [
      org_id,
    ]);
    expect(log.rows).toMatchObject([{ operation: 'customer.invite', subject: 'Lighthouse' }]);
    expect((await list()).totals.owner_invitations).toBeGreaterThan(0);
    expect(await get(org_id)).toMatchObject({ name: 'Lighthouse', invitations_open: 1, members: [] });
  });

  test('starts with the ceiling and the limits of its plan', async () => {
    await app.staff.owner.ok('plan.save', {
      key: 'harbour',
      name: 'Harbour',
      limits: {
        ...Object.fromEntries(planLimits.map(({ key }) => [key, null])),
        products: 2,
      } as never,
    });
    await sql(
      `insert into platform_settings (key, value) values ('level.default', $1)
        on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({ default: 'summaries', harbour: 'outcomes' })],
    );
    const { org_id, plan } = await app.staff.admin.ok('customer.invite', {
      name: 'Harbour House',
      email: 'first@harbour.example',
      plan: 'harbour',
    });
    expect(plan).toBe('harbour');
    const shown = await get(org_id);
    expect(shown).toMatchObject({ plan: { key: 'harbour' }, ceiling: 'outcomes', products: { limit: 2 } });
    expect(
      (await sql(`select from plan_limits where org_id = $1 and source = 'assigned'`, [org_id])).rowCount,
    ).toBe(planLimits.length);
  });

  test('refuses what is no plan and no time zone, and leaves nothing', async () => {
    const input = { name: 'Nowhere', email: 'first@nowhere.example' };
    for (const wrong of [{ plan: 'no_such_plan' }, { time_zone: 'Mars/Base' }]) {
      expect(await app.staff.admin.refused('customer.invite', { ...input, ...wrong })).toMatchObject({
        reason: 'invalid',
      });
    }
    const both = [
      { email: input.email },
      { ...input, org_id: tidewater.id },
      { email: input.email, org_id: tidewater.id, plan: 'internal' },
    ];
    for (const wrong of both) {
      expect(await app.staff.admin.refused('customer.invite', wrong)).toMatchObject({ reason: 'invalid' });
    }
    expect((await sql(`select from organizations where name = 'Nowhere'`)).rowCount).toBe(0);
  });

  test('invites again where nobody came, and the earlier link stops working', async () => {
    const first = await app.staff.admin.ok('customer.invite', { name: 'Mill', email: 'typo@mill.example' });
    const { org_id } = first;
    const again = await app.staff.admin.ok('customer.invite', { org_id, email: 'first@mill.example' });
    expect(again).toMatchObject({ org_id, name: 'Mill', invitation: { email: 'first@mill.example' } });
    expect(await app.find('invitations', first.invitation.id)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('invitations', again.invitation.id)).toMatchObject({
      state: 'open',
      role: 'owner',
    });
    expect(
      (await app.audit('customer.invite'))
        .filter(({ record_id }) => record_id === org_id)
        .map(({ details }) => details),
    ).toContainEqual(expect.objectContaining({ is_new: false, withdrawn: 1 }));
    // The line is open to agents, for one that is open, one whose time is over before the sweep saw it, and one
    // that the sweep closed.
    const byAgent = async (email: string) =>
      (await app.staffAgent.administer.ok('customer.invite', { org_id, email })).invitation.id;
    const second = await byAgent('other@mill.example');
    expect(await app.find('invitations', again.invitation.id)).toMatchObject({ state: 'cancelled' });
    await sql('update invitations set expires_at = $2 where id = $1', [second, app.build.at(-1)]);
    const third = await byAgent('other@mill.example');
    expect(await app.find('invitations', second)).toMatchObject({ state: 'cancelled' });
    await sql(`update invitations set state = 'expired' where id = $1`, [third]);
    const fourth = await byAgent('other@mill.example');
    expect(await app.find('invitations', third)).toMatchObject({ state: 'expired' });
    expect(await app.find('invitations', fourth)).toMatchObject({ state: 'open' });
  });

  test('is refused where the first owner came, and for no organization', async () => {
    const email = 'first@elsewhere.example';
    expect(await app.staff.admin.refused('customer.invite', { org_id: codonic.id, email })).toMatchObject({
      reason: 'state',
    });
    expect(await app.staff.admin.refused('customer.invite', { org_id: randomUUID(), email })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('ends with the first owner at work: they accept, and are the owner', async () => {
    const { org_id, invitation } = await app.staff.admin.ok('customer.invite', {
      name: 'Quarry',
      email: people.sam.email,
    });
    await sql('update invitations set token_hash = $1 where id = $2', [
      hashOfToken('the link of the quarry'),
      invitation.id,
    ]);
    expect(await app.as.viewer.ok('member.invite_accept', { token: 'the link of the quarry' })).toMatchObject(
      {
        org_id,
        org_name: 'Quarry',
        role: 'owner',
      },
    );
    expect((await app.as.viewer.ok('member.list', {})).items).toMatchObject([
      { role: 'owner', is_you: true },
    ]);
    expect(
      await app.staff.admin.refused('customer.invite', { org_id, email: 'second@quarry.example' }),
    ).toMatchObject({ reason: 'state' });
  });
});

describe('customer.delete', () => {
  test('asks the platform owner, with the counts and the reason, and deletes nothing', async () => {
    const { id: org_id } = await buildOrganization(app.build, { name: 'Old Mill' });
    await buildProduct(app.build, { org_id, name: 'Flour' });
    const before = app.fakes.jobs.of('data.delete').length;
    const reason = 'They closed the business';
    const answer = await app.staff.owner.call('customer.delete', { org_id, reason });
    if (answer.status !== 'pending_approval') throw new Error(`It answered ${JSON.stringify(answer)}`);
    const { id } = answer.approval;
    const row = await app.find('platform_approvals', id);
    expect(row).toMatchObject({
      operation: 'customer.delete',
      state: 'pending',
      org_id,
      org_name: 'Old Mill',
      reason,
      asked_by: staff.owner.identityId,
      input: { deletes: 'organization', org_id, organization: 'Old Mill' },
    });
    const { counts } = await app.staff.support.ok('approval.get', { approval_id: id });
    expect(counts.find(({ kind }) => kind === 'products')).toMatchObject({ row_count: 1 });
    expect(app.fakes.jobs.of('data.delete')).toHaveLength(before);
    expect((await list()).items.find((one) => one.id === org_id)).toMatchObject({ requests_waiting: 1 });
    expect(
      (await app.audit('customer.delete')).findLast(({ record_id }) => record_id === org_id),
    ).toMatchObject({
      outcome: 'pending_approval',
      reason,
      record_id: org_id,
    });
    // The same request while it waits is the one that waits.
    const again = await app.staff.owner.call('customer.delete', { org_id, reason: 'They asked twice' });
    expect(again).toMatchObject({ status: 'pending_approval', approval: { id } });
  });

  test('has one request at a time for an organization, whatever was added to it since', async () => {
    const { id: org_id } = await buildOrganization(app.build, { name: 'Busy Mill' });
    const ask = async () => {
      const answer = await app.staff.owner.call('customer.delete', { org_id, reason: 'They asked us to' });
      if (answer.status !== 'pending_approval') throw new Error(`It answered ${JSON.stringify(answer)}`);
      return answer.approval.id;
    };
    const waiting = async () =>
      (await app.staff.owner.ok('approval.list', { org_id, states: ['pending'] })).items.map(({ id }) => id);
    const first = await ask();
    await buildProduct(app.build, { org_id, name: 'Oats' });
    expect(await ask()).toBe(first);
    expect(await waiting()).toEqual([first]);
    // After a no nothing is left that could still be approved.
    await app.staff.owner.ok('approval.reject', { approval_id: first, reason: 'They stay' });
    expect(await waiting()).toEqual([]);
    const next = await Promise.all([ask(), ask()]);
    expect(new Set(next).size).toBe(1);
    expect(next[0]).not.toBe(first);
    const { counts } = await app.staff.owner.ok('approval.get', { approval_id: next[0] ?? '' });
    expect(counts.find(({ kind }) => kind === 'products')).toMatchObject({ row_count: 1 });
    // One whose time is over makes room for a new one.
    await sql('update platform_approvals set expires_at = $2 where id = $1', [next[0], app.build.at(-1)]);
    expect(await ask()).not.toBe(next[0]);
  });

  test('is refused without a reason and for no organization', async () => {
    const reason = 'They closed the business';
    expect(
      await app.staff.owner.refused('customer.delete', { org_id: tidewater.id, reason: ' ' }),
    ).toMatchObject({ reason: 'invalid' });
    expect(await app.staff.owner.refused('customer.delete', { org_id: randomUUID(), reason })).toMatchObject({
      reason: 'not_found',
    });
  });
});
