/** Every line of the registry as a route: READ is GET, WRITE and DANGER are POST. */
import {
  backgroundHeader,
  charactersHeader,
  decodeQuery,
  isBuiltContract,
  otherRoutes,
  partHeader,
  RefusedError,
  refuse,
} from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import {
  type Answer,
  formatTraceparent,
  parseTraceparent,
  type RefusalReason,
} from '@superseo/api-contract/primitives';
import {
  type AnyLocale,
  defaultLocale,
  isAnyLocale,
  localizeRefusal,
  parseAcceptLanguage,
  pseudoLocale,
  resolveAnyLocale,
} from '@superseo/i18n';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { touch } from '../oauth/index.ts';
import { type CallRequest, UnbuiltOperationError } from '../pipeline/run.ts';
import type { AnswerSize } from '../pipeline/size.ts';
import { currentApiSpan } from '../telemetry/index.ts';
import type { Api } from '../wiring/define.ts';
import { UnbuiltPartError } from '../wiring/unbuilt.ts';
import { setRequestMeta } from './metrics.ts';
import {
  bearerOf,
  checkSameApp,
  cookieOf,
  organizationHeader,
  sessionCookie,
  supportHeader,
} from './security.ts';

/** The body of every answer is the envelope. The code only says the same to whatever stands between. */
const refusedCodes: Readonly<Record<RefusalReason, number>> = {
  level: 403,
  role: 403,
  never: 403,
  scope: 403,
  not_found: 404,
  invalid: 400,
  state: 409,
  guardrail: 409,
  expired: 410,
  limit: 429,
  budget: 402,
  switch: 503,
};

export function sendAnswer(reply: FastifyReply, answer: Answer<unknown>): FastifyReply {
  if (answer.status === 'refused') {
    const retryAt = answer.refusal.next?.retry_at;
    if (retryAt !== undefined) reply.header('retry-after', new Date(retryAt).toUTCString());
    return reply.code(refusedCodes[answer.refusal.reason]).send(answer);
  }
  return reply.code(answer.status === 'pending_approval' ? 202 : 200).send(answer);
}

export const refused = (error: RefusedError): Answer<never> => ({
  status: 'refused',
  refusal: error.refusal,
});

/**
 * Resolves the locale for a person-facing HTTP refusal. MCP callers, agent tokens, and background jobs
 * stay in English per `docs/design/05-apps.md` §7.
 */
async function refusalLocale(
  request: FastifyRequest,
  api: Api,
  caller: ApiCaller | null,
  reason: RefusalReason,
): Promise<AnyLocale> {
  if (caller !== null && caller.kind !== 'person' && caller.kind !== 'support') return defaultLocale;
  if (caller === null && bearerOf(request) !== undefined) return defaultLocale;
  const headerLocale = resolveAnyLocale(...parseAcceptLanguage(request.headers['accept-language']));
  if (headerLocale === pseudoLocale.key) return pseudoLocale.key;
  // Skip the identities lookup on rate-limit refusals so 429 floods cannot amplify DB load.
  if (reason === 'limit') return headerLocale;
  if (caller !== null) {
    const app = api.server === 'main' ? 'app' : 'admin';
    const row = await api.database.transaction(
      { kind: 'person', app, identityId: caller.identityId },
      (trx) =>
        trx.selectFrom('identities').select('locale').where('id', '=', caller.identityId).executeTakeFirst(),
      { readOnly: true },
    );
    const saved = row?.locale?.trim().toLowerCase();
    if (saved !== undefined && saved !== '') {
      const resolved = resolveAnyLocale(saved);
      if (resolved !== defaultLocale || isAnyLocale(saved)) return resolved;
    }
  }
  return headerLocale;
}

async function sendLocalizedRefusal(
  request: FastifyRequest,
  reply: FastifyReply,
  api: Api,
  caller: ApiCaller | null,
  answer: Answer<unknown>,
): Promise<FastifyReply> {
  if (answer.status !== 'refused') return sendAnswer(reply, answer);
  const locale = await refusalLocale(request, api, caller, answer.refusal.reason);
  if (locale === defaultLocale) return sendAnswer(reply, answer);
  return sendAnswer(reply, { ...answer, refusal: localizeRefusal(locale, answer.refusal) });
}

function checkSessionOrganization(
  request: FastifyRequest,
  api: Api,
  caller: ApiCaller,
  checksOrganization: boolean,
): ApiCaller {
  if (
    !checksOrganization ||
    api.server !== 'main' ||
    (caller.kind !== 'person' && caller.kind !== 'support')
  ) {
    return caller;
  }
  const expected = request.headers[organizationHeader];
  if (expected === undefined) return caller;
  if (typeof expected !== 'string' || expected !== caller.orgId) {
    throw new RefusedError({
      reason: 'state',
      needs: 'organization',
      next: { text: 'This session is now in another organization.' },
    });
  }
  return caller;
}

/**
 * The caller of a request to an operation: the page by its cookie, the phone by its session as a bearer, or
 * a script by its token. A connector's own token is good at /mcp alone, which is what it was issued for.
 * Throws a refusal. Without a caller the answer has the code 401.
 *
 * `byPerson` is false for a request that a page makes by itself. The page marks its others with a header. Such
 * a request needs a session that is alive, and does not keep it so.
 */
export async function callerOf(
  request: FastifyRequest,
  api: Api,
  changes: boolean,
  byPerson = true,
  checksOrganization = true,
): Promise<ApiCaller> {
  const counts = byPerson && request.headers[backgroundHeader] !== '1';
  const support = request.headers[supportHeader];
  const supportSessionId = typeof support === 'string' ? support : undefined;
  const bearer = bearerOf(request);
  if (bearer !== undefined) {
    const caller = await api.identify({ kind: 'token', value: bearer }).catch(async (error: unknown) => {
      if (!(error instanceof RefusedError)) throw error;
      return api.identify({ kind: 'session', value: bearer }, { counts });
    });
    if (caller.kind === 'person' && caller.channel === 'phone') {
      return checkSessionOrganization(request, api, caller, checksOrganization);
    }
    if (caller.kind === 'person_agent' && caller.loginId === null) {
      await touch(api, caller);
      return caller;
    }
    throw refuse.expired('This token is not good here.');
  }
  const cookie = cookieOf(request, sessionCookie(api.server));
  if (cookie === undefined) throw refuse.expired('Sign in first.', { screen: 'SignIn' });
  checkSameApp(request, api.config.appOrigin, changes);
  const caller = await api.identify({ kind: 'session', value: cookie }, { supportSessionId, counts });
  return checkSessionOrganization(request, api, caller, checksOrganization);
}

const bodySchema = z.strictObject({
  input: z.record(z.string(), z.unknown()).default({}),
  idempotency_key: z.string().optional(),
  confirm: z.boolean().optional(),
});

/** The two headers of an agent's token. Throws a refusal. */
function sizeOf(request: FastifyRequest): AnswerSize {
  const numberIn = (header: string): number | undefined => {
    const value = request.headers[header];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !/^[1-9]\d{0,8}$/.test(value)) {
      throw refuse.invalid(header, 'A whole number, 1 or more.');
    }
    return Number(value);
  };
  return { characters: numberIn(charactersHeader), part: numberIn(partHeader), partHeader };
}

type Asked = Pick<CallRequest, 'input' | 'confirm' | 'idempotencyKey'>;

/** What a change says in its body. Throws a refusal. */
function changeIn(body: unknown): Asked {
  const read = bodySchema.safeParse(body ?? {});
  if (!read.success) {
    const issue = read.error.issues[0];
    const at = issue?.code === 'unrecognized_keys' ? issue.keys[0] : issue?.path.join('.');
    throw refuse.invalid(at || 'body', issue?.message ?? 'The body is wrong.');
  }
  const { input, confirm, idempotency_key } = read.data;
  return { input, confirm, idempotencyKey: idempotency_key };
}

/** What the page sends in answer to an agent, or by itself, and never because the person acted. */
const sentByThePage: ReadonlySet<string> = new Set([
  'gui.view_register',
  'gui.view_state_put',
  'gui.view_result_post',
]);

export function registerOperations(app: FastifyInstance, api: Api): void {
  for (const { entry, method, path } of api.routes.routes) {
    const changes = entry.effect !== 'READ';

    /** `read` says what is asked. What it cannot read is refused by the pipeline, with its limits and logs. */
    async function answer(
      request: FastifyRequest,
      reply: FastifyReply,
      read: () => Promise<Asked>,
    ): Promise<FastifyReply> {
      let caller: ApiCaller;
      try {
        caller = await callerOf(request, api, changes, !sentByThePage.has(entry.name));
      } catch (error) {
        if (!(error instanceof RefusedError)) throw error;
        setRequestMeta(request, { operation: entry.name, callerKind: null, orgId: null });
        const locale = await refusalLocale(request, api, null, error.refusal.reason);
        const no = refused(error);
        const answerBody =
          locale === defaultLocale
            ? no
            : { status: 'refused' as const, refusal: localizeRefusal(locale, error.refusal) };
        return error.refusal.reason === 'expired'
          ? reply.code(401).send(answerBody)
          : sendAnswer(reply, answerBody);
      }
      setRequestMeta(request, { operation: entry.name, callerKind: caller.kind, orgId: caller.orgId });
      let asked: Asked & AnswerSize & Pick<CallRequest, 'malformed'>;
      try {
        asked = { ...sizeOf(request), ...(await read()) };
      } catch (error) {
        if (!(error instanceof RefusedError)) throw error;
        asked = { input: {}, malformed: error };
      }
      const parsedTrace = parseTraceparent(request.headers.traceparent);
      const traceContext =
        currentApiSpan() === undefined && parsedTrace !== null ? formatTraceparent(parsedTrace) : undefined;
      return sendLocalizedRefusal(
        request,
        reply,
        api,
        caller,
        await api.pipeline.call({
          operation: entry.name,
          caller,
          ...asked,
          ...(traceContext === undefined ? {} : { traceContext }),
        }),
      );
    }

    app.route({
      method,
      url: path,
      handler: (request, reply) =>
        answer(request, reply, async () => {
          if (changes) return changeIn(request.body);
          const { contract } = await api.routes.load(entry);
          const query = request.query as Record<string, string | string[] | undefined>;
          return { input: isBuiltContract(contract) ? decodeQuery(contract.input, query) : query };
        }),
      // A body that is no JSON, or too long, never reaches the handler. It counts as a call all the same.
      async errorHandler(error, request, reply) {
        if (!error.code?.startsWith('FST_ERR_CTP') && !(error instanceof SyntaxError)) throw error;
        await answer(request, reply, async () => {
          throw refuse.invalid('body', error.message);
        });
      },
    });
  }
}

/** On a server of the release `development`: an address that nobody has built says so. */
export function registerUnbuilt(app: FastifyInstance, keys: readonly string[]): void {
  for (const { key, path, methods } of otherRoutes) {
    if (!keys.includes(key)) continue;
    app.route({
      // The HEAD of a GET route is made by the server itself.
      method: methods.filter((method) => method !== 'HEAD'),
      url: path,
      handler() {
        throw new UnbuiltPartError(`The route ${key}`);
      },
    });
  }
}

/** The answers to what is no operation, and to a fault. */
export function registerFaults(app: FastifyInstance, api: Api): void {
  app.setNotFoundHandler((request, reply) =>
    sendLocalizedRefusal(request, reply, api, null, {
      status: 'refused',
      refusal: { reason: 'not_found', next: { text: 'There is no such address.' } },
    }),
  );
  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof RefusedError) return sendLocalizedRefusal(request, reply, api, null, refused(error));
    if (error instanceof UnbuiltPartError) {
      return reply.code(501).send({ error: 'unbuilt', part: error.part, request_id: request.id });
    }
    if (error instanceof UnbuiltOperationError) {
      return reply.code(501).send({ error: 'unbuilt', operation: error.operation, request_id: request.id });
    }
    const code = error.statusCode ?? 500;
    if (code >= 400 && code < 500) {
      return sendLocalizedRefusal(
        request,
        reply,
        api,
        null,
        refused(refuse.invalid('body', error.message)),
      ).then((sent) => sent.code(code));
    }
    api.log.error({ error, request_id: request.id }, 'A request failed');
    return reply.code(500).send({ error: 'internal', request_id: request.id });
  });
}
