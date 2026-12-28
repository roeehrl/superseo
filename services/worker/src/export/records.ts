/**
 * What an export may hold: the organization's own records, by the names of their tables. Chapter 19 section
 * 24, chapter 24 section 2. A table that is not here cannot be exported, so a new one has to be let in.
 *
 * Left out on purpose: what is one member's own (chat, saved queries, sign-ins, devices), secrets and their
 * places, the prompts and other content of runs, which can hold the platform's own material, and the tables
 * that only make the program work.
 */
import type { ObservabilitySubject } from '@superseo/api-contract/manifest/guardrails';
import { z } from 'zod';
import type { Shows } from './level.ts';

export const exportRecords = [
  'products',
  'product_sources',
  'product_profile',
  'facts',
  'never_say',
  'named_products',
  'install_paths',
  'opportunities',
  'plans',
  'plan_items',
  'campaigns',
  'audits',
  'audit_findings',
  'site_pages',
  'search_rows',
  'prompt_sets',
  'prompts',
  'tracked_queries',
  'samples',
  'answer_mentions',
  'answer_citations',
  'store_listings',
  'store_reviews',
  'store_experiments',
  'metric_sources',
  'metric_snapshots',
  'annotations',
  'insights',
  'revisions',
  'weekly_reviews',
  'assets',
  'links',
  'link_clicks',
  'drafts',
  'draft_versions',
  'guardrail_checks',
  'approvals',
  'standing_approvals',
  'placements',
  'accounts',
  'handoffs',
  'tasks',
  'audiences',
  'leads',
  'lead_people',
  'lead_facts',
  'lead_events',
  'sequences',
  'sequence_steps',
  'sequence_enrollments',
  'sequence_messages',
  'suppression',
  'org_lessons',
  'runs',
  'run_steps',
  'model_calls',
  'audit_log',
  'access_log',
  'mcp_calls',
  'memberships',
] as const;

/** Columns that no export holds, in whatever table they stand. */
const hiddenEverywhere =
  /(^|_)(secret|secrets|ciphertext|token|token_hash|password|header_secret_id|r2_key|embedding|embedding_model)$/;

/** A model's own id is never shown to an organization, at any level (16 section 13.2). */
const hiddenIn: Readonly<Record<string, readonly string[]>> = {
  model_calls: ['model', 'provider_request_id', 'error_detail'],
  runs: ['model_pairs'],
};

/** The platform's material that the organization's level decides on (16 section 13.2). */
const levelled: Readonly<
  Record<string, { readonly subject: ObservabilitySubject; readonly columns: readonly string[] }>
> = {
  model_calls: { subject: 'model_routes', columns: ['route_kind', 'route_reason', 'route_version'] },
  run_steps: { subject: 'run_trace', columns: ['operation', 'failed_reason', 'waits_for'] },
};

export function isExported(table: string, column: string, shows: Shows): boolean {
  if (hiddenEverywhere.test(column) || hiddenIn[table]?.includes(column)) return false;
  const rule = levelled[table];
  return !rule?.columns.includes(column) || shows(rule.subject);
}

/** `files.holds` and `export_schedules.holds` of an export of an organization. */
export const holdsSchema = z.object({
  records: z.array(z.enum(exportRecords)).min(1),
  /** The first and the last day, by the record's own time, in UTC. Left out: everything that is kept. */
  from: z.iso.date().nullish(),
  to: z.iso.date().nullish(),
  window_days: z.union([z.literal(7), z.literal(28), z.literal(90), z.literal(365)]).nullish(),
  product_id: z.uuid().nullish(),
});
export type ExportHolds = z.output<typeof holdsSchema>;

/** The export of the platform's own log: a file with no organization. */
export const platformHoldsSchema = z.object({
  records: z.array(z.enum(['audit_log'])).min(1),
  from: z.iso.date().nullish(),
  to: z.iso.date().nullish(),
});
