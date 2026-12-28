/**
 * A write whose end nobody knows: the button was pressed, and the page said neither yes nor no. It is never pressed
 * again by itself (chapter 24 section 10), so the person who takes the hand-off looks on the site and says it.
 */
import { refuse } from '@superseo/api-contract/ops';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { mayOpen } from '@superseo/guardrails/browser';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { deskOf } from '../release/desk.ts';
import { markSent } from '../release/index.ts';
import { readWholeLog, type WholeLine } from './action-log.ts';
import { doorOf } from './door.ts';
import { placeOfPage } from './places.ts';
import type { SessionRow } from './records.ts';
import { endTask, isExperiment, recordPlacement, recordSubmitted } from './writing.ts';

interface Logged {
  readonly recording_id: string;
  readonly session_id: string;
  readonly line: WholeLine;
}

/**
 * The lines that say what became of the writes of this session, and of the other sessions of its approved item: a
 * session that crashed after the press has no broker any more. What was typed for a write says nothing of its end.
 */
async function endsOfWrites(trx: Trx, orgId: string, sessionId: string, once: string | null) {
  const { rows } = await sql<{ id: string; session_id: string; action_log: unknown; gaps: unknown }>`
    select r.id, r.session_id, r.action_log, r.gaps from recordings r
      join browser_sessions s on s.org_id = r.org_id and s.id = r.session_id
    where r.org_id = ${orgId} and (s.id = ${sessionId} or s.approval_id = (
      select approval_id from browser_sessions where org_id = ${orgId} and id = ${sessionId})
      or s.approval_id::text = ${once})`.execute(trx);
  return rows.flatMap(({ id, session_id, ...row }): Logged[] =>
    readWholeLog(row)
      .actions.filter(({ what, once: key }) => (what === 'press' || what === 'look') && key !== null)
      .map((line) => ({ recording_id: id, session_id, line })),
  );
}

export type Before =
  | { readonly is: 'done'; readonly url: string | null; readonly step: number }
  | { readonly is: 'unknown'; readonly address: string | null }
  /** A person looked on the site, and it is not there. It may be done once more. */
  | { readonly is: 'not_sent' };

/** What a write with this key did before. Null: nothing. */
export async function endOf(
  trx: Trx,
  orgId: string,
  sessionId: string,
  once: string,
): Promise<Before | null> {
  const lines = (await endsOfWrites(trx, orgId, sessionId, once))
    .map(({ line }) => line)
    .filter((line) => line.once === once);
  const done = lines.find(({ outcome }) => outcome === 'done');
  if (done !== undefined) return { is: 'done', url: done.address, step: done.n };
  const unknown = lines.find(({ outcome }) => outcome === 'failed');
  if (unknown !== undefined) return { is: 'unknown', address: unknown.address };
  return lines.some(({ settled }) => settled === 'not_sent') ? { is: 'not_sent' } : null;
}

/** Changes the lines of one key, in each recording that has some. */
async function changeLines(
  ctx: WriteContext,
  session: SessionRow,
  once: string,
  change: (line: WholeLine) => WholeLine,
): Promise<void> {
  const held = (await endsOfWrites(ctx.trx, ctx.orgId, session.id, once)).filter(
    ({ line }) => line.once === once && line.outcome === 'failed',
  );
  for (const id of new Set(held.map(({ recording_id }) => recording_id))) {
    // Read again under the lock: the broker writes its steps into the same column.
    const row = await ctx.trx
      .selectFrom('recordings')
      .select(['action_log', 'gaps'])
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .where('state', '<>', 'deleted')
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) continue;
    const { actions } = readWholeLog(row);
    const isOne = (line: WholeLine) =>
      line.once === once && line.outcome === 'failed' && (line.what === 'press' || line.what === 'look');
    await ctx.trx
      .updateTable('recordings')
      .set({
        action_log: json(
          actions.map((line) => (isOne(line) ? change(line) : line)) as unknown as JsonObject[],
        ),
      })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .execute();
  }
}

/** Notes what the write was about, so that its records can be made when a person has said that it was sent. */
export const noteUnknown = (
  ctx: WriteContext,
  session: SessionRow,
  once: string,
  write: NonNullable<WholeLine['write']>,
) => changeLines(ctx, session, once, (line) => ({ ...line, write }));

/** The newest write of the session that a person has to say this of. */
async function unsettled(ctx: ReadContext, sessionId: string): Promise<WholeLine | undefined> {
  const lines = (await endsOfWrites(ctx.trx, ctx.orgId, sessionId, null)).map(({ line }) => line);
  const known = new Set(lines.flatMap(({ once, outcome }) => (outcome === 'done' ? [once] : [])));
  return lines
    .filter(({ outcome, write, once }) => outcome === 'failed' && write !== null && !known.has(once))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .at(-1);
}

/** For the page of a hand-off: whether it has to ask "Was it sent?" before the session is handed back. */
export const asksWhetherSent = async (ctx: ReadContext, sessionId: string): Promise<boolean> =>
  (await unsettled(ctx, sessionId)) !== undefined;

export interface WasSent {
  readonly was_sent: boolean;
  /** The address that the site gave the post, where the person has it. */
  readonly url?: string | null | undefined;
}

/**
 * What the person says when the session is handed back. Sent: the write is done, with its post, its used approval
 * and the end of its task, as if the page had said so. Not sent: its key is free, and it may be done once more.
 * Call it in `browser.handoff_return` when the session runs again, and before `goOnWithTask`. With no such write
 * nothing happens. Null: the person said nothing, and is asked.
 */
export async function settleWrite(
  ctx: WriteContext,
  session: SessionRow,
  said: WasSent | null,
): Promise<{ readonly was_sent: boolean; readonly placement_id: string | null } | null> {
  const line = await unsettled(ctx, session.id);
  if (line === undefined || line.once === null || line.write === null) return null;
  if (said === null) {
    throw refuse.invalid(
      'was_sent',
      'The button was pressed, and the page did not say what came of it. Look on the site, and say whether it was sent.',
    );
  }
  const { once, write } = line;
  if (!said.was_sent) {
    const failedSessions = [
      ...new Set(
        (await endsOfWrites(ctx.trx, ctx.orgId, session.id, once))
          .filter(({ line: held }) => held.once === once && held.outcome === 'failed')
          .map(({ session_id }) => session_id),
      ),
    ];
    await changeLines(ctx, session, once, (held) => ({
      ...held,
      outcome: 'blocked',
      settled: 'not_sent',
      reason: 'A person looked on the site: it was not sent',
    }));
    if (failedSessions.length > 0) {
      await ctx.trx
        .updateTable('browser_sessions')
        .set({ is_false_completion: true })
        .where('org_id', '=', ctx.orgId)
        .where('id', 'in', failedSessions)
        .execute();
    }
    return { was_sent: false, placement_id: null };
  }
  const url = said.url ?? null;
  if (url !== null) {
    const rules = { hosts: session.allow_list, platform_hosts: doorOf(ctx).platform_hosts };
    const fits = mayOpen(url, rules);
    if (!fits.ok)
      throw refuse.invalid('url', `Give the address of the post on the site itself. ${fits.reason}.`);
  }
  const address = line.address ?? url ?? `https://${session.allow_list[0]?.replace(/^\*\./, '')}/`;
  await changeLines(ctx, session, once, (held) => ({
    ...held,
    outcome: 'done',
    settled: 'sent',
    address: url ?? held.address,
    reason: 'A person looked on the site: it was sent',
  }));
  const approval =
    write.approval_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('approvals')
          .select([
            'id',
            'operation',
            'state',
            'product_id',
            'campaign_id',
            'task_id',
            'draft_version_id',
            'venue_id',
            'account_id',
          ])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', write.approval_id)
          .executeTakeFirst();
  // An item that was used before is a form whose pages follow each other. Every other one goes out with this write.
  if (approval !== undefined && approval.state !== 'used') {
    if (approval.state === 'approved') await markSent(deskOf(ctx), approval.id);
    const { id, operation, state: _, venue_id, ...about } = approval;
    const placement_id =
      venue_id === null || isExperiment(operation)
        ? null
        : await recordPlacement(ctx, { ...about, approval_id: id, venue_id, address, url });
    await endTask(ctx, approval.task_id);
    return { was_sent: true, placement_id };
  }
  const place = await placeOfPage(ctx, session, address);
  if (place === undefined || place.id === null) return { was_sent: true, placement_id: null };
  const placement_id = await recordSubmitted(ctx, {
    session,
    venue_id: place.id,
    approval_id: write.approval_id,
    draft_version_id: write.draft_version_id,
    submits: write.submits,
    address,
    url,
  });
  return { was_sent: true, placement_id };
}
