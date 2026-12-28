/** `kill` of the admin registry: The switches that stop things. */
import { z } from 'zod';
import { idSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { typedReasonSchema } from '../fields.ts';
import { switchStateSchema } from './switch.ts';

const stopInput = {
  /** True stops it. False lets it go on. */
  on: z.boolean(),
  reason: typedReasonSchema,
};

export default adminContracts('kill', {
  'kill.list': operation({
    input: z.strictObject({}),
    /** The two for everyone first, then each organization that a switch was set for. */
    output: z.strictObject({ switches: z.array(switchStateSchema) }),
  }),

  'kill.outbound': operation({ input: z.strictObject(stopInput), output: switchStateSchema }),

  'kill.org_agents': operation({
    input: z.strictObject({ org_id: idSchema, ...stopInput }),
    output: switchStateSchema,
    show: { result: { screen: 'AdminOperations', params: { org: 'input.org_id' } } },
  }),

  'kill.browser': operation({ input: z.strictObject(stopInput), output: switchStateSchema }),
});
