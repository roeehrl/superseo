/** The person whose notices, switches and times a call is about: always the caller. Chapter 05 sections 6.4 and 6.5. */
import type { MainRole } from '@superseo/api-contract/manifest/access';
import { digestRules } from '@superseo/api-contract/manifest/notices';
import { refuse } from '@superseo/api-contract/ops';
import type { NotificationSchedules } from '@superseo/db';
import { type Locale, resolveLocale } from '@superseo/i18n';
import { type Selectable, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { isZone } from '../release/zone.ts';

export type Schedule = Selectable<NotificationSchedules>;

export interface NoticeReader {
  readonly membership_id: string;
  readonly identity_id: string;
  readonly role: MainRole;
  readonly locale: Locale;
  /** In force for their notices. A zone that the program does not know is passed over, as the notifier does. */
  readonly zone: string;
  /** Null until they set something. */
  readonly schedule: Schedule | null;
}

/** The caller's membership. A platform agent and a job are nobody's, so nothing here is theirs. */
export function ownMembership(ctx: ReadContext): string {
  const id = ctx.who.membership_id;
  if (id === null) throw refuse.scope('This belongs to one person, and the caller works for none.');
  return id;
}

export async function readReader(ctx: ReadContext): Promise<NoticeReader> {
  const membershipId = ownMembership(ctx);
  const { rows } = await sql<{
    identity_id: string;
    role: MainRole;
    locale: string | null;
    time_zone: string | null;
  }>`select identity_id, role, locale, time_zone from app.people_of_org()
    where membership_id = ${membershipId}`.execute(ctx.trx);
  const [person] = rows;
  if (person === undefined) throw refuse.notFound('member');
  const organization = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const schedule =
    (await ctx.trx
      .selectFrom('notification_schedules')
      .selectAll()
      .where('org_id', '=', ctx.orgId)
      .where('membership_id', '=', membershipId)
      .executeTakeFirst()) ?? null;
  const wanted = schedule?.time_zone ?? person.time_zone;
  const zone = [wanted, organization.time_zone].find((name) => name !== null && isZone(name)) ?? 'UTC';
  return {
    membership_id: membershipId,
    identity_id: person.identity_id,
    role: person.role,
    locale: resolveLocale(person.locale),
    zone,
    schedule,
  };
}

/** What holds until the person chooses. */
export const startingTimes = {
  digest_at: digestRules.default_at,
  review_day: digestRules.default_review_day,
} as const;
