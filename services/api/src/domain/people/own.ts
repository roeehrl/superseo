/** What a person holds themselves: their profile and their sign-ins. Chapter 18b section 4.2, chapter 24 section 4. */
import { refuse } from '@superseo/api-contract/ops';
import { endSession, listSessions } from '../../auth/sessions.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { checkTimeZone } from '../org_data/organization.ts';

/** The person who calls, or whose agent does. An agent of the platform has neither a profile nor a sign-in. */
function personOf(ctx: ReadContext): string {
  const { identity_id } = ctx.who;
  if (identity_id !== null) return identity_id;
  throw refuse.never({ text: 'It is about the person who calls, and no person does.', screen: 'Settings' });
}

export async function updateProfile(
  ctx: WriteContext,
  input: {
    name?: string | undefined;
    locale?: string | null | undefined;
    time_zone?: string | null | undefined;
  },
) {
  const id = personOf(ctx);
  const time_zone =
    typeof input.time_zone === 'string' ? await checkTimeZone(ctx.trx, input.time_zone) : input.time_zone;
  const asked = { name: input.name, locale: input.locale, time_zone };
  const before = await ctx.trx
    .selectFrom('identities')
    .select(['name', 'email', 'locale', 'time_zone'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const changed = (['name', 'locale', 'time_zone'] as const).filter(
    (field) => asked[field] !== undefined && asked[field] !== before[field],
  );
  const after = {
    name: asked.name ?? before.name,
    email: before.email,
    locale: asked.locale === undefined ? before.locale : asked.locale,
    time_zone: asked.time_zone === undefined ? before.time_zone : asked.time_zone,
  };
  ctx.record({ kind: 'identity', id, name: after.name });
  ctx.audit({ details: { changed } });
  if (changed.length === 0) ctx.unchanged();
  else {
    const { name, locale } = after;
    await ctx.trx
      .updateTable('identities')
      .set({ name, locale, time_zone: after.time_zone })
      .where('id', '=', id)
      .execute();
  }
  return after;
}

export async function ownSessions(ctx: ReadContext) {
  const identityId = personOf(ctx);
  const current = ctx.caller.kind === 'person' ? ctx.caller.sessionId : null;
  const sessions = await listSessions(ctx.trx, { server: ctx.server, identityId, now: ctx.now });
  return sessions.map((session) => ({ ...session, is_current: session.id === current }));
}

/** One that is over, one of the admin app and one of somebody else are not found alike. */
async function ownSession(ctx: ReadContext, id: string) {
  const found = (await ownSessions(ctx)).find((session) => session.id === id);
  if (found === undefined) throw refuse.notFound('session');
  return found;
}

export async function sayEnd(ctx: ReadContext, id: string): Promise<{ what: string }> {
  const { device_name, is_current, last_used_at } = await ownSession(ctx, id);
  const device = device_name === '' ? 'An unnamed device' : device_name;
  const used = `It was last used on ${last_used_at.toISOString().slice(0, 10)}.`;
  return {
    what: is_current
      ? `${device} would be signed out. It is the one you are using now.`
      : `${device} would be signed out, and gets no more notices. ${used}`,
  };
}

export async function endOwnSession(ctx: WriteContext, id: string) {
  const { device_name, is_current, kind } = await ownSession(ctx, id);
  if (!(await endSession(ctx.trx, id))) throw refuse.notFound('session');
  ctx.record({ kind: 'session', id, name: device_name });
  ctx.audit({ details: { kind, was_current: is_current } });
  return { id, device_name, state: 'ended' as const, was_current: is_current };
}
