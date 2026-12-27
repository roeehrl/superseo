/** The records of Status on the phone, and what is read out of them more than once. */
import type { DataOf } from '@superseo/screens/define';

export type Agents = DataOf<'main', 'agent.list'>;
export type Agent = Agents['items'][number];
export type Queue = DataOf<'main', 'queue.get'>;
export type Standings = DataOf<'main', 'standing.list'>;
export type Standing = Standings['items'][number];
type Handoff = NonNullable<Queue['groups'][number]['tasks'][number]['handoff']>;

export interface WaitingHandoff {
  readonly id: string;
  readonly title: string;
  readonly handoff: Handoff;
}

/** Each hand-off once: one that has a task stands in the queue as that task. */
export function handoffsOf({ groups }: Queue): readonly WaitingHandoff[] {
  const found = new Map<string, WaitingHandoff>();
  for (const { tasks, others } of groups) {
    for (const { title, handoff } of tasks)
      if (handoff !== null) found.set(handoff.id, { id: handoff.id, title, handoff });
    for (const other of others)
      if (other.what === 'handoff' && !found.has(other.handoff.id))
        found.set(other.handoff.id, { id: other.handoff.id, title: other.title, handoff: other.handoff });
  }
  return [...found.values()];
}

/** What each request that waits is about, by its id. */
export const titlesOf = ({ groups }: Queue): ReadonlyMap<string, string> =>
  new Map(
    groups.flatMap(({ tasks, others }) => [
      ...tasks.flatMap(({ approval, title }) => (approval === null ? [] : [[approval.id, title] as const])),
      ...others.flatMap((one) => (one.what === 'approval' ? [[one.approval.id, one.title] as const] : [])),
    ]),
  );

/** The agents whose last run failed since the day began. */
export const failedOf = ({ items, day_started_at }: Agents): readonly Agent[] =>
  items.filter(
    ({ last_run }) =>
      last_run?.state === 'failed' &&
      last_run.finished_at !== null &&
      new Date(last_run.finished_at).getTime() >= new Date(day_started_at).getTime(),
  );

export const separator = ' · ';
