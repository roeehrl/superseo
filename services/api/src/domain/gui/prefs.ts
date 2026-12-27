/** A person's own settings in one app: `gui_prefs`, chapter 27 section 2. */

import { refuse } from '@superseo/api-contract/ops';
import { appModeSchema, appThemeSchema, showingLevelSchema } from '@superseo/api-contract/ops/main/gui';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { personOf } from './views.ts';

/** The value of `gui_prefs.app` for the app of a server. */
export const appOf = ({ server }: Pick<ReadContext, 'server'>): 'app' | 'admin' =>
  server === 'admin' ? 'admin' : 'app';

/** What holds until the person chooses. The showing level is D44. */
const atFirst = { showing_level: 'checkpoints', mode: 'simple', theme: 'day' } as const;

type Prefs = {
  showing_level: z.infer<typeof showingLevelSchema>;
  mode: z.infer<typeof appModeSchema>;
  theme: z.infer<typeof appThemeSchema>;
};

export async function readPrefs(ctx: ReadContext): Promise<Prefs> {
  const { identityId } = personOf(ctx);
  // The row belongs to the person and to no organization, so it follows them everywhere (02 section 4).
  const row = await ctx.trx
    .selectFrom('gui_prefs')
    .select(['showing_level', 'mode', 'theme'])
    .where('identity_id', '=', identityId)
    .where('app', '=', appOf(ctx))
    .executeTakeFirst();
  return {
    showing_level: showingLevelSchema.parse(row?.showing_level ?? atFirst.showing_level),
    /** The admin app has none: its operation leaves it out. */
    mode: appModeSchema.parse(row?.mode ?? atFirst.mode),
    theme: appThemeSchema.parse(row?.theme ?? atFirst.theme),
  };
}

/** `gui.prefs_set`: what is given changes, for this person in this app, and the rest stays. */
export async function savePrefs(
  ctx: WriteContext,
  given: { readonly [Key in keyof Prefs]?: Prefs[Key] | undefined },
): Promise<Prefs> {
  const { identityId } = personOf(ctx);
  const changes = Object.fromEntries(
    Object.entries(given).filter(([, value]) => value !== undefined),
  ) as Partial<Prefs>;
  if (Object.keys(changes).length === 0) {
    throw refuse.invalid('showing_level', 'Give at least one setting to change.');
  }
  const before = await readPrefs(ctx);
  const after = { ...before, ...changes };
  if ((Object.keys(after) as (keyof Prefs)[]).every((key) => after[key] === before[key])) {
    ctx.unchanged();
    return before;
  }
  const app = appOf(ctx);
  // Only what was given is written over: another device may change another setting at the same time.
  const { id } = await ctx.trx
    .insertInto('gui_prefs')
    .values({
      identity_id: identityId,
      app,
      showing_level: after.showing_level,
      mode: app === 'app' ? after.mode : null,
      theme: after.theme,
    })
    .onConflict((conflict) => conflict.columns(['identity_id', 'app']).doUpdateSet(changes))
    .returning('id')
    .executeTakeFirstOrThrow();
  ctx.record({ kind: 'gui_pref', id });
  ctx.audit({ details: changes });
  return readPrefs(ctx);
}
