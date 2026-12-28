/** A source that a person has to mend: one task while it is open, and it is done when the source reads again. */
import { raiseTask } from '@superseo/api/machines';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { CollectorRun } from '../collecting/index.ts';

export { repaired } from '../collecting/index.ts';

const kind = 'measure.repair';

export const askForRepair = (
  call: PortCall<Trx>,
  { product_id, source }: Pick<CollectorRun, 'product_id' | 'source'>,
  { title, reason }: { readonly title: string; readonly reason: string },
): Promise<string | null> =>
  raiseTask(call, { product_id, kind, title, reason, record: { kind: 'metric_source', id: source.id } });
