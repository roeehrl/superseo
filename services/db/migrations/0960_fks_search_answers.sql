-- The keys from the tables of 0060_search_answers.sql to tables of other areas.
-- A key carries the organization, since it is checked past the policies. venues belongs to the platform.

alter table page_sets
  add constraint page_sets_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table site_pages
  add constraint site_pages_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint site_pages_source_fkey foreign key (org_id, source_id)
    references product_sources (org_id, id) on delete set null (source_id);

alter table query_groups
  add constraint query_groups_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table search_queries
  add constraint search_queries_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table search_rows
  add constraint search_rows_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint search_rows_collector_run_fkey foreign key (org_id, collector_run_id)
    references collector_runs (org_id, id) on delete set null (collector_run_id);

alter table audits
  add constraint audits_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint audits_source_fkey foreign key (org_id, source_id)
    references product_sources (org_id, id) on delete set null (source_id),
  add constraint audits_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id);

alter table audit_findings
  add constraint audit_findings_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint audit_findings_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete set null (task_id);

alter table tracked_queries
  add constraint tracked_queries_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint tracked_queries_source_fkey foreign key (org_id, source_id)
    references product_sources (org_id, id) on delete set null (source_id);

alter table earned_links
  add constraint earned_links_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint earned_links_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete set null (task_id);

alter table prompt_sets
  add constraint prompt_sets_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint prompt_sets_approval_fkey foreign key (org_id, approval_id)
    references approvals (org_id, id) on delete set null (approval_id);

alter table prompts
  add constraint prompts_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table sample_rounds
  add constraint sample_rounds_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table named_products
  add constraint named_products_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table answer_mentions
  add constraint answer_mentions_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint answer_mentions_sample_fkey foreign key (org_id, sample_id, sampled_at)
    references samples (org_id, id, sampled_at) on delete cascade;

alter table cited_sources
  add constraint cited_sources_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint cited_sources_venue_fkey foreign key (venue_id)
    references venues (id) on delete set null (venue_id);

alter table answer_citations
  add constraint answer_citations_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint answer_citations_sample_fkey foreign key (org_id, sample_id, sampled_at)
    references samples (org_id, id, sampled_at) on delete cascade;

alter table venue_listings
  add constraint venue_listings_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint venue_listings_venue_fkey foreign key (venue_id)
    references venues (id);

alter table agent_trials
  add constraint agent_trials_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint agent_trials_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id),
  add constraint agent_trials_transcript_fkey foreign key (org_id, transcript)
    references files (org_id, id) on delete set null (transcript);
