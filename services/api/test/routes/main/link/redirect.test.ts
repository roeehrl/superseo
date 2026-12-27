/** The redirect of a short link: chapter 15 sections 9.2 and 15. */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { buildLink } from '@superseo/testing/builders/draft';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import shortLink, { isAutomatic } from '../../../../src/domain/placements/plugin.ts';

const org_id = codonic.id;
const host = 'go.codonic.example';
const reader = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
const destination = 'https://github.com/codonic/pad?utm_content=pad-7k2qf';

let app: TestApp;
let link: string;
beforeAll(async () => {
  app = await createTestApp({ plugins: [shortLink] });
  const { id: product_id } = await buildProduct(app.build, { org_id, key: 'pad' });
  link = (
    await buildLink(app.build, {
      org_id,
      product_id,
      form: 'short',
      tag: 'pad-7k2qf',
      short_host: host,
      destination,
    })
  ).id;
});
afterAll(() => app.close());

const visit = (code: string, headers: Record<string, string> = {}, method: 'GET' | 'HEAD' = 'GET') =>
  app.main.http.inject({
    method,
    url: `/l/${code}`,
    headers: { host, 'user-agent': reader, ...headers },
  });
const clicks = async () =>
  (
    await app.database
      .pool('superseo_owner')
      .query('select day::text, clicks, clicks_automatic from link_clicks where link_id = $1 order by day', [
        link,
      ])
  ).rows;

describe('the redirect of a short link', () => {
  test('leads to the destination once, and counts the day with nothing about the visitor', async () => {
    const answer = await visit('pad-7k2qf');
    expect(answer.statusCode).toBe(302);
    expect(answer.headers.location).toBe(destination);
    expect(answer.headers['cache-control']).toBe('no-store');
    expect(answer.headers['set-cookie']).toBeUndefined();
    await visit('PAD-7K2QF');
    expect(await clicks()).toEqual([{ day: '2027-01-12', clicks: 2, clicks_automatic: 0 }]);

    await visit('pad-7k2qf', { 'user-agent': 'Slackbot-LinkExpanding 1.0' });
    expect(await clicks()).toEqual([{ day: '2027-01-12', clicks: 3, clicks_automatic: 1 }]);
  });

  test('tells where it leads without a click, and takes nothing from the visitor into the address', async () => {
    const before = await clicks();
    expect((await visit('pad-7k2qf', {}, 'HEAD')).headers.location).toBe(destination);
    expect(await clicks()).toEqual(before);
    expect((await visit('pad-7k2qf?to=https://evil.example')).headers.location).toBe(destination);
  });

  test("counts the day of the organization's own time zone, as every number beside it", async () => {
    const pool = app.database.pool('superseo_owner');
    await pool.query("update organizations set time_zone = 'Pacific/Auckland' where id = $1", [org_id]);
    await app.clock.advanceTo('2027-01-13T12:00:00Z');
    await visit('pad-7k2qf');
    expect((await clicks()).at(-1)).toEqual({ day: '2027-01-14', clicks: 1, clicks_automatic: 0 });
  });

  test('holds back one network address that opens too many, known link or not', async () => {
    const before = await clicks();
    app.fakes.rates.stopUntil(new Date(app.clock.now().getTime() + 30_000));
    const held = await visit('pad-7k2qf');
    const unknown = await visit('pad-00000');
    app.fakes.rates.stopUntil(null);
    expect(held.statusCode).toBe(429);
    expect(held.headers.location).toBeUndefined();
    expect(held.headers['retry-after']).toBeDefined();
    expect({ code: unknown.statusCode, body: unknown.body }).toEqual({ code: 429, body: held.body });
    expect(app.fakes.rates.taken.at(-1)).toMatchObject({ limit: 'short links' });
    expect(await clicks()).toEqual(before);
  });

  test('leads on while the limits cannot be read or the click cannot be counted', async () => {
    const away = vi.spyOn(app.main.api.ports.rates, 'take').mockRejectedValueOnce(new Error('away'));
    expect((await visit('pad-7k2qf')).headers.location).toBe(destination);
    expect(away).toHaveBeenCalledOnce();
    away.mockRestore();
    const pool = app.database.pool('superseo_owner');
    await pool.query('alter table link_clicks rename to link_clicks_away');
    try {
      expect((await visit('pad-7k2qf')).headers.location).toBe(destination);
    } finally {
      await pool.query('alter table link_clicks_away rename to link_clicks');
    }
  });

  test('leads nowhere for another host, a code that is not there, and one that was retired', async () => {
    const before = await clicks();
    expect((await visit('pad-7k2qf', { host: 'go.other.example' })).statusCode).toBe(404);
    const unknown = await visit('pad-00000');
    expect(unknown.statusCode).toBe(404);
    await app.as.member.ok('link.retire', { link_id: link });
    const answer = await visit('pad-7k2qf');
    expect(answer.statusCode).toBe(404);
    expect(answer.body).toBe(unknown.body);
    expect(answer.headers.location).toBeUndefined();
    expect(await clicks()).toEqual(before);
  });

  test.each([
    ['a browser', { 'user-agent': reader }, false],
    ['no name at all', {}, true],
    ['a preview of a chat', { 'user-agent': 'facebookexternalhit/1.1' }, true],
    ['a browser that fetches ahead', { 'user-agent': reader, 'sec-purpose': 'prefetch' }, true],
  ])('judges %s by what it says of itself', (_who, headers, expected) => {
    expect(isAutomatic({ headers })).toBe(expected);
  });
});
