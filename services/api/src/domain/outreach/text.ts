/**
 * The text of a message: a step, which is the same for everyone, with the tags that are filled in for each
 * person. Chapter 14 sections 6.1 and 7, the mockup SequenceDetail ("a tag marks what is filled in").
 */
import { refuse } from '@superseo/api-contract/ops';
import { stepTagSchema } from '@superseo/api-contract/ops/main/outreach';
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';

const anyTag = /\{\{([^{}]*)\}\}/g;
const lineTag = '{{personal_line}}';

export interface StepText {
  readonly position: number;
  readonly subject: string | null;
  readonly body: string;
}

/** Refuses a tag that nothing fills in: it would go out as it stands. */
export function checkTags(steps: readonly StepText[]): void {
  const known: readonly string[] = stepTagSchema.options;
  for (const { position, subject, body } of steps) {
    for (const [where, text] of [
      ['subject', subject ?? ''],
      ['text', body],
    ] as const) {
      for (const [whole, name = ''] of text.matchAll(anyTag)) {
        if (!known.includes(name)) {
          throw refuse.invalid(
            'steps',
            `${whole} is no tag. These are filled in: ${known.map((one) => `{{${one}}}`).join(', ')}.`,
          );
        }
        if (whole === lineTag && (position > 1 || where === 'subject')) {
          throw refuse.invalid('steps', `${lineTag} stands in the text of the first step and nowhere else.`);
        }
      }
    }
  }
}

export interface Recipient {
  readonly name: string;
  readonly lead_name: string;
  /** The one sentence written for this person. */
  readonly personal_line: string | null;
}

function fill(text: string, { name, lead_name }: Recipient): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  // "Hi {{first_name}}," to somebody whose name nobody knows is "Hi,".
  const greeted =
    first === ''
      ? text.replaceAll(/[ \t]*\{\{first_name\}\}/g, '')
      : text.replaceAll('{{first_name}}', () => first);
  return greeted.replaceAll('{{lead_name}}', () => lead_name);
}

/** A first line such as "Hi Ann," and nothing more. */
const isGreeting = (line: string): boolean => /[,!:]\s*$/.test(line) && line.trim().split(/\s+/).length <= 6;

/** The sentence goes where its tag stands, or else on a line of its own after the greeting. */
function withLine(body: string, line: string | null): string {
  const own = line?.trim() ?? '';
  if (body.includes(lineTag)) {
    return body
      .replaceAll(lineTag, () => own)
      .replaceAll(/[ \t]+$/gm, '')
      .replaceAll(/\n{3,}/g, '\n\n')
      .trim();
  }
  if (own === '' || body.includes(own)) return body;
  const [first = '', ...rest] = body.split('\n');
  return isGreeting(first)
    ? [first, '', own, '', rest.join('\n').trim()].join('\n').trim()
    : `${own}\n\n${body}`;
}

/** Beside the opt-out link of a sequence that has no sentence of its own. */
export const lineOfLink = 'Unsubscribe with one click:';

/**
 * One message as it will be sent, with the opt-out line at its end when the step does not hold it, and behind it
 * the link of this one address, where the mailbox has a host for it.
 */
export function composeMessage(
  step: StepText,
  person: Recipient,
  optOutLine: string | null,
  optOutLink: string | null = null,
): { subject: string | null; body: string } {
  const filled = fill(step.position === 1 ? withLine(step.body, person.personal_line) : step.body, person);
  const line = optOutLine?.trim() ?? '';
  const holdsLine = line !== '' && filled.includes(line);
  const own = holdsLine ? filled.replace(line, '').trimEnd() : filled.trimEnd();
  const ending =
    optOutLink === null ? (holdsLine ? '' : line) : `${line === '' ? lineOfLink : line} ${optOutLink}`;
  return {
    subject: step.subject === null ? null : fill(step.subject, person),
    body: ending === '' ? filled : `${optOutLink === null ? filled.trimEnd() : own}\n\n${ending}`,
  };
}

export const wordsIn = (text: string): number =>
  text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

export interface Writer {
  readonly kind: 'person' | 'person_agent' | 'platform_agent';
  /** On which provider's model a platform agent wrote. */
  readonly provider: string | null;
}

/**
 * Who wrote what this call saves. It is the caller and nothing that the caller says of it (24 section 7.1). A
 * platform agent may save the text of a run of its own team, whose last model call names the provider.
 */
export async function writerOf(
  trx: Trx,
  orgId: string,
  caller: ApiCaller,
  runId?: string,
): Promise<Writer & { readonly run_id: string | null }> {
  if (caller.kind === 'person' || caller.kind === 'person_agent') {
    return { kind: caller.kind, provider: null, run_id: null };
  }
  const own = caller.kind === 'platform_agent' ? caller.runId : null;
  const run = runId ?? own;
  if (run === null) return { kind: 'platform_agent', provider: null, run_id: null };
  if (runId !== undefined) {
    const found = await trx
      .selectFrom('runs')
      .select('product_id')
      .where('org_id', '=', orgId)
      .where('id', '=', runId)
      .executeTakeFirst();
    if (found === undefined) throw refuse.notFound('run');
    const product = caller.kind === 'platform_agent' ? caller.productId : null;
    if (product !== null && found.product_id !== product) throw refuse.scope();
  }
  const call = await trx
    .selectFrom('run_steps')
    .select('provider')
    .where('org_id', '=', orgId)
    .where('run_id', '=', run)
    .where('kind', '=', 'model_call')
    .where('provider', 'is not', null)
    .orderBy('seq', 'desc')
    .orderBy('attempt', 'desc')
    .limit(1)
    .executeTakeFirst();
  return { kind: 'platform_agent', provider: call?.provider ?? null, run_id: run };
}

/** The author columns of a text that is saved over an older one. An agent's own words stay beside a person's. */
export function writtenOver(
  held: {
    text: string;
    author_kind: string;
    author_provider: string | null;
    suggested: string | null;
  } | null,
  text: string,
  writer: Writer,
): { author_kind: string; author_provider: string | null; suggested: string | null } {
  if (held !== null && held.text === text) {
    const { author_kind, author_provider, suggested } = held;
    return { author_kind, author_provider, suggested };
  }
  const suggested =
    writer.kind === 'platform_agent' || held === null
      ? null
      : held.author_kind === 'platform_agent' && held.text !== ''
        ? held.text
        : held.suggested;
  return { author_kind: writer.kind, author_provider: writer.provider, suggested };
}
