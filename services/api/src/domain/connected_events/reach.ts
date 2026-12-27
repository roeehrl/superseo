/** Which notices reached a person: the rows of `notification_deliveries` that a channel carried to them. */
import { type RawBuilder, sql } from 'kysely';

/** Whether the delivery `alias` reached this member. One that is still held, or that failed, did not. */
export const reachedRow = (alias: string, membershipId: string): RawBuilder<boolean> =>
  sql<boolean>`${sql.ref(`${alias}.membership_id`)} = ${membershipId}::uuid
    and ${sql.ref(`${alias}.sent_at`)} is not null and ${sql.ref(`${alias}.failed_reason`)} is null`;
