import { codonic, createTestApp, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { observabilitySubjects } from '@superseo/api-contract/manifest/guardrails';
import { buildAuditEntry } from '@superseo/testing/builders/mcp_events_platform';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
  await settings("level_ceiling = 'summaries'", []);
});
afterAll(() => app.close());

const reason = 'They take part in the first tests';
const settings = (set: string, values: unknown[]) =>
  app.database
    .pool('superseo_owner')
    .query(`update org_settings set ${set} where org_id = $1`, [codonic.id, ...values]);
/**
 * Every change that names an organization leaves a row that its owner can ask for (chapter 24 section 12), and so
 * does the question what it would do. That one has no reason.
 */
const logged = async (operation: string) =>
  (
    await app.database
      .pool('superseo_owner')
      .query(
        'select reason from access_log where org_id = $1 and operation = $2 order by reason nulls first',
        [codonic.id, operation],
      )
  ).rows;
const get = (org_id = codonic.id) => app.staff.support.ok('level.get', { org_id });

describe('the ceiling', () => {
  test('level.get has every subject, with what its level shows', async () => {
    const ceiling = await get();
    expect(ceiling).toMatchObject({
      org_name: 'Codonic',
      plan: 'internal',
      level: 'summaries',
      set: null,
      starting_level: 'summaries',
      own_level: null,
    });
    expect(ceiling.subjects.map(({ key }) => key)).toEqual(observabilitySubjects.map(({ key }) => key));
    expect(ceiling.subjects[0]).toMatchObject({
      key: 'safety_layers',
      level: 'full',
      comes_from: 'fixed',
      shows: 'Full text',
      in_force: 'full',
    });
    expect(ceiling.subjects.find(({ key }) => key === 'playbooks')).toMatchObject({
      level: 'summaries',
      comes_from: 'ceiling',
      shows: 'Summary',
      in_force: 'summaries',
      set: null,
    });
  });

  test('level.set changes it for one organization, and keeps who, when and why', async () => {
    const input = { org_id: codonic.id, level: 'read' as const, reason };
    expect(await app.staff.admin.call('level.set', input)).toMatchObject({
      status: 'needs_confirm',
      would: { what: 'The ceiling of Codonic would go from Summaries to Read.' },
    });
    expect((await get()).level).toBe('summaries');
    const set = await app.staff.admin.ok('level.set', input);
    const by = { by: 'Platform Admin', at: app.clock.now().toISOString(), reason };
    expect(set).toMatchObject({ level: 'read', set: by });
    expect(await get()).toEqual(set);
    expect((await get(tidewater.id)).level).toBe('full');
    expect((await app.audit('level.set')).at(-1)).toMatchObject({
      reason,
      details: { before: 'summaries', after: 'read' },
    });
    expect(await logged('level.set')).toEqual([{ reason: null }, { reason }]);

    // The organization sees the new ceiling at once.
    expect((await app.as.owner.ok('settings.get', {})).level.ceiling).toBe('read');

    // To the same level: no event, and the first reason stays.
    const events = (await app.events()).length;
    expect(await app.staff.admin.call('level.set', input)).toMatchObject({
      would: { what: 'Codonic has the ceiling Read already.' },
    });
    expect(await app.staff.admin.ok('level.set', { ...input, reason: 'Again' })).toMatchObject({ set: by });
    expect(await app.events()).toHaveLength(events);
    expect((await get()).set).toEqual(by);
  });

  test('an override of one subject stays, with its own reason, and the level in force is the lower one', async () => {
    await settings('level_ceiling_overrides = $2, level_own = $3', [
      JSON.stringify({ evaluations: 'full' }),
      'summaries',
    ]);
    await buildAuditEntry(app.build, {
      org_id: codonic.id,
      operation: 'level.override_set',
      person_name: 'Platform Owner',
      outcome: 'ok',
      reason: 'They write evaluations',
      details: { subject: 'evaluations', before: null, after: 'full' },
    });
    const input = { org_id: codonic.id, level: 'outcomes' as const, reason };
    expect(await app.staff.admin.call('level.set', input)).toMatchObject({
      would: { what: expect.stringContaining('The override of one subject stays as set.') },
    });
    const { own_level, subjects } = await app.staff.admin.ok('level.set', input);
    expect(own_level).toBe('summaries');
    expect(subjects.find(({ key }) => key === 'evaluations')).toMatchObject({
      level: 'full',
      comes_from: 'override',
      shows: 'Shown',
      in_force: 'summaries',
      set: { by: 'Platform Owner', reason: 'They write evaluations' },
    });
    expect(subjects.find(({ key }) => key === 'playbooks')).toMatchObject({
      level: 'outcomes',
      in_force: 'outcomes',
    });
    await settings("level_ceiling_overrides = '{}', level_own = $2", [null]);
  });

  test('what is refused', async () => {
    const input = { org_id: tidewater.id, level: 'full' as const, reason };
    expect(await app.staff.scoped.refused('level.get', { org_id: tidewater.id })).toMatchObject({
      reason: 'not_found',
    });
    expect(await app.staff.scoped.refused('level.set', { ...input, org_id: codonic.id })).toMatchObject({
      reason: 'role',
    });
    expect(await app.staff.admin.refused('level.set', { ...input, reason: '' })).toMatchObject({
      reason: 'invalid',
      field: 'reason',
    });
  });
});

describe('an override', () => {
  const input = { org_id: codonic.id, subject: 'platform_learning' as const, reason };
  const subjectOf = (ceiling: Awaited<ReturnType<typeof get>>) =>
    ceiling.subjects.find(({ key }) => key === 'platform_learning');

  test('level.override_set sets it for one subject, and clears it', async () => {
    await settings("level_ceiling = 'full', level_ceiling_overrides = '{}'", []);
    expect(await app.staff.admin.call('level.override_set', { ...input, level: 'summaries' })).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: 'For Codonic, platform_learning would go from Full to Summaries, whatever the ceiling is. It is Full.',
      },
    });
    const set = await app.staff.admin.ok('level.override_set', { ...input, level: 'summaries' });
    expect(set.level).toBe('full');
    expect(subjectOf(set)).toMatchObject({
      level: 'summaries',
      comes_from: 'override',
      in_force: 'summaries',
      set: { by: 'Platform Admin', at: app.clock.now().toISOString(), reason },
    });
    expect(set.subjects.filter(({ comes_from }) => comes_from === 'override')).toHaveLength(1);
    expect(await get()).toEqual(set);
    expect((await app.audit('level.override_set')).at(-1)).toMatchObject({
      reason,
      details: { subject: 'platform_learning', before: null, after: 'summaries' },
    });
    expect(await logged('level.override_set')).toEqual([{ reason: null }, { reason }]);

    // The same again keeps the first reason. The ceiling moves and the override stays.
    const events = (await app.events()).length;
    const again = { ...input, level: 'summaries' as const, reason: 'Again' };
    expect(await app.staff.admin.call('level.override_set', again)).toMatchObject({
      would: { what: 'Codonic has the override Summaries for platform_learning already.' },
    });
    expect(await app.staff.admin.ok('level.override_set', again)).toEqual(set);
    expect(await app.events()).toHaveLength(events);
    const lower = await app.staff.admin.ok('level.set', { org_id: codonic.id, level: 'outcomes', reason });
    expect(subjectOf(lower)).toMatchObject({ level: 'summaries', set: { reason } });

    expect(await app.staff.admin.call('level.override_set', { ...input, level: null })).toMatchObject({
      would: { what: 'For Codonic, platform_learning would go from Summaries to Outcomes, the ceiling.' },
    });
    const cleared = await app.staff.admin.ok('level.override_set', { ...input, level: null });
    expect(subjectOf(cleared)).toMatchObject({ level: 'outcomes', comes_from: 'ceiling', set: null });
    expect(await get()).toEqual(cleared);
    expect(await app.staff.admin.call('level.override_set', { ...input, level: null })).toMatchObject({
      would: { what: expect.stringContaining('has no override for platform_learning') },
    });
  });

  test('the locked layers have none', async () => {
    const locked = { ...input, subject: 'safety_layers' as 'playbooks', level: 'read' as const };
    expect(await app.staff.admin.refused('level.override_set', locked)).toMatchObject({
      reason: 'invalid',
      field: 'subject',
    });
  });
});

describe('the level a new organization starts with', () => {
  const start = (level: 'outcomes' | 'summaries' | 'read' | 'full' | null, plan?: string | null) => ({
    level,
    reason,
    ...(plan === undefined ? {} : { plan }),
  });

  test('level.default_set sets it for one plan, and for all others', async () => {
    const owner = app.staff.owner;
    // Nothing was ever set: what is so already leaves no row.
    expect(await owner.ok('level.default_set', start('summaries'))).toEqual({
      level: 'summaries',
      plans: [{ key: 'internal', name: 'Internal', level: 'summaries', comes_from: 'default' }],
      changed_by: null,
      changed_at: null,
    });
    expect(await owner.call('level.default_set', start('read', 'internal'))).toMatchObject({
      would: {
        what: 'A new organization on the plan Internal would start with Read and no longer with that of all plans (Summaries). Those that are there keep their ceiling.',
      },
    });
    const before = (await get()).level;
    expect(await owner.ok('level.default_set', start('read', 'internal'))).toMatchObject({
      level: 'summaries',
      plans: [{ key: 'internal', level: 'read', comes_from: 'plan' }],
      changed_by: staff.owner.email,
      changed_at: app.clock.now().toISOString(),
    });
    expect((await get()).level).toBe(before);
    expect((await app.audit('level.default_set')).at(-1)).toMatchObject({
      reason,
      details: { plan: 'internal', before: null, after: 'read' },
    });
    expect((await app.events(null)).at(-1)?.name).toBe('level.default_set');

    // A new organization gets it.
    const made = await app.other.ok('org.create', { name: 'Third' });
    expect((await app.staff.support.ok('level.get', { org_id: made.org_id })).level).toBe('read');

    expect(await owner.ok('level.default_set', start('outcomes', null))).toMatchObject({
      level: 'outcomes',
      plans: [{ level: 'read' }],
    });
    expect(await owner.ok('level.default_set', start(null, 'internal'))).toMatchObject({
      level: 'outcomes',
      plans: [{ level: 'outcomes', comes_from: 'default' }],
    });
    const events = (await app.events(null)).length;
    expect(await owner.call('level.default_set', start(null, 'internal'))).toMatchObject({
      would: { what: expect.stringContaining('already') },
    });
    await owner.ok('level.default_set', start(null, 'internal'));
    expect(await app.events(null)).toHaveLength(events);
  });

  test('what is refused of it', async () => {
    const { owner, admin } = app.staff;
    expect(await owner.refused('level.default_set', start(null))).toMatchObject({ field: 'level' });
    for (const plan of ['nothing', 'default']) {
      expect(await owner.refused('level.default_set', start('read', plan))).toMatchObject({ field: 'plan' });
    }
    expect(await admin.refused('level.default_set', start('read'))).toMatchObject({
      reason: 'role',
      needs: 'owner',
    });
  });
});

const levels = ['outcomes', 'summaries', 'read', 'full'] as const;
let turn = 0;
conforms('admin', 'level', () => app, {
  'level.get': () => ({ org_id: codonic.id }),
  'level.set': () => {
    turn += 1;
    return { org_id: codonic.id, level: levels[turn % levels.length] ?? 'full', reason };
  },
  'level.override_set': () => {
    turn += 1;
    return { org_id: codonic.id, subject: 'playbooks', level: levels[turn % levels.length] ?? null, reason };
  },
  'level.default_set': () => {
    turn += 1;
    return { level: levels[turn % levels.length] ?? null, reason };
  },
});
