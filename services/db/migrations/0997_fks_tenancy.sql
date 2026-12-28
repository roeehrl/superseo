-- Foreign keys from the tables of 0010_tenancy.sql to the tables of other areas.

-- A notice about a product goes with the product.
alter table notifications
  add constraint notifications_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;
create index notifications_product_idx on notifications (org_id, product_id) where product_id is not null;
