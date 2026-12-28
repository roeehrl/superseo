/**
 * What follows a change of state by itself, whichever handler or job made it. Both ways a state changes call this:
 * `transition` of `transition.ts` and `follow` of `../release/desk.ts`.
 */
import type { MachineTable, PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { lookAtMailbox } from '../controls/abuse-look.ts';
import { settlePlacementMechanismChecks } from '../metrics/mechanism-checks.ts';
import { tellOfLive } from '../sources/indexnow-live.ts';
import { markPages } from '../sources/page-marks.ts';
import type { Values } from './side-fields.ts';

export interface Changed {
  readonly table: MachineTable;
  readonly from: string;
  readonly to: string;
  /** The record after the change. */
  readonly row: Values;
  readonly params?: Values | undefined;
}

export async function afterChange(call: PortCall<Trx>, change: Changed): Promise<void> {
  if (change.from === change.to) return;
  await lookAtMailbox(call, change);
  await tellOfLive(call, change);
  await markPages(call, change);
  await settlePlacementMechanismChecks(call, change);
}
