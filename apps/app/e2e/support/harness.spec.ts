/** What the harness promises to every other end-to-end test. */
import type { Page } from '@playwright/test';
import { jobCall } from '../../../../services/api/src/hub/index.ts';
import {
  apiOf,
  codonic,
  endsWell,
  expect,
  minutes,
  origins,
  people,
  signInWithGoogle,
  sizes,
  test,
  tidewater,
} from './index.ts';
import { createVisitors } from './people.ts';
import { buildOf } from './platform.ts';
import { createProblems } from './problems.ts';
import { deployedHeaders } from './web-headers.ts';

/** What a page takes for now. Swedish writes a date as ISO does. */
const timeOf = (page: Page) =>
  page.evaluate(() =>
    new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'UTC' }).format(),
  );
const host = (origin: string) => new URL(origin).host;

test('a person signs in with Google and the app opens on a screen', async ({ page, platform }) => {
  await page.goto('/today');
  await page.waitForURL((url) => url.pathname === '/sign-in');
  await signInWithGoogle(page, people.dana, { next: '/today' });
  await expect(page).toHaveURL(`${origins.app}/today`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  const cookies = await page.context().cookies(origins.api);
  expect(cookies).toMatchObject([
    { name: '__Host-superseo_session', httpOnly: true, secure: true, sameSite: 'Lax', path: '/' },
  ]);
  expect(await page.evaluate(() => document.cookie)).toBe('');
  expect(await timeOf(page)).toBe('2027-01-12 09:00:00');
  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [cookies[0]?.value ?? 'no cookie'],
  });
});

test('an emailed link signs a person in, in the browser that asked for it', async ({ page, platform }) => {
  await page.goto('/sign-in');
  /** As the sign-in page calls it: from the app's own origin, with its cookies. */
  const post = (path: string, body: object) =>
    page.evaluate(
      async ([address, sent]) => {
        const response = await fetch(address, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json', 'x-superseo-app': '1' },
          body: sent,
        });
        return response.status;
      },
      [`${apiOf.app}${path}`, JSON.stringify(body)] as const,
    );
  expect(await post('/auth/link', { email: people.lin.email, next: '/today' })).toBe(200);
  const link = new URL(platform.fakes.mail.linkIn(platform.fakes.mail.to(people.lin.email).at(-1)));
  expect(link.origin).toBe(origins.app);
  const token = link.searchParams.get('token') ?? '';
  expect(await post('/auth/link/complete', { token, next: '/today' })).toBe(200);
  await page.goto('/today');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page).toHaveURL(`${origins.app}/today`);
  // A link works once: the browser's half of it ended with the sign-in.
  expect(await post('/auth/link/complete', { token, next: '/today' })).toBe(409);
  await endsWell(platform, { operations: [], events: [], tasks: [], secrets: [token] });
});

test('the headers of infra/web reach the browser, and hold for the app', async ({ page, problems }) => {
  const response = await page.goto('/sign-in');
  const sent = deployedHeaders([buildOf('app'), host(origins.api), host(origins.files)]);
  expect(sent.size).toBe(7);
  for (const [name, value] of sent) expect(response?.headers()[name], name).toBe(value);

  // The live view of a browser session is a socket on the API's host. The server ends this one at once, since no
  // such session exists: it was reached, through the policy and the edge.
  const ended = await page.evaluate(
    (address) =>
      new Promise((resolve) => {
        const socket = new WebSocket(address);
        let opened = false;
        socket.onopen = () => {
          opened = true;
        };
        socket.onclose = () => resolve(opened);
      }),
    `wss://${host(origins.api)}/v1/browser-sessions/00000000-0000-4000-8000-000000000000/live`,
  );
  expect(ended).toBe(true);
  expect(problems.heard).toEqual([]);
});

test('an address that is none says so, and the build names no route of its own', async ({ open }) => {
  const page = await open(people.dana, { at: '/_sitemap' });
  await expect(page.getByText('There is no page at this address.')).toBeVisible();
});

test('what a page does wrong is heard', async ({ chromium, platform }) => {
  const problems = createProblems();
  const page = await createVisitors({ browser: chromium, platform, problems }).open(null, { at: '/sign-in' });
  expect(problems.heard).toEqual([]);
  const heard = (what: RegExp) =>
    expect.poll(() => problems.heard.some((text) => what.test(text)), { message: String(what) }).toBe(true);

  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'document.title = "taken"';
    document.head.append(script);
  });
  await heard(/refused by the policy: script-src-elem inline/);
  expect(await page.title()).not.toBe('taken');

  await page.evaluate(() => fetch('https://elsewhere.example/').catch(() => {}));
  await heard(/refused by the policy: connect-src https:\/\/elsewhere\.example/);

  await page.evaluate(
    () =>
      void queueMicrotask(() => {
        throw new Error('a fault of the page');
      }),
  );
  await heard(/threw: Error: a fault of the page/);

  await page.evaluate(() => void new Image().setAttribute('src', '/assets/missing.png'));
  await page.evaluate(() => {
    document.body.append(Object.assign(new Image(), { src: '/assets/missing.png' }));
  });
  await heard(/status of 404/);
  await page.context().close();
});

test('no page reaches a name outside', async ({ chromium }) => {
  // With no policy in the way: a page of the browser itself.
  const context = await chromium.newContext();
  const page = await context.newPage();
  await expect(page.goto('https://example.com/')).rejects.toThrow(/net::ERR_/);
  await context.close();
});

test('the worker runs what is queued, and the time moves for all', async ({ open, platform }) => {
  const page = await open(people.lin);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const { app, worker, fakes } = platform;
  const { services } = worker.worker;
  const connection = await app.build.row('connections', {
    org_id: codonic.id,
    provider: 'google_search_console',
    kind: 'numbers',
    credential_kind: 'oauth',
    connected_at: app.build.at(),
    label: 'Search figures',
    state: 'lost',
    owner_id: people.lin.membershipId,
    connected_by: people.lin.membershipId,
  });
  await services.app.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, (trx) =>
    jobCall({ trx, jobKind: 'sweep.timers', orgId: codonic.id, ...services }).emit({
      name: 'connection.lost',
      record: { kind: 'connection', id: connection.id },
      state_before: 'healthy',
      state_after: 'lost',
    }),
  );
  // Nobody tells the worker: it hears that a job was queued.
  await expect
    .poll(() => platform.jobs.some(({ kind, outcome }) => kind === 'event.dispatch' && outcome === 'done'))
    .toBe(true);
  await platform.advance(minutes(5), minutes(5));
  expect(fakes.mail.sent.map(({ to }) => to)).toEqual([people.lin.email]);
  expect(await timeOf(page)).toBe('2027-01-12 09:05:00');
  await endsWell(platform, { operations: [], events: ['connection.lost'], tasks: [], secrets: [] });
});

test('a phone is taken for a phone, and Tidewater is another organization', async ({ open, platform }) => {
  const phone = await open(people.dana, { phone: true });
  await expect(phone.getByRole('heading', { level: 1 })).toBeVisible();
  expect(phone.viewportSize()).toEqual(sizes.phone);
  const who = (value: string) =>
    platform.fetch(`${origins.api}/auth/session`, { headers: { authorization: `Bearer ${value}` } });
  expect((await who(await platform.session(people.dana, { phone: true }))).status).toBe(200);
  // The session of a browser is no session of a phone.
  expect((await who(await platform.session(people.dana))).status).toBeGreaterThanOrEqual(400);

  const ravi = await open(people.ravi);
  const session = await ravi.evaluate(
    async (api) => (await fetch(`${api}/auth/session`, { credentials: 'include' })).json(),
    apiOf.app,
  );
  expect(session).toMatchObject({ data: { org_id: tidewater.id } });
});
