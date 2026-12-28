/**
 * The desk of a step that follows from an act on something else: the tasks that wait with a paused account, the
 * standing approval that pauses itself with a warning. Each has an event of its own, and it says nothing of the
 * record that the call is about. Written through this desk it is no event of the call, so the pipeline still
 * writes the call's own one.
 */
import type { WriteContext } from '../../context.ts';
import { writeEvent } from '../../hub/write.ts';
import { type Desk, deskOf } from '../release/desk.ts';

export function asideOf(ctx: WriteContext): Desk {
  const { trx, orgId, port } = ctx;
  return {
    ...deskOf(ctx),
    call: {
      ...port,
      emit: (event) =>
        writeEvent(
          {
            trx,
            caller: port.caller,
            operation: port.operation,
            orgId,
            jobs: {
              add: (_trx, { kind, payload, run_at, key, queue }) =>
                ctx.enqueue({
                  kind,
                  payload,
                  ...(run_at == null ? {} : { run_at }),
                  ...(key == null ? {} : { key }),
                  ...(queue == null ? {} : { queue }),
                }),
            },
          },
          event,
        ),
    },
  };
}
