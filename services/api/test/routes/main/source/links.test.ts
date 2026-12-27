import { describe, expect, test } from 'vitest';
import { listingAddress, plainAddress, recognizeLink, whatIs } from '../../../../src/domain/sources/index.ts';

const of = (text: string) => {
  const link = recognizeLink(text);
  if (link === null) return null;
  const { kind, what, url } = link;
  return [kind, what, url];
};

describe('a pasted link', () => {
  test.each([
    ['codonic.dev', 'site', 'Site', 'https://codonic.dev'],
    ['https://www.codonic.dev/?utm_source=x&ref=y#top', 'site', 'Site', 'https://www.codonic.dev'],
    ['https://codonic.dev/pad/?plan=pro&utm_medium=a', 'site', 'Site', 'https://codonic.dev/pad?plan=pro'],
    ['github.com/codonic/pad', 'repository', 'Repository', 'https://github.com/codonic/pad'],
    ['https://github.com/codonic/pad.git', 'repository', 'Repository', 'https://github.com/codonic/pad'],
    [
      'https://github.com/codonic/pad/tree/main/docs',
      'repository',
      'Repository',
      'https://github.com/codonic/pad',
    ],
    [
      'github.com/codonic/homebrew-tap',
      'repository',
      'Homebrew tap',
      'https://github.com/codonic/homebrew-tap',
    ],
    [
      'github.com/codonic/scoop-bucket',
      'repository',
      'Scoop bucket',
      'https://github.com/codonic/scoop-bucket',
    ],
    [
      'https://github.com/features/actions',
      'documents',
      'Page on GitHub',
      'https://github.com/features/actions',
    ],
    ['https://github.com/codonic', 'documents', 'Page on GitHub', 'https://github.com/codonic'],
    ['gitlab.com/codonic/pad', 'documents', 'Repository on another host', 'https://gitlab.com/codonic/pad'],
    ['https://www.npmjs.com/package/pad', 'documents', 'Package on npm', 'https://www.npmjs.com/package/pad'],
    ['formulae.brew.sh/formula/pad', 'documents', 'Homebrew formula', 'https://formulae.brew.sh/formula/pad'],
    ['docs.codonic.dev', 'documents', 'Documentation', 'https://docs.codonic.dev'],
    ['https://codonic.dev/docs/install', 'documents', 'Documentation', 'https://codonic.dev/docs/install'],
  ])('%s is %s: %s', (text, kind, what, url) => {
    expect(of(text)).toEqual([kind, what, url]);
  });

  test('a store page gives its store, its item and its country', () => {
    expect(recognizeLink('https://apps.apple.com/DE/app/pad-notes/id1234567890?mt=8')).toMatchObject({
      kind: 'store_listing',
      what: 'Listing in the App Store',
      store: 'app_store',
      store_item_id: '1234567890',
      storefront: 'de',
      url: 'https://apps.apple.com/de/app/id1234567890',
    });
    expect(
      recognizeLink('https://play.google.com/store/apps/details?id=dev.codonic.pad&hl=en&gl=US'),
    ).toMatchObject({
      store: 'google_play',
      store_item_id: 'dev.codonic.pad',
      storefront: 'us',
      url: 'https://play.google.com/store/apps/details?id=dev.codonic.pad&gl=us',
    });
    const id = 'abcdefghijklmnopabcdefghijklmnop';
    for (const address of [
      `https://chromewebstore.google.com/detail/pad/${id}`,
      `https://chrome.google.com/webstore/detail/${id}`,
    ]) {
      expect(recognizeLink(address)).toMatchObject({
        store: 'chrome_web_store',
        store_item_id: id,
        storefront: null,
        url: `https://chromewebstore.google.com/detail/${id}`,
      });
    }
  });

  test('the address of a listing is read as the same listing', () => {
    for (const [store, item, storefront] of [
      ['app_store', '42', 'de'],
      ['google_play', 'dev.codonic.pad', null],
    ] as const) {
      const address = listingAddress(store, item, storefront);
      expect(recognizeLink(address ?? '')).toMatchObject({ store, store_item_id: item, storefront });
    }
    expect(listingAddress('some_other_store', '1', null)).toBeNull();
  });

  test.each([
    'pad',
    'localhost:3000',
    'http://127.0.0.1/',
    'http://[::1]/',
    'http://169.254.169.254/latest',
    'https://printer.local',
    'https://db.internal',
    'ftp://codonic.dev',
    'javascript:alert(1)',
    'https://user:pass@codonic.dev',
    'two words.dev',
    '',
  ])('%j is no address of the public web', (text) => expect(plainAddress(text)).toBeNull());

  test('a stored source is named by the same words', () => {
    const none = { url: null, repository: null, store: null };
    expect(whatIs({ ...none, kind: 'repository', repository: 'codonic/homebrew-tap' })).toBe('Homebrew tap');
    expect(whatIs({ ...none, kind: 'store_listing', store: 'google_play' })).toBe('Listing in Google Play');
    expect(whatIs({ ...none, kind: 'documents' })).toBe('Uploaded documents');
    expect(whatIs({ ...none, kind: 'documents', url: 'https://codonic.dev/handbook' })).toBe('Documentation');
  });
});
