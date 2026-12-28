import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { buildExportSchedule, buildFile } from '@superseo/testing/builders/mcp_events_platform';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

let app: TestApp;
let product: string;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
  product = (await buildProduct(app.build, { org_id })).id;
});
afterAll(() => app.close());

describe('org.export_start', () => {
  test('makes a row that says what it holds, and queues the job that makes the file', async () => {
    const made = await app.as.admin.ok('org.export_start', {
      records: ['drafts', 'leads', 'drafts', 'link_clicks'],
      from: '2026-12-01',
      to: '2027-01-12',
      product_id: product,
    });
    expect(made).toMatchObject({
      name: 'Export of drafts, leads and 1 more',
      state: 'preparing',
      format: 'json',
      content_type: 'application/json',
      product_id: product,
      schedule: null,
      made_by: { id: people.omar.membershipId },
    });
    expect(await app.find('files', made.file_id)).toMatchObject({
      r2_key: `org/${org_id}/export/${made.file_id}`,
      holds: {
        records: ['drafts', 'leads', 'link_clicks'],
        from: '2026-12-01',
        to: '2027-01-12',
        product_id: product,
      },
    });
    expect(app.fakes.jobs.of('data.export').at(-1)).toMatchObject({
      payload: { org_id, file_id: made.file_id },
      key: `data.export:${made.file_id}`,
    });
  });

  test('takes a CSV for one kind of record alone, and a name', async () => {
    expect(await app.as.admin.ok('org.export_start', { records: ['leads'], name: 'My leads' })).toMatchObject(
      {
        name: 'My leads',
        format: 'csv',
        content_type: 'text/csv',
      },
    );
    expect(
      await app.as.admin.refused('org.export_start', { records: ['leads', 'drafts'], format: 'csv' }),
    ).toMatchObject({ reason: 'invalid', field: 'format' });
  });

  test('takes jsonl for one or more kinds of record as application/x-ndjson', async () => {
    const made = await app.as.admin.ok('org.export_start', {
      records: ['leads', 'drafts'],
      format: 'jsonl',
    });
    expect(made).toMatchObject({
      format: 'jsonl',
      content_type: 'application/x-ndjson',
      state: 'preparing',
    });
    const single = await app.as.admin.ok('org.export_start', {
      records: ['leads'],
      format: 'jsonl',
    });
    expect(single).toMatchObject({
      format: 'jsonl',
      content_type: 'application/x-ndjson',
    });
  });

  test('refuses days the wrong way round, a record that cannot leave, and a product that is not there', async () => {
    const refused = (input: object) => app.as.admin.refused('org.export_start', input as never);
    expect(await refused({ records: ['leads'], from: '2027-01-02', to: '2027-01-01' })).toMatchObject({
      field: 'to',
    });
    expect(await refused({ records: ['chat_messages'] })).toMatchObject({ reason: 'invalid' });
    expect(await refused({})).toMatchObject({ reason: 'invalid' });
    const foreign = await buildProduct(app.build, { org_id: tidewater.id });
    expect(await refused({ records: ['leads'], product_id: foreign.id })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('tries a failed one again, and no other', async () => {
    const failed = await buildFile(app.build, {
      org_id,
      state: 'failed',
      failed_reason: 'Too large',
      expires_at: app.build.at(1000),
    });
    expect(await app.as.admin.ok('org.export_start', { file_id: failed.id })).toMatchObject({
      file_id: failed.id,
      state: 'preparing',
      failed_reason: null,
      expires_at: null,
    });
    expect(app.fakes.jobs.of('data.export').at(-1)).toMatchObject({ payload: { file_id: failed.id } });
    expect(await app.as.admin.refused('org.export_start', { file_id: failed.id })).toMatchObject({
      reason: 'state',
    });
    const upload = await buildFile(app.build, { org_id, kind: 'upload' });
    expect(await app.as.admin.refused('org.export_start', { file_id: upload.id })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('org.export_list', () => {
  test('lists exports alone, with their state and schedule, by filter and in pages', async () => {
    const schedule = await buildExportSchedule(app.build, {
      org_id,
      name: 'The weekly export',
      every: 'week',
    });
    const files = [];
    for (let n = 0; n < 3; n += 1) {
      files.push(
        await buildFile(app.build, {
          org_id,
          export_schedule_id: schedule.id,
          holds: { records: ['drafts'], product_id: product },
        }),
      );
    }
    const upload = await buildFile(app.build, { org_id, kind: 'upload' });
    const all = await app.as.admin.ok('org.export_list', { limit: 200 });
    expect(all.items.map(({ file_id }) => file_id)).not.toContain(upload.id);
    const asked = { schedule_id: schedule.id, product_id: product, state: 'preparing', limit: 2 } as const;
    const first = await app.as.admin.ok('org.export_list', asked);
    expect(first.items).toHaveLength(2);
    expect(first.items[0]?.schedule).toEqual({ id: schedule.id, name: 'The weekly export', every: 'week' });
    const second = await app.as.admin.ok('org.export_list', { ...asked, cursor: first.next_cursor ?? '' });
    expect(second.next_cursor).toBeNull();
    expect([...first.items, ...second.items].map(({ file_id }) => file_id).sort()).toEqual(
      files.map(({ id }) => id).sort(),
    );
    expect((await app.as.admin.ok('org.export_list', { ...asked, state: 'ready' })).items).toEqual([]);
  });
});

describe('exports that repeat', () => {
  test('one is made for the next Monday, changed and ended', async () => {
    const { schedule } = await app.as.admin.ok('org.export_schedule_set', {
      records: ['placements'],
      every: 'week',
      from: '2026-01-01',
    });
    expect(schedule).toMatchObject({
      name: 'Export of placements',
      holds: { records: ['placements'], from: '2026-01-01', window_days: null, product_id: null },
      format: 'csv',
      every: 'week',
      last_run_at: null,
      next_run_at: '2027-01-18T01:00:00.000Z',
      last_file: null,
      set_by: { id: people.omar.membershipId },
    });
    const schedule_id = schedule?.schedule_id ?? '';
    const changed = await app.as.owner.ok('org.export_schedule_set', {
      schedule_id,
      records: ['placements', 'links'],
      every: 'month',
      from: null,
      product_id: product,
    });
    expect(changed.schedule).toMatchObject({
      schedule_id,
      name: 'Export of placements',
      holds: { records: ['placements', 'links'], from: null, window_days: null, product_id: product },
      format: 'json',
      next_run_at: '2027-02-01T01:00:00.000Z',
      set_by: { id: people.dana.membershipId },
    });
    expect(await app.find('export_schedules', schedule_id)).toMatchObject({
      holds: { records: ['placements', 'links'], product_id: product },
    });
    const file = await buildFile(app.build, { org_id, export_schedule_id: schedule_id });
    const listed = (await app.as.admin.ok('org.export_schedule_list', {})).items;
    expect(listed.find((item) => item.schedule_id === schedule_id)?.last_file).toEqual({
      file_id: file.id,
      state: 'preparing',
    });

    expect(await app.as.admin.ok('org.export_schedule_set', { schedule_id, end: true })).toEqual({
      schedule: null,
      ended_schedule_id: schedule_id,
    });
    expect(await app.find('export_schedules', schedule_id)).toBeUndefined();
    expect(await app.find('files', file.id)).toMatchObject({ state: 'preparing' });
  });

  test('a day and a chosen moment are kept, in the time zone of the organization', async () => {
    const zoned = (time_zone: string) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('organizations').set({ time_zone }).where('id', '=', org_id).execute(),
      );
    await zoned('America/New_York');
    const daily = await app.as.admin.ok('org.export_schedule_set', { records: ['leads'], every: 'day' });
    expect(daily.schedule?.next_run_at).toBe('2027-01-13T07:00:00.000Z');
    await zoned('UTC');
    const at = '2027-01-20T10:30:00.000Z';
    const chosen = await app.as.admin.ok('org.export_schedule_set', {
      schedule_id: daily.schedule?.schedule_id ?? '',
      next_run_at: at,
    });
    expect(chosen.schedule?.next_run_at).toBe(at);
  });

  test('refuses one that is not there, a moment that is past, and a new one that says too little', async () => {
    const refused = (input: object) => app.as.admin.refused('org.export_schedule_set', input as never);
    const foreign = await buildExportSchedule(app.build, { org_id: tidewater.id });
    expect(await refused({ schedule_id: foreign.id, end: true })).toMatchObject({ reason: 'not_found' });
    expect(
      await refused({ records: ['leads'], every: 'day', next_run_at: '2027-01-01T00:00:00.000Z' }),
    ).toMatchObject({ field: 'next_run_at' });
    expect(await refused({ records: ['leads'] })).toMatchObject({ reason: 'invalid' });
    expect(await refused({ end: true })).toMatchObject({ reason: 'invalid' });
    const csv = await buildExportSchedule(app.build, { org_id, holds: { records: ['leads'] } });
    expect(await refused({ schedule_id: csv.id, records: ['leads', 'drafts'], format: 'csv' })).toMatchObject(
      { field: 'format' },
    );
    expect(
      await refused({ records: ['leads'], every: 'week', from: '2027-01-01', window_days: 7 }),
    ).toMatchObject({ reason: 'invalid', field: 'window_days' });
    expect(await refused({ records: ['leads'], every: 'week', window_days: 14 })).toMatchObject({
      reason: 'invalid',
    });
  });

  test('stores jsonl format and moving window_days, switching cleanly with from', async () => {
    const made = await app.as.admin.ok('org.export_schedule_set', {
      records: ['leads', 'drafts'],
      format: 'jsonl',
      every: 'day',
      window_days: 28,
    });
    expect(made.schedule).toMatchObject({
      format: 'jsonl',
      holds: { records: ['leads', 'drafts'], from: null, window_days: 28, product_id: null },
    });
    const schedule_id = made.schedule?.schedule_id ?? '';
    expect(await app.find('export_schedules', schedule_id)).toMatchObject({
      format: 'jsonl',
      holds: { records: ['leads', 'drafts'], window_days: 28 },
    });
    const switchedToFrom = await app.as.admin.ok('org.export_schedule_set', {
      schedule_id,
      from: '2027-01-01',
    });
    expect(switchedToFrom.schedule?.holds).toMatchObject({ from: '2027-01-01', window_days: null });
    const switchedBack = await app.as.admin.ok('org.export_schedule_set', {
      schedule_id,
      window_days: 7,
    });
    expect(switchedBack.schedule?.holds).toMatchObject({ from: null, window_days: 7 });
    await app.as.admin.ok('org.export_schedule_set', { schedule_id, end: true });
  });

  test('the list goes on in pages', async () => {
    for (let n = 0; n < 3; n += 1) await buildExportSchedule(app.build, { org_id });
    const first = await app.as.admin.ok('org.export_schedule_list', { limit: 2 });
    const second = await app.as.admin.ok('org.export_schedule_list', {
      limit: 2,
      cursor: first.next_cursor ?? '',
    });
    const ids = [...first.items, ...second.items].map(({ schedule_id }) => schedule_id);
    expect(new Set(ids).size).toBe(4);
  });
});
