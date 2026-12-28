/** Rows of the pure tests: one product, one place, one account and one mailbox, all in good health. */
import type {
  AccountRow,
  ConnectionRow,
  EnrollmentRow,
  MailboxRow,
  PlaceRow,
  Rows,
  SequenceRow,
  StandingRow,
  TaskRow,
} from './types.ts';

export const now = new Date('2027-01-12T09:00:00Z');
export const later = (days: number): Date => new Date(now.getTime() + days * 86_400_000);
export const campaignId = '00000000-0000-4000-8000-0000000000c1';

export const place = (values: Partial<PlaceRow> = {}): PlaceRow => ({
  id: 'bluesky',
  name: 'Bluesky',
  text_tier: 'draft_ok',
  verified: true,
  directory_kind: null,
  paused: false,
  posts_as: new Set(),
  own_channel_tier: null,
  own_channels: new Set(),
  ...values,
});

export const connection = (values: Partial<ConnectionRow> = {}): ConnectionRow => ({
  id: 'connection',
  provider: 'bluesky',
  label: 'Bluesky',
  owner_id: 'dana',
  state: 'healthy',
  switched_off: false,
  ends_at: null,
  ...values,
});

export const account = (values: Partial<AccountRow> = {}): AccountRow => ({
  id: 'account',
  venue_id: 'bluesky',
  network: 'bluesky',
  handle: '@codonic',
  owner_id: 'dana',
  connection_id: 'connection',
  never_used: false,
  paused: false,
  runs_on: 'runner_first',
  signs_in_itself: false,
  profiles: [],
  ...values,
});

export const mailbox = (values: Partial<MailboxRow> = {}): MailboxRow => ({
  id: 'mailbox',
  address: 'dana@codonic.example',
  owner_id: 'dana',
  connection_id: null,
  state: 'sending',
  consent_ends_at: null,
  cap_today: 20,
  days: [1, 2, 3, 4, 5],
  stopped_by_platform: false,
  ...values,
});

export const standing = (values: Partial<StandingRow> = {}): StandingRow => ({
  id: 'standing',
  product_id: 'product',
  kind: 'post_api',
  venue_id: 'bluesky',
  account_id: 'account',
  mailbox_id: null,
  route: 'api',
  scope: { text_kinds: ['weekly_note'], campaign: null },
  fingerprint: 'one',
  state: 'active',
  starts_at: later(-10),
  ends_at: later(20),
  budget_micros: 10_000_000,
  spent_micros: 0,
  given_by: 'dana',
  ...values,
});

export const task = (values: Partial<TaskRow> = {}): TaskRow => ({
  id: 'task',
  product_id: 'product',
  campaign_id: null,
  plan_item_id: null,
  venue_id: 'bluesky',
  account_id: 'account',
  mailbox_id: null,
  kind: 'communities.community_post',
  route: 'api',
  due_date: '2027-01-15',
  due_minutes: 600,
  state: 'scheduled',
  queue_group: null,
  owner_id: 'dana',
  sequence_id: null,
  text_kind: null,
  fields: [],
  written_by_agent: false,
  in_own_channel: true,
  review: null,
  approval: null,
  after: null,
  ...values,
});

export const enrollment = (values: Partial<EnrollmentRow> = {}): EnrollmentRow => ({
  step_sent: 0,
  next_send_at: later(1),
  planned: new Map(),
  ...values,
});

export const sequence = (values: Partial<SequenceRow> = {}): SequenceRow => ({
  id: 'sequence',
  product_id: 'product',
  campaign_id: campaignId,
  mailbox_id: 'mailbox',
  name: 'Wave one',
  lead_kind: 'buyer',
  state: 'running',
  cap_per_day: 10,
  not_before: null,
  not_after: later(60),
  approval_id: 'approval',
  waits: [0],
  enrollments: [enrollment()],
  ...values,
});

const byId = <Row extends { id: string }>(rows: readonly Row[]) => new Map(rows.map((row) => [row.id, row]));

export interface RowsValues extends Partial<Omit<Rows, 'places' | 'connections' | 'accounts' | 'mailboxes'>> {
  readonly places?: readonly PlaceRow[];
  readonly connections?: readonly ConnectionRow[];
  readonly accounts?: readonly AccountRow[];
  readonly mailboxes?: readonly MailboxRow[];
}

export const rowsOf = ({
  places = [place()],
  connections = [connection()],
  accounts = [account()],
  mailboxes = [mailbox()],
  ...values
}: RowsValues = {}): Rows => ({
  now,
  time_zone: 'Europe/Berlin',
  outbound_paused_by: null,
  browser_stopped: false,
  products: [{ id: 'product', name: 'Pad', paused: false }],
  places: byId(places),
  connections: byId(connections),
  accounts: byId(accounts),
  mailboxes: byId(mailboxes),
  standing: [],
  tasks: [],
  sequences: [],
  budgets: [],
  decisions: [],
  prompt_sets: [],
  sources: [],
  listing_connections: new Map(),
  overdue_experiments: [],
  ...values,
});
