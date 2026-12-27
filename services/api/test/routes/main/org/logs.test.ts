import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, staff, type TestApp } from '@superseo/api/testing';
import { buildApiToken } from '@superseo/testing/builders/access';
import { buildApproval, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import {
  buildAccessEntry,
  buildAuditEntry,
  buildMcpCall,
  buildSupportSession,
} from '@superseo/testing/builders/mcp_events_platform';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

let app: TestApp;
let product_id: string;
beforeAll(async () => {
  app = await createTestApp();
  product_id = (await buildProduct(app.build, { org_id: codonic.id })).id;
});
afterAll(() => app.close());

const org_id = codonic.id;
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const iso = (offset: number) => app.build.at(offset).toISOString();

describe('org.audit_list', () => {
  test('a change of a person, one of their agent, and a refusal', async () => {
    await app.as.admin.ok('settings.approval_expiry_set', { approval_expiry_days: 5 });
    await app.agent.administer.ok('settings.approval_expiry_set', { approval_expiry_days: 6 });
    await app.as.viewer.refused('settings.approval_expiry_set', { approval_expiry_days: 4 });
    const { items, activity } = await app.as.admin.ok('org.audit_list', {
      operation: 'settings.approval_expiry_set',
    });
    expect(activity).toBeNull();
    expect(items).toHaveLength(3);
    const by = (kind: string, outcome: string) =>
      items.find((item) => item.caller.kind === kind && item.outcome === outcome);
    expect(by('person', 'ok')).toMatchObject({
      effect: 'WRITE',
      channel: 'app',
      caller: { name: 'Omar Haddad', role: 'admin', client: null, membership_id: people.omar.membershipId },
      record: { kind: 'org_settings', id: org_id },
      refusal: null,
      approval: null,
      details: { before: 7, after: 5 },
    });
    expect(by('person_agent', 'ok')).toMatchObject({
      channel: 'connector',
      caller: { name: 'Dana Reyes', role: 'owner', client: expect.any(String), login_id: expect.any(String) },
    });
    expect(by('person', 'refused')).toMatchObject({
      caller: { name: 'Sam Okafor' },
      refusal: { reason: 'role', needs: 'admin' },
    });
  });

  test('what the platform did with no person there, and who gave the approval', async () => {
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id,
      state: 'active',
      given_by: people.dana.membershipId,
      given_at: app.build.at(),
      starts_at: app.build.at(),
      venue_id: (await buildVenue(app.build)).id,
      examples: JSON.stringify([{}, {}, {}]),
    });
    const approval = await buildApproval(app.build, {
      org_id,
      state: 'approved',
      decided_by: people.omar.membershipId,
      decided_at: app.build.at(),
      decided_channel: 'app',
      decided_session_id: randomUUID(),
      use_by: app.build.at(day),
    });
    const run = await buildRun(app.build, { org_id, agent_type: 'supervisor', product_id });
    const agent = { caller_kind: 'platform_agent', channel: null, agent_type: 'supervisor', run_id: run.id };
    const released = await buildAuditEntry(app.build, {
      org_id,
      operation: 'draft.release',
      outcome: 'released',
      details: { approval_id: randomUUID(), standing_approval_id: standing.id },
      ...agent,
    });
    const ran = await buildAuditEntry(app.build, {
      org_id,
      operation: 'draft.release',
      details: { approval_id: approval.id },
    });
    const byJob = await buildAuditEntry(app.build, {
      org_id,
      operation: 'decision.default',
      caller_kind: 'job',
      channel: null,
      job_kind: 'decision.default',
      record_kind: 'plan_item',
      record_id: randomUUID(),
      record_name: 'A guide',
      details: { default_action: 'accept' },
    });
    const { items } = await app.as.admin.ok('org.audit_list', { limit: 200 });
    const of = (id: string) => items.find((item) => item.id === id);
    expect(of(released.id)).toMatchObject({
      outcome: 'released',
      caller: { name: 'The supervisor', role: null, agent_type: 'supervisor', run_id: run.id },
      approval: { standing_approval_id: standing.id, given_by: { name: 'Dana Reyes' } },
    });
    expect(of(ran.id)?.approval).toMatchObject({
      approval_id: approval.id,
      standing_approval_id: null,
      given_by: { name: 'Omar Haddad' },
    });
    expect(of(byJob.id)).toMatchObject({
      caller: { name: 'The platform', job_kind: 'decision.default' },
      record: { kind: 'plan_item', name: 'A guide' },
      details: { default_action: 'accept' },
    });
  });

  test('names nobody as the giver of an approval that was not given', async () => {
    const decided = {
      decided_by: people.omar.membershipId,
      decided_at: app.build.at(),
      decided_channel: 'app',
      decided_session_id: randomUUID(),
    };
    const giverOf = async (values: Partial<Parameters<typeof buildApproval>[1]>) => {
      const approval = await buildApproval(app.build, { org_id, ...values });
      const row = await buildAuditEntry(app.build, {
        org_id,
        operation: 'approval.request',
        details: { approval_id: approval.id },
      });
      const { items } = await app.as.admin.ok('org.audit_list', { id: row.id });
      expect(items[0]?.approval).toMatchObject({ approval_id: approval.id });
      return items[0]?.approval?.given_by ?? null;
    };
    expect(await giverOf({ state: 'pending' })).toBeNull();
    expect(await giverOf({ state: 'sent_back', ...decided, decision_note: 'Shorter' })).toBeNull();
    expect(await giverOf({ state: 'expired', expired_at: app.build.at() })).toBeNull();
    // Given, and then not used in time.
    expect(await giverOf({ state: 'expired', expired_at: app.build.at(), ...decided })).toMatchObject({
      name: 'Omar Haddad',
    });
  });

  test('says which product an agent of the platform worked for, with a record or without', async () => {
    const lamp = await buildProduct(app.build, { org_id, key: 'lamp', name: 'Lamp' });
    const run = await buildRun(app.build, { org_id, agent_type: 'drafter', product_id: lamp.id });
    const refused = { outcome: 'refused', refusal_reason: 'scope' };
    const agent = { org_id, caller_kind: 'platform_agent', channel: null } as const;
    const byRun = await buildAuditEntry(app.build, {
      ...agent,
      ...refused,
      agent_type: 'drafter',
      run_id: run.id,
    });
    const byRow = await buildAuditEntry(app.build, {
      ...agent,
      agent_type: 'supervisor',
      product_id: lamp.id,
    });
    const person = await buildAuditEntry(app.build, { org_id, product_id: lamp.id });
    const { items } = await app.as.admin.ok('org.audit_list', { limit: 200 });
    const of = (id: string) => items.find((item) => item.id === id);
    const shown = { id: lamp.id, key: 'lamp', name: 'Lamp' };
    expect(of(byRun.id)).toMatchObject({ record: null, caller: { name: 'The drafter', product: shown } });
    expect(of(byRow.id)).toMatchObject({ record: null, caller: { product: shown } });
    expect(of(person.id)?.caller.product).toBeNull();

    const read = await buildAccessEntry(app.build, {
      org_id,
      caller_kind: 'platform_agent',
      agent_type: 'drafter',
      run_id: run.id,
    });
    const reads = await app.as.admin.ok('org.access_list', { caller_kind: 'platform_agent' });
    expect(reads.items).toMatchObject([{ id: read.id, caller: { product: shown } }]);
  });

  test("leaves out the changes of the platform's own team, and keeps a support session's", async () => {
    const own = await buildAuditEntry(app.build, { org_id, operation: 'customer.note_add' });
    const support = await buildAuditEntry(app.build, {
      org_id,
      operation: 'customer.note_add',
      caller_kind: 'support',
      person_name: 'Platform Owner',
      support_session_id: randomUUID(),
    });
    const ids = (await app.as.admin.ok('org.audit_list', { limit: 200 })).items.map(({ id }) => id);
    expect(ids).toContain(support.id);
    expect(ids).not.toContain(own.id);
  });

  test('filters, pages and counts by hour, caller and outcome', async () => {
    const at = (offset: number) => app.build.at(offset - 10 * day);
    const range = {
      from: at(0).toISOString(),
      to: at(3 * hour).toISOString(),
    };
    const make = (offset: number, values: Partial<Parameters<typeof buildAuditEntry>[1]> = {}) =>
      buildAuditEntry(app.build, { org_id, at: at(offset), ...values });
    const refused = { outcome: 'refused', refusal_reason: 'level', needed: 'administer' };
    await make(0);
    await make(minute, { caller_kind: 'person_agent', client_name: 'An agent', product_id });
    await make(hour, { caller_kind: 'person_agent', ...refused });
    await make(hour + minute, { caller_kind: 'platform_agent', agent_type: 'drafter' });
    await make(2 * hour, { caller_kind: 'job', job_kind: 'decision.default' });
    const edge = await make(3 * hour);

    const first = await app.as.admin.ok('org.audit_list', { ...range, limit: 3, with_activity: true });
    expect(first.items).toHaveLength(3);
    const second = await app.as.admin.ok('org.audit_list', {
      ...range,
      limit: 3,
      cursor: first.next_cursor ?? '',
    });
    expect(second.items).toHaveLength(2);
    expect(second.next_cursor).toBeNull();
    const seen = [...first.items, ...second.items];
    expect(seen.map((item) => item.at)).toEqual([...seen.map((item) => item.at)].sort().reverse());
    expect(seen.map(({ id }) => id)).not.toContain(edge.id);

    expect(first.activity?.total).toBe(5);
    expect(first.activity?.by_hour).toHaveLength(5);
    expect(first.activity?.by_hour).toEqual(
      expect.arrayContaining([
        { hour: at(0).toISOString(), lane: 'people', count: 1 },
        { hour: at(0).toISOString(), lane: 'coding_agents', count: 1 },
        { hour: at(hour).toISOString(), lane: 'refused', count: 1 },
        { hour: at(hour).toISOString(), lane: 'platform', count: 1 },
        { hour: at(2 * hour).toISOString(), lane: 'platform', count: 1 },
      ]),
    );
    expect(first.activity?.by_caller).toContainEqual({ kind: 'person_agent', count: 2 });
    expect(first.activity?.by_outcome).toEqual(
      expect.arrayContaining([
        { outcome: 'ok', count: 4 },
        { outcome: 'refused', count: 1 },
      ]),
    );

    const count = async (filter: object) =>
      (await app.as.admin.ok('org.audit_list', { ...range, ...filter })).items.length;
    expect(await count({ lane: 'platform' })).toBe(2);
    expect(await count({ lane: 'coding_agents' })).toBe(1);
    expect(await count({ caller_kind: 'person_agent' })).toBe(2);
    expect(await count({ outcome: 'refused', refusal: 'level' })).toBe(1);
    expect(await count({ agent_type: 'drafter' })).toBe(1);
    expect(await count({ product_id })).toBe(1);
    expect(await count({ id: edge.id })).toBe(0);
  });

  test('filters by who did it and by the record', async () => {
    const row = (values: Partial<Parameters<typeof buildAuditEntry>[1]>) =>
      buildAuditEntry(app.build, { org_id, at: app.build.at(-20 * day), ...values });
    const run = await buildRun(app.build, { org_id, agent_type: 'drafter', product_id });
    const [login_id, record_id] = [randomUUID(), randomUUID()];
    const { membershipId: membership_id } = people.lin;
    const byPerson = await row({ membership_id });
    const byLogin = await row({ caller_kind: 'person_agent', membership_id, login_id });
    const byRun = await row({ caller_kind: 'platform_agent', agent_type: 'drafter', run_id: run.id });
    const ofRecord = await row({ record_kind: 'fact', record_id });
    const ofKind = await row({ record_kind: 'fact', record_id: randomUUID() });
    const found = async (filter: object) => {
      const range = { from: iso(-20 * day), to: iso(-20 * day + minute) };
      const { items } = await app.as.admin.ok('org.audit_list', { ...range, ...filter });
      return items.map(({ id }) => id).sort();
    };
    const only = (...rows: { id: string }[]) => rows.map(({ id }) => id).sort();
    expect(await found({})).toEqual(only(byPerson, byLogin, byRun, ofRecord, ofKind));
    expect(await found({ membership_id })).toEqual(only(byPerson, byLogin));
    expect(await found({ login_id })).toEqual(only(byLogin));
    expect(await found({ run_id: run.id })).toEqual(only(byRun));
    expect(await found({ record_kind: 'fact' })).toEqual(only(ofRecord, ofKind));
    expect(await found({ record_id })).toEqual(only(ofRecord));
  });

  test('takes several kinds of caller at once, in the rows and in the counts', async () => {
    const at = app.build.at(-15 * day);
    const made = (caller_kind: string) =>
      buildAuditEntry(app.build, { org_id, at, caller_kind, channel: null });
    const [agent, job] = [await made('platform_agent'), await made('job')];
    await made('support');
    const { items, activity } = await app.as.admin.ok('org.audit_list', {
      from: at.toISOString(),
      to: new Date(at.getTime() + minute).toISOString(),
      caller_kinds: ['platform_agent', 'job'],
      with_activity: true,
    });
    expect(items.map(({ id }) => id).sort()).toEqual([agent.id, job.id].sort());
    expect(activity?.total).toBe(2);
    const none = { caller_kinds: [] } as unknown as { caller_kinds: ['job'] };
    expect(await app.as.admin.refused('org.audit_list', none)).toMatchObject({ field: 'caller_kinds' });
  });

  test("says of a coding agent's call what its login held and how long it took", async () => {
    const operation = 'settings.autonomy_set';
    const login_id = (await app.agent.operate.ok('mcp.whoami', {})).client?.login_id ?? null;
    const refused = { operation, outcome: 'refused', refusal_reason: 'level', needed: 'administer' };
    const audited = (offset: number, values: object = {}) =>
      buildAuditEntry(app.build, {
        ...{ org_id, caller_kind: 'person_agent', login_id, at: app.build.at(-12 * day + offset) },
        ...refused,
        ...values,
      });
    const called = (offset: number, duration_ms: number, values: object = {}) =>
      buildMcpCall(app.build, {
        ...{ org_id, login_id, effect: 'DANGER', duration_ms, at: app.build.at(-12 * day + offset) },
        ...refused,
        ...values,
      });
    const callOf = async (id: string) => (await app.as.admin.ok('org.audit_list', { id })).items[0]?.call;

    const quick = await audited(10);
    await called(13, 12);
    // Another outcome, another operation and another login at the same moment are other calls.
    await called(13, 90, { outcome: 'ok', refusal_reason: null, needed: null });
    await called(13, 91, { operation: 'settings.backup_person_set' });
    await called(13, 92, { login_id: randomUUID() });
    expect(await callOf(quick.id)).toEqual({ level: 'operate', duration_ms: 12 });

    // The next one is a minute after, and slow: the row of the audit log falls into its time.
    const slow = await audited(minute + 100);
    await called(minute + 4000, 4000);
    expect(await callOf(slow.id)).toEqual({ level: 'operate', duration_ms: 4000 });
    expect(await callOf(quick.id)).toEqual({ level: 'operate', duration_ms: 12 });

    // Two side by side cannot be told apart, and a call that has no row says so.
    const twin = await audited(5 * minute);
    await called(5 * minute + 5, 20);
    await called(5 * minute + 6, 30);
    expect(await callOf(twin.id)).toEqual({ level: 'operate', duration_ms: null });
    const token = await buildApiToken(app.build, 'script.logs', {
      ...{ kind: 'script', label: 'Nightly', level: 'read_only', org_id },
      identity_id: people.dana.identityId,
    });
    const script = await audited(10 * minute, { login_id: null, token_id: token.id });
    expect(await callOf(script.id)).toEqual({ level: 'read_only', duration_ms: null });
    await called(10 * minute + 7, 7, { login_id: null, token_id: token.id });
    expect(await callOf(script.id)).toEqual({ level: 'read_only', duration_ms: 7 });

    const person = await audited(20 * minute, { caller_kind: 'person', login_id: null });
    expect(await callOf(person.id)).toBeUndefined();
  });

  test('has the call of an agent that was refused a moment ago', async () => {
    await app.agent.operate.refused('settings.default_wait_set', { default_wait_hours: 12 });
    const { items } = await app.as.admin.ok('org.audit_list', { operation: 'settings.default_wait_set' });
    expect(items).toMatchObject([
      { refusal: { reason: 'level', needs: 'administer' }, call: { level: 'operate', duration_ms: 0 } },
    ]);
  });

  test('refuses a range that ends before it begins, and counts over too long a one', async () => {
    expect(await app.as.admin.refused('org.audit_list', { from: iso(0), to: iso(0) })).toMatchObject({
      reason: 'invalid',
      field: 'to',
    });
    const long = { from: iso(-32 * day), to: iso(0), with_activity: true };
    expect(await app.as.admin.refused('org.audit_list', long)).toMatchObject({
      reason: 'invalid',
      field: 'from',
    });
  });
});

describe('org.access_list', () => {
  test('a file, a sign-in code with its account and site, and an operation of the platform', async () => {
    const venue = await buildVenue(app.build);
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id, handle: 'codonic-dev' });
    const file = await buildAccessEntry(app.build, {
      org_id,
      caller_kind: 'person_agent',
      person_name: 'Dana Reyes',
      membership_id: people.dana.membershipId,
      client_name: 'A coding agent',
      record_kind: 'product_source',
      record_id: randomUUID(),
      subject: 'src/index.ts',
    });
    const code = await buildAccessEntry(app.build, {
      org_id,
      kind: 'sign_in_code',
      caller_kind: 'job',
      subject: 'noreply@forum.example',
      account_id: account.id,
      site: 'forum.example',
    });
    const { items } = await app.as.admin.ok('org.access_list', {});
    const of = (id: string) => items.find((item) => item.id === id);
    expect(of(file.id)).toMatchObject({
      kind: 'repository_file',
      subject: 'src/index.ts',
      caller: { name: 'Dana Reyes', client: 'A coding agent', role: 'owner' },
      record: { kind: 'product_source' },
      account: null,
    });
    expect(of(code.id)).toMatchObject({
      subject: 'noreply@forum.example',
      account: { id: account.id, name: 'codonic-dev' },
      site: 'forum.example',
      caller: { name: 'The platform' },
    });
    const only = await app.as.admin.ok('org.access_list', { kind: 'sign_in_code' });
    expect(only.items.map(({ id }) => id)).toEqual([code.id]);
    expect(only.support_sessions).toEqual([]);
    const byJob = await app.as.admin.ok('org.access_list', { caller_kind: 'job' });
    expect(byJob.items.map(({ id }) => id)).toEqual([code.id]);
  });

  test('support sessions: the open one first, with who, how long, why and what was opened', async () => {
    const make = (values: Partial<Parameters<typeof buildSupportSession>[1]>) =>
      buildSupportSession(app.build, { org_id, identity_id: staff.owner.identityId, ...values });
    const over = await make({
      started_at: app.build.at(-2 * hour),
      ends_at: app.build.at(-2 * hour + 30 * minute),
      ended_at: app.build.at(-2 * hour + 12 * minute),
      how_ended: 'by_hand',
      write_enabled_at: app.build.at(-2 * hour + 5 * minute),
      write_reason: 'To mend a draft',
    });
    const open = await make({
      started_at: app.build.at(-10 * minute),
      ends_at: app.build.at(20 * minute),
      reads_as_role: 'member',
      reads_as_membership_id: people.lin.membershipId,
      reason: 'A question about drafts',
    });
    const step = (support_step: string, subject = '') => ({
      org_id,
      kind: 'support_session',
      caller_kind: 'support',
      person_name: 'Platform Owner',
      support_session_id: open.id,
      support_step,
      subject,
      at: app.build.at(-9 * minute),
    });
    await buildAccessEntry(app.build, step('started'));
    await buildAccessEntry(app.build, step('screen_opened', 'Draft'));
    await buildAccessEntry(app.build, step('screen_opened', 'Draft'));

    const { items, support_sessions } = await app.as.admin.ok('org.access_list', { limit: 1 });
    expect(items).toHaveLength(1);
    expect(support_sessions).toEqual([
      {
        id: open.id,
        name: 'Platform Owner',
        reason: 'A question about drafts',
        is_open: true,
        reads_as: { role: 'member', member: expect.objectContaining({ name: 'Lin Wei' }) },
        started_at: open.started_at.toISOString(),
        ends_at: open.ends_at.toISOString(),
        how_ended: null,
        duration_seconds: 600,
        writing: null,
        screens: ['Draft'],
        operations: [],
      },
      expect.objectContaining({
        id: over.id,
        is_open: false,
        how_ended: 'by_hand',
        duration_seconds: 720,
        ends_at: over.ended_at?.toISOString(),
        writing: { enabled_at: over.write_enabled_at?.toISOString(), reason: 'To mend a draft' },
      }),
    ]);
    const one = await app.as.admin.ok('org.access_list', { support_session_id: open.id });
    expect(one.items).toHaveLength(3);
    expect(one.support_sessions.map(({ id }) => id)).toEqual([open.id]);
    const now = await app.as.admin.ok('org.access_list', { from: iso(-hour) });
    expect(now.support_sessions.map(({ id }) => id)).toEqual([open.id]);
    expect((await app.other.ok('org.access_list', {})).support_sessions).toEqual([]);

    const first = await app.as.admin.ok('org.access_list', { limit: 2 });
    const rest = await app.as.admin.ok('org.access_list', { cursor: first.next_cursor ?? '' });
    expect(rest.support_sessions).toEqual([]);
    const both = [...first.items, ...rest.items].map(({ id }) => id);
    expect(new Set(both).size).toBe(both.length);
  });

  test('lists every support session of the range, however many there were', async () => {
    const from = -40 * day;
    for (let n = 0; n < 60; n += 1) {
      await buildSupportSession(app.build, {
        org_id,
        identity_id: staff.owner.identityId,
        started_at: app.build.at(from + n * hour),
        ends_at: app.build.at(from + n * hour + 30 * minute),
        ended_at: app.build.at(from + n * hour + minute),
        how_ended: 'by_hand',
      });
    }
    const range = { from: iso(from), to: iso(from + 60 * hour) };
    const { support_sessions } = await app.as.admin.ok('org.access_list', range);
    expect(support_sessions).toHaveLength(60);
  });

  test('is narrowed to one member, login, run or type of agent, and to several kinds', async () => {
    const at = app.build.at(-25 * day);
    const { membershipId: membership_id } = people.lin;
    const [login_id, run_id] = [randomUUID(), randomUUID()];
    const read = (values: object) => buildAccessEntry(app.build, { org_id, at, ...values });
    const byPerson = await read({ caller_kind: 'person', membership_id });
    const byLogin = await read({ caller_kind: 'person_agent', membership_id, login_id });
    const byRun = await read({ caller_kind: 'platform_agent', agent_type: 'learner', run_id });
    const byJob = await read({ caller_kind: 'job' });
    await buildSupportSession(app.build, {
      ...{ org_id, identity_id: staff.owner.identityId, started_at: at },
      ends_at: app.build.at(-25 * day + 30 * minute),
      ended_at: app.build.at(-25 * day + minute),
      how_ended: 'by_hand',
    });
    const range = { from: at.toISOString(), to: new Date(at.getTime() + minute).toISOString() };
    const found = async (filter: object) => {
      const answer = await app.as.admin.ok('org.access_list', { ...range, ...filter });
      return { rows: answer.items.map(({ id }) => id).sort(), sessions: answer.support_sessions.length };
    };
    const only = (sessions: number, ...rows: { id: string }[]) => ({
      rows: rows.map(({ id }) => id).sort(),
      sessions,
    });
    expect(await found({})).toEqual(only(1, byPerson, byLogin, byRun, byJob));
    expect(await found({ membership_id })).toEqual(only(0, byPerson, byLogin));
    expect(await found({ login_id })).toEqual(only(0, byLogin));
    // The run and the login are gone, and what they read stays on record.
    expect(await found({ run_id })).toEqual(only(0, byRun));
    expect(await found({ agent_type: 'learner' })).toEqual(only(0, byRun));
    expect(await found({ caller_kinds: ['platform_agent', 'job'] })).toEqual(only(0, byRun, byJob));
    expect(await found({ caller_kinds: ['support', 'job'] })).toEqual(only(1, byJob));
    expect((await app.other.ok('org.access_list', { membership_id })).items).toEqual([]);
  });
});
