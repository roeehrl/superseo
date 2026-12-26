/** Who is told, and by which channels. Chapter 28 section 8.2, chapter 05 sections 6.2, 6.4 and 6.5. */
import type { NoticeChannel } from '@superseo/api-contract/manifest/notices';
import type { NotificationRules, Trx } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { mayNotApprove } from './api.ts';
import type { Thing } from './things.ts';
import type { QuietHours } from './timing.ts';
import { localeOf, type Reader } from './words/index.ts';
import { knownZone } from './zone.ts';

export type Rule = Selectable<NotificationRules>;

export interface Person {
  readonly membership_id: string;
  readonly identity_id: string;
  readonly role: string;
  readonly name: string;
  readonly email: string;
  readonly locale: string | null;
  readonly time_zone: string | null;
}

/** The active members, the longest member first. */
export async function listPeople(trx: Trx): Promise<readonly Person[]> {
  const { rows } = await sql<Person>`
    select membership_id, identity_id, role, name, email, locale, time_zone from app.people_of_org()
    where state = 'active' and identity_state = 'active'`.execute(trx);
  return rows;
}

const owners = (people: readonly Person[]) => people.filter(({ role }) => role === 'owner');

/** Those who may decide on the thing today, by the approver rule in force. */
async function approvers(
  trx: Trx,
  orgId: string,
  thing: Pick<Thing, 'needs'>,
  people: readonly Person[],
): Promise<readonly Person[]> {
  const about = thing.needs ?? { account_id: null, mailbox_id: null };
  const may: Person[] = [];
  for (const person of people) {
    const not = await mayNotApprove(trx, orgId, { id: person.membership_id, role: person.role }, about);
    if (not === null) may.push(person);
  }
  return may.length > 0 ? may : owners(people);
}

/** The first step: the person it belongs to, when they can still act, and otherwise whoever may. */
export async function firstToTell(
  trx: Trx,
  orgId: string,
  rule: Pick<Rule, 'reaches'>,
  thing: Pick<Thing, 'needs' | 'owner'>,
): Promise<readonly Person[]> {
  const people = await listPeople(trx);
  if (rule.reaches === 'approvers') return approvers(trx, orgId, thing, people);
  const owner = people.find(({ membership_id, role }) => membership_id === thing.owner && role !== 'viewer');
  if (rule.reaches === 'record_owner_and_owners') {
    return [...new Set([...(owner === undefined ? [] : [owner]), ...owners(people)])];
  }
  const may = await approvers(trx, orgId, thing, people);
  if (owner === undefined) return may;
  return thing.needs === null || may.includes(owner) ? [owner] : may;
}

export async function backupPerson(trx: Trx, orgId: string): Promise<Person | null> {
  const settings = await trx
    .selectFrom('org_settings')
    .select('backup_person_id')
    .where('org_id', '=', orgId)
    .executeTakeFirst();
  const id = settings?.backup_person_id ?? null;
  if (id === null) return null;
  return (await listPeople(trx)).find(({ membership_id }) => membership_id === id) ?? null;
}

export const everyOwner = async (trx: Trx): Promise<readonly Person[]> => owners(await listPeople(trx));

/** How a person set their notices, with what holds until they do. */
export interface Settings extends QuietHours, Reader {
  readonly digest_on: boolean;
  readonly digest_at: string;
  readonly review_day: string;
}

export async function settingsOf(trx: Trx, orgId: string, person: Person): Promise<Settings> {
  const organization = await trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', orgId)
    .executeTakeFirstOrThrow();
  const row = await trx
    .selectFrom('notification_schedules')
    .selectAll()
    .where('membership_id', '=', person.membership_id)
    .executeTakeFirst();
  return {
    quiet_from: row?.quiet_from ?? null,
    quiet_until: row?.quiet_until ?? null,
    zone: knownZone(row?.time_zone ?? person.time_zone, knownZone(organization.time_zone, 'UTC')),
    locale: localeOf(person.locale),
    digest_on: row?.digest_on ?? true,
    digest_at: row?.digest_at ?? '07:00',
    review_day: row?.review_day ?? 'monday',
  };
}

/** The channels that a person left on for an event. A stop keeps the platform's own where none is left. */
export async function channelsFor(
  trx: Trx,
  rule: Pick<Rule, 'event' | 'urgency' | 'channels'>,
  membershipId: string,
): Promise<readonly NoticeChannel[]> {
  const prefs = await trx
    .selectFrom('notification_prefs')
    .select(['channel', 'is_on'])
    .where('membership_id', '=', membershipId)
    .where('event', '=', rule.event)
    .execute();
  const off = new Set(prefs.filter(({ is_on }) => !is_on).map(({ channel }) => channel));
  // The digest is an email, so the switch of the email holds for both.
  const kept = rule.channels.filter((channel) => !off.has(channel === 'digest' ? 'email' : channel));
  const left = rule.urgency === 'stop' && kept.length === 0 ? rule.channels : kept;
  return left as readonly NoticeChannel[];
}
