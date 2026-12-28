/**
 * The file store as a browser reaches it, by the signed addresses of the fake in @superseo/testing. A page of
 * another origin may read and write there because the bucket has a rule for it, and this is that rule.
 */
import type { FakeFiles } from '../../../../packages/testing/src/fakes/files.ts';
import { origins } from './addresses.ts';
import type { Site } from './edge.ts';

export const createFilesSite =
  (files: Pick<FakeFiles, 'fetch'>): Site =>
  async (request) => {
    const rule = {
      vary: 'Origin',
      ...(request.headers.get('origin') === origins.app
        ? { 'access-control-allow-origin': origins.app }
        : {}),
    };
    if (request.method === 'OPTIONS') {
      const allows = {
        'access-control-allow-methods': 'GET, PUT',
        'access-control-allow-headers': 'content-type',
      };
      return new Response(null, { status: 204, headers: { ...rule, ...allows } });
    }
    const answer = await files.fetch(request.url, {
      method: request.method,
      headers: request.headers,
      ...(request.method === 'PUT' ? { body: await request.arrayBuffer() } : {}),
    });
    const headers = new Headers(answer.headers);
    for (const [name, value] of Object.entries(rule)) headers.set(name, value);
    return new Response(await answer.arrayBuffer(), { status: answer.status, headers });
  };
