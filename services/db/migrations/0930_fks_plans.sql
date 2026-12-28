-- Foreign keys from the tables of 0030_plans.sql to the tables of other areas. 27 section 4.
-- A key between two tables of an organization carries org_id. A venue is the platform's.

alter table plans
  add constraint plans_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint plans_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id);

alter table campaigns
  add constraint campaigns_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint campaigns_audience_fkey foreign key (org_id, audience_id)
    references audiences (org_id, id);

alter table plan_items
  add constraint plan_items_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint plan_items_audience_fkey foreign key (org_id, audience_id)
    references audiences (org_id, id) on delete set null (audience_id),
  add constraint plan_items_venue_fkey foreign key (venue_id) references venues (id),
  add constraint plan_items_chat_thread_fkey foreign key (org_id, chat_thread_id)
    references chat_threads (org_id, id) on delete set null (chat_thread_id);

alter table tasks
  add constraint tasks_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint tasks_opportunity_fkey foreign key (org_id, opportunity_id)
    references opportunities (org_id, id) on delete set null (opportunity_id),
  add constraint tasks_venue_fkey foreign key (venue_id) references venues (id),
  add constraint tasks_account_fkey foreign key (org_id, account_id)
    references accounts (org_id, id) on delete set null (account_id),
  add constraint tasks_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id);

-- The keys above that no index of 0030 begins with.
create index plans_run_idx on plans (org_id, run_id);
create index plan_items_venue_idx on plan_items (venue_id);
create index plan_items_chat_thread_idx on plan_items (org_id, chat_thread_id);
create index tasks_run_idx on tasks (org_id, run_id);
