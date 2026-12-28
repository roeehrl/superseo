import { execFileSync } from 'node:child_process';
import { testEnvironment } from '@superseo/api/testing';
import { describe, expect, test } from 'vitest';
import { ConfigError, readConfig } from '../../src/config.ts';

const read = (path: string) => `text of ${path}\n`;
const problems = (environment: Record<string, string | undefined>, readFile = read): string => {
  try {
    readConfig(environment, readFile);
  } catch (error) {
    if (error instanceof ConfigError) return error.message;
    throw error;
  }
  return '';
};

describe('the configuration', () => {
  test.each(['main', 'admin'] as const)('of the %s server', (server) => {
    const config = readConfig({ ...testEnvironment(server), PATH: '/bin', MCP: 'off' }, read);
    expect(config.server).toBe(server);
    expect(config.appOrigin).toBe(
      server === 'main' ? 'https://app.superseo.example' : 'https://admin.superseo.example',
    );
    expect(config.hard).toEqual({ mcp: false, outbound: true, agents: true });
    expect(config.secret('MASTER_KEY_FILE')).toBe('text of /run/secrets/master_key');
  });

  test('says every variable that is missing, wrong or unknown', () => {
    const { RELEASE: _, ...rest } = testEnvironment('main');
    const words = problems({ ...rest, APP_ORIGIN: 'https://app.superseo.example/', EXTRA: '1' });
    expect(words).toContain('RELEASE: missing');
    expect(words).toContain('APP_ORIGIN: An origin');
    expect(words).toContain('EXTRA: not a variable of this program');
    expect(problems({ ...testEnvironment('admin'), ROUTE_TABLE: 'both' })).toContain('ROUTE_TABLE');
  });

  test('says of an address that is no origin what one is', () => {
    const search = (address: string) => problems({ ...testEnvironment('main'), WEB_SEARCH_ORIGIN: address });
    expect(search('http://100.64.0.9:8080')).toBe('');
    // A copied address ends in a slash. One without its scheme cannot be read at all.
    for (const address of ['http://100.64.0.9:8080/', '100.64.0.9:8080', 'searxng', '']) {
      expect(search(address), address).toContain('WEB_SEARCH_ORIGIN: An origin');
    }
  });

  test('knows what the system itself gives to a program that is started with nothing', () => {
    const given = JSON.parse(
      execFileSync(process.execPath, ['-p', 'JSON.stringify(process.env)'], { env: {}, encoding: 'utf8' }),
    );
    expect(problems({ ...given, ...testEnvironment('main') })).toBe('');
  });

  test('the admin server takes no variable that only the main server has', () => {
    expect(problems({ ...testEnvironment('admin'), WEBPUSH_PUBLIC_KEY: 'key' })).toContain(
      'WEBPUSH_PUBLIC_KEY',
    );
  });

  test('refuses a secret file that is empty or cannot be read, without its contents', () => {
    const words = problems(testEnvironment('main'), (path) => {
      if (path.endsWith('mail_key')) throw new Error('no such file');
      return path.endsWith('r2_key') ? '\n' : 'very secret';
    });
    expect(words).toContain('MAIL_KEY_FILE');
    expect(words).toContain('R2_KEY_FILE');
    expect(words).not.toContain('very secret');
  });
});
