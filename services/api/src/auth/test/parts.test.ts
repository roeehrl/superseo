/** The small parts of the sign-in that need no server. */
import { describe, expect, test } from 'vitest';
import { openAfter } from '../addresses.ts';
import { deviceName } from '../device-name.ts';
import { networkOf } from '../network.ts';

test('a device has the name its person would give it', () => {
  const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
  expect(deviceName(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome}`)).toBe('Chrome on Windows');
  expect(deviceName(`Mozilla/5.0 (Windows NT 10.0) ${chrome} Edg/140.0`)).toBe('Edge on Windows');
  expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) CriOS/140 Safari/604')).toBe(
    'Chrome on an iPhone',
  );
  expect(deviceName('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe(
    'Firefox on Linux',
  );
  expect(deviceName(undefined)).toBe('An unknown device');
  expect(deviceName('curl/8.0')).toBe('An unknown device');
});

test('a limit counts an IPv6 network of /64 as one', () => {
  expect(networkOf('203.0.113.9')).toBe('203.0.113.9');
  expect(networkOf('::ffff:203.0.113.9')).toBe('203.0.113.9');
  expect(networkOf('2001:db8:0:7::1')).toBe('2001:db8:0:7::/64');
  expect(networkOf('2001:0db8:0000:0007:ffff:1:2:3')).toBe('2001:db8:0:7::/64');
  expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
});

describe('after a sign-in', () => {
  const at = { appOrigin: 'https://app.example', apiOrigin: 'https://api.example' };

  test('opens a page of the app or the approval page, and nothing else', () => {
    expect(openAfter('/queue?view=1#top', at)).toBe('https://app.example/queue?view=1#top');
    expect(openAfter('https://api.example/oauth/authorize?x=1', at)).toBe(
      'https://api.example/oauth/authorize?x=1',
    );
    for (const next of [
      undefined,
      '',
      'https://api.example/v1/files/1',
      'https://app.example.evil.example/',
      'https://app.example@evil.example/',
      '//evil.example',
      'data:text/html,x',
      'https://api.example/oauth/../v1/files',
    ]) {
      expect(openAfter(next, at)).toBe('https://app.example/');
    }
  });
});
