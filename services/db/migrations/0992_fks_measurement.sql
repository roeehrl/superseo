-- Foreign keys from the measurement tables (0120_measurement.sql) to the tables of other areas. Every key
-- carries the organization, so that it cannot reach another customer's row. A platform annotation has no
-- organization and names none of these.

alter table metric_sources
  add constraint metric_sources_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint metric_sources_connection_fkey foreign key (org_id, connection_id)
    references connections (org_id, id) on delete set null (connection_id);

alter table collector_runs
  add constraint collector_runs_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table metric_snapshots
  add constraint metric_snapshots_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table samples
  add constraint samples_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint samples_prompt_fkey foreign key (org_id, prompt_id)
    references prompts (org_id, id) on delete cascade,
  add constraint samples_round_fkey foreign key (org_id, round_id)
    references sample_rounds (org_id, id) on delete cascade,
  add constraint samples_tracked_query_fkey foreign key (org_id, tracked_query_id)
    references tracked_queries (org_id, id) on delete cascade,
  add constraint samples_browser_session_fkey foreign key (org_id, browser_session_id)
    references browser_sessions (org_id, id) on delete set null (browser_session_id);

alter table link_clicks
  add constraint link_clicks_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint link_clicks_link_fkey foreign key (org_id, link_id)
    references links (org_id, id) on delete cascade;

alter table annotations
  add constraint annotations_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table mechanism_checks
  add constraint mechanism_checks_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint mechanism_checks_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete cascade,
  add constraint mechanism_checks_placement_fkey foreign key (org_id, placement_id)
    references placements (org_id, id) on delete cascade;

alter table readings
  add constraint readings_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint readings_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id),
  add constraint readings_read_again_run_fkey foreign key (org_id, read_again_run_id)
    references runs (org_id, id) on delete set null (read_again_run_id);

alter table revisions
  add constraint revisions_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint revisions_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete cascade,
  add constraint revisions_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id);

alter table insights
  add constraint insights_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint insights_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete set null (campaign_id),
  add constraint insights_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id);

-- Indexes for the keys that no index of 0120 begins with.
create index mechanism_checks_placement_all_idx on mechanism_checks (org_id, placement_id) where placement_id is not null;
create index insights_run_idx on insights (org_id, run_id) where run_id is not null;
create index revisions_run_idx on revisions (org_id, run_id) where run_id is not null;
create index readings_read_again_run_idx on readings (org_id, read_again_run_id) where read_again_run_id is not null;
