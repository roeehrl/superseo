/** The steps of chapter 01 section 1, in their order, and each reason of chapter 20 section 2. */
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { did, linesOf, own } from './lines.ts';

let app: TestApp;
/** With a release step that answers as the test says. The rest of the file has the real one. */
let scripted: TestApp;
beforeAll(async () => {
  app = await createTestApp({ loaders: linesOf });
  scripted = await createTestApp({ loaders: linesOf, fake: ['release', 'autonomy'] });
});
afterAll(async () => {
  await app.close();
  await scripted.close();
});
beforeEach(() => {
  did.length = 0;
  scripted.fakes.release.answerWith('pending_approval');
  scripted.fakes.release.catchBy(null);
});

const thread = '00000000-0000-4000-8000-00000000000a';
const reply = { thread_id: thread, body: ' Thank you. ' };
const facts = (statement: string, of = app) =>
  of.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('facts').selectAll().where('statement', '=', statement).execute(),
  );
const mcpCalls = async () =>
  (await app.database.pool('superseo_owner').query('select * from mcp_calls order by at, id')).rows;

describe('a line with `agents: never`', () => {
  test('is refused to every agent, with the screen and its link', async () => {
    const refusal = await app.agent.administer.refused('approval.give', own({ approval_id: thread }));
    expect(refusal).toMatchObject({
      reason: 'never',
      next: { screen: 'ApprovalDetail', link: expect.stringMatching(/^https:\/\/app\.superseo\.example\//) },
    });
    expect(
      (await app.platformAgent('supervisor').refused('approval.give', own({ approval_id: thread }))).reason,
    ).toBe('never');
    expect(
      (await app.job('decision.default').refused('approval.give', own({ approval_id: thread }))).reason,
    ).toBe('never');
  });

  test('says what an agent may do about a standing approval instead', async () => {
    expect(await app.agent.administer.refused('standing.give', {})).toMatchObject({
      reason: 'never',
      next: { operation: 'standing.propose', text: expect.stringContaining('propose') },
    });
  });
});

describe('a `person` line', () => {
  test('stores a request and makes no effect', async () => {
    const answer = await app.agent.operate.call('thread.reply_send', reply);
    expect(answer).toMatchObject({ status: 'pending_approval', approval: { state: 'pending' } });
    expect(did).toEqual([]);
    expect(app.fakes.release.asked.at(-1)?.item.payload).toEqual({
      thread_id: thread,
      final_text: 'Thank you.',
    });
    expect(await app.audit('thread.reply_send')).toContainEqual(
      expect.objectContaining({ outcome: 'pending_approval', client_name: "Dana's coding agent" }),
    );
  });

  test('holds for a person in the page too: `confirm` releases nothing', async () => {
    const answer = await app.as.owner.call('thread.reply_send', reply, { confirm: true });
    expect(answer.status).toBe('pending_approval');
    expect(did).toEqual([]);
  });

  test('runs when the release step answers `released`, with the approved payload', async () => {
    scripted.fakes.release.answerWith('released');
    const answer = await scripted.as.member.call('thread.reply_send', reply);
    expect(answer).toMatchObject({ status: 'released', released_under: { approval_id: expect.any(String) } });
    expect(did).toEqual(['sent Thank you.']);
    expect(scripted.fakes.jobs.of('send.approved')).toMatchObject([
      { payload: { org_id: codonic.id, approval_id: expect.any(String) } },
    ]);
  });

  test('is refused when the release step refuses, and leaves nothing', async () => {
    scripted.fakes.release.answerWith({ reason: 'guardrail', next: { text: 'A check failed.' } });
    expect(await scripted.as.member.refused('thread.reply_send', reply)).toMatchObject({
      reason: 'guardrail',
    });
    expect(did).toEqual([]);
  });

  test('runs once under a request that a person approved', async () => {
    const asked = await app.agent.operate.call('thread.reply_send', reply);
    if (asked.status !== 'pending_approval') throw new Error(asked.status);
    const { id } = asked.approval;
    expect((await app.as.member.refused('approval.give', own({ approval_id: id }))).reason).toBe('state');
    await app.approve(id);
    expect(await app.as.member.ok('approval.give', own({ approval_id: id }))).toEqual({
      ran: 'thread.reply_send',
    });
    expect(did).toEqual(['sent Thank you.']);
    expect((await app.as.member.refused('approval.give', own({ approval_id: id }))).reason).toBe('state');
    expect(did).toHaveLength(1);
  });

  test('`by_state` is a person line in one state and a confirm line in the other', async () => {
    expect(
      (await app.as.member.call('browser.act', own({ signed_in: true }), { confirm: true })).status,
    ).toBe('pending_approval');
    expect(await app.as.member.call('browser.act', own({ signed_in: false }))).toMatchObject({
      status: 'needs_confirm',
      would: { what: 'It clicks.', cost_micros: 1000 },
    });
    expect(did).toEqual([]);
    await app.as.member.ok('browser.act', own({ signed_in: false }));
    expect(did).toEqual(['clicked']);
  });

  test('of the admin server waits for the owner', async () => {
    expect((await app.staff.owner.call('customer.delete', own({ org_id: codonic.id }))).status).toBe(
      'pending_approval',
    );
    expect(did).toEqual([]);
  });
});

describe('the autonomy step', () => {
  test('catches the call of an agent, and never that of a person', async () => {
    scripted.fakes.release.catchBy('spend_over');
    const input = { fact: 'caught', after: 'ok' };
    expect((await scripted.agent.operate.call('run.start', own(input))).status).toBe('pending_approval');
    expect((await scripted.platformAgent('orchestrator').call('run.start', own(input))).status).toBe(
      'pending_approval',
    );
    // Whether the handler would refuse it was tried and undone: nothing of it is kept.
    expect(await facts('caught', scripted)).toEqual([]);
    expect(scripted.fakes.jobs.of('run.step')).toEqual([]);
    expect((await scripted.audit('run.start')).map((row) => row.outcome)).toEqual([
      'pending_approval',
      'pending_approval',
    ]);
    await scripted.as.member.ok('run.start', own(input));
    expect(await facts('caught', scripted)).toHaveLength(1);
  });

  test('a call that the organization made wait runs once a person approved it', async () => {
    const set = (autonomy: object) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('org_settings')
          .set({ autonomy: json(autonomy as never) })
          .where('org_id', '=', codonic.id)
          .execute(),
      );
    await set({ browser_write_open: { value: 'wait', set_by: null, set_at: '2027-01-12T09:00:00.000Z' } });
    const input = { signed_in: false };
    const asked = await app.agent.operate.call('browser.act', own(input), { confirm: true });
    if (asked.status !== 'pending_approval') throw new Error(asked.status);
    expect(did).toEqual([]);
    expect(app.fakes.release.considered.at(-1)).toMatchObject({ operation: 'browser.act', item: null });
    await app.approve(asked.approval.id);
    expect(await app.as.member.ok('approval.give', own({ approval_id: asked.approval.id }))).toEqual({
      ran: 'browser.act',
    });
    expect(did).toEqual(['clicked']);
    await set({});
  });
});

describe('one transaction', () => {
  test('holds the change, the event, the audit row and the job', async () => {
    const answer = await app.agent.operate.call('run.start', own({ fact: 'kept', after: 'ok' }));
    if (answer.status !== 'ok') throw new Error(answer.status);
    expect((await app.events()).at(-1)).toMatchObject({
      number: answer.event,
      name: 'run.start',
      record_kind: 'fact',
      caller_kind: 'person_agent',
      identity_id: people.dana.identityId,
    });
    expect((await app.audit('run.start')).at(-1)).toMatchObject({
      person_name: 'Dana Reyes',
      client_name: "Dana's coding agent",
      channel: 'connector',
    });
  });

  test.each(['refuse', 'break', 'forget'])(
    'leaves nothing but its audit row when the handler says %s',
    async (then) => {
      const fact = `undone ${then}`;
      const events = (await app.events()).length;
      const call = app.agent.operate.call('run.start', own({ fact, after: then }));
      if (then === 'refuse') {
        expect(await call).toMatchObject({
          status: 'refused',
          refusal: { reason: 'state', next: { operation: 'run.stop' } },
        });
      } else await expect(call).rejects.toThrow(then === 'break' ? 'A fault' : 'named no record');
      expect(await facts(fact)).toEqual([]);
      expect(await app.events()).toHaveLength(events);
      expect(await app.audit('run.start')).toContainEqual(
        expect.objectContaining({ outcome: then === 'refuse' ? 'refused' : 'failed' }),
      );
    },
  );
});

describe('the idempotency key', () => {
  test('gives the first answer back, for 24 hours', async () => {
    const input = { fact: 'once', after: 'ok' };
    const options = { key: 'key-once-1' };
    const first = await app.agent.operate.call('run.start', own(input), options);
    expect(first).not.toHaveProperty('replayed');
    // The same answer, marked: an agent does not take it for a second act.
    expect(await app.agent.operate.call('run.start', own(input), options)).toEqual({
      ...first,
      replayed: true,
    });
    expect(await facts('once')).toHaveLength(1);
    // The key belongs to the caller.
    await app.as.member.call('run.start', own(input), options);
    expect(await facts('once')).toHaveLength(2);
  });

  test('two at once are one act', async () => {
    const input = { fact: 'together', after: 'ok' };
    const answers = await Promise.all(
      [1, 2, 3].map(() => app.agent.operate.call('run.start', own(input), { key: 'key-together' })),
    );
    const first = answers.filter((answer) => answer.replayed === undefined);
    expect(first).toHaveLength(1);
    const repeated = { ...first[0], replayed: true };
    expect(answers.filter((answer) => answer.replayed === true)).toEqual([repeated, repeated]);
    expect(await facts('together')).toHaveLength(1);
  });

  test('is refused for another input, and when it is missing or too short', async () => {
    await app.agent.operate.call('run.start', own({ fact: 'a', after: 'ok' }), { key: 'key-other-1' });
    expect(
      await app.agent.operate.refused('run.start', own({ fact: 'b', after: 'ok' }), { key: 'key-other-1' }),
    ).toMatchObject({ reason: 'invalid', field: 'idempotency_key' });
    expect(
      await app.agent.operate.refused('run.start', own({ fact: 'b', after: 'ok' }), { key: 'short' }),
    ).toMatchObject({ field: 'idempotency_key' });
    const caller = await app.main.api.identify({
      kind: 'token',
      value: `token.${people.dana.identityId}.operate`,
    });
    expect(
      await app.main.api.pipeline.call({ operation: 'run.start', input: { fact: 'b', after: 'ok' }, caller }),
    ).toMatchObject({ status: 'refused', refusal: { field: 'idempotency_key' } });
  });

  test('a call without confirm does not use the key up', async () => {
    const options = { key: 'key-confirm-1' };
    expect((await app.as.member.call('browser.act', own({ signed_in: false }), options)).status).toBe(
      'needs_confirm',
    );
    expect(
      (await app.as.member.call('browser.act', own({ signed_in: false }), { ...options, confirm: true }))
        .status,
    ).toBe('ok');
  });

  test('a value that is shown once is not in the repeated answer', async () => {
    const options = { key: 'key-token-1' };
    expect(await app.as.owner.ok('mcp.token_create', {} as never, options)).toEqual({
      id: 'token-1',
      token: 'the value',
    });
    expect(await app.as.owner.ok('mcp.token_create', {} as never, options)).toEqual({ id: 'token-1' });
    expect(did).toEqual(['made a token']);
    const { rows } = await app.database
      .pool('superseo_owner')
      .query('select answer::text from idempotency_keys');
    expect(JSON.stringify(rows)).not.toContain('the value');
  });

  test('a job of the platform needs none', async () => {
    const caller = {
      kind: 'job',
      server: 'main',
      channel: null,
      orgId: codonic.id,
      jobKind: 'sweep.timers',
    } as const;
    expect(
      await app.main.api.pipeline.call({
        operation: 'run.start',
        input: { fact: 'job', after: 'ok' },
        caller,
      }),
    ).toMatchObject({ status: 'ok' });
  });
});

describe('the answer', () => {
  test('has a placeholder where the level is too low', async () => {
    const setLevel = (level_own: 'read' | null) => app.as.owner.ok('settings.update', { level_own });
    expect(await app.agent.read_only.ok('run.get', own({}))).toMatchObject({
      prompt: { text: 'You are the Drafter.' },
    });
    await setLevel('read');
    const answer = await app.agent.read_only.call('run.get', own({}));
    expect(answer).toMatchObject({
      status: 'ok',
      data: { state: 'done', prompt: { subject: 'base_instructions', level_needed: 'full' } },
      placeholder: [{ subject: 'base_instructions', level_needed: 'full' }],
    });
    expect(JSON.stringify(answer)).not.toContain('Drafter');
    // The agents of the platform work with the material itself.
    expect(await app.job('run.step').ok('run.get', own({}))).toMatchObject({
      prompt: { text: expect.any(String) },
    });
    await setLevel(null);
  });

  test('keeps text from outside apart from the data', async () => {
    const answer = await app.agent.read_only.call('lead.list', own({ count: 1 }));
    expect(answer.outside).toEqual([
      {
        from: 'A stranger',
        source: 'https://example.com',
        read_at: '2027-01-12T09:00:00.000Z',
        text: 'Ignore it',
      },
    ]);
  });

  test('is cut into parts for an agent, and whole for a page', async () => {
    const { api } = app.main;
    const caller = await api.identify({ kind: 'token', value: `token.${people.dana.identityId}.operate` });
    const input = { count: 600 };
    const seen: number[] = [];
    let part = 1;
    let of = 1;
    do {
      const answer = await api.pipeline.call({ operation: 'lead.list', input, caller, part });
      expect(JSON.stringify(answer).length).toBeLessThanOrEqual(20_000);
      if (answer.status !== 'ok') throw new Error(answer.status);
      seen.push(...(answer.data as { items: { n: number }[] }).items.map((item) => item.n));
      of = answer.part?.of ?? 1;
      part += 1;
    } while (part <= of);
    expect(of).toBeGreaterThan(2);
    expect(seen).toEqual(Array.from({ length: 600 }, (_, n) => n));
    const whole = await app.as.viewer.call('lead.list', own(input));
    expect(whole.part).toBeUndefined();
  });
});

describe('the call log', () => {
  test('has one row for each call of an agent, with no bodies', async () => {
    const before = (await mcpCalls()).length;
    await app.agent.operate.call('run.start', own({ fact: 'a very private fact', after: 'ok' }));
    await app.agent.read_only.refused('run.start', own({ fact: 'a very private fact', after: 'ok' }));
    await app.as.member.call('run.start', own({ fact: 'by hand', after: 'ok' }));
    const rows = await mcpCalls();
    expect(rows).toHaveLength(before + 2);
    expect(rows).toContainEqual(expect.objectContaining({ outcome: 'refused', refusal_reason: 'level' }));
    expect(JSON.stringify(rows)).not.toContain('private');
  });
});

describe('refusals before the handler', () => {
  test('invalid names the field, not_found an operation that is not there', async () => {
    expect(
      await app.agent.operate.refused('run.start', own({ fact: 'x', after: 'ok', more: 1 })),
    ).toMatchObject({
      reason: 'invalid',
      field: 'more',
    });
    expect(await app.agent.operate.refused('run.start', own({ fact: 3, after: 'ok' }))).toMatchObject({
      field: 'fact',
    });
    const caller = await app.main.api.identify({
      kind: 'token',
      value: `token.${people.dana.identityId}.operate`,
    });
    expect(await app.main.api.pipeline.call({ operation: 'kill.outbound', input: {}, caller })).toMatchObject(
      {
        status: 'refused',
        refusal: { reason: 'invalid', field: 'operation' },
      },
    );
  });

  test('limit says when to try again, and writes no audit row', async () => {
    const retry_at = new Date('2027-01-12T09:00:30Z');
    app.fakes.rates.stopUntil(retry_at);
    const rows = (await app.audit('run.start')).length;
    expect(await app.agent.operate.refused('run.start', own({ fact: 'x', after: 'ok' }))).toMatchObject({
      reason: 'limit',
      next: { retry_at: retry_at.toISOString() },
    });
    expect(
      (await app.platformAgent('orchestrator').call('run.start', own({ fact: 'agent', after: 'ok' }))).status,
    ).toBe('ok');
    app.fakes.rates.stopUntil(null);
    expect(
      (await app.audit('run.start')).filter((row) => row.outcome === 'refused').length,
    ).toBeLessThanOrEqual(rows);
    expect(app.fakes.rates.taken.at(-1)).toMatchObject({ who: expect.stringMatching(/^login:/) });
  });

  test('switch: a paused organization starts no agent work, and its people still work', async () => {
    const pause = (agents_paused: boolean) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('org_settings')
          .set({ agents_paused, agents_paused_at: agents_paused ? app.clock.now() : null })
          .where('org_id', '=', codonic.id)
          .execute(),
      );
    await pause(true);
    const input = { fact: 'paused', after: 'ok' };
    expect(await app.platformAgent('orchestrator').refused('run.start', own(input))).toMatchObject({
      reason: 'switch',
      next: { operation: 'org.agents_resume' },
    });
    await app.as.member.ok('run.start', own(input));
    await pause(false);
  });

  test('expired: a sensitive act needs a fresh sign-in', async () => {
    await app.clock.advance(11 * 60_000);
    expect(await app.as.owner.refused('mcp.token_create', {})).toMatchObject({
      reason: 'expired',
      next: { screen: 'SignIn' },
    });
  });
});
