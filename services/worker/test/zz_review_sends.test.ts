import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { storeWorld } from '../../api/test/routes/main/store/world.ts';
import { scriptBrowser } from '../src/testing.ts';
import { answerWith, createWorld, hour, minute, org_id, type World } from './approved_sends/world.ts';
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });
let world: World; let app: World['app'];
beforeAll(async () => { world = await createWorld(); ({ app } = world); });
afterAll(() => world.close());
beforeEach(() => world.reset());
const show = (n: string, v: unknown) => console.log(`## ${n}`, JSON.stringify(v, null, 1)?.slice(0, 1800));

test('unknown', async () => {
  const { asked, task, account } = await world.post('linkedin' as never, { credential: { access_token: 'x' } as never }).catch((e) => { show('err', String(e)); throw e; });
  const id = await world.yes(asked);
  const { ConnectorError } = await import('@superseo/connectors');
  world.script('linkedin', { post: new ConnectorError('unknown_outcome', 'LinkedIn did not answer', { provider: 'linkedin', happened: 'unknown' } as never) });
  show('ends', await world.send(id));
  const a = await world.approval(id);
  show('row', { state: a.state, sending_since: a.sending_since, refused_at: a.refused_at, refused_reason: a.refused_reason });
  show('record', await app.as.member.ok('placement.record', { task_id: task.id, url: 'https://www.linkedin.com/feed/update/urn:li:share:1' } as never).then(()=>'ok'));
  app.clock.advance(100 * hour);
  await world.worker.add('sweep.timers').catch((e: unknown) => show('sweep', String(e)));
  show('sweep', await world.worker.work());
  const b = await world.approval(id);
  show('row after 100h', { state: b.state, sending_since: b.sending_since });
  show('draft', await world.query(sql`select d.state from drafts d where task_id = ${task.id}`));
});

test('play experiment by browser', async () => {
  const stores = storeWorld(app);
  const browser = scriptBrowser(app, () => ({ tree: 'x' }));
  const of = await stores.listed();
  const [play] = await world.query(sql<{ id: string }>`select id from venues where network = 'google_play' limit 1`);
  const { buildVenue } = await import('@superseo/testing/builders/venue');
  const venue = play?.id ?? (await buildVenue(app.build, { network: 'google_play', hosts: ['play.google.com'], post_route: 'browser' } as never)).id;
  await stores.signedIn(venue);
  const made = await stores.planned(of);
  show('route', made.route);
  const id = await stores.ask('store.experiment_start', made.id);
  await app.approve(id);
  show('run', (await app.runApproved(id)).status);
  await world.queued(id);
  show('ends', await browser.workThrough(world.worker));
  const a = await world.approval(id);
  show('row', { state: a.state, route: a.route, refused_reason: a.refused_reason, leaves_at: a.leaves_at });
  show('sessions', await world.query(sql`select state from browser_sessions where approval_id = ${id}`));
  show('exp', (await app.find('store_experiments', made.id))?.state);
});

test('gap born', async () => {
  const w = await createWorld();
  try {
    const p = await w.post('dev_to');
    // set the database back to before the request: the draft is ready and no approval is there
    const id = await w.yes(p.asked);
    await w.moving(w.send(id));
    show('sends', w.outside.sends);
    await w.query(sql`delete from placements where approval_id = ${id}`);
    await w.query(sql`delete from approvals where id = ${id}`);
    await w.query(sql`update drafts set state = 'ready' where id = ${p.draft.id}`);
    await w.query(sql`update tasks set state = 'preparing' where id = ${p.task.id}`);
    await w.query(sql`delete from idempotency_keys`);
    await w.worker.add('restore.reconcile');
    show('rec', (await w.moving(w.worker.work())).map((x) => [x.kind, x.outcome]));
    show('draft', [await w.stateOf('drafts', p.draft.id), await w.stateOf('tasks', p.task.id)]);
    w.app.clock.advance(minute);
    const again = await w.app.as.member.call('approval.request', { draft_version_id: p.version.id });
    show('again', again.status);
    const id2 = await w.yes(again);
    await w.moving(w.send(id2));
    show('sends after', w.outside.sends);
  } finally { await w.close(); }
});
test('pending cannot say + note', async () => {
  const w = await createWorld();
  try {
    const p = await w.post('linkedin', { credential: { access_token: 'x' } });
    const id = (p.asked as any).approval.id;
    const restore = await w.backup();
    w.script('linkedin', { post: { id: 'urn:li:share:1', url: 'https://www.linkedin.com/feed/update/urn:li:share:1' } });
    await w.yes(p.asked);
    await w.send(id);
    show('used', await w.stateOf('approvals', id));
    await restore();
    const { organizationNoteKey } = await import('../src/platform_upkeep_jobs/deletions.ts');
    let asked: string[] = [];
    const real = w.worker.backups.files.get;
    Object.assign(w.worker.backups.files, { get: async (k: string) => { asked.push(k); return real(k); } });
    const before = (await w.app.events()).length;
    await w.worker.add('restore.reconcile');
    show('rec', (await w.worker.work()).map((x) => [x.kind, x.outcome]));
    show('pending after', await w.approval(id).then((a) => ({ s: a.state, c: a.cancel_reason, r: a.refused_reason })));
    show('events', (await w.app.events()).slice(before).map((e: any) => e.name));
    show('deletion notes asked for', asked);
  } finally { await w.close(); }
});
