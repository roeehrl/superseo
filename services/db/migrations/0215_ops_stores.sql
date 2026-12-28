-- What `ProductAssets` shows of an asset and no other row holds. Chapter 11 section 5.5, chapter 18a section 9.5.
alter table assets
  -- What it shows, in a few words. Empty: it is called by its scene, or by its file.
  add column name text not null default '',
  -- Its place in its set, counted from 1, as the store shows the set. Empty for one that has no order.
  add column place integer constraint assets_place_check check (place > 0),
  -- The version of the product that it shows, as the person or the capture named it.
  add column shows_version text constraint assets_shows_version_check check (shows_version <> ''),
  -- Why it needs an update or is missing: what the release changed, or what the plan asks for.
  add column state_reason text,
  add constraint assets_state_reason_check check (state <> 'current' or state_reason is null);

-- A picture that the demo-data check cannot read stays unused until a person looks at it and states that it shows
-- demo data only (chapter 11 section 12). Who did, and when. Empty: nobody had to, or its content is another one.
alter table assets
  add column demo_seen_by uuid,
  add column demo_seen_at timestamptz,
  add constraint assets_demo_seen_by_fkey foreign key (org_id, demo_seen_by)
    references memberships (org_id, id) on delete set null (demo_seen_by);
create index assets_demo_seen_by_idx on assets (org_id, demo_seen_by);

-- A check that was under way when the person looked, and still cannot read it, takes nothing back. One that reads
-- it and finds real data does.
create function app.keep_demo_seen() returns trigger
language plpgsql set search_path = pg_catalog, public, app, pg_temp as $$
begin
  new.demo_check_result := 'pass';
  new.demo_checked_at := old.demo_checked_at;
  return new;
end
$$;
create trigger keep_demo_seen before update of demo_check_result on assets
  for each row when (new.demo_seen_at is not null and new.demo_check_result = 'not_run')
  execute function app.keep_demo_seen();

-- The files that the last recording of a scene makes, one for each size and language: the id of the file, and the
-- slot of the plan that it fills. It proves what a capture shows and where it was recorded (chapter 11 section 5.5):
-- last_run_source_id is the demo source that it ran against, which the plan may change afterwards.
alter table capture_scripts
  add column last_run_files jsonb not null default '[]'
    constraint capture_scripts_last_run_files_check check (jsonb_typeof(last_run_files) = 'array'),
  add column last_run_source_id uuid,
  add constraint capture_scripts_last_run_source_fkey foreign key (org_id, last_run_source_id)
    references product_sources (org_id, id) on delete set null (last_run_source_id);
create index capture_scripts_last_run_source_idx on capture_scripts (org_id, last_run_source_id);

-- A running test is a mark of the kind `test_running` on its listing (chapter 15 section 10). A person's task, the
-- broker, the sender and the sweep all move an experiment, so the mark is made where the state changes, and no way
-- into the state can leave it out. The mark has the id of its experiment. Its days are those of the experiment, in
-- UTC.
create function app.mark_running_test() returns trigger
language plpgsql set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if new.state = 'running' then
    insert into annotations (id, org_id, product_id, subject, kind, starts_on, source, note)
    select new.id, new.org_id, p.id, new.store || '/' || new.locale, 'test_running',
      (new.started_at at time zone 'UTC')::date, 'stores', 'A listing experiment on the ' || new.element
    from products p where p.org_id = new.org_id and p.id = new.product_id
    on conflict (id) do nothing;
  else
    update annotations
    set ends_on = greatest(starts_on,
      (coalesce(new.ended_at, new.stopped_at, app.now()) at time zone 'UTC')::date)
    where org_id = new.org_id and id = new.id and ends_on is null;
  end if;
  return null;
end
$$;
create trigger mark_running_test after update of state on store_experiments
  for each row when ((new.state = 'running') <> (old.state = 'running'))
  execute function app.mark_running_test();
