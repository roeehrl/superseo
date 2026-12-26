# 21 — State machines

The life of every record that has one. For each record: its states and what a person sees in
each, every allowed change of state with who may cause it, the timers, and a diagram. A
developer builds the `state` column, the handler checks and the timers from this chapter.

Everything is **Proposed** unless a line says **Decided**. Numbers in brackets, such as (D33),
point to the owner's decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.
Operation names are those of [20-operation-catalog.md](20-operation-catalog.md). Tables and
fields are those of [02-data-model.md](02-data-model.md) §4 and of the chapters that added to
it. Where a state name was already used by a mockup screen or by another chapter, it is kept.
State names and fields that are new here are marked **new**. Screen names are the mockup
screens listed in `mockups/kit/BRIEF.md`.

## 1. Rules for every machine

| Rule | Detail |
|---|---|
| Where a state lives | A `state` column on the record, with a database check that allows only the listed values |
| Where a change happens | Only in the handler of the operation named in the row, or in the named job. The change, the audit row and the event are one transaction ([01-operations-and-mcp.md](01-operations-and-mcp.md) §1 and §8) |
| What is refused | A change that is not in the table is refused with the reason `state`, the state the record is in, and the operation that fits (chapter 20 §2). The "Refused when" column lists the further refusals |
| Events | Named `record.what_happened`, such as `approval.approved`. Each carries the record's id, the state before and after, and who caused it. `superseo_wait` and `superseo_watch` deliver them. The names are **new** |
| Timers | Every timer is a stored time on the record, such as `expires_at` or `next_send_at`. One sweep job a minute acts on what is due. No timer lives in a process, so a restart loses none, and a wait costs nothing |
| Pauses are not states | The organization's pauses, a product's pause and the platform's kill switches ([25-running-it.md](25-running-it.md) §12) lie over every machine. A record keeps its state, and the step that would act waits. Only where a screen shows "paused" as the record's own state is it a state here |
| Nothing is lost on a wait | Work that waits for a person, a date or a switch is never dropped. It either goes on, or reaches a timer in its table |

Who may cause a change:

| Word in the tables | Means |
|---|---|
| Member, Admin, Owner | A person with at least that role, or their coding agent within its level. "A person only" means the line is `agents: never` (D34) |
| Supervisor | The product's supervisor, a platform agent. It records what subagents return ([03-agents.md](03-agents.md) §1) |
| Job | A worker job with no model: the sweep, a collector, the mail sync |
| Sender | The job that sends an approved payload by its route |
| Broker | The browser broker, in the cloud or in a runner |
| Provider | A signed notice from a provider, such as a merged pull request |
| The client | An MCP client, in the sign-in flow of [24-security.md](24-security.md) §5 |
| Admin of the platform | A platform admin in the admin app, or their coding agent on the admin server |

## 2. Product

`products.state` (**new field**). The task of this machine is to get from a link to a plan.

| State | Meaning | What a person sees |
|---|---|---|
| `registered` | The product exists with at least one link | `Onboard1Register`, then a card on `Products` that says what happens next |
| `learning` | The Learner is reading the sources | `Onboard2Learning`: each source as it is read, what was found, the cost so far |
| `profile_proposed` | A profile version waits, with open questions | `Onboard3Profile`: the profile, about four questions, the proposed facts and never-say entries |
| `planning` | The audits, the market research and the Planner are running | `ProductOverview`: "Auditing and planning", with the runs |
| `plan_proposed` | Plan items wait for a decision | `Onboard4Plan`: each item with its decision record, Accept and Dispute |
| `planned` | At least one item is accepted. The loop runs | `ProductOverview`, and the product's tasks on `Main` |
| `archived` | Work has stopped. Records stay readable | `Products`, under Archived |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `registered` | A product is registered from its links | Member | `product.register` | `product.registered` | No link is given. The plan's limit on products is reached |
| `registered` | `learning` | At once after registering, or "Learn again" | Supervisor, Member | `product.learn` | `product.learning_started` | The organization's agents are paused. The product stays `registered` and says why |
| `learning` | `profile_proposed` | The Learner returns, with at least one source read | Supervisor | `product.profile_save` | `product.profile_proposed` | |
| `learning` | `registered` | No source could be read, by fetch or by browser | Supervisor | | `product.learning_failed` | |
| `profile_proposed` | `planning` | The person confirms the profile, with `confirm: true`. In the same transaction every fact and never-say entry the person kept in it becomes `confirmed` | Member | `product.profile_confirm` | `product.profile_confirmed` | The version named is not the newest. Called without `confirm: true` |
| `profile_proposed` | `planning` | Five days with no confirmation | Job | | `product.planning_started` | |
| `planning` | `plan_proposed` | The Planner returns | Supervisor | `plan.item_propose` | `product.plan_proposed` | |
| `plan_proposed` | `planned` | The first plan item is accepted | Member | `plan.item_accept` | `product.planned` | |
| Any but `archived` | `archived` | A person archives it | Admin | `product.archive` | `product.archived` | A sequence of the product is Running, or a browser session is live. The refusal names it |
| `archived` | `planned`, paused | A person restores it | Admin | `product.restore` | `product.restored` | |
| `archived` | Deleted | A person deletes it | Admin | `product.delete` | `product.deleted` | The product is not archived |

Timers and notes:

- A reminder goes to the queue 2 days after `profile_proposed` if questions are open. After 5
  days the supervisor goes on with audits and a plan, marks every plan item that rests on an
  unanswered question, and holds the campaigns that depend on one
  ([22-agent-specs.md](22-agent-specs.md) §3).
- The Learner's run has 30 minutes. A run that fails twice becomes a task, "could not finish".
- Once a product is `planned`, learning again does not move it back. The new profile version
  is proposed, and a task asks the person to confirm it.
- `product.profile_confirm` is `DANGER` with `confirm`, and it is one act. It confirms the
  product's type and its audiences. It moves every fact the person kept in the proposed
  profile from `proposed` to `confirmed`, with that person as the confirmer, and it adds
  every never-say entry they kept. A fact or an entry the person removed becomes `rejected`.
  The confirmation names the counts: "1 type, 2 audiences, 31 facts, 6 never-say entries".
  From then on the Fact sheet check may use those facts
  ([23-guardrail-catalog.md](23-guardrail-catalog.md) §4). No platform agent holds the line.
- When the 5 days pass with no confirmation, nothing is confirmed. The facts stay `proposed`,
  and no draft may rest on one until a person confirms it.
- `product.pause` is a pause, not a state (§1).

```mermaid
stateDiagram-v2
  [*] --> registered: product.register
  registered --> learning: product.learn
  learning --> profile_proposed: the Learner returns
  learning --> registered: nothing could be read
  profile_proposed --> planning: product.profile_confirm, or 5 days
  planning --> plan_proposed: the Planner returns
  plan_proposed --> planned: first plan.item_accept
  planned --> archived: product.archive
  archived --> planned: product.restore
  archived --> [*]: product.delete
```

## 3. Plan item

`plan_items.state`. The five states of the mockups, and `withdrawn`, which is **new**. The
gate is a separate field, `gate_state` (**new**): `open`, `blocked_until` a date, `blocked_on`
a named thing, or `unknown`.

| State | Meaning | What a person sees |
|---|---|---|
| `proposed` | Waits for the person | `Onboard4Plan`, `ProductPlan`: the decision record, the gate, Accept, Dispute |
| `accepted` | The person agreed. No task exists yet | `ProductPlan`: "accepted", with the date its first task is due, or what its gate waits for |
| `running` | It has tasks | `ProductPlan` with its tasks, and `Calendar` |
| `done` | Its tasks are closed and its proof was read | `ProductPlan`: what the proof showed |
| `disputed` | The person objected. A chat thread is open | `ProductPlan`: "disputed", with the thread. `Chats` |
| `withdrawn` | It will not be done. The reason is kept | `ProductPlan`, under earlier items |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `proposed` | The Planner returns, or a person proposes | Supervisor, Member | `plan.item_propose` | `plan_item.proposed` | It is the same as an item that was disputed and not changed. It rests on a knowledge item the organization vetoed |
| `proposed` | `accepted` | The person accepts | Member | `plan.item_accept` | `plan_item.accepted` | |
| `proposed`, `accepted`, `running` | `disputed` | The person disputes, with a reason | Member | `plan.item_dispute` | `plan_item.disputed` | No reason is given |
| `disputed` | `proposed` | The Planner changes it | Supervisor, Member | `plan.item_revise` | `plan_item.revised` | Nothing changed |
| `disputed` | `accepted` | The person accepts it after all | Member | `plan.item_accept` | `plan_item.accepted` | |
| `accepted` | `running` | Its first task is created | Supervisor | `task.create` | `plan_item.started` | The item is `disputed` or `withdrawn` |
| `running` | `done` | Every task is closed and the proof is recorded | Supervisor, Member | `plan.item_close` | `plan_item.done` | A task is still open |
| `proposed`, `disputed`, `accepted`, `running` | `withdrawn` | The Planner withdraws it, an accepted revision drops it, or its knowledge item was retired | Supervisor, Member | `plan.item_withdraw` | `plan_item.withdrawn` | No reason is given |

Timers and notes:

- A disputed item never becomes a task. Open tasks of an item that becomes disputed are held.
- A gate with a date opens on that date. The sweep tells the supervisor, which makes the tasks.
- An item still `proposed` at the next 28-day reading is proposed again with fresh evidence,
  or withdrawn. It is never left to go stale silently.
- A weekly item stays `running` until a revision ends it.

```mermaid
stateDiagram-v2
  [*] --> proposed: plan.item_propose
  proposed --> accepted: plan.item_accept
  proposed --> disputed: plan.item_dispute
  accepted --> disputed: plan.item_dispute
  running --> disputed: plan.item_dispute
  disputed --> proposed: plan.item_revise
  disputed --> accepted: plan.item_accept
  accepted --> running: first task.create
  running --> done: plan.item_close
  proposed --> withdrawn: plan.item_withdraw
  disputed --> withdrawn: plan.item_withdraw
  accepted --> withdrawn: plan.item_withdraw
  running --> withdrawn: plan.item_withdraw
  done --> [*]
  withdrawn --> [*]
```

## 4. Task

`tasks.state` (**new values**). A task also carries `queue_group` (**new**: `approve`,
`post_by_hand`, `unblock`), which is the group it shows in on `Main`, and `held_reason`
(**new**). Its gates are `tasks.gates` ([11-engine-stores.md](11-engine-stores.md) §3), each
`met`, `not_met`, `failed` or `unknown`. Its `kind` is written `<engine key>.<kind>`, and the
part before the dot is `tasks.engine` ([07-blueprint.md](07-blueprint.md) §4).

| State | Meaning | What a person sees |
|---|---|---|
| `scheduled` | It has a date. Nothing is prepared yet | `Calendar` |
| `preparing` | An agent is making its draft, brief or session | `Calendar`, and `Runs` in power mode |
| `needs_person` | It is in the queue | `Main` and `PhoneToday`, in its group, with its minutes |
| `held` | It waits for something that is not a person's act today | `Calendar`, with the reason: a gate, a connection, a pacing slot, the budget, the runner, a pause |
| `sending` | It was approved and the sender is working | `Main`: "sending", then gone from the queue |
| `done` | Its outcome is recorded | `Placements`, or the record it produced |
| `skipped` | The person skipped it, with a reason | `Calendar`, greyed |
| `not_posted` | It closed because nobody acted in time | `Calendar`: "not posted", with why |
| `cancelled` | Its plan item or campaign went away, or a person cancelled it | `Calendar`, greyed |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `scheduled` | From a plan item, a conversation the Listener found, or a person | Supervisor, Member | `task.create`, `venue.opportunity_queue` | `task.created` | It names no reason. Its plan item is disputed or withdrawn. Its account is paused |
| `scheduled` | `preparing` | The daily queue turn finds it due and its gate open | Supervisor | `run.start` | `task.preparing` | |
| `scheduled`, `preparing` | `held` | A gate is closed, a connection is missing, pacing has no slot, the budget is spent, the runner is off, a pause is on, or the launch post it follows was not made | Supervisor, Job | `task.update` | `task.held` | |
| `held` | `scheduled` | The cause clears | Job | | `task.released` | |
| `preparing` | `needs_person` | A draft passed its checks and its approval was asked. Or a brief is ready. Or an agent is blocked | Supervisor | `approval.request`, `draft.save`, `browser.handoff_open` | `task.needs_person` | |
| `needs_person` | `sending` | The approval is given | A person only | `approval.give` | `task.sending` | |
| `needs_person` | `preparing` | The approval is sent back with a note | A person only | `approval.send_back` | `task.returned` | |
| `sending` | `done` | The sender recorded the placement | Sender | | `task.done` | |
| `sending` | `needs_person` | The provider refused the send | Sender | | `task.send_refused` | |
| `needs_person` | `done` | The person posted by hand, answered, merged, finished a hand-off, or did by hand a thing that is not a post and gave its proof | Member, Provider | `placement.record`, `task.complete`, `browser.handoff_return` | `task.done` | `task.complete` on a task whose outward part is a post or a send: that one is closed by its placement. `task.complete` without the proof a task asks for |
| `needs_person` | `skipped` | The person skips it | Member | `task.skip` | `task.skipped` | No reason is given |
| `needs_person` | `not_posted` | The approval expired, or a by-hand task was not reported and its conversation went stale | Job | | `task.not_posted` | |
| `skipped`, `not_posted` | `scheduled` | A person reopens it | Member | `task.reopen` | `task.reopened` | Its conversation is closed or its window has passed |
| Any open state | `cancelled` | A person cancels it, or its plan item or campaign went away | Member, Supervisor | `task.cancel` | `task.cancelled` | It is `sending` |

Timers and notes:

- The daily queue turn is at 06:00 in the organization's time zone (22 §3).
- A by-hand task gets one reminder, 24 hours after it entered the queue, or at half the
  venue's reply window when that half is under 24 hours
  ([13](13-engine-communities.md) §5.8). The reply window is
  `venues.stale_after_hours` (**new**, 48 by default). After the reminder the Listener looks
  for the post. If the conversation is stale by that field, the task becomes `not_posted`.
- A task may ask for a proof where what the person does by hand is not a post. Two kinds do.
  A review of a list of leads (`outreach.list_review`, §10) is closed with `task.complete`
  once the person has read who qualified and removed anyone. A store experiment started by
  hand in the console (§25) is closed with `task.complete` and the date it was started
  there.
- A launch post that was never made ends as `not_posted`, like any by-hand task. The later
  posts of that launch do not go out behind it: each becomes `held`, with the reason "the
  launch post was not made". The supervisor proposes a new date for the launch as a revision
  (§19), and the held tasks are released when the launch post is recorded.
- `task.snooze` sets `remind_at`. The state stays `needs_person` and the task is hidden until
  then. When that time comes the sweep raises the event `task.due`, and so does the reminder
  of a by-hand task. No state changes: the event is what lets the page and a waiting agent
  see the task come back. A task that enters the queue for the first time raises
  `task.needs_person`.
- After a refused send the task is in the group `unblock` with the provider's reason. The
  approval still fits the same payload, and `placement.send_retry` tries again.
- A run that failed twice puts its task in `unblock` as "could not finish", with a link to
  the run.

```mermaid
stateDiagram-v2
  [*] --> scheduled: task.create
  scheduled --> preparing: due, gate open
  scheduled --> held: something is missing
  preparing --> held: something is missing
  held --> scheduled: the cause clears
  preparing --> needs_person: ready for the person
  needs_person --> sending: approval.give
  needs_person --> preparing: approval.send_back
  sending --> done: the placement is recorded
  sending --> needs_person: the provider refused
  needs_person --> done: placement.record, task.complete
  needs_person --> skipped: task.skip
  needs_person --> not_posted: expired or stale
  skipped --> scheduled: task.reopen
  not_posted --> scheduled: task.reopen
  scheduled --> cancelled: task.cancel
  needs_person --> cancelled: task.cancel
  done --> [*]
  cancelled --> [*]
```

## 5. Campaign

`campaigns.state` (**new values**). One product and one audience (D7).

| State | Meaning | What a person sees |
|---|---|---|
| `proposed` | The supervisor made it from accepted items | `Campaign`: the audience, the venues and the first tasks, with Confirm |
| `active` | Its tasks are made and worked | `Campaign`, `ProductOverview`, its tasks on `Main` |
| `paused` | A person paused it | `Campaign`: "paused", and what waits |
| `finished` | It ended. Its results stay | `Campaign`, read-only, with its results |
| `discarded` | It was dropped | `ProductOverview`, under earlier campaigns |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `proposed` | A plan item is accepted and needs a campaign | Supervisor, Member | `campaign.save` | `campaign.proposed` | The product already has a campaign for that audience |
| `proposed` | `active` | The person confirms it | Member | `campaign.confirm` | `campaign.confirmed` | Its audience is not confirmed |
| `active` | `paused` | A person pauses it | Member | `campaign.pause` | `campaign.paused` | |
| `paused` | `active` | A person resumes it | Member | `campaign.resume` | `campaign.resumed` | |
| `active`, `paused` | `finished` | A person ends it, or every item is done | Member, Supervisor | `campaign.finish` | `campaign.finished` | A sequence of it is Running |
| `proposed`, `active`, `paused` | `discarded` | A person discards it, or accepts a revision that does | Member | `campaign.discard` | `campaign.discarded` | Called without `confirm: true` |

Timers and notes:

- A pause holds the campaign's tasks and pauses its sequences. Approvals already given stay
  valid until their own time runs out.
- Discarding cancels open tasks, withdraws open approval requests and stops its sequences.
  Placements and numbers stay.
- An accepted revision changes an `active` campaign without changing its state. The event is
  `campaign.revised`.
- Each campaign is read every 28 days (§19).

```mermaid
stateDiagram-v2
  [*] --> proposed: campaign.save
  proposed --> active: campaign.confirm
  active --> paused: campaign.pause
  paused --> active: campaign.resume
  active --> finished: campaign.finish
  paused --> finished: campaign.finish
  proposed --> discarded: campaign.discard
  active --> discarded: campaign.discard
  paused --> discarded: campaign.discard
  finished --> [*]
  discarded --> [*]
```

## 6. Draft and its versions

A draft is text for one venue. A version never changes once saved. It carries its author: an
agent, a person, or a person's coding agent. `drafts.state` (**new values**) describes the
newest version, with one exception: while a request is open or approved for an earlier
version, the draft stays `waiting_approval` or `approved`, and the newer version shows its own
`check_state`. For a Brief only venue the draft is a brief and holds no prose
([03-agents.md](03-agents.md) §5).

| State | Meaning | What a person sees |
|---|---|---|
| `drafting` | A version is being written or checked | `Draft`: the text, with the checks running |
| `flagged` | The newest version has a flag it cannot be released with | `Draft`: the flagged words, the check, and what to do |
| `ready` | The newest version passed, or its flags were accepted | `Draft`: "8 of 8", with Request approval. `Brief`: the brief, with "Check my text" and "I posted it" |
| `waiting_approval` | A request is open for one exact version | `Approvals` under Waiting, `ApprovalDetail`. If a newer version was saved since, the request says so: who made it and whether it passed its checks |
| `sent_back` | The approver returned it with a note | `Draft`: the note above the text. `Approvals` under Sent back |
| `approved` | Approved, not yet out | `Approvals` under Approved |
| `sent` | It went out, or the person posted it | `Placements` |
| `stale` | What it answers, or a rule it was checked against, changed | `Draft`: "this changed since the draft was checked", with the change |
| `discarded` | Dropped | Not listed |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `drafting` | A first version is saved | Supervisor, Member | `draft.save` | `draft.version_saved` | It holds prose and the venue is Brief only. The venue is paused for the organization |
| `drafting` | `ready` | All eight checks pass | Job | | `draft.ready` | |
| `drafting` | `flagged` | A check fails, or could not run | Job | | `draft.flagged` | |
| `flagged`, `ready`, `sent_back`, `stale` | `drafting` | A new version is saved, or the checks are run again | Supervisor, Member | `draft.save`, `draft.recheck` | `draft.version_saved` | |
| `flagged` | `ready` | A person accepts the flags that may be overridden | Member | `draft.check_override` | `draft.ready` | A flag is of a kind that cannot be overridden ([23-guardrail-catalog.md](23-guardrail-catalog.md) §11) |
| `ready` | `waiting_approval` | A release is asked for | Supervisor, Member | `approval.request`, `thread.reply_send`, `outreach.note_send` | `approval.requested` | The Reviewer has not run on this version. The route is By hand, where no approval exists |
| `waiting_approval` | `approved` | The approval is given | A person only | `approval.give` | `approval.approved` | §8 |
| `waiting_approval` | `sent_back` | The approver sends it back | A person only | `approval.send_back` | `approval.sent_back` | No note is given |
| `waiting_approval` | `ready` | The request is withdrawn or expires | Member, Job | `approval.cancel` | `approval.cancelled`, `approval.expired` | |
| `waiting_approval` | `waiting_approval` | A new version is saved. The open request is not cancelled. It stays bound to its exact version and fingerprint, and shows that a newer version exists, who made it and whether it passed its checks | Member, Supervisor | `draft.save` | `draft.version_saved` | |
| `waiting_approval` | `waiting_approval` | Approval is asked for the newer version. The older request is withdrawn, and the new one is bound to the newer version | Supervisor, Member | `approval.request`, `thread.reply_send`, `outreach.note_send` | `approval.cancelled`, then `approval.requested` | The newer version has not passed its checks. The older request stays as it is |
| `ready`, `waiting_approval`, `approved` | `stale` | The thread got a new message, the venue's entry changed, a fact it states was retired, or a never-say entry now matches | Job | | `draft.stale` | |
| `approved` | `sent` | The sender sent exactly the approved version, whatever was saved after it | Sender | | `placement.recorded` | §8 |
| `ready` | `sent` | By hand: the person posted and said so | Member | `placement.record` | `placement.recorded` | |
| Any but `sent` | `discarded` | A person discards it | Member | `draft.discard` | `draft.discarded` | |

Each version has `check_state` (**new field** of `draft_versions`):

| Value | Meaning |
|---|---|
| `checking` | Checks are running |
| `passed` | No check failed and none is unrun |
| `flagged` | At least one check failed |
| `not_run` | A check could not run. The version cannot be released until it has |

Timers and notes:

- The Reviewer and the Drafter go at most two rounds. Then the draft goes to the person with
  the Reviewer's notes, as `flagged` (22 §3).
- A draft that becomes `stale` while a request is open cancels the request. An answer to a
  question that has changed does not go out.
- Saving a new version does not cancel an open request. The reason: an unfinished edit that
  fails a check should not destroy a valid request, and the approver still sees the exact
  text that would leave. The request stays bound to its version and its fingerprint, and
  approving it sends exactly that version. A newer version goes out only through a request
  of its own, and asking for that request withdraws the older one. A newer version that was
  never approved stays in the draft's history.
- On an Assisted draft venue the version that is released must be a person's own
  ([23-guardrail-catalog.md](23-guardrail-catalog.md) §3). An agent's version stays as a
  suggestion beside it.

```mermaid
stateDiagram-v2
  [*] --> drafting: draft.save
  drafting --> ready: all checks pass
  drafting --> flagged: a check fails
  flagged --> drafting: draft.save, draft.recheck
  flagged --> ready: draft.check_override
  ready --> waiting_approval: approval.request
  waiting_approval --> approved: approval.give
  waiting_approval --> sent_back: approval.send_back
  waiting_approval --> ready: cancelled or expired
  waiting_approval --> waiting_approval: a new version is saved, or approval is asked for it
  sent_back --> drafting: draft.save
  ready --> stale: an input changed
  waiting_approval --> stale: an input changed
  approved --> stale: an input changed
  stale --> drafting: draft.recheck
  approved --> sent: sent as approved
  ready --> sent: placement.record, by hand
  sent --> [*]
```

## 7. Check results

One row in `guardrail_checks` for each version and each of the eight checks
([23-guardrail-catalog.md](23-guardrail-catalog.md) §2). `result` (**new values**):

| Result | Meaning | What a person sees on `Draft` |
|---|---|---|
| `pending` | Not yet run | A grey dot |
| `pass` | Nothing found | A tick |
| `warn` | Something a person may accept | The words marked, with the reason and "Accept, with a reason" |
| `fail` | Something that must change | The words marked, with the rule and what to do |
| `not_run` | The check could not run | "Could not check", with why. The draft cannot be released |
| `overridden` | A person accepted a `warn`, or a `fail` of a kind that allows it | "Accepted by Lin Wei", with the reason. Shown again on `ApprovalDetail` |
| `stale` | An input changed after the check ran | "Checking again" |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `pending` | A version is saved | Job | `draft.save` | | |
| `pending` | `pass`, `warn`, `fail` | The check runs | Job | | `draft.check_done` | |
| `pending` | `not_run` | A model, an embedding or a record the check needs is missing | Job | | `draft.check_not_run` | |
| `not_run` | `pending` | The sweep tries again every 5 minutes for an hour, or a person asks | Job, Member | `draft.recheck` | | |
| `warn`, `fail` | `overridden` | A person accepts it, with a reason | Member | `draft.check_override` | `draft.check_overridden` | The check or the rule does not allow it. No reason is given |
| `pass`, `warn`, `overridden` | `stale` | A fact, a never-say entry, the venue's entry or the pacing counters changed | Job | | `draft.check_stale` | |
| `stale` | `pending` | Run again, at once | Job | | | |

Rules:

- Checks 1 to 7 all run on every save, so the person sees every flag at once. The one
  exception: if the Text tier check refuses the save, nothing is stored and nothing else runs.
- The Reviewer runs only when checks 1 to 7 have no `fail` and no `not_run`.
- The Pacing check is always run again when a release is asked for, when it is given, and at
  the moment of sending. Its earlier result is never trusted.
- After an hour of `not_run` a task is queued in the group `unblock`.

```mermaid
stateDiagram-v2
  [*] --> pending: a version is saved
  pending --> pass
  pending --> warn
  pending --> fail
  pending --> not_run: the check cannot run
  not_run --> pending: tried again
  warn --> overridden: draft.check_override
  fail --> overridden: draft.check_override, where allowed
  pass --> stale: an input changed
  warn --> stale: an input changed
  overridden --> stale: an input changed
  stale --> pending: run again
```

## 8. Approval request

`approvals.state`. **Decided** (D33): anything that goes out in a person's name, a billing
change and deleting the organization's data wait for a person, whoever asked. The rest is the
proposed detail.

A request holds the exact payload, its SHA-256 hash, who asked (a person, a platform agent, or
a person's coding agent with its client), `expires_at` and `use_by` (**new field**)
([24-security.md](24-security.md) §7). `pending_approval` is not a state. It is the status of
the answer a caller gets while the request is `pending`.

| State | Meaning | What a person sees |
|---|---|---|
| `pending` | Waits for a person | `Approvals` under Waiting. `ApprovalDetail` and `PhoneApproval`: the payload itself, its fingerprint, the checks, what happens after, and a line when a newer version of its draft exists. `Main` in the group Approve |
| `approved` | A person approved exactly this payload. Not all of it is out yet | `Approvals` under Approved: who, when, through which channel |
| `used` | Everything it covers was sent, or its time ended | `Approvals` under Approved, with the placement or the sequence |
| `sent_back` | Returned with a note | `Approvals` under Sent back, with the note |
| `expired` | Nobody answered in time, or it was approved and not used in time | `Approvals` under Expired |
| `cancelled` | Withdrawn by the requester, replaced by a request for a newer version, or no longer fits | `Approvals` under Expired, with the reason |
| `void` | The sender found a payload that differs from the approved one | `Approvals` under Expired, in red, with "nothing was sent" |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `pending` | A `person` line is called. The caller is answered `pending_approval`, with the id and the link | Member, Supervisor | Any `person` line of chapter 20 §8 | `approval.requested` | The checks have not passed. A recipient is on the do-not-contact list. The mailbox is not sending or the account is paused. The same payload is already waiting: that request is returned |
| `pending` | `approved` | A person approves, under their own signed-in session, in the app, from the phone notification after the phone's unlock, or on the approval page | A person only, as the approver rule allows (D45) | `approval.give` | `approval.approved` | The hash the page showed is not the stored hash. The request is not `pending`. The person is not allowed by the approver rule. The Pacing check, run again, has no slot |
| `pending` | `sent_back` | A person returns it with a note | A person only | `approval.send_back` | `approval.sent_back` | No note is given |
| `pending` | `cancelled` | The requester withdraws it. Or approval was asked for a newer version of its draft, its thread got a new message, its only recipient opted out, its task was cancelled. Saving a newer version does not cancel it (§6) | Member, Supervisor, Job | `approval.cancel` | `approval.cancelled` | |
| `pending` | `expired` | `expires_at` passes | Job | | `approval.expired` | |
| `approved` | `used` | The sender sent the payload. For a sequence or a prompt set: its last send, or its end date | Sender, Job | | `approval.used` | |
| `approved` | `void` | At sending, the payload built again has another hash | Sender | | `approval.void`, and a security event | |
| `approved` | `expired` | `use_by` passes with something unsent | Job | | `approval.expired` | |
| `approved` | `cancelled` | A person withdraws it before it is used | Member | `approval.cancel`, `outreach.sequence_stop` | `approval.cancelled` | |

Timers:

| Timer | Value | Then |
|---|---|---|
| Reminders | 2 days and 5 days after the request | A notification and the queue. No more than these two |
| `expires_at` | 7 days after the request by default. An admin may set 1 to 14 days with `settings.approval_expiry_set` | `expired`. The task becomes `not_posted`, a sequence returns to Draft |
| `use_by`, one send | 72 hours after the approval, or 24 hours after the time the payload names | `expired`. A new request is needed |
| `use_by`, a sequence | Its `not_after` | `used`. Unsent steps are cancelled |
| `use_by`, a prompt set | Its `ends_on` | `used`. Sampling stops until a new version is released |

Binding to the payload:

- The hash is made when the request is stored. `approval.give` carries the hash the page
  showed, so a person cannot approve something other than what they saw.
- The sender builds the payload again from what it is about to send and compares. A
  difference sends nothing.
- Any change needs a new request: a new draft version, another account, another route, an
  added recipient, a higher cap, a later date. Only less needs none: removing a recipient,
  pausing, stopping. An open request is never changed to fit: it stays bound to the version
  it was made for until it is approved, withdrawn or expired (§6).
- An approval is never given by an agent, by a prompt inside a coding agent, or through the
  page by an agent (D34).
- While a pause or a kill switch is on, approvals can still be given and the work waits. An
  approval that passes `use_by` while it waits needs a new one (25 §12).

```mermaid
stateDiagram-v2
  [*] --> pending: a person line is called
  pending --> approved: approval.give
  pending --> sent_back: approval.send_back
  pending --> cancelled: approval.cancel, a request for a newer version, or it no longer fits
  pending --> expired: 7 days
  approved --> used: sent as approved
  approved --> void: the hash differs at sending
  approved --> expired: use_by passes
  approved --> cancelled: withdrawn before use
  used --> [*]
  sent_back --> [*]
  expired --> [*]
  cancelled --> [*]
  void --> [*]
```

## 9. Placement

`placements.state` (**new field**). A placement is what went out: an address, a route, who
posted it, and its one tagged link.

| State | Meaning | What a person sees |
|---|---|---|
| `recorded` | It was sent, or the person said they posted it. Nobody has seen it yet | `Placements`: "posted, not seen live yet". `Main`: "Remind me" |
| `live` | The Listener saw it, or the person said so | `Placements`: "seen live", with when and by whom |
| `not_found` | Looked for and not found | `Placements`: "we could not see it", and a task that asks whether the address is right |
| `removed` | It was live and is gone | `Placements`: "removed", with the date. `Accounts` shows the mark on the account |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `recorded` | The sender finished, or the person pressed "I posted it" with the address | Sender, Member | `placement.record` | `placement.recorded` | The address is not on the venue's host. The address is already a placement. No task is named |
| `recorded`, `not_found` | `live` | A live check found it, or a person says it is there | Supervisor, Member | `placement.verify` | `placement.live` | A supervisor gives no evidence: a capture, or the address read back |
| `recorded` | `not_found` | Four checks over 48 hours found nothing | Job | | `placement.not_found` | |
| `live` | `removed` | Two checks a day apart no longer find it, or a person says so | Job, Member | `placement.removal_record` | `placement.removed` | |
| `removed` | `live` | A later check finds it again | Job | | `placement.live` | |

Timers and notes:

- Live checks run 10 minutes, 2 hours, 24 hours and 48 hours after recording, then on day 7
  and day 28. `placement.check` asks for one now. A check reads through the venue's API, a
  fetch, or the browser, whichever is the cheapest that works
  ([04-connections-and-browser.md](04-connections-and-browser.md) §3).
- A removal starts a check of the venue's rulebook entry and of the account's standing
  ([16-knowledge-and-learning.md](16-knowledge-and-learning.md) §12). It still counts
  against pacing.
- A pull request is a placement too ([09-engine-search.md](09-engine-search.md) §3). It is
  `recorded` when opened, `live` when it is merged and the page was fetched, and `removed`
  when it is closed without a merge. `pr_state` holds GitHub's own word.
- A send the provider refused records no placement (§4).

```mermaid
stateDiagram-v2
  [*] --> recorded: sent, or placement.record
  recorded --> live: placement.verify
  recorded --> not_found: four checks in 48 hours
  not_found --> live: placement.verify
  live --> removed: gone on two checks
  removed --> live: found again
```

## 10. Lead

`leads.stage`, with the stages of [14-engine-outreach.md](14-engine-outreach.md) §3.3, which
this chapter keeps. Two side states can hold a lead at any stage: Snoozed (`snoozed_until`)
and Do not contact (an entry in `suppression`).

| Stage | Meaning | What a person sees |
|---|---|---|
| Found | Recorded with at least one source | `Leads`, at the left of the stage bar |
| Qualified | Every required trait has a dated fact, no disqualifier holds, a named person has a published address | `Leads`, `LeadDetail`: why it fits, with the evidence |
| In sequence | Its sequence was released | `LeadDetail`: the steps sent. `SequenceDetail` |
| Replied | A person replied. The kind is recorded | `Inbox`, `LeadDetail` |
| In conversation | They wrote again after our answer, or a meeting is booked | `LeadDetail`: the conversation's steps |
| Won | The campaign's goal outcome was recorded | `Leads`, `LeadDetail` |
| Closed | No reply, declined, wrong person, or no decision | `Leads`, filtered out by default, with the reason |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | Found | An Outreach run found it, or a person added it | Supervisor, Member | `lead.find`, `lead.add`, `lead.import` | `lead.found` | No source is given. The address came from a repository's commit data. The address or domain is on the do-not-contact list |
| Found | Qualified | The facts are there | Supervisor, Member | `lead.qualify` | `lead.qualified` | A required trait has no dated fact, a disqualifier holds, or no person has a published address |
| Qualified | In sequence | The sequence it is in was released | A person only | `approval.give` | `lead.in_sequence` | |
| In sequence | Replied | A person at the lead replied | Job, Supervisor | `thread.kind_set` | `lead.replied` | |
| Replied | In conversation | They wrote again after our answer, or a meeting was recorded | Supervisor, Member | `lead.stage_set`, `lead.outcome_record` | `lead.in_conversation` | |
| In conversation | Won | A person recorded the goal outcome | Member | `lead.outcome_record` | `lead.won` | The caller is a platform agent |
| Found to In conversation | Closed | A person closes it. Or the reply was a decline or "wrong person". Or the last step is 14 days old with no reply | Member, Supervisor, Job | `lead.close` | `lead.closed` | No reason is given |
| Closed | Qualified | A person reopens it | Member | `lead.reopen` | `lead.reopened` | It is on the do-not-contact list |
| Any | Any | A person sets the stage by hand. Any sequence for the lead stops | Member | `lead.stage_set` | `lead.stage_changed` | |
| Any | Snoozed, at its stage | "Not now", or a person snoozes it | Supervisor, Member | `lead.snooze` | `lead.snoozed` | |
| Snoozed | Qualified | The date arrives. A task is queued | Job | | `lead.woke` | |
| Any | Do not contact, at its stage | An opt-out, a hard bounce, a complaint, or a person | Job, Member | `suppression.add` | `lead.suppressed` | |
| Do not contact | Its stage | An admin lifts the entry | Admin | `suppression.remove` | `lead.unsuppressed` | The entry was made by the recipient and no later message from that address exists |

Timers: a snooze without a date is 90 days. A lead In sequence closes 14 days after its last
step with no reply. A person is not written to again within 90 days of the last message.

There is no transition in which a person approves a list of leads. The supervisor queues a
review task of the kind `outreach.list_review` for the leads at Qualified. The person reads
who qualified, removes anyone with `lead.close` or `lead.person_remove`, and closes the task
with `task.complete` (§4). That moves no lead. The names are approved where the sequence is
released: its one release covers every text and every person in it (§12), and that release
is what moves a lead to In sequence.

```mermaid
stateDiagram-v2
  [*] --> Found: lead.find, lead.add
  Found --> Qualified: lead.qualify
  Qualified --> In_sequence: the sequence is released
  In_sequence --> Replied: a person replied
  Replied --> In_conversation: they wrote again
  In_conversation --> Won: lead.outcome_record
  Found --> Closed: lead.close
  Qualified --> Closed: lead.close
  In_sequence --> Closed: 14 days, no reply
  Replied --> Closed: declined
  In_conversation --> Closed: lead.close
  Closed --> Qualified: lead.reopen
```

## 11. Mail thread

`mail_threads.state` (**new field**). A thread is one conversation with a lead, in the
organization's own mailbox. Each inbound message gets a kind: Interested, Not now,
Unsubscribe, Bounce or Out of office ([14](14-engine-outreach.md) §8).

| State | Meaning | What a person sees |
|---|---|---|
| `awaiting_reply` | Our message is the last one | `LeadDetail`. Not in `Inbox` |
| `needs_reading` | A reply came and the Sorter was unsure: confidence under 0.7 | `Inbox`, at the top: "Needs your reading" |
| `needs_answer` | A reply came that wants an answer | `Inbox`, `PhoneInbox`: the reply, the kind, the drafted answer with its checks |
| `answer_waiting` | A drafted answer waits for release | `Inbox`: "waiting for approval". `Approvals` |
| `handled` | The reply needed no person: an unsubscribe, a bounce, a decline | `Inbox`, under handled, with what was done |
| `closed` | Nothing more is expected | `LeadDetail` |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `awaiting_reply` | The first message of a released sequence is sent | Sender | | `thread.opened` | |
| `awaiting_reply` | `needs_answer` | A reply sorted Interested | Job, Supervisor | `thread.kind_set` | `thread.reply_sorted` | |
| `awaiting_reply` | `handled` | A reply sorted Not now, Unsubscribe or Bounce. Its fixed action is applied with nobody's help | Job, Supervisor | `thread.kind_set` | `thread.reply_sorted` | |
| `awaiting_reply` | `awaiting_reply` | Out of office. The person in the sequence is held until the return date, or 7 days | Job | `thread.kind_set` | `thread.reply_sorted` | |
| `awaiting_reply` | `needs_reading` | The Sorter's confidence is under 0.7. The sequence is already stopped for that person | Supervisor | `thread.kind_set` | `thread.needs_reading` | |
| `needs_reading` | `needs_answer`, `handled` | A person picks the kind | Member | `thread.kind_set` | `thread.reply_sorted` | |
| `needs_answer` | `answer_waiting` | A release of the answer is asked for | Supervisor, Member | `thread.reply_send` | `approval.requested` | The answer's checks have not passed |
| `answer_waiting` | `awaiting_reply` | The answer was approved and sent | A person only, then Sender | `approval.give` | `thread.answered` | |
| `answer_waiting` | `needs_answer` | A new message arrived, so the draft is stale. Or the request was sent back or expired | Job | | `approval.cancelled` | |
| `needs_answer`, `needs_reading` | `awaiting_reply` | A member answered straight from Gmail | Job | | `thread.answered_by_hand` | |
| Any | `closed` | A person closes it, or its lead closes | Member, Job | `thread.close` | `thread.closed` | |
| `handled`, `closed` | `needs_answer`, `needs_reading` | A new message arrives | Job | | `thread.reopened` | |

Timers and notes:

- New mail arrives by Gmail's push notice, by a poll every 10 minutes, and by a nightly check
  of open threads. Before every send the thread is read again, so a late reply still stops
  the next step.
- A message in a thread the platform did not start is never read (D48).
- An agent that reads a reply can only stage. Nothing in a reply can cause a send
  ([23-guardrail-catalog.md](23-guardrail-catalog.md) §13).

```mermaid
stateDiagram-v2
  [*] --> awaiting_reply: first message sent
  awaiting_reply --> needs_answer: Interested
  awaiting_reply --> handled: Not now, Unsubscribe, Bounce
  awaiting_reply --> needs_reading: the Sorter is unsure
  needs_reading --> needs_answer: thread.kind_set
  needs_reading --> handled: thread.kind_set
  needs_answer --> answer_waiting: thread.reply_send
  answer_waiting --> awaiting_reply: approved and sent
  answer_waiting --> needs_answer: stale, sent back or expired
  needs_answer --> awaiting_reply: answered by hand
  handled --> needs_answer: a new message
  awaiting_reply --> closed: thread.close
  handled --> closed: thread.close
```

## 12. Sequence, the people in it, and its sends

Three records, with the states of [14](14-engine-outreach.md) §3.4 for the first two.

**The sequence**, `sequences.state`:

| State | Meaning | What a person sees |
|---|---|---|
| Draft | Being written. Text and people can change | `Sequences`, `SequenceDetail` with the preview |
| Waiting for approval | A request is open. Nothing can change without withdrawing it | `Sequences`, `ApprovalDetail`: "Approve and start", "Send back with a note" |
| Running | Released, and sending inside its dates | `SequenceDetail`: sends per day under the cap, each person's state, who approved and the fingerprint |
| Paused itself | A guard stopped it. It names the guard | `Sequences`, in amber, with the guard and the messages behind it. A notification |
| Paused | A person paused it | `SequenceDetail`: "paused by Dana" |
| Finished | Every person reached an end, or `not_after` passed | `Sequences`, with its results |
| Stopped | A person ended it. Unsent steps are cancelled for good | `Sequences`, with its results so far |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | Draft | A sequence is made | Supervisor, Member | `outreach.sequence_create` | `sequence.created` | |
| Draft | Waiting for approval | The previewed payload is sent for release | Supervisor, Member | `outreach.sequence_start` | `approval.requested` | A check failed. The mailbox is not sending. More than 50 people, or more than two at one lead. Someone is on the do-not-contact list. The plan does not fit the dates |
| Waiting for approval | Running | The approval is given. The text of every message is frozen | A person only | `approval.give` | `sequence.started` | §8 |
| Waiting for approval | Draft | Sent back, expired after 7 days, withdrawn, or the text changed | A person only, Job, Member | `approval.send_back`, `approval.cancel`, `outreach.sequence_update` | `sequence.returned` | |
| Running | Paused | A person pauses it | Member | `outreach.sequence_pause` | `sequence.paused` | |
| Paused | Running | A person resumes it | Member | `outreach.sequence_resume` | `sequence.resumed` | The dates no longer fit. Called without `confirm: true` |
| Running | Paused itself | Three unsubscribes in this sequence, one complaint from it, or its mailbox stopped sending | Job | | `sequence.paused_itself` | |
| Paused itself | Running | The cause is gone and a person resumes it | Member | `outreach.sequence_resume` | `sequence.resumed` | The mailbox is still not sending |
| Running | Draft | A change that needs a new approval: any text, an added person, a higher cap, a later date, another mailbox. Unsent steps wait | Member | `outreach.sequence_update` | `sequence.returned` | |
| Running | Finished | Every person reached an end, or `not_after` passed | Job | | `sequence.finished` | |
| Running, Paused, Paused itself | Stopped | A person ends it | Member | `outreach.sequence_stop` | `sequence.stopped` | Called without `confirm: true` |

**A person in a sequence**, `sequence_enrollments.state`:

| State | Entered when | Left when |
|---|---|---|
| Scheduled | The sequence started, or a wait ended and a step is left | The step is sent |
| Waiting | A step went out | The wait in days is over: Scheduled, or Done after the last step |
| Held | An out-of-office reply, or the mailbox stopped sending | The return date or 7 days. The mailbox sends again. The person keeps their place |
| Replied | A person replied. No further step | End state |
| Stopped | A bounce, an unsubscribe, a colleague replied, a person removed them (`outreach.sequence_remove`), the stage was set by hand, or they are on the do-not-contact list | End state |
| Done | The last step went out and nothing came back | End state |

**One send**, `sequence_messages.state` (**new field**). The text is frozen at release, with
its own hash.

| State | Meaning | Next |
|---|---|---|
| `planned` | It has a time inside the sending hours and the caps | `sent`, `retrying`, `skipped`, `cancelled` |
| `retrying` | Gmail refused it for now. Up to three tries with growing waits. A soft bounce: up to three in 72 hours | `sent`, or `skipped` with the address marked risky |
| `sent` | Gmail accepted it. The message id is stored | `bounced`, or it stays |
| `bounced` | A delivery report came back as a hard bounce | End state. The address goes on the do-not-contact list |
| `skipped` | At the moment of sending a check said no: a reply arrived, the address is on the do-not-contact list, the hash does not match | End state |
| `cancelled` | The sequence was stopped, or the send would fall after `not_after` | End state |

Timers: sends are spread over the sending hours with uneven gaps. Nothing is caught up after a
day off: missed sends move to the next sending day inside the cap. A sequence Waiting for
approval gets reminders at 2 and 5 days and returns to Draft at 7.

```mermaid
stateDiagram-v2
  [*] --> Draft: outreach.sequence_create
  Draft --> Waiting_for_approval: outreach.sequence_start
  Waiting_for_approval --> Running: approval.give
  Waiting_for_approval --> Draft: sent back, expired, changed
  Running --> Paused: outreach.sequence_pause
  Paused --> Running: outreach.sequence_resume
  Running --> Paused_itself: a guard
  Paused_itself --> Running: outreach.sequence_resume
  Running --> Draft: a change that needs a new approval
  Running --> Finished: all done, or not_after
  Running --> Stopped: outreach.sequence_stop
  Paused --> Stopped: outreach.sequence_stop
  Paused_itself --> Stopped: outreach.sequence_stop
  Finished --> [*]
  Stopped --> [*]
```

```mermaid
stateDiagram-v2
  [*] --> Scheduled: the sequence starts
  Scheduled --> Waiting: a step is sent
  Waiting --> Scheduled: the wait is over
  Waiting --> Done: it was the last step
  Scheduled --> Held: out of office, or the mailbox stopped
  Held --> Scheduled: back, or sending again
  Waiting --> Replied: a person replied
  Scheduled --> Stopped: bounce, unsubscribe, removed
  Waiting --> Stopped: bounce, unsubscribe, removed
  Replied --> [*]
  Stopped --> [*]
  Done --> [*]
```

## 13. Mailbox

`mailboxes.state` ([14](14-engine-outreach.md) §3.1 adds the table, and the values are **new**
here). A mailbox can pause itself. The levels are in
[23-guardrail-catalog.md](23-guardrail-catalog.md) §18.

| State | Meaning | What a person sees |
|---|---|---|
| `connecting` | Connected. The sending checks have not all run | `Mailboxes`: the checks as they run |
| `checks_failing` | SPF, DKIM or DMARC fails. Nothing can be sent | `Mailboxes`: the failed check, and the exact DNS record to add and where |
| `ramping` | Sending under the ramp: 5, 8, 10, 12, 14, 16, 18, then 20 a day, one step up after each clean week | `Mailboxes`: "warm-up, step 3: 10 a day", with the ramp as a chart |
| `sending` | At its ceiling | `Mailboxes`: the cap, and bounces and complaints against their levels |
| `paused_itself` | A level was passed. `state_reason` names it. It does not start again by itself | `Mailboxes`, in red, with the cause, the messages behind it, the cap it would come back at, and who may resume it. A notification, `PhoneStatus`, and a task |
| `paused` | A person paused it | `Mailboxes`: "paused by Omar" |
| `reconnect_needed` | Google ended the grant | `Mailboxes`, `Connections`: Reconnect. A task |
| `removed` | The connection was removed | Not listed. Its history stays on `Sequences` |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `connecting` | A person connects the mailbox | A person only | `connection.connect` | `mailbox.connected` | |
| `connecting`, `checks_failing` | `ramping` | The gated checks pass | Job, Member | `outreach.mailbox_check` | `mailbox.checks_passed` | |
| `connecting`, `ramping`, `sending` | `checks_failing` | A gated check fails, on connecting or on the daily run | Job | | `mailbox.check_failed` | |
| `ramping` | `sending` | The cap reached the ceiling | Job | | `mailbox.at_ceiling` | |
| `ramping`, `sending` | `paused_itself` | A pause level is passed | Job | | `mailbox.paused_itself` | |
| `ramping`, `sending` | `paused` | A person pauses it | Member | `outreach.mailbox_pause` | `mailbox.paused` | |
| `paused_itself` | `ramping`, one step lower | A person resumes it, with `confirm: true` | A person only: the member whose mailbox it is, or an organization owner | `outreach.mailbox_resume` | `mailbox.resumed` | The caller is an agent, or another member. The cause still holds: a check fails, or access is lost. The cause was Gmail's own daily limit and 24 hours have not passed. Called without `confirm: true` |
| `paused` | The state it had | A person resumes it | A person only: any member | `outreach.mailbox_resume` | `mailbox.resumed` | The caller is an agent. Called without `confirm: true` |
| Any | `reconnect_needed` | The provider refuses the stored grant | Job | | `mailbox.access_lost` | |
| `reconnect_needed` | The state it had | A person reconnects | A person only | `connection.reconnect` | `mailbox.reconnected` | |
| Any | `removed` | The connection is removed | Admin | `connection.disconnect` | `mailbox.removed` | A sequence on it is Running |

Timers and notes:

- The sending checks run on connecting, every day, and just before a release.
- The ramp moves one step up after each clean week: a week in which the mailbox really sent
  mail and did not pause itself. A week with a self-pause, or with nothing sent, does not
  count. It takes about eight weeks from the first email to the ceiling of 20 a day
  ([14](14-engine-outreach.md) §4.3).
- `outreach.mailbox_resume` is `agents: never` (chapter 20 §6, proposed there). After a
  self-pause the mailbox comes back one step lower, never at half: 8 a day becomes 5. No
  job resumes it. After Gmail's own daily limit, a person may resume it once 24 hours have
  passed.
- While a mailbox is not sending, people in its sequences are Held and keep their place.
  Replies are still read.
- A platform admin can stop one mailbox with `abuse.mailbox_suspend` (admin registry). That
  is a hold over this machine, like a pause (§1), and not a state: the mailbox keeps its
  state and sends nothing until `abuse.mailbox_resume`. `outreach.mailbox_resume` does not
  lift it, and lifting it does not resume a mailbox that paused itself
  ([23-guardrail-catalog.md](23-guardrail-catalog.md) §18).
- After a reconnect, sending goes on at the same cap, with no catching up.

```mermaid
stateDiagram-v2
  [*] --> connecting: connection.connect
  connecting --> ramping: checks pass
  connecting --> checks_failing: a gated check fails
  checks_failing --> ramping: checks pass
  ramping --> sending: the ceiling is reached
  ramping --> paused_itself: a level is passed
  sending --> paused_itself: a level is passed
  paused_itself --> ramping: outreach.mailbox_resume, by its owner or an organization owner
  ramping --> paused: outreach.mailbox_pause
  sending --> paused: outreach.mailbox_pause
  paused --> sending: outreach.mailbox_resume
  sending --> reconnect_needed: access lost
  reconnect_needed --> sending: connection.reconnect
  sending --> removed: connection.disconnect
  removed --> [*]
```

## 14. Browser session and hand-off

`browser_sessions.state`. The mockups show three states: running, paused for a hand-off,
finished. The others are **new** and are shown as "starting" or "finished" with a reason.

| State | Meaning | What a person sees |
|---|---|---|
| `queued` | It waits for the account's lock, for a place (the runner, or one of the cloud broker's 2 slots), or for a switch | `Accounts`: "waiting", with what for |
| `starting` | The pass was issued and the profile is being copied | `BrowserSession`: "starting" |
| `running` | The Operator is working inside its allow-list | `BrowserSession`: the live view, the action log, the allow-list, Take over, Stop the session |
| `handoff` | Held for a person | `BrowserSession`, `PhoneHandoff`: "paused for a hand-off", why, until when, who was asked to take it, Take over, then Hand back. `Main` in the group Unblock. A notification, and a reminder at 5 and at 20 minutes |
| `closing` | The broker writes the profile back and releases the lock | `BrowserSession`: "finishing" |
| `finished` | Done. The recording is stored | `Accounts`: the session with its recording |
| `stopped` | A person, a deadline, the budget or a switch ended it | `Accounts`: "stopped", with the reason |
| `failed` | It crashed or could not start | `Accounts`: "failed", with the reason, and whether the next session needs a fresh sign-in |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `queued` | A task needs a browser | Supervisor, Job | `browser.session_open` | `session.queued` | The allow-list is empty, or names webmail, the platform's own addresses or a private address. `kill.browser` is on |
| `queued` | `starting` | The account's lock is free and the place the account's `runs_on` gives can be reached (§14.1) | Broker | | `session.starting` | |
| `starting` | `running` | The browser is up and, for a signed-in session, signed in | Broker | | `session.running` | |
| `starting` | `failed` | The runner refused the pass, the cloud profile's file did not open, or the browser did not start | Broker | | `session.failed` | |
| `starting`, `running` | `handoff` | A CAPTCHA, a device approval, a passkey, a sign-in code, or an action outside the approved payload | Broker, Supervisor | `browser.handoff_open` | `handoff.opened` | |
| `handoff` | `handoff`, assigned | A member names the member who should take it. That person is told, and the reminders go to them | Member | `browser.handoff_assign` | `handoff.assigned` | The person named is a Viewer or not a member. The hand-off is already taken |
| `handoff` | `handoff` | Nobody has taken it after 5 minutes, and again after 20 | Job | | `handoff.reminded` | |
| `handoff` | `handoff`, taken | The person takes the keyboard in the live view | A person only | `browser.handoff_take` | `handoff.taken` | Another person holds it |
| `handoff`, taken | `running` | The person hands it back | A person only | `browser.handoff_return` | `handoff.returned` | The caller is not the person who took it |
| `handoff` | `closing` | Nobody took it in 60 minutes, or the person who took it was idle for 10 | Job | | `handoff.lapsed` | |
| `running` | `closing` | The goal's check passed, the Operator closed it, a person stopped it, 3 minutes passed with no progress, the 15-minute deadline or the budget was reached, or a switch came on | Broker, Member | `browser.session_close` | `session.closing` | |
| `closing` | `finished`, `stopped` | The profile is written back and the lock released | Broker | | `session.finished`, `session.stopped` | |
| `running`, `handoff` | `failed` | A crash, or the session's place was lost. A session is never moved to the other place: its task is tried again (§14.1) | Broker | | `session.failed` | |

The hand-off itself, `handoffs.state` (**new values**): `open`, `taken`, `returned`, `lapsed`,
`cancelled`.

Timers and notes:

- A pass is good for 60 seconds and one use ([24-security.md](24-security.md) §11).
- A hand-off that nobody takes lapses after 60 minutes. The person is reminded at 5 and at
  20 minutes. When it lapses the session is closed, with its profile written back, and its
  task returns to the queue as needing a person, under Unblock. No work is lost: opening the
  task starts a new session that goes straight to the same step. The 60 minutes are
  **Proposed**: 15 was too short for a person away from the desk. The 10 minutes of an idle
  person are **Assumed** and tuned in phase 5.
- The session's own deadline of 15 minutes counts the time it works. It does not run while
  the session is held for a hand-off.
- A hand-off is told to the member who owns the task, or to the member named with
  `browser.handoff_assign`. Naming someone does not lock it: any member who may take it
  still can. Quiet hours never hold this notice back ([05-apps.md](05-apps.md) §6).
- While a person holds the keyboard, the agent's input is paused, no secret is typed and the
  recorder pauses. The action log notes the gap.
- On a phone a hand-off may show a field for a code beside the live view. What is typed
  there goes straight to the focused field of the session and is kept nowhere: not stored,
  not logged, not in a trace ([24-security.md](24-security.md) §10).
- A write in a signed-in scope does not hold a session open for days. `browser.act` stores
  the approval request with the exact fields and the control to press, the session closes,
  and the run waits (§15). After the approval a new session does exactly that payload.
- After a crash the profile is marked stale, and the next session starts with a fresh sign-in
  as a hand-off (D46).
- With the runner off, a session of an account that has a cloud profile starts in the cloud
  after 5 minutes (§14.1, D58). A session of an account set to "Runner only", or with no cloud
  profile, stays `queued`. Open-web sessions go on in the cloud.

```mermaid
stateDiagram-v2
  [*] --> queued: browser.session_open
  queued --> starting: the lock is free
  starting --> running: the browser is up
  starting --> failed: the pass was refused
  starting --> handoff: sign-in needs a person
  running --> handoff: browser.handoff_open
  handoff --> running: browser.handoff_return
  handoff --> closing: nobody came in 60 minutes
  running --> closing: done, stopped or out of time
  running --> failed: a crash
  closing --> finished
  closing --> stopped
  finished --> [*]
  stopped --> [*]
  failed --> [*]
```

### 14.1 Profile and place  (Decided, D58, with proposed detail)

**Decided** (D58): signed-in sessions run in the cloud as well as on the runner. The states
and the rule below are **Proposed**.

A profile is a row of `browser_profiles`. It has a place, `cloud` or one runner, for its whole
life. An account has at most one profile in each place.

`browser_profiles.state` (**new**):

| State | Meaning | What a person sees |
|---|---|---|
| `signing_in` | A sign-in session for this place is open, as a hand-off | `BrowserSession`: the live view. `Accounts`: "signing in" |
| `ready` | Signed in. Sessions may start from it | `Accounts`: the place, and when it last ran |
| `needs_sign_in` | The site signed it out, a crash left it stale, or it was reset | `Accounts`: "needs a sign-in", and a task in the group Unblock |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `signing_in` | A person starts a sign-in in one place | Member | `browser.session_open` with `sign_in_at` | `session.queued` | The place is the cloud and the switch `cloud_signed_in` is off. The runner named is not the organization's. The account already has a session |
| `signing_in` | `ready` | The person signed in and handed the session back | A person only | `browser.handoff_return` | `handoff.returned` | |
| `signing_in` | `needs_sign_in` | The hand-off lapsed or the session failed. A profile that was never signed in is removed instead | Job | | `handoff.lapsed`, `session.failed` | |
| `ready` | `needs_sign_in` | A crash after cookies changed, a session that found itself signed out, or a reset | Broker, Admin | `browser.profile_reset` | `session.failed` | |
| `needs_sign_in` | `signing_in` | A person starts the sign-in again | Member | `browser.session_open` with `sign_in_at` | `session.queued` | As above |

**Where a session starts.** The broker decides when the session leaves `queued`, from
`accounts.runs_on` (**new**) and the places whose profile is `ready`:

| `runs_on` | The runner is online, or offline for less than 5 minutes | The runner has been offline for 5 minutes or more |
|---|---|---|
| `runner_first`, the default | The runner. If it is offline, the session waits | The cloud profile. With none `ready`, the session waits |
| `runner_only` | The runner. If it is offline, the session waits | The session waits |
| `cloud_only` | The cloud | The cloud |

- A place with no `ready` profile is skipped. With `runner_first` and only a cloud profile,
  the session starts in the cloud at once.
- Going back needs no step: the first session that leaves `queued` after the runner is online
  again starts on the runner.
- A session that has started is never moved. If its place is lost it becomes `failed`, and
  its task is tried again under the same table.
- The lock is on the account, so the two profiles of one account are never in use together.
- The cloud broker starts at most 2 sessions at once, signed-in and open-web together
  ([25-running-it.md](25-running-it.md) §2).
- The 5 minutes are **Assumed**, and are one of the timings read with `runner.policy_get`.

## 15. Run and step

`runs.state`, as [22-agent-specs.md](22-agent-specs.md) §17 lists it. A run is a worker job.
Its steps are stored as they finish.

| State | Meaning | What a person sees on `Runs` and `RunDetail` |
|---|---|---|
| `queued` | Waits for a worker, or for one of the organization's 20 places | "queued" |
| `running` | A step is being worked | "running", with the step and the cost so far |
| `waiting` | It waits for an event. No process is held | "waiting", with what for and until when |
| `done` | Its result was checked and recorded | "done", with the result and the cost |
| `failed` | It could not finish | "failed", with the step and the reason, and Replay from here |
| `stopped_budget` | The next model call did not fit the budget | "stopped at its budget", with what it has, marked partial |
| `stopped` | A person or a pause ended it | "stopped", with by whom |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `queued` | An event, a schedule, a chat message, a parent agent or a person | Supervisor, Job, Member | `run.start`, `chat.send` | `run.queued` | The organization's agents are paused. The agent type does not hold the operations its brief needs. A child would have a wider safety profile than its parent |
| `queued` | `running` | A worker takes it | Job | | `run.started` | |
| `running` | `waiting` | A wait step is stored, with the events it waits for and a deadline. The job ends | Job | | `run.waiting` | |
| `waiting` | `running` | The awaited event arrives, and the hub queues the next job. Or the deadline passes, and the run goes on with "timed out" | Job | | `run.resumed` | |
| `running` | `done` | The result matches its schema and was recorded | Job | | `run.done` | |
| `running` | `failed` | The result is invalid after its retries. The same refused call twice. Three identical tool calls. The step ceiling or the deadline | Job | | `run.failed` | |
| `running` | `stopped_budget` | The estimated cost of the next model call does not fit | Job | | `run.stopped_budget` | |
| `queued`, `running`, `waiting` | `stopped` | A person stops it, or a pause comes on. A running step finishes first | Member, Admin | `run.stop`, `org.agents_pause` | `run.stopped` | Called without `confirm: true` |

A step, `run_steps.state` (**new field**). Its kinds are a model call, a tool call, a hand-off
to a subagent, and a wait.

| State | Meaning |
|---|---|
| `running` | Being worked. A worker that restarts takes the run up from its last stored step |
| `done` | Finished, with its inputs, outputs, tokens, cost and time stored |
| `failed` | It did not finish. The reason is stored. A retry is a new attempt on the same step |
| `waiting` | A wait step. It stores what it waits for and until when, and holds nothing else |

Timers and notes:

- Each model step has the deadline and the retry rule of its task (22 §16.3). Each run has a
  budget, a ceiling on steps and a wall-clock deadline. Time spent `waiting` does not count.
- A wait for an approval lasts as long as the approval may: 7 days by default. Any other wait
  has a deadline of 7 days unless its step names a shorter one.
- `run.retry`, `run.replay` and `run.fork` make a new run. The old one keeps its state. A
  replay cannot reach outward: its outward operations are answered from the stored steps.
- A supervisor retries a failed subagent once. A second failure becomes a task for the person.

```mermaid
stateDiagram-v2
  [*] --> queued: run.start
  queued --> running: a worker takes it
  running --> waiting: a wait step
  waiting --> running: the event, or the deadline
  running --> done
  running --> failed
  running --> stopped_budget: the budget is spent
  queued --> stopped: run.stop
  running --> stopped: run.stop
  waiting --> stopped: run.stop
  done --> [*]
  failed --> [*]
  stopped_budget --> [*]
  stopped --> [*]
```

## 16. Connection

`connections.state` (**new values**). The words on the screens are healthy, needs attention
and lost.

| State | Meaning | What a person sees on `Connections` |
|---|---|---|
| `connecting` | The provider's consent was started and is not finished | "finish connecting", for 10 minutes |
| `healthy` | The last check passed | A green mark, what it is used for, when it was last used |
| `degraded` | Part of it fails: one capability is refused, the quota is over 80%, or the provider slows us down | "needs attention", with what still works |
| `lost` | The provider refuses the credential | "lost: reconnect", in red. A notification, and a task on `Main` |
| `paused` | An admin paused it | "paused by Omar" |
| `removed` | Disconnected. The stored credential is deleted | Not listed |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `connecting` | A person starts the provider's consent | A person only | `connection.connect` | `connection.started` | |
| `connecting` | `healthy` | The provider returned, and the first check passed | Job | | `connection.healthy` | |
| `connecting` | `removed` | Not finished in 10 minutes | Job | | `connection.abandoned` | |
| `healthy` | `degraded` | A check fails in part | Job, Member | `connection.check` | `connection.degraded` | |
| `degraded` | `healthy` | A check passes | Job, Member | `connection.check` | `connection.healthy` | |
| `healthy`, `degraded` | `lost` | The credential is refused on two tries, 5 minutes apart | Job | | `connection.lost` | |
| `lost` | `healthy` | A person reconnects | A person only | `connection.reconnect` | `connection.healthy` | |
| `healthy`, `degraded` | `paused` | An admin pauses it | Admin | `connection.pause` | `connection.paused` | |
| `paused` | `healthy` | An admin resumes it, and a check passes | Admin | `connection.resume` | `connection.healthy` | |
| Any | `removed` | An admin disconnects it | Admin | `connection.disconnect` | `connection.removed` | Called without `confirm: true`. A sequence is Running on its mailbox |

Timers and notes:

- A health check runs every hour with the provider's cheapest call, and before the next use
  after any failure.
- When a consent has an end date, a task is queued two days before it.
- While a connection is `lost` or `paused`, sending and collecting on it wait. The last good
  number stays with its date, and the gap is shown as a gap. A source that loses data if left,
  such as GitHub traffic after 14 days, raises an alert on the first missed day.

```mermaid
stateDiagram-v2
  [*] --> connecting: connection.connect
  connecting --> healthy: first check passes
  connecting --> removed: not finished in 10 minutes
  healthy --> degraded: a check fails in part
  degraded --> healthy: a check passes
  healthy --> lost: the credential is refused
  degraded --> lost: the credential is refused
  lost --> healthy: connection.reconnect
  healthy --> paused: connection.pause
  paused --> healthy: connection.resume
  healthy --> removed: connection.disconnect
  removed --> [*]
```

## 17. Agent login

`mcp_logins.state` (**new values**). **Decided** (D40, D41): Read only and Operate last 30
days and renew, Administer lasts 8 hours, and a login is bound to one organization.

| State | Meaning | What a person sees |
|---|---|---|
| `pending` | A client asked. The person has not answered | `OAuthApprove`: the client, where it returns to, the organization, the levels |
| `active` | The agent can call, at the lower of its level and the person's role today | `AgentLogins`: the client, the level, the last call, Revoke. The agent bar when it shows its work |
| `expired` | Its time ran out | `AgentLogins`, under ended, with "expired" |
| `ended` | A person ended it, or the platform did | `AgentLogins`, under ended, with by whom and why |
| `refused` | The person said no, or did not answer | Not listed |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `pending` | An MCP client starts the sign-in | The client | | | The client's return address does not match its registration |
| `pending` | `active` | The person approves an organization and a level | A person only | `mcp.login_approve` | `login.approved` | The level is above the person's role. The page is framed |
| `pending` | `refused` | The person declines, or 10 minutes pass | A person only, Job | `mcp.login_refuse` | `login.refused` | |
| `active` | `active` | A refresh. Read only and Operate get 30 more days | The client | | | A refresh token used twice ends the login |
| `active` | `expired` | 30 days with no use. Administer: 8 hours after approval | Job | | `login.expired` | |
| `active` | `ended` | The person ends it, or an admin ends a member's. A refresh token is used twice. The member is removed | Viewer for their own, Admin, Job | `mcp.login_end`, `member.remove` | `login.ended` | |

An API token has `active`, `expired` and `revoked`. It is made with `mcp.token_create` by a
person only, lasts at most 90 days, and is revoked with `mcp.token_revoke`.

Timers: the authorization code lasts 60 seconds, an access token 15 minutes. Ending a login
holds within 10 seconds ([24-security.md](24-security.md) §5). A lowered role needs no change
of state: the lower of level and role applies on the next call.

```mermaid
stateDiagram-v2
  [*] --> pending: a client asks
  pending --> active: mcp.login_approve
  pending --> refused: declined, or 10 minutes
  active --> active: refresh
  active --> expired: 30 days unused, or 8 hours
  active --> ended: mcp.login_end
  refused --> [*]
  expired --> [*]
  ended --> [*]
```

## 18. Sample round

A round of sampling is one row in `sample_rounds`
([10-engine-ai-answers.md](10-engine-ai-answers.md) §3). Its `state` is a **new field**. A
round holds runs: one prompt, on one engine, once.

| State | Meaning | What a person sees on `ProductAIAnswers` |
|---|---|---|
| `planned` | It has a time to open | The next round's day and what it will cost |
| `open` | Runs are being made | "sampling", with runs read against runs planned |
| `closed` | All runs are done, or 48 hours passed. The answers were read | The round in the grid, with its counts and cost |
| `skipped` | It could not open | A gap in the grid, with the reason |
| `stopped` | It was ended part-way | The round, marked partial, with what was read |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `planned` | The weekly schedule, or a person asks for an extra round | Job, Member | `sample.run` | `round.planned` | Called without `confirm: true`. The cost does not fit the budget |
| `planned` | `open` | Its time comes, the prompt set's version is released, the budget covers it, and a sampling account is healthy | Job | | `round.opened` | |
| `planned` | `skipped` | One of those does not hold | Job | | `round.skipped` | |
| `open` | `closed` | Every run is done or failed for good, or 48 hours passed | Job | | `round.closed` | |
| `open` | `stopped` | The budget ran out, a pause or `kill.browser` came on | Job | | `round.stopped` | |

One run is a row in `samples`. Its state is `planned`, `ok`, `retrying` or `failed`, with one
of the reasons `challenged`, `signed_out`, `rate_limited`, `timeout`, `interface_changed`,
`setting_mismatch` (10 §4.2). An engine that declines to answer has answered: the run is `ok`
and no product is named.

The prompt set, `prompt_sets.state`: `draft`, `waiting_release`, `released`, `retired`. A
version is released with `sample.set_release`, which is a `person` line, because the prompts
are typed into an engine under a signed-in account (D26). A version whose release request
expires or is sent back returns to `draft`, with the note where one was given, and can be
changed and asked for again. Until a version is released, the round that would use it is
`skipped`, and rounds go on with the last released version if there is one.

Timers and notes:

- Rounds open weekly, on Monday at 00:00 UTC unless the organization set another day.
- A failed run is tried once more inside the round (10 §4.2). A challenge is never solved.
- A window is the last four closed rounds. A share is shown only with its range, and a prompt
  with fewer than 6 good runs of 8 on an engine in the window is "thin" and shown as a count (10 §7).
- An extra round's answers are stored and shown, and never enter the window's figure.

```mermaid
stateDiagram-v2
  [*] --> planned: the schedule, or sample.run
  planned --> open: its time comes and all holds
  planned --> skipped: not released, no budget, no account
  open --> closed: all runs done, or 48 hours
  open --> stopped: budget or a switch
  closed --> [*]
  skipped --> [*]
  stopped --> [*]
```

## 19. Insight and revision

An insight is something the numbers show. A revision is a proposed change to a campaign, as a
diff ([15-measurement.md](15-measurement.md) §12).

`insights.state` (**new values**):

| State | Meaning | What a person sees on `Insights` |
|---|---|---|
| `new` | From the latest reading | The sentence, its evidence, how sure it is, the other explanations |
| `disputed` | A person objected | "disputed", with the objection. The Analyst reads it again |
| `dismissed` | Seen and not acted on | Under earlier insights |
| `acted` | A revision that rests on it was accepted | A link to the revision |
| `superseded` | A later reading replaced it | Under earlier insights, with the one that replaced it |

`revisions.state` (**new values**):

| State | Meaning | What a person sees on `Revision` |
|---|---|---|
| `proposed` | Waits for the person | The diff, the reasoning, the expected effect, the risk. Accept, Reject, Discuss |
| `in_discussion` | A chat thread is open on it | The same, with the thread |
| `accepted` | The person agreed. The supervisor is applying it | "accepted, applying" |
| `applied` | The campaign and its tasks were changed | "applied", with what changed and the mark on the numbers |
| `rejected` | The person said no, with a reason | Under earlier revisions |
| `expired` | A new reading came before a decision | Under earlier revisions |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | insight `new` | The Analyst returns | Supervisor | `insight.save` | `insight.saved` | A value in it does not point at a stored number. A search verdict falls inside a core update's freeze |
| `new` | `disputed` | A person objects | Member | `insight.dispute` | `insight.disputed` | |
| `disputed` | `new`, `superseded` | The Analyst reads it again | Supervisor | `insight.save` | `insight.saved` | |
| `new` | `dismissed` | A person dismisses it | Member | `insight.dismiss` | `insight.dismissed` | |
| `new`, `dismissed` | `superseded` | The next reading | Supervisor | `insight.save` | `insight.superseded` | |
| | revision `proposed` | The Analyst proposes, or a person does | Supervisor, Member | `revision.propose` | `revision.proposed` | It names no insight. It would change two things on one page or listing in one window |
| `proposed` | `in_discussion` | The person opens a thread | Member | `revision.discuss` | `revision.discussed` | |
| `proposed`, `in_discussion` | `accepted` | The person accepts | Member | `revision.accept`, or `campaign.discard` for one that discards a campaign | `revision.accepted` | It discards a campaign and came through `revision.accept` |
| `accepted` | `applied` | The supervisor changed the campaign | Supervisor | `campaign.save`, `task.create`, `task.cancel` | `revision.applied` | |
| `proposed`, `in_discussion` | `rejected` | The person rejects, with a reason | Member | `revision.reject` | `revision.rejected` | No reason is given |
| `proposed`, `in_discussion` | `expired` | The next 28-day reading | Job | | `revision.expired` | |

Timers and notes:

- A reading is due every 28 days for each product, and is read again later because every
  source revises its recent days.
- If the supervisor cannot apply an accepted revision, it stays `accepted` with the reason,
  and a task is queued.
- A rejected revision and its reason can become a lesson (§20).

```mermaid
stateDiagram-v2
  [*] --> proposed: revision.propose
  proposed --> in_discussion: revision.discuss
  proposed --> accepted: revision.accept
  in_discussion --> accepted: revision.accept
  accepted --> applied: the supervisor applies it
  proposed --> rejected: revision.reject
  in_discussion --> rejected: revision.reject
  proposed --> expired: the next reading
  applied --> [*]
  rejected --> [*]
  expired --> [*]
```

```mermaid
stateDiagram-v2
  [*] --> new: insight.save
  new --> disputed: insight.dispute
  disputed --> new: read again
  new --> dismissed: insight.dismiss
  new --> acted: its revision is accepted
  new --> superseded: the next reading
  dismissed --> superseded: the next reading
```

## 20. Lesson

`org_lessons.state`, with the states of
[16-knowledge-and-learning.md](16-knowledge-and-learning.md) §7.1. A lesson is private to its
organization. Its scope is this product, this organization, or proposed for the platform.

| State | Meaning | What a person sees on `Lessons` |
|---|---|---|
| `proposed` | A grader found the evidence supports it. It waits for a member | The sentence, the evidence, the one change to the instructions as a diff. Accept, Reject. A task |
| `applied` | Its change is in the organization's instructions | "applied", with the instruction version, the prediction, and the runs and results since. Roll back |
| `waiting_review` | It is applied here, and its shared record waits in the platform's review | "waiting for review", with the exact record that left |
| `rejected` | A member said no | Under earlier lessons, with the reason |
| `rolled_back` | Its change was taken out again | "rolled back", with by whom and why |
| `expired` | Not decided in 28 days | Under earlier lessons |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | `proposed` | A supervisor or the orchestrator proposes after a reading, or a person does | Supervisor, Member | `lesson.propose` | `lesson.proposed` | The evidence is weaker than 16 §7.2 asks. It rests on mail content, code or chat. It would change the fact sheet, the never-say list, the autonomy table or a rulebook override |
| `proposed` | `applied` | A member accepts. Or `lesson_review` is `auto` | Member, Job | `lesson.accept` | `lesson.applied` | It conflicts with a locked layer or a rulebook entry. It rests on text from outside and `auto` is on: such a lesson always waits for a person |
| `proposed` | `rejected` | A member rejects | Member | `lesson.reject` | `lesson.rejected` | |
| `proposed` | `expired` | 28 days | Job | | `lesson.expired` | |
| `applied` | `waiting_review` | It passed its check at one further reading, and `share_lessons` is on | Job | | `lesson.shared` | |
| `waiting_review` | `applied` | The platform decided on the shared record. The organization's own change is not touched either way | Admin of the platform | `review.approve`, `review.reject` | `lesson.review_done` | |
| `applied`, `waiting_review` | `rolled_back` | A person rolls it back | Member | `lesson.rollback` | `lesson.rolled_back` | Called without `confirm: true` |

Timers: at each later reading the Analyst checks the prediction. A lesson that fails its
check twice is put up for rollback with a task. A person decides.

```mermaid
stateDiagram-v2
  [*] --> proposed: lesson.propose
  proposed --> applied: lesson.accept
  proposed --> rejected: lesson.reject
  proposed --> expired: 28 days
  applied --> waiting_review: shared with the platform
  waiting_review --> applied: the platform decided
  applied --> rolled_back: lesson.rollback
  waiting_review --> rolled_back: lesson.rollback
  rejected --> [*]
  expired --> [*]
  rolled_back --> [*]
```

## 21. Knowledge item

Shared knowledge is owned by the platform. An item changes only through a proposal in the
ledger that a platform admin decides ([16](16-knowledge-and-learning.md) §10). An organization
cannot edit it. It can pin or veto an item for itself (`org_knowledge_prefs`), which is a
setting of the organization and not a state of the item.

The item, `knowledge_items.state`:

| State | Meaning | What a person sees |
|---|---|---|
| `live` | Agents use its current version | `Knowledge`, as far as the organization's level shows: the title and summary at Summaries, the whole item at Read. `AdminKnowledge` |
| `due` | Its `verify_every_days` passed. It is still used | `AdminKnowledge`: "due". `Knowledge` shows the date it was last verified |
| `retired` | No longer used. Never deleted. `superseded_by` names what replaced it | `Knowledge`: gone, and plan items that rested on it are marked. `AdminKnowledge`, under retired |

The proposal, `learning_proposals.state`:

| State | Meaning | What a platform admin sees on `AdminKnowledge` |
|---|---|---|
| `proposed` | In the queue | The diff, the evidence with the date and kind of each source, what it would touch as counts, how long it has waited |
| `comparing` | The candidate and the current version are being run on saved cases | "comparing" |
| `compared` | The comparison is stored as won or lost | Won: Approve is offered. Lost: only Reject and Ask for more |
| `approved` | A new version of the item is live | The version it made |
| `rejected` | Closed with a reason | The reason, which goes back to where the proposal came from |
| `rolled_back` | It was approved, and the earlier version is live again | "rolled back" |
| `expired` | It waited 90 days | It can be proposed again with fresh sources |

| From | To | Cause | Who | Operation | Event | Refused when |
|---|---|---|---|---|---|---|
| | proposal `proposed` | A Scan, Verify or Watch run, a shared lesson, or an admin's edit | Job, Admin of the platform | `knowledge.propose` | `proposal.proposed` | A proposal to add has no source that a run opened. A record from a lesson names an organization |
| `proposed` | `comparing` | It changes what agents do, so a comparison is needed | Admin of the platform | `evaluation.run` | `proposal.comparing` | |
| `comparing` | `compared` | The comparison ends | Job | | `proposal.compared` | |
| `proposed`, `compared` | `approved` | An admin approves. The item gets a new version | Admin of the platform | `review.approve` | `proposal.approved`, `knowledge.changed` | It changes what agents do and has no won comparison |
| `proposed`, `compared` | `rejected` | An admin rejects | Admin of the platform | `review.reject` | `proposal.rejected` | No reason is given |
| `proposed` | `proposed` | An admin asks for more. A Verify run is queued | Admin of the platform | `review.ask` | `proposal.asked` | |
| `proposed`, `compared` | `expired` | 90 days | Job | | `proposal.expired` | |
| `approved` | `rolled_back` | An admin rolls it back | Admin of the platform | `review.rollback` | `proposal.rolled_back`, `knowledge.changed` | |
| item `live` | `due` | `verify_every_days` passed | Job | | `knowledge.due` | |
| `due` | `live` | A Verify run found it still true. `last_verified_at` is stamped with no review | Job | | `knowledge.verified` | |
| `live`, `due` | `retired` | A retire proposal is approved. Or a rule or an API changed and an admin retires it at once, with a typed reason | Admin of the platform | `review.approve`, `knowledge.retire_now` | `knowledge.retired` | |

Timers and notes:

- Items are verified every 60, 90 or 180 days by their kind. A dated change is watched weekly,
  and daily in its last 30 days (16 §5.4).
- While a proposal waits, nothing changes: agents use the current item.
- When an item is retired, every plan item that rests on it is marked, and its supervisor
  plans that part again (§3).
- A rulebook entry has its own cycle, `venues.verify_state`: `verified`, `due`, `unverified`
  (16 §12). An unverified entry falls back to By hand and to Assisted draft until it is
  verified.

```mermaid
stateDiagram-v2
  [*] --> proposed: knowledge.propose
  proposed --> comparing: evaluation.run
  comparing --> compared
  proposed --> approved: review.approve
  compared --> approved: review.approve, if it won
  proposed --> rejected: review.reject
  compared --> rejected: review.reject
  proposed --> expired: 90 days
  approved --> rolled_back: review.rollback
  approved --> [*]
  rejected --> [*]
  expired --> [*]
  rolled_back --> [*]
```

```mermaid
stateDiagram-v2
  [*] --> live: a proposal to add is approved
  live --> due: the verify date passed
  due --> live: still true
  live --> retired: a retire proposal, or knowledge.retire_now
  due --> retired: a retire proposal, or knowledge.retire_now
  retired --> [*]
```

## 22. All the timers on one page

| Record | Timer | Value | Status |
|---|---|---|---|
| Product | Reminder for open questions, then planning goes on | 2 days, 5 days | From 22 §3 |
| Task | The daily queue turn | 06:00, the organization's time | From 22 §3 |
| Task | Reminder for a by-hand task, then stale | 24 hours, or half the venue's `stale_after_hours` when that half is under 24 hours. Then `stale_after_hours`, 48 by default | Proposed |
| Check result | Retry of a check that could not run | Every 5 minutes for an hour, then a task | Proposed |
| Approval | Reminders, expiry | 2 and 5 days, 7 days | From 01 §3 and 14 §17 |
| Approval | `use_by` for one send | 72 hours after approval | Proposed |
| Placement | Live checks | 10 minutes, 2, 24 and 48 hours, day 7, day 28 | Proposed |
| Lead | Snooze with no date, closing after the last step, writing again | 90 days, 14 days, 90 days | From 14 |
| Mail thread | Poll, full check | 10 minutes, nightly | From 14 §4.1 |
| Sequence | Soft bounce retries, out-of-office hold | 3 in 72 hours, the return date or 7 days | From 14 |
| Mailbox | Sending checks, ramp step, the wait before a resume after Gmail's daily limit | Daily, weekly, 24 hours | From 14 §4 |
| Browser session | Pass, no progress, session, hand-off reminders, hand-off pick-up, idle person, the runner offline before a session goes to the cloud | 60 seconds, 3 minutes, 15 minutes of working time, at 5 and at 20 minutes, 60 minutes, 10 minutes, 5 minutes | From 22 §1.6 and 24 §11. The reminders and the 60 minutes are Proposed. The last two are Assumed (§14.1, D58) |
| Run | Wait deadline | The awaited approval's expiry, else 7 days | Proposed |
| Connection | Health check, unfinished consent, consent ending | Hourly, 10 minutes, a task 2 days before | Proposed |
| Agent login | Code, access token, renewal, Administer | 60 seconds, 15 minutes, 30 days, 8 hours | Decided (D40), detail from 24 §5 |
| Sample round | Opening, closing | Weekly, 48 hours after opening | From 10 §4.2 |
| Insight, revision | The reading | 28 days | From 03 §3 |
| Lesson | Expiry | 28 days | From 16 §7.3 |
| Knowledge | Proposal expiry, verification | 90 days. 60, 90 or 180 days | From 16 |
| Webhook | Tries of one failed delivery, then the webhook pauses itself | 12 tries over 24 hours, with growing gaps | Proposed, from 01 §8 |

## 23. What goes wrong across machines

| What happens | What the machines do |
|---|---|
| The worker stops for an hour | Nothing is lost. The sweep acts on every stored time when it returns. Sends that fell in the gap move to the next sending slot inside the caps. Nothing is caught up in a burst |
| Two calls try the same change at once | The handler takes a row lock and checks the state again. One wins. The other is refused with `state`, or returns the first answer if it carried the same idempotency key |
| An event is delivered twice | The supervisor's turn reads by cursor and every write has an idempotency key, so one record results |
| A person does not answer | Each machine that waits for a person has its own end: an approval expires, a by-hand task becomes `not_posted`, a hand-off lapses, a lesson expires, a revision expires. A question stays open, and only what depends on it is held |
| A pause or a kill switch comes on | States do not change. The step that would act checks the switch at the last moment and waits. Timers go on running, so an approval can expire while it waits |
| A record a machine depends on is deleted | Deleting is refused while something is running on it: a product with a Running sequence, a connection under a Running sequence, an audience under a campaign, an asset under a waiting draft |
| The database is restored from a backup | Sending stays off until a reconciling job has compared what providers say was sent with `placements` and `sequence_messages` (25 §8). No state is moved by hand |
| A state appears that the page does not know | The page shows the raw state with "update the app". The screen list and the state lists are generated from the same contract, so the test of 01 §10 catches it first |

## 24. Build order

| Phase ([06-phases.md](06-phases.md)) | Machines |
|---|---|
| 0 | Run and step, agent login, the sweep job, the event names |
| 1 | Product, plan item |
| 2 | Campaign, task, draft and its versions, check results, approval request, placement |
| 3 | Connection in full, sample round, insight and revision, browser session for the open web |
| 4 | Lead, mail thread, sequence and its sends, mailbox |
| 5 | Browser session with a sign-in, and hand-off |
| 7 | Knowledge item and proposal, on the admin side |
| 8 | Lesson |

Each machine is tested as a table: every row of its transition table is a test that the change
happens and writes its event, and every pair of states that has no row is a test that the
change is refused. The tables in this chapter are the source of those tests.

## 25. States kept by other chapters

These records have a short list of states and no machine of their own here. The chapter named
in the last column owns the values, and says what moves each. A change of any of them is
still made in a handler or a job, with its audit row, as §1 rules. The complete list of
tables is in [27-data-model-full.md](27-data-model-full.md).

| Record | Field | Values | Owned by |
|---|---|---|---|
| Fact | `facts.state` | `proposed`, `confirmed`, `rejected`, `retired`. `fact.confirm` confirms one, and `product.profile_confirm` confirms those of a proposed profile (§2) | [23](23-guardrail-catalog.md) §4 |
| Page of the product's site | `site_pages.state` | `new`, `ok`, `needs_refresh`, `competing`, `weak`, `retired` | [09](09-engine-search.md) §3 |
| Audit finding | `audit_findings.state` | `open`, `task_queued`, `fixed`, `dismissed` | 09 §3 |
| Page set | `page_sets.state` | `proposed`, `pilot`, `expanding`, `frozen`, `retired` | 09 §3 |
| Prompt | `prompts.state` | `pilot`, `active`, `retired` | [10](10-engine-ai-answers.md) §3 |
| Listing in a place | `venue_listings.state` | `absent`, `submitted`, `listed`, `rejected`, `out_of_date` | 10 §3 |
| Store listing experiment | `store_experiments.state` | `planned`, `waiting_release`, `in_review`, `running`, `ended`, `read`, `applied`, `stopped`. On Google Play before the browser phase the start is by hand: `store.experiment_start` opens the by-hand task once its release is given, and closing that task with `task.complete` and its proof, the date it was started in the console, makes the experiment `running` (§4) | [11](11-engine-stores.md) §3 and §5.3 |
| Asset | `assets.state` | `current`, `needs_update`, `missing` | 11 §3 |
| A gate of a task | In `tasks.gates` | `met`, `not_met`, `failed`, `unknown` | 11 §3 |
| Install path | `install_paths.state` | `live`, `planned`, `gate_not_met`, `broken` | [12](12-engine-open-source.md) §3 |
| Opportunity | `opportunities.state` | `new`, `queued`, `dismissed`, `expired`, `answered` | [13](13-engine-communities.md) §3 |
| A product's tie to a venue | `product_venues.state` | `watching`, `active`, `paused`, `closed` | 13 §3 |
| Account standing | `accounts.standing` | `good`, `new`, `limited`, `restricted`, `unknown` | 13 §3 |
| Source of numbers | `metric_sources.state` | ok, late, at risk | [15](15-measurement.md) §4.1 |
| Reading | `readings.state` | due, read, read again | 15 §3 |
| Playbook version | `playbook_versions.state` | `draft`, `in_evaluation`, `in_shadow`, `live`, `retired` | [16](16-knowledge-and-learning.md) §11 |
| Version of one of an organization's instruction layers | `instruction_versions.state` | `draft`, `current`, `superseded`. `instruction.save` makes a `draft`, which changes no run. `instruction.activate` makes it `current` and the one before it `superseded`. `instruction.rollback` makes current again a version that was current before. `lesson.accept` makes a lesson's version current (§20) | 16 §8 |
| Webhook | `webhooks.state` | `active`, `failing`, `paused`. It is `failing` from the first failed try of a delivery, and `paused` when one delivery failed 12 times over 24 hours. Only `event.webhook_resume` makes it `active` again | [01](01-operations-and-mcp.md) §8 |

### 25.1 Events of records that have no machine here

A change of one of these records writes an event in its transaction, like every other change
(§1). The names are **new**, in the same form as the rest: the record, a dot, what happened.
Chapter 19 uses them in its steps.

| Record | Event | Written when |
|---|---|---|
| Store listing experiment | `experiment.saved` | `store.experiment_save` stored a planned experiment, or changed one |
| Store listing experiment | `experiment.started` | It became `running`: the store started it, the Operator started it in the console, or the by-hand task was closed with its proof |
| Store listing experiment | `experiment.read` | Its result was recorded, on or after its read date |
| Store listing experiment | `experiment.ended`, `experiment.applied`, `experiment.stopped` | The store ended it. Its winner went out as a listing change. A person's release stopped it |
| Opportunity | `opportunity.found` | The Listener scored a conversation, or a member added one, and it is `new` |
| Opportunity | `opportunity.queued` | `venue.opportunity_queue` made a task for it |
| Opportunity | `opportunity.dismissed` | A member dismissed it, with the reason |
| Opportunity | `opportunity.expired`, `opportunity.answered` | The conversation grew too old. The placement of its task was recorded |
| Rulebook entry | `venue.check_due` | The entry came due for its check, or a member reported it |
| Rulebook entry | `venue.verified` | A check found nothing changed and stamped the entry, or a review closed |
| Rulebook entry | `venue.provisional` | A change that tightens was applied at once, and waits for a platform admin |
| Rulebook entry | `venue.changed` | A proposed change was applied to the entry. Waiting drafts for that place are checked again |
| Rulebook entry | `venue.unverified` | The rules could not be read, or the check is 14 days overdue |
| Webhook | `webhook.failing`, `webhook.paused_itself`, `webhook.resumed` | A try of a delivery failed for the first time. One delivery failed 12 times over 24 hours. An admin resumed it with `event.webhook_resume` ([01](01-operations-and-mcp.md) §8) |
| A pause | `pause.started`, `pause.ended` | A pause came on or went off. The event names what is paused: `agents` for the organization's runs, `outbound` for its outbound work, or `product` with the product. A switch of the platform that stops this organization's work writes the same two events here, with `platform` and which kind of work. A pause is still not a state (§1) |

A rulebook entry is a platform record, so its events are written once for the platform and
once in every organization that has a product tied to that venue. That is how a waiting
agent in an organization learns that a rule changed.
