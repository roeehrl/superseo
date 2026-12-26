import { expect, test } from 'vitest';
import { fetchOwnFile, isOwnLink, type OwnFileParts } from '../own-file.ts';

const config = {
  apiOrigin: 'https://api.superseo.example',
  values: { R2_ACCOUNT: 'account' },
} as unknown as OwnFileParts['config'];
const answers = (body: Uint8Array<ArrayBuffer>, status = 200): OwnFileParts => ({
  config,
  fetch: async () => new Response(body, { status, headers: { 'content-type': 'image/png; x=y' } }),
});
const own = 'https://files.account.r2.cloudflarestorage.com/org/1/a.png?signature=x';

test.each([
  [own, true],
  ['https://account.r2.cloudflarestorage.com/files/a.png', true],
  ['https://api.superseo.example/v1/files/1', true],
  ['http://api.superseo.example/v1/files/1', false],
  ['https://other.r2.cloudflarestorage.com/a.png', false],
  ['https://xaccount.r2.cloudflarestorage.com/a.png', false],
  ['https://account.r2.cloudflarestorage.com.evil.example/a.png', false],
  ['https://account.r2.cloudflarestorage.com@evil.example/a.png', false],
  ['https://user:pass@api.superseo.example/a.png', false],
  ['https://169.254.169.254/latest', false],
  ['no address', false],
])('only a link of the platform is opened: %s', (link, is) => {
  expect(isOwnLink({ config }, link)).toBe(is);
});

test('a picture is loaded up to its limit, and a foreign link not at all', async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  expect(await fetchOwnFile(answers(bytes), own, 3)).toEqual({ content_type: 'image/png', bytes });
  expect(await fetchOwnFile(answers(bytes), own, 2)).toBeNull();
  expect(await fetchOwnFile(answers(bytes, 404), own, 3)).toBeNull();
  const never: OwnFileParts = { config, fetch: () => Promise.reject(new Error('It was opened')) };
  expect(await fetchOwnFile(never, 'https://evil.example/a.png', 3)).toBeNull();
});
