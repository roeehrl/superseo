/** The page behind the opt-out link: chapter 14 section 7. */
import { createHash } from 'node:crypto';
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildOptOutToken } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import optOut from '../../../../src/domain/outreach/plugin.ts';
import { dayMs, mailbox, org_id, person, sequence } from './world.ts';

let app: TestApp;
let pad: string;
beforeAll(async () => {
  app = await createTestApp({ plugins: [optOut] });
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
});
afterAll(() => app.close());

let count = 0;
/** A link as it was made for an address, with the token that only the email holds. */
async function link(address: string) {
  count += 1;
  const token = `a-token-that-only-the-email-holds-${count}`;
  const from = await mailbox(app);
  const row = await buildOptOutToken(app.build, {
    org_id,
    mailbox_id: from.id,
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
const open = (url: string) => app.main.http.inject({ method: 'GET', url });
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
    expect(answer.body).toContain('You can be written to again');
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
  });

  test('works after the lead is gone, and says nothing about a token that is not there', async () => {
    const { url } = await link('nobody@studio.example');
    expect((await open(url)).statusCode).toBe(200);
    const unknown = await open('/u/a-token-that-nobody-was-given');
    expect(unknown.statusCode).toBe(404);
    expect(unknown.body).not.toContain('studio.example');
  });
});
