/** The release step and the autonomy step, as the pipeline calls them. */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { definePort, type Parts } from '../../wiring/define.ts';
import { decideAutonomy } from './autonomy.ts';
import { type Desk, deskFor } from './desk.ts';
import { changedPlatform, decidePlatform, redeemPlatform } from './platform.ts';
import { closeChanged } from './sender.ts';
import { decideItem, redeemRow } from './step.ts';
import { tripStanding } from './trips.ts';

export default definePort(['release', 'autonomy'], (parts: Parts) => {
  const { appOrigin, hard } = parts.config;
  const desk = (call: PortCall<Trx>): Desk => deskFor(call, parts.ports.machines, hard);
  return {
    release: {
      decide: (call, item) =>
        call.caller.server === 'admin'
          ? decidePlatform(call, item, appOrigin)
          : decideItem(desk(call), item, appOrigin),
      redeem: (call, approvalId) =>
        call.caller.server === 'admin' ? redeemPlatform(call, approvalId) : redeemRow(desk(call), approvalId),
      changed: (call, approvalId) =>
        call.caller.server === 'admin'
          ? changedPlatform(call, approvalId)
          : closeChanged(desk(call), approvalId),
      trip: (call, { trip, record }) => tripStanding(desk(call), trip, record),
    },
    autonomy: {
      // The admin registry has no autonomy table: its person lines wait for the platform owner.
      decide: async (call, asked) =>
        call.caller.server === 'admin' ? { outcome: 'go' } : decideAutonomy(desk(call), asked, appOrigin),
    },
  };
});
