/**
 * The scope of a standing approval as the API has it, and back. Two names differ from what is stored: a call says
 * `campaign_id`, and leaves out what the kind does not have.
 */
import { type StandingKind, standingKind } from '@superseo/api-contract/manifest/standing-kinds';
import { RefusedError } from '@superseo/api-contract/ops';
import type { standingScopeSchema } from '@superseo/api-contract/ops/main/standing';
import type { z } from 'zod';
import { readScope, type ScopeNames, scopeSentence } from '../release/scope.ts';

export type GivenScope = z.output<typeof standingScopeSchema>;

/** The kinds whose scope may name no campaign: work that belongs to none. */
const mayHaveNoCampaign: readonly string[] = ['post_api', 'reply_api', 'browser_post', 'email_answer'];

/** What `standing_approvals.scope` would hold. Whether it fits the kind is asked by the release rule. */
export function storedScope(kind: string, { campaign_id, ...scope }: GivenScope): Record<string, unknown> {
  const campaign = campaign_id === undefined && mayHaveNoCampaign.includes(kind) ? null : campaign_id;
  return Object.fromEntries(
    Object.entries({ ...scope, campaign }).filter(([, value]) => value !== undefined),
  );
}

export function shownScope(scope: unknown): GivenScope {
  const { campaign, ...held } = scope as Record<string, unknown>;
  return { ...held, ...(campaign === undefined ? {} : { campaign_id: campaign }) } as GivenScope;
}

export const campaignOf = (scope: unknown): string | null => shownScope(scope).campaign_id ?? null;

/** The one kind of text that a scope covers. Null: it names several, or none. */
export function onlyTextKind(scope: unknown): string | null {
  const kinds = shownScope(scope).text_kinds ?? [];
  return kinds.length === 1 ? (kinds[0] ?? null) : null;
}

/** The sentence of a stored scope. One that no longer reads as its kind asks is named by what the kind covers. */
export function sentenceOf(kind: StandingKind, scope: unknown, names: ScopeNames): string {
  try {
    return scopeSentence(readScope(kind, scope), names);
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    return `${standingKind(kind).covers}, for ${names.product}.`;
  }
}
