/**
 * Which streams have stopped, and why, for Today and Status on the phone. What waits for a yes is no stop, and what is
 * said already by its notice or its standing approval is not said twice. Chapter 18b sections 6.1 and 6.7.
 */
import type { DataOf } from '@superseo/screens/define';

type Runway = DataOf<'main', 'queue.runway_get'>;
type Stream = Runway['products'][number]['streams'][number];

const stops = [
  'standing_approval_paused',
  'mailbox_paused',
  'outbound_paused',
  'handoff_waits',
  'connection_lost',
  'connection_paused',
  'sign_in_lost',
  'account_paused',
] as const satisfies readonly NonNullable<Stream['why']>[];
export type Why = (typeof stops)[number];
const isStop = (why: string): why is Why => (stops as readonly unknown[]).includes(why);

export interface StoppedStream {
  readonly key: string;
  readonly why: Why;
  readonly stream: Pick<Stream, 'key' | 'name'>;
  readonly waits_for: string | null;
  readonly move: Stream['move'];
}

export function stoppedStreams(
  runway: Runway,
  { said, without = [] }: { said: ReadonlySet<string>; without?: readonly Why[] },
): readonly StoppedStream[] {
  return runway.products.flatMap(({ product_id, streams }) =>
    streams.flatMap((stream) =>
      // A part of a stream can stand still while the rest goes on, such as one mailbox of two.
      stream.held.flatMap(({ why, waits_for, move }) => {
        if (!isStop(why) || without.includes(why)) return [];
        const about = [move.record?.id, stream.mailbox_id, stream.account_id];
        if (about.some((id) => id != null && said.has(id))) return [];
        const key = [product_id, stream.key, why, move.record?.id].join(' ');
        return [{ key, why, stream, waits_for, move }];
      }),
    ),
  );
}
