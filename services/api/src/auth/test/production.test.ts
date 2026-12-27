/** The plugins as the server finds and starts them, with nothing put in place of the mail service. */
import { createTestApp } from '@superseo/api/testing';
import { expect, test } from 'vitest';
import { loadPlugins } from '../../wiring/load.ts';
import mail from '../mail/plugin.ts';
import signIn from '../plugin.ts';
import { createBrowser } from './browser.ts';

test('the server finds both, and a link leaves through the mail service', async () => {
  const found = async (server: 'main' | 'admin') =>
    (await loadPlugins(server)).map(({ plugin }) => plugin).filter((one) => one === signIn || one === mail);
  expect(await found('main')).toHaveLength(2);
  expect(await found('admin')).toEqual([signIn]);

  const asked: string[] = [];
  const app = await createTestApp({
    plugins: [signIn],
    fetch: async (url) => {
      asked.push(String(url));
      return Response.json({ messageId: '<message-1@smtp-relay.mailin.fr>' }, { status: 201 });
    },
  });
  try {
    const answer = await createBrowser(app.main).post('/auth/link', { email: 'lin@codonic.dev' });
    expect(answer.status).toBe(200);
    expect(asked).toEqual(['https://api.brevo.com/v3/smtp/email']);
  } finally {
    await app.close();
  }
});
