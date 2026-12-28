-- The instruction layers and the learning ledger: what a version changes in the words of who saved it, and what the
-- grader said of a lesson. Chapter 16 sections 7.3 and 8, chapter 18b sections 2.4 and 5.11.

-- What the version changes and why. The list of versions shows it beside the author and the difference.
alter table instruction_versions
  add column note text not null default '';

-- A grader with a clean context reads whether the evidence supports the sentence of a lesson (16 section 7.3, step 2).
-- Empty until it has. Nothing is applied without a person that the grader did not pass.
alter table org_lessons
  add column graded_at timestamptz,
  add column grade_supports boolean,
  add column grade_reason text,
  add constraint org_lessons_graded_check
    check ((graded_at is null) = (grade_supports is null) and (graded_at is null) = (grade_reason is null));

-- instruction.get of the admin app: what is watched for 28 days after a version of a platform layer went live,
-- before it and since (16 section 11.3): how often the Reviewer sent a text back, how much people rewrote, and the
-- checks flagged per draft. As counts, because the drafts belong to the customers. A text counts for the version
-- that its run was made with, by the agent that is named, or by any where none is. A draft counts once, with the
-- flags of every version that was written so: the same measure as app.playbook_signals.
create function app.instruction_signals(asked_version_id uuid, asked_agent text, from_at timestamptz, until_at timestamptz)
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
      select w.org_id, w.draft_id, array_agg(w.id) as ids, max(w.version) as last_version
      from draft_versions w
      join runs r on r.org_id = w.org_id and r.id = w.run_id
      where w.author_kind = 'platform_agent' and (asked_agent is null or w.author_agent_type = asked_agent)
        and r.instruction_version_ids @> array[asked_version_id]
        and w.created_at >= from_at and w.created_at < until_at
      group by w.org_id, w.draft_id
    ) v
    join drafts d on d.org_id = v.org_id and d.id = v.draft_id
  ), counted (signal, n, of_all) as (
    select 'sent_back', count(*) filter (where review_rounds > 0), count(*) from written
    union all
    select 'rewritten', count(*) filter (where is_rewritten), count(*) from written
    union all
    select 'checks_flagged', coalesce(sum(flagged), 0)::bigint, count(*) from written
  )
  select * from counted where app.is_admin_app()
$$;
select app.expose('app.instruction_signals(uuid, text, timestamptz, timestamptz)', 'superseo_admin');
