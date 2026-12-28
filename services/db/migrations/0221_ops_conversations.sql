-- What the groups agent and chat need besides the tables of 0130. Chapter 22 sections 2 and 17, chapter 05
-- section 5, chapter 20 section 3 (agent, chat).

-- agent.escalate: a supervisor asks the Orchestrator for a decision on its product. Chapter 27 names no table
-- for it. It is the same thing as a directive in the other direction: words about one product between the two,
-- which stand until they are answered or their time has passed. So it is a row beside the directives:
-- payload holds the question and its subject, and replaced_at is when it was answered.
alter table agent_directives
  drop constraint agent_directives_kind_check,
  add constraint agent_directives_kind_check
    check (kind in ('budget_share', 'focus', 'hold', 'ask', 'escalation')),
  add constraint agent_directives_escalation_check
    check (kind <> 'escalation' or coalesce(payload ->> 'question', '') <> '');
comment on table agent_directives is
  'What the Orchestrator tells one supervisor, and what a supervisor asks the Orchestrator';

-- chat.thread_open and chat.send of a platform agent. A private thread belongs to its owner alone, and an agent has
-- no person, so the policies let it write to nobody. The two functions do what the chapter lets an agent do and no
-- more: the Orchestrator or a supervisor opens a thread with itself for a member, and says something in a thread
-- that is held with it. They give back nothing that was said.
create function app.open_agent_thread(
  new_id uuid, agent uuid, owner uuid, wanted_subject text, wanted_title text, about_kind text, about_id uuid
) returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with opened as (
    insert into chat_threads (id, org_id, owner_identity_id, agent_id, agent_type, product_id, anchor_kind,
      anchor_id, title, subject, opened_by_agent)
    select new_id, a.org_id, m.identity_id, a.id, a.agent_type, a.product_id, about_kind, about_id, wanted_title,
      wanted_subject, true
    from agents a join memberships m on m.org_id = a.org_id and m.identity_id = owner and m.state = 'active'
    where app.caller_kind() = 'platform_agent' and a.org_id = app.org_id() and a.id = agent
      and a.kind in ('orchestrator', 'supervisor') and a.agent_type = app.agent_type()
      and a.product_id is not distinct from app.product_id()
    returning id
  )
  select exists (select 1 from opened)
$$;
select app.expose('app.open_agent_thread(uuid, uuid, uuid, text, text, text, uuid)', 'superseo_api');

-- What became of it: said, repeated (the last message is the same words of an agent, and only where that is asked
-- for), archived, or gone, which is every thread that is not held with this agent.
create function app.say_in_agent_thread(new_id uuid, thread uuid, words text, named jsonb, once boolean)
returns text
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  found_thread chat_threads;
  last_message chat_messages;
begin
  select * into found_thread from chat_threads t
    where app.caller_kind() = 'platform_agent' and t.org_id = app.org_id() and t.id = thread
      and t.agent_type in ('orchestrator', 'supervisor') and t.agent_type = app.agent_type()
      and t.product_id is not distinct from app.product_id()
    for update;
  if not found then return 'gone'; end if;
  if found_thread.archived_at is not null then return 'archived'; end if;
  select * into last_message from chat_messages m
    where m.org_id = found_thread.org_id and m.thread_id = found_thread.id
    order by m.created_at desc, m.id desc limit 1;
  if once and last_message.author = 'agent' and last_message.body = words then return 'repeated'; end if;
  insert into chat_messages (id, org_id, thread_id, owner_identity_id, is_shared, author, agent_id, run_id, body, refs)
    values (new_id, found_thread.org_id, found_thread.id, found_thread.owner_identity_id, found_thread.is_shared,
      'agent', found_thread.agent_id, app.run_id(), words, named);
  update chat_threads set last_message_at = app.now()
    where org_id = found_thread.org_id and id = found_thread.id;
  return 'said';
end
$$;
select app.expose('app.say_in_agent_thread(uuid, uuid, text, jsonb, boolean)', 'superseo_api');

-- What a thread that this agent opened is called and what it is about. An agent that joins its own open thread answers
-- with these, and it wrote both itself.
create function app.agent_thread_about(thread uuid)
returns table (title text, anchor_kind text, anchor_id uuid)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select t.title, t.anchor_kind, t.anchor_id from chat_threads t
  where app.caller_kind() = 'platform_agent' and t.org_id = app.org_id() and t.id = thread and t.opened_by_agent
    and t.agent_type in ('orchestrator', 'supervisor') and t.agent_type = app.agent_type()
    and t.product_id is not distinct from app.product_id()
$$;
select app.expose('app.agent_thread_about(uuid)', 'superseo_api');

-- chat.thread_delete takes what the runs of the chat read and wrote. A run that is stopped still finishes the step it is
-- on (21 section 15) and would store the answer after that. The mark says that the content was deleted, and from then on
-- none is stored for the run, whoever writes it. The row of the run stays for its costs.
alter table runs add column content_deleted_at timestamptz;
comment on column runs.content_deleted_at is 'What it read and wrote was deleted with its chat, and none is stored';

create function app.keep_deleted_content_out() returns trigger
language plpgsql set search_path = pg_catalog, public, app, pg_temp as $$
declare
  deleted_at timestamptz;
begin
  -- The lock that the foreign key takes anyway, taken before the look: it waits for a deletion that is under way.
  select content_deleted_at into deleted_at from runs where org_id = new.org_id and id = new.run_id for key share;
  if deleted_at is not null then return null; end if;
  return new;
end
$$;
create trigger keep_deleted_content_out before insert on run_content for each row
  execute function app.keep_deleted_content_out();
