/**
 * The secrets that the platform makes for itself, each as a file in one folder (25 section 5). A file that is there is
 * never changed, so this can run again: it makes what is missing, says what the owner still has to bring, and prints
 * the public halves for the file `.env`. It needs Node and nothing else.
 *
 *   node infra/images/app/secrets.ts <folder>             the server: /etc/superseo/secrets
 *   node infra/images/app/secrets.ts <folder> --invented  this machine: what the owner brings is invented too
 *
 * The folder is open to its owner alone, and on the server that is root. The files in it can be read by whoever gets
 * past the folder: a container is given single files of it, and its user is not root.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder, flag] = process.argv.slice(2);
if (folder === undefined || (flag !== undefined && flag !== '--invented')) {
  process.stderr.write('secrets <folder> [--invented]\n');
  process.exit(2);
}
const invented = flag !== undefined;

/** What only the owner can bring, and what stands in for it on a developer's machine. */
const brought = {
  r2_key: {
    what: 'The R2 access key, as {"access_key_id":"...","secret_access_key":"..."}',
    invented: '{"access_key_id":"invented","secret_access_key":"invented"}',
  },
  signin_google_secret: { what: 'The secret of the Google sign-in client', invented: 'invented' },
  mail_key: {
    what: "The Brevo API key ('xkeysib-...') for the platform's own mail",
    invented: 'xkeysib-invented',
  },
  mail_report_secret: {
    what: 'The Bearer token that Brevo sends on its mail delivery webhook (at least 24 characters)',
    invented: randomBytes(24).toString('hex'),
  },
  pager_mail_key: {
    what: "The Brevo SMTP key ('xsmtpsib-...') that Grafana uses to send alert emails",
    invented: 'xsmtpsib-invented',
  },
  push_token: { what: "The access token of Expo's push service", invented: 'invented' },
  heartbeat_url: {
    what: 'The address that the outside checker gives for the heartbeat of the worker',
    invented: 'https://heartbeat.invalid/invented',
  },
  backup_heartbeat_url: {
    what: 'The address that the outside checker gives for the heartbeat of the nightly backup',
    invented: 'https://heartbeat.invalid/backup',
  },
  pushover_user: {
    what: "The owner's user key at Pushover, for critical alerts",
    invented: 'invented',
  },
  pushover_token: {
    what: 'The application token at Pushover, for critical alerts',
    invented: 'invented',
  },
} as const;

mkdirSync(folder, { recursive: true, mode: 0o700 });
chmodSync(folder, 0o700);
const at = (name: string) => join(folder, name);
const has = (name: string): boolean => {
  try {
    return readFileSync(at(name), 'utf8').trim() !== '';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
};
const read = (name: string) => readFileSync(at(name), 'utf8').trim();
const made: string[] = [];
function keep(name: string, make: () => string): void {
  if (has(name)) return;
  writeFileSync(at(name), `${make()}\n`);
  made.push(name);
}

const key = () => randomBytes(32).toString('base64');
const password = () => randomBytes(24).toString('hex');

for (const name of ['master_key', 'pass_signing_key', 'session_secret']) keep(name, key);
for (const name of ['broker_identity_key', 'broker_sealing_key']) keep(name, key);

// The database: one user for each program, and the superuser for `migrate` alone. `migrate` gives each its password.
keep('postgres_password', password);
const address = (user: string, secret: string) => `postgres://${user}:${secret}@postgres:5432/superseo`;
keep('database_url_migrate', () => address('postgres', read('postgres_password')));
for (const name of ['api', 'admin', 'worker', 'backup']) {
  keep(`database_url_${name}`, () => address(`superseo_${name}`, password()));
}
keep('redis_url', () => `redis://:${password()}@redis:6379/0`);
keep('redis_conf', () => `requirepass ${decodeURIComponent(new URL(read('redis_url')).password)}`);
keep('grafana_password', password);
keep('searxng_secret', password);
keep('webpush_private_key', () => {
  const { d } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
  if (d === undefined) throw new Error('No key was made');
  return d;
});
// Read only where the certificates of the admin names come through a DNS check. Compose wants the file in any case.
if (!existsSync(at('dns_token'))) writeFileSync(at('dns_token'), '');
// Read only when TRIALS_ENGINE is turned on. Compose wants the file in any case.
if (!existsSync(at('trial_keys'))) writeFileSync(at('trial_keys'), '');

const missing = Object.entries(brought).filter(([name]) => !has(name));
if (invented) for (const [name, { invented: value }] of missing) keep(name, () => value);

for (const name of [
  ...['master_key', 'pass_signing_key', 'session_secret', 'broker_identity_key', 'broker_sealing_key'],
  ...['postgres_password', 'database_url_migrate', 'database_url_api', 'database_url_admin'],
  ...['database_url_worker', 'database_url_backup', 'redis_url', 'redis_conf', 'grafana_password'],
  'searxng_secret',
  ...['webpush_private_key', 'dns_token', 'trial_keys', ...Object.keys(brought)],
]) {
  if (existsSync(at(name))) chmodSync(at(name), 0o444);
}

/** The public half of a key of 32 bytes, as base64. */
function publicHalf(curve: 'ed25519' | 'x25519', secret: string): string {
  const head = Buffer.from(`302e020100300506032b65${curve === 'ed25519' ? '70' : '6e'}04220420`, 'hex');
  const der = Buffer.concat([head, Buffer.from(secret, 'base64')]);
  const { x } = createPublicKey(createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })).export({
    format: 'jwk',
  });
  return Buffer.from(x ?? '', 'base64url').toString('base64');
}
/** The public half of the web push key: the point of P-256, uncompressed. */
function webPushPublic(): string {
  const d = Buffer.from(read('webpush_private_key'), 'base64url');
  // SEC1 without the public point: Node works it out.
  const der = Buffer.concat([
    Buffer.from('30310201010420', 'hex'),
    d,
    Buffer.from('a00a06082a8648ce3d030107', 'hex'),
  ]);
  const { x, y } = createPublicKey(createPrivateKey({ key: der, format: 'der', type: 'sec1' })).export({
    format: 'jwk',
  });
  const [left, right] = [x, y].map((half) => Buffer.from(half ?? '', 'base64url'));
  return Buffer.concat([Buffer.from([4]), left ?? Buffer.alloc(0), right ?? Buffer.alloc(0)]).toString(
    'base64url',
  );
}

const lines = (name: string) =>
  read(name)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
process.stderr.write(
  made.length === 0 ? 'Nothing was made: all of it is there\n' : `Made ${made.join(', ')}\n`,
);
if (!invented && missing.length > 0) {
  process.stderr.write(`\nStill to be put into ${folder}, each as a file with nothing else in it:\n`);
  for (const [name, { what }] of missing) process.stderr.write(`  ${name.padEnd(22)}${what}\n`);
}
process.stderr.write('\nPublic, for the file .env:\n');
process.stdout.write(
  [
    `BROKER_PASS_KEYS=${lines('pass_signing_key')
      .map((line) => publicHalf('ed25519', line))
      .join(',')}`,
    `BROKER_PUBLIC_KEYS=${publicHalf('ed25519', read('broker_identity_key'))}:${publicHalf('x25519', read('broker_sealing_key'))}`,
    `WEBPUSH_PUBLIC_KEY=${webPushPublic()}`,
    '',
  ].join('\n'),
);
if (!invented && missing.length > 0) process.exitCode = 3;
