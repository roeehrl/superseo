import contracts from '@superseo/api-contract/ops/admin/kill';
import { adminRoutes } from '../../declare.ts';
import { readSwitchStates, sayChange, setSwitch } from '../../domain/switches.ts';

export default adminRoutes(contracts, {
  'kill.list': {
    async run(ctx) {
      return {
        switches: await readSwitchStates(ctx, ['kill.outbound', 'kill.browser', 'kill.org_agents']),
      };
    },
  },

  'kill.outbound': {
    would: (ctx, input) => sayChange(ctx, 'kill.outbound', {}, input.on),
    run: (ctx, input) => setSwitch(ctx, { key: 'kill.outbound', isOn: input.on, reason: input.reason }),
  },

  'kill.org_agents': {
    would: (ctx, input) => sayChange(ctx, 'kill.org_agents', { orgId: input.org_id }, input.on),
    run: (ctx, input) =>
      setSwitch(ctx, {
        key: 'kill.org_agents',
        orgId: input.org_id,
        isOn: input.on,
        reason: input.reason,
      }),
  },

  // The live sessions are closed by their brokers, which read the switch and the event (04 section 5).
  'kill.browser': {
    would: (ctx, input) => sayChange(ctx, 'kill.browser', {}, input.on),
    run: (ctx, input) => setSwitch(ctx, { key: 'kill.browser', isOn: input.on, reason: input.reason }),
  },
});
