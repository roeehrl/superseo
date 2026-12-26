/** Drafts with a version that passed its eight checks. Chapter 27 section 9. */
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import { json } from '@superseo/db';
import type { Build } from './build.ts';
import { buildVenue } from './venue.ts';

export interface DraftValues {
  readonly org_id: string;
  readonly product_id: string;
  readonly venue_id?: string;
  readonly body?: string;
  readonly text_kind?: string;
  /** The facts that the text rests on. */
  readonly fact_ids?: readonly string[];
}

/** An agent's draft that is ready to be asked for. */
export async function buildDraft(build: Build, values: DraftValues) {
  const { org_id, product_id, fact_ids = [] } = values;
  const draft = await build.row('drafts', {
    org_id,
    product_id,
    venue_id: values.venue_id ?? (await buildVenue(build)).id,
    text_kind: values.text_kind ?? 'weekly_note',
    state: 'ready',
    title: 'A note',
  });
  const version = await build.row('draft_versions', {
    org_id,
    draft_id: draft.id,
    version: 1,
    author_kind: 'platform_agent',
    author_agent_type: 'drafter',
    body: values.body ?? `A note, number ${build.next()}`,
    check_state: 'passed',
    facts_used: json(fact_ids.map((fact_id) => ({ fact_id }))) as never,
  });
  for (const { key } of guardrailChecks) {
    await build.row('guardrail_checks', {
      org_id,
      product_id,
      draft_version_id: version.id,
      check_key: key,
      result: 'pass',
    });
  }
  return { draft, version };
}
