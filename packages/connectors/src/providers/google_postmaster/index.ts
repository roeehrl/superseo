/**
 * Google Postmaster Tools: how many mails of a domain its readers at Gmail marked as spam, in Google's own
 * count. Chapter 14 sections 4.4 and 12, chapter 15 section 4.2. The domain is added to Postmaster Tools by
 * a person, who proves there that it is theirs, and who then gives this consent.
 *
 * The scope to read figures is the only one for its data. It cannot list the domains of the account, and the
 * one that can may also delete them, so a figure is asked for by the name of the domain. The consent is
 * named after the account that gave it: that is what `openid` and `email` are for.
 *
 * https://developers.google.com/workspace/gmail/postmaster/guides/retrieve-metrics
 * https://gmailpostmastertools.googleapis.com/$discovery/rest?version=v2
 *
 * There is no `revoke`, as for every connection through the Google app: Google ends all that a person gave to
 * the platform's project when one token is revoked. The credential is deleted here.
 */
import { z } from 'zod';
import { type ConnectorContext, type ConsentConnect, defineConnector, read } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { createOAuth } from '../../core/oauth.ts';
import { readPages } from '../../core/pages.ts';
import { googleApp, googleDay } from '../google/app.ts';
import { readGoogleError } from '../google/errors.ts';
import { tried, withToken } from '../google/sign-in.ts';

const provider = 'google_postmaster';
const api = 'https://gmailpostmastertools.googleapis.com/v2';
const scope = 'https://www.googleapis.com/auth/postmaster.traffic.readonly';

const oauth = createOAuth({
  provider,
  authorize_url: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_url: 'https://oauth2.googleapis.com/token',
  scopes: [scope, 'openid', 'email'],
  // Without the consent page Google gives no second refresh token.
  authorize_params: { access_type: 'offline', prompt: 'consent' },
  client_auth: 'form',
});

const connect: ConsentConnect = {
  kind: 'oauth',
  start: async (context, { redirect_uri, state }) => oauth.start(context, { redirect_uri, state }),
  async finish(context, given) {
    const { credential, expires_at, ends_at, scopes } = await oauth.finish(context, given);
    const refuse = (message: string) => new ConnectorError('forbidden', message, { provider });
    if (!scopes.includes(scope)) {
      throw refuse('The permission to read Postmaster Tools was not given on the consent page');
    }
    if (credential.refresh_token === null) {
      throw refuse('Google gave access for one hour only. Connect again');
    }
    const { body } = await context.http.send({
      url: 'https://openidconnect.googleapis.com/v1/userinfo',
      ...withToken(credential.access_token),
      answer: z.object({ sub: z.string().min(1), email: z.email() }),
    });
    return {
      credential,
      expires_at,
      ends_at,
      external_id: body.sub,
      external_name: body.email,
      scopes,
      can_write: false,
      resources: [],
    };
  },
};

// ---------------------------------------------------------------------------------------------- the spam rate

const day = z.iso.date();
const domainSchema = z
  .string()
  .toLowerCase()
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/)
  .max(253);

/** A share of 1. */
const share = z.number().min(0).max(1);
const statsSchema = z.object({
  domainStats: z
    .array(
      z.object({
        metric: z.string(),
        date: z.object({ year: z.int().positive(), month: z.int().positive(), day: z.int().positive() }),
        value: z.union([z.object({ floatValue: share }), z.object({ doubleValue: share })]),
      }),
    )
    .default([]),
  nextPageToken: z.string().optional(),
});

const partsOf = (date: string) => {
  const [year, month, dayOfMonth] = date.split('-').map(Number);
  return { year, month, day: dayOfMonth };
};
const textOf = ({ year, month, day: of }: { year: number; month: number; day: number }) =>
  day.parse([String(year).padStart(4, '0'), ...[month, of].map((n) => String(n).padStart(2, '0'))].join('-'));

const metric = 'spam_rate';

async function readRates(context: ConnectorContext, domain: string, from: string, to: string) {
  const { items } = await readPages({
    provider: 'google_postmaster',
    most_pages: 20,
    async page(pageToken: string | null) {
      const { body } = await context.http.send({
        method: 'POST',
        url: `${api}/domains/${domain}/domainStats:query`,
        json: {
          metricDefinitions: [{ name: metric, baseMetric: { standardMetric: 'SPAM_RATE' } }],
          timeQuery: { dateRanges: { dateRanges: [{ start: partsOf(from), end: partsOf(to) }] } },
          aggregationGranularity: 'DAILY',
          pageSize: 200,
          ...(pageToken === null ? {} : { pageToken }),
        },
        // It only asks.
        repeat: 'safe',
        answer: statsSchema,
      });
      return { items: body.domainStats, next: body.nextPageToken || null };
    },
  });
  return items
    .filter((item) => item.metric === metric)
    .map(({ date, value }) => ({
      day: textOf(date),
      spam_rate: 'floatValue' in value ? value.floatValue : value.doubleValue,
    }))
    .sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** Google's answer for a domain that this account does not have, or has not proved to be its own. */
const isNotTheirs = (error: unknown) =>
  error instanceof ConnectorError &&
  (error.code === 'PERMISSION_DENIED' || (error.kind === 'not_found' && error.code === 'NOT_FOUND'));

const spamRate = read({
  args: z
    .strictObject({ domain: domainSchema, from: day, to: day })
    .refine(({ from, to }) => from <= to, { error: 'It ends before it begins', path: ['to'] }),
  capability: 'spam_rate.read',
  async run(context, { domain, from, to }) {
    try {
      const days = await readRates(context, domain, from, to);
      return { domain, state: days.length === 0 ? 'nothing_reported' : 'reported', days };
    } catch (error) {
      if (!isNotTheirs(error)) throw error;
      return { domain, state: 'no_access', days: [] };
    }
  },
});

export default defineConnector({
  provider,
  hosts: ['gmailpostmastertools.googleapis.com', 'openidconnect.googleapis.com', 'oauth2.googleapis.com'],
  app: 'google',
  platform_app: googleApp,
  app_quotas: [googleDay('Postmaster Tools')],
  resources: { arg: 'domain', none: [] },
  connect,
  authorize(context, { headers }) {
    const { access_token } = z.object({ access_token: z.string().min(1) }).parse(context.credential);
    headers.set('authorization', `Bearer ${access_token}`);
  },
  renew: oauth.renew,
  readError: readGoogleError,
  capabilities: ['spam_rate.read'],
  // It is read once a day for a mailbox. Google does not publish a limit.
  limits: [
    { name: 'calls', scope: 'connection', amount: 30, per_ms: 60_000, burst: 5 },
    { name: 'app', scope: 'app', amount: 600, per_ms: 60_000 },
  ],

  async check(context) {
    const { connection, clock } = context;
    // Any domain shows whether the scope works: Google says that one is not theirs in another way than that
    // the scope is missing.
    const domain =
      connection?.selected_resources[0] ?? connection?.external_name?.split('@')[1] ?? 'gmail.com';
    const date = new Date(clock.now().getTime() - 3 * 86_400_000).toISOString().slice(0, 10);
    const state = await tried(async () => {
      try {
        await readRates(context, domain, date, date);
      } catch (error) {
        if (!isNotTheirs(error)) throw error;
      }
    });
    return { capabilities: { 'spam_rate.read': state }, quota_used: null };
  },

  reads: { spam_rate: spamRate },
  writes: {},
});
