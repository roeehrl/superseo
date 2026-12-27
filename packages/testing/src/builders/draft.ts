/**
 * Drafts with a version that passed its eight checks, standing approvals, approvals, placements and links.
 * Chapter 27 sections 5 and 9, chapter 28 section 2.
 */
import { createHash } from 'node:crypto';
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import { type Approvals, json, type Links, type Placements, type StandingApprovals } from '@superseo/db';
import type { Build, Given } from './build.ts';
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

const day = 86_400_000;

/** Chapter 24 section 7: sorted keys, no spare spaces, one Unicode form. */
function canonical(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value.normalize('NFC'));
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const fields = Object.entries(value)
    .filter(([, held]) => held !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${fields.map(([key, held]) => `${JSON.stringify(key)}:${canonical(held)}`).join(',')}}`;
}
const sha256 = (value: unknown): string => createHash('sha256').update(canonical(value)).digest('hex');

/**
 * A proposal of a place, 28 days long. The default scope is that of the kinds whose text a text kind names
 * (`post_api`, `reply_api`, `browser_post`): for another kind the test gives the scope. The fingerprint is
 * that of the fields, so two proposals of one scope collide, as they do in the product.
 */
export function buildStandingApproval(
  build: Build,
  values: Given<StandingApprovals, 'org_id' | 'product_id' | 'venue_id'>,
) {
  const kind = values.kind ?? 'post_api';
  const scoped = {
    product_id: values.product_id,
    kind,
    venue_id: values.venue_id,
    account_id: values.account_id ?? null,
    mailbox_id: values.mailbox_id ?? null,
    route: values.route ?? (kind === 'browser_post' || kind === 'directory_form' ? 'browser' : 'api'),
    scope: values.scope ?? { text_kinds: ['weekly_note'], campaign: null },
  };
  return build.row('standing_approvals', {
    fingerprint: sha256(scoped),
    caps: { per_day: 1, per_week: 3 },
    budget_cents: 100,
    ends_at: build.at(28 * day),
    proposed_by_kind: 'platform_agent',
    proposed_reason: 'The same kind of note was approved several times.',
    // The length of a standing approval is counted from here, so it follows the test's clock.
    created_at: build.at(),
    ...values,
    ...scoped,
  });
}

/**
 * A request that waits for a person, for seven days, because nothing covers it. The hash is that of the
 * payload, as the release step computes it. A request of a product is given its `product_id`.
 */
export function buildApproval(build: Build, values: Given<Approvals, 'org_id'>) {
  const payload = values.payload ?? { text: `A note, number ${build.next()}` };
  const decided = values.decided_at == null ? null : new Date(values.decided_at as string | Date);
  return build.row('approvals', {
    kind: 'item',
    operation: 'approval.request',
    asked_by_kind: 'platform_agent',
    waits_because: 'no_standing',
    expires_at: build.at(7 * day),
    payload_hash: sha256(payload),
    // Nobody decides what was not asked yet: one that was decided before now was asked before that.
    ...(decided !== null && decided < build.at() ? { created_at: decided } : {}),
    ...values,
    payload,
  });
}

/**
 * A post that the platform made through an API and that nobody has looked for yet. The route `by_hand` makes
 * it the post of a person, and `pull_request` gives it an open pull request.
 */
export function buildPlacement(
  build: Build,
  values: Given<Placements, 'org_id' | 'product_id' | 'venue_id'>,
) {
  const n = build.next();
  const route = values.route ?? 'api';
  return build.row('placements', {
    url: `https://place.example/posts/${n}`,
    posted_by_kind: route === 'by_hand' ? 'person' : 'platform',
    posted_at: build.at(),
    ...(route === 'pull_request' ? { pr_number: n, pr_state: 'open' } : {}),
    ...values,
    route,
  });
}

/**
 * A tagged link that no placement carries yet. The form `short` gives it a host, and `store_token` a store
 * and a channel.
 */
export function buildLink(build: Build, values: Given<Links, 'org_id' | 'product_id'>) {
  const n = build.next();
  const form = values.form ?? 'tagged';
  const tag = values.tag ?? `link-${n}`;
  const destination = values.destination ?? 'https://product.example/';
  const short_host = values.short_host ?? (form === 'short' ? 'go.product.example' : null);
  return build.row('links', {
    url: form === 'short' ? `https://${short_host}/${tag}` : `${destination}?ref=${tag}`,
    ...(form === 'store_token' ? { store: 'app_store', channel: `channel-${n}` } : {}),
    ...values,
    form,
    tag,
    destination,
    short_host,
  });
}
