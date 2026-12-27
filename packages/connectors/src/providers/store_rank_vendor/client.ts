/**
 * How the rank-tracking vendor is asked. It is DataForSEO, as for the keyword data: its App Data API gives
 * the results of the App Store's own search for a term, and is paid by the task with no plan.
 *
 * It answers 200 for almost everything: what went wrong is a code in the body, one for the request and one
 * for each task in it. The account is the platform's: `login` and `password` in `provider_apps`, under
 * `store_rank_vendor`. So what the vendor refuses is ours to mend, and no customer is asked to.
 *
 * https://docs.dataforseo.com/v3/auth/ and https://docs.dataforseo.com/v3/appendix/errors/
 */
import { z } from 'zod';
import type { ConnectorContext, Credential } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind } from '../../core/errors.ts';
import type { FailedAnswer, ReadError } from '../../core/http.ts';
import { redactText } from '../../core/redact.ts';
import { kindOfCode } from '../keyword_data/client.ts';

export const provider = 'store_rank_vendor';
const endpoint = 'https://api.dataforseo.com/v3';

const accountSchema = z.object({ login: z.string().min(1), password: z.string().min(1) });

/** The account by its two parts, or as the one line `login:password`. */
export function basicOf(app: Credential): string {
  const { secret } = app;
  const cut = typeof secret === 'string' ? secret.indexOf(':') : -1;
  const parsed = accountSchema.safeParse(
    typeof secret === 'string' && cut > 0
      ? { login: secret.slice(0, cut), password: secret.slice(cut + 1).trim() }
      : app,
  );
  if (!parsed.success) {
    throw new ConnectorError('not_connected', 'The platform has no account at the rank-tracking vendor', {
      provider,
    });
  }
  const { login, password } = parsed.data;
  return `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`;
}

/** The account that is refused, held or without money is the platform's own. */
function kindOf(code: number): ConnectorErrorKind {
  const kind = kindOfCode(code);
  return kind === 'credential_refused' || kind === 'forbidden' ? 'app_refused' : kind;
}

/** For the few that are not answered with 200. */
export function readFailure({ status, body }: FailedAnswer): ReadError | null {
  const parsed = z.object({ status_code: z.int(), status_message: z.string() }).safeParse(body);
  if (parsed.success && parsed.data.status_code >= 40000) {
    const { status_code: code, status_message: message } = parsed.data;
    return { code: String(code), message, kind: kindOf(code) };
  }
  return status === 402 ? { kind: 'app_refused', message: 'The account has no money left' } : null;
}

const envelope = z.object({
  status_code: z.int(),
  status_message: z.string(),
  tasks: z
    .array(
      z.object({
        id: z.string().min(1),
        status_code: z.int(),
        status_message: z.string(),
        /** In dollars. */
        cost: z.number().nonnegative(),
        /** What was asked for. `tag` is the reference of an order. */
        data: z.object({ tag: z.string().nullish() }).nullish(),
        /** Read afterwards: a task that failed has none, or something else. */
        result: z.unknown(),
      }),
    )
    .nullable(),
});
export type Task = NonNullable<z.infer<typeof envelope>['tasks']>[number];

type Happened = 'no' | 'unknown';

export const unexpected = (problem: string, happened: Happened = 'no') =>
  new ConnectorError(
    'unexpected_answer',
    `The answer of the rank-tracking vendor is not as expected: ${problem}`,
    { provider, happened },
  );

/** From 50000 on the vendor broke, as with an HTTP status of 500: a paid order may have been taken before. */
const broke = 50_000;

function refused(
  context: ConnectorContext,
  { code, message, is_paid }: { code: number; message: string; is_paid: boolean },
): ConnectorError {
  const kind = kindOf(code);
  const words = redactText(`The rank-tracking vendor refused this (${code}): ${message}`).slice(0, 500);
  return new ConnectorError(kind, words, {
    provider,
    code: String(code),
    happened: is_paid && code >= broke ? 'unknown' : 'no',
    ...(kind === 'rate_limited' ? { retry_at: new Date(context.clock.now().getTime() + 60_000) } : {}),
  });
}

interface Asked {
  readonly json?: unknown;
  /** Codes that are no failure, besides 20000 and 20100. */
  readonly answers?: readonly number[] | 'any';
  /** What the POST does: `order` is paid and is sent once. `question` is free and may be sent again. */
  readonly sends?: 'order' | 'question';
  /**
   * False for an answer about the whole account, which all organizations share: it is kept in the raw files
   * of none of them. The host keeps nothing of a request that brings its own authorization.
   */
  readonly keep?: false;
  /** Another account than the platform's, while it is being tried. */
  readonly basic?: string;
}

/** The one task of a request. */
export async function ask(
  context: ConnectorContext,
  path: string,
  { json, answers = [], sends, keep, basic }: Asked = {},
): Promise<Task> {
  const is_paid = sends === 'order';
  const own = basic ?? (keep === false ? basicOf(context.app) : undefined);
  const { body } = await context.http.send({
    url: `${endpoint}/${path}`,
    ...(json === undefined ? {} : { method: 'POST', json }),
    ...(sends === 'question' ? { repeat: 'safe' as const } : {}),
    ...(own === undefined ? {} : { headers: { authorization: own }, authorize: false }),
    answer: envelope,
  });
  if (body.status_code >= 40000) {
    throw refused(context, { code: body.status_code, message: body.status_message, is_paid });
  }
  const [task] = body.tasks ?? [];
  if (task === undefined) throw unexpected('tasks.0 (missing)', is_paid ? 'unknown' : 'no');
  const { status_code: code, status_message: message } = task;
  if (code >= 40000 && answers !== 'any' && !answers.includes(code)) {
    throw refused(context, { code, message, is_paid });
  }
  return task;
}

/** What a task found. The place of a problem is named, and never its value. */
export function resultOf<Row>(task: Task, row: z.ZodType<Row>): Row[] {
  if (task.result === null) return [];
  const parsed = z.array(row).safeParse(task.result);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.slice(0, 3);
  throw unexpected(issues.map(({ path, code }) => `tasks.0.result.${path.join('.')} (${code})`).join(', '));
}
