-- What the operations of the group `org` need past the policies. Chapter 20 section 3.

-- org.create: the caller is not in the organization yet, so no row of it is theirs to write. The caller is
-- its owner. The settings start with the ceiling of the platform (05 section 4), as app.start_level_ceiling
-- gives it to the main app: here the owner of the tables writes, for whom that trigger does not run. The
-- Orchestrator is the one agent that belongs to the organization and not to a product (22 section 1).
-- A person who works in no organization yet has none whose events could tell of it, and an event of the platform
-- itself is not theirs to write. So it is the first event of the new one.
create function app.create_organization(
  new_org_id uuid, new_membership_id uuid, new_name text, new_time_zone text, new_language text
) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if app.identity_id() is null or app.caller_kind() not in ('person', 'person_agent') then
    raise exception 'Only a person makes an organization' using errcode = 'insufficient_privilege';
  end if;
  insert into organizations (id, name, time_zone, default_language)
  values (new_org_id, new_name, new_time_zone, new_language);
  insert into org_settings (org_id, level_ceiling)
  select o.id, coalesce(
    (select coalesce(s.value ->> o.plan, s.value ->> 'default') from platform_settings s
     where s.key = 'level.default'),
    'summaries')
  from organizations o where o.id = new_org_id;
  insert into memberships (id, org_id, identity_id, role)
  values (new_membership_id, new_org_id, app.identity_id(), 'owner');
  insert into agents (org_id, kind, agent_type) values (new_org_id, 'orchestrator', 'orchestrator');
  if app.org_id() is null then
    insert into events (org_id, name, record_kind, record_id, caller_kind, identity_id, membership_id, operation)
    values (new_org_id, 'org.create', 'organization', new_org_id, app.caller_kind(), app.identity_id(),
      new_membership_id, 'org.create');
  end if;
end
$$;
select app.expose('app.create_organization(uuid, uuid, text, text, text)', 'superseo_api');

-- What still uses a file, or null. Every key to `files` is here. file.delete refuses with it, and the deletion
-- of a class of data leaves such a file (21 section 1, the rule of the machine `file`; 27 section 17). It runs
-- with the rights of its caller.
create function app.file_used_by(of_org uuid, of_file uuid) returns text
language sql stable as $$
  select case
    when exists (select from public.assets a where a.org_id = of_org and a.file_id = of_file) then 'asset'
    when exists (select from public.product_sources s where s.org_id = of_org and s.file_id = of_file)
      then 'product_source'
    when exists (select from public.store_experiments e where e.org_id = of_org and e.result_file_id = of_file)
      then 'store_experiment'
    when exists (select from public.mail_messages m where m.org_id = of_org and m.body_file_id = of_file)
      then 'mail_message'
    when exists (select from public.agent_trials t where t.org_id = of_org and t.transcript = of_file)
      then 'agent_trial'
    when exists (select from public.placements p where p.org_id = of_org and p.capture = of_file) then 'placement'
    when exists (select from public.lead_facts f where f.org_id = of_org and f.capture_file_id = of_file)
      then 'lead_fact'
  end
$$;
select app.expose('app.file_used_by(uuid, uuid)', 'superseo_api');

-- ---------------------------------------------------------------------------------------------------
-- Deleting data: 19 section 24, 24 section 7, 02 section 5.
--
-- One line for each kind of row that goes with a class of data, in the order in which they go. What is
-- counted for the request, whose files are removed, and what is deleted all read these lines, so the person
-- who approves is shown what goes. `t` is the table. Rows of work that is still running stay: a run, a
-- sample or a recording that is not finished, and a file that something still uses.
-- `empties`: the row stays as a mark of what was there, and loses its content.
-- The class `organization` is counted alone: app.delete_organization deletes it.
-- ---------------------------------------------------------------------------------------------------
create function app.data_parts() returns table (
  part integer, class text, kind text, source text, holds text, bytes text, file_keys text, empties text
)
language sql immutable as $$
  select * from (values
    (1, 'recordings', 'recordings', 'recordings', $q$t.state in ('stored', 'lost')$q$, 't.size_bytes',
      $q$case when t.place = 'cloud' then array[t.file_key] end$q$,
      $q$state = 'deleted', file_key = null, action_log = '[]', deleted_at = app.now()$q$),
    (2, 'raw_files', 'raw_files', 'collector_runs', 't.raw_file_key is not null and t.raw_file_deleted_at is null',
      't.raw_file_bytes', 'array[t.raw_file_key]', 'raw_file_deleted_at = app.now()'),
    (3, 'answers', 'answer_mentions', 'answer_mentions', 'true', null, null, null),
    (4, 'answers', 'answer_citations', 'answer_citations', 'true', null, null, null),
    (5, 'answers', 'samples', 'samples', $q$t.state in ('ok', 'failed')$q$, null,
      'array[t.screenshot_key, t.tree_key]', null),
    (6, 'numbers', 'metric_values', 'metric_snapshots', 'true', null, null, null),
    (7, 'numbers', 'search_rows', 'search_rows', 'true', null, null, null),
    (8, 'numbers', 'link_clicks', 'link_clicks', 'true', null, null, null),
    (9, 'run_content', 'run_content', 'run_content',
      'exists (select from runs r where r.org_id = t.org_id and r.id = t.run_id and r.finished_at is not null)',
      null, null, null),
    (10, 'mail', 'mail_files', 'files',
      'exists (select from mail_messages m where m.org_id = t.org_id and m.body_file_id = t.id)',
      't.size_bytes', 'array[t.r2_key]', null),
    (11, 'mail', 'mail_messages', 'mail_messages', 'true', null, null, null),
    (12, 'mail', 'mail_threads', 'mail_threads', 'true', null, null, null),
    (13, 'leads', 'lead_files', 'files',
      'exists (select from mail_messages m where m.org_id = t.org_id and m.body_file_id = t.id)
        or exists (select from lead_facts f where f.org_id = t.org_id and f.capture_file_id = t.id)',
      't.size_bytes', 'array[t.r2_key]', null),
    (14, 'leads', 'mail_messages', 'mail_messages', 'true', null, null, null),
    (15, 'leads', 'mail_threads', 'mail_threads', 'true', null, null, null),
    (16, 'leads', 'sequence_messages', 'sequence_messages', 'true', null, null, null),
    (17, 'leads', 'lead_events', 'lead_events', 'true', null, null, null),
    (18, 'leads', 'lead_facts', 'lead_facts', 'true', null, null, null),
    (19, 'leads', 'lead_people', 'lead_people', 'true', null, null, null),
    (20, 'leads', 'leads', 'leads', 'true', null, null, null),
    (21, 'chats', 'chat_messages', 'chat_messages', 'true', null, null, null),
    (22, 'chats', 'chat_threads', 'chat_threads', 'true', null, null, null),
    (23, 'files', 'files', 'files',
      $q$t.kind in ('export', 'trace', 'upload') and t.state in ('ready', 'failed')
        and app.file_used_by(t.org_id, t.id) is null$q$,
      't.size_bytes', 'array[t.r2_key]', null),
    (30, 'organization', 'people', 'memberships', 't.removed_at is null', null, null, null),
    (31, 'organization', 'products', 'products', 'true', null, null, null),
    (32, 'organization', 'campaigns', 'campaigns', 'true', null, null, null),
    (33, 'organization', 'tasks', 'tasks', 'true', null, null, null),
    (34, 'organization', 'drafts', 'drafts', 'true', null, null, null),
    (35, 'organization', 'placements', 'placements', 'true', null, null, null),
    (36, 'organization', 'accounts', 'accounts', 'true', null, null, null),
    (37, 'organization', 'connections', 'connections', 'true', null, null, null),
    (38, 'organization', 'leads', 'leads', 'true', null, null, null),
    (39, 'organization', 'mail_threads', 'mail_threads', 'true', null, null, null),
    (40, 'organization', 'metric_values', 'metric_snapshots', 'true', null, null, null),
    (41, 'organization', 'samples', 'samples', 'true', null, null, null),
    (42, 'organization', 'runs', 'runs', 'true', null, null, null),
    (43, 'organization', 'chat_threads', 'chat_threads', 'true', null, null, null),
    (44, 'organization', 'recordings', 'recordings', $q$t.state <> 'deleted'$q$, 't.size_bytes', null, null),
    (45, 'organization', 'files', 'files', $q$t.state <> 'deleted'$q$, 't.size_bytes', null, null)
  ) as p (part, class, kind, source, holds, bytes, file_keys, empties)
$$;

-- The counts that a request shows: numbers alone, of the organization that the caller is in or names. The
-- chats of other members and the walled tables are counted too, and nothing of them is read.
create function app.count_data(of_class text)
returns table (kind text, row_count bigint, size_bytes bigint)
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  p record;
begin
  for p in select * from app.data_parts() d where d.class = of_class order by d.part loop
    kind := p.kind;
    execute format('select count(*), sum(%s)::bigint from public.%I t where t.org_id = $1 and (%s)',
      coalesce(p.bytes, 'null::bigint'), p.source, p.holds)
      into row_count, size_bytes using app.org_id();
    return next;
  end loop;
end
$$;
select app.expose('app.count_data(text)', 'superseo_api', 'superseo_admin');

-- The files of the rows that app.delete_data deletes with the same words. The job removes them first.
create function app.data_file_keys(of_org uuid, of_class text, made_until timestamptz) returns setof text
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  p record;
begin
  for p in select * from app.data_parts() d where d.class = of_class and d.file_keys is not null order by d.part loop
    return query execute format('select k from public.%I t cross join lateral unnest(%s) k
      where t.org_id = $1 and t.created_at <= $2 and (%s) and k is not null', p.source, p.file_keys, p.holds)
      using of_org, made_until;
  end loop;
end
$$;
select app.expose('app.data_file_keys(uuid, text, timestamptz)', 'superseo_system');

-- Deletes one class of data of one organization, as far as it was there at that moment.
create function app.delete_data(of_org uuid, of_class text, made_until timestamptz)
returns table (kind text, row_count bigint)
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  p record;
begin
  if of_class = 'organization' then
    raise exception 'An organization is deleted by app.delete_organization';
  end if;
  for p in select * from app.data_parts() d where d.class = of_class order by d.part loop
    kind := p.kind;
    if p.empties is null then
      execute format('delete from public.%I t where t.org_id = $1 and t.created_at <= $2 and (%s)',
        p.source, p.holds) using of_org, made_until;
    else
      execute format('update public.%I t set %s where t.org_id = $1 and t.created_at <= $2 and (%s)',
        p.source, p.empties, p.holds) using of_org, made_until;
    end if;
    get diagnostics row_count = row_count;
    return next;
  end loop;
end
$$;
select app.expose('app.delete_data(uuid, text, timestamptz)', 'superseo_system');

-- Deletes an organization with every row it holds, as one. Its own audit log goes with it, so the platform keeps
-- the one line that says so. False: it is gone already.
--
-- Every table is emptied by one statement. Left to the cascade, or done table by table, a row would be looked at
-- while what it needs is gone and it is still there: a released sequence without its approval, for one.
create function app.delete_organization(of_org uuid, asked_with text, asked_as uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  its_rows text;
  gone bigint;
begin
  -- What the platform learned from it stays, and no longer names where it came from.
  update knowledge_versions v set proposal_id = null
    from learning_proposals p where p.id = v.proposal_id and p.org_id = of_org;
  update instruction_versions v set proposal_id = null
    from learning_proposals p where p.id = v.proposal_id and p.org_id = of_org and v.org_id is null;
  update playbook_versions v set instruction_version_id = null
    from instruction_versions i where i.id = v.instruction_version_id and i.org_id = of_org;

  select string_agg(format('d%s as (delete from %s where org_id = $1)', c.conrelid, c.conrelid::regclass), ', ')
    into its_rows
    from pg_constraint c
    where c.contype = 'f' and c.confrelid = 'public.organizations'::regclass and c.confdeltype = 'c'
      and c.conparentid = 0;
  execute format('with %s delete from organizations where id = $1', its_rows) using of_org;
  get diagnostics gone = row_count;
  if gone = 0 then
    return false;
  end if;
  insert into audit_log (org_id, about_org_id, operation, effect, record_kind, record_id, caller_kind, job_kind,
      outcome, details)
    values (null, of_org, asked_with, 'DANGER', 'organization', of_org, 'job', 'data.delete',
      'ok', jsonb_build_object('approval_id', asked_as));
  return true;
end
$$;
select app.expose('app.delete_organization(uuid, text, uuid)', 'superseo_system');
