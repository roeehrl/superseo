-- Foreign keys from the tables of 0040_venues_accounts.sql to tables of other areas.

alter table accounts add constraint accounts_connection_fkey foreign key (org_id, connection_id)
  references connections (org_id, id) on delete set null (connection_id);

alter table product_venues add constraint product_venues_product_fkey foreign key (org_id, product_id)
  references products (org_id, id) on delete cascade;

alter table listening_queries add constraint listening_queries_product_fkey foreign key (org_id, product_id)
  references products (org_id, id) on delete cascade;

alter table opportunities add constraint opportunities_product_fkey foreign key (org_id, product_id)
  references products (org_id, id) on delete cascade;

alter table opportunities add constraint opportunities_task_fkey foreign key (org_id, task_id)
  references tasks (org_id, id) on delete set null (task_id);

alter table opportunities add constraint opportunities_placement_fkey foreign key (org_id, placement_id)
  references placements (org_id, id) on delete set null (placement_id);
