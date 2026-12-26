-- Foreign keys from the tables of 0160_mcp_events_platform.sql to the tables of other areas (chapter 27):
-- products, runs, connection_secrets, mailboxes, eval_runs, and the versions of instructions and playbooks.
-- A key between two tables of an organization carries org_id.
--
-- The logs and the events keep the ids they were written with, so they have none. shadow_calls has none to
-- model_calls, which is partitioned by month: the pair of id and time is kept without a key.

alter table files
  add constraint files_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete set null (product_id),
  add constraint files_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id);

alter table webhooks
  add constraint webhooks_secret_fkey foreign key (org_id, secret_id)
    references connection_secrets (org_id, id) on delete set null (secret_id);
create index webhooks_secret_idx on webhooks (org_id, secret_id) where secret_id is not null;

alter table trace_destinations
  add constraint trace_destinations_header_secret_fkey foreign key (org_id, header_secret_id)
    references connection_secrets (org_id, id) on delete set null (header_secret_id);

alter table model_routes
  add constraint model_routes_eval_run_fkey foreign key (eval_run_id)
    references eval_runs (id) on delete set null;
create index model_routes_eval_run_idx on model_routes (eval_run_id) where eval_run_id is not null;

alter table shadow_runs
  add constraint shadow_runs_candidate_instruction_fkey foreign key (candidate_instruction_version_id)
    references instruction_versions (id) on delete cascade,
  add constraint shadow_runs_candidate_playbook_fkey foreign key (candidate_playbook_version_id)
    references playbook_versions (id) on delete cascade;
create index shadow_runs_candidate_instruction_idx on shadow_runs (candidate_instruction_version_id)
  where candidate_instruction_version_id is not null;
create index shadow_runs_candidate_playbook_idx on shadow_runs (candidate_playbook_version_id)
  where candidate_playbook_version_id is not null;

-- The platform's stop on a mailbox, and a flag about one, end with the mailbox.
alter table feature_switches
  add constraint feature_switches_mailbox_fkey foreign key (org_id, mailbox_id)
    references mailboxes (org_id, id) on delete cascade;
create index feature_switches_mailbox_idx on feature_switches (org_id, mailbox_id) where mailbox_id is not null;

alter table abuse_flags
  add constraint abuse_flags_mailbox_fkey foreign key (org_id, mailbox_id)
    references mailboxes (org_id, id) on delete cascade;
create index abuse_flags_mailbox_idx on abuse_flags (org_id, mailbox_id) where mailbox_id is not null;

alter table provider_notices
  add constraint provider_notices_mailbox_fkey foreign key (org_id, mailbox_id)
    references mailboxes (org_id, id) on delete set null (mailbox_id);
create index provider_notices_mailbox_idx on provider_notices (org_id, mailbox_id) where mailbox_id is not null;
