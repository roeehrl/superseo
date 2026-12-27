/** A session from its open to its close: the profile and its write-back, signing in, the film, the limits. */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { sealTo } from '@superseo/api/secrets/broker';
import { sealBox } from '@superseo/browser-protocol';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Answer, type Asked, createSite, type Site } from './site.ts';
import { createSessionWorld, ids, newKeys, profileOf, type SessionWorld, until, volumeDir } from './world.ts';

const password = 'Tr0ub4dor&3-long';
const seed = 'JBSWY3DPEHPK3PXP';
const origin = 'https://forum.example';
let site: Site;
const worlds: SessionWorld[] = [];
/** What the site asks for behind the password, and how it behaves. */
let second: 'nothing' | 'authenticator' | 'mail' | 'sms' = 'nothing';
let codeIsRefused = 0;
/** The site says no without a new page: what was typed stands on in its field, and the page is red for so long. */
let codeStays = false;
const codes: string[] = [];

const isIn = ({ cookie }: Asked) => /sid=in/.test(cookie);
const signIn =
  '<title>Log in</title><h1>Log in</h1><form action="/login" method="post"><label>E-mail <input name="email" type="email" value="maya@codonic.example"></label><label>Password <input name="password" type="password"></label><button>Log in</button></form>';
const stays = `<style>body{margin:0;min-height:100vh}body:has(input:not(:placeholder-shown)){background:#f00}</style>
<script>addEventListener('submit',(event)=>{event.preventDefault();fetch('/said',{method:'POST',body:document.querySelector('input').value})})</script>`;
const asksCode = () => {
  const from = {
    authenticator: 'Enter the code from your authenticator app',
    mail: 'We sent a code to your e-mail',
    sms: 'We sent a text message to your phone',
    nothing: '',
  }[second];
  return `<title>One more step</title><h1>Verification</h1><p>${from}</p><form action="/code" method="post"><label>Verification code <input name="code" autocomplete="one-time-code" placeholder=" "></label><button>Verify</button></form>${codeStays ? stays : ''}`;
};

beforeAll(async () => {
  site = await createSite((asked): Answer | string | null => {
    const { path, method, body } = asked;
    if (path === '/' || path === '/home') {
      if (isIn(asked)) {
        const visits = Number(/visits=(\d+)/.exec(asked.cookie)?.[1] ?? 0) + 1;
        return {
          headers: { 'set-cookie': [`visits=${visits}; Path=/; Max-Age=8640000`] },
          body: `<h1>Welcome back</h1><p>Visit ${visits}</p><a href="/logout">Log out</a><script>localStorage.v=(+localStorage.v||0)+1;document.write('<p>Kept '+localStorage.v+'</p>')</script>`,
        };
      }
      return '<h1>The forum</h1><p>Read along.</p><a href="/login">Log in</a>';
    }
    if (path === '/login' && method === 'GET') return signIn;
    if (path === '/login') {
      if (new URLSearchParams(body).get('password') !== password) return signIn;
      if (second === 'nothing') {
        return {
          status: 303,
          headers: {
            location: '/home',
            'set-cookie': [
              'sid=in; Path=/; HttpOnly; Secure',
              'long=1; Path=/; HttpOnly; Secure; Max-Age=8640000',
            ],
          },
        };
      }
      return asksCode();
    }
    if (path === '/code') {
      codes.push(new URLSearchParams(body).get('code') ?? '');
      if (codeIsRefused > 0) {
        codeIsRefused -= 1;
        return asksCode();
      }
      return {
        status: 303,
        headers: { location: '/home', 'set-cookie': ['sid=in; Path=/; HttpOnly; Secure'] },
      };
    }
    return null;
  });
});
afterEach(async () => {
  for (const world of worlds.splice(0)) await world.end();
  second = 'nothing';
  codeIsRefused = 0;
  codeStays = false;
  codes.length = 0;
});
afterAll(() => site.close());

const make = async (
  ...args: Parameters<typeof createSessionWorld> extends [Site, ...infer Rest] ? Rest : never
) => {
  const world = await createSessionWorld(site, ...args);
  worlds.push(world);
  return world;
};
const passwordId = '30000000-0000-4000-8000-000000000001';
const seedId = '30000000-0000-4000-8000-000000000002';
async function vaultOf(keys: ReturnType<typeof newKeys>) {
  const box = async (kind: 'password' | 'totp_seed', value: string) =>
    Buffer.from(
      await sealTo(keys.sealing.public_key, value, {
        org_id: ids.org,
        account_id: ids.account,
        kind,
        origin,
      }),
    ).toString('base64');
  return [
    { id: passwordId, kind: 'password' as const, origin, sealed: await box('password', password) },
    { id: seedId, kind: 'totp_seed' as const, origin, sealed: await box('totp_seed', seed) },
  ];
}
/** An account whose profile knows nothing of the site yet, and whose password is in the vault. */
async function signingIn(code_source: 'none' | 'both' = 'none', volume?: string) {
  const keys = newKeys();
  const world = await make({
    keys,
    ...(volume === undefined ? {} : { volume }),
    open: {
      kind: 'signed_in',
      profile: profileOf(keys, { exists: false, revision: 0 }),
      sign_in: { by_platform: true, code_source, vault: await vaultOf(keys) },
    },
  });
  return { world, keys };
}
/** Everything that left the broker in words: the reports, the log, and what is in its files. */
const everything = ({ platform, logged }: SessionWorld) => JSON.stringify(platform.told) + logged.join('\n');

describe('signing in by the rule', () => {
  it('types the password from the vault, and no word of it is anywhere', async () => {
    const { world } = await signingIn();
    await world.isUp();
    await until(() => world.platform.of('signed_in').length > 0);
    expect(world.platform.of('secret_use')).toEqual([
      { session_id: ids.session, vault_entry_id: passwordId, origin },
    ]);
    expect(site.askedFor('/login').at(-1)?.body).toContain(encodeURIComponent(password));
    const page = await world.read({ kind: 'look' });
    expect(page.tree).toContain('Welcome back');
    expect(world.platform.log().find(({ what }) => what === 'vault_fill')).toMatchObject({
      by: 'broker',
      outcome: 'done',
      element: null,
    });
    const gaps = world.platform.of('gap').filter(({ why }) => why === 'vault_fill');
    expect(gaps.map(({ until }) => until === null)).toEqual([true, false]);
    expect(everything(world)).not.toContain(password);
    expect(everything(world)).not.toContain(encodeURIComponent(password));
  });

  it('asks a person when the switch is off, and when the platform says no', async () => {
    const keys = newKeys();
    const open = { kind: 'signed_in' as const, profile: profileOf(keys, { exists: false, revision: 0 }) };
    const off = await make({
      keys,
      open: { ...open, sign_in: { by_platform: false, code_source: 'none', vault: await vaultOf(keys) } },
    });
    await until(() => off.platform.of('hand_off').length > 0);
    expect(off.platform.of('hand_off')[0]).toMatchObject({ reason: 'sign_in', origin });
    expect(off.platform.of('secret_use')).toEqual([]);
    expect(off.platform.of('session_running')).toEqual([]);

    const { world } = await signingIn();
    world.platform.answers.secret_use = () => ({ may: false, why: 'The switch' });
    await until(() => world.platform.of('hand_off').length > 0);
    expect(world.platform.of('hand_off')[0]).toMatchObject({ reason: 'sign_in' });
  });

  it('gives the password of one site to no other, and none to a page that is not encrypted', async () => {
    const keys = newKeys();
    const [entry] = await vaultOf(keys);
    const profile = profileOf(keys, { exists: false, revision: 0 });
    const before = site.askedFor('/login').filter(({ method }) => method === 'POST').length;
    const elsewhere = await make({
      keys,
      open: {
        kind: 'signed_in',
        allow_list: ['forum.example', 'other.example'],
        start_at: 'https://other.example/login',
        profile,
        sign_in: { by_platform: true, code_source: 'none', vault: [entry as never] },
      },
    });
    await until(() => elsewhere.platform.of('hand_off').length > 0);
    expect(elsewhere.platform.of('secret_use')).toEqual([]);
    const plain = await make({
      keys,
      open: {
        kind: 'signed_in',
        start_at: 'http://forum.example/login',
        profile,
        sign_in: { by_platform: true, code_source: 'none', vault: [entry as never] },
      },
    });
    await until(() => plain.platform.of('hand_off').length > 0);
    expect(plain.platform.of('secret_use')).toEqual([]);
    expect(site.askedFor('/login').filter(({ method }) => method === 'POST')).toHaveLength(before);
  });

  it('types a password once: one that the site refuses is a person’s', async () => {
    const keys = newKeys();
    const [entry] = await vaultOf(keys);
    const other = Buffer.from(
      await sealTo(keys.sealing.public_key, 'not the password', {
        org_id: ids.org,
        account_id: ids.account,
        kind: 'password',
        origin,
      }),
    ).toString('base64');
    const before = site.askedFor('/login').filter(({ method }) => method === 'POST').length;
    const world = await make({
      keys,
      open: {
        kind: 'signed_in',
        profile: profileOf(keys, { exists: false, revision: 0 }),
        sign_in: { by_platform: true, code_source: 'none', vault: [{ ...entry, sealed: other } as never] },
      },
    });
    await until(() => world.platform.of('hand_off').length > 0);
    expect(site.askedFor('/login').filter(({ method }) => method === 'POST')).toHaveLength(before + 1);
  });
});

const looks = { frames_per_second: 5, width_most: 800, quality: 60 };
/** Whether a picture is red, as the page is while a code stands in it. The point is one with no text. */
function isRed(base64: string): boolean {
  const args = ['-loglevel', 'error', '-i', 'pipe:0', '-vf', 'crop=8:8:iw-40:ih-40,scale=1:1'];
  const [red = 0, green = 0] = execFileSync(
    'ffmpeg',
    [...args, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { input: Buffer.from(base64, 'base64') },
  );
  return red > 200 && green < 80;
}

describe('a one-time code', () => {
  it('that the site did not take is in no picture afterwards', async () => {
    second = 'authenticator';
    codeStays = true;
    const { world } = await signingIn('both');
    let tries = 0;
    world.platform.answers.code_source = () => {
      tries += 1;
      return tries === 1
        ? { from: 'authenticator', vault_entry_id: seedId }
        : { from: 'nobody', reason: 'code_refused' };
    };
    const { session } = world;
    await until(() => world.platform.of('gap').length > 0);
    session.liveStart({ ...looks, session_id: ids.session, live_id: ids.recording });
    await until(() => world.platform.of('hand_off').length > 0, 'hand_off', 40_000);
    expect(site.askedFor('/said').at(-1)?.body).toMatch(/^\d{6}$/);
    const { base64 } = await session.frame({ session_id: ids.session, bytes_most: 500_000 });
    expect(isRed(base64)).toBe(false);
    await until(() => world.platform.of('live_frame').length > 0);
    expect(world.platform.of('live_frame').filter((one) => isRed(one.base64))).toEqual([]);
  }, 60_000);

  it('that a person left in its field is in no picture and no tree after the hand-back', async () => {
    second = 'sms';
    codeStays = true;
    const { world } = await signingIn('both');
    const { session } = world;
    world.platform.answers.code_source = () => ({ from: 'nobody', reason: 'sms_code' });
    await until(() => world.platform.of('hand_off').length > 0);
    await session.changeHands('person');
    session.liveStart({ ...looks, session_id: ids.session, live_id: ids.recording });
    const key = [true, false].map((is_down) => ({ kind: 'key' as const, is_down, key: 'Tab', held: [] }));
    await session.input({ session_id: ids.session, events: [...key, { kind: 'text', text: '733519' }] });
    const frames = () => world.platform.of('live_frame');
    await until(() => frames().some((one) => isRed(one.base64)), 'The person sees what they typed');
    // From here on nobody but the person may have seen it.
    await session.changeHands('agent');
    const from = frames().length;
    const asked = { session_id: ids.session, bytes_most: 500_000 };
    await until(async () => (await session.frame(asked).catch(() => null)) !== null, 'No picture');
    expect(isRed((await session.frame(asked)).base64)).toBe(false);
    const seen = await world.read({ kind: 'look' });
    expect(seen.wall).toBe('code');
    expect(JSON.stringify(seen)).not.toContain('733519');
    await until(() => frames().length > from);
    expect(
      frames()
        .slice(from)
        .filter((one) => isRed(one.base64)),
    ).toEqual([]);
  }, 60_000);

  it('from a mail is typed into no page of another site', async () => {
    second = 'mail';
    const { world, keys } = await signingIn('both');
    const what = { purpose: 'mailed_code', id: ids.session } as const;
    world.platform.answers.code_source = () => ({
      from: 'mailbox',
      origin: 'https://other.example',
      sealed_code: sealBox(keys.sealing.public_key, Buffer.from('802461'), what),
    });
    await until(() => world.platform.of('hand_off').length > 0);
    expect(world.platform.of('hand_off')[0]).toMatchObject({ reason: 'code_without_source' });
    expect(codes).toEqual([]);
  });

  it('is computed from the vault, typed, and told without the code', async () => {
    second = 'authenticator';
    const { world } = await signingIn('both');
    world.platform.answers.code_source = () => ({ from: 'authenticator', vault_entry_id: seedId });
    await world.isUp();
    expect(world.platform.of('code_source')[0]).toMatchObject({
      asks_for: 'authenticator_code',
      tries: 0,
      origin,
    });
    expect(world.platform.of('code_entered')).toMatchObject([{ source: 'authenticator', origin }]);
    // The platform is asked before the secret is opened, and notes its use.
    expect(world.platform.of('secret_use').map(({ vault_entry_id }) => vault_entry_id)).toEqual([
      passwordId,
      seedId,
    ]);
    expect(codes).toHaveLength(1);
    expect(codes[0]).toMatch(/^\d{6}$/);
    expect(everything(world)).not.toContain(codes[0]);
    expect(everything(world)).not.toContain(seed);
    expect(world.platform.log().map(({ what }) => what)).toContain('code_from_authenticator');
  });

  it('that was refused is tried once more with the next one', async () => {
    second = 'authenticator';
    codeIsRefused = 1;
    const { world } = await signingIn('both');
    world.platform.answers.code_source = () => ({ from: 'authenticator', vault_entry_id: seedId });
    await until(() => world.platform.of('code_source').length === 2);
    expect(world.platform.of('code_source')[1]).toMatchObject({ tries: 1 });
    await until(() => world.clock.waiting > 1);
    expect(codes).toHaveLength(1);
    await world.clock.advance(30_000);
    await world.isUp();
    expect(new Set(codes).size).toBe(2);
  });

  it('comes from the mailbox when the mail is there', async () => {
    second = 'mail';
    const { world, keys } = await signingIn('both');
    let asked = 0;
    world.platform.answers.code_source = () => {
      asked += 1;
      if (asked === 1) return { from: 'wait', again_at: '2027-01-12T09:00:10.000Z' };
      const what = { purpose: 'mailed_code', id: ids.session } as const;
      return {
        from: 'mailbox',
        origin,
        sealed_code: sealBox(keys.sealing.public_key, Buffer.from('802461'), what),
      };
    };
    await until(() => asked === 1);
    await until(async () => {
      await world.clock.advance(1_000);
      return world.platform.of('session_running').length > 0;
    });
    const [first, next] = world.platform.of('code_source');
    expect(next?.asked_at).toBe(first?.asked_at);
    expect(codes).toEqual(['802461']);
    expect(world.platform.of('code_entered')).toMatchObject([{ source: 'mailbox_rule' }]);
    expect(everything(world)).not.toContain('802461');
  });

  it('with no source is a hand-off, and nothing types until it is handed back', async () => {
    second = 'sms';
    const { world } = await signingIn('both');
    world.platform.answers.code_source = () => ({ from: 'nobody', reason: 'sms_code' });
    await until(() => world.platform.of('hand_off').length > 0);
    expect(world.platform.of('hand_off')[0]).toMatchObject({ reason: 'sms_code', origin });
    expect(world.platform.of('code_source')[0]).toMatchObject({ asks_for: 'sms_code' });
    const session_id = ids.session;
    const text = [{ kind: 'text', text: '733519' }] as const;
    await expect(world.session.input({ session_id, events: [...text] })).rejects.toMatchObject({
      fault: { code: 'state' },
    });
    await world.session.changeHands('person');
    const press = (key: string) =>
      [true, false].map((is_down) => ({ kind: 'key' as const, is_down, key, held: [] }));
    await world.session.input({ session_id, events: [...press('Tab'), ...text, ...press('Enter')] });
    await until(() => codes.includes('733519'));
    await world.session.changeHands('agent');
    await world.isUp();
    expect((await world.read({ kind: 'look' })).tree).toContain('Welcome back');
    expect(everything(world)).not.toContain('733519');
    await world.session.close();
    expect(world.platform.of('profile_save')).toMatchObject([{ signed_in_here: true }]);
  });
});

describe('from open to close', () => {
  it('writes the profile back, and the next session starts signed in', async () => {
    const volume = await volumeDir();
    try {
      const { world, keys } = await signingIn('none', volume);
      world.platform.answers.profile_save = () => ({ may: true, revision: 1 });
      await world.isUp();
      await world.read({ kind: 'look' });
      expect(world.cookies.at(-1)).toBe(true);
      await world.session.close();
      expect(world.isOver).toBe(true);
      expect(world.platform.of('closed')).toMatchObject([
        { profile_lost: false, recording: { recording_id: ids.recording } },
      ]);
      // The order that the platform waits for.
      const order = world.platform.told
        .map(({ name }) => name)
        .filter((name) => /profile_save|upload|closed/.test(name));
      expect(order).toEqual(['profile_save', 'recording_upload', 'closed']);
      // Nothing is left in memory, and on the volume it is sealed.
      expect(readdirSync(world.work)).toEqual([]);
      const file = join(volume, ids.org, `${ids.profile}.profile`);
      const sealed = readFileSync(file);
      expect(sealed.subarray(0, 7).toString()).toBe('SSPROF1');
      expect(sealed.includes('forum.example')).toBe(false);

      const next = await make({
        keys,
        volume,
        open: { kind: 'signed_in', profile: profileOf(keys, { revision: 1 }) },
      });
      await next.isUp();
      const page = await next.read({ kind: 'look' });
      // The cookie of the browser's session, the one with a date, and what the page keeps by itself.
      expect(page.tree).toMatch(/Visit 2/);
      expect(page.tree).toMatch(/Kept 2/);
      expect(next.platform.of('hand_off')).toEqual([]);
      expect(next.platform.of('signed_in').at(-1)?.sign_in_ends_at).toMatch(/^20/);
      await next.session.close();

      // One byte changed, and it does not open.
      const broken = readFileSync(file);
      broken[broken.length - 40] = (broken[broken.length - 40] ?? 0) ^ 1;
      writeFileSync(file, broken);
      const third = await make({
        keys,
        volume,
        open: { kind: 'signed_in', profile: profileOf(keys, { revision: 2 }) },
      });
      await until(() => third.platform.of('session_failed').length > 0);
      expect(third.platform.of('session_failed')).toMatchObject([
        { reason: 'profile_not_opened', cookies_changed: false },
      ]);
      await until(() => third.isOver);
    } finally {
      await rm(volume, { recursive: true, force: true });
    }
  });

  it('keeps the old profile when another session has written it, and says what is lost', async () => {
    const { world } = await signingIn();
    world.platform.answers.profile_save = () => ({ may: false, why: 'Another session has written it' });
    await world.isUp();
    await world.session.close();
    expect(world.platform.of('closed')).toMatchObject([{ profile_lost: true }]);
    expect(existsSync(join(world.volume, ids.org))).toBe(false);
  });

  it('gives a film whose time is that of the clock, with nothing in it of a person’s work', async () => {
    const world = await make();
    await world.isUp();
    await world.read({ kind: 'look' });
    await world.clock.advance(4_000);
    await world.session.changeHands('person');
    await world.clock.advance(20_000);
    await world.session.changeHands('agent');
    await world.clock.advance(3_000);
    await world.read({ kind: 'open', address: `${origin}/login` });
    await world.session.close();
    const [closed] = world.platform.of('closed');
    expect(closed?.recording).toMatchObject({ content_type: 'video/webm' });
    expect(closed?.recording?.duration_ms).toBeGreaterThanOrEqual(27_000);
    const film = [...world.files.values()][0] as Buffer;
    expect(film.length).toBe(closed?.recording?.size_bytes);
    const path = join(world.work, 'film.webm');
    writeFileSync(path, film);
    const probe = (...args: string[]) => execFileSync('ffprobe', ['-v', 'error', ...args, path]).toString();
    expect(Number(probe('-show_entries', 'format=duration', '-of', 'csv=p=0'))).toBeGreaterThan(24);
    /** How light the picture is at a moment of the film. */
    const light = (at: number) => {
      const raw = execFileSync('ffmpeg', [
        '-v',
        'error',
        '-i',
        path,
        '-vf',
        `fps=4,trim=start=${at},scale=1:1`,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'gray',
        '-',
      ]);
      return raw[0] ?? 0;
    };
    expect(light(2)).toBeGreaterThan(200);
    expect(light(14)).toBeLessThan(60);
  });

  it('answers a visit that keeps a sign-in alive by what the site shows', async () => {
    const keys = newKeys();
    const world = await make({
      keys,
      open: { kind: 'keep_alive', profile: profileOf(keys, { exists: false, revision: 0 }) },
    });
    await until(() => world.platform.of('session_failed').length > 0);
    expect(world.platform.of('session_failed')).toMatchObject([{ reason: 'signed_out' }]);
  });

  it('leaves the sign-in to the person it is for', async () => {
    const keys = newKeys();
    const world = await make({
      keys,
      open: {
        kind: 'sign_in',
        start_at: `${origin}/login`,
        profile: profileOf(keys, { exists: false, revision: 0 }),
      },
    });
    await until(() => world.platform.of('hand_off').length > 0);
    expect(world.platform.of('session_running')).toHaveLength(1);
    expect(world.platform.of('hand_off')).toMatchObject([{ reason: 'sign_in', origin }]);
  });
});

describe('the limits of a session', () => {
  it('ends after its working time, which stands still while a person is asked', async () => {
    const world = await make({
      open: { limits: { actions_most: 60, working_ms: 60_000, no_progress_ms: 600_000 } },
    });
    await world.isUp();
    await world.clock.advance(30_000);
    await world.session.changeHands('person');
    await world.clock.advance(600_000);
    await world.session.changeHands('agent');
    await world.clock.advance(20_000);
    expect(world.platform.of('ending')).toEqual([]);
    await world.clock.advance(20_000);
    expect(world.platform.of('ending')).toMatchObject([{ why: 'deadline' }]);
  });

  it('ends without progress, and after its steps are used', async () => {
    const world = await make({
      open: { limits: { actions_most: 2, working_ms: 900_000, no_progress_ms: 180_000 } },
    });
    await world.isUp();
    await world.clock.advance(170_000);
    await world.read({ kind: 'open', address: `${origin}/login` });
    await world.clock.advance(100_000);
    expect(world.platform.of('ending')).toEqual([]);
    await world.read({ kind: 'look' });
    await world.clock.advance(100_000);
    expect(world.platform.of('ending')).toMatchObject([{ why: 'no_progress' }]);
    await expect(world.read({ kind: 'look' })).rejects.toMatchObject({ fault: { code: 'limit' } });
  });

  it('says that it crashed when the browser is gone, with whether the sign-in was changed', async () => {
    const { world } = await signingIn();
    await world.isUp();
    await world.read({ kind: 'look' });
    execFileSync('pkill', ['-9', '-f', world.work]);
    await until(() => world.platform.of('session_failed').length > 0);
    expect(world.platform.of('session_failed')).toMatchObject([{ reason: 'crashed', cookies_changed: true }]);
    await until(() => world.isOver);
    expect(world.platform.of('profile_save')).toEqual([]);
    expect(readdirSync(world.work)).toEqual([]);
  });
});

describe('the live view', () => {
  it('sends the picture that stands, the next one when it changed, and stops when nobody looks', async () => {
    const world = await make();
    await world.isUp();
    await world.read({ kind: 'look' });
    const live = {
      live_id: '20000000-0000-4000-8000-000000000009',
      session_id: ids.session,
      frames_per_second: 5,
      width_most: 1280,
      quality: 60,
    };
    world.session.liveStart(live);
    const frames = () => world.platform.of('live_frame');
    await until(() => frames().length > 0);
    expect(frames()[0]).toMatchObject({ n: 1, url: `${origin}/`, content_type: 'image/jpeg' });
    await world.read({ kind: 'open', address: `${origin}/login` });
    await until(() => frames().at(-1)?.url === `${origin}/login`);
    world.platform.answers.live_frame = () => ({ goes_on: false });
    await world.read({ kind: 'open', address: `${origin}/` });
    await until(() => frames().at(-1)?.url === `${origin}/`);
    const count = frames().length;
    await world.read({ kind: 'open', address: `${origin}/login` });
    expect(frames().length).toBeLessThanOrEqual(count + 1);
  });
});
