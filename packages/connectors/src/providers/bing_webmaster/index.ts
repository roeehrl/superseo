/**
 * Bing Webmaster Tools, read with the API key of a person. Chapter 04 section 3, chapter 09 section 4.
 *
 * One key covers every site that the person has verified. The AI Performance report has no method here: it is
 * read from the screen. Nothing is written: addresses that changed go to IndexNow.
 */
import {
  type CapabilityState,
  type ConnectorContext,
  defineConnector,
  type GrantedResource,
} from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { provider, readBingError } from './client.ts';
import { reads, sitesOf, tryKeywords } from './reads.ts';

/** The verified sites: for the others Bing gives nothing. */
async function resourcesOf(
  context: ConnectorContext,
): Promise<{ account: string; sites: GrantedResource[] }> {
  const verified = (await sitesOf(context)).filter(({ IsVerified }) => IsVerified);
  const [account = ''] = verified.map(({ AuthenticationCode: code }) => code.toLowerCase()).sort();
  return {
    account,
    sites: verified.map(({ Url: ref }) => ({ ref, name: new URL(ref).host, kind: 'site' })),
  };
}

export default defineConnector({
  provider,
  hosts: ['ssl.bing.com'],
  resources: { arg: 'site', none: ['sites', 'keyword_volumes', 'related_keywords'] },
  capabilities: ['search.read', 'keywords.read'],
  // Bing states no quota, only that it slows down who asks too often. So we begin slowly.
  limits: [{ name: 'calls', scope: 'connection', amount: 60, per_ms: 60_000, burst: 10 }],
  connect: {
    kind: 'key',
    fields: [{ name: 'api_key', label: 'API key', secret: true, required: true }],
    async accept(context, { values }) {
      const { account, sites } = await resourcesOf(context);
      const [first, ...others] = sites;
      if (first === undefined) {
        throw new ConnectorError(
          'invalid',
          'The key works, and its account has no verified site. Verify one in Bing Webmaster Tools first',
          { provider },
        );
      }
      return {
        credential: { api_key: values.api_key },
        expires_at: null,
        ends_at: null,
        // A new key of the same person is the same account, which is how a refused key is replaced.
        external_id: account,
        external_name: others.length === 0 ? first.name : `${first.name} and ${others.length} more`,
        scopes: [],
        can_write: false,
        resources: sites,
      };
    },
  },
  authorize(context, { url }) {
    url.searchParams.set('apikey', String(context.credential.api_key));
  },
  readError: readBingError,
  async check(context) {
    const { sites } = await resourcesOf(context);
    let keywords: CapabilityState = { state: 'works' };
    try {
      await tryKeywords(context);
    } catch (error) {
      if (!isConnectorError(error, 'forbidden')) throw error;
      keywords = { state: 'refused', reason: error.message };
    }
    return {
      capabilities: {
        'search.read':
          sites.length > 0
            ? { state: 'works' }
            : { state: 'refused', reason: 'The account has no verified site any more' },
        'keywords.read': keywords,
      },
      quota_used: null,
      resources: sites,
    };
  },
  reads,
  writes: {},
});
