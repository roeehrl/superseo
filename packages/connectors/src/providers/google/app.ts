/**
 * The platform's one app at Google, behind every adapter for a product of Google: what its credential is made of,
 * how it is tried, and what of its quotas is counted. Chapter 18b section 5.7, chapter 24 section 8.
 *
 * https://developers.google.com/identity/protocols/oauth2/web-server#offline
 */
import { z } from 'zod';
import {
  type AppQuota,
  type ConnectorContext,
  oauthClientParts,
  type PlatformApp,
} from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { readOAuthError } from '../../core/oauth.ts';
import { nextPacificMidnight, tokenHost } from '../google_search_console/google.ts';
import { readGoogleError } from '../pagespeed_insights/google.ts';

const keyHost = 'chromeuxreport.googleapis.com';
const credentialSchema = z.object({
  client_id: z.string(),
  client_secret: z.string(),
  api_key: z.string().optional(),
});

/**
 * Asks for a new token with a refresh token that was never given. Google looks at the client first: a client that
 * it knows is told that the grant is no good, and one that it does not know that the client is not.
 */
async function tryClient(context: ConnectorContext): Promise<void> {
  const { client_id, client_secret } = credentialSchema.parse(context.app);
  try {
    await context.http.send({
      method: 'POST',
      url: `https://${tokenHost}/token`,
      form: {
        grant_type: 'refresh_token',
        refresh_token: '1//a-check-of-the-client',
        client_id,
        client_secret,
      },
      authorize: false,
      repeat: 'safe',
      answer: 'nothing',
    });
  } catch (error) {
    if (!isConnectorError(error, 'credential_refused') || error.code !== 'invalid_grant') throw error;
  }
}

/** An address with no record answers 404, which shows as well that the key is taken. The API is free. */
async function tryKey(context: ConnectorContext, api_key: string): Promise<void> {
  try {
    await context.http.send({
      method: 'POST',
      url: `https://${keyHost}/v1/records:queryRecord`,
      headers: { 'x-goog-api-key': api_key },
      json: { origin: 'https://example.com' },
      authorize: false,
      repeat: 'safe',
      also_ok: [404],
      answer: 'nothing',
    });
  } catch (error) {
    if (!isConnectorError(error) || !['app_refused', 'invalid', 'forbidden'].includes(error.kind))
      throw error;
    throw new ConnectorError('app_refused', `The client is taken, and the API key is not: ${error.message}`, {
      provider: 'google',
      ...(error.code === null ? {} : { code: error.code }),
    });
  }
}

export const googleApp: PlatformApp = {
  key: 'google',
  hosts: [tokenHost, keyHost],
  public_fields: ['push_topic', 'push_audience', 'push_account'],
  credential: {
    text: null,
    parts: [
      ...oauthClientParts,
      // The key of the public reads, and where Gmail sends its notices to and signs them as.
      ...['api_key', 'push_topic', 'push_audience', 'push_account'].map((name) => ({
        name,
        required: false,
      })),
    ],
  },
  readError: (answer) => readOAuthError(answer) ?? readGoogleError(answer),
  async check(context) {
    await tryClient(context);
    const { api_key } = credentialSchema.parse(context.app);
    if (api_key !== undefined && api_key !== '') await tryKey(context, api_key);
    // Google tells no program how much of a quota is used, so what the host counts is all there is.
    return { quotas: [] };
  },
};

/** A quota of the platform's project that begins again at midnight in California. */
export const googleDay = (
  name: string,
  {
    limit = null,
    unit = 'calls today',
    weigh,
  }: { limit?: number | null; unit?: string; weigh?: Extract<AppQuota, { of: 'app' }>['weigh'] } = {},
): AppQuota => ({
  name,
  unit,
  limit,
  of: 'app',
  ends: nextPacificMidnight,
  ...(weigh === undefined ? {} : { weigh }),
});
