-- Foreign keys from the tables of 0130_knowledge_agents.sql to the tables of other areas (chapter 27):
-- products, campaigns, connections and shadow calls. A key between two tables of an organization carries
-- org_id. A table that is the organization's or the platform's has org_id empty on a platform row, and such
-- a row names no product.

alter table learning_proposals
  add constraint learning_proposals_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table org_knowledge_prefs
  add constraint org_knowledge_prefs_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table agents
  add constraint agents_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table instructions
  add constraint instructions_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint instructions_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete cascade;

alter table org_lessons
  add constraint org_lessons_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table runs
  add constraint runs_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table agent_directives
  add constraint agent_directives_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

alter table chat_threads
  add constraint chat_threads_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade;

-- The ledger keeps the cost of a product or a campaign that is gone.
alter table model_calls
  add constraint model_calls_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete set null (product_id),
  add constraint model_calls_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete set null (campaign_id);

alter table budgets
  add constraint budgets_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint budgets_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete cascade,
  add constraint budgets_connection_fkey foreign key (org_id, connection_id)
    references connections (org_id, id) on delete cascade;

alter table run_content
  add constraint run_content_shadow_call_fkey foreign key (org_id, shadow_call_id)
    references shadow_calls (org_id, id) on delete cascade;
