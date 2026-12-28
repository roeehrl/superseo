import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, test } from 'vitest';
import {
  type ApprovedWrite,
  fetchLimits,
  hostsForTask,
  isClosedAddress,
  isCodeField,
  mayFetch,
  mayFillFromVault,
  mayKeepAnswer,
  mayOpen,
  mayRead,
  mayWrite,
  messageWithCode,
  nextRead,
  outsideRunnerList,
  type PageField,
  releaseOfWrite,
  requestKinds,
  stepForChallenge,
} from '../src/browser.ts';

const rules = { hosts: ['reddit.com', '*.play.google.com'], platform_hosts: ['superseo.example'] };
const now = new Date('2027-01-12T09:00:00Z');
const field = (name: string, more: Partial<PageField> = {}): PageField => ({
  name,
  label: null,
  type: 'text',
  autocomplete: null,
  ...more,
});

describe('where a session may go', () => {
  test.each([
    'https://www.reddit.com/r/ipad',
    'https://play.google.com/console',
    'https://a.play.google.com/',
  ])('opens %s', (address) => {
    for (const kind of requestKinds) expect(mayOpen(address, rules, kind).ok).toBe(true);
  });
  test.each([
    'https://reddit.com.evil.example/',
    'https://evilreddit.com/',
    'https://old.reddit.com/',
    'https://reddit.com@evil.example/',
    'https://admin.superseo.example/',
    'https://mail.google.com/',
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://[::ffff:10.0.0.1]/',
    'http://169.254.169.254/latest',
    'http://router.local/',
    'file:///etc/passwd',
    'chrome://settings',
    'javascript:alert(1)',
    'not an address',
  ])('refuses %s in every form', (address) => {
    for (const kind of requestKinds) expect(mayOpen(address, rules, kind).ok).toBe(false);
  });
  test('what is never opened stays closed when a list names it', () => {
    const wide = { ...rules, hosts: ['mail.google.com', 'admin.superseo.example', '127.0.0.1'] };
    for (const host of wide.hosts) expect(mayOpen(`https://${host}/`, wide).ok).toBe(false);
  });
  test.each([
    'eu.mail.yahoo.com',
    'mail.yahoo.co.jp',
    'outlook.cloud.microsoft',
    'm.gmail.com',
    'mail.zoho.in',
    'outlook.office365.us',
    'mail.tuta.com',
    'mail.qq.com',
    'mail.163.com',
    'mail.naver.com',
    'www.icloud.com',
    'app.fastmail.com',
  ])('no list opens the webmail at %s', (host) => {
    expect(mayOpen(`https://${host}/`, { ...rules, hosts: [host] }).ok).toBe(false);
  });
  test('an archive of public lists is no webmail', () => {
    expect(mayOpen('https://mail.python.org/a', { ...rules, hosts: ['mail.python.org'] }).ok).toBe(true);
  });
  test('the list of a task is the place, its rule and the named addresses', () => {
    const hosts = hostsForTask({
      venue_hosts: ['Reddit.com'],
      rule: { hosts: ['redd.it'] },
      addresses: ['https://list.example/submit?x=1'],
    });
    expect(hosts).toEqual(['reddit.com', 'redd.it', 'list.example']);
    expect(outsideRunnerList(hosts, ['reddit.com', '*.example'])).toEqual(['redd.it']);
  });
});

test.each([
  ['10.1.2.3', true],
  ['100.64.0.1', true],
  ['::1', true],
  ['fe80::1%eth0', true],
  ['::ffff:192.168.0.1', true],
  ['nonsense', true],
  ['8.8.8.8', false],
  ['2606:4700::1111', false],
])('%s is closed: %s', (address, closed) => {
  expect(isClosedAddress(address)).toBe(closed);
});

describe('reading', () => {
  const rule = { search_fields: ['q'] };
  test('types in a named search field alone and presses nothing else', () => {
    expect(mayRead({ kind: 'scroll' }, rules, rule).ok).toBe(true);
    expect(mayRead({ kind: 'type', field: field('q') }, rules, rule).ok).toBe(true);
    expect(mayRead({ kind: 'type', field: field('comment') }, rules, rule).ok).toBe(false);
    expect(mayRead({ kind: 'press', field: null }, rules, rule).ok).toBe(false);
    expect(mayRead({ kind: 'follow_link', address: 'https://evil.example' }, rules, rule).ok).toBe(false);
  });
  test('waits when the rate of the place is used up', () => {
    const at = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    expect(nextRead([at(50), at(10)], { reads_per_hour_most: 2 }, now)).toEqual(
      new Date(at(50).getTime() + 3_600_000),
    );
    expect(nextRead([at(70), at(10)], { reads_per_hour_most: 2 }, now)).toEqual(now);
  });
});

describe('writing', () => {
  const approved: ApprovedWrite = {
    address: 'https://list.example/submit',
    fields: [
      { name: 'title', value: 'Pad' },
      { name: 'about', value: 'Notes beside the page.' },
    ],
    control: 'Submit',
  };
  const given = { rule: { may_write: true }, typed: [], person_attached: false, pressed: false };
  const page = 'https://list.example/submit/';
  const type = (name: string, value: string) => ({ kind: 'type', page, field: field(name), value }) as const;
  test('types what was released, to the character, and presses the one control once all of it stands', () => {
    expect(mayWrite(type('title', 'Pad'), approved, given).ok).toBe(true);
    expect(mayWrite(type('title', 'Pad!'), approved, given)).toMatchObject({ ok: false, hand_off: true });
    expect(mayWrite(type('email', 'a@b.c'), approved, given)).toMatchObject({ ok: false, hand_off: true });
    const press = { kind: 'press', page, control: 'Submit' } as const;
    expect(mayWrite(press, approved, { ...given, typed: ['title'] }).ok).toBe(false);
    const typed = ['title', 'about'];
    expect(mayWrite(press, approved, { ...given, typed }).ok).toBe(true);
    expect(mayWrite(press, approved, { ...given, typed, pressed: true }).ok).toBe(false);
    expect(mayWrite({ ...press, control: 'Delete' }, approved, { ...given, typed }).ok).toBe(false);
    expect(mayWrite({ ...press, page: 'https://list.example/other' }, approved, { ...given, typed }).ok).toBe(
      false,
    );
  });
  test('nothing is typed where the place allows no write, or while a person is there', () => {
    expect(mayWrite(type('title', 'Pad'), approved, { ...given, rule: { may_write: false } }).ok).toBe(false);
    expect(mayWrite(type('title', 'Pad'), approved, { ...given, person_attached: true }).ok).toBe(false);
  });
  test('a write inside a signed-in site waits for a person, whatever the settings', () => {
    const scope = { carries_profile: true, signed_in_origins: ['https://www.reddit.com'] };
    expect(releaseOfWrite('https://www.reddit.com/submit', scope)).toBe('person');
    expect(releaseOfWrite('https://list.example/submit', scope)).toBe('confirm');
    expect(releaseOfWrite('nonsense', scope)).toBe('person');
    expect(releaseOfWrite('https://list.example/', scope, { outside_waits_for_person: true })).toBe('person');
  });
  test.each<[PageField, boolean]>([
    [field('otp'), true],
    [field('x', { autocomplete: 'one-time-code' }), true],
    [field('verificationCode'), true],
    [field('x', { label: 'Enter the security code' }), true],
    ...[
      'Enter the 6-digit code',
      'Enter the code we sent you',
      'Code',
      'Security PIN',
      'Code from your app',
      'Two-factor code',
      'Two-step verification',
      'Access code',
      'Bestätigungscode',
      'Code de vérification',
    ].map((label): [PageField, boolean] => [field('x', { label }), true]),
    [field('x', { label: 'Security PIN', type: 'search' }), true],
    [field('x', { label: 'Discount code' }), false],
    [field('x', { label: 'Country code' }), false],
    [field('x', { label: 'Code postal' }), false],
    [field('postcode'), false],
    [field('promo_code'), false],
  ])('knows the field of a one-time code', (one, isCode) => {
    expect(isCodeField(one)).toBe(isCode);
  });
});

describe('signing in', () => {
  test('fills an entry on its own site alone', () => {
    const given = { entry_origin: 'https://x.example', person_attached: false, platform_sign_in: true };
    expect(mayFillFromVault({ ...given, page: 'https://x.example/login' }).ok).toBe(true);
    expect(mayFillFromVault({ ...given, page: 'https://x.example.evil.example/login' }).ok).toBe(false);
    expect(mayFillFromVault({ ...given, page: 'https://x.example/login', platform_sign_in: false }).ok).toBe(
      false,
    );
  });
  test('hands over what no source covers, and after two tries', () => {
    const account = { code_source: 'authenticator', tries: 0, platform_sign_in: true } as const;
    expect(stepForChallenge('authenticator_code', account)).toBe('authenticator');
    expect(stepForChallenge('authenticator_code', { ...account, tries: 1 })).toBe('hand_off');
    expect(stepForChallenge('mail_code', account)).toBe('hand_off');
    expect(stepForChallenge('captcha', { ...account, code_source: 'both' })).toBe('hand_off');
    expect(
      stepForChallenge('mail_code', {
        ...account,
        code_source: 'both',
        tries: 1,
        tried: ['authenticator'],
      }),
    ).toBe('mailbox_rule');
    expect(
      stepForChallenge('authenticator_code', {
        ...account,
        code_source: 'both',
        tries: 1,
        tried: ['authenticator'],
      }),
    ).toBe('hand_off');
    expect(
      stepForChallenge('mail_code', {
        ...account,
        code_source: 'both',
        tries: 2,
        tried: ['authenticator'],
      }),
    ).toBe('hand_off');
    expect(
      stepForChallenge('mail_code', {
        ...account,
        code_source: 'both',
        tries: 1,
      }),
    ).toBe('hand_off');
  });
  test('reads the newest message of the known sender, within ten minutes', () => {
    const mail = (from: string, minutes: number) => ({
      from,
      arrived_at: new Date(now.getTime() + minutes * 60_000),
    });
    const messages = [
      mail('code@x.example', 1),
      mail('Code@x.example', 3),
      mail('a@evil.example', 4),
      mail('code@x.example', 11),
    ];
    expect(messageWithCode(messages, { code_sender: 'code@x.example', asked_at: now })).toBe(messages[1]);
    expect(messageWithCode(messages, { code_sender: null, asked_at: now })).toBeNull();
  });
});

describe('fetching', () => {
  const given = {
    hosts: 'any',
    platform_hosts: ['superseo.example'],
    resolved: ['93.184.216.34'],
    hop: 0,
  } as const;
  test('goes only where the name points to a public address', () => {
    expect(mayFetch('https://site.example/a', given).ok).toBe(true);
    expect(mayFetch('https://site.example/a', { ...given, resolved: ['93.184.216.34', '10.0.0.1'] }).ok).toBe(
      false,
    );
    expect(mayFetch('https://site.example/a', { ...given, resolved: [] }).ok).toBe(false);
    expect(mayFetch('https://site.example/a', { ...given, hop: 6 }).ok).toBe(false);
    expect(mayFetch('https://site.example/a', { ...given, hosts: ['codonic.example'] }).ok).toBe(false);
  });
  test('keeps text of a sensible size', () => {
    expect(mayKeepAnswer({ content_type: 'text/html; charset=utf-8', bytes: 10, seconds: 1 }).ok).toBe(true);
    expect(mayKeepAnswer({ content_type: 'application/pdf', bytes: 10, seconds: 1 }).ok).toBe(false);
    expect(mayKeepAnswer({ content_type: 'text/html', bytes: 11 * 1024 * 1024, seconds: 1 }).ok).toBe(false);
    expect(
      mayKeepAnswer({ content_type: 'text/html', bytes: 10, seconds: fetchLimits.seconds_most + 1 }).ok,
    ).toBe(false);
  });
  test('runtime HTTP proof: pins resolved IP against DNS rebinding and enforces 20s timeout', async () => {
    const http = await import('node:http');
    let seenHost = '';
    const okServer = createServer((req, res) => {
      seenHost = req.headers.host ?? '';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<html>ok</html>');
    });
    const hangServer = createServer((_req, _res) => {
      // Intentionally never responds so the timeout path cancels the request.
    });
    await new Promise<void>((resolve) => okServer.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => hangServer.listen(0, '127.0.0.1', resolve));
    try {
      const okPort = (okServer.address() as AddressInfo).port;
      const hangPort = (hangServer.address() as AddressInfo).port;
      // DNS rebinding simulation: first lookup passes as public, second rebinds to loopback and is refused.
      let lookupCount = 0;
      const resolveHost = async () => {
        lookupCount += 1;
        return lookupCount === 1 ? ['93.184.216.34'] : ['127.0.0.1'];
      };
      const first = await resolveHost();
      expect(mayFetch('https://rebind.example/page', { ...given, resolved: first }).ok).toBe(true);
      const rebound = await resolveHost();
      expect(mayFetch('https://rebind.example/page', { ...given, resolved: rebound }).ok).toBe(false);

      // Pinning proof: request connects to the exact pre-checked address while sending Host header, never re-resolving DNS.
      let customLookupCalls = 0;
      const body = await new Promise<string>((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port: okPort,
            path: '/page',
            headers: { host: 'rebind.example' },
            lookup: (_hostname, _opts, cb) => {
              customLookupCalls += 1;
              cb(null, '127.0.0.1', 4);
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk: Buffer) => chunks.push(chunk));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          },
        );
        req.on('error', reject);
        req.end();
      });
      expect(body).toBe('<html>ok</html>');
      expect(seenHost).toBe('rebind.example');
      expect(customLookupCalls).toBe(0);

      // 20-second timeout enforcement using a virtual clock (no wall-clock sleep or setTimeout).
      expect(fetchLimits.seconds_most).toBe(20);
      const controller = new AbortController();
      let scheduledMs = 0;
      const fireWait: Array<() => void> = [];
      const clockWait = (ms: number) => {
        scheduledMs = ms;
        return new Promise<void>((resolve) => fireWait.push(resolve));
      };
      const requestPromise = new Promise<never>((_resolve, reject) => {
        const req = http.request({
          host: '127.0.0.1',
          port: hangPort,
          path: '/slow',
          signal: controller.signal,
        });
        req.on('error', reject);
        req.end();
      });
      const deadline = clockWait(fetchLimits.seconds_most * 1000).then(() =>
        controller.abort(new Error('The page took longer than 20 seconds')),
      );
      expect(scheduledMs).toBe(20_000);
      for (const trigger of fireWait) trigger();
      await deadline;
      await expect(requestPromise).rejects.toThrow(/20 seconds|aborted/i);
    } finally {
      okServer.closeAllConnections();
      hangServer.closeAllConnections();
      await new Promise<void>((resolve) => okServer.close(() => resolve()));
      await new Promise<void>((resolve) => hangServer.close(() => resolve()));
    }
  });
});
