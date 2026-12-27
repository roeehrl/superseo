import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const settingsRow = () =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('org_settings').selectAll().where('org_id', '=', codonic.id).executeTakeFirstOrThrow(),
  );

describe('settings.get', () => {
  test('answers every setting with its default', async () => {
    const settings = await app.as.viewer.ok('settings.get', {});
    expect(settings).toMatchObject({
      general: { time_zone: 'Europe/Berlin', default_language: 'en', lesson_review: 'review' },
      approver_rule: 'any_member',
      approval_expiry_days: 7,
      default_wait_hours: 24,
      backup_person: { membership_id: people.omar.membershipId, name: 'Omar Haddad' },
      signin_from_vault: true,
      level: { ceiling: 'full', own: null },
      route_overrides: [],
    });
    expect(settings.autonomy.every((row) => row.value === 'default')).toBe(true);
    expect(settings.breakpoints.every((row) => !row.is_on)).toBe(true);
    expect(settings.kept.every((row) => row.days === row.platform_days)).toBe(true);
  });

  test('a second organization reads its own', async () => {
    const settings = await app.other.ok('settings.get', {});
    expect(settings.general.time_zone).toBe('Asia/Kolkata');
    expect(settings.backup_person).toBeNull();
  });
});

describe('settings.update', () => {
  test('changes what it is given and leaves the rest', async () => {
    const answer = await app.as.admin.ok('settings.update', {
      time_zone: 'Asia/Taipei',
      other_languages: ['de', 'en', 'de'],
      reminder_times: ['17:30', '09:00'],
      level_own: 'read',
    });
    expect(answer.general).toMatchObject({
      time_zone: 'Asia/Taipei',
      default_language: 'en',
      other_languages: ['de'],
      reminder_times: ['09:00', '17:30'],
      share_lessons: true,
    });
    expect(answer.level.subjects.every((row) => row.in_force === 'read')).toBe(true);
    expect((await app.other.ok('settings.get', {})).general.time_zone).toBe('Asia/Kolkata');
    await app.as.admin.ok('settings.update', { level_own: null });
  });

  test('refuses a time zone that is none, and a level above the ceiling', async () => {
    expect(await app.as.admin.refused('settings.update', { time_zone: 'Mars/Olympus' })).toMatchObject({
      reason: 'invalid',
      field: 'time_zone',
    });
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('org_settings')
        .set({ level_ceiling: 'summaries' })
        .where('org_id', '=', tidewater.id)
        .execute(),
    );
    expect(await app.other.refused('settings.update', { level_own: 'full' })).toMatchObject({
      reason: 'invalid',
      field: 'level_own',
    });
  });
});

describe('the DANGER settings', () => {
  test('say what would happen, and do nothing without confirm', async () => {
    const before = await settingsRow();
    const calls = [
      ['settings.approver_rule_set', { approver_rule: 'admins' }, 'any member to admins only'],
      ['settings.autonomy_set', { row: 'signed_in_read', value: 'wait' }, 'from the default'],
      ['settings.signin_switch_set', { signin_from_vault: false }, 'wait for a person'],
      ['settings.retention_set', { kind: 'recordings', days: 2 }, 'cannot be brought back'],
      ['settings.default_wait_set', { default_wait_hours: 0 }, 'at once'],
    ] as const;
    for (const [name, input, words] of calls) {
      const answer = await app.as.admin.call(name, input as never);
      expect(answer).toMatchObject({
        status: 'needs_confirm',
        would: { what: expect.stringContaining(words) },
      });
    }
    expect(await settingsRow()).toEqual(before);
    const rows = await app.audit('settings.default_wait_set');
    expect(rows).toContainEqual(expect.objectContaining({ outcome: 'needs_confirm' }));
  });

  test('settings.approver_rule_set', async () => {
    const answer = await app.as.admin.call(
      'settings.approver_rule_set',
      { approver_rule: 'admins' },
      { confirm: true },
    );
    expect(answer).toMatchObject({
      status: 'ok',
      data: { approver_rule: 'admins' },
      event: expect.any(Number),
    });
    expect(await app.audit('settings.approver_rule_set')).toContainEqual(
      expect.objectContaining({
        outcome: 'ok',
        membership_id: people.omar.membershipId,
        record_kind: 'org_settings',
        details: { before: 'any_member', after: 'admins', standing_approvals_paused: 0 },
      }),
    );
  });

  test.each(['admins', 'account_owner'] as const)(
    'settings.approver_rule_set to %s pauses what rests on the yes of somebody who may no longer give it',
    async (approver_rule) => {
      await app.as.admin.ok('settings.approver_rule_set', { approver_rule: 'any_member' });
      const product = await buildProduct(app.build, { org_id: codonic.id });
      const given = async (given_by: string, owner_id: string | null) => {
        const place = await buildVenue(app.build);
        const account = await buildAccount(app.build, { org_id: codonic.id, venue_id: place.id, owner_id });
        return buildStandingApproval(app.build, {
          org_id: codonic.id,
          product_id: product.id,
          venue_id: place.id,
          account_id: account.id,
          state: 'active',
          given_by,
          given_at: app.build.at(),
          starts_at: app.build.at(),
          examples: JSON.stringify([{}, {}, {}]),
        });
      };
      // Lin is a member and Omar an admin. The account of each is their own, or the other's.
      const ofLin = await given(
        people.lin.membershipId,
        approver_rule === 'admins' ? people.lin.membershipId : people.omar.membershipId,
      );
      const ofOmar = await given(people.omar.membershipId, people.omar.membershipId);
      const asked = await app.as.admin.call('settings.approver_rule_set', { approver_rule });
      expect(asked).toMatchObject({
        would: { what: expect.stringContaining('One standing approval rests') },
      });
      const computed = app.fakes.jobs.of('runway.compute').length;
      expect(await app.as.admin.ok('settings.approver_rule_set', { approver_rule })).toEqual({
        approver_rule,
        standing_approvals_paused: 1,
      });
      expect(await app.find('standing_approvals', ofLin.id)).toMatchObject({
        state: 'paused',
        trip: null,
        pause_reason: 'The person who gave it may no longer approve',
      });
      expect(await app.find('standing_approvals', ofOmar.id)).toMatchObject({ state: 'active' });
      expect(app.fakes.jobs.of('runway.compute')).toHaveLength(computed + 1);
      await app.as.admin.ok('settings.approver_rule_set', { approver_rule: 'any_member' });
    },
  );

  test('settings.approval_expiry_set keeps to 1 to 14 days', async () => {
    expect(await app.as.admin.ok('settings.approval_expiry_set', { approval_expiry_days: 3 })).toEqual({
      approval_expiry_days: 3,
    });
    expect(
      await app.as.admin.refused('settings.approval_expiry_set', { approval_expiry_days: 15 }),
    ).toMatchObject({
      reason: 'invalid',
      field: 'approval_expiry_days',
    });
  });

  test('settings.signin_switch_set', async () => {
    const computed = () => app.fakes.jobs.of('runway.compute').length;
    const before = computed();
    await app.as.admin.ok('settings.signin_switch_set', { signin_from_vault: false });
    expect((await settingsRow()).signin_from_vault).toBe(false);
    // Accounts that cannot sign in by themselves any more get an end, so the dates are worked out again.
    expect(computed()).toBe(before + 1);
    expect(app.fakes.jobs.of('runway.compute').at(-1)?.key).toBe(`runway.compute:${codonic.id}`);
    await app.as.admin.ok('settings.signin_switch_set', { signin_from_vault: false });
    expect(computed()).toBe(before + 1);
  });

  test('settings.default_wait_set', async () => {
    expect(await app.agent.administer.ok('settings.default_wait_set', { default_wait_hours: 48 })).toEqual({
      default_wait_hours: 48,
      already_waiting: 0,
    });
    expect((await app.as.admin.refused('settings.default_wait_set', { default_wait_hours: 169 })).field).toBe(
      'default_wait_hours',
    );
  });

  test('settings.retention_set is never longer than the platform keeps', async () => {
    const [recordings] = (await app.as.viewer.ok('settings.get', {})).kept.filter(
      (row) => row.kind === 'recordings',
    );
    const most = recordings?.platform_days ?? 0;
    expect(await app.as.admin.ok('settings.retention_set', { kind: 'recordings', days: 2 })).toMatchObject({
      days: 2,
      platform_days: most,
    });
    expect(
      (await app.as.admin.refused('settings.retention_set', { kind: 'recordings', days: most + 1 })).field,
    ).toBe('days');
    expect(await app.as.admin.ok('settings.retention_set', { kind: 'recordings', days: null })).toMatchObject(
      {
        days: most,
      },
    );
  });
});

describe('settings.autonomy_set', () => {
  test('makes a row tighter, and puts it back', async () => {
    const set = await app.as.admin.ok('settings.autonomy_set', { row: 'signed_in_read', value: 'wait' });
    expect(set).toMatchObject({ value: 'wait', set_by: { name: 'Omar Haddad' } });
    const back = await app.as.admin.ok('settings.autonomy_set', { row: 'signed_in_read', value: 'default' });
    expect(back).toMatchObject({ value: 'default', set_by: null });
  });

  test('takes auto only for applying a lesson', async () => {
    await app.as.admin.ok('settings.autonomy_set', { row: 'apply_lesson', value: 'auto' });
    expect((await settingsRow()).lesson_review).toBe('auto');
    await app.as.admin.ok('settings.autonomy_set', { row: 'apply_lesson', value: 'default' });
    expect((await settingsRow()).lesson_review).toBe('review');
    expect(
      (await app.as.admin.refused('settings.autonomy_set', { row: 'signed_in_read', value: 'auto' })).field,
    ).toBe('value');
  });

  test('never lets anything out: the row that a person decides has nothing to set', async () => {
    for (const value of ['auto', 'wait'] as const) {
      expect(
        await app.as.owner.refused('settings.autonomy_set', { row: 'outbound_release', value }),
      ).toMatchObject({ reason: 'invalid', field: 'value' });
    }
  });

  test('takes an amount and accounts only where they mean something', async () => {
    expect(
      await app.as.admin.ok('settings.autonomy_set', {
        row: 'paid_collection',
        value: 'wait',
        over_micros: 5_000_000,
      }),
    ).toMatchObject({ over_micros: 5_000_000 });
    expect(
      (
        await app.as.admin.refused('settings.autonomy_set', {
          row: 'signed_in_read',
          value: 'wait',
          over_micros: 1,
        })
      ).field,
    ).toBe('over_micros');
    expect(
      await app.as.admin.refused('settings.autonomy_set', {
        row: 'signed_in_read',
        value: 'wait',
        account_ids: ['00000000-0000-4000-8000-000000000001'],
      }),
    ).toMatchObject({ reason: 'not_found' });
  });
});

describe('breakpoints', () => {
  test('are set, need their amount, and are removed', async () => {
    expect((await app.as.admin.refused('settings.breakpoint_set', { breakpoint: 'spend_over' })).field).toBe(
      'amount_micros',
    );
    expect(
      await app.as.admin.ok('settings.breakpoint_set', {
        breakpoint: 'spend_over',
        amount_micros: 2_000_000,
      }),
    ).toMatchObject({ is_on: true, amount_micros: 2_000_000, set_by: { name: 'Omar Haddad' } });
    expect(await app.as.admin.call('settings.breakpoint_remove', { breakpoint: 'spend_over' })).toMatchObject(
      {
        status: 'needs_confirm',
      },
    );
    expect(await app.as.admin.ok('settings.breakpoint_remove', { breakpoint: 'spend_over' })).toMatchObject({
      is_on: false,
    });
    expect(
      await app.as.admin.refused('settings.breakpoint_remove', { breakpoint: 'spend_over' }),
    ).toMatchObject({
      reason: 'state',
    });
  });
});

describe('the route of a place', () => {
  test('is set for this organization alone, with the rule in the warning, and cleared again', async () => {
    const { id: venueId } = await buildVenue(app.build, {
      name: 'Hacker News',
      automation_rule: 'Please do not post with a bot.',
    });
    const input = { venue_id: venueId, post: 'browser' } as const;
    expect(await app.as.admin.call('settings.route_override_set', input)).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringContaining('Please do not post with a bot.') },
    });
    expect(await app.as.admin.ok('settings.route_override_set', input)).toMatchObject({
      venue: 'Hacker News',
      routes: { post: 'browser' },
      rulebook: { post: 'by_hand' },
    });
    expect((await app.as.viewer.ok('settings.get', {})).route_overrides).toHaveLength(1);
    expect((await app.other.ok('settings.get', {})).route_overrides).toHaveLength(0);
    expect(await app.as.admin.ok('settings.route_override_clear', { venue_id: venueId })).toMatchObject({
      routes: { post: 'by_hand' },
    });
    expect((await app.as.viewer.ok('settings.get', {})).route_overrides).toHaveLength(0);
    expect(
      await app.as.admin.refused('settings.route_override_clear', {
        venue_id: '00000000-0000-4000-8000-000000000001',
      }),
    ).toMatchObject({ reason: 'not_found' });
  });
});

describe('settings.backup_person_set', () => {
  test('takes an active member who can act', async () => {
    expect(
      await app.as.admin.ok('settings.backup_person_set', { membership_id: people.lin.membershipId }),
    ).toEqual({ backup_person: { membership_id: people.lin.membershipId, name: 'Lin Wei' } });
    expect(
      (await app.as.admin.refused('settings.backup_person_set', { membership_id: people.sam.membershipId }))
        .field,
    ).toBe('membership_id');
    expect(
      await app.as.admin.refused('settings.backup_person_set', { membership_id: people.ravi.membershipId }),
    ).toMatchObject({ reason: 'not_found' });
    expect(await app.as.admin.ok('settings.backup_person_set', { membership_id: null })).toEqual({
      backup_person: null,
    });
  });
});

/** A place of the rulebook whose route this organization changed. */
async function changedVenue(app: TestApp) {
  const venue = await buildVenue(app.build);
  await app.build.row('org_venue_overrides', {
    org_id: codonic.id,
    venue_id: venue.id,
    post_route: 'browser',
    route_set_at: app.build.at(),
  });
  return { venue_id: venue.id };
}

conforms(
  'main',
  'settings',
  () => app,
  {
    'settings.get': () => ({}),
    'settings.update': () => ({ time_zone: 'Europe/Lisbon' }),
    'settings.approver_rule_set': () => ({ approver_rule: 'account_owner' }),
    'settings.approval_expiry_set': () => ({ approval_expiry_days: 11 }),
    'settings.autonomy_set': () => ({ row: 'signed_in_read', value: 'wait' }),
    'settings.breakpoint_set': () => ({ breakpoint: 'spend_over', amount_micros: 1_000_000 }),
    'settings.breakpoint_remove': async (app) => {
      await app.as.admin.ok('settings.breakpoint_set', { breakpoint: 'spend_over', amount_micros: 1 });
      return { breakpoint: 'spend_over' };
    },
    'settings.route_override_set': async (app) => ({
      venue_id: (await buildVenue(app.build)).id,
      post: 'browser',
    }),
    'settings.route_override_clear': changedVenue,
    'settings.signin_switch_set': () => ({ signin_from_vault: true }),
    'settings.retention_set': () => ({ kind: 'recordings', days: 1 }),
    'settings.default_wait_set': () => ({ default_wait_hours: 72 }),
    'settings.backup_person_set': () => ({ membership_id: people.dana.membershipId }),
  },
  // A place belongs to the rulebook, which every organization reads.
  { shared: ['settings.route_override_set', 'settings.route_override_clear'] },
);
