-- Foreign keys from the tables of 0150_connections_browser.sql to the tables of other areas. Each names the
-- organization too, because a foreign key is checked past the policies.

alter table connections
  add constraint connections_last_used_run_fkey foreign key (org_id, last_used_run_id)
    references runs (org_id, id) on delete set null (last_used_run_id);

-- Removing an account removes its browser profiles and its vault entries.
alter table browser_profiles
  add constraint browser_profiles_account_fkey foreign key (org_id, account_id)
    references accounts (org_id, id) on delete cascade;

alter table vault_entries
  add constraint vault_entries_account_fkey foreign key (org_id, account_id)
    references accounts (org_id, id) on delete cascade;

-- A removed account keeps its row, so its sessions keep theirs. They go only when the account's row does.
alter table browser_sessions
  add constraint browser_sessions_account_fkey foreign key (org_id, account_id)
    references accounts (org_id, id) on delete cascade,
  add constraint browser_sessions_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete set null (task_id),
  add constraint browser_sessions_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete set null (product_id),
  add constraint browser_sessions_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id),
  add constraint browser_sessions_approval_fkey foreign key (org_id, approval_id)
    references approvals (org_id, id) on delete set null (approval_id);

alter table provider_keys
  add constraint provider_keys_provider_fkey foreign key (provider) references ai_providers (key);
