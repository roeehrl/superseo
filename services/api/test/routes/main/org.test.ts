import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { buildDraft } from '@superseo/testing/builders/draft';
import { buildChatThread } from '@superseo/testing/builders/knowledge_agents';
import {
  buildAccessEntry,
  buildAuditEntry,
  buildExportSchedule,
  buildFile,
  buildSavedQuery,
} from '@superseo/testing/builders/mcp_events_platform';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildIdentity, buildMembership, buildOrganization } from '@superseo/testing/builders/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const org_id = codonic.id;
const asOwner = <Result>(work: Parameters<TestApp['owner']['transaction']>[1]) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, work) as Promise<Result>;

/** A person who is signed in and works in no organization. */
const alone = (identityId: string) =>
  app.caller({
    kind: 'person',
    server: 'main',
    channel: 'app',
    identityId,
    name: 'Alone',
    orgId: null,
    membershipId: null,
    role: null,
    scopeOrgIds: null,
    sessionId: null,
    signedInAt: app.clock.now(),
  });

/** Sets one of the two pauses as if it had been so before. */
async function setPause(paused: 'agents' | 'outbound', isOn: boolean): Promise<void> {
  await asOwner((trx) =>
    trx
      .updateTable('org_settings')
      .set({ [`${paused}_paused`]: isOn, [`${paused}_paused_at`]: app.build.at() })
      .where('org_id', '=', org_id)
      .execute(),
  );
}

describe('org.list', () => {
  test('lists where a person is a member, by name, with their role', async () => {
    const identity = await buildIdentity(app.build);
    for (const [name, role] of [
      ['Birch', 'viewer'],
      ['Aspen', 'owner'],
      ['Cedar', 'member'],
    ] as const) {
      const organization = await buildOrganization(app.build, { name });
      await buildMembership(app.build, { org_id: organization.id, identity_id: identity.id, role });
    }
    const { items: none } = await app.as.viewer.ok('org.list', {});
    expect(none).toEqual([
      {
        org_id,
        name: 'Codonic',
        membership_id: people.sam.membershipId,
        role: 'viewer',
        is_current: true,
      },
    ]);
    const many = alone(identity.id);
    const first = await many.ok('org.list', { limit: 2 });
    expect(first.items.map(({ name, role }) => [name, role])).toEqual([
      ['Aspen', 'owner'],
      ['Birch', 'viewer'],
    ]);
    const second = await many.ok('org.list', { limit: 2, cursor: first.next_cursor ?? '' });
    expect(second.items.map(({ name }) => name)).toEqual(['Cedar']);
    expect(second.next_cursor).toBeNull();
  });

  test('goes on after the last row, also when the person has left that organization', async () => {
    const identity = await buildIdentity(app.build);
    const places: { id: string; membership: string }[] = [];
    // Two of one name: the id tells their order.
    for (const name of ['Alder', 'Bay', 'Bay', 'cypress']) {
      const { id } = await buildOrganization(app.build, { name });
      const { id: membership } = await buildMembership(app.build, { org_id: id, identity_id: identity.id });
      places.push({ id, membership });
    }
    const person = alone(identity.id);
    const whole = (await person.ok('org.list', {})).items.map(({ org_id: id }) => id);
    expect(whole).toHaveLength(4);
    const first = await person.ok('org.list', { limit: 2 });
    expect(first.items.map(({ org_id: id }) => id)).toEqual(whole.slice(0, 2));
    const last = places.find(({ id }) => id === whole[1]);
    await asOwner((trx) =>
      trx
        .updateTable('memberships')
        .set({ state: 'removed', removed_at: app.build.at() })
        .where('id', '=', last?.membership ?? '')
        .execute(),
    );
    const second = await person.ok('org.list', { limit: 2, cursor: first.next_cursor ?? '' });
    expect(second.items.map(({ org_id: id }) => id)).toEqual(whole.slice(2));
    expect(second.next_cursor).toBeNull();
    const byTime = Buffer.from(JSON.stringify([app.build.at().toISOString(), org_id])).toString('base64url');
    expect(await person.refused('org.list', { cursor: byTime })).toMatchObject({ field: 'cursor' });
  });

  test('tells an agent of the one organization it is bound to', async () => {
    const second = await buildOrganization(app.build, { name: 'Second home' });
    await buildMembership(app.build, {
      org_id: second.id,
      identity_id: people.dana.identityId,
      role: 'owner',
    });
    expect((await app.as.owner.ok('org.list', {})).items).toHaveLength(2);
    expect((await app.agent.read_only.ok('org.list', {})).items.map(({ name }) => name)).toEqual(['Codonic']);
    const product = await buildProduct(app.build, { org_id });
    const supervisor = app.platformAgent('supervisor', { productId: product.id });
    expect((await supervisor.ok('org.list', {})).items).toEqual([
      { org_id, name: 'Codonic', membership_id: null, role: null, is_current: true },
    ]);
  });
});

describe('org.get', () => {
  test('answers the organization with its pauses and no stop of the platform', async () => {
    const got = await app.as.viewer.ok('org.get', {});
    expect(got).toMatchObject({
      org_id,
      name: 'Codonic',
      plan: 'internal',
      time_zone: 'Europe/Berlin',
      default_language: 'en',
      pauses: { agents: { is_on: false, changed_by: null, changed_at: null } },
      platform_stops: [],
    });
  });

  test('shows what the platform stops, without the name of an operation of its team', async () => {
    const stop = (key: string, of: string | null, mailbox_id: string | null = null) =>
      app.build.row('feature_switches', {
        key,
        org_id: of,
        mailbox_id,
        is_on: true,
        reason: 'A reason of the team',
        set_at: app.build.at(),
      });
    const made = [await stop('kill.browser', null), await stop('abuse.sending_suspend', org_id)];
    await stop('kill.org_agents', tidewater.id);
    await stop('cloud_signed_in', org_id);
    const got = await app.as.viewer.ok('org.get', {});
    expect(got.platform_stops).toHaveLength(2);
    expect(got.platform_stops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stops: 'browser', since: app.build.at().toISOString() }),
        expect.objectContaining({ stops: 'outbound', mailbox_id: null }),
      ]),
    );
    expect(JSON.stringify(got)).not.toMatch(/kill|abuse|A reason of the team/);
    await asOwner((trx) => trx.deleteFrom('feature_switches').execute());
    expect(made).toHaveLength(2);
  });

  test('shows the hard form of a switch, which the configuration sets', async () => {
    const stopped = await createTestApp({ environment: { OUTBOUND: 'off', AGENTS: 'off' } });
    try {
      const { platform_stops } = await stopped.as.viewer.ok('org.get', {});
      expect(platform_stops.map(({ stops, since }) => [stops, since])).toEqual([
        ['outbound', null],
        ['agents', null],
      ]);
      const answer = await stopped.as.admin.call('org.outbound_resume', {});
      expect(answer).toMatchObject({
        status: 'needs_confirm',
        would: { what: expect.stringContaining('stopped by the platform') },
      });
    } finally {
      await stopped.close();
    }
  });
});

describe('org.create', () => {
  test('makes the caller its owner, with settings and an orchestrator', async () => {
    const made = await app.as.viewer.ok('org.create', { name: '  Fernbank ', time_zone: 'Asia/Tokyo' });
    expect(made).toMatchObject({
      name: 'Fernbank',
      time_zone: 'Asia/Tokyo',
      default_language: 'en',
      role: 'owner',
      needs_new_login: false,
    });
    const rows = await asOwner<{ settings: unknown; members: unknown[]; agents: unknown[] }>(async (trx) => ({
      settings: await trx
        .selectFrom('org_settings')
        .select(['level_ceiling', 'agents_paused'])
        .where('org_id', '=', made.org_id)
        .executeTakeFirst(),
      members: await trx
        .selectFrom('memberships')
        .select(['id', 'identity_id', 'role', 'state'])
        .where('org_id', '=', made.org_id)
        .execute(),
      agents: await trx.selectFrom('agents').select('kind').where('org_id', '=', made.org_id).execute(),
    }));
    expect(rows).toEqual({
      settings: { level_ceiling: 'summaries', agents_paused: false },
      members: [
        { id: made.membership_id, identity_id: people.sam.identityId, role: 'owner', state: 'active' },
      ],
      agents: [{ kind: 'orchestrator' }],
    });
    expect(
      (await app.as.viewer.ok('org.list', {})).items.map(({ name, is_current }) => [name, is_current]),
    ).toEqual([
      ['Codonic', true],
      ['Fernbank', false],
    ]);
    // The people of the organization it was called from read no name of the new one.
    const audit = (await app.audit('org.create')).at(-1);
    expect(audit).toMatchObject({ org_id, record_id: made.org_id, record_name: '' });
  });

  test('starts with the ceiling that the platform set for its plan', async () => {
    await app.build.row('platform_settings', {
      key: 'level.default',
      value: { default: 'read', internal: 'full' },
    });
    const { org_id: id } = await app.as.member.ok('org.create', { name: 'Ceiling' });
    const settings = await asOwner<{ level_ceiling: string }>((trx) =>
      trx
        .selectFrom('org_settings')
        .select('level_ceiling')
        .where('org_id', '=', id)
        .executeTakeFirstOrThrow(),
    );
    expect(settings.level_ceiling).toBe('full');
  });

  test('works for a person with no organization, in their own time zone', async () => {
    const identity = await buildIdentity(app.build, { time_zone: 'America/Lima' });
    const person = alone(identity.id);
    expect((await person.ok('org.list', {})).items).toEqual([]);
    const made = await person.ok('org.create', { name: 'First', default_language: 'es' });
    expect(made).toMatchObject({ time_zone: 'America/Lima', default_language: 'es' });
    expect((await person.ok('org.list', {})).items).toMatchObject([{ name: 'First', role: 'owner' }]);

    // The organization begins with the event of its own making, which is handed on like any other.
    expect(await app.events(made.org_id)).toMatchObject([
      {
        name: 'org.create',
        operation: 'org.create',
        record_kind: 'organization',
        record_id: made.org_id,
        number: 1,
        caller_kind: 'person',
        identity_id: identity.id,
        membership_id: made.membership_id,
      },
    ]);
    expect(app.fakes.jobs.of('event.dispatch')).toContainEqual(
      expect.objectContaining({
        payload: { org_id: made.org_id },
        key: `event.dispatch:${made.org_id}`,
      }),
    );
    const rows = (await app.audit('org.create')).filter(({ record_id }) => record_id === made.org_id);
    expect(rows).toMatchObject([{ org_id: null, outcome: 'ok', identity_id: identity.id }]);
  });

  test('falls back to UTC where the person has a time zone that is none', async () => {
    const identity = await buildIdentity(app.build, { time_zone: '-0300' });
    const made = await alone(identity.id).ok('org.create', { name: 'Zoneless' });
    expect(made.time_zone).toBe('UTC');
  });

  test('tells an agent that it needs a new login there, and refuses a wrong time zone', async () => {
    expect(await app.agent.operate.ok('org.create', { name: 'By an agent' })).toMatchObject({
      needs_new_login: true,
    });
    expect(
      await app.as.viewer.refused('org.create', { name: 'Nowhere', time_zone: 'Mars/Base' }),
    ).toMatchObject({
      reason: 'invalid',
      field: 'time_zone',
    });
    // The database reads an offset with the opposite sign, or not at all.
    for (const time_zone of ['-0300', '+05:00', '05:00', '']) {
      const refused = { reason: 'invalid', field: 'time_zone' };
      expect(await app.as.viewer.refused('org.create', { name: 'Offset', time_zone })).toMatchObject(refused);
      expect(await app.as.admin.refused('org.update', { time_zone })).toMatchObject(refused);
    }
    expect(await app.as.viewer.refused('org.create', { name: ' ' })).toMatchObject({ reason: 'invalid' });
  });

  test('the database lets nobody but a person make one', async () => {
    const make = app.database.api.transaction({ kind: 'job', app: 'app' }, (trx) =>
      sql`select app.create_organization(gen_random_uuid(), gen_random_uuid(), 'By a job', 'UTC', 'en')`.execute(
        trx,
      ),
    );
    await expect(make).rejects.toThrow('Only a person makes an organization');
  });
});

describe('org.update', () => {
  test('changes what it is given, and keeps the old default as a language', async () => {
    const before = await app.as.admin.ok('org.get', {});
    const after = await app.as.admin.ok('org.update', { name: 'Codonic Labs', default_language: 'de' });
    expect(after).toMatchObject({
      name: 'Codonic Labs',
      time_zone: before.time_zone,
      default_language: 'de',
      other_languages: expect.arrayContaining(['en']),
    });
    expect(after.other_languages).not.toContain('de');
    expect((await app.audit('org.update')).at(-1)).toMatchObject({
      record_kind: 'organization',
      record_name: 'Codonic Labs',
      details: {
        name: { before: 'Codonic', after: 'Codonic Labs' },
        default_language: { before: 'en', after: 'de' },
      },
    });
    expect((await app.as.admin.ok('org.update', { time_zone: 'america/lima' })).time_zone).toBe(
      'America/Lima',
    );
    await app.as.admin.ok('org.update', { time_zone: before.time_zone });
    const back = await app.as.admin.ok('org.update', { name: 'Codonic', default_language: 'en' });
    expect(back.default_language).toBe('en');
    expect(back.other_languages).toContain('de');
    expect((await app.other.ok('org.get', {})).name).toBe('Tidewater');
  });

  test('writes no event for what is so already, and refuses nothing and nonsense', async () => {
    const events = (await app.events()).length;
    await app.as.admin.ok('org.update', { name: 'Codonic' });
    expect(await app.events()).toHaveLength(events);
    expect(await app.as.admin.refused('org.update', {})).toMatchObject({ reason: 'invalid' });
    expect(await app.as.admin.refused('org.update', { time_zone: 'Mars/Base' })).toMatchObject({
      reason: 'invalid',
      field: 'time_zone',
    });
    expect(await app.as.admin.refused('org.update', { default_language: 'english' })).toMatchObject({
      reason: 'invalid',
    });
  });
});

let languages = 0;
let saved = 0;
conforms(
  'main',
  'org',
  () => app,
  {
    'org.list': () => ({}),
    'org.get': () => ({}),
    'org.create': () => ({ name: 'Another organization' }),
    'org.update': () => {
      languages += 1;
      return { default_language: languages % 2 === 1 ? 'fr' : 'en' };
    },
    'org.search': async () => {
      const product = await buildProduct(app.build, { org_id });
      await buildDraft(app.build, { org_id, product_id: product.id });
      return { words: 'note' };
    },
    'org.agents_pause': async () => {
      await setPause('agents', false);
      return {};
    },
    'org.agents_resume': async () => {
      await setPause('agents', true);
      return {};
    },
    'org.outbound_pause': async () => {
      await setPause('outbound', false);
      return {};
    },
    'org.outbound_resume': async () => {
      await setPause('outbound', true);
      return {};
    },
    'org.audit_list': async () => {
      await buildAuditEntry(app.build, { org_id });
      return { with_activity: true };
    },
    'org.access_list': async () => {
      await buildAccessEntry(app.build, { org_id });
      return {};
    },
    'org.query_run': async () => {
      await buildProduct(app.build, { org_id });
      return { sql: 'select state, count(*) from products group by state' };
    },
    'org.query_list': async () => {
      await buildSavedQuery(app.build, { org_id });
      return {};
    },
    'org.query_save': () => {
      saved += 1;
      return { name: `Saved ${saved}`, sql: 'select name from products' };
    },
    'org.query_remove': async () => ({ query_id: (await buildSavedQuery(app.build, { org_id })).id }),
    'org.export_start': () => ({ records: ['drafts'] }),
    'org.export_list': async () => {
      await buildFile(app.build, { org_id });
      return {};
    },
    'org.export_schedule_list': async () => {
      await buildExportSchedule(app.build, { org_id });
      return {};
    },
    'org.export_schedule_set': () => ({ records: ['drafts'], every: 'week' }),
    'org.data_delete': async () => {
      await buildChatThread(app.build, { org_id, owner_identity_id: people.dana.identityId });
      return { data_class: 'chats' };
    },
    'org.delete': () => ({}),
  },
  {
    unread: {
      // The log is append-only and keeps the ids of what is gone (24 section 13), so none of them is looked up.
      'org.audit_list': Object.fromEntries(
        ['', 'id', 'membership', 'login', 'run', 'product', 'record'].map((word) => [word, 'it may be gone']),
      ),
      'org.access_list': Object.fromEntries(
        ['membership', 'login', 'run'].map((word) => [word, 'it may be gone']),
      ),
    },
  },
);
