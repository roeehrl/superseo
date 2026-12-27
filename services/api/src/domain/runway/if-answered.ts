/**
 * Until when things run alone if a proposed standing approval is given, and if it is declined. It is what the job
 * `runway.compute` would write then, worked out from the same rows. Chapter 18a section 8.11, chapter 28 section 6.
 */
import type { Trx } from '@superseo/db';
import { endOf, firstStopOf } from './dates.ts';
import { type At, readRows } from './rows.ts';
import { keyOfStanding, streamsOf } from './streams.ts';
import type { Rows, StandingRow } from './types.ts';

export interface RunsAloneIf {
  readonly until: Date | null;
  readonly stopped: boolean;
  readonly product_until: Date | null;
}

function read(rows: Rows, proposal: StandingRow): RunsAloneIf {
  const streams = streamsOf(rows).filter(({ product_id }) => product_id === proposal.product_id);
  const stream = streams.find(({ key }) => key === keyOfStanding(proposal));
  return {
    until: stream === undefined ? null : (endOf(stream)?.at ?? null),
    stopped: stream?.runs !== true,
    product_until: firstStopOf(streams)?.end.at ?? null,
  };
}

/** Null: it is not there as a proposal, or its product is archived. */
export async function runsAloneIfAnswered(
  trx: Trx,
  at: At,
  standingApprovalId: string,
): Promise<{ readonly if_given: RunsAloneIf; readonly if_declined: RunsAloneIf } | null> {
  const rows = await readRows(trx, at);
  const proposal = rows.standing.find(({ id, state }) => id === standingApprovalId && state === 'proposed');
  if (proposal === undefined || rows.products.every(({ id }) => id !== proposal.product_id)) return null;
  const others = rows.standing.filter(({ id }) => id !== proposal.id);
  // A yes takes the place of an earlier one for the same scope.
  const besides = others.filter(
    ({ state, fingerprint }) => state === 'proposed' || fingerprint !== proposal.fingerprint,
  );
  const given: StandingRow = { ...proposal, state: 'active', starts_at: at.now };
  return {
    if_given: read({ ...rows, standing: [...besides, given] }, proposal),
    if_declined: read({ ...rows, standing: others }, proposal),
  };
}
