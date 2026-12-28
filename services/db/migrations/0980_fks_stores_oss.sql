-- Foreign keys from the tables of 0080_stores_oss.sql to the tables of other areas. Each names the
-- organization too, because a foreign key is checked past the policies.

alter table store_listings
  add constraint store_listings_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint store_listings_source_fkey foreign key (org_id, product_source_id)
    references product_sources (org_id, id) on delete set null (product_source_id);

alter table store_experiments
  add constraint store_experiments_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint store_experiments_source_fkey foreign key (org_id, product_source_id)
    references product_sources (org_id, id) on delete set null (product_source_id),
  add constraint store_experiments_plan_item_fkey foreign key (org_id, plan_item_id)
    references plan_items (org_id, id) on delete set null (plan_item_id),
  add constraint store_experiments_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete set null (task_id),
  add constraint store_experiments_start_approval_fkey foreign key (org_id, start_approval_id)
    references approvals (org_id, id) on delete set null (start_approval_id),
  add constraint store_experiments_stop_approval_fkey foreign key (org_id, stop_approval_id)
    references approvals (org_id, id) on delete set null (stop_approval_id),
  add constraint store_experiments_result_file_fkey foreign key (org_id, result_file_id)
    references files (org_id, id) on delete set null (result_file_id),
  add constraint store_experiments_result_run_fkey foreign key (org_id, result_recorded_by_run_id)
    references runs (org_id, id) on delete set null (result_recorded_by_run_id);

alter table store_reviews
  add constraint store_reviews_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint store_reviews_source_fkey foreign key (org_id, product_source_id)
    references product_sources (org_id, id) on delete set null (product_source_id),
  add constraint store_reviews_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete set null (task_id),
  add constraint store_reviews_draft_fkey foreign key (org_id, draft_id)
    references drafts (org_id, id) on delete set null (draft_id),
  add constraint store_reviews_placement_fkey foreign key (org_id, placement_id)
    references placements (org_id, id) on delete set null (placement_id);

alter table capture_scripts
  add constraint capture_scripts_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint capture_scripts_source_fkey foreign key (org_id, demo_source_id)
    references product_sources (org_id, id) on delete set null (demo_source_id),
  add constraint capture_scripts_run_fkey foreign key (org_id, last_run_id)
    references runs (org_id, id) on delete set null (last_run_id);

-- A file that an asset is made of cannot be deleted from under it: without it the asset would claim to
-- exist and hold nothing.
alter table assets
  add constraint assets_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint assets_file_fkey foreign key (org_id, file_id)
    references files (org_id, id),
  add constraint assets_run_fkey foreign key (org_id, captured_by_run_id)
    references runs (org_id, id) on delete set null (captured_by_run_id),
  add constraint assets_source_fkey foreign key (org_id, source_id)
    references product_sources (org_id, id) on delete set null (source_id),
  add constraint assets_plan_item_fkey foreign key (org_id, plan_item_id)
    references plan_items (org_id, id) on delete set null (plan_item_id);

alter table install_paths
  add constraint install_paths_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint install_paths_metric_source_fkey foreign key (org_id, metric_source_id)
    references metric_sources (org_id, id) on delete set null (metric_source_id);
