-- What the groups product and audience need besides the tables of 0020. Chapter 21 section 2, chapter 18b
-- section 1.

-- Since when a product is in its state. The rules of the supervisor count days from it (a profile that nobody
-- answered, a product that stayed registered), and events are kept for a limited time only. Chapter 27 names no
-- field for it. metric_sources and the outreach tables keep the same fact under the same name.
alter table products add column state_changed_at timestamptz not null default app.now();
update products set state_changed_at = created_at;

create function app.touch_product_state() returns trigger
language plpgsql set search_path = pg_catalog, public, app, pg_temp as $$
begin
  new.state_changed_at := app.now();
  return new;
end
$$;
create trigger touch_product_state before update of state on products for each row
  when (old.state is distinct from new.state) execute function app.touch_product_state();

-- The type came with a confirmed version of the profile, and a later version may bring another (21 section 2). A
-- type that a person set stays until they change it.
alter table products add column type_from_profile boolean not null default false
  constraint products_type_from_profile_check check (not type_from_profile or type is not null);

-- "Anything the links do not say": what the person who registered it wrote for the Learner (Onboard1Register).
-- It is their word and no source, so no fact rests on it, and step 3 shows it back.
alter table products add column note_for_learner text
  constraint products_note_for_learner_check check (note_for_learner <> '');

-- Where the one line and the description were read (18a section 7.4): [{"source_id": .., "place": ..}], as a claim
-- has them. Empty: they are somebody's own words.
alter table product_profile
  add column one_line_from jsonb not null default '[]'
    constraint product_profile_one_line_from_check check (jsonb_typeof(one_line_from) = 'array'),
  add column description_from jsonb not null default '[]'
    constraint product_profile_description_from_check check (jsonb_typeof(description_from) = 'array');

-- The same for an audience, and when it was proposed as it stands: answer_by is counted from then (21 section 5),
-- and a change proposes it again.
alter table audiences
  add column written_from jsonb not null default '[]'
    constraint audiences_written_from_check check (jsonb_typeof(written_from) = 'array'),
  add column proposed_at timestamptz not null default app.now();
update audiences set proposed_at = created_at;

-- An audience is removed while a campaign that ended still names it. The campaign stays readable with its results
-- (21 section 5), so the row stays for it, in no list and used by nothing.
alter table audiences drop constraint audiences_state_check;
alter table audiences add constraint audiences_state_check check (state in ('proposed', 'confirmed', 'removed'));

-- What goes with a product, in the order in which it goes: what points at a row goes before that row. One
-- deletion of the product alone would reach the same rows, but in no order that can be relied on: a row that
-- stays, or that is not reached yet, would lose one key while the row under its other key is gone already, and
-- PostgreSQL refuses that. `holds` finds the rows of a table that does not name its product, for the organization
-- $1 and the product $2. What is not here hangs on one row alone, and goes with it.
create function app.product_parts() returns table (part integer, source text, holds text)
language sql immutable as $$
  select (row_number() over ())::integer, source,
    coalesce(holds, 't.product_id = $2')
  from (values
    ('learning_proposals', null),
    ('agent_directives', null),
    ('agent_trials', null),
    ('agent_notes', 'exists (select from agents a where a.org_id = $1 and a.id = t.agent_id and a.product_id = $2)'),
    ('budgets', null),
    ('instruction_versions',
      'exists (select from instructions i where i.org_id = $1 and i.id = t.instruction_id and i.product_id = $2)'),
    ('instructions', null),
    ('annotations', null),
    ('answer_citations', null),
    ('answer_mentions', null),
    ('guardrail_checks', null),
    ('assets', null),
    ('audit_findings', null),
    ('audits', null),
    ('revisions', null),
    ('capture_scripts', null),
    ('chat_messages',
      'exists (select from chat_threads c where c.org_id = $1 and c.id = t.thread_id and c.product_id = $2)'),
    ('search_rows', null),
    ('link_clicks', null),
    ('metric_snapshots', null),
    ('collector_runs', null),
    ('earned_links', null),
    ('facts', null),
    ('insights', null),
    ('install_paths', null),
    ('lead_events', 'exists (select from leads l where l.org_id = $1 and l.id = t.lead_id and l.product_id = $2)'),
    ('mail_messages', 'exists (select from mail_threads m join leads l on l.org_id = m.org_id and l.id = m.lead_id
      where m.org_id = $1 and m.id = t.thread_id and l.product_id = $2)'),
    ('sequence_messages',
      'exists (select from sequences s where s.org_id = $1 and s.id = t.sequence_id and s.product_id = $2)'),
    ('sequence_enrollments',
      'exists (select from sequences s where s.org_id = $1 and s.id = t.sequence_id and s.product_id = $2)'),
    ('lead_facts', 'exists (select from leads l where l.org_id = $1 and l.id = t.lead_id and l.product_id = $2)'),
    ('mail_threads', 'exists (select from leads l where l.org_id = $1 and l.id = t.lead_id and l.product_id = $2)'),
    ('sequence_steps',
      'exists (select from sequences s where s.org_id = $1 and s.id = t.sequence_id and s.product_id = $2)'),
    ('sequences', null),
    ('mechanism_checks', null),
    ('store_experiments', null),
    ('store_reviews', null),
    ('draft_versions', 'exists (select from drafts d where d.org_id = $1 and d.id = t.draft_id and d.product_id = $2)'),
    ('drafts', null),
    ('lead_people', 'exists (select from leads l where l.org_id = $1 and l.id = t.lead_id and l.product_id = $2)'),
    ('leads', null),
    ('name_rules', null),
    ('named_products', null),
    ('never_say', null),
    ('notifications', null),
    ('opportunities', null),
    ('listening_queries', null),
    ('org_knowledge_prefs', null),
    ('org_lessons', null),
    ('samples', null),
    ('sample_rounds', null),
    ('prompts', null),
    ('prompt_sets', null),
    ('tracked_queries', null),
    ('search_queries', null),
    ('site_pages', null),
    ('page_sets', null),
    ('query_groups', null),
    ('store_listings', null),
    ('venue_listings', null),
    ('product_venues', null),
    ('tasks', null),
    ('plan_items', null),
    ('plans', null),
    ('campaigns', null),
    ('audiences', null),
    ('cited_sources', null),
    ('metric_sources', null),
    ('readings', null),
    ('product_profile', null),
    ('chat_threads', null),
    ('run_steps', 'exists (select from runs r where r.org_id = $1 and r.id = t.run_id and r.product_id = $2)'),
    ('runs', null),
    ('agents', null),
    ('product_sources', null)
  ) as p (source, holds)
$$;

-- Deletes an archived product with every row that is its own, as one: its plan, its drafts and its numbers
-- (20 section 3, D33). Its placements, its links and what was decided about it stay, without the product, and so
-- does the do-not-contact list, which is the organization's.
--
-- Its files are marked deleted, and `retention.purge` then removes their bytes as it does for a file that a
-- person deleted. A raw file has no row of its own: its key was on the row that is gone, so it gets one, marked
-- deleted. A file that something else still uses stays.
--
-- False: the organization of the caller has no such archived product.
create function app.delete_product(of_product uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  of_org uuid := app.org_id();
  its_files uuid[];
  its_keys text[];
  its record;
begin
  perform from products p where p.org_id = of_org and p.id = of_product and p.state = 'archived' for update;
  if not found then
    return false;
  end if;

  select coalesce(array_agg(distinct f), '{}') into its_files from (
    select t.id from files t where t.org_id = of_org and t.product_id = of_product
    union all
    select t.file_id from assets t where t.org_id = of_org and t.product_id = of_product
    union all
    select t.file_id from product_sources t where t.org_id = of_org and t.product_id = of_product
    union all
    select t.result_file_id from store_experiments t where t.org_id = of_org and t.product_id = of_product
    union all
    select t.transcript from agent_trials t where t.org_id = of_org and t.product_id = of_product
    union all
    select t.capture_file_id from lead_facts t join leads l on l.org_id = t.org_id and l.id = t.lead_id
      where l.org_id = of_org and l.product_id = of_product
    union all
    select m.body_file_id from mail_messages m
      join mail_threads t on t.org_id = m.org_id and t.id = m.thread_id
      join leads l on l.org_id = t.org_id and l.id = t.lead_id
      where l.org_id = of_org and l.product_id = of_product
  ) as named (f) where f is not null;

  select coalesce(array_agg(distinct k), '{}') into its_keys from (
    select t.raw_file_key from collector_runs t
      left join metric_sources s on s.org_id = t.org_id and s.id = t.metric_source_id
      where t.org_id = of_org and of_product in (t.product_id, s.product_id) and t.raw_file_deleted_at is null
    union all
    select t.raw_file_key from metric_snapshots t where t.org_id = of_org and t.product_id = of_product
    union all
    select k from samples t cross join lateral unnest(array[t.screenshot_key, t.tree_key]) k
      where t.org_id = of_org and t.product_id = of_product and t.files_deleted_at is null
  ) as named (k) where k is not null;

  -- What the platform learned from it stays, and no longer names where it came from.
  update knowledge_versions v set proposal_id = null
    from learning_proposals p where p.id = v.proposal_id and p.org_id = of_org and p.product_id = of_product;
  update instruction_versions v set proposal_id = null
    from learning_proposals p where p.id = v.proposal_id and p.org_id = of_org and p.product_id = of_product;
  update playbook_versions v set instruction_version_id = null
    from instruction_versions i join instructions n on n.id = i.instruction_id
    where i.id = v.instruction_version_id and n.org_id = of_org and n.product_id = of_product;

  -- A run that stays and names two of its runs loses both keys at once.
  update runs r set
      parent_run_id = (select o.id from runs o
        where o.org_id = of_org and o.id = r.parent_run_id and o.product_id is distinct from of_product),
      source_run_id = (select o.id from runs o
        where o.org_id = of_org and o.id = r.source_run_id and o.product_id is distinct from of_product)
    where r.org_id = of_org and r.product_id is distinct from of_product
      and exists (select from runs o where o.org_id = of_org and o.product_id = of_product
        and o.id in (r.parent_run_id, r.source_run_id));

  for its in select * from app.product_parts() x order by x.part loop
    execute format('delete from public.%I t where t.org_id = $1 and (%s)', its.source, its.holds)
      using of_org, of_product;
  end loop;
  delete from products p where p.org_id = of_org and p.id = of_product;

  update files t set state = 'deleted', deleted_at = app.now(), failed_reason = null
    where t.org_id = of_org and t.id = any (its_files) and t.state <> 'deleted'
      and app.file_used_by(of_org, t.id) is null;
  insert into files (org_id, kind, state, name, r2_key, content_type, deleted_at)
    select of_org, 'capture', 'deleted', 'A raw file of a deleted product', k, 'application/octet-stream', app.now()
    from unnest(its_keys) k
    where starts_with(k, 'org/' || of_org || '/')
      and not exists (select from collector_runs r where r.org_id = of_org and r.raw_file_key = k)
      and not exists (select from metric_snapshots r where r.org_id = of_org and r.raw_file_key = k)
      and not exists (select from samples r where r.org_id = of_org and k in (r.screenshot_key, r.tree_key))
    on conflict (r2_key) do nothing;
  return true;
end
$$;
select app.expose('app.delete_product(uuid)', 'superseo_api');
