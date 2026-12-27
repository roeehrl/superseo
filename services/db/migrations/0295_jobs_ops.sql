-- What the jobs find out and a screen has to say. Chapters 04, 16 and 19.

-- A lesson that held and yet did not leave the organization: which check of 16 section 9.2 kept it back, and when. The
-- reason is one of a closed list, so that nothing which the check found stands anywhere. Both are empty once it leaves.
alter table org_lessons
  add column withheld_reason text
    constraint org_lessons_withheld_reason_check
    check (withheld_reason in ('not_whole', 'nothing_general', 'names', 'could_identify')),
  add column withheld_at timestamptz,
  add constraint org_lessons_withheld_check check ((withheld_reason is null) = (withheld_at is null));

-- The place that a session was opened for, where neither a task nor an account names one: a reader finds the rules of
-- that place, its pace and its search fields by it (04 section 4). The rulebook is the platform's.
alter table browser_sessions
  add column venue_id uuid references venues (id) on delete set null;
create index browser_sessions_venue_idx on browser_sessions (venue_id) where venue_id is not null;

-- `plan`: the organization has as many sessions at work as its plan allows at once (05 section 6).
alter table browser_sessions drop constraint browser_sessions_waits_for_check;
alter table browser_sessions add constraint browser_sessions_waits_for_check
  check (waits_for in ('account', 'runner', 'cloud_slot', 'switch', 'start_after', 'plan'));
