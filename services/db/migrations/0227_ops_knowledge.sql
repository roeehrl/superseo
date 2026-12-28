-- The review of the shared knowledge, and what an organization is told of it: what a change would touch, as counts,
-- what a rollback has to put back, where a version came from, and why a shared lesson was refused. Chapter 16
-- sections 9.4, 10 and 13.2, chapter 18b section 5.12.

-- review.get, knowledge.list and knowledge.get of the admin server: how much rests on each item, and in the row with no
-- item how much rests on any of them, so that an organization with two of them is counted once. The plans, the
-- campaigns and the lessons belong to the customers, so this answers numbers and names nobody. A plan item that is
-- done, disputed or withdrawn is not planned again when the item goes, and does not count. For a scoped admin the
-- organizations of the scope alone are counted; empty: all of them.
create function app.knowledge_touches(asked_ids uuid[], scope_ids uuid[])
returns table (item_id uuid, plan_items bigint, organizations bigint, campaigns bigint, lessons bigint)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select asked.id, planned.n, planned.orgs, planned.running,
    (select count(*) from org_lessons l where l.knowledge_item_id = any (asked.ids)
      and l.state in ('proposed', 'applied', 'waiting_review')
      and (scope_ids is null or l.org_id = any (scope_ids)))
  from (
    select one.id, array[one.id] as ids from unnest(asked_ids) as one (id)
    union all
    select null, asked_ids
  ) asked
  cross join lateral (
    select count(*) as n, count(distinct p.org_id) as orgs, count(distinct c.id) as running
    from plan_items p
    left join campaigns c on c.org_id = p.org_id and c.id = p.campaign_id and c.state = 'active'
    where p.knowledge_item_ids && asked.ids and p.state in ('proposed', 'accepted', 'running')
      and (scope_ids is null or p.org_id = any (scope_ids))
  ) planned
  where app.is_admin_app()
$$;
select app.expose('app.knowledge_touches(uuid[], uuid[])', 'superseo_admin');

-- What an approval did to the days of an item. An edit whose pages were read counts as a verification (16 section
-- 5.3), and a rollback "restores the item as it was" (16 section 10): so the version keeps the day that it put
-- `last_verified_at` over. Empty with `verified` true: the item had never been verified.
alter table knowledge_versions
  add column verified boolean not null default false,
  add column verified_before timestamptz,
  add constraint knowledge_versions_verified_before_check check (verified or verified_before is null);

-- Why an approval was taken back, as `decision_reason` is why it was given or refused: AdminKnowledge shows both.
alter table learning_proposals
  add column rollback_reason text,
  add constraint learning_proposals_rollback_reason_check check (rollback_reason is null or state = 'rolled_back');

-- knowledge.get of the main server at the level Full: where each version of an item came from, in one word (16
-- section 13.2). The proposals are the platform's, so nothing else of them is told: no person, no run, no lesson.
-- A second version that one proposal made of an item is its rollback.
create function app.knowledge_version_origins(asked_id uuid)
returns table (version integer, came_from text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select v.version, case
    when p.id is null then 'start'
    when exists (select from knowledge_versions b where b.item_id = v.item_id and b.proposal_id = v.proposal_id
      and b.version < v.version) then 'rollback'
    when p.kind = 'dated_change' or p.origin = 'watch' then 'dated'
    when p.origin in ('lesson', 'triggered') then 'results'
    when p.origin = 'admin' then 'admin'
    else 'research' end
  from knowledge_versions v left join learning_proposals p on p.id = v.proposal_id
  where v.item_id = asked_id
$$;
select app.expose('app.knowledge_version_origins(uuid)', 'superseo_api');

-- The reason that goes back to the organization whose shared lesson was refused or taken back (16 section 9.4). Its
-- state is told by app.decisions_on_shared_lessons(). Only of the caller's own lessons.
create function app.reasons_on_shared_lessons()
returns table (lesson_id uuid, reason text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select l.id, case p.state when 'rejected' then p.decision_reason else p.rollback_reason end
  from org_lessons l join learning_proposals p on p.shared_ref = l.shared_ref and p.org_id is null
  where l.org_id = app.org_id() and p.state in ('rejected', 'rolled_back')
$$;
select app.expose('app.reasons_on_shared_lessons()', 'superseo_api');
