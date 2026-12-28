/**
 * The reporting views of the query console: the organization's own records, one view for each kind, with names
 * in the place of ids where a person reads a name. Chapter 18b section 3.5, `Data`.
 *
 * A view is written in here and put before the query as a WITH, so its rows are those of the organization of
 * the call whatever the query says. What is left out on purpose: text that came from outside, such as a mail, a
 * review or a post, which would stand in an answer as if it were ours; the addresses of people; secrets; what
 * is one member's own; and the id of a model, which no organization is shown at any level (16 section 13.2).
 */
import type { ObservabilityLevel, ObservabilitySubject } from '@superseo/api-contract/manifest/guardrails';
import { platformOnly } from './logged.ts';

export type ColumnType = 'text' | 'number' | 'time' | 'date' | 'boolean' | 'list';

export interface ReportingColumn {
  readonly name: string;
  readonly type: ColumnType;
  /** Of the row `t` of its table. */
  readonly of: string;
  /** The platform's own material: its subject, and the lowest level that shows it (16 section 13.2). */
  readonly material?: { readonly subject: ObservabilitySubject; readonly level: ObservabilityLevel };
}

export interface ReportingView {
  readonly name: string;
  readonly what: string;
  readonly table: string;
  /** The column of its product. Null: it belongs to the organization. */
  readonly product: string | null;
  readonly columns: readonly ReportingColumn[];
  readonly where?: string;
}

const columns = (type: ColumnType, names: string): ReportingColumn[] =>
  names.split(' ').map((name) => ({ name, type, of: `t.${name}` }));
const text = (names: string) => columns('text', names);
const number = (names: string) => columns('number', names);
const time = (names: string) => columns('time', names);
const date = (names: string) => columns('date', names);
const boolean = (names: string) => columns('boolean', names);
const as = (type: ColumnType, name: string, of: string): ReportingColumn => ({ name, type, of });
const id = as('text', 'id', 't.id');
const ref = (name: string): ReportingColumn => as('text', name, `t.${name}`);

const keyOf = (column: string) =>
  `(select p.key from public.products p where p.org_id = t.org_id and p.id = t.${column})`;
const product = as('text', 'product', keyOf('product_id'));
const venue = as('text', 'venue', '(select v.name from public.venues v where v.id = t.venue_id)');
const named = (name: string, table: string, column: string, shown = 'name') =>
  as(
    'text',
    name,
    `(select n.${shown} from public.${table} n where n.org_id = t.org_id and n.id = t.${column})`,
  );
const campaign = named('campaign', 'campaigns', 'campaign_id');
const account = named('account', 'accounts', 'account_id', 'handle');
const dollars = (name: string, column: string) => as('number', name, `round(t.${column} / 1000000.0, 6)`);
const hiddenBelow = (
  subject: ObservabilitySubject,
  level: ObservabilityLevel,
  names: string,
): ReportingColumn[] => text(names).map((column) => ({ ...column, material: { subject, level } }));

type Rest = Partial<Pick<ReportingView, 'table' | 'product' | 'where'>>;
const view = (
  name: string,
  what: string,
  held: readonly ReportingColumn[],
  rest: Rest = {},
): ReportingView => ({ name, what, table: name, product: 'product_id', columns: held, ...rest });

export const reportingViews: readonly ReportingView[] = [
  view(
    'products',
    'The products',
    [
      id,
      as('text', 'product', 't.key'),
      ...text('name type state'),
      ...boolean('paused'),
      ...number('weekly_minutes'),
      ...time('runs_alone_until created_at'),
    ],
    { product: 'id' },
  ),
  view(
    'facts',
    'The facts of the product, with their state',
    [
      id,
      product,
      ...text('statement state source_place source_url'),
      ...boolean('is_public from_outside'),
      ...date('valid_until'),
      ...time('confirmed_at created_at'),
    ],
    {
      where: 'not t.from_outside or t.confirmed_at is not null',
    },
  ),
  view('audiences', 'The audiences', [
    id,
    product,
    ...text('name description state'),
    ...time('confirmed_at created_at'),
  ]),
  view('campaigns', 'The campaigns', [
    id,
    product,
    ...text('name kind goal language state'),
    named('audience', 'audiences', 'audience_id'),
    ...time('confirmed_at paused_at finished_at discarded_at created_at'),
  ]),
  view('plan_items', 'The items of the plans', [
    id,
    product,
    campaign,
    venue,
    ...text('title surface state route text_tier confidence expected_effect risk gate_state blocked_on'),
    ...number('effort_minutes lead_time_days'),
    as('number', 'cost_dollars', 't.cost_cents / 100.0'),
    ...date('blocked_until'),
    ...time('answer_by accepted_at defaulted_at done_at created_at'),
  ]),
  view('tasks', 'The queue: what is to be done, and what was', [
    id,
    product,
    campaign,
    venue,
    account,
    ...text('title kind engine state route text_tier reason held_reason skip_reason cancel_reason'),
    ...number('minutes'),
    ...date('due_date'),
    ...time('needs_person_at completed_at created_at'),
  ]),
  view('drafts', 'The drafts', [
    id,
    product,
    campaign,
    venue,
    account,
    ...text('title kind text_kind state route language stale_reason'),
    as(
      'number',
      'versions',
      '(select count(*) from public.draft_versions n where n.org_id = t.org_id and n.draft_id = t.id)',
    ),
    ...number('review_rounds'),
    ref('task_id'),
    ...time('sent_at discarded_at created_at'),
  ]),
  view('guardrail_checks', 'The checks of the drafts, with their results', [
    id,
    product,
    ...text('check_key result provider not_run_reason stale_reason override_reason'),
    ...time('ran_at overridden_at'),
  ]),
  view('approvals', 'The requests for a yes, and how each ended', [
    id,
    product,
    campaign,
    venue,
    account,
    ...text(
      'kind operation state route text_kind waits_because second_reader asked_by_kind decided_channel refused_reason cancel_reason',
    ),
    ...number('sends_total sends_done'),
    ref('standing_approval_id'),
    ...time('leaves_at decided_at used_at expires_at created_at'),
  ]),
  view('standing_approvals', 'The standing approvals', [
    id,
    product,
    venue,
    account,
    ...text('kind state route trip pause_reason end_reason'),
    as('number', 'budget_dollars', 't.budget_cents / 100.0'),
    as('number', 'spent_dollars', 't.spent_cents / 100.0'),
    ...time('given_at starts_at ends_at paused_at ended_at created_at'),
  ]),
  view('placements', 'What went out, and where it stands', [
    id,
    product,
    campaign,
    venue,
    account,
    ...text('route state url'),
    as('text', 'posted_by', 't.posted_by_kind'),
    as('time', 'went_out', 't.posted_at'),
    as('time', 'verified_live', 't.live_verified_at'),
    as('time', 'last_checked', 't.last_checked_at'),
    ...time('removed_at'),
    ...text('removed_by_whom'),
    ...boolean('is_promotional'),
    as(
      'number',
      'clicks',
      `(select coalesce(sum(c.clicks), 0)::bigint from public.links l
      join public.link_clicks c on c.org_id = l.org_id and c.link_id = l.id
      where l.org_id = t.org_id and l.placement_id = t.id)`,
    ),
    as(
      'number',
      'clicks_automatic',
      `(select coalesce(sum(c.clicks_automatic), 0)::bigint from public.links l
      join public.link_clicks c on c.org_id = l.org_id and c.link_id = l.id
      where l.org_id = t.org_id and l.placement_id = t.id)`,
    ),
    ref('task_id'),
  ]),
  view(
    'accounts',
    'The accounts at the places',
    [
      id,
      venue,
      ...text('handle label standing standing_reason runs_on code_source'),
      ...boolean('is_brand_account'),
      ...number('karma'),
      ...date('created_on'),
      ...time('first_used_at paused_at removed_at'),
    ],
    { product: null },
  ),
  view('opportunities', 'The conversations that were found', [
    id,
    product,
    venue,
    ...text('kind state origin freshness route text_tier reply_kind url dismissal_reason'),
    ...number('fit'),
    ...time('posted_at seen_at dismissed_at'),
  ]),
  view('links', 'The tagged links', [
    id,
    product,
    campaign,
    ...text('url destination channel form tag store'),
    ref('placement_id'),
    ...time('retired_at created_at'),
  ]),
  view('link_clicks', 'The clicks of each link and day', [
    id,
    product,
    ref('link_id'),
    ...date('day'),
    ...number('clicks clicks_automatic'),
  ]),
  view('metric_snapshots', 'The collected values, each with its source', [
    id,
    product,
    as('text', 'metric', 't.metric_key'),
    ...date('day'),
    ...number('value'),
    ...text('text_value source'),
    as('list', 'dimensions', 't.dimensions'),
    ...boolean('withheld provisional'),
    ...text('time_zone supersedes'),
    ...time('fetched_at'),
  ]),
  view('search_rows', 'Clicks and impressions from the search consoles', [
    id,
    product,
    ...text('source search_type scope query page country device data_state'),
    ...date('date'),
    ...number('clicks impressions position'),
    ...time('fetched_at'),
  ]),
  view('prompts', 'The questions that are sampled', [
    id,
    product,
    ...text('text kind need origin state'),
    ...time('retired_at created_at'),
  ]),
  view('samples', 'The AI answers and search results that were read', [
    id,
    product,
    ...text('kind engine interface state failed_reason'),
    named('prompt', 'prompts', 'prompt_id', 'text'),
    ref('round_id'),
    ...boolean('named named_first in_top10 in_headline ai_overview_shown low_confidence approximate'),
    ...number('position run_no'),
    dollars('cost_dollars', 'cost_micros'),
    ...time('sampled_at'),
  ]),
  view('answer_mentions', 'The products that the answers named', [
    id,
    product,
    ref('sample_id'),
    named('named_product', 'named_products', 'named_product_id'),
    ...text('stance'),
    as('number', 'place', 't."order"'),
    ...time('sampled_at'),
  ]),
  view('answer_citations', 'The pages that the answers cited', [
    id,
    product,
    ref('sample_id'),
    ...text('host url'),
    ...number('position'),
    ...time('sampled_at'),
  ]),
  view('insights', 'What the numbers say, and how sure it is', [
    id,
    product,
    campaign,
    ...text('sentence kind surface confidence confidence_reason state'),
    ...time('disputed_at dismissed_at created_at'),
  ]),
  view('revisions', 'The changes to campaigns that readings led to', [
    id,
    product,
    campaign,
    ...text('subject reasoning expected_effect risk origin state'),
    ...time('decided_at defaulted_at applied_at undone_at created_at'),
  ]),
  view('audit_findings', 'What the audits found', [
    id,
    product,
    ref('audit_id'),
    ...text('engine result severity state fix'),
    as('text', 'check_key', 't."check"'),
    ...time('first_failed_at dismissed_at created_at'),
  ]),
  view('assets', 'The pictures and videos', [
    id,
    product,
    ...text('kind store store_size locale state made_how demo_check_result'),
    ...number('width_px height_px duration_seconds'),
    ...boolean('ai_made_or_edited'),
    ...time('created_at'),
  ]),
  view('store_reviews', 'The reviews in the stores, without their words', [
    id,
    product,
    ...text('store territory language app_version kind'),
    ...number('stars'),
    ...boolean('hostile'),
    ...time('written_at store_replied_at'),
  ]),
  view('leads', 'The leads, without the addresses of people', [
    id,
    product,
    campaign,
    ...text('name kind stage country source source_url'),
    as('text', 'domain', 't.domain::text'),
    ...number('fit_score'),
    ...text('next_step closed_reason reference_permission'),
    ...date('next_step_due'),
    ...time('stage_changed_at created_at'),
  ]),
  view(
    'mail_threads',
    'The mail threads with leads, without their words',
    [
      id,
      named('lead', 'leads', 'lead_id'),
      ref('lead_id'),
      named('sequence', 'sequences', 'sequence_id'),
      ...text('state reply_kind'),
      as(
        'number',
        'messages',
        '(select count(*) from public.mail_messages n where n.org_id = t.org_id and n.thread_id = t.id)',
      ),
      ...time('last_message_at answered_by_hand_at closed_at created_at'),
    ],
    { product: null },
  ),
  view('sequences', 'The mail sequences', [
    id,
    product,
    campaign,
    ...text('name lead_kind state state_reason'),
    ...number('cap_per_day'),
    ...time('started_at paused_at finished_at stopped_at created_at'),
  ]),
  view(
    'sequence_messages',
    'The mails of the sequences, without their words',
    [
      id,
      named('sequence', 'sequences', 'sequence_id'),
      ref('sequence_id'),
      ...text('state state_reason'),
      ...number('position attempts'),
      ...time('scheduled_at sent_at bounced_at'),
    ],
    { product: null },
  ),
  view(
    'lessons',
    'What was learned, and whether it held',
    [
      id,
      product,
      ...text('statement scope state prediction'),
      ...boolean('prediction_held rests_on_outside_text'),
      ...time('applied_at defaulted_at rejected_at rolled_back_at created_at'),
    ],
    {
      table: 'org_lessons',
    },
  ),
  view('runs', 'The runs of the agents', [
    id,
    product,
    ...text('agent_type trigger state state_reason'),
    dollars('budget_dollars', 'budget_micros'),
    dollars('spent_dollars', 'spent_micros'),
    ...number('steps_used max_steps waited_seconds'),
    ...boolean('partial'),
    ref('parent_run_id'),
    ...time('started_at finished_at created_at'),
  ]),
  view(
    'run_steps',
    'The steps of the runs',
    [
      id,
      ref('run_id'),
      ...number('seq'),
      ...text('kind name state task provider tier'),
      ...hiddenBelow('run_trace', 'summaries', 'operation failed_reason'),
      ...number('input_tokens output_tokens duration_ms attempt'),
      dollars('cost_dollars', 'cost_micros'),
      ...time('created_at finished_at'),
    ],
    { product: null },
  ),
  view(
    'model_calls',
    'The calls of models, with what each cost',
    [
      id,
      product,
      campaign,
      ref('run_id'),
      ...text('task agent_type provider tier outcome'),
      ...hiddenBelow('model_routes', 'full', 'route_kind route_reason'),
      ...number(
        'input_tokens output_tokens reasoning_tokens cache_read_tokens cache_write_tokens duration_ms',
      ),
      dollars('cost_dollars', 'cost_micros'),
      ...boolean('is_batch'),
      ...time('created_at'),
    ],
    {
      where: 'not t.is_shadow',
    },
  ),
  view(
    'members',
    'The people of the organization',
    [
      id,
      as('text', 'name', '(select n.name from app.people_of_org() n where n.membership_id = t.id)'),
      ...text('role state'),
      ...time('joined_at removed_at'),
    ],
    { table: 'memberships', product: null },
  ),
  view(
    'audit_log',
    'The changes: who, through what, and the outcome',
    [
      id,
      product,
      ...time('at'),
      ...text(
        'operation effect outcome caller_kind person_name client_name agent_type job_kind record_kind record_id record_name refusal_reason',
      ),
    ],
    {
      where: `t.caller_kind = 'support' or t.operation not in (${platformOnly.map((name) => `'${name}'`).join(', ')})`,
    },
  ),
  view(
    'access_log',
    'The recorded reads',
    [
      id,
      ...time('at'),
      ...text(
        'kind operation caller_kind person_name client_name agent_type record_kind record_id reason support_step',
      ),
      ...number('duration_seconds'),
    ],
    { product: null },
  ),
  view(
    'mcp_calls',
    'The calls of coding agents',
    [
      id,
      ...time('at'),
      ...text('client_name level tool operation effect outcome refusal_reason'),
      ...number('duration_ms'),
    ],
    { product: null, where: "t.server = 'main'" },
  ),
];
