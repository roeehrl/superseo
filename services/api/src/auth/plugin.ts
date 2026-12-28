/**
 * The routes under /auth: the sign-in of both apps, the session that is open, the organization switcher and
 * the invitation page. Chapter 24 section 4, chapter 18a section 7.1. No agent reaches one of them: a login's
 * token is good at /mcp alone, and a script's token is refused here.
 *
 *   POST /auth/google/start       { next }                     the address of Google to open
 *   GET  /auth/google/phone       ?challenge                   the same in the phone's system browser
 *   GET  /auth/callback/google                                 Google sends the browser back here
 *   POST /auth/link               { email, next }              sends a link
 *   POST /auth/link/complete      { token }                    the click on the page that the link opens
 *   POST /auth/phone/exchange     { code, verifier }           the phone's session after Google
 *   GET  /auth/session                                         the person, their organizations, the session
 *   POST /auth/organization       { org_id }                   the switcher
 *   POST /auth/sign-out           { everywhere }
 *   POST /auth/invitation         { token }                    what the invitation page shows
 *   POST /auth/invitation/accept  { token }
 *   POST /auth/view-as/screen     { screen }                   admin: a screen was opened inside "View as"
 *
 * The phone app has no Origin. It says `client: 'phone'`, and gets and sends its session in the open, where
 * a page of the browser has a cookie that no script can read.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { MainRole } from '@superseo/api-contract/manifest/access';
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { PersonCaller, PortCall, RateLimit, SupportCaller } from '@superseo/api-contract/ports';
import { idSchema } from '@superseo/api-contract/primitives';
import { isAdminScreen, isMainScreen } from '@superseo/api-contract/screens';
import { type JsonObject, json, type Trx } from '@superseo/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { databaseCaller, namedBy } from '../pipeline/who.ts';
import { callerOf, refused, sendAnswer } from '../server/operations.ts';
import { bearerOf, checkSameApp, cookieOf, sessionCookie } from '../server/security.ts';
import { type Api, definePlugin, type Plugin } from '../wiring/define.ts';
import { linkPage, openAfter, phoneReturn, signInPage } from './addresses.ts';
import { createBetterAuthProver, linkLastsMs, stateCookie } from './better-auth.ts';
import { endLinkCookie, endSessionCookie, linkCookie, setLinkCookie, setSessionCookie } from './cookies.ts';
import { deviceName } from './device-name.ts';
import { createGoogleAccounts } from './google.ts';
import { acceptInvitation, invitationOf } from './invitations.ts';
import { createLinkTokens, isBrowserKey, newBrowserKey } from './link-token.ts';
import { createBrevoMailer } from './mail/brevo.ts';
import type { Mailer } from './mail/mailer.ts';
import { signInMail } from './mail/messages.ts';
import { networkOf } from './network.ts';
import type { Proof } from './prover.ts';
import {
  createSessions,
  type OpenedSession,
  type SessionOwner,
  SignInRefused,
  sessionLasts,
} from './sessions.ts';
import { noteViewAsScreen } from './view-as.ts';

const hour = 3_600_000;
/** Chapter 24 section 14: sign-in with Google and emailed links together. */
const perAddress: RateLimit = { name: 'sign-ins for one address', amount: 5, per_ms: hour };
const perNetwork: RateLimit = { name: 'sign-ins from one network', amount: 20, per_ms: hour };
/**
 * The second half of a sign-in, one count for each way, so that a sign-in from start to end takes one of each.
 * They are counted before the work: whoever sends the same Google state or a made-up token again and again
 * reaches this limit, and with it the security event.
 */
const finishing = (way: string): RateLimit => ({
  name: `tries to finish a sign-in ${way} from one network`,
  amount: perNetwork.amount,
  per_ms: hour,
});
const finishingGoogle = finishing('with Google');
const finishingLink = finishing('with a link');
const finishingPhone = finishing('on a phone');
/** Before this the page does not offer "Send again". */
const againAfterMs = 60_000;
const freshMs = 10 * 60_000;
/** How long the phone app has to come for its session. */
const exchangeSeconds = 60;

const next = z.string().max(2000).optional();
const client = z.literal('phone').optional();
const deviceNameField = z.string().trim().min(1).max(80).optional();
/** SHA-256 of a verifier that only the phone app holds, as in PKCE. */
const challengeField = z.string().regex(/^[\w-]{43}$/);
const tokenField = z.string().min(1).max(400);

const bodies = {
  googleStart: z.strictObject({ next }),
  link: z.strictObject({ email: z.email().max(254), next, client }),
  linkComplete: z.strictObject({
    token: tokenField,
    next,
    client,
    device_key: z.string().optional(),
    device_name: deviceNameField,
  }),
  exchange: z.strictObject({
    code: tokenField,
    verifier: z.string().regex(/^[\w.~-]{43,128}$/),
    device_name: deviceNameField,
  }),
  organization: z.strictObject({ org_id: idSchema }),
  organizationOf: z.strictObject({ id: idSchema }),
  signOut: z.strictObject({ everywhere: z.boolean().default(false) }),
  invitation: z.strictObject({ token: tokenField }),
  screen: z.strictObject({ screen: z.string() }),
};

/** What the browser holds, sealed, while the person is at Google. */
const carriedSchema = z.strictObject({ next, challenge: challengeField.optional() });

const waitingSchema = z.object({
  challenge: z.string(),
  proof: z.object({
    method: z.literal('google'),
    email: z.string(),
    name: z.string(),
    google: z.object({ sub: z.string(), runs_mailbox: z.boolean() }),
  }),
});

function read<Schema extends z.ZodType>(schema: Schema, body: unknown): z.output<Schema> {
  const parsed = schema.safeParse(body ?? {});
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const at = issue?.code === 'unrecognized_keys' ? issue.keys[0] : issue?.path.join('.');
  throw refuse.invalid(at || 'body', issue?.message ?? 'The body is wrong.');
}

const ok = (reply: FastifyReply, data: unknown): FastifyReply => sendAnswer(reply, { status: 'ok', data });

export interface AuthPluginOptions {
  /** In place of the mail service: a test gives a fake. */
  readonly mailer?: Mailer;
}

export function createAuthPlugin(options: AuthPluginOptions = {}): Plugin {
  return definePlugin({
    routes: ['sign_in'],
    async register(app, api) {
      const mailer =
        options.mailer ??
        createBrevoMailer({
          key: api.config.secret('MAIL_KEY_FILE'),
          from: api.config.values.MAIL_FROM,
          fetch: api.fetch,
        });
      registerRoutes(app, api, mailer);
    },
  });
}

export default createAuthPlugin();

function registerRoutes(app: FastifyInstance, api: Api, mailer: Mailer): void {
  const { server, config, clock, database, redis } = api;
  const { appOrigin, apiOrigin } = config;
  const keyFor = (use: string) =>
    createHmac('sha256', config.secret('SESSION_SECRET_FILE')).update(`${use} ${server}`).digest('base64url');

  const links = createLinkTokens({ server, secret: keyFor('sign-in link') });
  const sessions = createSessions({ server, database, clock, ids: api.ids });
  const prover = createBetterAuthProver({
    server,
    apiOrigin,
    secret: keyFor('sign-in state'),
    googleClientId: config.values.SIGNIN_GOOGLE_CLIENT,
    google: createGoogleAccounts({
      clientId: config.values.SIGNIN_GOOGLE_CLIENT,
      clientSecret: config.secret('SIGNIN_GOOGLE_SECRET_FILE'),
      fetch: api.fetch,
      clock,
    }),
    store: redis,
    log: api.log,
  });

  /** Throws unless the request comes from the app's own page, or from the phone app. */
  function fromApp(request: FastifyRequest, phone: boolean): void {
    if (!phone) {
      checkSameApp(request, appOrigin, true);
      return;
    }
    if (server === 'admin') throw refuse.invalid('client', 'The admin app has no phone app.');
    // Every browser names the page that posts.
    if (request.headers.origin !== undefined) {
      throw refuse.invalid('client', 'A page of the browser signs in with a cookie.');
    }
  }

  /** The session of the person who calls, in the page or on the phone. */
  async function personOf(
    request: FastifyRequest,
    changes: boolean,
  ): Promise<(PersonCaller | SupportCaller) & { sessionId: string }> {
    const caller = await callerOf(request, api, changes, true, false);
    if ((caller.kind !== 'person' && caller.kind !== 'support') || caller.sessionId === null) {
      throw refuse.never({ text: 'A person does this in the page.', screen: 'SignIn' });
    }
    return { ...caller, sessionId: caller.sessionId };
  }

  const ownerOf = (caller: PersonCaller & { sessionId: string }): SessionOwner => ({
    identityId: caller.identityId,
    sessionId: caller.sessionId,
    name: caller.name,
    channel: caller.channel === 'phone' ? 'phone' : 'app',
    orgId: caller.orgId,
    membershipId: caller.membershipId,
  });

  async function person(request: FastifyRequest, changes: boolean) {
    const caller = await personOf(request, changes);
    if (caller.kind !== 'person') {
      throw refuse.never({ text: 'End the "View as" session first.', screen: 'AdminSupport' });
    }
    return caller;
  }

  async function takeRate(limit: RateLimit, who: string): Promise<void> {
    const taken = await api.ports.rates.take(limit, who);
    if (taken.ok) return;
    // Once an hour for each: whoever keeps trying does not fill the table.
    const key = createHash('sha256').update(`${limit.name} ${who}`).digest('base64url');
    if ((await redis.set(`sign-in:${server}:told:${key}`, '1', 'PX', hour, 'NX')) === 'OK') {
      await database.transaction({ kind: 'job', app: server === 'main' ? 'app' : 'admin' }, (trx) =>
        trx.insertInto('security_events').values({ org_id: null, kind: 'failed_sign_ins' }).execute(),
      );
    }
    throw refuse.limit(`Too many ${limit.name}. Try again after the time given.`, taken.retry_at);
  }

  /** What the sign-in page is told of a refusal that ends a redirect. Undefined: this is no such refusal. */
  function errorQuery(error: unknown): { error: string; retry_at?: string } | undefined {
    if (error instanceof SignInRefused) return { error: error.key };
    if (!(error instanceof RefusedError) || error.refusal.reason !== 'limit') return undefined;
    const retry_at = error.refusal.next?.retry_at;
    return { error: 'too_many_tries', ...(retry_at === undefined ? {} : { retry_at }) };
  }
  const phonePage = (query: Readonly<Record<string, string>>): string =>
    `${phoneReturn}?${new URLSearchParams(query)}`;

  /** A refusal is an answer. One of the missing sign-in has the code 401, as for an operation. */
  function answers(handler: (request: FastifyRequest, reply: FastifyReply) => Promise<FastifyReply>) {
    return async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
      try {
        return await handler(request, reply);
      } catch (error) {
        if (!(error instanceof RefusedError)) throw error;
        const isSignIn =
          error.refusal.reason === 'expired' &&
          error.refusal.next?.screen === 'SignIn' &&
          !(error instanceof SignInRefused);
        const answer = refused(error);
        return isSignIn ? reply.code(401).send(answer) : sendAnswer(reply, answer);
      }
    };
  }

  function giveSession(
    reply: FastifyReply,
    opened: OpenedSession,
    more: { phone: boolean; next: string | undefined },
  ): FastifyReply {
    if (more.phone) return ok(reply, { session: opened.value, expires_at: opened.expiresAt.toISOString() });
    reply.header('set-cookie', [
      setSessionCookie(server, opened.value, sessionLasts[server].wholeMs),
      endLinkCookie(server),
    ]);
    return ok(reply, { open: openAfter(more.next, config) });
  }

  // ---------------------------------------------------------------------------------------------- Google

  app.post(
    '/auth/google/start',
    answers(async (request, reply) => {
      fromApp(request, false);
      const body = read(bodies.googleStart, request.body);
      await takeRate(perNetwork, networkOf(request.ip));
      const { url, cookies } = await prover.startGoogle(JSON.stringify({ next: body.next }));
      return ok(reply.header('set-cookie', [...cookies]), { url });
    }),
  );

  if (server === 'main') {
    app.get(
      '/auth/google/phone',
      answers(async (request, reply) => {
        const { challenge } = read(z.strictObject({ challenge: challengeField }), request.query);
        try {
          await takeRate(perNetwork, networkOf(request.ip));
        } catch (error) {
          const query = errorQuery(error);
          if (query === undefined) throw error;
          return reply.redirect(phonePage(query), 303);
        }
        const { url, cookies } = await prover.startGoogle(JSON.stringify({ challenge }));
        return reply.header('set-cookie', [...cookies]).redirect(url, 303);
      }),
    );
    app.post(
      '/auth/phone/exchange',
      answers(async (request, reply) => {
        fromApp(request, true);
        const body = read(bodies.exchange, request.body);
        await takeRate(finishingPhone, networkOf(request.ip));
        // The code is used up by the first who brings it, right or wrong.
        const held = await redis.getdel(`sign-in:main:phone:${body.code}`);
        const waiting = held === null ? undefined : waitingSchema.parse(JSON.parse(held));
        const challenge = createHash('sha256').update(body.verifier).digest('base64url');
        if (waiting === undefined || waiting.challenge !== challenge) {
          throw refuse.expired('This sign-in is over. Start it again.');
        }
        return giveSession(reply, await openPhone(request, waiting.proof, body.device_name), {
          phone: true,
          next: undefined,
        });
      }),
    );
  }

  const openPhone = (request: FastifyRequest, proof: Proof, name: string | undefined) =>
    sessions.open({
      proof,
      kind: 'phone',
      deviceName: name ?? 'A phone',
      before: bearerOf(request),
    });
  const openBrowser = (request: FastifyRequest, proof: Proof) =>
    sessions.open({
      proof,
      kind: 'browser',
      deviceName: deviceName(request.headers['user-agent']),
      before: cookieOf(request, sessionCookie(server)),
    });

  app.get('/auth/callback/google', async (request, reply) => {
    try {
      await takeRate(finishingGoogle, networkOf(request.ip));
    } catch (error) {
      const query = errorQuery(error);
      if (query === undefined) throw error;
      return reply.redirect(signInPage(appOrigin, query), 303);
    }
    // Only this one of the browser's cookies is for the library.
    const held = cookieOf(request, stateCookie(server));
    const outcome = await prover.finishGoogle(
      new URL(request.url, apiOrigin).href,
      held === undefined ? '' : `${stateCookie(server)}=${held}`,
    );
    const carried = carriedSchema.safeParse(outcome.carried === null ? {} : JSON.parse(outcome.carried)).data;
    const phone = carried?.challenge;
    const back = (query: Readonly<Record<string, string>>): string => {
      if (phone === undefined) return signInPage(appOrigin, { next: carried?.next, ...query });
      return phonePage(query);
    };
    reply.header('set-cookie', [...outcome.cookies]);
    if (!outcome.ok) {
      // The key alone: what Google wrote beside it is not shown as if we had said it.
      const detail = outcome.error.replace(/[^\w-]/g, '').slice(0, 60);
      api.log.info({ error: detail }, 'A Google sign-in was not completed');
      return reply.redirect(back({ error: 'google_refused', detail }), 303);
    }
    try {
      await takeRate(perAddress, outcome.proof.email);
      if (phone !== undefined) {
        const code = randomBytes(32).toString('base64url');
        const waiting = JSON.stringify({ challenge: phone, proof: outcome.proof });
        await redis.set(`sign-in:main:phone:${code}`, waiting, 'EX', exchangeSeconds);
        return reply.redirect(back({ code }), 303);
      }
      const opened = await openBrowser(request, outcome.proof);
      reply.header('set-cookie', setSessionCookie(server, opened.value, sessionLasts[server].wholeMs));
      return reply.redirect(openAfter(carried?.next, config), 303);
    } catch (error) {
      const query = errorQuery(error);
      if (query === undefined) throw error;
      return reply.redirect(back({ ...query }), 303);
    }
  });

  // --------------------------------------------------------------------------------------- the emailed link

  const leaving = new Set<Promise<void>>();
  app.addHook('onClose', async () => {
    await Promise.all(leaving);
  });

  app.post(
    '/auth/link',
    answers(async (request, reply) => {
      const body = read(bodies.link, request.body);
      const phone = body.client === 'phone';
      fromApp(request, phone);
      const email = body.email.toLowerCase();
      await takeRate(perNetwork, networkOf(request.ip));
      await takeRate(perAddress, email);

      const now = clock.now();
      const held = phone ? undefined : cookieOf(request, linkCookie(server));
      // The same key while it lasts, so that the link before this one still works in this browser.
      const browserKey = isBrowserKey(held) ? held : newBrowserKey();
      const send = async (): Promise<void> => {
        const token = links.make(browserKey, now);
        await prover.keepLink(email, token);
        const url = linkPage(appOrigin, { token, next: body.next });
        const key = `sign-in-${createHash('sha256').update(token).digest('hex')}`;
        const { message_id } = await mailer.send(signInMail({ to: email, url, app: server, key }));
        api.log.info({ message_id }, 'A sign-in link was sent');
      };
      if (server === 'main') {
        try {
          await send();
        } catch (error) {
          api.log.error({ error }, 'A sign-in link was not sent');
          throw refuse.paused('The mail with the link did not leave. Try again, or continue with Google.');
        }
      } else {
        // The answer does not say who works here, in its words or in its time.
        const work = sessions
          .isWelcome(email)
          .then((welcome) => (welcome ? send() : undefined))
          .catch((error: unknown) => api.log.error({ error }, 'A sign-in link was not sent'))
          .finally(() => leaving.delete(work));
        leaving.add(work);
      }
      if (!phone) reply.header('set-cookie', setLinkCookie(server, browserKey, linkLastsMs));
      const after = (ms: number) => new Date(now.getTime() + ms).toISOString();
      return ok(reply, {
        email,
        sent_at: now.toISOString(),
        send_again_at: after(againAfterMs),
        expires_at: after(linkLastsMs),
        ...(phone ? { device_key: browserKey } : {}),
      });
    }),
  );

  app.post(
    '/auth/link/complete',
    answers(async (request, reply) => {
      const body = read(bodies.linkComplete, request.body);
      const phone = body.client === 'phone';
      fromApp(request, phone);
      await takeRate(finishingLink, networkOf(request.ip));
      const browserKey = phone ? body.device_key : cookieOf(request, linkCookie(server));
      const over = () => refuse.expired('This link no longer works. Ask for a new one.');
      const checked = links.check(body.token, browserKey, clock.now());
      if (checked === 'other_browser') {
        throw refuse.state(
          'a link of another browser',
          'Nobody was signed in. Open the link in the browser that asked for it, or ask for a new one here.',
        );
      }
      if (checked === 'old') throw over();
      const proof = await prover.useLink(body.token);
      if (proof === undefined) throw over();
      const opened = phone
        ? await openPhone(request, proof, body.device_name)
        : await openBrowser(request, proof);
      return giveSession(reply, opened, { phone, next: body.next });
    }),
  );

  // ------------------------------------------------------------------------------------------- the session

  app.get(
    '/auth/session',
    answers(async (request, reply) => {
      const caller = await personOf(request, false);
      const organizations = await sessions.organizations(caller.identityId);
      const until = caller.signedInAt.getTime() + freshMs;
      return ok(reply, {
        person: { identity_id: caller.identityId, name: caller.name },
        session_id: caller.sessionId,
        role: caller.role,
        org_id: caller.orgId,
        organizations,
        signed_in_at: caller.signedInAt.toISOString(),
        /** Until then an act that needs a fresh sign-in needs no new one. */
        fresh_until: new Date(until).toISOString(),
        view_as:
          caller.kind === 'support' ? { id: caller.supportSessionId, may_write: caller.mayWrite } : null,
        ...(server === 'main' ? { checks_organization: true as const } : {}),
      });
    }),
  );

  app.post(
    '/auth/sign-out',
    answers(async (request, reply) => {
      const { everywhere } = read(bodies.signOut, request.body);
      reply.header('set-cookie', endSessionCookie(server));
      try {
        const caller = await person(request, true);
        return ok(reply, { ended: await sessions.end(ownerOf(caller), everywhere) });
      } catch (error) {
        // Whoever has no session any more is signed out: the cookie goes too.
        if (error instanceof RefusedError && error.refusal.reason === 'expired')
          return ok(reply, { ended: 0 });
        reply.removeHeader('set-cookie');
        throw error;
      }
    }),
  );

  if (server === 'admin') {
    app.post(
      '/auth/view-as/screen',
      answers(async (request, reply) => {
        const caller = await personOf(request, true);
        const { screen } = read(bodies.screen, request.body);
        if (!isAdminScreen(screen) && !isMainScreen(screen))
          throw refuse.invalid('screen', 'There is no such screen.');
        await database.transaction(databaseCaller(caller, caller.orgId), (trx) =>
          noteViewAsScreen({ trx, caller }, screen),
        );
        return ok(reply, { noted: true });
      }),
    );
    return;
  }

  app.post(
    '/auth/organization',
    answers(async (request, reply) => {
      const caller = await person(request, true);
      const { org_id } = read(bodies.organization, request.body);
      return ok(reply, { organization: await sessions.switchTo(ownerOf(caller), org_id) });
    }),
  );

  app.post(
    '/auth/organization/of',
    answers(async (request, reply) => {
      const caller = await person(request, true);
      const { id } = read(bodies.organizationOf, request.body);
      const organizations = await sessions.organizations(caller.identityId);
      for (const org of organizations) {
        const scoped: PersonCaller = {
          ...caller,
          orgId: org.org_id,
          membershipId: org.membership_id,
          role: org.role as MainRole,
        };
        const found = await database.transaction(
          databaseCaller(scoped, org.org_id),
          (trx) => hasPathRecord(trx, org.org_id, id),
          { readOnly: true },
        );
        if (found) return ok(reply, { org_id: org.org_id });
      }
      return ok(reply, { org_id: null });
    }),
  );

  // ---------------------------------------------------------------------------------------- the invitation

  const findInvitation = (token: string) =>
    database.transaction({ kind: 'person', app: 'app' }, (trx) => invitationOf(trx, token, clock.now()), {
      readOnly: true,
    });

  app.post(
    '/auth/invitation',
    answers(async (request, reply) => {
      fromApp(request, request.headers.origin === undefined && bearerOf(request) !== undefined);
      const { token } = read(bodies.invitation, request.body);
      const found = await findInvitation(token);
      if (found === undefined) throw refuse.expired('This invitation no longer works. Ask for a new one.');
      const { org_name, email, role, state, expires_at } = found;
      return ok(reply, { org_name, email, role, state, expires_at: expires_at.toISOString() });
    }),
  );

  app.post(
    '/auth/invitation/accept',
    answers(async (request, reply) => {
      const caller = await person(request, true);
      const { token } = read(bodies.invitation, request.body);
      const found = await findInvitation(token);
      if (found === undefined) throw refuse.expired('This invitation no longer works. Ask for a new one.');
      const { org_id } = found;
      const joined = await database.transaction(databaseCaller(caller, org_id), async (trx) => {
        const port = portCall(trx, caller, org_id);
        const accepted = await acceptInvitation(
          {
            trx,
            caller,
            now: clock.now(),
            ids: api.ids,
            transition: (change) => api.ports.machines.transition(port, change),
          },
          token,
        );
        await logAccept(trx, caller, { ...accepted, invitation_id: found.id });
        return accepted;
      });
      return ok(reply, { organization: joined, open: openAfter(undefined, config) });
    }),
  );

  /** The machine names no event for an invitation, and a queued job is not part of accepting one. */
  const portCall = (trx: Trx, caller: PersonCaller, orgId: string): PortCall<Trx> => ({
    trx,
    caller,
    operation: 'member.invite_accept',
    orgId,
    clock,
    ids: api.ids,
    async emit(event) {
      throw new Error(`Accepting an invitation writes no ${event.name}`);
    },
    async enqueue(job) {
      throw new Error(`Accepting an invitation queues no ${job.kind}`);
    },
  });

  async function logAccept(
    trx: Trx,
    caller: PersonCaller,
    done: { org_id: string; membership_id: string; role: string; invitation_id: string },
  ): Promise<void> {
    await trx
      .insertInto('audit_log')
      .values({
        ...namedBy(caller),
        org_id: done.org_id,
        operation: 'member.invite_accept',
        effect: 'WRITE',
        record_kind: 'invitation',
        record_id: done.invitation_id,
        channel: caller.channel,
        membership_id: done.membership_id,
        outcome: 'ok',
        details: json({ role: done.role } satisfies JsonObject),
      })
      .execute();
  }
}

/** Whether `id` exists in any organization-scoped table reachable by a main-screen path parameter. */
async function hasPathRecord(trx: Trx, orgId: string, id: string): Promise<boolean> {
  const { rows } = await sql<{ found: boolean }>`
    select exists (
      select 1 from approvals where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from drafts where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from mail_threads where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from chat_threads where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from standing_approvals where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from plan_items where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from campaigns where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from prompts where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from opportunities where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from placements where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from leads where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from sequences where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from insights where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from revisions where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from org_lessons where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from runs where org_id = ${orgId}::uuid and id = ${id}::uuid
      union all select 1 from browser_sessions where org_id = ${orgId}::uuid and id = ${id}::uuid
    ) as found`.execute(trx);
  return rows[0]?.found === true;
}
