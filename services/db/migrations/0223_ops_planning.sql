-- Who made each version of a plan and what it changed, and the run that proposed an item or a campaign.
-- Chapter 18a section 9.3 (earlier versions with what changed), chapter 20 (plan.version_list) and chapter 22
-- section 7 (an item says which others have to be done before it).

alter table plans
  -- When this version was begun. Everything that one run, or one person in one sitting, changes is one version.
  add column version_at timestamptz not null default app.now(),
  -- Empty: a run of the Planner made it.
  add column version_by uuid,
  add column version_via_login_id uuid,
  -- What this version changed, in the order it was done: the item, its title and what happened to it.
  add column changes jsonb not null default '[]'
    constraint plans_changes_check check (jsonb_typeof(changes) = 'array'),
  add constraint plans_version_by_fkey foreign key (org_id, version_by)
    references memberships (org_id, id) on delete set null (version_by);
update plans set version_at = updated_at;

alter table plan_items
  -- The run of the Planner that proposed it, or proposed it again.
  add column proposed_run_id uuid,
  -- Titles of items of the same plan that have to be done first. A run names items that it proposes later.
  add column after_titles text[] not null default '{}',
  -- What the item said each time a person disputed it: its words, its place, its audience, its campaign and its
  -- route. It is not proposed again unchanged, also after it was revised (08 section 2).
  add column disputed_words jsonb not null default '[]'
    constraint plan_items_disputed_words_check check (jsonb_typeof(disputed_words) = 'array'),
  add constraint plan_items_proposed_run_fkey foreign key (org_id, proposed_run_id)
    references runs (org_id, id) on delete set null (proposed_run_id);
create index plan_items_proposed_run_idx on plan_items (org_id, proposed_run_id);

alter table campaigns
  add column proposed_run_id uuid,
  add constraint campaigns_proposed_run_fkey foreign key (org_id, proposed_run_id)
    references runs (org_id, id) on delete set null (proposed_run_id);
create index campaigns_proposed_run_idx on campaigns (org_id, proposed_run_id);

alter table revisions
  -- What the campaign said before the revision was applied, and which items of the plan joined it with it. An undo
  -- returns the campaign to that (19 section 17). Empty: the revision was not applied, or was taken back.
  add column restores jsonb
    constraint revisions_restores_check check (jsonb_typeof(restores) = 'object');
