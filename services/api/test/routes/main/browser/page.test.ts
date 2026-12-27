import { people } from '@superseo/api/testing';
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import type { Answer } from '@superseo/api-contract/primitives';
import { json } from '@superseo/db';
import { buildBrowserSession, buildRecording } from '@superseo/testing/builders/connections_browser';
import { buildApproval, buildDraft, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type BrowserApp,
  buildApprovedText,
  buildApprovedWrite,
  buildOpenWeb,
  buildRunning,
  buildSignedIn,
  change,
  createBrowserApp,
  logLine,
  org_id,
  page,
  type SignedIn,
  seen,
  site,
  switchOff,
  switchOn,
  thePost,
} from './world.ts';

const minute = 60_000;
const posted = `https://${site}/posts/7`;
let app: BrowserApp;
beforeAll(async () => {
  app = await createBrowserApp();
});
afterAll(() => app.close());
beforeEach(() => {
  app.fakes.browser.answer(({ command }) =>
    command === 'read' ? seen : { outcome: 'done', url: posted, step: 5 },
  );
});

const asked = () => app.fakes.browser.asked;
const operator = (product: { id: string }) => app.platformAgent('operator', { productId: product.id });
const events = async (name: string, id: string) =>
  (await app.events()).filter((event) => event.name === name && event.record_id === id);

const askedFor = (answer: Answer<unknown>): string => {
  if (answer.status !== 'pending_approval') throw new Error(`It answered ${JSON.stringify(answer)}`);
  return answer.approval.id;
};

describe('browser.read', () => {
  it('shows the page as text from outside, and tells the broker its rules', async () => {
    const { session, product } = await buildOpenWeb(app);
    const answer = await operator(product).call('browser.read', { session_id: session.id, url: page });
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        session_id: session.id,
        url: page,
        step: 4,
        element_count: 2,
        is_cut: false,
        tabs: 1,
        wall: null,
      },
      outside: [{ source: page, text: expect.stringContaining('textbox "Title"') }],
    });
    expect(JSON.stringify((answer as { data: unknown }).data)).not.toContain('New post');
    expect(asked().at(-1)).toMatchObject({
      session_id: session.id,
      command: 'read',
      args: {
        step: { kind: 'open', address: page },
        rules: { hosts: [site], platform_hosts: ['superseo.example'], search_fields: ['Search'] },
      },
    });
    await operator(product).ok('browser.read', { session_id: session.id });
    expect(asked().at(-1)).toMatchObject({ args: { step: { kind: 'look' } } });
  });

  it('types into the search field of the place, and nowhere else', async () => {
    const { session } = await buildOpenWeb(app);
    const type = (field: string) => ({
      session_id: session.id,
      step: { kind: 'type' as const, field, text: 'text editor' },
    });
    await app.as.member.ok('browser.read', type('Search'));
    const before = asked().length;
    expect(await app.as.member.refused('browser.read', type('Title'))).toMatchObject({ reason: 'guardrail' });
    expect(asked()).toHaveLength(before);
  });

  it('goes by the search fields of the page that is open, in a session over two places', async () => {
    const { venue, product, task, account } = await buildSignedIn(app);
    const second = await buildVenue(app.build, {
      hosts: ['second.example'],
      url: 'https://second.example/',
      browser_rule: json({ may_write: true, search_fields: ['Find'] }) as never,
    });
    await change(app, 'accounts', account.id, { venue_id: second.id });
    const session = await buildBrowserSession(app.build, {
      org_id,
      product_id: product.id,
      task_id: task.id,
      account_id: account.id,
      kind: 'signed_in',
      state: 'running',
      allow_list: [site, 'second.example'],
    });
    const type = (field: string) => ({
      session_id: session.id,
      step: { kind: 'type' as const, field, text: 'text editor' },
    });
    // Before its first step it is at the place of its task.
    await app.as.member.ok('browser.read', type('Search'));
    const now = app.clock.now();
    await buildRecording(app.build, {
      org_id,
      session_id: session.id,
      action_log: json([
        logLine(1, now, { what: 'open', address: page }),
        logLine(2, now, { what: 'open', address: 'https://second.example/list' }),
        logLine(3, now, { what: 'open', address: 'https://elsewhere.example/', outcome: 'blocked' }),
      ]) as never,
    });
    app.fakes.browser.answer(() => ({ ...seen, url: 'https://second.example/list' }));
    await app.as.member.ok('browser.read', type('Find'));
    expect(asked().at(-1)).toMatchObject({ args: { rules: { search_fields: ['Find'] } } });
    expect(await app.as.member.refused('browser.read', type('Search'))).toMatchObject({
      reason: 'guardrail',
    });
    expect(venue.id).not.toBe(second.id);
  });

  it('opens nothing outside the list, and passes on nothing from there', async () => {
    const { session } = await buildOpenWeb(app);
    const read = (url?: string) =>
      app.as.member.refused('browser.read', {
        session_id: session.id,
        ...(url === undefined ? {} : { url }),
      });
    const before = asked().length;
    expect(await read('https://elsewhere.example/')).toMatchObject({ reason: 'guardrail' });
    expect(await read('https://superseo.example/')).toMatchObject({ reason: 'guardrail' });
    expect(asked()).toHaveLength(before);
    app.fakes.browser.answer(() => ({ ...seen, url: 'https://elsewhere.example/' }));
    const refusal = await read();
    expect(refusal).toMatchObject({ reason: 'guardrail' });
    expect(JSON.stringify(refusal)).not.toContain('New post');
  });

  it('refuses two steps at once, and a session that does not run', async () => {
    const { session } = await buildOpenWeb(app);
    expect(
      await app.as.member.refused('browser.read', {
        session_id: session.id,
        url: page,
        step: { kind: 'look' },
      }),
    ).toMatchObject({ reason: 'invalid', field: 'step' });
    const { session: held } = await buildOpenWeb(app, { state: 'handoff' });
    expect(await app.as.member.refused('browser.read', { session_id: held.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.session_get' },
    });
    const { session: queued } = await buildOpenWeb(app, { state: 'queued', place: null });
    expect(await app.as.member.refused('browser.read', { session_id: queued.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.session_open' },
    });
  });
});

describe('browser.act: what nothing allows', () => {
  const act = (session_id: string, more = {}) =>
    app.as.member.refused('browser.act', { ...thePost(session_id), ...more });

  it('refuses an address outside the list, a code field and an empty write', async () => {
    const { session } = await buildOpenWeb(app);
    expect(await act(session.id, { address: 'https://elsewhere.example/' })).toMatchObject({
      reason: 'guardrail',
    });
    expect(await act(session.id, { fields: [{ name: 'Verification code', value: '123456' }] })).toMatchObject(
      { reason: 'guardrail', next: { operation: 'browser.handoff_open' } },
    );
    expect(await act(session.id, { fields: [], control: null })).toMatchObject({ reason: 'invalid' });
  });

  it('refuses a place whose rule has no write by the browser, and a session that signs in', async () => {
    const { session, venue } = await buildOpenWeb(app);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('venues')
        .set({ browser_rule: json({ may_write: false }) as never })
        .where('id', '=', venue.id)
        .execute(),
    );
    expect(await act(session.id)).toMatchObject({ reason: 'guardrail', next: { operation: 'venue.get' } });
    const signedIn = await buildSignedIn(app);
    const signIn = await buildRunning(app, signedIn, { kind: 'sign_in' });
    expect(await act(signIn.id)).toMatchObject({
      reason: 'state',
      next: { operation: 'browser.session_open' },
    });
  });
});

describe('browser.act outside a signed-in scope', () => {
  async function version(product_id: string, venue_id: string, approved: boolean) {
    const { version: made } = await buildDraft(app.build, { org_id, product_id, venue_id });
    if (approved) {
      await buildApproval(app.build, {
        org_id,
        product_id,
        draft_version_id: made.id,
        state: 'used',
        used_at: app.clock.now(),
        use_by: new Date(app.clock.now().getTime() + 86_400_000),
        decided_by: people.dana.membershipId,
        decided_at: app.clock.now(),
        decided_channel: 'app',
        decided_session_id: org_id,
      });
    }
    return made;
  }

  it('writes an approved text after a confirmation, and never the same one under two keys', async () => {
    const listed = `https://${site}/listings/pad`;
    app.fakes.browser.answer(() => ({ outcome: 'done', url: listed, step: 5 }));
    const { session, product, venue, task } = await buildOpenWeb(app);
    const text = await version(product.id, venue.id, true);
    const input = {
      session_id: session.id,
      address: page,
      fields: [{ name: 'Description', value: text.body ?? '' }],
      control: 'Submit',
      draft_version_id: text.id,
    };
    const before = asked().length;
    const first = await app.as.member.call('browser.act', input, { confirm: false });
    expect(first).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(first)).toContain('fills in 1 field and presses');
    expect(asked()).toHaveLength(before);
    const done = await app.as.member.ok('browser.act', input);
    expect(done).toMatchObject({
      state: 'done',
      session_id: session.id,
      approval_id: null,
      url: listed,
      step: 5,
      placement_id: expect.any(String),
    });
    const placement_id = done.placement_id ?? '';
    // 19 section 10, row 9: the placement is recorded and the task is done.
    expect(await app.find('placements', placement_id)).toMatchObject({
      state: 'recorded',
      url: listed,
      is_shared_url: false,
      route: 'browser',
      task_id: task.id,
      product_id: product.id,
      venue_id: venue.id,
      draft_version_id: text.id,
      approval_id: null,
      account_id: null,
    });
    expect(await events('placement.recorded', placement_id)).toHaveLength(1);
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'done' });
    expect(await events('task.done', task.id)).toHaveLength(1);
    expect((await app.as.member.ok('browser.act', input)).placement_id).toBe(placement_id);
    expect(await events('placement.recorded', placement_id)).toHaveLength(1);
    const [one, two] = asked().slice(-2);
    expect(one).toMatchObject({ command: 'act', args: { fields: input.fields, control: 'Submit' } });
    expect(one?.args.once).toEqual(expect.any(String));
    expect(one?.args.once).toBe(two?.args.once);
  });

  it('counts the pages of one form as one placement, and a pressed control as none', async () => {
    app.fakes.browser.answer(() => ({ outcome: 'done', url: null, step: 5 }));
    const { session, product, venue, task } = await buildOpenWeb(app);
    const text = await version(product.id, venue.id, true);
    const press = { session_id: session.id, address: page, fields: [], control: 'Next' };
    expect(await app.as.member.ok('browser.act', press)).toMatchObject({ placement_id: null });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'preparing' });
    const fields = [{ name: 'Description', value: text.body ?? '' }];
    const fill = { ...press, fields, draft_version_id: text.id };
    // Filled in, and not sent yet.
    expect(await app.as.member.ok('browser.act', { ...fill, control: null })).toMatchObject({
      placement_id: null,
    });
    const { placement_id } = await app.as.member.ok('browser.act', fill);
    expect(await app.find('placements', placement_id ?? '')).toMatchObject({
      url: page,
      is_shared_url: true,
    });
    app.fakes.browser.answer(() => ({ outcome: 'done', url: `https://${site}/listings/last`, step: 7 }));
    expect(await app.as.member.ok('browser.act', { ...press, control: 'Submit' })).toMatchObject({
      placement_id,
    });
    expect(await app.find('placements', placement_id ?? '')).toMatchObject({
      url: `https://${site}/listings/last`,
      is_shared_url: false,
    });
    expect(await events('placement.recorded', placement_id ?? '')).toHaveLength(1);
  });

  it('carries out a text that was released for this place, by a person or a standing approval', async () => {
    for (const by of ['person', 'standing'] as const) {
      const listed = `https://${site}/listings/released-by-${by}`;
      app.fakes.browser.answer(() => ({ outcome: 'done', url: listed, step: 5 }));
      const about = await buildOpenWeb(app);
      await change(app, 'tasks', about.task.id, { state: 'sending' });
      const standing =
        by === 'person'
          ? {}
          : {
              kind: 'standing',
              standing_approval_id: (
                await buildStandingApproval(app.build, {
                  org_id,
                  product_id: about.product.id,
                  venue_id: about.venue.id,
                  kind: 'browser_post',
                  state: 'active',
                  starts_at: app.clock.now(),
                  examples: json([1, 2, 3].map(() => org_id)) as never,
                  given_by: people.dana.membershipId,
                  given_at: app.clock.now(),
                })
              ).id,
              second_reader: 'agreed',
              waits_because: null,
              expires_at: null,
              decided_by: null,
              decided_at: null,
              decided_channel: null,
              decided_session_id: null,
            };
      const { approval, body } = await buildApprovedText(app, { ...about, account: null }, standing);
      await change(app, 'browser_sessions', about.session.id, { approval_id: approval.id });
      const write = {
        session_id: about.session.id,
        address: page,
        fields: [{ name: 'Description', value: body }],
        control: 'Submit',
      };
      const done = await app.as.member.ok('browser.act', write);
      expect(done, by).toMatchObject({ state: 'done', approval_id: approval.id, url: listed });
      expect(await app.find('approvals', approval.id)).toMatchObject({ state: 'used' });
      expect(await app.find('placements', done.placement_id ?? '')).toMatchObject({
        approval_id: approval.id,
        task_id: about.task.id,
        draft_version_id: approval.draft_version_id,
      });
      expect(await app.find('tasks', about.task.id)).toMatchObject({ state: 'done' });
      // The same page again, now that the item is used: the broker knows its key, and it is the same placement.
      const again = { ...write, draft_version_id: approval.draft_version_id ?? '' };
      const once = asked().at(-1)?.args.once;
      expect(await app.as.member.ok('browser.act', again)).toMatchObject({ placement_id: done.placement_id });
      expect(asked().at(-1)?.args.once).toBe(once);
    }
  });

  it('refuses a text that nobody approved, that is not in the version, or that failed a check', async () => {
    const { session, product, venue } = await buildOpenWeb(app);
    const act = (draft_version_id: string | undefined, value: string) =>
      app.as.member.refused('browser.act', {
        session_id: session.id,
        address: page,
        fields: [{ name: 'Description', value }],
        control: 'Submit',
        ...(draft_version_id === undefined ? {} : { draft_version_id }),
      });
    expect(await act(undefined, 'Hello')).toMatchObject({ reason: 'invalid', field: 'draft_version_id' });
    const open = await version(product.id, venue.id, false);
    expect(await act(open.id, open.body ?? '')).toMatchObject({
      reason: 'state',
      next: { operation: 'approval.request' },
    });
    const approved = await version(product.id, venue.id, true);
    expect(await act(approved.id, 'Something else')).toMatchObject({ reason: 'guardrail' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('guardrail_checks')
        .set({ result: 'fail' })
        .where('draft_version_id', '=', approved.id)
        .where('check_key', '=', guardrailChecks[0].key)
        .execute(),
    );
    expect(await act(approved.id, approved.body ?? '')).toMatchObject({ reason: 'guardrail' });
    expect(await act(org_id, 'Hello')).toMatchObject({ reason: 'not_found' });
  });

  it('stops with everything that leaves, and hands a wall to a person', async () => {
    const { session, task } = await buildOpenWeb(app);
    const press = { session_id: session.id, address: page, fields: [], control: 'Next' };
    await change(app, 'org_settings', org_id, { outbound_paused: true, outbound_paused_at: app.clock.now() });
    expect(await app.as.member.refused('browser.act', press)).toMatchObject({ reason: 'switch' });
    await change(app, 'org_settings', org_id, { outbound_paused: false, outbound_paused_at: null });
    app.fakes.browser.answer(() => ({
      outcome: 'hand_off',
      reason: 'captcha',
      detail: 'A puzzle before the form',
      origin: `https://${site}`,
    }));
    const answer = await app.as.member.ok('browser.act', press);
    expect(answer).toMatchObject({ state: 'handoff', session_id: session.id, url: null });
    expect(await app.find('handoffs', answer.handoff_id ?? '')).toMatchObject({
      reason: 'captcha',
      detail: 'A puzzle before the form',
      state: 'open',
    });
    expect(await app.find('browser_sessions', session.id)).toMatchObject({ state: 'handoff' });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person' });
  });
});

describe('browser.act in a signed-in scope', () => {
  async function ready(values = {}) {
    const signedIn = await buildSignedIn(app);
    return { signedIn, session: await buildRunning(app, signedIn, values) };
  }

  it('asks for exactly what goes out and gives the browser back meanwhile', async () => {
    const { signedIn, session } = await ready();
    const before = asked().length;
    const input = { ...thePost(session.id), note: 'The weekly note' };
    const answer = await operator(signedIn.product).call('browser.act', input);
    expect(answer).toMatchObject({ status: 'pending_approval' });
    const approval_id = askedFor(answer);
    expect(await app.find('approvals', approval_id)).toMatchObject({
      operation: 'browser.act',
      route: 'browser',
      product_id: signedIn.product.id,
      task_id: signedIn.task.id,
      venue_id: signedIn.venue.id,
      account_id: signedIn.account.id,
      payload: {
        address: page,
        account_id: signedIn.account.id,
        fields: input.fields,
        control: 'Post',
        draft_version_id: null,
      },
    });
    expect(await app.find('browser_sessions', session.id)).toMatchObject({
      state: 'closing',
      ends_as: 'finished',
      end_reason: 'waits_for_approval',
    });
    expect(asked()).toHaveLength(before);

    // Asked for once more, by a run that was taken up: the same request answers.
    expect(await operator(signedIn.product).call('browser.act', input)).toMatchObject({
      approval: { id: approval_id },
    });
    expect(
      await operator(signedIn.product).refused('browser.act', { ...input, control: 'Save' }),
    ).toMatchObject({ reason: 'state' });
  });

  it('queues the sender after the yes, for the time the item leaves', async () => {
    const { signedIn, session } = await ready();
    const answer = await operator(signedIn.product).call('browser.act', thePost(session.id));
    const approval_id = askedFor(answer);
    await app.approve(approval_id);
    const done = await app.runApproved(approval_id);
    const row = await app.find('approvals', approval_id);
    expect(done).toMatchObject({
      data: { state: 'waits', approval_id, leaves_at: row?.leaves_at?.toISOString(), session_id: null },
    });
    expect(
      app.fakes.jobs.of('send.approved').filter(({ payload }) => payload.approval_id === approval_id),
    ).toMatchObject([
      {
        key: `send.approved:${approval_id}`,
        queue: `account:${signedIn.account.id}`,
        run_at: row?.leaves_at,
      },
    ]);
  });

  async function carrying(values: Record<string, unknown> = {}) {
    const signedIn = await buildSignedIn(app, { state: 'sending' });
    const approval = await buildApprovedWrite(app, signedIn, values);
    const session = await buildRunning(app, signedIn, { approval_id: approval.id });
    return { signedIn, approval, session };
  }

  it('carries out an approved item once, records the post and ends its task', async () => {
    const { signedIn, approval, session } = await carrying();
    const agent = operator(signedIn.product);
    const input = thePost(session.id);
    const answer = await agent.ok('browser.act', input);
    expect(answer).toMatchObject({ state: 'done', approval_id: approval.id, url: posted, step: 5 });
    expect(asked().at(-1)).toMatchObject({ command: 'act', args: { once: approval.id, control: 'Post' } });
    expect(await app.find('approvals', approval.id)).toMatchObject({ state: 'used' });
    expect(await app.find('placements', answer.placement_id ?? '')).toMatchObject({
      url: posted,
      is_shared_url: false,
      route: 'browser',
      posted_by_kind: 'platform',
      approval_id: approval.id,
      task_id: signedIn.task.id,
      account_id: signedIn.account.id,
    });
    expect((await app.find('placements', answer.placement_id ?? ''))?.next_check_at).not.toBeNull();
    expect(await events('placement.recorded', answer.placement_id ?? '')).toHaveLength(1);
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'done' });

    const before = asked().length;
    expect(await agent.ok('browser.act', input)).toMatchObject({
      state: 'done',
      url: posted,
      placement_id: answer.placement_id,
    });
    expect(asked()).toHaveLength(before);
  });

  it('carries out the text of approval.request in its fields, and hands anything else to a person', async () => {
    app.fakes.browser.answer(() => ({ outcome: 'done', url: `https://${site}/posts/text`, step: 5 }));
    const signedIn = await buildSignedIn(app, { state: 'sending' });
    const { approval, body } = await buildApprovedText(app, signedIn);
    const session = await buildRunning(app, signedIn, { approval_id: approval.id });
    const agent = operator(signedIn.product);
    const write = (value: string, session_id = session.id) => ({
      ...thePost(session_id),
      fields: [{ name: 'Body', value }],
    });
    const before = asked().length;
    const done = await agent.ok('browser.act', write(body));
    expect(done).toMatchObject({ state: 'done', approval_id: approval.id });
    expect(asked().at(-1)).toMatchObject({ args: { once: approval.id } });
    expect(await app.find('approvals', approval.id)).toMatchObject({ state: 'used' });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'done' });
    expect(await agent.ok('browser.act', write(body))).toMatchObject({ placement_id: done.placement_id });
    expect(asked()).toHaveLength(before + 1);

    const second = await buildSignedIn(app, { state: 'sending' });
    const other = await buildApprovedText(app, second);
    const held = await buildRunning(app, second, { approval_id: other.approval.id });
    expect(
      await operator(second.product).ok('browser.act', write(`${other.body} And more.`, held.id)),
    ).toMatchObject({ state: 'handoff', approval_id: other.approval.id });
    expect(asked()).toHaveLength(before + 1);
    expect(await app.find('approvals', other.approval.id)).toMatchObject({ state: 'approved' });
  });

  it('makes no second placement of an address that it wrote to before', async () => {
    app.fakes.browser.answer(() => ({ outcome: 'done', url: `https://${site}/listing/1`, step: 3 }));
    const ids: (string | null)[] = [];
    for (let time = 0; time < 2; time += 1) {
      const { signedIn, session } = await carrying();
      const answer = await operator(signedIn.product).ok('browser.act', thePost(session.id));
      expect(await app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'done' });
      ids.push(answer.placement_id);
    }
    expect(ids[0]).toEqual(expect.any(String));
    expect(ids[1]).toBe(ids[0]);
    expect(await events('placement.recorded', ids[0] ?? '')).toHaveLength(1);
  });

  it('keeps the page of the write when the site gives the post no address', async () => {
    app.fakes.browser.answer(() => ({ outcome: 'done', url: null, step: 2 }));
    const { signedIn, session } = await carrying();
    const answer = await operator(signedIn.product).ok('browser.act', thePost(session.id));
    expect(await app.find('placements', answer.placement_id ?? '')).toMatchObject({
      url: page,
      is_shared_url: true,
    });
  });

  it('hands anything beside the approved payload to a person', async () => {
    const { signedIn, approval, session } = await carrying();
    const before = asked().length;
    const answer = await operator(signedIn.product).ok('browser.act', {
      ...thePost(session.id),
      fields: [{ name: 'Title', value: 'Another title' }],
    });
    expect(answer).toMatchObject({ state: 'handoff', approval_id: approval.id });
    expect(asked()).toHaveLength(before);
    expect(await app.find('handoffs', answer.handoff_id ?? '')).toMatchObject({ reason: 'outside_payload' });
    expect(await app.find('approvals', approval.id)).toMatchObject({ state: 'approved' });
  });

  it('lets the item go again when the page asks for a person', async () => {
    app.fakes.browser.answer(() => ({
      outcome: 'hand_off',
      reason: 'device_approval',
      detail: 'Approve on the phone',
      origin: null,
    }));
    const { signedIn, approval, session } = await carrying();
    expect(await operator(signedIn.product).ok('browser.act', thePost(session.id))).toMatchObject({
      state: 'handoff',
      placement_id: null,
    });
    expect(await app.find('approvals', approval.id)).toMatchObject({
      state: 'approved',
      sending_since: null,
      used_at: null,
    });
    expect(await app.find('tasks', signedIn.task.id)).toMatchObject({
      state: 'needs_person',
      queue_group: 'unblock',
    });
  });

  it('waits for the time of the item, and stops with everything that leaves', async () => {
    const leaves_at = new Date(app.clock.now().getTime() + 30 * minute);
    const later = await carrying({ leaves_at });
    const before = asked().length;
    expect(await operator(later.signedIn.product).ok('browser.act', thePost(later.session.id))).toMatchObject(
      { state: 'waits', approval_id: later.approval.id, leaves_at: leaves_at.toISOString() },
    );
    const now = await carrying();
    await switchOn(app, 'kill.outbound', false);
    expect(
      await operator(now.signedIn.product).refused('browser.act', thePost(now.session.id)),
    ).toMatchObject({ reason: 'switch' });
    await switchOff(app, 'kill.outbound');
    expect(asked()).toHaveLength(before);
  });

  it('does at once, in the same session, what a standing approval released', async () => {
    const { signedIn, session } = await ready();
    const { venue, product, account, task } = signedIn;
    await change(app, 'tasks', task.id, { state: 'sending' });
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id: product.id,
      venue_id: venue.id,
      account_id: account.id,
      kind: 'browser_post',
      state: 'active',
      starts_at: app.clock.now(),
      examples: json([1, 2, 3].map(() => org_id)) as never,
      given_by: people.dana.membershipId,
      given_at: app.clock.now(),
    });
    const row = await buildApprovedWrite(app, signedIn, {
      kind: 'standing',
      standing_approval_id: standing.id,
      second_reader: 'agreed',
      waits_because: null,
      expires_at: null,
      decided_by: null,
      decided_at: null,
      decided_channel: null,
      decided_session_id: null,
    });
    const answer = await operator(product).call('browser.act', thePost(session.id));
    expect(answer).toMatchObject({
      status: 'released',
      data: { state: 'done', session_id: session.id, approval_id: row.id, url: posted },
    });
    expect(await app.find('browser_sessions', session.id)).toMatchObject({ state: 'running' });
    expect(await app.find('approvals', row.id)).toMatchObject({ state: 'used' });
    expect(asked().at(-1)).toMatchObject({ args: { once: row.id } });
  });

  it('keeps an agent of another product out', async () => {
    const { session } = await ready();
    const other: SignedIn = await buildSignedIn(app);
    expect(await operator(other.product).refused('browser.act', thePost(session.id))).toMatchObject({
      reason: 'scope',
    });
  });
});
