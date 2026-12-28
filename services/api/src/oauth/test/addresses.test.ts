import { describe, expect, test } from 'vitest';
import { isReturnAddress, isThisServer, sameAddress, withAnswer } from '../addresses.ts';

describe('a return address', () => {
  test.each([
    'https://agent.example/callback',
    'https://agent.example/callback?from=a',
    'http://localhost:53682/callback',
    'http://127.0.0.1/callback',
    'http://[::1]:9/x',
  ])('%s may be registered', (address) => expect(isReturnAddress(address)).toBe(true));

  test.each([
    'http://agent.example/callback',
    'http://localhost.agent.example/callback',
    'http://127.0.0.1@agent.example/callback',
    'https://user:pass@agent.example/',
    'https://agent.example/#part',
    'https://agent.example/a b',
    'https:agent.example',
    'javascript:alert(1)',
    'data:text/html,x',
    'cursor://callback',
    'http://127.0.0.2/callback',
    '',
  ])('%s may not', (address) => expect(isReturnAddress(address)).toBe(false));

  test('matches character for character', () => {
    const registered = 'https://agent.example/callback';
    expect(sameAddress(registered, registered)).toBe(true);
    for (const other of [
      'https://agent.example/callbacK',
      'https://agent.example/callback/',
      'https://agent.example/callback?a=1',
      'https://agent.example:8443/callback',
      'https://agent.example.evil.example/callback',
    ]) {
      expect(sameAddress(registered, other), other).toBe(false);
    }
  });

  test('any port of the local machine is the same address, and nothing else of it changes', () => {
    const registered = 'http://127.0.0.1/callback';
    expect(sameAddress(registered, 'http://127.0.0.1:53682/callback')).toBe(true);
    expect(sameAddress('http://localhost:1/cb', 'http://localhost:2/cb')).toBe(true);
    expect(sameAddress(registered, 'http://localhost:53682/callback')).toBe(false);
    expect(sameAddress(registered, 'http://127.0.0.1:53682/other')).toBe(false);
    expect(sameAddress(registered, 'https://127.0.0.1:53682/callback')).toBe(false);
  });

  test('keeps its own query beside the answer', () => {
    expect(withAnswer('https://agent.example/cb?a=1', { code: 'x&y', state: null, iss: 'https://s' })).toBe(
      'https://agent.example/cb?a=1&code=x%26y&iss=https%3A%2F%2Fs',
    );
  });
});

test('a client names this server by its endpoint or its host', () => {
  const here = 'https://api.superseo.example';
  for (const good of [
    `${here}/mcp`,
    `${here}/mcp/`,
    `${here}/mcp/directory`,
    here,
    'HTTPS://API.superseo.example/mcp',
  ]) {
    expect(isThisServer(here, good), good).toBe(true);
  }
  for (const bad of [
    'https://admin-api.superseo.example/mcp',
    `${here}/v1`,
    `${here}/mcp/other`,
    `${here}/mcp?a=1`,
    `${here}/mcp#a`,
    'mcp',
  ]) {
    expect(isThisServer(here, bad), bad).toBe(false);
  }
});
