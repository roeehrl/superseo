/**
 * The address a coding agent opens in the person's browser. It keeps what the client asked for, shows the
 * approval page to the person who is signed in, and sends their answer back to the client. Chapter 24
 * section 5, chapter 18b section 4.2.
 */
import {
  type AdminRole,
  type LoginLevel,
  loginLevelSchema,
  type MainRole,
} from '@superseo/api-contract/manifest/access';
import { nearestPath, RefusedError, refuse } from '@superseo/api-contract/ops';
import type { PersonCaller } from '@superseo/api-contract/ports';
import { idSchema, type Refusal } from '@superseo/api-contract/primitives';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { networkOf } from '../auth/network.ts';
import { databaseCaller } from '../pipeline/who.ts';
import { cookieOf, sessionCookie } from '../server/security.ts';
import type { Api } from '../wiring/define.ts';
import { isLocal, isReturnAddress, isThisServer, resourceOf, sameAddress, withAnswer } from './addresses.ts';
import type { Clients } from './clients.ts';
import { OauthError } from './error.ts';
import type { Grants, LoginRequest } from './grants.ts';
import { levelAsked, levelsFor } from './levels.ts';
import { isFresh } from './logins.ts';
import { approvalPage, type Look, messagePage, noOrganizationPage, type Place } from './page.ts';
import { pagePolicy } from './style.ts';
import { isChallenge } from './values.ts';
import { words } from './words.ts';

export const perAddress = (name: string) => ({ name, amount: 30, per_ms: 60_000 });
const pageLimit = perAddress('agent sign-ins from one network address');

const path = '/oauth/authorize';

export type Fields = Readonly<Record<string, string>>;

/** A field that is there twice could be read one way here and another way elsewhere, so it is refused. */
export function fieldsOf(source: unknown): Fields {
  const fields: Record<string, string> = {};
  if (typeof source !== 'object' || source === null) return fields;
  for (const [name, value] of Object.entries(source)) {
    if (typeof value !== 'string') throw new OauthError('invalid_request', `${name}: give it once, as text.`);
    fields[name] = value;
  }
  return fields;
}

export function registerAuthorize(
  app: FastifyInstance,
  api: Api,
  parts: { clients: Clients; grants: Grants },
) {
  const { server, config, clock } = api;
  const { clients, grants } = parts;
  const { apiOrigin, appOrigin } = config;
  const plain: Look = { server, apiOrigin, appOrigin, theme: server === 'admin' ? 'night' : 'day' };

  function sendPage(reply: FastifyReply, code: number, page: string, returnsTo: string | null = null) {
    return (
      reply
        .code(code)
        .type('text/html; charset=utf-8')
        .header('content-security-policy', pagePolicy(returnsTo))
        // With no-referrer a browser sends `Origin: null` with the form, and the answer could not be checked.
        .header('referrer-policy', 'same-origin')
        .send(page)
    );
  }

  const gone = (reply: FastifyReply) =>
    sendPage(reply, 410, messagePage(plain, { title: words.gone, text: words.goneMore }));
  const wrong = (reply: FastifyReply, detail: string, code = 400) =>
    sendPage(reply, code, messagePage(plain, { title: words.wrong, text: words.wrongMore, detail }));

  const back = (reply: FastifyReply, address: string, answer: Record<string, string | null>) =>
    reply.redirect(withAnswer(address, { ...answer, iss: apiOrigin }), 303);

  const pageOf = (request: string, organization?: string | null): string =>
    `${path}?${new URLSearchParams({ request, ...(organization == null ? {} : { organization }) })}`;

  /** The sign-in of this server's own app, which leads back to the same request. */
  function signIn(next: string, fresh: boolean): string {
    const url = new URL(nearestPath(server, 'SignIn') ?? '/sign-in', appOrigin);
    url.searchParams.set('next', `${apiOrigin}${next}`);
    if (fresh) url.searchParams.set('fresh', '1');
    return url.href;
  }

  async function underLimit(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
    const taken = await api.ports.rates.take(pageLimit, networkOf(request.ip));
    if (taken.ok) return true;
    reply.header('retry-after', taken.retry_at.toUTCString());
    sendPage(reply, 429, messagePage(plain, { title: words.tooMany, text: words.tooManyMore }));
    return false;
  }

  /**
   * The person of the browser's own session. Undefined: nobody is signed in to this server's app. An agent
   * opens this page, so only an answer on it counts as a use of the session.
   */
  async function personOf(request: FastifyRequest, counts: boolean): Promise<PersonCaller | undefined> {
    const value = cookieOf(request, sessionCookie(server));
    if (value === undefined) return undefined;
    try {
      const caller = await api.identify({ kind: 'session', value }, { channel: 'approval_page', counts });
      return caller.kind === 'person' ? caller : undefined;
    } catch (error) {
      if (error instanceof RefusedError && error.refusal.reason === 'expired') return undefined;
      throw error;
    }
  }

  /** The person, their organizations, and themselves in the one that is chosen. */
  async function standing(person: PersonCaller, wanted: string | undefined) {
    const read = await api.database.transaction(
      databaseCaller(person, null),
      async (trx) => ({
        email: (
          await trx
            .selectFrom('identities')
            .select('email')
            .where('id', '=', person.identityId)
            .executeTakeFirstOrThrow()
        ).email,
        theme:
          server === 'admin'
            ? 'night'
            : (
                await trx
                  .selectFrom('gui_prefs')
                  .select('theme')
                  .where('identity_id', '=', person.identityId)
                  .where('app', '=', 'app')
                  .executeTakeFirst()
              )?.theme,
        places:
          server === 'admin'
            ? []
            : (
                await sql<{ org_id: string; org_name: string; membership_id: string; role: MainRole }>`
                  select * from app.organizations_of_caller()`.execute(trx)
              ).rows,
      }),
      { readOnly: true },
    );
    const byId = (id: string | null | undefined) => read.places.find(({ org_id }) => org_id === id);
    // A chosen one that is not theirs is not swapped for another: the page says so by starting over.
    const chosen = wanted === undefined ? (byId(person.orgId) ?? read.places[0]) : byId(wanted);
    const caller: PersonCaller =
      server === 'admin'
        ? person
        : {
            ...person,
            orgId: chosen?.org_id ?? null,
            membershipId: chosen?.membership_id ?? null,
            role: chosen?.role ?? null,
          };
    return {
      caller,
      look: { ...plain, theme: read.theme === 'night' ? 'night' : 'day' } satisfies Look,
      viewer: { name: person.name, email: read.email },
      places: read.places.map(({ org_id, org_name, role }): Place => ({ id: org_id, name: org_name, role })),
      place: chosen === undefined ? null : { id: chosen.org_id, name: chosen.org_name, role: chosen.role },
    };
  }
  type Standing = Awaited<ReturnType<typeof standing>>;

  async function show(
    reply: FastifyReply,
    waiting: LoginRequest,
    at: Standing,
    problem: string | null = null,
  ) {
    const client = await clients.byKey(waiting.client_id);
    if (client === undefined) return gone(reply);
    const view = { ...at.look, viewer: at.viewer, client, request: waiting };
    if (server === 'main' && at.place === null) {
      return sendPage(reply, 200, noOrganizationPage(view), waiting.redirect_uri);
    }
    const now = clock.now();
    return sendPage(
      reply,
      problem === null ? 200 : 409,
      approvalPage({
        ...view,
        askedAgo: Math.floor((now.getTime() - waiting.asked_at.getTime()) / 60_000),
        places: at.places,
        place: at.place,
        levels: levelsFor(server, at.caller.role as MainRole | AdminRole | null),
        fresh: isFresh(at.caller, now),
        entries: api.routes.routes.map(({ entry }) => entry),
        signInAgain: signIn(pageOf(waiting.id), true),
        problem,
      }),
      waiting.redirect_uri,
    );
  }

  /** What a client asks for, checked and kept. Answers where the browser goes next. */
  async function begin(reply: FastifyReply, asked: Fields) {
    // A wrong client or a wrong return address is told to the person alone: there is nowhere safe to send it.
    if (asked.client_id === undefined) return wrong(reply, 'client_id is missing.');
    const client = await clients.forRequest(asked.client_id);
    const redirectUri = asked.redirect_uri;
    if (
      redirectUri === undefined ||
      !isReturnAddress(redirectUri) ||
      !client.redirect_uris.some((registered) => sameAddress(registered, redirectUri))
    ) {
      return wrong(reply, 'redirect_uri is not an address that this client registered.');
    }
    const state = asked.state ?? null;
    const refused = (code: OauthError['code'], text: string) =>
      // Before the person has said anything, a browser is sent on to their own machine and nowhere else.
      // Any site can register itself, and would have an address of this server that leads to it.
      isLocal(redirectUri)
        ? back(reply, redirectUri, { error: code, error_description: text, state })
        : wrong(reply, `${code}: ${text}`);
    if (state !== null && state.length > 2000) {
      return wrong(reply, 'state is longer than 2000 characters.');
    }
    if (asked.response_type !== 'code') {
      return refused('unsupported_response_type', 'This server gives a code: response_type=code.');
    }
    if (asked.code_challenge_method !== 'S256' || !isChallenge(asked.code_challenge)) {
      return refused('invalid_request', 'Send a PKCE code_challenge with code_challenge_method=S256.');
    }
    if (asked.resource === undefined || !isThisServer(apiOrigin, asked.resource)) {
      return refused('invalid_target', `Name this server: resource=${resourceOf(apiOrigin)}`);
    }
    const id = await grants.ask({
      client,
      requestedLevel: levelAsked(asked.scope),
      redirectUri,
      resource: resourceOf(apiOrigin),
      state,
      codeChallenge: asked.code_challenge,
    });
    return reply.redirect(pageOf(id), 303);
  }

  app.get(path, async (request, reply) => {
    if (!(await underLimit(request, reply))) return reply;
    try {
      const asked = fieldsOf(request.query);
      if (asked.request === undefined) return await begin(reply, asked);
      if (!idSchema.safeParse(asked.request).success) return gone(reply);
      const person = await personOf(request, false);
      if (person === undefined) {
        return reply.redirect(signIn(pageOf(asked.request, asked.organization), false), 303);
      }
      const waiting = await grants.waiting(asked.request, person);
      if (waiting === undefined) return gone(reply);
      const at = await standing(person, asked.organization);
      if (server === 'main' && at.place === null && at.places.length > 0) {
        return reply.redirect(pageOf(waiting.id), 303);
      }
      return await show(reply, waiting, at);
    } catch (error) {
      if (error instanceof OauthError) return wrong(reply, error.message);
      throw error;
    }
  });

  app.post(path, async (request, reply) => {
    // The cookie comes along with a form of any site, and `Origin` says which site it was. A browser sends
    // it with every form, so one without it is refused.
    if (request.headers.origin !== apiOrigin) return wrong(reply, words.notFromHere, 403);
    if (!(await underLimit(request, reply))) return reply;
    try {
      const said = fieldsOf(request.body);
      const id = said.request ?? '';
      if (!idSchema.safeParse(id).success) return gone(reply);
      const person = await personOf(request, true);
      if (person === undefined) return reply.redirect(signIn(pageOf(id, said.organization), false), 303);
      const at = await standing(person, said.organization);
      if (said.decision === 'deny') return await deny(reply, id, at);
      if (said.decision !== 'approve') return wrong(reply, words.unanswered);
      return await approve(reply, id, at, said.level);
    } catch (error) {
      if (error instanceof OauthError) return wrong(reply, error.message);
      throw error;
    }
  });

  async function deny(reply: FastifyReply, id: string, at: Standing) {
    const waiting = await grants.waiting(id, at.caller);
    if (waiting === undefined) return gone(reply);
    if (server === 'main' && at.place === null) await grants.refuseWithoutOrganization(id, at.caller);
    else {
      const answer = await api.pipeline.call({
        operation: 'mcp.login_refuse',
        input: { login_id: id },
        caller: at.caller,
        idempotencyKey: `refuse:${id}`,
      });
      if (answer.status === 'refused') return notTaken(reply, waiting, at, answer.refusal);
    }
    return back(reply, waiting.redirect_uri, {
      error: 'access_denied',
      error_description: 'The person said no.',
      state: waiting.client_state,
    });
  }

  async function approve(reply: FastifyReply, id: string, at: Standing, wanted: string | undefined) {
    const waiting = await grants.waiting(id, at.caller);
    if (waiting !== undefined) {
      if (server === 'main' && at.place === null) return show(reply, waiting, at);
      const level = loginLevelSchema.safeParse(wanted);
      if (!level.success) return show(reply, waiting, at, words.chooseLevel);
      const input: { login_id: string; level: LoginLevel } = { login_id: id, level: level.data };
      const answer = await api.pipeline.call({
        operation: 'mcp.login_approve',
        input,
        caller: at.caller,
        idempotencyKey: `approve:${id}:${level.data}`,
      });
      if (answer.status === 'refused') return notTaken(reply, waiting, at, answer.refusal);
      if (answer.status !== 'ok')
        throw refuse.state(answer.status, 'A login is approved at once or not at all.');
    }
    // A second press of the button finds the login approved, and gets a code as the first one did.
    const given = await grants.codeFor(id, at.caller, at.caller.orgId);
    if (given === undefined) return gone(reply);
    return back(reply, given.redirectUri, { code: given.code, state: given.state });
  }

  function notTaken(reply: FastifyReply, waiting: LoginRequest, at: Standing, refusal: Refusal) {
    if (refusal.reason !== 'expired') {
      return show(reply, waiting, at, refusal.next?.text ?? refusal.reason);
    }
    return refusal.next?.screen === 'SignIn'
      ? reply.redirect(signIn(pageOf(waiting.id, at.place?.id), true), 303)
      : gone(reply);
  }
}
