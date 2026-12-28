/** The page behind the opt-out link: chapter 14 section 7. */
import { createHash } from 'node:crypto';
import { createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildOptOutToken, buildSuppression } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { ReadContext } from '../../../../src/context.ts';
import { optOutOf } from '../../../../src/domain/outreach/messages.ts';
import optOut, { answersAfter } from '../../../../src/domain/outreach/plugin.ts';
import { dayMs, mailbox, org_id, person, sequence } from './world.ts';

let app: TestApp;
let pad: string;
beforeAll(async () => {
  app = await createTestApp({ plugins: [optOut] });
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  // The least time of an answer has a test of its own.
  vi.spyOn(app.clock, 'wait').mockResolvedValue();
});
afterAll(() => app.close());

let count = 0;
/** A link as it was made for an address, with the token that only the email holds. */
async function link(address: string, mailbox_id?: string) {
  count += 1;
  const token = `held-by-the-email-${count}`.padEnd(32, '-');
  const row = await buildOptOutToken(app.build, {
    org_id,
    mailbox_id: mailbox_id ?? (await mailbox(app)).id,
    address,
    token_hash: createHash('sha256').update(token).digest(),
  });
  return { id: row.id, url: `/u/${token}` };
}
/** What a sequence has once it was released. */
const running = async () =>
  ({
    state: 'running',
    mailbox_id: (await mailbox(app)).id,
    payload_hash: Buffer.alloc(32),
    not_after: new Date(app.clock.now().getTime() + 30 * dayMs),
  }) as const;
const nobodys = `/u/${'nobody-was-given-this'.padEnd(32, '-')}`;
const open = (url: string, language?: string, from = '198.51.100.7') =>
  app.main.http.inject({
    method: 'GET',
    url,
    remoteAddress: from,
    headers: language === undefined ? {} : { 'accept-language': language },
  });
const send = (url: string, payload: string) =>
  app.main.http.inject({
    method: 'POST',
    url,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload,
  });
const entryOf = async (address: string) => {
  const { rows } = await app.database
    .pool('superseo_owner')
    .query('select * from suppression where org_id = $1 and value = $2 order by added_at desc', [
      org_id,
      address,
    ]);
  return rows;
};

describe('the page behind the opt-out link', () => {
  test('applies it when it is opened, and stops every message to that address', async () => {
    const of = await sequence(app, pad, await running());
    const ann = await person(app, pad, of, { email: 'Ann.Out@studio.example' });
    const { id, url } = await link('ann.out@studio.example');
    const answer = await open(url);
    expect(answer.statusCode).toBe(200);
    expect(answer.headers['content-type']).toContain('text/html');
    expect(answer.body).toContain('You will get no more of these emails');
    expect(answer.body).toContain('This was a mistake');
    expect(answer.body).not.toContain('<script');
    // Whoever the email was forwarded to learns neither the address nor the organization.
    expect(answer.body).not.toMatch(/studio\.example|codonic/i);
    expect(answer.headers['cache-control']).toBe('no-store');
    expect(answer.headers['set-cookie']).toBeUndefined();

    expect(await entryOf('ann.out@studio.example')).toMatchObject([
      { source: 'opt_out_link', opt_out_token_id: id, maybe_automatic: false, added_by: null },
    ]);
    expect(await app.find('sequence_enrollments', ann.enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'unsubscribe',
    });
    expect(await app.find('opt_out_tokens', id)).toMatchObject({ used_at: app.clock.now() });
    expect((await app.events()).map(({ name }) => name)).toContain('lead.suppressed');
    expect(await app.audit('suppression.add')).toMatchObject([{ outcome: 'ok', identity_id: null }]);

    // Opened again it is said again, and nothing is done twice.
    expect((await open(url)).statusCode).toBe(200);
    expect(await entryOf('ann.out@studio.example')).toHaveLength(1);
    expect(await app.audit('suppression.add')).toHaveLength(1);
  });

  test('takes the one-click form of a mail program', async () => {
    const { url } = await link('one.click@studio.example');
    expect((await send(url, 'List-Unsubscribe=One-Click')).statusCode).toBe(200);
    expect(await entryOf('one.click@studio.example')).toMatchObject([{ source: 'opt_out_link' }]);

    const { url: other } = await link('in.parts@studio.example');
    const answer = await app.main.http.inject({
      method: 'POST',
      url: other,
      headers: { 'content-type': 'multipart/form-data; boundary=x' },
      payload: '--x\r\nContent-Disposition: form-data; name="List-Unsubscribe"\r\n\r\nOne-Click\r\n--x--\r\n',
    });
    expect(answer.statusCode).toBe(200);
    expect(await entryOf('in.parts@studio.example')).toMatchObject([{ source: 'opt_out_link' }]);
  });

  test('marks one that was opened within a minute of the delivery, which a scanner may have done', async () => {
    const of = await sequence(app, pad, await running());
    const { id, url } = await link('scanned@studio.example');
    const ann = await person(app, pad, of, {
      email: 'scanned@studio.example',
      enrollment: { step_sent: 1 },
    });
    const sent = ann.messages[0]?.id;
    const at = new Date(app.clock.now().getTime() - 59_000);
    await app.database
      .pool('superseo_owner')
      .query('update sequence_messages set opt_out_token_id = $2, sent_at = $3 where id = $1', [
        sent,
        id,
        at,
      ]);
    await open(url);
    expect(await entryOf('scanned@studio.example')).toMatchObject([{ maybe_automatic: true }]);
  });

  test('takes it back for 7 days, and for the entry of this link alone', async () => {
    const { id, url } = await link('mistake@studio.example');
    await open(url);
    await app.clock.advance(6 * dayMs);
    const answer = await send(url, 'undo=1');
    expect(answer.statusCode).toBe(200);
    expect(answer.body).toContain('The opt-out was taken back');
    expect(await entryOf('mistake@studio.example')).toMatchObject([
      { lifted_at: app.clock.now(), lifted_by: null },
    ]);
    expect(await app.find('opt_out_tokens', id)).toMatchObject({ undone_at: app.clock.now() });
    expect((await app.audit('suppression.remove')).at(-1)).toMatchObject({ outcome: 'ok' });
    expect((await send(url, 'undo=1')).statusCode).toBe(200);

    // The link never expires: opened once more it holds once more.
    await open(url);
    expect(
      (await entryOf('mistake@studio.example')).filter(({ lifted_at }) => lifted_at === null),
    ).toHaveLength(1);
    await app.clock.advance(7 * dayMs);
    expect((await open(url)).body).not.toContain('This was a mistake');
    expect((await send(url, 'undo=1')).statusCode).toBe(409);
    expect(
      (await entryOf('mistake@studio.example')).filter(({ lifted_at }) => lifted_at === null),
    ).toHaveLength(1);
  });

  /** A running sequence with somebody for each name, and the link that each of them got. */
  async function sending(names: readonly string[]) {
    const values = await running();
    const of = await sequence(app, pad, values);
    const all = [];
    for (const name of names) {
      const email = `${name}@studio.example`;
      const one = await person(app, pad, of, { email });
      all.push({ enrollment_id: one.enrollment.id, ...(await link(email, values.mailbox_id)) });
    }
    return { sequence_id: of.id, mailbox_id: values.mailbox_id, people: all };
  }
  const pauses = async (id: string) =>
    (await app.events()).filter(
      ({ name, record_id }) => name === 'sequence.paused_itself' && record_id === id,
    );
  const unsubscribes = async (mailbox_id: string) =>
    (
      await app.database
        .pool('superseo_owner')
        .query(
          'select day::text, unsubscribes, replies_from_people from mail_health where mailbox_id = $1 order by day',
          [mailbox_id],
        )
    ).rows;

  test('pauses the sequence at the third opt-out, holds the others and tells it once', async () => {
    const { sequence_id, people: all } = await sending(['p1', 'p2', 'p3', 'p4', 'p5']);
    await open(all[0]?.url ?? '');
    await open(all[1]?.url ?? '');
    // The same two again are no third.
    await open(all[1]?.url ?? '');
    expect(await app.find('sequences', sequence_id)).toMatchObject({ state: 'running' });
    expect(await pauses(sequence_id)).toEqual([]);

    await open(all[2]?.url ?? '');
    expect(await app.find('sequences', sequence_id)).toMatchObject({
      state: 'paused_itself',
      state_reason: expect.stringMatching(/unsubscribe/i),
    });
    for (const at of [3, 4]) {
      expect(await app.find('sequence_enrollments', all[at]?.enrollment_id ?? '')).toMatchObject({
        state: 'held',
        held_reason: 'sequence_stopped_itself',
      });
    }
    expect((await app.audit('suppression.add')).at(-1)?.details).toMatchObject({ sequences_paused: 1 });

    await open(all[3]?.url ?? '');
    expect(await pauses(sequence_id)).toHaveLength(1);
  });

  test('takes many of one sequence at the same moment, and pauses it once', async () => {
    const { sequence_id, people: all } = await sending(['s1', 's2', 's3', 's4', 's5', 's6', 's7']);
    const answers = await Promise.all(all.slice(0, 6).map(({ url }) => open(url)));
    expect(answers.map(({ statusCode }) => statusCode)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(await app.find('sequence_enrollments', all[6]?.enrollment_id ?? '')).toMatchObject({
      state: 'held',
    });
    expect(await app.find('sequences', sequence_id)).toMatchObject({ state: 'paused_itself' });
    expect(await pauses(sequence_id)).toHaveLength(1);
  });

  test('is counted once in the health of its mailbox, on the day it was used, and not after a mistake', async () => {
    const { mailbox_id, people: all } = await sending(['counted']);
    const url = all[0]?.url ?? '';
    const day = app.clock.now().toISOString().slice(0, 10);
    await open(url);
    await open(url);
    await send(url, 'List-Unsubscribe=One-Click');
    expect(await unsubscribes(mailbox_id)).toEqual([{ day, unsubscribes: 1, replies_from_people: 0 }]);

    await app.clock.advance(dayMs);
    await send(url, 'undo=1');
    await send(url, 'undo=1');
    expect(await unsubscribes(mailbox_id)).toEqual([{ day, unsubscribes: 0, replies_from_people: 0 }]);

    const next = app.clock.now().toISOString().slice(0, 10);
    await open(url);
    expect(await unsubscribes(mailbox_id)).toMatchObject([
      { day, unsubscribes: 0 },
      { day: next, unsubscribes: 1 },
    ]);
  });

  test.each([
    { source: 'person', reason: 'Their lawyer asked', added_by: people.dana.membershipId },
    { source: 'hard_bounce', reason: 'The address does not exist', added_by: null },
  ] as const)('takes back a mistake without lifting what a $source put on the list', async (made) => {
    const address = `held.by.${made.source.replace('_', '.')}@studio.example`;
    const added_at = new Date(app.clock.now().getTime() - dayMs);
    const { id } = await buildSuppression(app.build, {
      org_id,
      kind: 'address',
      value: address,
      added_at,
      ...made,
    });
    const { id: token_id, url } = await link(address);
    const holding = async () => (await entryOf(address)).filter(({ lifted_at }) => lifted_at === null);
    // Twice, and with a second opening between: the entry beneath is found again each time.
    for (let round = 0; round < 2; round += 1) {
      await open(url);
      await open(url);
      expect(await holding()).toMatchObject([{ source: 'opt_out_link', opt_out_token_id: token_id }]);
      const answer = await send(url, 'undo=1');
      expect(answer.statusCode).toBe(200);
      expect(await holding()).toMatchObject([
        { id, ...made, added_at, opt_out_token_id: null, lifted_by: null, lift_reason: null },
      ]);
      expect((await app.audit('suppression.remove')).at(-1)?.details).toMatchObject({ held_by: id });
      await app.clock.advance(60_000);
    }
  });

  test('brings back no entry that an admin lifted in the meantime', async () => {
    const address = 'long.ago@studio.example';
    const { url } = await link(address);
    await buildSuppression(app.build, { org_id, kind: 'address', value: address, source: 'person' });
    await open(url);
    const pool = app.database.pool('superseo_owner');
    await app.clock.advance(60_000);
    await pool.query(
      `update suppression set lifted_at = $2, lifted_by = $3, lift_reason = 'They wrote again'
        where value = $1 and lifted_at is null`,
      [address, app.clock.now(), people.dana.membershipId],
    );
    await app.clock.advance(60_000);
    await send(url, 'undo=1');
    const { url: later } = await link(address);
    await open(later);
    expect((await send(later, 'undo=1')).statusCode).toBe(200);
    expect((await entryOf(address)).filter(({ lifted_at }) => lifted_at === null)).toEqual([]);
  });

  test('speaks the language of the recipient where it is known', async () => {
    const of = await sequence(app, pad, await running());
    const { person: human } = await person(app, pad, of, { email: 'bernd@studio.example' });
    await app.database
      .pool('superseo_owner')
      .query("update lead_people set language = 'de-AT' where id = $1", [human.id]);
    const { url } = await link('bernd@studio.example');
    const { body } = await open(url);
    expect(body).toContain('<html lang="de"');
    expect(body).toContain('Das war ein Versehen');

    // What the reader's own browser asks for is known better.
    expect((await open(url, 'sv, fr-CA;q=0.8, en;q=0.5')).body).toContain('<html lang="fr"');
    expect((await open(url, 'sv')).body).toContain('<html lang="de"');
    expect((await open(nobodys, 'fr')).body).toContain('<html lang="fr"');
  });

  test('works after the lead is gone', async () => {
    const { url } = await link('nobody@studio.example');
    expect((await open(url)).statusCode).toBe(200);
    expect(await entryOf('nobody@studio.example')).toHaveLength(1);
  });

  test('answers a token that nobody was given as it answers a good one', async () => {
    const { url } = await link('somebody@studio.example');
    const told = ({ statusCode, body, headers }: Awaited<ReturnType<typeof open>>) => {
      const { date: _date, 'x-request-id': _id, ...rest } = headers;
      return { statusCode, body, rest };
    };
    const before = await app.audit('suppression.add');
    expect(told(await open(nobodys))).toEqual(told(await open(url)));
    expect(told(await send(nobodys, 'List-Unsubscribe=One-Click'))).toEqual(
      told(await send(url, 'List-Unsubscribe=One-Click')),
    );
    expect(told(await send(nobodys, 'undo=1'))).toEqual(told(await send(url, 'undo=1')));
    expect(await app.audit('suppression.add')).toHaveLength(before.length + 1);
  });

  test('says that a link was cut off, which it can see without looking the token up', async () => {
    const { url } = await link('cut.off@studio.example');
    const answer = await open(url.slice(0, -3));
    expect(answer.statusCode).toBe(404);
    expect(answer.body).toContain('This link is not complete');
    expect(await entryOf('cut.off@studio.example')).toEqual([]);
  });

  test('knows the links that are written into the emails', async () => {
    const from = await mailbox(app);
    const made = await app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      optOutOf({ trx, orgId: org_id } as unknown as ReadContext, {
        mailbox: { id: from.id, host: 'mail.codonic.example' },
        address: 'as.sent@studio.example',
        held: [],
      }),
    );
    expect((await open(new URL(made.link).pathname)).statusCode).toBe(200);
    expect(await entryOf('as.sent@studio.example')).toMatchObject([{ opt_out_token_id: made.token_id }]);
  });

  test('answers no token before the time that stopping the messages may take', async () => {
    vi.mocked(app.clock.wait).mockRestore();
    const { id, url } = await link('timed@studio.example');
    try {
      for (const address of [url, nobodys]) {
        let isAnswered = false;
        const answer = open(address).then((given) => {
          isAnswered = true;
          return given;
        });
        await vi.waitFor(async () => {
          expect(app.clock.waiting).toBe(1);
          if (address === url) expect((await app.find('opt_out_tokens', id))?.used_at).not.toBeNull();
        });
        await app.clock.advance(answersAfter - 1);
        expect(isAnswered).toBe(false);
        await app.clock.advance(1);
        expect((await answer).statusCode).toBe(200);
      }
    } finally {
      vi.spyOn(app.clock, 'wait').mockResolvedValue();
    }
  });

  test('holds back one network address that opens too many, whatever the token, and changes nothing', async () => {
    const { url } = await link('later@studio.example');
    const from = '203.0.113.9';
    const until = new Date(app.clock.now().getTime() + 30_000);
    app.fakes.rates.stopUntil(until);
    try {
      const good = await open(url, undefined, from);
      const guess = await open(nobodys, undefined, from);
      expect(good.statusCode).toBe(429);
      expect(good.headers['retry-after']).toBe(until.toUTCString());
      expect(good.body).toContain('Open the link again in a minute');
      expect({ code: guess.statusCode, body: guess.body }).toEqual({ code: 429, body: good.body });
      expect(app.fakes.rates.taken.at(-1)).toMatchObject({ limit: 'opt-out links', who: from });
      expect(await entryOf('later@studio.example')).toEqual([]);
    } finally {
      app.fakes.rates.stopUntil(null);
    }
    expect((await open(url, undefined, from)).statusCode).toBe(200);
    expect(await entryOf('later@studio.example')).toHaveLength(1);
  });

  test('is applied while the limits cannot be read', async () => {
    const { url } = await link('no.limits@studio.example');
    const away = vi.spyOn(app.main.api.ports.rates, 'take').mockRejectedValueOnce(new Error('away'));
    expect((await open(url)).statusCode).toBe(200);
    expect(away).toHaveBeenCalledOnce();
    away.mockRestore();
    expect(await entryOf('no.limits@studio.example')).toHaveLength(1);
  });
});
