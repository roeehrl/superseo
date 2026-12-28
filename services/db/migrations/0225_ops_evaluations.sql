-- The admin app's evaluations and playbooks: which version a rollback returns to, why a version was made, whether
-- a case comes from the owner's own run, and what is watched after a promotion. Chapter 16 section 11, chapter 18b
-- sections 5.10 and 5.11.

-- playbook.rollback returns to the version that served before this one. The numbers do not say which that was: a
-- draft can be promoted after a later one, and a version that was rolled back is never what a later one followed.
-- Empty: nothing served before it.
alter table playbook_versions
  add column previous_id uuid,
  add constraint playbook_versions_previous_fkey foreign key (previous_id) references playbook_versions (id)
    on delete set null,
  add constraint playbook_versions_previous_check check (previous_id <> id),
  -- What it changes and why, in the words of who saved it: the list of versions shows it (18b section 5.11).
  add column note text not null default '';
create index playbook_versions_previous_idx on playbook_versions (previous_id) where previous_id is not null;

-- Each version has an instruction layer of its own, also where it says the same as another's. A run of a suite and
-- the runs of agents keep the version of the layer they were made with, and by it the catalog rows are found that
-- went with it (16 section 11.3). Two versions with one layer could not be told apart.
drop index playbook_versions_instruction_version_idx;
create unique index playbook_versions_instruction_version_idx on playbook_versions (instruction_version_id)
  where instruction_version_id is not null;

-- evaluation.case_save: a case comes from no customer's run. The one organization whose runs may become cases is the
-- platform owner's own (16 section 11.1). The runs stand behind the wall of each organization, so this answers yes
-- or no and nothing else. No, too, for a run that does not exist.
create function app.is_platform_owners_run(asked_run_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin_app() and exists (
    select from runs r
    join memberships m on m.org_id = r.org_id and m.role = 'owner' and m.removed_at is null
    join platform_staff s on s.identity_id = m.identity_id and s.role = 'owner' and s.state = 'active'
    where r.id = asked_run_id
  )
$$;
select app.expose('app.is_platform_owners_run(uuid)', 'superseo_admin');

-- playbook.list: how many products read each playbook. A count, and no name.
create function app.products_by_type() returns table (product_type text, n bigint)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select type, count(*) from products where app.is_admin_app() group by type
$$;
select app.expose('app.products_by_type()', 'superseo_admin');

-- playbook.get: what is watched for 28 days after a promotion, before it and since (16 section 11.3): how often the
-- Reviewer sent a text back, how much people rewrote, and the checks flagged per draft. As counts, because the
-- drafts belong to the customers. A draft counts once, with the flags of every version that the Drafter wrote in
-- that time: one that was flagged and written again is what the number is there to show.
create function app.playbook_signals(asked_type text, from_at timestamptz, until_at timestamptz)
returns table (signal text, n bigint, of_all bigint)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with written as (
    select d.review_rounds,
      exists (
        select from draft_versions later
        where later.org_id = v.org_id and later.draft_id = v.draft_id and later.version > v.last_version
          and later.author_kind = 'person'
      ) as is_rewritten,
      (
        select count(*) from guardrail_checks c
        where c.org_id = v.org_id and c.draft_version_id = any (v.ids) and jsonb_array_length(c.flags) > 0
      ) as flagged
    from (
      select org_id, draft_id, array_agg(id) as ids, max(version) as last_version from draft_versions
      where author_kind = 'platform_agent' and author_agent_type = 'drafter'
        and created_at >= from_at and created_at < until_at
      group by org_id, draft_id
    ) v
    join drafts d on d.org_id = v.org_id and d.id = v.draft_id
    join products p on p.org_id = d.org_id and p.id = d.product_id and p.type = asked_type
  ), counted (signal, n, of_all) as (
    select 'sent_back', count(*) filter (where review_rounds > 0), count(*) from written
    union all
    select 'rewritten', count(*) filter (where is_rewritten), count(*) from written
    union all
    select 'checks_flagged', coalesce(sum(flagged), 0)::bigint, count(*) from written
  )
  select * from counted where app.is_admin_app()
$$;
select app.expose('app.playbook_signals(text, timestamptz, timestamptz)', 'superseo_admin');
