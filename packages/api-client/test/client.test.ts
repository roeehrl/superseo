import { describe, expect, expectTypeOf, test } from 'vitest';
import { ApiFault, createApiClient } from '../src/index.ts';

interface Sent {
  url: string;
  init: RequestInit;
}

/** A server that keeps what it is sent and answers what it is told. */
function fakeFetch(answer: unknown, status = 200) {
  const sent: Sent[] = [];
  const fetch: typeof globalThis.fetch = async (url, init = {}) => {
    sent.push({ url: String(url), init });
    return new Response(JSON.stringify(answer), { status, headers: { 'x-request-id': 'request-1' } });
  };
  return { sent, fetch };
}

const baseUrl = 'https://api.superseo.example';
const ok = { status: 'ok', data: {} };

describe('the client', () => {
  test('sends a READ as GET, text as it is and the rest as JSON', async () => {
    const { sent, fetch } = fakeFetch(ok);
    const api = createApiClient({ server: 'main', baseUrl, fetch });
    await api.call('fact.list', { states: ['confirmed'], limit: 5, cursor: 'a b' });
    expect(sent[0]?.url).toBe(`${baseUrl}/v1/fact/list?states=%5B%22confirmed%22%5D&limit=5&cursor=a+b`);
    expect(sent[0]?.init).toMatchObject({ method: 'GET', credentials: 'include' });
  });

  test('sends a change as POST, with a new key and the header of the app', async () => {
    const { sent, fetch } = fakeFetch(ok);
    const api = createApiClient({ server: 'main', baseUrl, fetch, newKey: () => 'key-00001' });
    await api.call('settings.default_wait_set', { default_wait_hours: 12 }, { confirm: true });
    expect(sent[0]?.url).toBe(`${baseUrl}/v1/settings/default_wait_set`);
    expect(sent[0]?.init.headers).toMatchObject({
      'x-superseo-app': '1',
      'content-type': 'application/json',
    });
    expect(JSON.parse(String(sent[0]?.init.body))).toEqual({
      input: { default_wait_hours: 12 },
      idempotency_key: 'key-00001',
      confirm: true,
    });
  });

  test('sends a bearer in place of the cookie, and the "View as" session', async () => {
    const { sent, fetch } = fakeFetch(ok);
    const api = createApiClient({
      server: 'admin',
      baseUrl,
      fetch,
      bearer: () => 'secret',
      supportSession: () => 'support-1',
    });
    await api.call('switch.list', {});
    expect(sent[0]?.init).toMatchObject({
      credentials: 'omit',
      headers: { authorization: 'Bearer secret', 'x-superseo-support-session': 'support-1' },
    });
  });

  test('says which calls the person did not cause', async () => {
    const { sent, fetch } = fakeFetch(ok);
    const api = createApiClient({ server: 'main', baseUrl, fetch });
    await api.call('settings.get', {}, { background: true });
    await api.call('settings.get', {});
    expect(sent[0]?.init.headers).toMatchObject({ 'x-superseo-background': '1' });
    expect(sent[1]?.init.headers).not.toHaveProperty('x-superseo-background');
  });

  test('gives a refusal back as an answer', async () => {
    const refusal = { status: 'refused', refusal: { reason: 'role', needs: 'admin' } };
    const api = createApiClient({ server: 'main', baseUrl, fetch: fakeFetch(refusal, 403).fetch });
    expect(await api.call('settings.get', {})).toEqual(refusal);
  });

  test('throws a fault when there is no envelope', async () => {
    const api = createApiClient({
      server: 'main',
      baseUrl,
      fetch: fakeFetch({ error: 'internal' }, 500).fetch,
    });
    const fault = await api.call('settings.get', {}).catch((error: unknown) => error);
    expect(fault).toBeInstanceOf(ApiFault);
    expect(fault).toMatchObject({ status: 500, requestId: 'request-1' });

    const cut = createApiClient({
      server: 'main',
      baseUrl,
      fetch: async () => Promise.reject(new Error('off')),
    });
    await expect(cut.call('settings.get', {})).rejects.toMatchObject({ status: null });
  });

  test('knows the input and the data of each operation', () => {
    const api = createApiClient({ server: 'main', baseUrl });
    expectTypeOf(api.call<'settings.default_wait_set'>)
      .parameter(1)
      .toEqualTypeOf<{ default_wait_hours: number }>();
    expectTypeOf<
      Extract<Awaited<ReturnType<typeof api.call<'fact.retire'>>>, { status: 'ok' }>['data']['fact']['id']
    >().toEqualTypeOf<string>();
  });
});
