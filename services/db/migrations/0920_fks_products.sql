-- Foreign keys from the tables of 0020_products.sql to tables of other areas (chapter 27): connections,
-- files and runs. Each names the organization with the id, because a foreign key is checked past the
-- policies.

alter table product_sources
  add constraint product_sources_connection_fkey foreign key (org_id, connection_id)
    references connections (org_id, id) on delete set null (connection_id),
  add constraint product_sources_file_fkey foreign key (org_id, file_id)
    references files (org_id, id) on delete set null (file_id);

alter table product_profile
  add constraint product_profile_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id);

alter table facts
  add constraint facts_proposed_run_fkey foreign key (org_id, proposed_run_id)
    references runs (org_id, id) on delete set null (proposed_run_id);

alter table never_say
  add constraint never_say_proposed_run_fkey foreign key (org_id, proposed_run_id)
    references runs (org_id, id) on delete set null (proposed_run_id);

alter table audiences
  add constraint audiences_proposed_run_fkey foreign key (org_id, proposed_run_id)
    references runs (org_id, id) on delete set null (proposed_run_id);
