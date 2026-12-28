/** Makes the calls of one rule and remembers whether one was refused. */
import type { RefusalReason } from '@superseo/api-contract/primitives';
import type { MainOperationName } from '@superseo/api-contract/registry';
import type { RunKit } from '../../define.ts';
import { isRow, type Row } from '../shared.ts';

export function hands(kit: RunKit) {
  let refused = false;
  return {
    /** `fine` names the refusals that say that nothing is left to do, such as an audit that runs already. */
    async call(operation: MainOperationName, input: Row, fine: readonly RefusalReason[] = []): Promise<Row> {
      const answer = await kit.call(operation, input);
      if (answer.status === 'refused' && !fine.includes(answer.refusal.reason)) refused = true;
      return answer.status === 'ok' && isRow(answer.data) ? answer.data : {};
    },
    get verdict() {
      return refused ? ('model' as const) : ('settled' as const);
    },
  };
}
