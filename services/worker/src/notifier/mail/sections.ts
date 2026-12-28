/** What an email shows of the record itself: the exact text, the scope, or what came back from outside. */
import { isSecretName, redactText } from '@superseo/connectors/redact';
import type { Trx } from '@superseo/db';
import { readScope, scopeSentence } from '../api.ts';
import { pageUrl } from '../links.ts';
import { find, isRecord, textOf } from '../rows.ts';
import { type About, openQuestions, placeName } from '../things.ts';
import type { WordKey, Words } from '../words/index.ts';
import { type Part, type Section, unlinked } from './letter.ts';

/** More than this is on the page. An email of a whole article would be cut by the mail program itself. */
const most = 4000;
const cut = (text: string): string => (text.length > most ? `${text.slice(0, most).trimEnd()}…` : text);

export const outside = (words: Words, from: string | null, text: string): Part => ({
  kind: 'outside',
  from: from === null ? words('mail.outside') : words('mail.outside.from', { from: unlinked(from) }),
  text: unlinked(cut(text)),
});

export async function sectionsOf(
  trx: Trx,
  words: Words,
  notice: About,
  appOrigin?: string,
): Promise<readonly Section[]> {
  const { record_id: id } = notice;
  const one = (key: WordKey, parts: readonly Part[]): readonly Section[] =>
    parts.length === 0 ? [] : [{ heading: words(key), parts }];
  switch (notice.event) {
    case 'standing.paused':
      return one('mail.block.happened', await whatCameBack(trx, words, id, appOrigin));
    case 'handoff.opened': {
      const row = await find(trx, 'handoffs', id);
      const text = textOf(row?.detail);
      return one('mail.block.asked', text === null ? [] : [outside(words, row?.origin ?? null, text)]);
    }
    case 'connection.lost': {
      const row = await find(trx, 'connections', id);
      const text = textOf(row?.last_error);
      return one('mail.block.provider', text === null ? [] : [outside(words, row?.provider ?? null, text)]);
    }
    case 'approval.requested':
      return one('mail.block.what', await exactText(trx, words, id));
    case 'standing.proposed':
    case 'standing.ending_soon':
      return one('mail.block.scope', await scope(trx, words, id));
    case 'thread.reply_sorted':
    case 'thread.needs_reading':
      // Inbound lead reply text and sender address stay inside the org app (24 section 7.2).
      return one('mail.block.answer', await draftedAnswer(trx, id));
    case 'product.profile_proposed': {
      const rows = (await openQuestions(trx, id)).map((title) => ({ title }));
      return one('mail.block.questions', rows.length === 0 ? [] : [{ kind: 'rows', rows }]);
    }
    default:
      return one('mail.block.proposed', await proposed(trx, notice));
  }
}

async function whatCameBack(
  trx: Trx,
  words: Words,
  standingId: string,
  appOrigin?: string,
): Promise<readonly Part[]> {
  const row = await find(trx, 'standing_approvals', standingId);
  if (row === undefined) return [];
  const { count } = await trx
    .selectFrom('approvals')
    .select((e) => e.fn.countAll<string>().as('count'))
    .where('standing_approval_id', '=', row.id)
    .where('state', '=', 'used')
    .executeTakeFirstOrThrow();
  const releasedCount = Number(count);
  const released: Part[] = [
    { kind: 'text', text: words('mail.released', { count: releasedCount }) },
    ...(appOrigin === undefined
      ? []
      : [
          {
            kind: 'rows',
            rows: [
              {
                title: words('mail.standing'),
                url: pageUrl(appOrigin, { name: 'StandingApprovalDetail', params: { standing: row.id } }),
              },
            ],
          } as const,
        ]),
  ];
  if (row.trip_record_id === null || row.trip_record_kind !== 'placement') return released;
  const post = await find(trx, 'placements', row.trip_record_id);
  const sent = textOf(post?.live_text) ?? (await versionText(trx, post?.draft_version_id ?? null));
  const why = textOf(post?.removed_reason) ?? textOf(post?.removed_rule);
  return [
    ...(sent === null ? [] : [{ kind: 'exact', text: cut(sent) } as const]),
    ...(why === null ? [] : [outside(words, post?.removed_by_whom ?? null, why)]),
    ...released,
  ];
}

async function versionText(trx: Trx, id: string | null): Promise<string | null> {
  return textOf((await find(trx, 'draft_versions', id))?.body);
}

async function draftedAnswer(trx: Trx, threadId: string): Promise<readonly Part[]> {
  const thread = await find(trx, 'mail_threads', threadId);
  if (thread === undefined || thread.draft_id === null) return [];
  const version = await trx
    .selectFrom('draft_versions')
    .select('body')
    .where('draft_id', '=', thread.draft_id)
    .orderBy('created_at', 'desc')
    .executeTakeFirst();
  const text = textOf(version?.body);
  return text === null ? [] : [{ kind: 'exact', text: cut(text) }];
}

/** Keys of a payload that only bind the yes: ids, hashes and times that the page shows in its own way. */
const isPlumbing = (key: string): boolean =>
  key === 'id' ||
  key === 'org_id' ||
  key.endsWith('_id') ||
  key.endsWith('_ids') ||
  key.includes('hash') ||
  key === 'route';
/** The words that go out, and not a detail of how: they are shown as they are, with their line breaks. */
const isWritten = (key: string, value: string): boolean =>
  /(^|_)(text|body|reply|comment)$/.test(key) || value.includes('\n') || value.length > 200;
const isMoment = (key: string, value: string): boolean =>
  (key.endsWith('_at') || key === 'not_after') && !Number.isNaN(Date.parse(value));

/** Max total characters included across all sequence steps in one email before truncating. */
const mostSequenceChars = 16_000;

function readPayloadPart(
  words: Words,
  values: Readonly<Record<string, unknown>>,
): { readonly fields: [string, string][]; readonly texts: string[] } {
  const fields: [string, string][] = [];
  const texts: string[] = [];
  const read = (current: Readonly<Record<string, unknown>>) => {
    for (const [key, value] of Object.entries(current)) {
      if (isPlumbing(key) || isSecretName(key) || key === 'messages' || key === 'people') continue;
      if (isRecord(value)) read(value);
      else if (typeof value === 'string' && value.trim() !== '') {
        const clean = redactText(value);
        if (isWritten(key, value)) texts.push(clean);
        else if (isMoment(key, value))
          fields.push([label(words, key), words('moment', { at: new Date(value) })]);
        else fields.push([label(words, key), clean]);
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        fields.push([label(words, key), String(value)]);
      } else if (Array.isArray(value) && value.length > 0) {
        const shown = value.map((entry) =>
          redactText(isRecord(entry) ? JSON.stringify(entry) : String(entry)),
        );
        fields.push([label(words, key), shown.join(', ')]);
      }
    }
  };
  read(values);
  return { fields, texts };
}

/**
 * The payload as it would leave, including every step of a sequence (bounded for email size). Its words are
 * what the platform or a person here wrote, and it is shown whole: nothing in a payload may be approved unseen (24 §7.2).
 */
async function exactText(trx: Trx, words: Words, approvalId: string): Promise<readonly Part[]> {
  const row = await find(trx, 'approvals', approvalId);
  const payload: unknown = row?.payload;
  if (row === undefined || !isRecord(payload)) return [];
  const { messages, people } = payload;
  const all = Array.isArray(messages) ? messages.filter(isRecord) : [];
  const { place, from } = await placeName(trx, row);
  const header: [string, string][] = [];
  if (from !== null) header.push([words('field.from'), from]);
  if (place !== null) header.push([words('field.place'), place]);
  if (Array.isArray(people) && people.length > 0) header.push(['Recipients', String(people.length)]);

  if (all.length === 0) {
    const { fields, texts } = readPayloadPart(words, payload);
    const known = [...header, ...fields];
    if (texts.length === 0) {
      const draft = await versionText(trx, row.draft_version_id);
      if (draft !== null) texts.push(draft);
    }
    return [
      ...(known.length === 0 ? [] : [{ kind: 'fields', rows: known } as const]),
      ...texts.map((text) => ({ kind: 'exact', text: cut(text) }) as const),
    ];
  }

  const envelope = readPayloadPart(words, payload);
  const known = [...header, ...envelope.fields];
  const parts: Part[] = [...(known.length === 0 ? [] : [{ kind: 'fields', rows: known } as const])];
  let totalChars = 0;
  let shownSteps = 0;
  for (const step of all) {
    const { fields, texts } = readPayloadPart(words, step);
    const stepText = texts.map((text) => cut(text));
    const stepLength =
      fields.reduce((sum, [k, v]) => sum + k.length + v.length, 0) +
      stepText.reduce((sum, t) => sum + t.length, 0);
    if (shownSteps > 0 && totalChars + stepLength > mostSequenceChars) break;
    if (fields.length > 0) parts.push({ kind: 'fields', rows: fields });
    for (const text of stepText) parts.push({ kind: 'exact', text });
    totalChars += stepLength;
    shownSteps += 1;
  }
  if (shownSteps < all.length) {
    parts.push({ kind: 'text', text: words('mail.more_messages', { count: all.length }) });
  }
  return parts;
}

function label(words: Words, key: string): string {
  if (key === 'to' || key === 'from' || key === 'subject') return words(`field.${key}`);
  if (key === 'send_at') return words('field.when');
  const name = key.replaceAll('_', ' ');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

async function scope(trx: Trx, words: Words, id: string): Promise<readonly Part[]> {
  const row = await find(trx, 'standing_approvals', id);
  const product = await find(trx, 'products', row?.product_id ?? null);
  if (row === undefined || product === undefined) return [];
  const { place, from } = await placeName(trx, row);
  const caps = isRecord(row.caps) ? row.caps : {};
  const pace = [
    ...(typeof caps.per_day === 'number' ? [words('caps.day', { count: caps.per_day })] : []),
    ...(typeof caps.per_week === 'number' ? [words('caps.week', { count: caps.per_week })] : []),
  ];
  const sentence = scopeSentence(readScope(row.kind, row.scope), { product: product.name, place, from });
  return [
    { kind: 'text', text: sentence },
    {
      kind: 'fields',
      rows: [
        [words('field.kind'), words(`kind.${row.kind}` as WordKey)],
        [words('field.caps'), pace.join(', ')],
        [words('field.budget'), `$${(Number(row.budget_cents) / 100).toFixed(2)}`],
        [words('field.until'), words('date', { at: row.ends_at })],
      ],
    },
  ];
}

async function proposed(trx: Trx, { record_kind, record_id }: About): Promise<readonly Part[]> {
  const texts: (string | null | undefined)[] = [];
  if (record_kind === 'plan_item') {
    const row = await find(trx, 'plan_items', record_id);
    texts.push(row?.detail, row?.reasoning);
  } else if (record_kind === 'campaign') texts.push((await find(trx, 'campaigns', record_id))?.brief);
  else if (record_kind === 'org_lesson') texts.push((await find(trx, 'org_lessons', record_id))?.statement);
  else if (record_kind === 'revision') {
    const row = await find(trx, 'revisions', record_id);
    texts.push(row?.subject, row?.reasoning, row?.expected_effect);
  }
  return texts.flatMap((text) => {
    const said = textOf(text);
    return said === null ? [] : [{ kind: 'exact', text: cut(said) } as const];
  });
}
