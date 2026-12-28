/** The opt-out host of a mailbox's own domain, from the record to add to the link in a mail. Chapter 14 section 7. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildLink } from '@superseo/testing/builders/draft';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import edge from '../../../../src/domain/edge/plugin.ts';
import { answersAsPlatform, optOutProbe, settleOptOutHost } from '../../../../src/domain/outreach/index.ts';
import optOut from '../../../../src/domain/outreach/plugin.ts';
import { complete, mailbox, mailVenue, org_id } from './world.ts';

let app: TestApp;
let pad: string;
const platform = 'api.superseo.example';
beforeAll(async () => {
  app = await createTestApp({ plugins: [optOut, edge] });
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  await mailVenue(app);
});
afterAll(() => app.close());

const shown = async (mailbox_id: string) =>
  (await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id })).opt_out;
/** What the nightly check of the mailbox does with the answer of the host. */
const settle = (mailboxId: string, answers: boolean) =>
  app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
    settleOptOutHost({ trx, orgId: org_id }, mailboxId, answers),
  );
const firstMail = async (own: Awaited<ReturnType<typeof complete>>) => {
  const { messages } = await app.as.member.ok('outreach.sequence_preview', { sequence_id: own.id });
  return JSON.stringify(messages);
};

describe('the opt-out host of a mailbox', () => {
  test('is the platform’s until the record that it names is there, and again when it is gone', async () => {
    const { id } = await mailbox(app, { address: 'dana@studio-mail.example', domain: 'studio-mail.example' });
    expect(await shown(id)).toEqual({
      host: platform,
      is_own: false,
      record_to_add: { type: 'CNAME', name: 'reach.studio-mail.example', value: platform },
    });
    expect(await settle(id, true)).toBe('reach.studio-mail.example');
    expect(await shown(id)).toEqual({ host: 'reach.studio-mail.example', is_own: true, record_to_add: null });
    expect(await settle(id, false)).toBeNull();
    expect(await shown(id)).toMatchObject({ host: platform, is_own: false });
  });

  test('stands in the link of what is written from then on', async () => {
    const before = await complete(app, pad);
    expect(await firstMail(before)).toContain(`https://${platform}/u/`);
    const own = await mailbox(app, { address: 'lin@own-mail.example', domain: 'own-mail.example' });
    await settle(own.id, true);
    const after = await complete(app, pad, { input: { mailbox_id: own.id } });
    expect(await firstMail(after)).toContain('https://reach.own-mail.example/u/');
  });

  test('is never that of a free address, where nobody can add a record', async () => {
    const { id } = await mailbox(app, {
      address: 'dana.pad@freemail.example',
      domain: 'freemail.example',
      is_free_address: true,
    });
    expect(await shown(id)).toEqual({ host: platform, is_own: false, record_to_add: null });
    expect(await settle(id, true)).toBeNull();
  });

  test('is known by the header of the page, which opts nobody out', async () => {
    const { pathname } = new URL(optOutProbe('studio-mail.example'));
    const answer = await app.main.http.inject({ method: 'GET', url: pathname });
    expect(answer.statusCode).toBe(404);
    const headers = new Headers({ 'x-opt-out-of': String(answer.headers['x-opt-out-of']) });
    expect(answersAsPlatform(headers, platform)).toBe(true);
    expect(answersAsPlatform(new Headers(), platform)).toBe(false);
  });
});

describe('/edge/host', () => {
  const asks = async (domain: string, headers: Record<string, string> = {}) =>
    (await app.main.http.inject({ method: 'GET', url: '/edge/host', query: { domain }, headers })).statusCode;

  test('says to the edge which names of customers are ours', async () => {
    await mailbox(app, { address: 'a@edge-mail.example', domain: 'edge-mail.example' });
    await mailbox(app, { address: 'a@gone.example', domain: 'gone.example', state: 'removed' });
    await mailbox(app, { address: 'a@free.example', domain: 'free.example', is_free_address: true });
    const short = { org_id, product_id: pad, form: 'short' } as const;
    await buildLink(app.build, { ...short, short_host: 'go.edge-mail.example' });
    await buildLink(app.build, {
      ...short,
      short_host: 'old.edge-mail.example',
      retired_at: app.clock.now(),
    });
    expect(await asks('Reach.Edge-Mail.example')).toBe(200);
    expect(await asks('go.edge-mail.example')).toBe(200);
    for (const name of [
      'edge-mail.example',
      'reach.gone.example',
      'reach.free.example',
      'old.edge-mail.example',
      'reach.nobody.example',
      '',
    ])
      expect(await asks(name), name).toBe(404);
  });

  test('says nothing to whoever comes from the internet', async () => {
    expect(await asks('go.edge-mail.example', { 'x-forwarded-for': '198.51.100.7' })).toBe(404);
  });
});
