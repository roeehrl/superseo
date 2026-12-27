/** Plans, campaigns, plan items and tasks. Chapter 27 section 4, the states of chapter 21 sections 3 to 5. */
import type { Campaigns, PlanItems, Plans, Tasks } from '@superseo/db';
import type { Build, Given } from './build.ts';

const DAY_MS = 24 * 3_600_000;

/** The day of the test's clock, moved by whole days. */
const day = (build: Build, offsetDays = 0): string =>
  build
    .at(offsetDays * DAY_MS)
    .toISOString()
    .slice(0, 10);

/** A product has one plan: a second one for the same product is refused by the database. */
export const buildPlan = (build: Build, values: Given<Plans, 'org_id' | 'product_id'>) =>
  build.row('plans', values);

/**
 * A proposal of the supervisor that waits for an answer. A product has one open campaign for an audience,
 * so a second open one takes another audience.
 */
export const buildCampaign = (
  build: Build,
  values: Given<Campaigns, 'org_id' | 'product_id' | 'audience_id'>,
) => {
  const { state = 'proposed' } = values;
  return build.row('campaigns', {
    name: `Campaign ${build.next()}`,
    answer_by: build.at(DAY_MS),
    default_action: 'accept',
    ...(state === 'active' || state === 'paused' || state === 'finished' ? { confirmed_at: build.at() } : {}),
    ...(state === 'paused' ? { paused_at: build.at() } : {}),
    ...(state === 'finished' ? { finished_at: build.at() } : {}),
    ...(state === 'discarded' ? { discarded_at: build.at() } : {}),
    ...values,
  });
};

/**
 * A proposal of the Planner with every gate open. A playbook key brings its first version, and a blocked
 * gate state what it is blocked until or on.
 */
export const buildPlanItem = (
  build: Build,
  values: Given<PlanItems, 'org_id' | 'product_id' | 'plan_id'>,
) => {
  const { state = 'proposed' } = values;
  return build.row('plan_items', {
    surface: 'search',
    title: `Plan item ${build.next()}`,
    confidence: 'medium',
    answer_by: build.at(DAY_MS),
    default_action: 'accept',
    ...(values.playbook_key ? { playbook_row_version: 1 } : {}),
    ...(values.gate_state === 'blocked_until' ? { blocked_until: day(build, 7) } : {}),
    ...(values.gate_state === 'blocked_on' ? { blocked_on: 'A fact that is not confirmed' } : {}),
    ...(state === 'accepted' || state === 'running' || state === 'done' ? { accepted_at: build.at() } : {}),
    ...(state === 'done' ? { done_at: build.at() } : {}),
    ...(state === 'disputed' ? { disputed_at: build.at(), dispute_reason: 'Not for us' } : {}),
    ...(state === 'withdrawn' ? { withdrawn_at: build.at(), withdrawn_reason: 'No longer worth it' } : {}),
    ...values,
  });
};

/**
 * A task that is scheduled for today. The engine follows the kind, and another state brings what the
 * database asks of it. A conversation has one open task.
 */
export const buildTask = (build: Build, values: Given<Tasks, 'org_id' | 'product_id'>) => {
  const { kind = 'search.connect', state = 'scheduled' } = values;
  const n = build.next();
  return build.row('tasks', {
    kind,
    engine: kind.slice(0, kind.indexOf('.')),
    title: `Task ${n}`,
    reason: `The reason of task ${n}`,
    due_date: day(build),
    ...(state === 'needs_person' ? { queue_group: 'approve', needs_person_at: build.at() } : {}),
    ...(state === 'held' ? { held_reason: 'A check failed' } : {}),
    ...(state === 'done' || state === 'skipped' || state === 'cancelled' ? { completed_at: build.at() } : {}),
    ...(state === 'skipped' ? { skip_reason: 'Not this week' } : {}),
    ...(state === 'cancelled' ? { cancel_reason: 'The plan changed' } : {}),
    ...(state === 'not_posted' ? { not_posted_reason: 'The thread was closed' } : {}),
    ...values,
  });
};
