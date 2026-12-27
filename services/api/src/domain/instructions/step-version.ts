/** How a version of a layer of the platform changes its state. Chapter 16 section 11.2, chapter 21 section 25. */
import type { InstructionVersionState } from '@superseo/api-contract/manifest/machines/instruction_version';
import type { WriteContext } from '../../context.ts';
import { moveRow } from '../machines/move.ts';

/** A version of a layer of the platform goes along the machine of `instruction_versions`. */
export async function stepVersion(
  ctx: WriteContext,
  id: string,
  from: readonly InstructionVersionState[],
  to: InstructionVersionState,
  set: Readonly<Record<string, unknown>> = {},
): Promise<void> {
  const { operation } = ctx.port;
  const moved = await moveRow(ctx.trx, {
    table: 'instruction_versions',
    id,
    from,
    to,
    set,
    now: ctx.now,
    operation,
  });
  if (moved === null) throw new Error(`The version ${id} is not ${from.join(' or ')}`);
}
