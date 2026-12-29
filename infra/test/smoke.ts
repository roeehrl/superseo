/**
 * The part of the smoke test that looks from inside the stack (chapter 26 section 14). smoke.sh starts it in a container
 * of the worker, with the worker's own settings and secrets, and says what each line means. It sends nothing outward.
 *
 * On standard input: the API token of the smoke identity, or nothing.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { text } from 'node:stream/consumers';
import { systemClock } from '../../packages/api-contract/src/primitives/clock.ts';
import { createR2Store, parseR2Key } from '../../services/api/src/files/r2.ts';
import { databaseUrl, withClient } from '../../services/db/src/connection.ts';
import { createDatabase } from '../../services/db/src/database.ts';
import { organizationIds } from '../../services/worker/src/context.ts';

/** Something to know, and no reason to go back to the release before. */
class Warning extends Error {}

const release = process.env.RELEASE ?? '';
const nobody = '00000000-0000-0000-0000-000000000000';
const env = (name: string): string => process.env[name] ?? '';
const secret = (name: string): string => readFileSync(env(name), 'utf8').trim();
const now = (): number => systemClock.now().getTime();

/** Asks again until it has an answer. Null and undefined mean: not yet. */
async function until<Value>(ms: number, ask: () => Promise<Value | null | undefined>): Promise<Value | null> {
  const end = now() + ms;
  for (;;) {
    const value = await ask();
    if (value !== null && value !== undefined) return value;
    if (now() >= end) return null;
    await systemClock.wait(500);
  }
}

async function get(address: string, options: RequestInit = {}): Promise<Response> {
  return fetch(address, { signal: AbortSignal.timeout(10_000), ...options });
}

async function health(name: string): Promise<string> {
  const version = (await (await get(`http://${name}:8080/version`)).json()) as { release?: string };
  if (version.release !== release) throw new Error(`It runs release ${version.release}, and not ${release}`);
  const path = name === 'broker' ? 'healthz' : 'readyz';
  // The line of a new broker to a new API takes a moment.
  const last = { status: 0 };
  const ok = await until(20_000, async () => {
    last.status = (await get(`http://${name}:8080/${path}`)).status;
    return last.status === 200 ? true : null;
  });
  if (ok === null) throw new Error(`/${path} answers ${last.status}`);
  return `release ${release.slice(0, 12)}`;
}

async function postgresHealth(): Promise<string> {
  return withClient(databaseUrl(), async (client) => {
    const { rows } = await client.query<{ ok: number }>('select 1 as ok');
    if (rows[0]?.ok !== 1) throw new Error('SELECT 1 returned an unexpected answer');
    return 'answers';
  });
}

async function redisHealth(): Promise<string> {
  const url = new URL(secret('REDIS_URL_FILE'));
  const port = Number(url.port || '6379');
  const password = decodeURIComponent(url.password);
  const encode = (args: readonly string[]) =>
    `*${args.length}\r\n${args.map((arg) => `$${Buffer.byteLength(arg)}\r\n${arg}\r\n`).join('')}`;
  return new Promise<string>((resolve, reject) => {
    const socket = connect({ host: url.hostname, port, timeout: 10_000 });
    let buffer = '';
    const finish = (err?: Error) => {
      socket.destroy();
      if (err) reject(err);
      else resolve('answers');
    };
    socket.once('connect', () => {
      const payload = password === '' ? encode(['PING']) : `${encode(['AUTH', password])}${encode(['PING'])}`;
      socket.write(payload);
    });
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (buffer.includes('-')) finish(new Error(`Redis answered ${buffer.trim().split('\r\n')[0]}`));
      else if ((password === '' || buffer.includes('+OK\r\n')) && buffer.includes('+PONG\r\n')) {
        finish();
      }
    });
    socket.once('timeout', () => finish(new Error('Redis did not answer within 10 seconds')));
    socket.once('error', (error) => finish(error));
  });
}

/** Queues a job that finds nothing to do, and waits until the worker has taken it. */
async function job(kind: string, payload: object): Promise<string> {
  const key = `smoke:${randomUUID()}`;
  const began = now();
  return withClient(databaseUrl(), async (client) => {
    await client.query(
      'select app.queue_job(kind => $1, payload => $2::jsonb, queue => null, run_at => null, key => $3)',
      [kind, JSON.stringify(payload), key],
    );
    const taken = await until(30_000, async () => {
      const { rows } = await client.query<{ last_error: string | null }>(
        'select last_error from graphile_worker.jobs where key = $1',
        [key],
      );
      // The queue forgets a job that is done.
      return rows.length === 0 ? '' : rows[0]?.last_error;
    });
    if (taken !== null && taken !== '') throw new Error(`${kind} failed: ${taken}`);
    if (taken === null) {
      await client.query('select graphile_worker.remove_job($1)', [key]);
      throw new Error(`${kind} was not done within 30 seconds`);
    }
    return `${kind} in ${Math.round((now() - began) / 100) / 10} s`;
  });
}

async function files(): Promise<string> {
  const store = createR2Store({
    account: env('R2_ACCOUNT'),
    bucket: env('R2_BUCKET_FILES'),
    credentials: () => parseR2Key(secret('R2_KEY_FILE')),
    clock: systemClock,
  });
  const key = `smoke/${randomUUID()}`;
  const body = new TextEncoder().encode(key);
  await store.put({ key, body, content_type: 'text/plain' });
  try {
    const found = await store.get(key);
    if (found === null || (await text(found.body)) !== key)
      throw new Error('What was read is not what was written');
  } finally {
    await store.remove(key);
  }
  if ((await store.get(key)) !== null) throw new Error('It was not deleted');
  return 'written, read and deleted';
}

/** Asks the mail service who we are, proving that the Brevo API key is accepted from this server. */
async function mail(): Promise<string> {
  const answer = await get('https://api.brevo.com/v3/smtp/templates?limit=1', {
    headers: { accept: 'application/json', 'api-key': secret('MAIL_KEY_FILE') },
  });
  const said = (await answer.json().catch(() => ({}))) as { code?: string };
  if (answer.ok) return 'the mail service takes the key';
  throw new Error(`The mail service answered ${answer.status} ${said.code ?? ''}`.trimEnd());
}

/** Never a failed deploy: the runner stands in a home. */
async function runner(): Promise<string> {
  const options = { connectionString: databaseUrl(), clock: systemClock, maxConnections: 1 };
  const system = createDatabase({ ...options, role: 'superseo_system' });
  const api = createDatabase({ ...options, role: 'superseo_api' });
  try {
    let [enrolled, seen] = [0, 0];
    for (const orgId of await organizationIds(system)) {
      const runners = await api.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
        trx
          .selectFrom('runners')
          .select('last_seen_at')
          .where('org_id', '=', orgId)
          .where('enrolled_at', 'is not', null)
          .where('state', '<>', 'revoked')
          .execute(),
      );
      enrolled += runners.length;
      seen += runners.filter(({ last_seen_at: at }) => at !== null && now() - at.getTime() < 300_000).length;
    }
    if (enrolled === 0) throw new Warning('No runner is enrolled yet');
    if (seen === 0) throw new Warning('No runner was seen in the last five minutes');
    return `${seen} of ${enrolled} seen`;
  } finally {
    await Promise.all([system.close(), api.close()]);
  }
}

interface Answer {
  readonly data?: Record<string, unknown>;
  readonly event?: number;
  readonly refusal?: { readonly reason?: string; readonly next?: { readonly text?: string } };
  readonly status?: string;
}

/** The main API as an agent of the smoke identity calls it. */
function createCaller(token: string) {
  const api = 'http://api:8080';
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const path = (operation: string) => `${api}/v1/${operation.replace('.', '/')}`;
  async function read(answer: Response, operation: string) {
    const said = (await answer.json()) as Answer;
    if (!answer.ok || said.data === undefined) {
      throw new Error(
        `${operation} answered ${answer.status}: ${said.refusal?.next?.text ?? said.refusal?.reason ?? ''}`,
      );
    }
    return { data: said.data, event: said.event };
  }
  return {
    read: async (operation: string, input: Record<string, string> = {}) =>
      read(await get(`${path(operation)}?${new URLSearchParams(input)}`, { headers }), operation),
    write: async (operation: string, input: object) =>
      read(
        await get(path(operation), {
          method: 'POST',
          headers,
          body: JSON.stringify({ input, idempotency_key: randomUUID() }),
        }),
        operation,
      ),
    stream: (signal: AbortSignal) => fetch(`${api}/v1/stream`, { headers, signal }),
  };
}
type Caller = ReturnType<typeof createCaller>;

const taskTitle = 'The record of the smoke test';
type Named = { readonly id: string; readonly title?: string; readonly url?: string | null };

/** What superseo_overview reads. */
async function overview(call: Caller): Promise<string> {
  const names = ['mcp.whoami', 'org.get', 'product.list', 'queue.get', 'approval.list', 'standing.list'];
  await Promise.all(names.map((name) => call.read(name)));
  return `${names.length} readings`;
}

/** The task that is kept for this. The first smoke test makes it, and it stays held: nothing works on it. */
async function keptTask(call: Caller): Promise<string> {
  const { data } = await call.read('task.list', { states: JSON.stringify(['held']), limit: '100' });
  const found = (data.items as Named[]).find(({ title }) => title === taskTitle);
  if (found !== undefined) return found.id;
  const [product] = (await call.read('product.list')).data.items as Named[];
  if (product === undefined) throw new Warning('The organization of the smoke identity has no product yet');
  const made = await call.write('task.create', {
    product_id: product.id,
    title: taskTitle,
    why: 'After every deploy its note is changed once, to see that a change arrives. Leave it as it is.',
    kind: 'other',
    gates: [{ key: 'person', says: 'Nothing: it is kept for the smoke test' }],
  });
  return made.data.id as string;
}

async function change(call: Caller, taskId: string): Promise<string> {
  const stop = new AbortController();
  const late = AbortSignal.timeout(20_000);
  try {
    const answer = await call.stream(AbortSignal.any([stop.signal, late]));
    if (!answer.ok || answer.body === null) throw new Error(`The stream answered ${answer.status}`);
    let [held, began, wanted] = ['', 0, 0];
    for await (const chunk of answer.body.pipeThrough(new TextDecoderStream())) {
      held += chunk;
      if (began === 0 && held.includes('event: start\n')) {
        began = now();
        const note = `The smoke test of release ${release.slice(0, 12)}, ${systemClock.now().toISOString()}`;
        const { event } = await call.write('task.update', { task_id: taskId, note });
        if (event === undefined) throw new Error('The change wrote no event');
        wanted = event;
      }
      if (wanted !== 0 && held.includes(`id: ${wanted}\n`)) return `its event came after ${now() - began} ms`;
    }
    throw new Error('The stream ended');
  } catch (error) {
    throw late.aborted ? new Error('Its event did not arrive within 20 seconds') : error;
  } finally {
    stop.abort();
  }
}

/** A session of the open web, with nobody signed in, that is given no page to open. */
async function browser(call: Caller, taskId: string): Promise<string> {
  // A session is opened for a place, and may open the hosts of that place alone. This one goes nowhere.
  const places = (await call.read('venue.list', { limit: '100' })).data.items as Named[];
  const place = places.find(({ url }) => typeof url === 'string');
  if (place === undefined)
    throw new Warning('The rulebook has no place yet that a session could be opened for');
  const { data } = await call.write('browser.session_open', {
    task_id: taskId,
    venue_id: place.id,
    account_id: null,
    goal: 'The browser came up. This is the smoke test',
  });
  const input = { session_id: data.id as string };
  const reach = (states: readonly string[], ms: number) =>
    until(ms, async () => {
      const { data: session } = await call.read('browser.session_get', input);
      if (session.state === 'failed' && !states.includes('failed')) {
        throw new Error(`The session failed: ${session.end_reason}`);
      }
      return states.includes(session.state as string) ? (session.state as string) : null;
    });
  const began = now();
  const running = await reach(['running'], 45_000);
  const took = now() - began;
  await call.write('browser.session_close', { ...input, note: 'The smoke test is over' });
  if (running === null) throw new Error('The session did not start within 45 seconds');
  if ((await reach(['finished', 'stopped'], 30_000)) === null) throw new Error('The session did not close');
  return `a session was open after ${Math.round(took / 1000)} s, and closed`;
}

const token = (await text(process.stdin)).trim();
let failed = false;
async function step(name: string, work: () => Promise<string>): Promise<void> {
  try {
    process.stdout.write(`  yes   ${name}: ${await work()}\n`);
  } catch (error) {
    const isWarning = error instanceof Warning;
    if (!isWarning) failed = true;
    const said = error instanceof Error ? error.message : 'it failed';
    process.stdout.write(`  ${isWarning ? 'note' : 'NO  '}  ${name}: ${said}\n`);
  }
}

const smokeIdentity = async () => {
  if (token === '') {
    const said = 'There is no token of a smoke identity: secrets.sh put smoke_token';
    for (const name of ['A read', 'A write', 'A browser session']) {
      await step(name, () => Promise.reject(new Warning(said)));
    }
    return;
  }
  const call = createCaller(token);
  await step('A read', () => overview(call));
  const kept: { task?: string } = {};
  await step('A write', async () => {
    kept.task = await keptTask(call);
    return change(call, kept.task);
  });
  const { task } = kept;
  if (task !== undefined) await step('A browser session', () => browser(call, task));
};

await Promise.all([
  // `smoke.sh` checks `worker`'s loopback-only 127.0.0.1:8080 listener via `docker compose exec -T worker`.
  ...['api', 'admin-api', 'broker'].map((name) => step(name, () => health(name))),
  step('postgres', postgresHealth),
  step('redis', redisHealth),
  step('The worker', () => job('event.dispatch', {})),
  // Of an organization that nobody has, so it is taken and no notice is made.
  step('The notifier', () =>
    job('notify.send', { org_id: nobody, notification_id: nobody, membership_id: nobody, channel: 'email' }),
  ),
  step('Mail', mail),
  step('Files', files),
  step('The runner', runner),
  smokeIdentity(),
]);
process.exitCode = failed ? 1 : 0;
