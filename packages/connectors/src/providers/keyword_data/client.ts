/**
 * How DataForSEO is asked. It answers 200 for almost everything: what went wrong is a code in the body, one
 * for the request and one for each task in it.
 *
 * https://docs.dataforseo.com/v3/auth/ and https://docs.dataforseo.com/v3/appendix/errors/
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind } from '../../core/errors.ts';
import type { FailedAnswer, ReadError } from '../../core/http.ts';
import { redactText } from '../../core/redact.ts';

export const provider = 'keyword_data';
const name = 'The keyword data source';
const endpoint = 'https://api.dataforseo.com/v3';

export function kindOfCode(code: number): ConnectorErrorKind {
  if (code === 40100) return 'credential_refused';
  if (code === 40202 || code === 40209) return 'rate_limited';
  // The limits that a person set in the account, for a day or an hour.
  if (code === 40203 || code === 40205 || code === 40206) return 'quota_spent';
  // The account is not verified, is held, has no money or does not know our address: for a person to mend.
  if (code === 40104 || (code >= 40200 && code < 40300)) return 'forbidden';
  // 40400 to 40403: no such address, no such task, or results that are over a month old.
  if (code === 40105 || (code >= 40400 && code < 40404)) return 'not_found';
  if (code >= 50000) return 'unavailable';
  return 'invalid';
}

/** For the few that are not answered with 200. */
export function readFailure({ status, body }: FailedAnswer): ReadError | null {
  const parsed = z.object({ status_code: z.int(), status_message: z.string() }).safeParse(body);
  if (parsed.success) {
    const { status_code: code, status_message: message } = parsed.data;
    return { code: String(code), message, kind: kindOfCode(code) };
  }
  return status === 402 ? { kind: 'forbidden', message: 'The account has no money left' } : null;
}

const taskSchema = z.object({
  id: z.string().min(1),
  status_code: z.int(),
  status_message: z.string(),
  /** In dollars. */
  cost: z.number().nonnegative(),
  /** Read afterwards: a task that failed has none, or something else. */
  result: z.unknown(),
});
export type Task = z.infer<typeof taskSchema>;

const envelope = z.object({
  status_code: z.int(),
  status_message: z.string(),
  tasks: z.array(taskSchema).nullable(),
});

const minute = 60_000;

/** `status` is that of the answer: with it the core knows a limit of the source from our own pace. */
function refused(context: ConnectorContext, status: number, code: number, message: string): ConnectorError {
  const kind = kindOfCode(code);
  const words = redactText(`${name} refused this (${code}): ${message}`).slice(0, 500);
  return new ConnectorError(kind, words, {
    provider,
    status,
    code: String(code),
    ...(kind === 'rate_limited' ? { retry_at: new Date(context.clock.now().getTime() + minute) } : {}),
  });
}

/** The one task of a request. `answers` are codes that are no failure, besides 20000 and 20100. */
export async function ask(
  context: ConnectorContext,
  path: string,
  {
    json,
    answers = [],
    repeat,
  }: {
    json?: unknown;
    answers?: readonly number[];
    /** `safe` for a POST that only asks. */
    repeat?: 'safe';
  } = {},
): Promise<Task> {
  const { status, body } = await context.http.send({
    url: `${endpoint}/${path}`,
    ...(json === undefined ? {} : { method: 'POST', json }),
    ...(repeat === undefined ? {} : { repeat }),
    answer: envelope,
  });
  if (body.status_code >= 40000) throw refused(context, status, body.status_code, body.status_message);
  const [task] = body.tasks ?? [];
  if (task === undefined) throw unexpected('tasks.0 (missing)');
  const { status_code: code, status_message: message } = task;
  if (code >= 40000 && !answers.includes(code)) throw refused(context, status, code, message);
  return task;
}

const unexpected = (problem: string) =>
  new ConnectorError(
    'unexpected_answer',
    `The answer of ${name.toLowerCase()} is not as expected: ${problem}`,
    {
      provider,
    },
  );

/** What a task found. The place of a problem is named, and never its value. */
export function resultOf<Row>(task: Task, row: z.ZodType<Row>): Row[] {
  if (task.result === null) return [];
  const parsed = z.array(row).safeParse(task.result);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.slice(0, 3);
  throw unexpected(issues.map(({ path, code }) => `tasks.0.result.${path.join('.')} (${code})`).join(', '));
}
