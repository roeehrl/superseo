-- Who saved an insight, where no run did. Chapter 15 section 12.1, chapter 20 section 3 (insight.save).
--
-- The Analyst's insights name their run in `run_id`. A member, or an agent that signed in for one, may save an
-- insight as well, and then these say who. They are written once more when a disputed insight is answered.
alter table insights
  add column saved_by uuid,
  add column saved_via_login_id uuid,
  add constraint insights_saved_by_fkey foreign key (org_id, saved_by)
    references memberships (org_id, id) on delete set null (saved_by);
