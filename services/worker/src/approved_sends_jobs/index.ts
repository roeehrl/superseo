/**
 * How each approved item leaves. Chapter 19 section 7. An operation whose release is `person`, and whose effect is
 * outside the platform, has one builder of its payload (`payloadBuilders` of src/sending) and one route here. No
 * other job sends an approved item.
 */
import type { ApprovalRow } from '@superseo/api/release';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import type { SentOperation } from '../sending/builders.ts';
import { type Carrier, leave } from '../sending/index.ts';
import { keyOf } from '../sending/leave.ts';
import { writtenUnder } from '../sending/outcome.ts';
import { sendByBrowser } from './browser.ts';
import { endDoubt } from './doubt.ts';
import { startCarrier, stopCarrier } from './experiments.ts';
import { answerCarrier, noteCarrier } from './mails.ts';
import { postCarrier, pullRequestCarrier } from './posts.ts';
import { handBack, howToAnswer, sayUnknown, type TextPayload } from './shared.ts';
import { isStore, storeCarrier } from './stores.ts';

export { findAtStore, nameAtStore } from './experiments.ts';

type AnyCarrier = Carrier<never, never>;
const any = <Prepared, Answer>(carrier: Carrier<Prepared, Answer>): AnyCarrier =>
  carrier as unknown as AnyCarrier;

const routes = {
  'approval.request': ({ route, payload }) => {
    if (route === 'pull_request') return any(pullRequestCarrier);
    return any<never, never>(
      isStore((payload as unknown as TextPayload).venue.network)
        ? (storeCarrier as unknown as AnyCarrier)
        : (postCarrier as unknown as AnyCarrier),
    );
  },
  'outreach.note_send': () => any(noteCarrier),
  'thread.reply_send': () => any(answerCarrier),
  'store.experiment_start': () => any(startCarrier),
  'store.experiment_stop': () => any(stopCarrier),
} as const satisfies Readonly<Record<SentOperation, (row: ApprovalRow) => AnyCarrier>>;

export const carrierFor = (row: ApprovalRow): AnyCarrier => {
  const route = (routes as Readonly<Record<string, ((row: ApprovalRow) => AnyCarrier) | undefined>>)[
    row.operation
  ];
  if (route === undefined) throw new Error(`Nothing sends an item of ${row.operation}`);
  return route(row);
};

interface Item {
  readonly org_id: string;
  readonly approval_id: string;
}
const readRow = (ctx: JobContext, { org_id, approval_id }: Item) =>
  ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('id', '=', approval_id)
      .executeTakeFirst(),
  );

export async function sendApproved(ctx: JobContext, item: Item): Promise<Later | undefined> {
  const row = await readRow(ctx, item);
  // Its organization, or what it was about, is gone.
  if (row === undefined) return undefined;
  if (row.sending_since !== null && row.refused_at !== null) {
    // Nobody knew whether it left. A person looked and said it, or else it is looked up once more.
    if (await endDoubt(ctx, row)) return undefined;
  }
  if (row.route === 'browser') return sendByBrowser(ctx, item);
  const end = await leave(ctx, item, carrierFor(row));
  if ('later' in end) return end;
  if (end.end === 'unknown')
    await ctx.inOrg(item.org_id, (call) => sayUnknown(call, row, `${end.reason} ${howToAnswer}`));
  ctx.log.info(
    { org_id: item.org_id, approval_id: item.approval_id, end: end.end },
    'The item was looked at',
  );
  return undefined;
}

/** After the last try: a person has it, and it is not sent again while it may be at the provider. */
export async function gaveUpSending(ctx: JobContext, item: Item): Promise<void> {
  const row = await readRow(ctx, item);
  if (row?.state !== 'approved') return;
  const written = await ctx.inOrg(item.org_id, ({ trx }) => writtenUnder(trx, item.org_id, keyOf(item)));
  const mayBeThere = row.sending_since !== null && written.state !== 'none';
  await handBack(
    ctx,
    row,
    mayBeThere
      ? 'Nobody knows whether it was sent, because the answer could not be read. Look there first.'
      : 'The platform could not send it, although it tried until the last moment.',
    { keepsMark: mayBeThere },
  );
}
