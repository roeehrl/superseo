/** Search and AI answers. Chapter 27 sections 7 and 8, the states of chapter 21 sections 18, 25 and 26. */
import type {
  AgentTrials,
  AnswerCitations,
  AnswerMentions,
  AuditFindings,
  Audits,
  CitedSources,
  EarnedLinks,
  NamedProducts,
  PageSets,
  PromptSets,
  Prompts,
  QueryGroups,
  SampleRounds,
  SearchQueries,
  SearchRows,
  SitePages,
  TrackedQueries,
  VenueListings,
} from '@superseo/db';
import type { Build, Given } from './build.ts';

/** The ids that every record of a product carries. */
type Of = 'org_id' | 'product_id';

export const buildPageSet = (build: Build, values: Given<PageSets, Of>) =>
  build.row('page_sets', {
    dataset_source: 'The product database',
    completeness_min: 1,
    pilot_size: 25,
    kill_rule: 'Retire the set if no page is indexed after 8 weeks',
    // A set expands only after a person's review of its pilot.
    ...(values.state === 'expanding' ? { pilot_reviewed_at: build.at() } : {}),
    ...values,
  });

export const buildSitePage = (build: Build, values: Given<SitePages, Of>) =>
  build.row('site_pages', { url: `https://site.example/page-${build.next()}`, ...values });

export const buildQueryGroup = (build: Build, values: Given<QueryGroups, Of>) =>
  build.row('query_groups', { label: `Query group ${build.next()}`, intent: 'task', ...values });

export const buildSearchQuery = (build: Build, values: Given<SearchQueries, Of>) =>
  build.row('search_queries', { text: `search query ${build.next()}`, origin: 'search_console', ...values });

/** The row of one query on one day: the day of the test's clock. */
export function buildSearchRow(build: Build, values: Given<SearchRows, Of>) {
  // The day and the moment that it starts at have to agree, whichever of the two is given.
  const date = values.date ?? new Date(values.day_starts_at ?? build.at()).toISOString().slice(0, 10);
  return build.row('search_rows', {
    source: 'search_console',
    date,
    day_starts_at: new Date(`${date}T00:00:00Z`),
    data_state: 'fresh',
    query: `search query ${build.next()}`,
    ...values,
  });
}

export const buildAudit = (build: Build, values: Given<Audits, Of>) =>
  build.row('audits', { engine: 'search', ...values });

/** A check that failed and is still open. */
export const buildAuditFinding = (build: Build, values: Given<AuditFindings, Of | 'audit_id'>) =>
  build.row('audit_findings', {
    engine: 'search',
    check: `check-${build.next()}`,
    result: 'fail',
    ...(values.state === 'dismissed' ? { dismissed_reason: 'Not wanted', dismissed_at: build.at() } : {}),
    ...values,
  });

export const buildTrackedQuery = (build: Build, values: Given<TrackedQueries, Of>) =>
  build.row('tracked_queries', {
    text: `tracked query ${build.next()}`,
    engine: 'google',
    ...(values.state === 'removed' ? { removed_at: build.at() } : {}),
    ...values,
  });

/** A link to the product's site. With `linked: false` it is a mention, which has no `to_url`. */
export const buildEarnedLink = (build: Build, values: Given<EarnedLinks, Of>) =>
  build.row('earned_links', {
    from_url: `https://elsewhere.example/post-${build.next()}`,
    linked: true,
    to_url: values.linked === false ? null : 'https://site.example',
    found_by: 'search_console',
    ...values,
  });

/** One product has one draft for each `setting`: a second set for it names another state or setting. */
export const buildPromptSet = (build: Build, values: Given<PromptSets, Of>) =>
  build.row('prompt_sets', { version: build.next(), ...values });

export const buildPrompt = (build: Build, values: Given<Prompts, Of>) =>
  build.row('prompts', {
    text: `What is the best tool for job ${build.next()}?`,
    kind: 'best_of',
    origin: 'person',
    ...(values.state === 'retired' ? { retired_at: build.at() } : {}),
    ...values,
  });

/** A scheduled round of the whole set. */
export function buildSampleRound(build: Build, values: Given<SampleRounds, Of | 'prompt_set_id'>) {
  const stopped = values.state === 'skipped' || values.state === 'stopped';
  return build.row('sample_rounds', {
    set_version: 1,
    trigger: 'schedule',
    // A set has one scheduled round for each moment, so each round opens a millisecond after the one before.
    opens_at: build.at(build.next()),
    ...(values.state === 'open' || values.state === 'closed' ? { opened_at: build.at() } : {}),
    ...(values.state === 'closed' ? { closed_at: build.at() } : {}),
    ...(stopped ? { state_reason: 'budget' } : {}),
    ...values,
  });
}

export const buildNamedProduct = (build: Build, values: Given<NamedProducts, Of>) =>
  build.row('named_products', { name: `Named product ${build.next()}`, ...values });

/** `sample_id` and `sampled_at` are those of one sample: the two together are its key. */
export const buildAnswerMention = (
  build: Build,
  values: Given<AnswerMentions, Of | 'sample_id' | 'sampled_at' | 'named_product_id'>,
) => build.row('answer_mentions', { order: build.next(), stance: 'recommended', ...values });

export function buildCitedSource(build: Build, values: Given<CitedSources, Of>) {
  const n = build.next();
  return build.row('cited_sources', {
    url: `https://cited.example/page-${n}`,
    host: 'cited.example',
    ...values,
  });
}

/** `sample_id` and `sampled_at` are those of one sample: the two together are its key. */
export function buildAnswerCitation(
  build: Build,
  values: Given<AnswerCitations, Of | 'sample_id' | 'sampled_at'>,
) {
  const n = build.next();
  return build.row('answer_citations', {
    url: `https://cited.example/page-${n}`,
    host: 'cited.example',
    position: n,
    ...values,
  });
}

export const buildVenueListing = (build: Build, values: Given<VenueListings, Of | 'venue_id'>) =>
  build.row('venue_listings', { kind: 'directory', ...values });

/** A trial that still runs. A `result` of a pick trial makes it one. */
export const buildAgentTrial = (build: Build, values: Given<AgentTrials, Of>) => {
  const picks = values.result != null && values.result !== 'succeeded' && values.result !== 'stopped';
  return build.row('agent_trials', {
    kind: picks ? 'pick' : 'install',
    agent: 'claude-code',
    image: 'node:22',
    instruction: `Add the product to the project, try ${build.next()}`,
    ...values,
  });
};
