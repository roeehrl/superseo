/** Which call made a record: a coding agent's is a row of `mcp.call_list`, a platform agent's a step of its run. */
export type MadeBy =
  | {
      readonly kind: 'login';
      /** The agent in words. */
      readonly by: string;
      readonly login_id: string;
      readonly operation: string;
      /** When the record was made. */
      readonly at: string;
    }
  | { readonly kind: 'run'; readonly by: string; readonly run_id: string; readonly seq: number };

/** The row of a call is written when it ends, so it is a little later than what it made. */
const within = 60_000;

const moved = (at: string, by: number) => new Date(new Date(at).getTime() + by).toISOString();

export const callsAround = (made: Extract<MadeBy, { kind: 'login' }>) => ({
  login_id: made.login_id,
  operation: made.operation,
  from: moved(made.at, -within),
  to: moved(made.at, within),
  limit: 20,
});

/** The one that is nearest to the moment. */
export function rowOfCall<Row extends { readonly at: string }>(rows: readonly Row[], at: string): Row | null {
  const moment = new Date(at).getTime();
  const far = (row: Row) => Math.abs(new Date(row.at).getTime() - moment);
  return rows.toSorted((one, other) => far(one) - far(other))[0] ?? null;
}
