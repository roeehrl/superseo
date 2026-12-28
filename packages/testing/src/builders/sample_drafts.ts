/**
 * A draft in any state of chapter 21 section 6, with as many versions as it had and the result of each of the eight
 * checks. `buildDraft` of `draft.ts` makes the one that is ready, for the tests that need no more.
 */
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import type { Drafts, DraftVersions, GuardrailChecks } from '@superseo/db';
import type { Build, Given } from './build.ts';

type CheckKey = (typeof guardrailChecks)[number]['key'];

export interface WrittenVersion extends Omit<Given<DraftVersions>, 'draft_id' | 'org_id' | 'version'> {
  readonly id: string;
  /** What a check gave when it was not a pass. Left out: all eight passed. `null`: they still run. */
  readonly checks?: Partial<Record<CheckKey, Given<GuardrailChecks>>> | null;
}

export interface WrittenDraft extends Given<Drafts, 'org_id' | 'product_id' | 'venue_id'> {
  /** The oldest first. The state of the last one's checks is told by what they gave. */
  readonly versions: readonly WrittenVersion[];
}

const isBad = (result: string | undefined) => result === 'fail' || result === 'warn' || result === 'stale';

export async function buildWrittenDraft(build: Build, { versions, ...values }: WrittenDraft) {
  const { state = 'ready' } = values;
  const draft = await build.row('drafts', {
    text_kind: 'post',
    ...(state === 'sent' ? { sent_at: build.at() } : {}),
    ...(state === 'discarded' ? { discarded_at: build.at() } : {}),
    ...(state === 'stale' ? { stale_reason: 'A fact it rests on was changed' } : {}),
    ...values,
  });
  for (const [n, { checks = {}, ...version }] of versions.entries()) {
    const results = Object.values(checks ?? {}).map((given) => given?.result);
    const checked_at = version.checked_at ?? version.created_at ?? build.at();
    await build.row('draft_versions', {
      author_kind: 'platform_agent',
      ...((version.author_kind ?? 'platform_agent') === 'platform_agent'
        ? { author_agent_type: 'drafter', author_provider: 'anthropic' }
        : {}),
      check_state:
        checks === null
          ? 'checking'
          : results.some(isBad)
            ? 'flagged'
            : results.includes('not_run')
              ? 'not_run'
              : 'passed',
      ...version,
      checked_at: checks === null ? null : checked_at,
      org_id: values.org_id,
      draft_id: draft.id,
      version: n + 1,
    });
    if (checks === null) continue;
    for (const { key } of guardrailChecks) {
      const given = checks[key as CheckKey];
      await build.row('guardrail_checks', {
        org_id: values.org_id,
        product_id: values.product_id,
        draft_version_id: version.id,
        check_key: key,
        result: 'pass',
        ran_at: checked_at,
        created_at: checked_at,
        ...given,
      });
    }
  }
  return draft;
}
