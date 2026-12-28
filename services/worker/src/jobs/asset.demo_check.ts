/** Reads what an image or a video shows, and fails one with more than demo data. Chapter 11 section 5.5. */
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'asset.demo_check',
  payload: z.object({ org_id: z.uuid(), asset_id: z.uuid() }),
  async run({ inOrg, ports }, { org_id, asset_id }) {
    await ports.guardrails.runAssetCheck((work) => inOrg(org_id, work), { asset_id });
  },
});
