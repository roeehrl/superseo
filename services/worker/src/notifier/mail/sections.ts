/** What an email shows of the record itself: the exact text, the scope, or what came back from outside. */
import type { Trx } from '@superseo/db';
import { readScope, scopeSentence } from '../api.ts';
import { find, isRecord, textOf } from '../rows.ts';
import { type About, lastReply, openQuestions, placeName } from '../things.ts';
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

export async function sectionsOf(trx: Trx, words: Words, notice: About): Promise<readonly Section[]> {
  const { record_id: id } = notice;
  const one = (key: WordKey, parts: readonly Part[]): readonly Section[] =>
    parts.length === 0 ? [] : [{ heading: words(key), parts }];
  switch (notice.event) {
    case 'standing.paused':
      return one('mail.block.happened', await whatCameBack(trx, words, id));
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
      return [
        ...one('mail.block.reply', await reply(trx, words, id)),
        ...one('mail.block.answer', await draftedAnswer(trx, id)),
      ];
    case 'product.profile_proposed': {
      const rows = (await openQuestions(trx, id)).map((title) => ({ title }));
      return one('mail.block.questions', rows.length === 0 ? [] : [{ kind: 'rows', rows }]);
    }
    default:
      return one('mail.block.proposed', await proposed(trx, notice));
  }
}

async function whatCameBack(trx: Trx, words: Words, standingId: string): Promise<readonly Part[]> {
  const row = await find(trx, 'standing_approvals', standingId);
  if (row === undefined || row.trip_record_id === null) return [];
  if (row.trip_record_kind === 'placement') {
    const post = await find(trx, 'placements', row.trip_record_id);
    const sent = textOf(post?.live_text) ?? (await versionText(trx, post?.draft_version_id ?? null));
    const why = textOf(post?.removed_reason) ?? textOf(post?.removed_rule);
    return [
      ...(sent === null ? [] : [{ kind: 'exact', text: cut(sent) } as const]),
      ...(why === null ? [] : [outside(words, post?.removed_by_whom ?? null, why)]),
    ];
  }
  if (row.trip_record_kind === 'mail_thread') return reply(trx, words, row.trip_record_id);
  if (row.trip_record_kind !== 'mail_message') return [];
  const message = await find(trx, 'mail_messages', row.trip_record_id);
  const said = textOf(message?.sort_words);
  return said === null ? [] : [outside(words, message?.from_address ?? null, said)];
}

async function versionText(trx: Trx, id: string | null): Promise<string | null> {
  return textOf((await find(trx, 'draft_versions', id))?.body);
}

async function reply(trx: Trx, words: Words, threadId: string): Promise<readonly Part[]> {
  const last = await lastReply(trx, threadId);
  const said = textOf(last?.sort_words);
  return said === null ? [] : [outside(words, last?.from_address ?? null, said)];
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
  key === 'org_id' || key.endsWith('_id') || key.endsWith('_ids') || key.includes('hash') || key === 'route';
/** The words that go out, and not a detail of how: they are shown as they are, with their line breaks. */
const isWritten = (key: string, value: string): boolean =>
  /(^|_)(text|body|reply|comment)$/.test(key) || value.includes('\n') || value.length > 200;
const isMoment = (key: string, value: string): boolean =>
  (key.endsWith('_at') || key === 'not_after') && !Number.isNaN(Date.parse(value));

/**
 * The payload as it would leave, and of a sequence its first email. Its words are what the platform or a
 * person here wrote, and it is shown whole: nothing in a payload may be approved unseen (24 section 7.2).
 */
async function exactText(trx: Trx, words: Words, approvalId: string): Promise<readonly Part[]> {
  const row = await find(trx, 'approvals', approvalId);
  const payload: unknown = row?.payload;
  if (row === undefined || !isRecord(payload)) return [];
  const { messages } = payload;
  const all = Array.isArray(messages) ? messages.filter(isRecord) : [];
  const { place, from } = await placeName(trx, row);
  const first = all[0] ?? payload;
  const known: [string, string][] = [];
  if (from !== null) known.push([words('field.from'), from]);
  if (place !== null) known.push([words('field.place'), place]);
  const texts: string[] = [];
  const read = (values: Readonly<Record<string, unknown>>) => {
    for (const [key, value] of Object.entries(values)) {
      if (isPlumbing(key)) continue;
      if (isRecord(value)) read(value);
      else if (typeof value === 'string' && value.trim() !== '') {
        if (isWritten(key, value)) texts.push(value);
        else if (isMoment(key, value))
          known.push([label(words, key), words('moment', { at: new Date(value) })]);
        else known.push([label(words, key), value]);
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        known.push([label(words, key), String(value)]);
      } else if (Array.isArray(value) && key !== 'people' && value.length > 0) {
        const shown = value.map((entry) => (isRecord(entry) ? JSON.stringify(entry) : String(entry)));
        known.push([label(words, key), shown.join(', ')]);
      }
    }
  };
  read(first);
  // The text of an item that names a draft only: a change of a listing or of a page.
  if (texts.length === 0) {
    const draft = await versionText(trx, row.draft_version_id);
    if (draft !== null) texts.push(draft);
  }
  return [
    ...(known.length === 0 ? [] : [{ kind: 'fields', rows: known } as const]),
    ...texts.map((text) => ({ kind: 'exact', text: cut(text) }) as const),
    ...(all.length > 1
      ? [{ kind: 'text', text: words('mail.more_messages', { count: all.length }) } as const]
      : []),
  ];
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
