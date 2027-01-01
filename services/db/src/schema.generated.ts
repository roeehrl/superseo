// Generated from services/db/migrations. Do not edit it by hand:
//   pnpm --filter @superseo/db codegen
import type { ColumnType } from "kysely";

export type ArrayType<T> = ArrayTypeImpl<T> extends (infer U)[]
  ? U[]
  : ArrayTypeImpl<T>;

export type ArrayTypeImpl<T> = T extends ColumnType<infer S, infer I, infer U>
  ? ColumnType<S[], I[], U[]>
  : T[];

export type Generated<T> = T extends ColumnType<infer S, infer I, infer U>
  ? ColumnType<S, I | undefined, U>
  : ColumnType<T, T | undefined, T>;

export type Json = JsonValue;

export type JsonArray = JsonValue[];

export type JsonObject = {
  [x: string]: JsonValue | undefined;
};

export type JsonPrimitive = boolean | number | string | null;

export type JsonValue = JsonArray | JsonObject | JsonPrimitive;

export type Numeric = ColumnType<string, number | string, number | string>;

export type Timestamp = ColumnType<Date, Date | string, Date | string>;

export interface AbuseFlags {
  counts: Json;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  kind: string;
  level_passed: Json;
  mailbox_id: string | null;
  note: string | null;
  org_id: string;
  raised_at: Generated<Timestamp>;
  resolved_at: Timestamp | null;
  resolved_by: string | null;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface AccessLog {
  account_id: string | null;
  agent_type: string | null;
  at: Generated<Timestamp>;
  caller_kind: string;
  client_name: Generated<string>;
  created_at: Generated<Timestamp>;
  duration_seconds: number | null;
  id: Generated<string>;
  identity_id: string | null;
  job_kind: string | null;
  kind: string;
  login_id: string | null;
  membership_id: string | null;
  operation: string | null;
  org_id: string;
  person_name: Generated<string>;
  reason: string | null;
  record_id: string | null;
  record_kind: string | null;
  run_id: string | null;
  site: string | null;
  subject: Generated<string>;
  support_session_id: string | null;
  support_step: string | null;
}

export interface Accounts {
  activity_read_at: Timestamp | null;
  added_by: string | null;
  added_via_login_id: string | null;
  code_source: Generated<string>;
  code_source_set_at: Timestamp | null;
  code_source_set_by: string | null;
  connection_id: string | null;
  created_at: Generated<Timestamp>;
  created_on: string | null;
  first_used_at: Timestamp | null;
  github_login: string | null;
  handle: string;
  id: Generated<string>;
  is_brand_account: Generated<boolean>;
  karma: number | null;
  label: Generated<string>;
  note: Generated<string>;
  org_id: string;
  over_pace_at: Timestamp | null;
  owner_id: string | null;
  paused_at: Timestamp | null;
  paused_by: string | null;
  paused_via_login_id: string | null;
  promotional_share: Numeric | null;
  recent_activity: Generated<Json>;
  removed_at: Timestamp | null;
  removed_by: string | null;
  removed_via_login_id: string | null;
  runs_on: Generated<string>;
  standing: Generated<string>;
  standing_at: Timestamp | null;
  standing_reason: string | null;
  unchanged_suggestion_at: Timestamp | null;
  updated_at: Generated<Timestamp>;
  venue_id: string;
  venue_is_network: Generated<boolean>;
}

export interface AgentDirectives {
  created_at: Generated<Timestamp>;
  expires_at: Timestamp | null;
  id: Generated<string>;
  kind: string;
  org_id: string;
  payload: Generated<Json>;
  product_id: string;
  replaced_at: Timestamp | null;
  run_id: string | null;
  set_by: string | null;
  set_via_login_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface AgentNotes {
  agent_id: string;
  body: string;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  note_id: Generated<string>;
  org_id: string;
  removed_at: Timestamp | null;
  removed_by: string | null;
  run_id: string | null;
  source: Generated<string>;
  source_thread_id: string | null;
  updated_at: Generated<Timestamp>;
  version: Generated<number>;
  written_by: string | null;
  written_via_login_id: string | null;
}

export interface Agents {
  agent_type: string;
  created_at: Generated<Timestamp>;
  created_by: string | null;
  created_via_login_id: string | null;
  event_cursor: Generated<number>;
  failed_turns: Generated<number>;
  id: Generated<string>;
  kind: string;
  listens_to: Generated<string[]>;
  mcp_server_url: string | null;
  name: string | null;
  next_turn_at: Timestamp | null;
  org_id: string;
  paused: Generated<boolean>;
  paused_at: Timestamp | null;
  paused_by: string | null;
  paused_via_login_id: string | null;
  product_id: string | null;
  removed_at: Timestamp | null;
  result_schema: Json | null;
  updated_at: Generated<Timestamp>;
  wake_at: Timestamp | null;
}

export interface AgentTrials {
  agent: string;
  asked_by: string | null;
  asked_via_login_id: string | null;
  check_command: string | null;
  cost_micros: Generated<number>;
  created_at: Generated<Timestamp>;
  duration_ms: number | null;
  failed_reason: string | null;
  finished_at: Timestamp | null;
  id: Generated<string>;
  image: string;
  instruction: string;
  kind: string;
  model: Generated<string>;
  org_id: string;
  product_id: string;
  release_tag: string | null;
  result: string | null;
  run_id: string | null;
  started_at: Timestamp | null;
  stopped_at: string | null;
  transcript: string | null;
  updated_at: Generated<Timestamp>;
}

export interface AgentTypes {
  budget_micros: Generated<number>;
  created_at: Generated<Timestamp>;
  deadline_seconds: Generated<number>;
  description: Generated<string>;
  instruction_layers: Generated<number[]>;
  key: string;
  max_steps: Generated<number>;
  model_tasks: Generated<string[]>;
  name: string;
  operations: Generated<string[]>;
  result_schema: Json | null;
  safety: Generated<Json>;
  updated_at: Generated<Timestamp>;
}

export interface AiProviders {
  allowance_micros: number | null;
  check_detail: string | null;
  check_ms: number | null;
  check_ok: boolean | null;
  checked_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  day_budget_micros: number | null;
  disabled_at: Timestamp | null;
  disabled_by: string | null;
  disabled_reason: string | null;
  id: Generated<string>;
  input_tokens_per_minute: number | null;
  is_enabled: Generated<boolean>;
  key: string;
  month_budget_micros: number | null;
  name: string;
  output_tokens_per_minute: number | null;
  requests_per_minute: number | null;
  updated_at: Generated<Timestamp>;
}

export interface Annotations {
  bundle_id: string | null;
  created_at: Generated<Timestamp>;
  created_by: string | null;
  created_via_login_id: string | null;
  ends_on: string | null;
  id: Generated<string>;
  kind: string;
  note: Generated<string>;
  org_id: string | null;
  product_id: string | null;
  source: string;
  starts_on: string;
  subject: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface AnswerCitations {
  cited_source_id: string | null;
  created_at: Generated<Timestamp>;
  host: string;
  id: Generated<string>;
  org_id: string;
  position: number;
  product_id: string;
  sample_id: string;
  sampled_at: Timestamp;
  title: Generated<string>;
  updated_at: Generated<Timestamp>;
  url: string;
}

export interface AnswerMentions {
  created_at: Generated<Timestamp>;
  described: string | null;
  id: Generated<string>;
  named_product_id: string;
  order: number;
  org_id: string;
  product_id: string;
  quote: Generated<string>;
  sample_id: string;
  sampled_at: Timestamp;
  stance: string;
  updated_at: Generated<Timestamp>;
}

export interface ApiTokens {
  created_at: Generated<Timestamp>;
  exchanged_at: Timestamp | null;
  expires_at: Timestamp;
  id: Generated<string>;
  identity_id: string;
  kind: string;
  label: string | null;
  last_used_at: Timestamp | null;
  level: string;
  login_id: string | null;
  org_id: string | null;
  revoked_at: Timestamp | null;
  revoked_by: string | null;
  server: string;
  state: Generated<string>;
  token_hash: Buffer;
  updated_at: Generated<Timestamp>;
}

export interface Approvals {
  account_id: string | null;
  asked_by: string | null;
  asked_by_kind: string;
  asked_note: string | null;
  asked_run_id: string | null;
  asked_via_login_id: string | null;
  breakpoint: string | null;
  campaign_id: string | null;
  cancel_reason: string | null;
  cancelled_at: Timestamp | null;
  cancelled_by: string | null;
  cancelled_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  decided_at: Timestamp | null;
  decided_by: string | null;
  decided_channel: string | null;
  decided_session_id: string | null;
  decision_note: string | null;
  draft_version_id: string | null;
  expired_at: Timestamp | null;
  expires_at: Timestamp | null;
  held_under_id: string | null;
  id: Generated<string>;
  kind: string;
  leaves_at: Timestamp | null;
  mailbox_id: string | null;
  operation: string;
  org_id: string;
  payload: Json;
  payload_hash: string;
  product_id: string | null;
  record_id: string | null;
  record_kind: string | null;
  refused_at: Timestamp | null;
  refused_reason: string | null;
  replaced_by_id: string | null;
  route: string | null;
  second_reader: string | null;
  second_reader_call_id: string | null;
  second_reader_reason: string | null;
  second_reader_words: Generated<string[]>;
  sending_since: Timestamp | null;
  sends_done: Generated<number>;
  sends_total: Generated<number>;
  standing_approval_id: string | null;
  standing_kind: string | null;
  state: Generated<string>;
  task_id: string | null;
  text_kind: string | null;
  updated_at: Generated<Timestamp>;
  use_by: Timestamp | null;
  used_at: Timestamp | null;
  venue_id: string | null;
  void_detail: Json | null;
  voided_at: Timestamp | null;
  waits_because: string | null;
  waits_check: string | null;
}

export interface Assets {
  ai_made_or_edited: Generated<boolean>;
  capture_script_id: string | null;
  captured_by_run_id: string | null;
  created_at: Generated<Timestamp>;
  demo_check_result: Generated<string>;
  demo_checked_at: Timestamp | null;
  demo_seen_at: Timestamp | null;
  demo_seen_by: string | null;
  demo_statement_at: Timestamp | null;
  demo_statement_by: string | null;
  demo_statement_by_via_login_id: string | null;
  duration_seconds: number | null;
  file_id: string | null;
  height_px: number | null;
  id: Generated<string>;
  kind: string;
  locale: string | null;
  made_how: string | null;
  name: Generated<string>;
  org_id: string;
  place: number | null;
  plan_item_id: string | null;
  product_id: string;
  shows_version: string | null;
  source_id: string | null;
  state: Generated<string>;
  state_reason: string | null;
  store: string | null;
  store_size: string | null;
  updated_at: Generated<Timestamp>;
  video_url: string | null;
  where_used: Generated<Json>;
  width_px: number | null;
}

export interface Audiences {
  answer_by: Timestamp | null;
  confirmed_at: Timestamp | null;
  confirmed_by: string | null;
  confirmed_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  default_action: string | null;
  defaulted_at: Timestamp | null;
  description: Generated<string>;
  disqualifiers: Generated<string[]>;
  id: Generated<string>;
  name: string;
  org_id: string;
  product_id: string;
  proposed_at: Generated<Timestamp>;
  proposed_by: string | null;
  proposed_run_id: string | null;
  proposed_via_login_id: string | null;
  roles: Generated<string[]>;
  signals: Generated<string[]>;
  state: Generated<string>;
  traits: Generated<string[]>;
  updated_at: Generated<Timestamp>;
  written_from: Generated<Json>;
}

export interface AuditFindings {
  audit_id: string;
  check: string;
  created_at: Generated<Timestamp>;
  dismissed_at: Timestamp | null;
  dismissed_by: string | null;
  dismissed_reason: string | null;
  dismissed_via_login_id: string | null;
  engine: string;
  evidence: Generated<Json>;
  first_failed_at: Timestamp | null;
  fix: string | null;
  id: Generated<string>;
  org_id: string;
  page_id: string | null;
  product_id: string;
  result: string;
  result_reason: string | null;
  severity: Generated<string>;
  state: Generated<string>;
  task_id: string | null;
  template: string | null;
  updated_at: Generated<Timestamp>;
}

export interface AuditLog {
  about_org_id: string | null;
  agent_type: string | null;
  app: Generated<string>;
  at: Generated<Timestamp>;
  caller_kind: string;
  channel: string | null;
  client_name: Generated<string>;
  created_at: Generated<Timestamp>;
  details: Generated<Json>;
  effect: string | null;
  id: Generated<string>;
  identity_id: string | null;
  job_kind: string | null;
  login_id: string | null;
  membership_id: string | null;
  needed: string | null;
  operation: string;
  org_id: string | null;
  outcome: string;
  person_name: Generated<string>;
  product_id: string | null;
  reason: string | null;
  record_id: string | null;
  record_kind: string | null;
  record_name: Generated<string>;
  refusal_reason: string | null;
  run_id: string | null;
  support_session_id: string | null;
  token_id: string | null;
}

export interface Audits {
  created_at: Generated<Timestamp>;
  engine: string;
  finished_at: Timestamp | null;
  id: Generated<string>;
  org_id: string;
  pages_read: number | null;
  product_id: string;
  results: Generated<Json>;
  run_id: string | null;
  source_id: string | null;
  started_at: Generated<Timestamp>;
  stopped_reason: string | null;
  updated_at: Generated<Timestamp>;
}

export interface BrowserProfiles {
  account_id: string;
  created_at: Generated<Timestamp>;
  file_key: string | null;
  id: Generated<string>;
  keep_alive_due_at: Timestamp | null;
  kept_alive_at: Timestamp | null;
  last_used_at: Timestamp | null;
  org_id: string;
  place: string;
  /**
   * The revision of its last reset. Nothing was written back since while the two are the same. 0: never reset
   */
  reset_revision: Generated<number>;
  revision: Generated<number>;
  runner_id: string | null;
  sign_in_ends_at: Timestamp | null;
  signed_in_at: Timestamp | null;
  signed_in_by: string | null;
  signed_in_origins: Generated<string[]>;
  state: Generated<string>;
  state_at: Generated<Timestamp>;
  state_reason: string | null;
  updated_at: Generated<Timestamp>;
  wrapped_key: Buffer | null;
}

export interface BrowserSessions {
  account_id: string | null;
  allow_list: string[];
  approval_id: string | null;
  blocked_count: Generated<number>;
  challenge_count: Generated<number>;
  closed_by: string | null;
  closed_via_login_id: string | null;
  closing_at: Timestamp | null;
  codes_from_authenticator: Generated<number>;
  codes_from_mailbox: Generated<number>;
  cost_micros: Generated<number>;
  created_at: Generated<Timestamp>;
  deadline_at: Timestamp | null;
  end_detail: string | null;
  end_reason: string | null;
  ended_at: Timestamp | null;
  ends_as: string | null;
  goal: Generated<string>;
  id: Generated<string>;
  is_false_completion: Generated<boolean>;
  kind: string;
  last_progress_at: Timestamp | null;
  needs_fresh_sign_in: Generated<boolean>;
  opened_by: string | null;
  opened_via_login_id: string | null;
  org_id: string;
  pass_expires_at: Timestamp | null;
  pass_id: string | null;
  pass_key_id: string | null;
  pass_used_at: Timestamp | null;
  place: string | null;
  product_id: string | null;
  profile_id: string | null;
  profile_revision: number | null;
  queued_at: Generated<Timestamp>;
  run_id: string | null;
  runner_id: string | null;
  runner_offline_since: Timestamp | null;
  running_at: Timestamp | null;
  start_after: Timestamp | null;
  starting_at: Timestamp | null;
  state: Generated<string>;
  step_count: Generated<number>;
  task_id: string | null;
  updated_at: Generated<Timestamp>;
  venue_id: string | null;
  waits_for: string | null;
}

export interface Budgets {
  agent_id: string | null;
  amount_micros: number;
  campaign_id: string | null;
  connection_id: string | null;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  org_id: string;
  period: string;
  product_id: string | null;
  set_by: string | null;
  set_via_login_id: string | null;
  spent_period: string | null;
  subject: string;
  updated_at: Generated<Timestamp>;
  warned_period: string | null;
}

export interface Campaigns {
  answer_by: Timestamp | null;
  audience_id: string;
  brief: Generated<string>;
  confirmed_at: Timestamp | null;
  confirmed_by: string | null;
  confirmed_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  default_action: string | null;
  defaulted_at: Timestamp | null;
  discarded_at: Timestamp | null;
  discarded_by: string | null;
  discarded_via_login_id: string | null;
  finished_at: Timestamp | null;
  goal: string | null;
  id: Generated<string>;
  kind: Generated<string>;
  language: string | null;
  name: string;
  org_id: string;
  paused_at: Timestamp | null;
  paused_by: string | null;
  paused_via_login_id: string | null;
  product_id: string;
  proposed_by: string | null;
  proposed_run_id: string | null;
  proposed_via_login_id: string | null;
  short_name: string | null;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
  venues: Generated<Json>;
}

export interface CaptureScripts {
  created_at: Generated<Timestamp>;
  demo_source_id: string | null;
  duration_seconds: number | null;
  id: Generated<string>;
  languages: Generated<string[]>;
  last_run_at: Timestamp | null;
  last_run_error: string | null;
  last_run_files: Generated<Json>;
  last_run_id: string | null;
  last_run_source_id: string | null;
  name: Generated<string>;
  org_id: string;
  product_id: string;
  repository_path: string | null;
  scene: number;
  sizes: Generated<Json>;
  steps: Generated<Json>;
  updated_at: Generated<Timestamp>;
  updated_by: string | null;
  updated_by_via_login_id: string | null;
}

export interface ChatMessages {
  agent_id: string | null;
  author: string;
  body: Generated<string>;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  is_shared: Generated<boolean>;
  org_id: string;
  owner_identity_id: string;
  refs: Generated<Json>;
  run_id: string | null;
  sent_by: string | null;
  sent_via_login_id: string | null;
  thread_id: string;
}

export interface ChatThreads {
  agent_id: string | null;
  agent_type: string;
  anchor_id: string | null;
  anchor_kind: string | null;
  archived_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  is_shared: Generated<boolean>;
  last_message_at: Timestamp | null;
  opened_by_agent: Generated<boolean>;
  opened_via_login_id: string | null;
  org_id: string;
  owner_identity_id: string;
  product_id: string | null;
  subject: string | null;
  summary: string | null;
  title: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface CitedSources {
  checked_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  host: string;
  id: Generated<string>;
  kind: Generated<string>;
  names_us: Generated<string>;
  org_id: string;
  product_id: string;
  updated_at: Generated<Timestamp>;
  url: string;
  venue_id: string | null;
  way_in: Generated<string>;
}

export interface CollectorRuns {
  attempt: Generated<number>;
  cost_micros: Generated<number>;
  covered_from: string | null;
  covered_to: string | null;
  created_at: Generated<Timestamp>;
  ended_at: Timestamp | null;
  error: string | null;
  id: Generated<string>;
  metric_source_id: string;
  org_id: string;
  product_id: string;
  raw_file_bytes: number | null;
  raw_file_deleted_at: Timestamp | null;
  raw_file_key: string | null;
  requested_by: string | null;
  requested_via_login_id: string | null;
  rows_read: Generated<number>;
  started_at: Timestamp | null;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface Connections {
  access_ends_at: Timestamp | null;
  can_write: Generated<boolean>;
  capabilities: Generated<Json>;
  connected_at: Timestamp | null;
  connected_by: string | null;
  consent_expires_at: Timestamp | null;
  consent_state_hash: Buffer | null;
  created_at: Generated<Timestamp>;
  credential_kind: string;
  credential_place: Generated<string>;
  external_id: string | null;
  external_name: string | null;
  first_refused_at: Timestamp | null;
  grant_ends_at: Timestamp | null;
  granted_resources: Generated<Json>;
  host: Generated<string>;
  id: Generated<string>;
  kind: string;
  label: Generated<string>;
  lapse_task_at: Timestamp | null;
  last_checked_at: Timestamp | null;
  last_error: string | null;
  last_ok_at: Timestamp | null;
  last_used_at: Timestamp | null;
  last_used_run_id: string | null;
  next_check_at: Timestamp | null;
  org_id: string;
  owner_id: string | null;
  paused_at: Timestamp | null;
  paused_by: string | null;
  paused_via_login_id: string | null;
  provider: string;
  quota: Json | null;
  quota_read_at: Timestamp | null;
  reconnected_at: Timestamp | null;
  reconnected_by: string | null;
  removed_at: Timestamp | null;
  removed_by: string | null;
  removed_via_login_id: string | null;
  renews_itself: Generated<boolean>;
  scopes: Generated<string[]>;
  selected_resources: Generated<string[]>;
  slowed_until: Timestamp | null;
  state: Generated<string>;
  state_at: Generated<Timestamp>;
  state_reason: string | null;
  updated_at: Generated<Timestamp>;
}

export interface ConnectionSecrets {
  ciphertext: Buffer;
  connection_id: string | null;
  created_at: Generated<Timestamp>;
  expires_at: Timestamp | null;
  id: string;
  label: Generated<string>;
  last_used_at: Timestamp | null;
  membership_id: string | null;
  org_id: string;
  set_at: Generated<Timestamp>;
  set_by: string | null;
  slot: string | null;
  updated_at: Generated<Timestamp>;
  used_for: Generated<string>;
}

export interface CustomerNotes {
  added_by: string;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  note: string;
  org_id: string;
}

export interface Devices {
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  identity_id: string;
  kind: string;
  last_push_at: Timestamp | null;
  last_seen_at: Timestamp | null;
  name: Generated<string>;
  push_address: string;
  push_on: Generated<boolean>;
  updated_at: Generated<Timestamp>;
  web_push_keys: Json | null;
}

export interface Drafts {
  account_id: string | null;
  answers_url: string | null;
  campaign_id: string | null;
  created_at: Generated<Timestamp>;
  discarded_at: Timestamp | null;
  discarded_by: string | null;
  discarded_via_login_id: string | null;
  fields: Json | null;
  id: Generated<string>;
  kind: Generated<string>;
  language: string | null;
  lead_person_id: string | null;
  link_id: string | null;
  mail_thread_id: string | null;
  mailbox_id: string | null;
  missed_at: Timestamp | null;
  org_id: string;
  product_id: string;
  release_name: string | null;
  release_saved: Json | null;
  release_tag: string | null;
  release_target: string | null;
  release_url: string | null;
  repository_asked_at: Timestamp | null;
  repository_asked_by: string | null;
  repository_asked_via_login_id: string | null;
  repository_error: string | null;
  repository_source_id: string | null;
  repository_state: string | null;
  repository_version_id: string | null;
  review_rounds: Generated<number>;
  route: string | null;
  second_reader_retry_at: Timestamp | null;
  second_reader_since: Timestamp | null;
  sent_at: Timestamp | null;
  stale_at: Timestamp | null;
  stale_reason: string | null;
  state: Generated<string>;
  task_id: string | null;
  text_kind: string | null;
  title: Generated<string>;
  updated_at: Generated<Timestamp>;
  venue_id: string;
}

export interface DraftVersions {
  asset_ids: Generated<string[]>;
  author_agent_type: string | null;
  author_id: string | null;
  author_kind: string;
  author_provider: string | null;
  author_via_login_id: string | null;
  body: string | null;
  brief: Json | null;
  change_set: Json | null;
  check_state: Generated<string>;
  checked_at: Timestamp | null;
  claims_left_out: Generated<Json>;
  created_at: Generated<Timestamp>;
  draft_id: string;
  embedding: string | null;
  embedding_model: string | null;
  facts_used: Generated<Json>;
  fields: Json | null;
  has_disclosure: boolean | null;
  id: Generated<string>;
  language: string | null;
  note: string | null;
  open_slots: Generated<Json>;
  org_id: string;
  run_id: string | null;
  updated_at: Generated<Timestamp>;
  version: number;
}

export interface EarnedLinks {
  about_product: boolean | null;
  created_at: Generated<Timestamp>;
  first_seen: Generated<Timestamp>;
  found_by: string;
  from_url: string;
  id: Generated<string>;
  last_seen: Generated<Timestamp>;
  linked: boolean;
  marked_by: string | null;
  marked_via_login_id: string | null;
  org_id: string;
  product_id: string;
  rel: string | null;
  task_id: string | null;
  to_url: string | null;
  updated_at: Generated<Timestamp>;
}

export interface EvalRuns {
  baseline: Json | null;
  baseline_score: Numeric | null;
  candidate: Json;
  case_results: Generated<Json>;
  cost_micros: Generated<number>;
  created_at: Generated<Timestamp>;
  duration_ms: number | null;
  evaluation_id: string;
  failed_reason: string | null;
  finished_at: Timestamp | null;
  id: Generated<string>;
  losses: Generated<number>;
  must_pass_failures: Generated<number>;
  passed: boolean | null;
  score: Numeric | null;
  started_by_identity_id: string | null;
  task: string;
  ties: Generated<number>;
  updated_at: Generated<Timestamp>;
  wins: Generated<number>;
  won: boolean | null;
}

export interface Evaluations {
  cases: Generated<Json>;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  max_drop: Generated<Numeric>;
  pass_bar: Generated<Numeric>;
  rubric: string | null;
  task: string;
  updated_at: Generated<Timestamp>;
  updated_by_identity_id: string | null;
}

export interface EventCounters {
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  last_number: number;
  org_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface Events {
  agent_type: string | null;
  at: Generated<Timestamp>;
  caller_kind: string;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  identity_id: string | null;
  job_kind: string | null;
  login_id: string | null;
  membership_id: string | null;
  name: string;
  number: Generated<number>;
  operation: string | null;
  org_id: string | null;
  params: Generated<Json>;
  product_id: string | null;
  published_at: Timestamp | null;
  record_id: string;
  record_kind: string;
  run_id: string | null;
  state_after: string | null;
  state_before: string | null;
}

export interface ExportSchedules {
  created_at: Generated<Timestamp>;
  every: string;
  format: string;
  holds: Json;
  id: Generated<string>;
  last_run_at: Timestamp | null;
  name: string;
  next_run_at: Timestamp;
  org_id: string;
  set_by: string | null;
  set_via_login_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface Facts {
  confirmed_at: Timestamp | null;
  confirmed_by: string | null;
  confirmed_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  from_outside: Generated<boolean>;
  id: Generated<string>;
  is_public: Generated<boolean>;
  org_id: string;
  product_id: string | null;
  proposed_by: string | null;
  proposed_run_id: string | null;
  proposed_via_login_id: string | null;
  reject_reason: string | null;
  rejected_at: Timestamp | null;
  rejected_by: string | null;
  rejected_via_login_id: string | null;
  replaces_fact_id: string | null;
  retired_at: Timestamp | null;
  retired_by: string | null;
  retired_via_login_id: string | null;
  source_changed_at: Timestamp | null;
  source_id: string | null;
  source_place: string | null;
  source_url: string | null;
  state: Generated<string>;
  statement: string;
  updated_at: Generated<Timestamp>;
  valid_until: string | null;
}

export interface FeatureSwitches {
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  is_on: boolean;
  key: string;
  mailbox_id: string | null;
  org_id: string | null;
  reason: Generated<string>;
  set_at: Generated<Timestamp>;
  set_by: string | null;
  updated_at: Generated<Timestamp>;
}

export interface Files {
  content_type: string;
  created_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
  expires_at: Timestamp | null;
  export_schedule_id: string | null;
  failed_reason: string | null;
  holds: Json | null;
  id: Generated<string>;
  kind: string;
  made_by: string | null;
  made_by_identity_id: string | null;
  made_via_login_id: string | null;
  name: string;
  org_id: string | null;
  product_id: string | null;
  r2_key: string;
  ready_at: Timestamp | null;
  run_id: string | null;
  size_bytes: number | null;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface GuardrailChecks {
  asset_id: string | null;
  check_key: string;
  created_at: Generated<Timestamp>;
  draft_version_id: string | null;
  evidence: Generated<Json>;
  first_failed_at: Timestamp | null;
  flags: Generated<Json>;
  id: Generated<string>;
  not_run_reason: string | null;
  not_run_since: Timestamp | null;
  org_id: string;
  overridden_at: Timestamp | null;
  overridden_by: string | null;
  overridden_via_login_id: string | null;
  override_reason: string | null;
  product_id: string;
  provider: string | null;
  ran_at: Timestamp | null;
  result: Generated<string>;
  retry_at: Timestamp | null;
  run_id: string | null;
  stale_reason: string | null;
  updated_at: Generated<Timestamp>;
}

export interface GuiPrefs {
  app: string;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  identity_id: string;
  mode: string | null;
  showing_level: Generated<string>;
  theme: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface Handoffs {
  assigned_at: Timestamp | null;
  assigned_by: string | null;
  assigned_to: string | null;
  assigned_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  detail: Generated<string>;
  ended_at: Timestamp | null;
  id: Generated<string>;
  lapses_at: Timestamp;
  last_input_at: Timestamp | null;
  next_reminder_at: Timestamp | null;
  opened_at: Generated<Timestamp>;
  org_id: string;
  origin: string | null;
  reason: string;
  reminded_at: Generated<ArrayType<Timestamp>>;
  session_id: string;
  state: Generated<string>;
  taken_at: Timestamp | null;
  taken_by: string | null;
  try_number: Generated<number>;
  updated_at: Generated<Timestamp>;
}

export interface IdempotencyKeys {
  answer: Json;
  app: string;
  body_hash: Buffer;
  caller: string;
  created_at: Generated<Timestamp>;
  expires_at: Generated<Timestamp>;
  id: Generated<string>;
  key: string;
  operation: string;
  org_id: string | null;
}

export interface Identities {
  created_at: Generated<Timestamp>;
  disabled_at: Timestamp | null;
  email: string;
  email_verified_at: Timestamp | null;
  google_sub: string | null;
  id: Generated<string>;
  identity_id: Generated<string>;
  last_sign_in_at: Timestamp | null;
  locale: string | null;
  name: Generated<string>;
  state: Generated<string>;
  time_zone: string | null;
  updated_at: Generated<Timestamp>;
}

export interface Insights {
  campaign_id: string | null;
  confidence: string;
  confidence_reason: string;
  created_at: Generated<Timestamp>;
  dismissed_at: Timestamp | null;
  dismissed_by: string | null;
  dismissed_via_login_id: string | null;
  disputed_at: Timestamp | null;
  disputed_by: string | null;
  disputed_via_login_id: string | null;
  evidence: Generated<Json>;
  id: Generated<string>;
  kind: string;
  mechanism: Generated<string>;
  objection: string | null;
  org_id: string;
  other_explanations: Generated<string[]>;
  product_id: string;
  reading_id: string | null;
  revision_id: string | null;
  run_id: string | null;
  saved_by: string | null;
  saved_via_login_id: string | null;
  sentence: string;
  slots: Generated<Json>;
  state: Generated<string>;
  superseded_at: Timestamp | null;
  superseded_by: string | null;
  surface: string;
  updated_at: Generated<Timestamp>;
}

export interface InstallPaths {
  check_command: Generated<string>;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  install_line: Generated<string>;
  kind: string;
  last_tested_at: Timestamp | null;
  metric_source_id: string | null;
  name: string;
  org_id: string;
  product_id: string;
  state: Generated<string>;
  tested_systems: Generated<Json>;
  updated_at: Generated<Timestamp>;
}

export interface InstructionCases {
  created_at: Generated<Timestamp>;
  expected: Json;
  id: Generated<string>;
  inputs: Json;
  name: Generated<string>;
  org_id: string;
  saved_by: string | null;
  saved_via_login_id: string | null;
  task: string;
  updated_at: Generated<Timestamp>;
}

export interface Instructions {
  agent_id: string | null;
  agent_type: string | null;
  campaign_id: string | null;
  created_at: Generated<Timestamp>;
  current_version_id: string | null;
  id: Generated<string>;
  layer: string;
  locked: Generated<boolean>;
  org_id: string | null;
  product_id: string | null;
  product_type: string | null;
  updated_at: Generated<Timestamp>;
}

export interface InstructionVersions {
  author_identity_id: string | null;
  author_kind: string;
  conflicts: Generated<Json>;
  created_at: Generated<Timestamp>;
  created_by: string | null;
  created_via_login_id: string | null;
  diff: Generated<Json>;
  eval_run_id: string | null;
  id: Generated<string>;
  instruction_id: string;
  items: Generated<Json>;
  lesson_id: string | null;
  made_current_at: Timestamp | null;
  made_current_by: string | null;
  made_current_via_login_id: string | null;
  note: Generated<string>;
  org_id: string | null;
  override_reason: string | null;
  proposal_id: string | null;
  state: Generated<string>;
  summary: Generated<string>;
  test_result: Json | null;
  tested_at: Timestamp | null;
  updated_at: Generated<Timestamp>;
  version: number;
}

export interface Invitations {
  accepted_as: string | null;
  accepted_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  email: string;
  expires_at: Timestamp;
  id: Generated<string>;
  invited_by: string | null;
  org_id: string;
  role: string;
  sent_at: Generated<Timestamp>;
  state: Generated<string>;
  token_hash: Buffer;
  updated_at: Generated<Timestamp>;
}

export interface JobAcks {
  acked_at: Generated<Timestamp>;
  acked_by: string;
  acked_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  job_id: number | null;
  note: string;
  notification_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface KnowledgeItems {
  also_for: Generated<string[]>;
  confidence: string;
  created_at: Generated<Timestamp>;
  effective_on: string | null;
  effort_minutes: number | null;
  embedding: string | null;
  embedding_model: string | null;
  evidence_strength: string;
  fails_when: Generated<string>;
  gates: Generated<Json>;
  id: Generated<string>;
  key: string | null;
  kind: string;
  last_verified_at: Timestamp | null;
  lead_time_days: number | null;
  mechanism: Generated<string>;
  mechanism_check: Generated<string>;
  needs: Generated<string[]>;
  not_for: Generated<string[]>;
  phase: string | null;
  product_types: Generated<string[]>;
  retired_at: Timestamp | null;
  retired_note: string | null;
  retired_reason: string | null;
  route: string | null;
  state: Generated<string>;
  statement: Generated<string>;
  summary: Generated<string>;
  superseded_by: string | null;
  surface: string;
  text_tier: string | null;
  title: string;
  updated_at: Generated<Timestamp>;
  verify_due_at: Timestamp | null;
  verify_every_days: Generated<number>;
  version: Generated<number>;
  works_when: Generated<string>;
}

export interface KnowledgeSources {
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  item_id: string;
  opened: Generated<boolean>;
  publisher: Generated<string>;
  quote: Generated<string>;
  read_on: string;
  source_date: string | null;
  source_kind: string;
  updated_at: Generated<Timestamp>;
  url: string;
}

export interface KnowledgeSupport {
  created_at: Generated<Timestamp>;
  direction: string;
  id: Generated<string>;
  item_id: string;
  org_hash: Buffer;
  updated_at: Generated<Timestamp>;
}

export interface KnowledgeVersions {
  content: Generated<Json>;
  created_at: Generated<Timestamp>;
  diff: Generated<Json>;
  id: Generated<string>;
  item_id: string;
  proposal_id: string | null;
  verified: Generated<boolean>;
  verified_before: Timestamp | null;
  version: number;
}

export interface LeadEvents {
  actor_kind: string;
  created_at: Generated<Timestamp>;
  details: Generated<Json>;
  done_by: string | null;
  done_via_login_id: string | null;
  from_stage: string | null;
  happened_at: Generated<Timestamp>;
  id: Generated<string>;
  kind: string;
  lead_id: string;
  note: string | null;
  org_id: string;
  outcome_on: string | null;
  outcome_type: string | null;
  reply_kind: string | null;
  run_id: string | null;
  sequence_id: string | null;
  task_id: string | null;
  thread_id: string | null;
  to_stage: string | null;
}

export interface LeadFacts {
  capture_file_id: string | null;
  changed_at: Timestamp | null;
  claim: string;
  created_at: Generated<Timestamp>;
  criterion: string | null;
  id: Generated<string>;
  lead_id: string;
  org_id: string;
  quote: string | null;
  read_at: Timestamp;
  removed_at: Timestamp | null;
  removed_by: string | null;
  result: string | null;
  source_url: string;
  updated_at: Generated<Timestamp>;
  used_for: string;
}

export interface LeadPeople {
  created_at: Generated<Timestamp>;
  email: string | null;
  email_check: Generated<string>;
  email_read_at: Timestamp | null;
  email_source_url: string | null;
  id: Generated<string>;
  is_primary: Generated<boolean>;
  known_contact_at: Timestamp | null;
  known_contact_by: string | null;
  language: string | null;
  last_written_at: Timestamp | null;
  lead_id: string;
  name: Generated<string>;
  org_id: string;
  removed_at: Timestamp | null;
  removed_by: string | null;
  role: string | null;
  timezone: string | null;
  updated_at: Generated<Timestamp>;
}

export interface Leads {
  audience_id: string | null;
  campaign_id: string | null;
  city: string | null;
  city_source_url: string | null;
  closed_note: string | null;
  closed_reason: string | null;
  conversation_step: string | null;
  country: string | null;
  created_at: Generated<Timestamp>;
  created_by: string | null;
  created_via_login_id: string | null;
  domain: string | null;
  editor_type: string | null;
  fit_score: number | null;
  fit_summary: string | null;
  id: Generated<string>;
  kind: string;
  name: string;
  next_step: string | null;
  next_step_due: string | null;
  org_id: string;
  owner_member_id: string | null;
  people_count: number | null;
  people_count_source_url: string | null;
  product_id: string;
  reference_permission: Generated<string>;
  reference_permission_at: Timestamp | null;
  referred_from_lead_id: string | null;
  snoozed_until: Timestamp | null;
  source: string;
  source_url: string | null;
  stage: Generated<string>;
  stage_changed_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface LearningProposals {
  asked_at: Timestamp | null;
  comparison_won: boolean | null;
  created_at: Generated<Timestamp>;
  decided_at: Timestamp | null;
  decided_by: string | null;
  decided_by_identity_id: string | null;
  decided_via_login_id: string | null;
  decision_reason: string | null;
  diff: Generated<Json>;
  eval_run_id: string | null;
  evidence: Generated<Json>;
  expires_at: Timestamp | null;
  id: Generated<string>;
  instruction_id: string | null;
  instruction_version_id: string | null;
  kind: string;
  knowledge_item_id: string | null;
  knowledge_version_id: string | null;
  org_id: string | null;
  origin: string;
  origin_run_id: string | null;
  product_id: string | null;
  proposed_by: string | null;
  proposed_by_identity_id: string | null;
  proposed_via_login_id: string | null;
  question: string | null;
  rollback_reason: string | null;
  rolled_back_at: Timestamp | null;
  rolled_back_by_identity_id: string | null;
  scope: Generated<string>;
  shared_ref: string | null;
  state: Generated<string>;
  target: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface LinkClicks {
  clicks: Generated<number>;
  clicks_automatic: Generated<number>;
  created_at: Generated<Timestamp>;
  day: string;
  id: Generated<string>;
  link_id: string;
  org_id: string;
  product_id: string;
  updated_at: Generated<Timestamp>;
}

export interface Links {
  campaign_id: string | null;
  channel: string | null;
  created_at: Generated<Timestamp>;
  destination: string;
  form: string;
  id: Generated<string>;
  minted_by: string | null;
  minted_run_id: string | null;
  minted_via_login_id: string | null;
  org_id: string;
  parameters: Generated<Json>;
  placement_id: string | null;
  product_id: string | null;
  retired_at: Timestamp | null;
  retired_by: string | null;
  retired_via_login_id: string | null;
  short_host: string | null;
  store: string | null;
  tag: string;
  task_id: string | null;
  updated_at: Generated<Timestamp>;
  url: string;
}

export interface ListeningQueries {
  cost_micros: Generated<number>;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  language: Generated<string>;
  last_error: string | null;
  last_ok_at: Timestamp | null;
  last_polled_at: Timestamp | null;
  network: string;
  next_poll_at: Timestamp | null;
  org_id: string;
  poll_cursor: string | null;
  product_id: string;
  query: string;
  reads_month: string | null;
  reads_used: Generated<number>;
  set_by: string | null;
  set_via_login_id: string | null;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
  venue_id: string;
}

export interface Mailboxes {
  account_limit_kind: string | null;
  address: string;
  cap_ceiling: Generated<number>;
  cap_today: Generated<number>;
  checked_at: Timestamp | null;
  checks: Generated<Json>;
  clean_weeks_at_ceiling: Generated<number>;
  connection_id: string | null;
  consent_expires_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  domain: string;
  gmail_labels: Generated<boolean>;
  header_unsubscribe: Generated<boolean>;
  id: Generated<string>;
  is_free_address: Generated<boolean>;
  last_full_check_at: Timestamp | null;
  last_synced_at: Timestamp | null;
  opt_out_host: string | null;
  org_id: string;
  owner_member_id: string;
  pause_history: Generated<Json>;
  paused_at: Timestamp | null;
  paused_by: string | null;
  paused_via_login_id: string | null;
  ramp_started_at: Timestamp | null;
  ramp_step: Generated<number>;
  ramp_week_started_at: Timestamp | null;
  resume_not_before: Timestamp | null;
  sender_name: Generated<string>;
  sending_hours: Generated<Json>;
  state: Generated<string>;
  state_before: string | null;
  state_changed_at: Generated<Timestamp>;
  state_reason: string | null;
  sync_history_id: string | null;
  updated_at: Generated<Timestamp>;
  watch_expires_at: Timestamp | null;
}

export interface MailHealth {
  automatic_replies: Generated<number>;
  cap: number | null;
  complaints: Generated<number>;
  created_at: Generated<Timestamp>;
  day: string;
  google_spam_rate: Numeric | null;
  hard_bounces: Generated<number>;
  id: Generated<string>;
  mailbox_id: string;
  org_id: string;
  planned: Generated<number>;
  policy_blocks: Generated<number>;
  replies_from_people: Generated<number>;
  self_pauses: Generated<number>;
  sent: Generated<number>;
  soft_bounces: Generated<number>;
  unsubscribes: Generated<number>;
  updated_at: Generated<Timestamp>;
}

export interface MailMessages {
  body_file_id: string | null;
  created_at: Generated<Timestamp>;
  direction: string;
  from_address: string | null;
  gmail_message_id: string;
  happened_at: Timestamp;
  headers: Generated<Json>;
  id: Generated<string>;
  is_complaint: Generated<boolean>;
  is_hostile: Generated<boolean>;
  later_date: string | null;
  named_colleague: string | null;
  org_id: string;
  reply_detail: string | null;
  reply_kind: string | null;
  return_date: string | null;
  sequence_message_id: string | null;
  sort_confidence: Numeric | null;
  sort_words: string | null;
  sorted_at: Timestamp | null;
  sorted_by: string | null;
  sorted_by_member_id: string | null;
  sorted_run_id: string | null;
  sorted_via_login_id: string | null;
  thread_id: string;
  updated_at: Generated<Timestamp>;
}

export interface MailThreads {
  answered_by_hand_at: Timestamp | null;
  approval_id: string | null;
  closed_at: Timestamp | null;
  closed_by: string | null;
  closed_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  draft_id: string | null;
  gmail_thread_id: string;
  id: Generated<string>;
  last_message_at: Timestamp | null;
  lead_id: string;
  lead_person_id: string | null;
  mailbox_id: string;
  org_id: string;
  reply_kind: string | null;
  sequence_id: string | null;
  state: Generated<string>;
  state_changed_at: Generated<Timestamp>;
  subject: string | null;
  updated_at: Generated<Timestamp>;
}

export interface McpCalls {
  at: Generated<Timestamp>;
  client_id: string | null;
  client_name: Generated<string>;
  created_at: Generated<Timestamp>;
  duration_ms: number;
  effect: string | null;
  id: Generated<string>;
  identity_id: string | null;
  level: string | null;
  login_id: string | null;
  needed: string | null;
  operation: string | null;
  org_id: string | null;
  outcome: string;
  refusal_reason: string | null;
  server: string;
  token_id: string | null;
  tool: string;
}

export interface McpClients {
  client_id: string;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  is_verified: Generated<boolean>;
  metadata: Generated<Json>;
  metadata_read_at: Timestamp | null;
  name: Generated<string>;
  redirect_uris: string[];
  registered_by: string;
  server: string;
  updated_at: Generated<Timestamp>;
}

export interface McpLogins {
  approved_at: Timestamp | null;
  approved_session_id: string | null;
  asked_at: Generated<Timestamp>;
  client_id: string;
  client_state: string | null;
  code_challenge: string;
  code_expires_at: Timestamp | null;
  code_hash: Buffer | null;
  code_used_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  ended_at: Timestamp | null;
  ended_by: string | null;
  ended_reason: string | null;
  expires_at: Timestamp;
  id: Generated<string>;
  identity_id: string | null;
  last_used_at: Timestamp | null;
  level: string | null;
  org_id: string | null;
  redirect_uri: string;
  renewed_at: Timestamp | null;
  requested_level: string | null;
  resource: string;
  server: string;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface MechanismChecks {
  check_key: string;
  checked_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  description: Generated<string>;
  due_by: string;
  evidence: Generated<Json>;
  id: Generated<string>;
  org_id: string;
  placement_id: string | null;
  product_id: string;
  result: Generated<string>;
  task_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface Memberships {
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  identity_id: string;
  joined_at: Generated<Timestamp>;
  org_id: string;
  removed_at: Timestamp | null;
  removed_by: string | null;
  role: string;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface MetricDefs {
  aggregation: string;
  created_at: Generated<Timestamp>;
  definition: Generated<string>;
  floor: Numeric | null;
  fresh_days: number | null;
  how_to_read: Generated<string>;
  id: Generated<string>;
  key: string;
  name: Generated<string>;
  never_conclude: Generated<string>;
  sources: Generated<string[]>;
  surface: string;
  unit: string;
  updated_at: Generated<Timestamp>;
}

export interface MetricSnapshots {
  collector_run_id: string | null;
  created_at: Generated<Timestamp>;
  day: string;
  dimensions: Generated<Json>;
  entered_by: string | null;
  entered_via_login_id: string | null;
  fetched_at: Generated<Timestamp>;
  id: Generated<string>;
  metric_def_key: Generated<string>;
  metric_key: string;
  note: string | null;
  org_id: string;
  product_id: string | null;
  provisional: Generated<boolean>;
  raw_file_key: string | null;
  raw_row: number | null;
  source: string;
  supersedes: string | null;
  text_value: string | null;
  time_zone: string;
  value: Numeric | null;
  withheld: Generated<boolean>;
}

export interface MetricSources {
  connection_id: string | null;
  created_at: Generated<Timestamp>;
  expires_after_days: number | null;
  id: Generated<string>;
  is_on: Generated<boolean>;
  is_paid: Generated<boolean>;
  last_ok_at: Timestamp | null;
  next_run_at: Timestamp | null;
  org_id: string;
  paid_confirmed_at: Timestamp | null;
  paid_confirmed_by: string | null;
  paid_confirmed_via_login_id: string | null;
  product_id: string;
  schedule: Generated<Json>;
  settings: Generated<Json>;
  source: string;
  state: Generated<string>;
  state_changed_at: Generated<Timestamp>;
  state_reason: string | null;
  target: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface ModelCalls {
  agent_type: string | null;
  attempt: Generated<number>;
  cache_read_tokens: Generated<number>;
  cache_write_tokens: Generated<number>;
  campaign_id: string | null;
  cost_micros: Generated<number>;
  created_at: Generated<Timestamp>;
  duration_ms: number | null;
  error_detail: string | null;
  id: Generated<string>;
  input_tokens: Generated<number>;
  is_batch: Generated<boolean>;
  is_shadow: Generated<boolean>;
  model: string;
  org_id: string | null;
  outcome: string;
  output_tokens: Generated<number>;
  product_id: string | null;
  provider: string;
  provider_request_id: string | null;
  reasoning_tokens: Generated<number>;
  route_kind: string | null;
  route_reason: string | null;
  route_version: number | null;
  run_id: string | null;
  run_step_id: string | null;
  task: string;
  tier: string | null;
}

export interface ModelRoutes {
  activated_at: Timestamp | null;
  active: Generated<boolean>;
  changed_by: string | null;
  created_at: Generated<Timestamp>;
  deadline_ms: number;
  draft: Generated<boolean>;
  eval_run_id: string | null;
  gate_overridden_at: Timestamp | null;
  gate_overridden_by: string | null;
  gate_override_reason: string | null;
  id: Generated<string>;
  is_starting_guess: Generated<boolean>;
  kind: string;
  note: Generated<string>;
  org_id: string | null;
  pairs: Json;
  previous_id: string | null;
  promoted_at: Timestamp | null;
  retries: Generated<number>;
  rolled_back_at: Timestamp | null;
  rolled_back_by: string | null;
  rolled_back_reason: string | null;
  rules: Generated<Json>;
  task: string;
  updated_at: Generated<Timestamp>;
  version: number;
}

export interface Models {
  capabilities: Json;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  key: string;
  provider_id: string;
  tier: string;
  updated_at: Generated<Timestamp>;
}

export interface NamedProducts {
  aliases: Generated<string[]>;
  confirmed_at: Timestamp | null;
  confirmed_by: string | null;
  confirmed_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  is_competitor: Generated<boolean>;
  is_ours: Generated<boolean>;
  name: string;
  org_id: string;
  product_id: string;
  updated_at: Generated<Timestamp>;
}

export interface NameRules {
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  kind: string;
  org_id: string;
  product_id: string | null;
  set_at: Generated<Timestamp>;
  set_by: string | null;
  set_via_login_id: string | null;
  spelling: string;
  updated_at: Generated<Timestamp>;
}

export interface NeverSay {
  confirmed_at: Timestamp | null;
  confirmed_by: string | null;
  confirmed_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  from_outside: Generated<boolean>;
  id: Generated<string>;
  kind: Generated<string>;
  org_id: string;
  product_id: string | null;
  proposed_by: string | null;
  proposed_run_id: string | null;
  proposed_via_login_id: string | null;
  reason: Generated<string>;
  rejected_at: Timestamp | null;
  rejected_by: string | null;
  rejected_via_login_id: string | null;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
  value: string;
}

export interface NotificationDeliveries {
  channel: string;
  created_at: Generated<Timestamp>;
  due_at: Timestamp;
  failed_reason: string | null;
  id: Generated<string>;
  membership_id: string;
  notification_id: string;
  opened_at: Timestamp | null;
  org_id: string;
  provider_message_id: string | null;
  sent_at: Timestamp | null;
  step: string;
}

export interface NotificationPrefs {
  channel: string;
  created_at: Generated<Timestamp>;
  event: string;
  id: Generated<string>;
  is_on: boolean;
  membership_id: string;
  org_id: string;
  updated_at: Generated<Timestamp>;
}

export interface NotificationRules {
  backup_after_minutes: number | null;
  channels: string[];
  created_at: Generated<Timestamp>;
  event: string;
  id: Generated<string>;
  nudge_after_minutes: Generated<number[]>;
  nudge_before_end_minutes: number | null;
  nudge_every_minutes: number | null;
  owners_after_minutes: number | null;
  reaches: string;
  updated_at: Generated<Timestamp>;
  urgency: string;
}

export interface Notifications {
  acted_at: Timestamp | null;
  acted_by: string | null;
  acted_via_login_id: string | null;
  batch_id: string | null;
  belongs_to: string | null;
  closed_at: Timestamp | null;
  closed_event: string | null;
  created_at: Generated<Timestamp>;
  ends_at: Timestamp | null;
  event: string;
  id: Generated<string>;
  next_nudge_at: Timestamp | null;
  nudge_count: Generated<number>;
  org_id: string;
  params: Generated<Json>;
  product_id: string | null;
  record_id: string;
  record_key: Generated<string>;
  record_kind: string;
  snoozed_by: string | null;
  snoozed_until: Timestamp | null;
  snoozed_via_login_id: string | null;
  state: Generated<string>;
  told_backup_at: Timestamp | null;
  told_owners_at: Timestamp | null;
  updated_at: Generated<Timestamp>;
  urgency: string;
}

export interface NotificationSchedules {
  created_at: Generated<Timestamp>;
  digest_at: string | null;
  digest_on: Generated<boolean>;
  id: Generated<string>;
  membership_id: string;
  org_id: string;
  quiet_from: string | null;
  quiet_until: string | null;
  review_day: string | null;
  time_zone: string | null;
  updated_at: Generated<Timestamp>;
}

export interface Opportunities {
  added_by: string | null;
  added_via_login_id: string | null;
  author_handle: string | null;
  conversation_key: string;
  created_at: Generated<Timestamp>;
  dismissal_note: string | null;
  dismissal_reason: string | null;
  dismissed_at: Timestamp | null;
  dismissed_by: string | null;
  dismissed_via_login_id: string | null;
  extract: Generated<string>;
  fit: Numeric | null;
  freshness: Generated<string>;
  id: Generated<string>;
  kind: string | null;
  language: string | null;
  listening_query_id: string | null;
  missing_fact: string | null;
  org_id: string;
  origin: string;
  placement_id: string | null;
  posted_at: Timestamp | null;
  product_id: string;
  reasons: Generated<Json>;
  reply_kind: string | null;
  risks: Generated<Json>;
  route: string | null;
  scored_at: Timestamp | null;
  scored_run_id: string | null;
  seen_at: Generated<Timestamp>;
  stale_at: Timestamp | null;
  state: Generated<string>;
  task_id: string | null;
  text_tier: string | null;
  title: Generated<string>;
  updated_at: Generated<Timestamp>;
  url: string;
  venue_id: string;
}

export interface OptOutTokens {
  address: string;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  mailbox_id: string;
  org_id: string;
  token_hash: Buffer;
  undone_at: Timestamp | null;
  updated_at: Generated<Timestamp>;
  used_at: Timestamp | null;
}

export interface Organizations {
  billing_change: Json | null;
  billing_contact: Json | null;
  billing_ref: string | null;
  billing_state: Json | null;
  created_at: Generated<Timestamp>;
  default_language: Generated<string>;
  first_stop: Json | null;
  first_stop_at: Timestamp | null;
  id: Generated<string>;
  name: string;
  org_id: Generated<string>;
  other_languages: Generated<string[]>;
  plan: Generated<string>;
  plan_ends_on: string | null;
  plan_terms: Json | null;
  runs_alone_until: Timestamp | null;
  time_zone: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface OrgKeys {
  created_at: Generated<Timestamp>;
  master_key_id: string;
  org_id: string;
  updated_at: Generated<Timestamp>;
  wrapped_at: Generated<Timestamp>;
  wrapped_key: Buffer;
}

export interface OrgKnowledgePrefs {
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  item_id: string;
  kind: string;
  org_id: string;
  product_id: string | null;
  reason: string | null;
  set_by: string | null;
  set_via_login_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface OrgLessons {
  answer_by: Timestamp | null;
  applied_at: Timestamp | null;
  applied_by: string | null;
  applied_via_login_id: string | null;
  change: Generated<Json>;
  created_at: Generated<Timestamp>;
  default_action: string | null;
  defaulted_at: Timestamp | null;
  evidence: Generated<Json>;
  expired_at: Timestamp | null;
  expires_at: Timestamp | null;
  grade_reason: string | null;
  grade_supports: boolean | null;
  graded_at: Timestamp | null;
  id: Generated<string>;
  instruction_version_id: string | null;
  knowledge_item_id: string | null;
  org_id: string;
  outside_source: string | null;
  platform_decision: string | null;
  prediction: Generated<string>;
  prediction_checked_at: Timestamp | null;
  prediction_failures: Generated<number>;
  prediction_held: boolean | null;
  prediction_reading: Json | null;
  product_id: string | null;
  proposed_by: string | null;
  proposed_run_id: string | null;
  proposed_via_login_id: string | null;
  rejected_at: Timestamp | null;
  rejected_by: string | null;
  rejected_reason: string | null;
  rejected_via_login_id: string | null;
  rests_on_outside_text: Generated<boolean>;
  rolled_back_at: Timestamp | null;
  rolled_back_by: string | null;
  rolled_back_reason: string | null;
  rolled_back_via_login_id: string | null;
  scope: string;
  shared_at: Timestamp | null;
  shared_payload: Json | null;
  shared_ref: string | null;
  state: Generated<string>;
  statement: string;
  updated_at: Generated<Timestamp>;
  withheld_at: Timestamp | null;
  withheld_reason: string | null;
}

export interface OrgSettings {
  agents_paused: Generated<boolean>;
  agents_paused_at: Timestamp | null;
  agents_paused_by: string | null;
  agents_paused_via_login_id: string | null;
  approval_expiry_days: Generated<number>;
  approver_rule: Generated<string>;
  autonomy: Generated<Json>;
  backup_person_id: string | null;
  breakpoints: Generated<Json>;
  created_at: Generated<Timestamp>;
  default_wait_hours: Generated<number>;
  lesson_review: Generated<string>;
  level_ceiling: Generated<string>;
  level_ceiling_overrides: Generated<Json>;
  level_own: string | null;
  level_own_overrides: Generated<Json>;
  org_id: string;
  outbound_paused: Generated<boolean>;
  outbound_paused_at: Timestamp | null;
  outbound_paused_by: string | null;
  outbound_paused_via_login_id: string | null;
  raw_files_kept_days: number | null;
  recordings_kept_days: number | null;
  reminder_times: Generated<string[]>;
  run_content_kept_days: number | null;
  share_lessons: Generated<boolean>;
  signin_from_vault: Generated<boolean>;
  updated_at: Generated<Timestamp>;
}

export interface OrgVenueOverrides {
  autopost: Generated<Json>;
  autopost_off: Generated<Json>;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  listen_route: string | null;
  org_id: string;
  pacing: Json | null;
  paused_at: Timestamp | null;
  paused_by: string | null;
  paused_via_login_id: string | null;
  post_route: string | null;
  reply_route: string | null;
  review_asked_at: Timestamp | null;
  route_set_at: Timestamp | null;
  route_set_by: string | null;
  route_set_via_login_id: string | null;
  text_tier: string | null;
  tightened_at: Timestamp | null;
  tightened_by: string | null;
  tightened_via_login_id: string | null;
  updated_at: Generated<Timestamp>;
  venue_id: string;
}

export interface PageSets {
  completeness_min: Numeric;
  created_at: Generated<Timestamp>;
  dataset_source: string;
  frozen_at: Timestamp | null;
  id: Generated<string>;
  intent: Generated<string>;
  kill_rule: string;
  name: Generated<string>;
  org_id: string;
  pilot_review: Generated<string>;
  pilot_reviewed_at: Timestamp | null;
  pilot_reviewed_by: string | null;
  pilot_reviewed_via_login_id: string | null;
  pilot_size: number;
  pilot_started_at: Timestamp | null;
  product_id: string;
  required_fields: Generated<string[]>;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface Placements {
  account_id: string | null;
  approval_id: string | null;
  campaign_id: string | null;
  capture: string | null;
  checks: Generated<Json>;
  created_at: Generated<Timestamp>;
  differs_from_approved: boolean | null;
  draft_version_id: string | null;
  evidence: Json | null;
  first_missed_at: Timestamp | null;
  id: Generated<string>;
  indexnow_asked_at: Timestamp | null;
  indexnow_notices: Generated<Json>;
  is_promotional: Generated<boolean>;
  is_shared_url: Generated<boolean>;
  last_checked_at: Timestamp | null;
  live_text: string | null;
  live_verified_at: Timestamp | null;
  missed_checks: Generated<number>;
  next_check_at: Timestamp | null;
  org_id: string;
  parent_placement_id: string | null;
  posted_at: Timestamp;
  posted_by: string | null;
  posted_by_kind: string;
  pr_close_at: Timestamp | null;
  pr_number: number | null;
  pr_state: string | null;
  product_id: string | null;
  provider_ref: string | null;
  recorded_by: string | null;
  recorded_via_login_id: string | null;
  removal_recorded_by: string | null;
  removal_recorded_via_login_id: string | null;
  removed_at: Timestamp | null;
  removed_by_whom: string | null;
  removed_reason: string | null;
  removed_rule: string | null;
  replies_checked_at: Timestamp | null;
  replies_until: Timestamp | null;
  route: string;
  state: Generated<string>;
  suggestion_distance: Numeric | null;
  task_id: string | null;
  updated_at: Generated<Timestamp>;
  url: string;
  venue_id: string;
  verified_by: string | null;
  verified_by_member: string | null;
  verified_via_login_id: string | null;
}

export interface PlanItems {
  accepted_at: Timestamp | null;
  accepted_by: string | null;
  accepted_via_login_id: string | null;
  after_titles: Generated<string[]>;
  answer_by: Timestamp | null;
  audience_id: string | null;
  blocked_on: string | null;
  blocked_until: string | null;
  campaign_id: string | null;
  chat_thread_id: string | null;
  confidence: string;
  cost_cents: number | null;
  created_at: Generated<Timestamp>;
  default_action: string | null;
  defaulted_at: Timestamp | null;
  detail: Generated<string>;
  dispute_reason: string | null;
  disputed_at: Timestamp | null;
  disputed_by: string | null;
  disputed_via_login_id: string | null;
  disputed_words: Generated<Json>;
  done_at: Timestamp | null;
  effort_minutes: Generated<number>;
  evidence: Generated<Json>;
  expected_effect: string | null;
  facts_needed: Generated<Json>;
  gate_state: Generated<string>;
  gates: Generated<Json>;
  how_we_will_know: Generated<string>;
  id: Generated<string>;
  is_weekly: Generated<boolean>;
  is_within_budget: Generated<boolean>;
  knowledge_item_ids: Generated<string[]>;
  lead_time_days: number | null;
  lesson_ids: Generated<string[]>;
  mechanism: Generated<string>;
  needs_new_connection: Generated<boolean>;
  org_id: string;
  plan_id: string;
  playbook_key: string | null;
  playbook_row_version: number | null;
  product_id: string;
  proof: string | null;
  proposed_by: string | null;
  proposed_run_id: string | null;
  proposed_via_login_id: string | null;
  reasoning: Generated<string>;
  rejected_alternatives: Generated<Json>;
  risk: string | null;
  route: string | null;
  runs_how: string | null;
  standing_kind: string | null;
  state: Generated<string>;
  surface: string;
  text_tier: string | null;
  title: string;
  updated_at: Generated<Timestamp>;
  venue_id: string | null;
  withdrawn_at: Timestamp | null;
  withdrawn_by: string | null;
  withdrawn_reason: string | null;
  withdrawn_via_login_id: string | null;
}

export interface PlanLimits {
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  key: string;
  org_id: string | null;
  plan: string | null;
  reason: Generated<string>;
  set_by: string | null;
  source: string;
  updated_at: Generated<Timestamp>;
  value: number | null;
}

export interface Plans {
  change_summary: string | null;
  changes: Generated<Json>;
  created_at: Generated<Timestamp>;
  earlier_versions: Generated<Json>;
  id: Generated<string>;
  left_out: Generated<Json>;
  org_id: string;
  product_id: string;
  run_id: string | null;
  updated_at: Generated<Timestamp>;
  version: Generated<number>;
  version_at: Generated<Timestamp>;
  version_by: string | null;
  version_via_login_id: string | null;
}

export interface PlatformApprovals {
  asked_at: Generated<Timestamp>;
  asked_by: string;
  asked_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  decided_at: Timestamp | null;
  decided_by: string | null;
  decided_reason: string | null;
  expires_at: Generated<Timestamp>;
  id: Generated<string>;
  input: Json;
  input_hash: Buffer;
  operation: string;
  org_id: string | null;
  org_name: Generated<string>;
  reason: Generated<string>;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
  used_at: Timestamp | null;
}

export interface PlatformSettings {
  changed_at: Generated<Timestamp>;
  changed_by: string | null;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  key: string;
  updated_at: Generated<Timestamp>;
  value: Json;
}

export interface PlatformStaff {
  created_at: Generated<Timestamp>;
  email: string;
  former_identity_id: string | null;
  id: Generated<string>;
  identity_id: string | null;
  invited_at: Generated<Timestamp>;
  invited_by: string | null;
  joined_at: Timestamp | null;
  last_sign_in_at: Timestamp | null;
  removed_at: Timestamp | null;
  removed_by: string | null;
  role: string;
  scope_org_ids: Generated<string[]>;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface PlaybookVersions {
  catalog_rows: Generated<Json>;
  created_at: Generated<Timestamp>;
  created_by_identity_id: string | null;
  eval_run_id: string | null;
  id: Generated<string>;
  instruction_version_id: string | null;
  note: Generated<string>;
  override_reason: string | null;
  previous_id: string | null;
  product_type: string;
  promoted_at: Timestamp | null;
  promoted_by_identity_id: string | null;
  retired_at: Timestamp | null;
  shadow_ends_at: Timestamp | null;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
  version: number;
}

export interface Prices {
  created_at: Generated<Timestamp>;
  from_input_tokens: Generated<number>;
  id: Generated<string>;
  is_batch: Generated<boolean>;
  model_id: string;
  price_per_million_micros: number;
  replaced_at: Timestamp | null;
  set_by: string | null;
  starts_on: string;
  token_kind: string;
  updated_at: Generated<Timestamp>;
}

export interface ProductProfile {
  alternatives: Generated<Json>;
  claims: Generated<Json>;
  confidence: Numeric | null;
  confirmed_at: Timestamp | null;
  confirmed_by: string | null;
  confirmed_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  description: Generated<string>;
  description_from: Generated<Json>;
  gaps: Generated<Json>;
  id: Generated<string>;
  name_is_ambiguous: Generated<boolean>;
  next_answer_by: Timestamp | null;
  one_line: Generated<string>;
  one_line_from: Generated<Json>;
  org_id: string;
  pricing: Generated<string>;
  product_id: string;
  proposed_type: string | null;
  questions: Generated<Json>;
  run_id: string | null;
  saved_by: string | null;
  saved_via_login_id: string | null;
  state: Generated<string>;
  surfaces: Generated<string[]>;
  traits: Generated<string[]>;
  type_reasons: Generated<string>;
  updated_at: Generated<Timestamp>;
  version: number;
}

export interface Products {
  created_at: Generated<Timestamp>;
  created_by: string | null;
  created_via_login_id: string | null;
  first_stop: Json | null;
  first_stop_at: Timestamp | null;
  id: Generated<string>;
  key: string;
  languages: Generated<string[]>;
  name: string;
  note_for_learner: string | null;
  org_id: string;
  paused: Generated<boolean>;
  paused_at: Timestamp | null;
  paused_by: string | null;
  paused_via_login_id: string | null;
  profile_go_on_at: Timestamp | null;
  profile_reminder_at: Timestamp | null;
  runs_alone_until: Timestamp | null;
  sample_day: Generated<string>;
  sample_day_set_at: Timestamp | null;
  state: Generated<string>;
  state_changed_at: Generated<Timestamp>;
  state_reason: string | null;
  streams: Generated<Json>;
  type: string | null;
  type_from_profile: Generated<boolean>;
  updated_at: Generated<Timestamp>;
  weekly_minutes: Generated<number>;
}

export interface ProductSources {
  added_by: string | null;
  added_via_login_id: string | null;
  connection_id: string | null;
  created_at: Generated<Timestamp>;
  file_id: string | null;
  github_installation_id: string | null;
  id: Generated<string>;
  indexnow_key: string | null;
  is_demo: Generated<boolean>;
  kind: string;
  last_read_at: Timestamp | null;
  learned: Generated<Json>;
  org_id: string;
  pr_base_branch: string | null;
  pr_paths: Generated<string[]>;
  product_id: string;
  read_count: Generated<number>;
  read_error: string | null;
  read_route: string | null;
  read_state: Generated<string>;
  removed_at: Timestamp | null;
  removed_by: string | null;
  removed_via_login_id: string | null;
  repository: string | null;
  store: string | null;
  store_item_id: string | null;
  storefront: string | null;
  updated_at: Generated<Timestamp>;
  url: string | null;
}

export interface ProductVenues {
  account_id: string | null;
  created_at: Generated<Timestamp>;
  fit: Numeric | null;
  fit_reason: Generated<string>;
  id: Generated<string>;
  last_activity_at: Timestamp | null;
  org_id: string;
  pacing_used: Generated<Json>;
  pacing_week_start: string | null;
  product_id: string;
  set_by: string | null;
  set_via_login_id: string | null;
  state: Generated<string>;
  state_reason: string | null;
  updated_at: Generated<Timestamp>;
  venue_id: string;
}

export interface Prompts {
  added_by: string | null;
  added_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  kind: string;
  need: Generated<string>;
  org_id: string;
  origin: string;
  origin_ref: string | null;
  product_id: string;
  retired_at: Timestamp | null;
  state: Generated<string>;
  text: string;
  updated_at: Generated<Timestamp>;
}

export interface PromptSets {
  answer_by: Timestamp | null;
  api_engines: Generated<string[]>;
  approval_id: string | null;
  created_at: Generated<Timestamp>;
  created_by: string | null;
  created_by_agent: Generated<boolean>;
  created_via_login_id: string | null;
  default_action: Generated<string>;
  defaulted_at: Timestamp | null;
  ends_on: string | null;
  engines: Generated<string[]>;
  id: Generated<string>;
  org_id: string;
  pacing: Generated<Json>;
  product_id: string;
  prompt_ids: Generated<string[]>;
  prompt_runs: Generated<Json>;
  release_requested_at: Timestamp | null;
  released_at: Timestamp | null;
  return_note: string | null;
  runs_per_round: Generated<number>;
  setting: Generated<Json>;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
  version: number;
}

export interface ProviderApps {
  ciphertext: Buffer | null;
  created_at: Generated<Timestamp>;
  health: Generated<string>;
  health_detail: string | null;
  host: Generated<string>;
  id: Generated<string>;
  is_enabled: Generated<boolean>;
  last_check_ms: number | null;
  last_checked_at: Timestamp | null;
  master_key_id: string | null;
  name: string;
  previous_ciphertext: Buffer | null;
  previous_master_key_id: string | null;
  previous_until: Timestamp | null;
  previous_wrapped_key: Buffer | null;
  provider: string;
  quota_read_at: Timestamp | null;
  quota_shares: Generated<Json>;
  quota_use: Generated<Json>;
  recent_checks: Generated<Json>;
  set_at: Timestamp | null;
  set_by: string | null;
  switched_at: Timestamp | null;
  switched_by: string | null;
  switched_reason: string | null;
  updated_at: Generated<Timestamp>;
  wrapped_key: Buffer | null;
}

export interface ProviderKeys {
  ciphertext: Buffer;
  created_at: Generated<Timestamp>;
  id: string;
  last_used_at: Timestamp | null;
  master_key_id: string;
  provider: string;
  set_at: Generated<Timestamp>;
  set_by: string | null;
  updated_at: Generated<Timestamp>;
  wrapped_key: Buffer;
}

export interface ProviderNotices {
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  kind: string;
  mailbox_id: string | null;
  noticed_on: string;
  org_id: string | null;
  provider: string;
  provider_ref: string | null;
  read_at: Timestamp | null;
  read_by: string | null;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface QueryGroups {
  branded: Generated<boolean>;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  intent: string;
  label: string;
  org_id: string;
  page_id: string | null;
  product_id: string;
  updated_at: Generated<Timestamp>;
}

export interface QueryRuns {
  at: Generated<Timestamp>;
  created_at: Generated<Timestamp>;
  duration_ms: number;
  id: Generated<string>;
  org_id: string;
  query: string;
  ran_by: string;
  ran_via_login_id: string | null;
  row_count: number | null;
}

export interface Readings {
  block_end: string;
  block_start: string;
  created_at: Generated<Timestamp>;
  due_on: string;
  id: Generated<string>;
  missing_metrics: Generated<string[]>;
  org_id: string;
  product_id: string;
  read_again_at: Timestamp | null;
  read_again_run_id: string | null;
  read_at: Timestamp | null;
  run_id: string | null;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface Recordings {
  action_log: Generated<Json>;
  created_at: Generated<Timestamp>;
  deleted_at: Timestamp | null;
  deleted_by: string | null;
  deleted_via_login_id: string | null;
  duration_ms: number | null;
  ended_at: Timestamp | null;
  file_key: string | null;
  gaps: Generated<Json>;
  id: Generated<string>;
  kept_until: Timestamp | null;
  org_id: string;
  place: string;
  runner_id: string | null;
  session_id: string;
  size_bytes: number | null;
  started_at: Generated<Timestamp>;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
}

export interface Releases {
  channel: string | null;
  commit_sha: string;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  images: Generated<Json>;
  is_rollback: Generated<boolean>;
  kind: string;
  migrations: Generated<string[]>;
  notes: Generated<string>;
  parity_passed_at: Timestamp | null;
  released_at: Generated<Timestamp>;
  released_by: string | null;
  signature: string | null;
  signing_key_id: string | null;
  state: string | null;
  updated_at: Generated<Timestamp>;
  version: Generated<string>;
  withdrawn_at: Timestamp | null;
  withdrawn_by: string | null;
}

export interface Revisions {
  answer_by: Timestamp;
  applied_at: Timestamp | null;
  campaign_id: string;
  created_at: Generated<Timestamp>;
  decided_at: Timestamp | null;
  decided_by: string | null;
  decided_via_login_id: string | null;
  default_action: string;
  defaulted_at: Timestamp | null;
  diff: Json;
  discards_campaign: Generated<boolean>;
  expected_effect: string;
  id: Generated<string>;
  insight_ids: string[];
  not_applied_reason: string | null;
  org_id: string;
  origin: Generated<string>;
  product_id: string;
  proposed_by: string | null;
  proposed_via_login_id: string | null;
  reading_id: string | null;
  reasoning: string;
  rejected_reason: string | null;
  replaces_id: string | null;
  restores: Json | null;
  risk: Generated<string>;
  run_id: string | null;
  state: Generated<string>;
  subject: string;
  undo_reason: string | null;
  undone_at: Timestamp | null;
  undone_by: string | null;
  undone_via_login_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface RunContent {
  content: Json;
  created_at: Generated<Timestamp>;
  direction: string;
  id: Generated<string>;
  is_shadow: Generated<boolean>;
  kind: string;
  layer: number | null;
  org_id: string;
  run_id: string;
  seq: Generated<number>;
  shadow_call_id: string | null;
  shadow_expires_at: Timestamp | null;
  step_id: string | null;
  subject: string | null;
}

export interface Runners {
  created_at: Generated<Timestamp>;
  enroll_code_hash: Buffer | null;
  enroll_expires_at: Timestamp | null;
  enroll_started_by: string | null;
  enrolled_at: Timestamp | null;
  health: Generated<Json>;
  id: Generated<string>;
  image_kind: string | null;
  label: string;
  last_address: string | null;
  last_seen_at: Timestamp | null;
  last_update: Json | null;
  offline_periods: Generated<Json>;
  offline_since: Timestamp | null;
  online_since: Timestamp | null;
  org_id: string;
  public_key: Buffer | null;
  refused_at: Timestamp | null;
  refused_by: string | null;
  refused_reason: string | null;
  release_digest: string | null;
  release_installed_at: Timestamp | null;
  release_key_id: string | null;
  revoked_at: Timestamp | null;
  revoked_by: string | null;
  revoked_via_login_id: string | null;
  round_trip_ms: number | null;
  /**
   * The public half of the X25519 key pair that opens its vault entries
   */
  sealing_key: Buffer | null;
  signature_ok: boolean | null;
  state: Generated<string>;
  update_channel: Generated<string>;
  updated_at: Generated<Timestamp>;
  version: string | null;
}

export interface Runs {
  agent_id: string | null;
  agent_type: string;
  budget_micros: number;
  /**
   * What it read and wrote was deleted with its chat, and none is stored
   */
  content_deleted_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  deadline_at: Timestamp | null;
  finished_at: Timestamp | null;
  id: Generated<string>;
  instruction_version_ids: Generated<string[]>;
  knowledge_item_versions: Generated<Json>;
  max_steps: number;
  model_pairs: Generated<Json>;
  org_id: string;
  parent_run_id: string | null;
  partial: Generated<boolean>;
  product_id: string | null;
  safety: Generated<Json>;
  source_kind: string | null;
  source_run_id: string | null;
  source_step_seq: number | null;
  spent_micros: Generated<number>;
  started_at: Timestamp | null;
  started_by: string | null;
  started_via_login_id: string | null;
  state: Generated<string>;
  state_reason: string | null;
  steps_used: Generated<number>;
  stopped_by: string | null;
  stopped_via_login_id: string | null;
  trace_context: string | null;
  trigger: string;
  trigger_detail: Generated<Json>;
  updated_at: Generated<Timestamp>;
  wait_until: Timestamp | null;
  waited_seconds: Generated<number>;
  waits_for: Json | null;
}

export interface RunSteps {
  attempt: Generated<number>;
  child_run_id: string | null;
  cost_micros: Generated<number>;
  created_at: Generated<Timestamp>;
  duration_ms: number | null;
  failed_reason: string | null;
  finished_at: Timestamp | null;
  id: Generated<string>;
  input_tokens: Generated<number>;
  kind: string;
  name: Generated<string>;
  operation: string | null;
  org_id: string;
  output_tokens: Generated<number>;
  possible_injection: Generated<boolean>;
  provider: string | null;
  run_id: string;
  seq: number;
  state: Generated<string>;
  task: string | null;
  tier: string | null;
  updated_at: Generated<Timestamp>;
  wait_until: Timestamp | null;
  waits_for: Json | null;
}

export interface SampleRounds {
  asked_by: string | null;
  asked_via_login_id: string | null;
  closed_at: Timestamp | null;
  cost_micros: Generated<number>;
  created_at: Generated<Timestamp>;
  estimated_cost_micros: Generated<number>;
  failed: Generated<number>;
  id: Generated<string>;
  only_kind: string | null;
  only_prompt_id: string | null;
  opened_at: Timestamp | null;
  opens_at: Timestamp;
  org_id: string;
  planned: Generated<number>;
  product_id: string;
  prompt_set_id: string;
  read: Generated<number>;
  set_version: number;
  skipped_engines: Generated<Json>;
  state: Generated<string>;
  state_reason: string | null;
  trigger: string;
  updated_at: Generated<Timestamp>;
}

export interface Samples {
  adapter_version: string | null;
  ai_overview_shown: boolean | null;
  approximate: Generated<boolean>;
  asked_at: Timestamp | null;
  browser_session_id: string | null;
  confirmed: Generated<boolean>;
  cost_micros: Generated<number>;
  created_at: Generated<Timestamp>;
  duration_ms: number | null;
  engine: string;
  failed_reason: string | null;
  fanout_queries: Generated<Json>;
  files_deleted_at: Timestamp | null;
  flagged: Generated<boolean>;
  id: Generated<string>;
  in_headline: boolean | null;
  in_top10: boolean | null;
  interface: string | null;
  kind: string;
  low_confidence: Generated<boolean>;
  named: boolean | null;
  named_by: string | null;
  named_first: boolean | null;
  org_id: string;
  position: number | null;
  product_id: string;
  prompt_id: string | null;
  raw: string | null;
  reader_version: string | null;
  rechecks_sample_id: string | null;
  result_url: string | null;
  round_id: string | null;
  run_no: number | null;
  sampled_at: Generated<Timestamp>;
  screenshot_key: string | null;
  searched: string | null;
  setting: Generated<Json>;
  state: Generated<string>;
  tracked_query_id: string | null;
  tree_key: string | null;
  updated_at: Generated<Timestamp>;
}

export interface SavedQueries {
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  name: string;
  org_id: string;
  query: string;
  saved_by: string | null;
  saved_via_login_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface SearchQueries {
  created_at: Generated<Timestamp>;
  group_id: string | null;
  id: Generated<string>;
  org_id: string;
  origin: string;
  product_id: string;
  text: string;
  updated_at: Generated<Timestamp>;
}

export interface SearchRows {
  clicks: number | null;
  collector_run_id: string | null;
  country: string | null;
  created_at: Generated<Timestamp>;
  data_state: string;
  date: string;
  day_starts_at: Timestamp;
  device: string | null;
  fetched_at: Generated<Timestamp>;
  id: Generated<string>;
  impressions: Generated<number>;
  org_id: string;
  page: string | null;
  position: Numeric | null;
  product_id: string;
  query: string | null;
  raw_row: number | null;
  scope: Generated<string>;
  search_type: Generated<string>;
  source: string;
  updated_at: Generated<Timestamp>;
}

export interface SecurityEvents {
  at: Generated<Timestamp>;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  identity_id: string | null;
  kind: string;
  login_id: string | null;
  org_id: string | null;
  record_id: string | null;
  record_kind: string | null;
  run_id: string | null;
}

export interface SequenceEnrollments {
  added_by: string | null;
  added_via_login_id: string | null;
  address_hash: Buffer;
  created_at: Generated<Timestamp>;
  held_reason: string | null;
  held_until: Timestamp | null;
  id: Generated<string>;
  lead_id: string;
  lead_person_id: string;
  next_send_at: Timestamp | null;
  org_id: string;
  sequence_id: string;
  state: Generated<string>;
  state_changed_at: Generated<Timestamp>;
  step_sent: Generated<number>;
  stopped_reason: string | null;
  thread_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface SequenceMessages {
  attempts: Generated<number>;
  body: Generated<string>;
  bounced_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  enrollment_id: string;
  frozen_at: Timestamp | null;
  gmail_message_id: string | null;
  id: Generated<string>;
  lead_fact_id: string | null;
  line_author_kind: Generated<string>;
  line_author_provider: string | null;
  link_id: string | null;
  message_hash: Buffer | null;
  next_try_at: Timestamp | null;
  opt_out_token_id: string | null;
  org_id: string;
  position: number;
  rfc_message_id: string | null;
  scheduled_at: Timestamp | null;
  sent_at: Timestamp | null;
  sequence_id: string;
  state: Generated<string>;
  state_reason: string | null;
  step_id: string;
  subject: string | null;
  suggested_line: string | null;
  updated_at: Generated<Timestamp>;
  variable_line: string | null;
}

export interface Sequences {
  approval_id: string | null;
  campaign_id: string | null;
  cap_per_day: number;
  claims_left_out: Generated<Json>;
  created_at: Generated<Timestamp>;
  created_by: string | null;
  created_by_agent: Generated<boolean>;
  created_run_id: string | null;
  created_via_login_id: string | null;
  facts_used: Generated<Json>;
  finished_at: Timestamp | null;
  id: Generated<string>;
  language: string | null;
  lead_kind: string;
  mailbox_id: string | null;
  name: string;
  not_after: Timestamp | null;
  not_before: Timestamp | null;
  note: string | null;
  opt_out_line: string | null;
  org_id: string;
  paused_at: Timestamp | null;
  paused_by: string | null;
  paused_via_login_id: string | null;
  payload_hash: Buffer | null;
  product_id: string;
  sending_hours: Json | null;
  started_at: Timestamp | null;
  state: Generated<string>;
  state_changed_at: Generated<Timestamp>;
  state_reason: string | null;
  stop_rules: Generated<Json>;
  stopped_at: Timestamp | null;
  stopped_by: string | null;
  stopped_via_login_id: string | null;
  text_draft_id: string | null;
  updated_at: Generated<Timestamp>;
}

export interface SequenceSteps {
  author_kind: Generated<string>;
  author_provider: string | null;
  body: Generated<string>;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  org_id: string;
  position: number;
  sequence_id: string;
  subject: string | null;
  suggested_body: string | null;
  updated_at: Generated<Timestamp>;
  wait_days: Generated<number>;
}

export interface Sessions {
  app: string;
  created_at: Generated<Timestamp>;
  current_org_id: string | null;
  device_id: string | null;
  device_name: Generated<string>;
  expires_at: Timestamp;
  id: Generated<string>;
  id_hash: Buffer;
  identity_id: string;
  kind: Generated<string>;
  last_used_at: Generated<Timestamp>;
  signed_in_at: Generated<Timestamp>;
  signed_in_with: string;
  updated_at: Generated<Timestamp>;
}

export interface ShadowCalls {
  candidate_call_at: Timestamp | null;
  candidate_call_id: string | null;
  candidate_was_first: boolean | null;
  cost_difference_micros: number | null;
  created_at: Generated<Timestamp>;
  grade: string | null;
  graded_at: Timestamp | null;
  id: Generated<string>;
  live_call_at: Timestamp;
  live_call_id: string;
  ms_difference: number | null;
  org_id: string | null;
  shadow_run_id: string;
  updated_at: Generated<Timestamp>;
}

export interface ShadowRuns {
  candidate_instruction_version_id: string | null;
  candidate_playbook_version_id: string | null;
  candidate_route_id: string | null;
  cost_ceiling_micros: number;
  created_at: Generated<Timestamp>;
  ended_at: Timestamp | null;
  ended_by: string | null;
  ends_at: Timestamp;
  how_ended: string | null;
  id: Generated<string>;
  live_route_id: string | null;
  live_share: Generated<Numeric>;
  spent_micros: Generated<number>;
  started_at: Generated<Timestamp>;
  started_by: string | null;
  task: string;
  updated_at: Generated<Timestamp>;
}

export interface SitePages {
  canonical_url: string | null;
  content_changed_at: Timestamp | null;
  content_hash: string | null;
  created_at: Generated<Timestamp>;
  google_canonical_url: string | null;
  id: Generated<string>;
  index_checked_at: Timestamp | null;
  index_state: string | null;
  kind: Generated<string>;
  language: string | null;
  last_crawled_at: Timestamp | null;
  last_fetched_at: Timestamp | null;
  lastmod_declared: Timestamp | null;
  left_alone: Generated<boolean>;
  org_id: string;
  page_set_id: string | null;
  product_id: string;
  query_group_id: string | null;
  repo_path: string | null;
  source_id: string | null;
  state: Generated<string>;
  state_reason: Generated<string>;
  title: Generated<string>;
  updated_at: Generated<Timestamp>;
  url: string;
}

export interface StandingApprovals {
  account_id: string | null;
  budget_cents: number;
  caps: Json;
  created_at: Generated<Timestamp>;
  decline_reason: string | null;
  declined_at: Timestamp | null;
  declined_by: string | null;
  end_reason: string | null;
  ended_at: Timestamp | null;
  ended_by: string | null;
  ended_via_login_id: string | null;
  ending_soon_at: Timestamp | null;
  ends_at: Timestamp;
  examples: Generated<Json>;
  fingerprint: string;
  given_at: Timestamp | null;
  given_by: string | null;
  given_session_id: string | null;
  hold_minutes: Generated<number>;
  id: Generated<string>;
  kind: string;
  mailbox_id: string | null;
  miss_streak: Generated<number>;
  org_id: string;
  pause_reason: string | null;
  paused_at: Timestamp | null;
  paused_by: string | null;
  paused_via_login_id: string | null;
  product_id: string | null;
  proposed_by: string | null;
  proposed_by_kind: string;
  proposed_reason: Generated<string>;
  proposed_run_id: string | null;
  proposed_via_login_id: string | null;
  renewed_at: Timestamp | null;
  renewed_by: string | null;
  replaced_by_id: string | null;
  resumed_at: Timestamp | null;
  resumed_by: string | null;
  route: string;
  rule_read_at: Timestamp | null;
  rule_read_by: string | null;
  scope: Json;
  spent_cents: Generated<number>;
  spent_part_micros: Generated<number>;
  starts_at: Timestamp | null;
  state: Generated<string>;
  tightened_at: Timestamp | null;
  tightened_by: string | null;
  tightened_via_login_id: string | null;
  trip: string | null;
  trip_record_id: string | null;
  trip_record_kind: string | null;
  updated_at: Generated<Timestamp>;
  venue_id: string | null;
}

export interface StoreExperiments {
  applied_at: Timestamp | null;
  confidence_level: Numeric | null;
  created_at: Generated<Timestamp>;
  created_by: string | null;
  created_by_via_login_id: string | null;
  element: string;
  ended_at: Timestamp | null;
  id: Generated<string>;
  last_day: string | null;
  locale: string;
  org_id: string;
  plan_item_id: string | null;
  planned_start_on: string | null;
  product_id: string;
  product_source_id: string | null;
  read_after: string | null;
  result: Json | null;
  result_file_id: string | null;
  result_recorded_at: Timestamp | null;
  result_recorded_by: string | null;
  result_recorded_by_run_id: string | null;
  result_recorded_by_via_login_id: string | null;
  share_percent: Generated<number>;
  size_that_matters: string | null;
  start_approval_id: string | null;
  started_at: Timestamp | null;
  state: Generated<string>;
  stop_approval_id: string | null;
  stopped_at: Timestamp | null;
  store: string;
  task_id: string | null;
  updated_at: Generated<Timestamp>;
  variants: Generated<Json>;
}

export interface StoreListings {
  created_at: Generated<Timestamp>;
  fields: Json;
  id: Generated<string>;
  last_checked_at: Generated<Timestamp>;
  locale: string;
  org_id: string;
  product_id: string;
  product_source_id: string | null;
  read_at: Timestamp;
  read_via: string;
  store: string;
  updated_at: Generated<Timestamp>;
}

export interface StoreReviews {
  app_version: string | null;
  body: Generated<string>;
  changed_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  draft_id: string | null;
  external_review_id: string;
  from_outside: Generated<boolean>;
  hostile: boolean | null;
  id: Generated<string>;
  kind: string | null;
  language: string | null;
  last_seen_at: Generated<Timestamp>;
  org_id: string;
  placement_id: string | null;
  product_id: string;
  product_source_id: string | null;
  sorted_at: Timestamp | null;
  stars: number;
  store: string;
  store_replied_at: Timestamp | null;
  store_reply_text: string | null;
  task_id: string | null;
  territory: string | null;
  title: string | null;
  updated_at: Generated<Timestamp>;
  written_at: Timestamp;
}

export interface SupportSessions {
  created_at: Generated<Timestamp>;
  ended_at: Timestamp | null;
  ended_by: string | null;
  ends_at: Timestamp;
  how_ended: string | null;
  id: Generated<string>;
  identity_id: string;
  org_id: string | null;
  org_name: string;
  reads_as_membership_id: string | null;
  reads_as_role: string;
  reason: string;
  started_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
  write_enabled_at: Timestamp | null;
  write_reason: string | null;
}

export interface Suppression {
  added_at: Generated<Timestamp>;
  added_by: string | null;
  added_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  kind: string;
  lift_reason: string | null;
  lifted_at: Timestamp | null;
  lifted_by: string | null;
  maybe_automatic: Generated<boolean>;
  opt_out_token_id: string | null;
  org_id: string;
  reason: Generated<string>;
  source: string;
  updated_at: Generated<Timestamp>;
  value: string;
}

export interface Tasks {
  account_id: string | null;
  after_task_id: string | null;
  campaign_id: string | null;
  cancel_reason: string | null;
  completed_at: Timestamp | null;
  completed_by: string | null;
  completed_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  created_by: string | null;
  created_via_login_id: string | null;
  due_date: string;
  due_time: string | null;
  engine: string;
  folder_measurement: Json | null;
  gates: Generated<Json>;
  gates_checked_at: Timestamp | null;
  handoff_tries: Generated<number>;
  held_reason: string | null;
  id: Generated<string>;
  kind: string;
  label_changes: Json | null;
  labels_asked_at: Timestamp | null;
  labels_asked_by: string | null;
  labels_asked_via_login_id: string | null;
  labels_state: string | null;
  language: string | null;
  minutes: Generated<number>;
  moved_at: Timestamp | null;
  moved_from: string | null;
  moved_reason: string | null;
  needs_person_at: Timestamp | null;
  not_posted_reason: string | null;
  note: string | null;
  opportunity_id: string | null;
  org_id: string;
  owner_id: string | null;
  plan_item_id: string | null;
  preparation: string | null;
  prepared_at: Timestamp | null;
  product_id: string;
  proof: Json | null;
  queue_group: string | null;
  reason: string;
  record_id: string | null;
  record_kind: string | null;
  remind_at: Timestamp | null;
  reminded_at: Timestamp | null;
  repository_update: Json | null;
  route: string | null;
  run_id: string | null;
  skip_reason: string | null;
  state: Generated<string>;
  text_tier: string | null;
  title: string;
  updated_at: Generated<Timestamp>;
  venue_id: string | null;
  window_ends_at: Timestamp | null;
}

export interface TraceDestinations {
  carries: Generated<string>;
  created_at: Generated<Timestamp>;
  header_secret_id: string | null;
  header_set_at: Timestamp | null;
  org_id: string;
  set_by: string | null;
  set_via_login_id: string | null;
  updated_at: Generated<Timestamp>;
  url: string;
}

export interface TrackedQueries {
  added_by: string | null;
  added_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  engine: string;
  group_id: string | null;
  id: Generated<string>;
  org_id: string;
  product_id: string;
  removed_at: Timestamp | null;
  removed_by: string | null;
  removed_via_login_id: string | null;
  setting: Generated<Json>;
  source_id: string | null;
  state: Generated<string>;
  text: string;
  updated_at: Generated<Timestamp>;
}

export interface VaultEntries {
  account_id: string;
  created_at: Generated<Timestamp>;
  id: Generated<string>;
  kind: string;
  label: string;
  last_used_at: Timestamp | null;
  org_id: string;
  origin: string;
  place: string;
  runner_id: string | null;
  sealed_to_key_id: string;
  sealed_value: Buffer | null;
  set_at: Generated<Timestamp>;
  set_by: string | null;
  updated_at: Generated<Timestamp>;
}

export interface VenueListings {
  checked_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  facts_shown: Generated<Json>;
  id: Generated<string>;
  kind: string;
  org_id: string;
  product_id: string;
  state: Generated<string>;
  state_reason: string | null;
  updated_at: Generated<Timestamp>;
  url: string | null;
  venue_id: string;
}

export interface VenueRequests {
  answer: string | null;
  answered_at: Timestamp | null;
  answered_by: string | null;
  asked_by: string | null;
  asked_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  detail: Generated<string>;
  id: Generated<string>;
  kind: string;
  name: Generated<string>;
  org_id: string;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
  url: string | null;
  venue_id: string | null;
}

export interface Venues {
  account_gates: Generated<Json>;
  account_risk: string | null;
  automation_rule: string | null;
  automation_rule_read_on: string | null;
  browser_rule: Generated<Json>;
  community: string | null;
  created_at: Generated<Timestamp>;
  directory_kind: string | null;
  disclosure_ai: Json | null;
  disclosure_maker: Json | null;
  due_at: Timestamp | null;
  fields: Generated<Json>;
  gets_removed: Generated<string>;
  hosts: Generated<string[]>;
  id: Generated<string>;
  is_network: Generated<boolean>;
  language: string | null;
  last_verified_at: Timestamp | null;
  links_max: number | null;
  listen_route: Generated<string>;
  name: string;
  network: string;
  observations: Generated<Json>;
  pacing: Generated<Json>;
  post_route: Generated<string>;
  provisional_since: Timestamp | null;
  reply_route: Generated<string>;
  rules: Generated<Json>;
  rules_source: string | null;
  self_promotion: string | null;
  sign_in_required: boolean | null;
  stale_after_hours: Generated<number>;
  tags: Generated<string[]>;
  text_tier: Generated<string>;
  tier_reason: Generated<string>;
  title_form: string | null;
  updated_at: Generated<Timestamp>;
  url: string | null;
  verify_every_days: Generated<number>;
  verify_state: Generated<string>;
  version: Generated<number>;
  works_there: Generated<string>;
}

export interface VenueVerifications {
  applied_at: Timestamp | null;
  applied_provisionally: Generated<boolean>;
  created_at: Generated<Timestamp>;
  decided_at: Timestamp | null;
  decided_by: string | null;
  decision: string | null;
  decision_note: string | null;
  diff: Json | null;
  finished_at: Timestamp | null;
  id: Generated<string>;
  pages_read: Generated<Json>;
  proposed_by: string | null;
  result: Generated<string>;
  run_id: string | null;
  trigger: Generated<string>;
  updated_at: Generated<Timestamp>;
  venue_id: string | null;
}

export interface WebhookDeliveries {
  at: Generated<Timestamp>;
  created_at: Generated<Timestamp>;
  duration_ms: number;
  event_number: number | null;
  id: Generated<string>;
  next_try_at: Timestamp | null;
  org_id: string;
  response_code: number | null;
  state: string;
  try: number;
  webhook_id: string;
}

export interface Webhooks {
  created_at: Generated<Timestamp>;
  events: string[];
  failing_since: Timestamp | null;
  id: Generated<string>;
  last_event_number: number | null;
  last_ok_at: Timestamp | null;
  made_by: string | null;
  made_via_login_id: string | null;
  /**
   * Set by a resume: the number after which the address missed events, to read them with event.list. Empty: none
   */
  missed_after_number: number | null;
  org_id: string;
  paused_at: Timestamp | null;
  resumed_at: Timestamp | null;
  resumed_by: string | null;
  resumed_via_login_id: string | null;
  secret_id: string | null;
  sends_after_number: Generated<number>;
  state: Generated<string>;
  updated_at: Generated<Timestamp>;
  url: string;
}

export interface WeeklyReviews {
  asked_count: Generated<number>;
  closed_at: Timestamp | null;
  closed_by: string | null;
  closed_via_login_id: string | null;
  created_at: Generated<Timestamp>;
  decided_without_count: Generated<number>;
  id: Generated<string>;
  membership_id: string;
  opened_at: Timestamp | null;
  org_id: string;
  updated_at: Generated<Timestamp>;
  week_start: string;
  went_out_count: Generated<number>;
}

export interface DB {
  abuse_flags: AbuseFlags;
  access_log: AccessLog;
  accounts: Accounts;
  agent_directives: AgentDirectives;
  agent_notes: AgentNotes;
  agent_trials: AgentTrials;
  agent_types: AgentTypes;
  agents: Agents;
  ai_providers: AiProviders;
  annotations: Annotations;
  answer_citations: AnswerCitations;
  answer_mentions: AnswerMentions;
  api_tokens: ApiTokens;
  approvals: Approvals;
  assets: Assets;
  audiences: Audiences;
  audit_findings: AuditFindings;
  audit_log: AuditLog;
  audits: Audits;
  browser_profiles: BrowserProfiles;
  browser_sessions: BrowserSessions;
  budgets: Budgets;
  campaigns: Campaigns;
  capture_scripts: CaptureScripts;
  chat_messages: ChatMessages;
  chat_threads: ChatThreads;
  cited_sources: CitedSources;
  collector_runs: CollectorRuns;
  connection_secrets: ConnectionSecrets;
  connections: Connections;
  customer_notes: CustomerNotes;
  devices: Devices;
  draft_versions: DraftVersions;
  drafts: Drafts;
  earned_links: EarnedLinks;
  eval_runs: EvalRuns;
  evaluations: Evaluations;
  event_counters: EventCounters;
  events: Events;
  export_schedules: ExportSchedules;
  facts: Facts;
  feature_switches: FeatureSwitches;
  files: Files;
  guardrail_checks: GuardrailChecks;
  gui_prefs: GuiPrefs;
  handoffs: Handoffs;
  idempotency_keys: IdempotencyKeys;
  identities: Identities;
  insights: Insights;
  install_paths: InstallPaths;
  instruction_cases: InstructionCases;
  instruction_versions: InstructionVersions;
  instructions: Instructions;
  invitations: Invitations;
  job_acks: JobAcks;
  knowledge_items: KnowledgeItems;
  knowledge_sources: KnowledgeSources;
  knowledge_support: KnowledgeSupport;
  knowledge_versions: KnowledgeVersions;
  lead_events: LeadEvents;
  lead_facts: LeadFacts;
  lead_people: LeadPeople;
  leads: Leads;
  learning_proposals: LearningProposals;
  link_clicks: LinkClicks;
  links: Links;
  listening_queries: ListeningQueries;
  mail_health: MailHealth;
  mail_messages: MailMessages;
  mail_threads: MailThreads;
  mailboxes: Mailboxes;
  mcp_calls: McpCalls;
  mcp_clients: McpClients;
  mcp_logins: McpLogins;
  mechanism_checks: MechanismChecks;
  memberships: Memberships;
  metric_defs: MetricDefs;
  metric_snapshots: MetricSnapshots;
  metric_sources: MetricSources;
  model_calls: ModelCalls;
  model_routes: ModelRoutes;
  models: Models;
  name_rules: NameRules;
  named_products: NamedProducts;
  never_say: NeverSay;
  notification_deliveries: NotificationDeliveries;
  notification_prefs: NotificationPrefs;
  notification_rules: NotificationRules;
  notification_schedules: NotificationSchedules;
  notifications: Notifications;
  opportunities: Opportunities;
  opt_out_tokens: OptOutTokens;
  org_keys: OrgKeys;
  org_knowledge_prefs: OrgKnowledgePrefs;
  org_lessons: OrgLessons;
  org_settings: OrgSettings;
  org_venue_overrides: OrgVenueOverrides;
  organizations: Organizations;
  page_sets: PageSets;
  placements: Placements;
  plan_items: PlanItems;
  plan_limits: PlanLimits;
  plans: Plans;
  platform_approvals: PlatformApprovals;
  platform_settings: PlatformSettings;
  platform_staff: PlatformStaff;
  playbook_versions: PlaybookVersions;
  prices: Prices;
  product_profile: ProductProfile;
  product_sources: ProductSources;
  product_venues: ProductVenues;
  products: Products;
  prompt_sets: PromptSets;
  prompts: Prompts;
  provider_apps: ProviderApps;
  provider_keys: ProviderKeys;
  provider_notices: ProviderNotices;
  query_groups: QueryGroups;
  query_runs: QueryRuns;
  readings: Readings;
  recordings: Recordings;
  releases: Releases;
  revisions: Revisions;
  run_content: RunContent;
  run_steps: RunSteps;
  runners: Runners;
  runs: Runs;
  sample_rounds: SampleRounds;
  samples: Samples;
  saved_queries: SavedQueries;
  search_queries: SearchQueries;
  search_rows: SearchRows;
  security_events: SecurityEvents;
  sequence_enrollments: SequenceEnrollments;
  sequence_messages: SequenceMessages;
  sequence_steps: SequenceSteps;
  sequences: Sequences;
  sessions: Sessions;
  shadow_calls: ShadowCalls;
  shadow_runs: ShadowRuns;
  site_pages: SitePages;
  standing_approvals: StandingApprovals;
  store_experiments: StoreExperiments;
  store_listings: StoreListings;
  store_reviews: StoreReviews;
  support_sessions: SupportSessions;
  suppression: Suppression;
  tasks: Tasks;
  trace_destinations: TraceDestinations;
  tracked_queries: TrackedQueries;
  vault_entries: VaultEntries;
  venue_listings: VenueListings;
  venue_requests: VenueRequests;
  venue_verifications: VenueVerifications;
  venues: Venues;
  webhook_deliveries: WebhookDeliveries;
  webhooks: Webhooks;
  weekly_reviews: WeeklyReviews;
}
