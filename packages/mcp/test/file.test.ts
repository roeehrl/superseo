import { expect, test } from 'vitest';
import { connect, createPlatform } from './host.ts';

const id = '0b8f8a52-6f0c-4b8e-9a55-1f2c3d4e5f60';
const link = 'https://files.superseo.example/a';
const png = new Uint8Array([137, 80, 78, 71]);

test('a picture comes back as an image, and anything else as a link', async () => {
  const platform = createPlatform({ fetchFile: async () => ({ content_type: 'image/png', bytes: png }) });
  platform.answers({ 'file.get': { name: 'a.png', content_type: 'image/png', size_bytes: 4, link } });
  const { use } = await connect(platform);
  const picture = await use('superseo_file', { file_id: id });
  expect(picture.images).toMatchObject([
    { mimeType: 'image/png', data: Buffer.from(png).toString('base64') },
  ]);
  platform.answers({ 'file.get': { name: 'a.csv', content_type: 'text/csv', size_bytes: 4, link } });
  const table = await use('superseo_file', { file_id: id });
  expect(table.images).toEqual([]);
  expect(table.answer.data.link).toBe(link);
});

test('an asset leads to its file, and one without a file is returned as it is', async () => {
  const platform = createPlatform();
  platform.answers({
    'asset.get': { id, file_id: id },
    'file.get': { name: 'a.mp4', content_type: 'video/mp4', link },
  });
  const { use } = await connect(platform);
  expect((await use('superseo_file', { asset_id: id })).answer.data).toMatchObject({
    asset: { id },
    file: { link },
  });
  platform.answers({ 'asset.get': { id, file_id: null, state: 'planned' } });
  expect((await use('superseo_file', { asset_id: id })).answer.data.state).toBe('planned');
});

test('the frame of a session is an image, whose bytes stand once', async () => {
  const platform = createPlatform();
  platform.answers({
    'browser.frame_get': { url: 'https://x.example', content_type: 'image/jpeg', base64: 'AAAA' },
  });
  const { use } = await connect(platform);
  const { images, texts } = await use('superseo_file', { session_id: id });
  expect(images).toMatchObject([{ mimeType: 'image/jpeg', data: 'AAAA' }]);
  expect(texts.join()).not.toContain('AAAA');
});

test('a rows export with no file_id comes back with its short-lived link', async () => {
  const platform = createPlatform();
  platform.answers({
    'metric.export': {
      name: 'metrics-2027-01-12.csv',
      content_type: 'text/csv; charset=utf-8',
      size_bytes: 120,
      row_count: 3,
      link,
      link_expires_at: '2027-01-12T09:05:00.000Z',
    },
  });
  const { use } = await connect(platform);
  const exported = await use('superseo_file', {
    export: { operation: 'metric.export', input: { format: 'csv' } },
  });
  expect(exported.images).toEqual([]);
  expect(exported.answer.data).toMatchObject({
    name: 'metrics-2027-01-12.csv',
    content_type: 'text/csv; charset=utf-8',
    size_bytes: 120,
    row_count: 3,
    link,
  });
  expect(exported.answer.data.text).toContain('Download it now');
  expect(platform.calls[0]).toMatchObject({ operation: 'metric.export', input: { format: 'csv' } });
});

test('exactly one id is asked for', async () => {
  const { use } = await connect(createPlatform());
  expect((await use('superseo_file')).answer.refusal.reason).toBe('invalid');
  expect((await use('superseo_file', { file_id: id, asset_id: id })).answer.refusal.reason).toBe('invalid');
});

test("the admin server returns the platform's own files alone", async () => {
  const platform = createPlatform({
    server: 'admin',
    level: 'read_only',
    platformFile: async (wanted) =>
      wanted === id
        ? { name: 'audit.csv', content_type: 'text/csv', size_bytes: 9, state: 'ready', link }
        : null,
  });
  const { use } = await connect(platform);
  expect((await use('superseoadmin_file', { file_id: id })).answer.data).toMatchObject({
    link,
    name: 'audit.csv',
  });
  const other = await use('superseoadmin_file', { file_id: id.replace('0b', '1b') });
  expect(other.answer.refusal.reason).toBe('not_found');
});
