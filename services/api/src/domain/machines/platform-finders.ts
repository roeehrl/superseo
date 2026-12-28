/** The timers of the platform's own records, which no organization has: its knowledge and its playbooks. */

import type { JobToQueue } from '@superseo/api-contract/ports';
import { sql } from 'kysely';
import type { Finder, Found } from './finders.ts';

const verify = (row: Found): JobToQueue => ({
  kind: 'research.verify',
  payload: { knowledge_item_id: row.id },
  key: `research.verify:${row.id}`,
});

export const platformFinders: readonly Finder[] = [
  {
    timer: 'knowledge_verification',
    table: 'knowledge_items',
    query: () => sql`
      select k.id, coalesce(k.verify_due_at, k.last_verified_at + make_interval(days => k.verify_every_days)) as due_at
      from knowledge_items k where k.state = 'live'`,
    job: verify,
    async change(row, { call, machines }) {
      await machines.transition(call, { table: 'knowledge_items', id: row.id, to: 'due' });
      return undefined;
    },
  },
  {
    timer: 'knowledge_dated_change_watch',
    table: 'knowledge_items',
    looksBack: true,
    // At midnight UTC: every Monday, and every day in the 30 days before the change takes effect.
    query: ({ midnight, since }) => sql`
      select k.id, ${midnight}::timestamptz as due_at from knowledge_items k
      where k.state in ('live', 'due') and k.effective_on >= (${midnight}::timestamptz at time zone 'UTC')::date
        and ${midnight}::timestamptz > ${since}
        and (extract(isodow from ${midnight}::timestamptz at time zone 'UTC') = 1
          or k.effective_on <= (${midnight}::timestamptz at time zone 'UTC')::date + 30)`,
    job: (row) => ({
      kind: 'research.watch',
      payload: { knowledge_item_id: row.id },
      key: `research.watch:${row.id}`,
    }),
  },
  {
    timer: 'knowledge_proposal_expiry',
    table: 'learning_proposals',
    query: () => sql`select l.id, coalesce(l.expires_at, l.created_at + interval '90 days') as due_at
      from learning_proposals l where l.org_id is null and l.state in ('proposed', 'compared')`,
    async change(row, { call, machines }) {
      await machines.transition(call, { table: 'learning_proposals', id: row.id, to: 'expired' });
      return undefined;
    },
  },
  {
    timer: 'playbook_shadow',
    table: 'playbook_versions',
    query: () => sql`select p.id, p.shadow_ends_at as due_at from playbook_versions p
      where p.state = 'in_shadow' and p.shadow_ends_at is not null`,
    async change(row, { call, machines, when }) {
      await machines.transition(call, { table: 'playbook_versions', id: row.id, to: 'in_evaluation' });
      await sql`update shadow_runs set ended_at = ${when.now}, how_ended = 'end_date'
        where candidate_playbook_version_id = ${row.id} and ended_at is null`.execute(call.trx);
      return undefined;
    },
  },
];
