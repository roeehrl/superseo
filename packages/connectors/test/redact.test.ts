import { expect, test } from 'vitest';
import { createRedactor, hidden, isSecretName, redactText, redactValue } from '../src/core/redact.ts';

// Put together here, so that no scanner takes one of them for a real credential.
const long = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5bC7d';
const shaped = [
  `sk-ant-${long}`,
  `AIza${long}`,
  `AQ.${long}`,
  `AQ.${long}.xyz`,
  `ya29.${long}`,
  `1//0${long}`,
  `ghs_${long}`,
  `github_pat_${long}`,
  `xoxb-${long}`,
  `xkeysib-${long}`,
  `xsmtpsib-${long}`,
  `whsec_${long}`,
  `np_live_${long}`,
  `np_test_${long}`,
  ['np_live', '0'.repeat(24)].join('_'),
  ['np_test', '0'.repeat(24)].join('_'),
  `sseo_code_${long}`,
  `sseo_at_${long}`,
  `sseo_rt_${long}`,
  `sseo_pat_${long}`,
  `sseo_client_${long}`,
  `sseoadm_at_${long}`,
  `sseoadm_pat_${long}`,
  `eyJhbGciOiJF.${long}.${long}`,
  `AKIA${'ABCDEFGH12345678'}`,
  `otpauth://totp/Site?secret=${long}`,
  `-----BEGIN PRIVATE KEY-----\n${long}\n-----END PRIVATE KEY-----`,
];

test.each(shaped)('takes out %s wherever it stands', (secret) => {
  for (const text of [secret, `before ${secret} after`, `{"note":"${secret}"}`, `(${secret})`]) {
    const clean = redactText(text);
    expect(clean).toContain(hidden);
    expect(clean).not.toContain(long);
  }
  expect(redactText(`before ${secret} after`)).toMatch(/^before .* after$/s);
});

test('takes out what a header, an address or a form names as a secret', () => {
  expect(redactText('Authorization: Bearer abcdefgh1234')).toBe(`Authorization: Bearer ${hidden}`);
  expect(redactText('https://api.example/x?key=abc123&q=seo&access_token=zzz')).toBe(
    `https://api.example/x?key=${hidden}&q=seo&access_token=${hidden}`,
  );
  expect(redactText('postgres://superseo:hunter2@db/app')).toBe(`postgres://${hidden}@db/app`);
  expect(redactText('{"client_secret":"abc","name":"Dana"}')).toBe(
    `{"client_secret":"${hidden}","name":"Dana"}`,
  );
});

test('leaves ordinary words, ids and numbers alone', () => {
  for (const text of [
    'The key result is a token of thanks to the author',
    'a0000000-0000-4000-8000-000000000001',
    'keyword=seo&position=3',
    'https://codonic.dev/docs/authentication?tab=api#tokens',
    'ask-me-anything about risk-management in the long run',
  ]) {
    expect(redactText(text)).toBe(text);
  }
  for (const name of ['keyword', 'tokens', 'token_count', 'author', 'key', 'secret_name']) {
    expect(isSecretName(name)).toBe(false);
  }
  for (const name of ['clientSecret', 'X-Api-Key', 'refresh_token', 'Set-Cookie', 'app_password']) {
    expect(isSecretName(name)).toBe(true);
  }
});

test('redacts NimerPay live and test API keys without over-redacting short prefixes or prose', () => {
  const liveKey = ['np_live', '0'.repeat(24)].join('_');
  const testKey = ['np_test', 'a'.repeat(8)].join('_');
  expect(redactText(`Authorization: Bearer ${liveKey}`)).toBe(`Authorization: Bearer ${hidden}`);
  expect(redactText(`using ${liveKey} and ${testKey}`)).toBe(`using ${hidden} and ${hidden}`);
  for (const text of [
    'Use the np_live_ or np_test_ prefix in NimerPay docs',
    'flags: np_live_flag np_test_env np_live_1234567',
    'prefix np_live_ and np_test_ are documented here',
    'Brevo prefixes xkeysib- and xsmtpsib- in setup docs',
    'Token prefixes sseo_at_ and sseoadm_pat_ and sseo_at_short',
  ]) {
    expect(redactText(text)).toBe(text);
  }
});

test('walks through a log line, its errors and its circles', () => {
  const error = new Error(`refused sk-ant-${long}`, { cause: new Error('Bearer abcdefgh1234') });
  const line: Record<string, unknown> = {
    password: 'x',
    refresh_token: null,
    count: 3,
    bytes: Buffer.from('secret'),
    nested: [{ apiKey: 'short' }, `ghs_${long}`],
    error: Object.assign(error, { config: { authorization: 'abc' } }),
  };
  line.self = line;
  const clean = redactValue(line) as Record<string, unknown>;
  expect(clean).toMatchObject({
    password: hidden,
    refresh_token: null,
    count: 3,
    bytes: '[6 bytes]',
    nested: [{ apiKey: hidden }, hidden],
    self: '[again]',
    error: {
      message: `refused ${hidden}`,
      config: { authorization: hidden },
      cause: { message: `Bearer ${hidden}` },
    },
  });
  expect(JSON.stringify(clean)).not.toContain(long);
});

test('a redactor knows the values of its call in every form they are sent in', () => {
  const redactor = createRedactor(['pass"word/1', 'abc']);
  redactor.hold('minted-token');
  const forms = ['pass"word/1', 'pass%22word%2F1', 'pass\\"word/1', btoa('pass"word/1'), 'minted-token'];
  for (const form of forms) expect(redactor.exact(`x ${form} y`)).toBe(`x ${hidden} y`);
  // A value of three letters is in too many words to be taken out.
  expect(redactor.text('abc')).toBe('abc');
});
