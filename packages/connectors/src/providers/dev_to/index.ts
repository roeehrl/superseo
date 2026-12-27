/**
 * dev.to: articles by tag and by search, the comments under them, and the author's own articles. Chapter 04
 * section 4, chapter 13 sections 4 and 5, chapter 12.
 *
 * It is connected with the API key that the author makes in their settings. The key cannot be made for
 * reading alone, so a connection that may only read is held to it by the host.
 */
import { type CheckResult, type ConnectorContext, defineConnector } from '../../core/adapter.ts';
import { authorize, connect, provider, readError, readMe } from './client.ts';
import { reads } from './reads.ts';
import { writes } from './writes.ts';

/** One key opens everything, and dev.to refuses the key of an author who is suspended. */
async function check(context: ConnectorContext): Promise<CheckResult> {
  await readMe(context);
  const works = { state: 'works' } as const;
  return {
    capabilities: {
      'posts.search': works,
      'posts.read': works,
      ...(context.connection?.can_write === true ? { 'posts.write': works } : {}),
    },
    quota_used: null,
  };
}

export default defineConnector({
  provider,
  hosts: ['dev.to'],
  capabilities: ['posts.search', 'posts.read', 'posts.write'],
  /**
   * dev.to takes 30 searches a minute, 40 reads a minute and 4 a second, and one change a second. It counts
   * them for the key and for the address that the calls come from, which all organizations share. A limit here
   * is one for every request, so this is the one that keeps all four: a request every two seconds.
   * https://github.com/forem/forem/blob/main/config/initializers/rack_attack.rb
   */
  limits: [{ name: 'calls', scope: 'app', amount: 29, per_ms: 60_000, burst: 1 }],
  connect,
  authorize,
  readError,
  check,
  reads,
  writes,
});
