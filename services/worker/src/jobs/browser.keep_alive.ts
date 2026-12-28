/**
 * The short visit before a sign-in would lapse, so that a site asks for a code less often. Chapter 04 section 7.1,
 * chapter 21 section 14. The visit is a session like any other, and the broker works it by itself: it opens the
 * account's site, writes nothing there, and tells how long the sign-in lasts now, or that it is lost.
 */
import { doorOf } from '@superseo/api/domain/browser/door';
import { queueKeepAlive } from '@superseo/api/domain/browser/keep-alive';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { contextFor } from '../operation-context.ts';

export default defineJob({
  kind: 'browser.keep_alive',
  payload: z.object({ org_id: z.uuid(), account_id: z.uuid() }),
  async run(ctx, { org_id, account_id }) {
    await ctx.inOrg(org_id, (call) =>
      queueKeepAlive(
        {
          call,
          machines: ctx.ports.machines,
          platform_hosts: doorOf(contextFor(call, ctx)).platform_hosts,
        },
        account_id,
      ),
    );
    return undefined;
  },
});
