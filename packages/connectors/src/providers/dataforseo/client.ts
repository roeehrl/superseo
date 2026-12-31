/**
 * How DataForSEO is asked, for the two adapters that are read from it: the keyword data, over an account of the
 * customer's, and the rank-tracking vendor of the app stores, over the platform's own. It answers 200 for almost
 * everything: what went wrong is a code in the body, one for the request and one for each task in it.
 *
 * https://docs.dataforseo.com/v3/auth/ and https://docs.dataforseo.com/v3/appendix/errors/
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind } from '../../core/errors.ts';
import type { FailedAnswer, ReadError } from '../../core/http.ts';
import { readPages } from '../../core/pages.ts';
import { redactText } from '../../core/redact.ts';

const endpoint = 'https://api.dataforseo.com/v3';
/** The answer to a question that has nothing for an answer. */
export const noResults = 40102;
/** From 50000 on the source broke, as with an HTTP status of 500: a paid order may have been taken before. */
const broke = 50_000;
/** In one page of a list of tasks. */
const mostListed = 1_000;

function kindOfCode(code: number): ConnectorErrorKind {
  if (code === 40100) return 'credential_refused';
  if (code === 40202 || code === 40209) return 'rate_limited';
  // The limits that a person set in the account, for a day or an hour.
  if (code === 40203 || code === 40205 || code === 40206) return 'quota_spent';
  // The account is not verified, is held, has no money or does not know our address: for a person to mend.
  if (code === 40104 || (code >= 40200 && code < 40300)) return 'forbidden';
  // 40400 to 40403: no such address, no such task, or results that are over a month old.
  if (code === 40105 || (code >= 40400 && code < 40404)) return 'not_found';
  if (code >= broke) return 'unavailable';
  return 'invalid';
}

const taskSchema = z.object({
  id: z.string().min(1),
  status_code: z.int(),
  status_message: z.string(),
  /** In dollars. */
  cost: z.number().nonnegative(),
  /** What was asked for. `tag` is the reference of an order. */
  data: z.object({ tag: z.string().nullish() }).nullish(),
  /** Read afterwards: a task that failed has none, or something else. */
  result: z.unknown(),
});
export type Task = z.infer<typeof taskSchema>;

const envelope = z.object({
  status_code: z.int(),
  status_message: z.string(),
  tasks: z.array(taskSchema).nullable(),
});

type Happened = 'no' | 'unknown';

interface Asked {
  readonly json?: unknown;
  /** Codes that are no failure, besides 20000 and 20100. */
  readonly answers?: readonly number[] | 'any';
  /** What the POST does: `order` is paid and is sent once. `question` is free and may be sent again. */
  readonly sends?: 'order' | 'question';
  /** The `authorization` of a request that brings its own. The host keeps nothing of it in the raw files. */
  readonly basic?: string;
  /** Optional per-request timeout override in milliseconds. */
  readonly timeoutMs?: number;
}

/** `2027-01-12 09:00:00 +00:00`, as the source writes a moment. */
const momentOf = (at: Date): string => `${at.toISOString().slice(0, 19).replace('T', ' ')} +00:00`;

export const basicOf = ({ login, password }: { readonly login: string; readonly password: string }) =>
  `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`;

export const microsOf = (dollars: number): number => Math.round(dollars * 1_000_000);

export function createDataForSeo(of: {
  readonly provider: string;
  /** As it stands in a sentence: `the rank-tracking vendor`. */
  readonly name: string;
  /** The account is the platform's own. What is refused about it is ours to mend, and no customer is asked to. */
  readonly is_ours?: true;
}) {
  const { provider, name, is_ours = false } = of;
  const kindOf = (code: number): ConnectorErrorKind => {
    const kind = kindOfCode(code);
    return is_ours && (kind === 'credential_refused' || kind === 'forbidden') ? 'app_refused' : kind;
  };

  const unexpected = (problem: string, happened: Happened = 'no') =>
    new ConnectorError('unexpected_answer', `The answer of ${name} is not as expected: ${problem}`, {
      provider,
      happened,
    });

  /** `status` is that of the answer: with it the core knows a limit of the source from our own pace. */
  function refused(
    context: ConnectorContext,
    { status, code, message, is_paid }: { status: number; code: number; message: string; is_paid: boolean },
  ): ConnectorError {
    const kind = kindOf(code);
    const words = redactText(`${name} refused this (${code}): ${message}`).slice(0, 500);
    return new ConnectorError(kind, `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`, {
      provider,
      status,
      code: String(code),
      happened: is_paid && code >= broke ? 'unknown' : 'no',
      ...(kind === 'rate_limited' ? { retry_at: new Date(context.clock.now().getTime() + 60_000) } : {}),
    });
  }

  /** The one task of a request. */
  async function ask(
    context: ConnectorContext,
    path: string,
    { json, answers = [], sends, basic, timeoutMs }: Asked = {},
  ): Promise<Task> {
    const is_paid = sends === 'order';
    const { status, body } = await context.http.send({
      url: `${endpoint}/${path}`,
      ...(json === undefined ? {} : { method: 'POST', json }),
      ...(sends === 'question' ? { repeat: 'safe' as const } : {}),
      ...(basic === undefined ? {} : { headers: { authorization: basic }, authorize: false }),
      ...(timeoutMs === undefined ? {} : { timeout_ms: timeoutMs }),
      answer: envelope,
    });
    if (body.status_code >= 40000) {
      throw refused(context, { status, code: body.status_code, message: body.status_message, is_paid });
    }
    const [task] = body.tasks ?? [];
    if (task === undefined) throw unexpected('tasks.0 (missing)', is_paid ? 'unknown' : 'no');
    const { status_code: code, status_message: message } = task;
    if (code >= 40000 && answers !== 'any' && !answers.includes(code)) {
      throw refused(context, { status, code, message, is_paid });
    }
    return task;
  }

  /** What a task found. The place of a problem is named, and never its value. */
  function resultOf<Row>(task: Task, row: z.ZodType<Row>): Row[] {
    if (task.result === null) return [];
    const parsed = z.array(row).safeParse(task.result);
    if (parsed.success) return parsed.data;
    const issues = parsed.error.issues.slice(0, 3);
    throw unexpected(issues.map(({ path, code }) => `tasks.0.result.${path.join('.')} (${code})`).join(', '));
  }

  /**
   * Looks for tasks among all that were set since then, whatever became of them. `next` is not null when there were
   * more than can be looked through, and none was found.
   */
  const findTasks = <Row, Found>(
    context: ConnectorContext,
    path: string,
    asked: {
      readonly from: Date;
      readonly row: z.ZodType<Row>;
      readonly find: (row: Row) => Found | null;
      readonly basic?: string;
    },
  ) =>
    readPages<Found, number>({
      provider,
      most_pages: 10,
      async page(offset) {
        const task = await ask(context, path, {
          json: [
            {
              datetime_from: momentOf(asked.from),
              datetime_to: momentOf(context.clock.now()),
              limit: mostListed,
              offset: offset ?? 0,
              sort: 'asc',
              include_metadata: true,
            },
          ],
          answers: [noResults],
          sends: 'question',
          ...(asked.basic === undefined ? {} : { basic: asked.basic }),
        });
        const rows = resultOf(task, asked.row);
        return {
          items: rows.map(asked.find).filter((found) => found !== null),
          next: rows.length < mostListed ? null : (offset ?? 0) + mostListed,
        };
      },
      enough: (found) => found.length > 0,
    });

  return {
    ask,
    resultOf,
    findTasks,
    unexpected,
    /** For the few that are not answered with 200. */
    readError({ status, body }: FailedAnswer): ReadError | null {
      const parsed = z.object({ status_code: z.int(), status_message: z.string() }).safeParse(body);
      if (parsed.success && parsed.data.status_code >= 40000) {
        const { status_code: code, status_message: message } = parsed.data;
        return { code: String(code), message, kind: kindOf(code) };
      }
      return status === 402
        ? { kind: is_ours ? 'app_refused' : 'forbidden', message: 'The account has no money left' }
        : null;
    },
  };
}
