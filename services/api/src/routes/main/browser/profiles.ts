/** The profiles of `browser`: where an account is signed in, and starting one afresh. 21 section 14.1. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/browser';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { isOutOfReach, removeOnRunner, tellRunner } from '../../../domain/browser/door.ts';
import { findProfile, inUse, type ProfileRow, showProfiles } from '../../../domain/browser/profiles.ts';
import { raiseSignIn } from '../../../domain/browser/sign-ins.ts';
import { runwayJob } from '../../../domain/runway/consumer.ts';
import { writeEvent } from '../../../hub/index.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

const why = 'It was reset. The next session needs a fresh sign-in';

const placeOf = (profile: ProfileRow): string =>
  profile.place === 'cloud' ? 'in the cloud' : 'on its runner';

/**
 * The task that asks for the sign-in has an event of its own, and it says nothing of the profile. Written like
 * this it is no event of the call, so the pipeline writes the call's own one too, about the profile.
 */
const besides = (ctx: WriteContext): PortCall<Trx> => ({
  ...ctx.port,
  emit: ({ name, ...event }) =>
    writeEvent(
      {
        trx: ctx.trx,
        caller: ctx.port.caller,
        operation: ctx.port.operation,
        orgId: ctx.orgId,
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
      { name, ...event },
    ),
});

async function resettable(ctx: ReadContext, id: string, lock = false): Promise<ProfileRow> {
  const profile = await findProfile(ctx, id, lock);
  if (profile.state === 'signing_in') {
    throw refuse.state(
      'signing in',
      'A sign-in is open for it. Finish or stop that first.',
      'browser.session_list',
    );
  }
  if ((await inUse(ctx, id)) !== null) {
    throw refuse.state('in use', 'A session uses it now. Stop the session first.', 'browser.session_close');
  }
  return profile;
}

export const profiles = mainPart(contracts, {
  'browser.profile_list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const rows = await ctx.trx
        .selectFrom('browser_profiles')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .$if(input.account_id !== undefined, (query) =>
          query.where('account_id', '=', input.account_id ?? ''),
        )
        .$if(input.runner_id !== undefined, (query) => query.where('runner_id', '=', input.runner_id ?? null))
        .$if(input.place !== undefined, (query) => query.where('place', '=', input.place ?? ''))
        .$if(input.state !== undefined, (query) => query.where('state', '=', input.state ?? ''))
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const show = await showProfiles(ctx, rows.slice(0, input.limit));
      return toPage(rows, input.limit, (row) => [row.created_at, row.id], show);
    },
  },

  'browser.profile_reset': {
    async would(ctx, { profile_id }) {
      const profile = await resettable(ctx, profile_id);
      const { account } = (await showProfiles(ctx, [profile]))(profile);
      if (await isOutOfReach(ctx, profile.runner_id)) {
        return {
          what: `Ends the sign-in of ${account.handle} on a runner that was revoked. Nothing reaches that machine any more: delete its cookies there by hand, and sign out the other sessions on the site itself.`,
        };
      }
      return {
        what: `Deletes the cookies of ${account.handle} ${placeOf(profile)}. Nothing runs there until a person has signed in again. Sign out the other sessions on the site itself too.`,
      };
    },
    async run(ctx, { profile_id }) {
      const profile = await resettable(ctx, profile_id, true);
      const revision = Number(profile.revision) + 1;
      const emptied = {
        // Without its key the file cannot be opened any more. The broker of the place is told below to delete it.
        file_key: null,
        wrapped_key: null,
        signed_in_origins: [],
        keep_alive_due_at: null,
        sign_in_ends_at: null,
        state_reason: why,
        // No session that was copied before can write its cookies back, and what lies in the place is void until
        // the next write-back.
        revision,
        reset_revision: revision,
      };
      if (profile.state === 'ready') {
        await ctx.transition({
          table: 'browser_profiles',
          id: profile.id,
          from: ['ready'],
          to: 'needs_sign_in',
          set: emptied,
        });
      } else {
        // The site signed it out, or a crash left it stale. Its cookies are still there, and go too.
        await ctx.trx
          .updateTable('browser_profiles')
          .set(emptied)
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', profile.id)
          .execute();
      }
      const after = await findProfile(ctx, profile.id);
      const shown = (await showProfiles(ctx, [after]))(after);
      ctx.record({ kind: 'browser_profile', id: profile.id, name: String(shown.account.handle) });
      const task_id = await raiseSignIn(besides(ctx), profile.id, why);
      await ctx.enqueue(runwayJob(ctx.orgId));
      // Last, because it cannot be undone. A cloud broker that is away deletes it when it is back.
      const message = { kind: 'profile_reset', profile_id } as const;
      if (profile.place === 'cloud') await tellRunner(ctx, null, message);
      const on_runner = await removeOnRunner(ctx, profile.runner_id, message);
      return { ...shown, on_runner, task_id };
    },
  },
});
