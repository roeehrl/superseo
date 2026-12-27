/** The redirect of a short link: chapter 15 sections 9.2 and 15. */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { buildLink } from '@superseo/testing/builders/draft';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import shortLink, { isAutomatic } from '../../../../src/domain/placements/plugin.ts';

const org_id = codonic.id;
const host = 'go.codonic.example';
const reader = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
const destination = 'https://github.com/codonic/pad?utm_content=pad-7k2qf';

let app: TestApp;
let link: string;
let pad: string;
beforeAll(async () => {
  app = await createTestApp({ plugins: [shortLink] });
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  link = (
    await buildLink(app.build, {
      org_id,
      product_id: pad,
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

  test('serves the address that `link.mint` answers, once the edge has put it under /l', async () => {
    await buildProductSource(app.build, {
      org_id,
      product_id: pad,
      kind: 'site',
      url: 'https://codonic.example/',
    });
    const made = await app.as.member.ok('link.mint', {
      form: 'short',
      product_id: pad,
      destination: 'https://codonic.example/pad',
      venue_id: (await buildVenue(app.build, { network: 'reddit' })).id,
      short_host: host,
    });
    const { host: on, pathname } = new URL(made.url);
    const answer = await visit(pathname.slice(1), { host: on });
    expect(answer.statusCode).toBe(302);
    expect(answer.headers.location).toBe(made.destination);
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

  const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
  const iphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  test.each([
    ['X', 'Twitterbot/1.0'],
    ['Reddit', 'Mozilla/5.0 (compatible; redditbot/1.0; +http://www.reddit.com/feedback)'],
    ['LinkedIn', 'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)'],
    ['Bluesky', 'Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)'],
    ['Mastodon', 'Mastodon/4.2.10 (http.rb/5.1.1; +https://mastodon.social/)'],
    ['Lemmy', 'Lemmy/0.19.5; +https://lemmy.world'],
    [
      'Facebook, Instagram and Threads',
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    ],
    ['Slack', 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'],
    ['Discord', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)'],
    ['Telegram', 'TelegramBot (like TwitterBot)'],
    ['WhatsApp', 'WhatsApp/2.23.20.0'],
    ['Teams', 'Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5'],
    ['GitHub', 'github-camo (abcd1234)'],
    [
      'iMessage',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
    ],
    ['Google', `Mozilla/5.0 (Linux; Android 6.0.1) ${chrome} (compatible; GoogleOther)`],
    ['a browser that nobody looks at', 'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/126.0.0.0'],
    ['a program', 'python-requests/2.32.3'],
  ])('counts what %s sends as automatic', (_who, agent) => {
    expect(isAutomatic({ headers: { 'user-agent': agent } })).toBe(true);
  });

  test.each([
    ['a computer', reader],
    ['a phone', `Mozilla/5.0 (Linux; Android 14; Pixel 8) ${chrome}`],
    ['a CUBOT phone', `Mozilla/5.0 (Linux; Android 12; CUBOT KING KONG 5 Pro) ${chrome}`],
    ['a CUBOT phone by its model', `Mozilla/5.0 (Linux; Android 11; CUBOT_X30) ${chrome}`],
    [
      'the browser inside Facebook',
      `${iphone} Mobile/15E148 [FBAN/FBIOS;FBAV/465.0.0.38.103;FBDV/iPhone15,2]`,
    ],
    ['the browser inside LinkedIn', `${iphone} Mobile/15E148 [LinkedInApp]/9.29.8962`],
    ['Opera Mini', 'Opera/9.80 (Android; Opera Mini/36.2.2254/119.132; U; id) Presto/2.12.423 Version/12.16'],
    ['an old Internet Explorer', 'Mozilla/5.0 (compatible; MSIE 10.0; Windows NT 6.2; Trident/6.0)'],
  ])('counts %s as a reader', (_who, agent) => {
    expect(isAutomatic({ headers: { 'user-agent': agent } })).toBe(false);
  });

  test('counts a visit with no name and one that a browser made ahead as automatic', () => {
    expect(isAutomatic({ headers: {} })).toBe(true);
    expect(isAutomatic({ headers: { 'user-agent': reader, 'sec-purpose': 'prefetch' } })).toBe(true);
  });
});
