-- What a sequence rests on and who wrote it, and the cap of each day of a mailbox. Chapter 14 sections 4.3 and
-- 6, chapter 22 section 9, chapter 28 section 4, screens SequenceDetail and Mailboxes.
alter table sequences
  add column language text,
  -- The claims of its steps about the product, each with the fact it rests on: [{"claim": .., "fact_id": ..}].
  add column facts_used jsonb not null default '[]'
    constraint sequences_facts_used_check check (jsonb_typeof(facts_used) = 'array'),
  -- The claims that were left out because no confirmed fact holds them: [{"claim": .., "why": ..}].
  add column claims_left_out jsonb not null default '[]'
    constraint sequences_claims_left_out_check check (jsonb_typeof(claims_left_out) = 'array'),
  -- The writer's note for the person who reads it. It is never sent.
  add column note text,
  -- The run in which a platform agent wrote it. It is a record of what happened, and stays when the run is gone.
  add column created_run_id uuid,
  -- The whole text of the sequence as one draft, which the checks that need a model and the second reader read:
  -- the first email, the later steps and the line of each person. A release under a standing approval is bound to it.
  add column text_draft_id uuid,
  add constraint sequences_text_draft_fkey foreign key (org_id, text_draft_id)
    references drafts (org_id, id) on delete set null (text_draft_id);
create index sequences_text_draft_idx on sequences (org_id, text_draft_id);
create index sequences_facts_used_idx on sequences using gin (facts_used jsonb_path_ops);

alter table mail_health
  -- The mailbox's cap on that day, written with the first count of the day. Empty: nobody wrote it.
  add column cap integer constraint mail_health_cap_check check (cap between 0 and 50);
