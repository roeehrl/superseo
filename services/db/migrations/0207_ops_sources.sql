-- An audit that a later one followed still answers with its counts and its findings. Chapter 09 sections 3 and
-- 5.1, chapter 20 (source.audit_get).
--
-- A finding is one row for as long as its check does not pass: a later audit takes the row over, passes it or
-- fails it again (21 section 25). So each audit keeps what it found, by the ids of the findings.
alter table audits
  -- [{"finding_id": <id>, "result": <result>}], written once when the audit ends.
  add column results jsonb not null default '[]'
    constraint audits_results_check check (jsonb_typeof(results) = 'array'),
  -- How many pages, files or fields it read. Empty: it did not say.
  add column pages_read integer constraint audits_pages_read_check check (pages_read >= 0);

-- What a call asked to be written on the customer's repository, until GitHub has answered. Chapter 09 section
-- 5.3, chapter 12 sections 5.1, 5.2 and 5.5. A change never calls GitHub itself: it leaves its question here,
-- and a job of the kinds send.pull_request, send.release_draft and send.labels asks it.
--
-- A pull request is a placement only once it has its number, and a draft release never becomes one. Until then
-- the draft holds it: one that waits counts among the three open ones, and one that was refused says why.
alter table drafts
  add column repository_state text
    constraint drafts_repository_state_check check (repository_state in ('queued', 'done', 'refused')),
  -- The version that is written there, and the source whose repository it is.
  add column repository_version_id uuid,
  add column repository_source_id uuid,
  add column repository_asked_at timestamptz,
  add column repository_asked_by uuid,
  add column repository_asked_via_login_id uuid,
  add column repository_error text,
  -- The draft release: its tag, its name, the branch it is made at, and its address at GitHub.
  add column release_tag text constraint drafts_release_tag_check check (release_tag <> ''),
  add column release_name text,
  add column release_target text,
  add column release_url text,
  -- What stands at GitHub since the last time: {"tag", "name", "version_id"}. The maintainer edits a draft release
  -- there, so a later save writes over it only while it still says this.
  add column release_saved jsonb
    constraint drafts_release_saved_check check (jsonb_typeof(release_saved) = 'object'),
  add constraint drafts_repository_check check (
    (repository_state is null) = (repository_asked_at is null)
    and (repository_state is not distinct from 'refused') = (repository_error is not null)),
  add constraint drafts_repository_version_id_fkey foreign key (org_id, repository_version_id)
    references draft_versions (org_id, id) on delete set null (repository_version_id),
  add constraint drafts_repository_source_id_fkey foreign key (org_id, repository_source_id)
    references product_sources (org_id, id) on delete set null (repository_source_id),
  add constraint drafts_repository_asked_by_fkey foreign key (org_id, repository_asked_by)
    references memberships (org_id, id) on delete set null (repository_asked_by);
create index drafts_repository_idx on drafts (org_id, repository_asked_at desc)
  where repository_state in ('queued', 'refused');
create index drafts_repository_version_idx on drafts (org_id, repository_version_id)
  where repository_version_id is not null;
create index drafts_repository_source_idx on drafts (org_id, repository_source_id)
  where repository_source_id is not null;
create index drafts_repository_asked_by_idx on drafts (org_id, repository_asked_by)
  where repository_asked_by is not null;

-- The labels of a task of the kind oss.first_issues: {"source_id": <id>, "issues": [{"number", "add", "remove",
-- "labels", "error"}]}. `labels` are those of the issue once they were set.
alter table tasks
  add column label_changes jsonb
    constraint tasks_label_changes_check check (jsonb_typeof(label_changes) = 'object'),
  add column labels_state text
    constraint tasks_labels_state_check check (labels_state in ('queued', 'done', 'refused')),
  add column labels_asked_at timestamptz,
  add column labels_asked_by uuid,
  add column labels_asked_via_login_id uuid,
  add constraint tasks_labels_check check (
    (labels_state is null) = (label_changes is null) and (labels_state is null) = (labels_asked_at is null)),
  add constraint tasks_labels_asked_by_fkey foreign key (org_id, labels_asked_by)
    references memberships (org_id, id) on delete set null (labels_asked_by);
create index tasks_labels_asked_by_idx on tasks (org_id, labels_asked_by) where labels_asked_by is not null;

-- IndexNow, chapter 09 section 4. The key proves that the site is the organization's: it lies in a file on the
-- site for everyone to read, so it is no secret.
alter table product_sources
  add column indexnow_key text
    constraint product_sources_indexnow_key_check check (indexnow_key ~ '^[A-Za-z0-9-]{8,128}$');
-- What the engines were told of the addresses that a change made or changed, one entry for each site, because a key
-- proves one host alone: [{"source_id", "origin", "urls", "state", "asked_at", "error"}].
alter table placements
  add column indexnow_notices jsonb not null default '[]'
    constraint placements_indexnow_notices_check check (jsonb_typeof(indexnow_notices) = 'array'),
  -- The newest of them.
  add column indexnow_asked_at timestamptz,
  add constraint placements_indexnow_check check ((indexnow_asked_at is null) = (indexnow_notices = '[]'));
create index placements_indexnow_idx on placements (org_id, indexnow_asked_at) where indexnow_asked_at is not null;

-- A frozen set goes on only after a review that was made since. Chapter 09 section 11.
alter table page_sets add column frozen_at timestamptz;

-- "One check command decides whether it worked." Chapter 10 section 5.6.
alter table install_paths add column check_command text not null default '';
alter table agent_trials add column check_command text;

-- A trial that failed on the platform's side is no result of the product. Chapter 18a section 10.5.
alter table agent_trials
  add column failed_reason text constraint agent_trials_failed_reason_check check (failed_reason <> ''),
  add constraint agent_trials_failed_check check (
    failed_reason is null or (result is null and finished_at is not null));
