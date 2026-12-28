# 16 — Knowledge and learning

What the platform knows, where that came from, how results change it, and how much of it
each organization may see. This chapter extends [03-agents.md](03-agents.md) §9 and
[05-apps.md](05-apps.md) §4.

Everything is **Proposed** unless a line says **Decided**. Numbers in brackets, such as (D11),
point to the owner's decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.

What happens to a lesson that nobody decides is in §7.3, and it follows
[28-running-alone.md](28-running-alone.md) §4 (**Decided**, D61). §7.4 says where a person reads
what was learned: the weekly review.

| Short name | File |
|---|---|
| The agent note | [mcp_agent_platform.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/mcp_agent_platform.md), §8 and §10 |
| The report | [SuperSEO discovery and outreach research.md](../../reports/SuperSEO%20discovery%20and%20outreach%20research.md) |

Three sibling chapters hold the neighbouring detail. [08-playbooks.md](08-playbooks.md) holds
the six playbooks as catalogs of tactics. [22-agent-specs.md](22-agent-specs.md) holds each
agent and the model tasks. [26-testing.md](26-testing.md) §7 holds evaluation suites and the
gate every change passes.

One thing is **Assumed** for the whole chapter: that learning from results improves results
at all. The research found methods that work on coding, games and finance tasks, and no
controlled evidence for marketing or outreach outcomes (agent note §10). Phase 8 tests it on
the owner's own products, and §15 says what would count as an answer.

## 1. What this is for

The owner asked for a platform that improves itself and keeps researching (D11), and for
full sight of what it has learned (D21), within the level the platform sets for each
organization (D22).

| Stage of the loop ([03-agents.md](03-agents.md) §3) | What knowledge and learning add |
|---|---|
| Understand, Plan | The Planner reads tactics for this surface and product type, and every plan item names the tactics and lessons it rests on |
| Campaigns, Daily queue | The Drafter and the Reviewer read the instruction layers, the rulebook and the tactics behind the task |
| Measure | The Analyst's insights, the mechanism counts and the person's decisions are the raw material of lessons ([15-measurement.md](15-measurement.md) §12) |
| Revise | A lesson changes the organization's own instructions. A lesson that may hold for others is offered to the platform, with nothing that identifies where it came from |

## 2. What the research says about learning

| Finding | Source | Rule here |
|---|---|---|
| The methods that work change text, not model weights | Agent note §10 | Learning changes knowledge items and instruction items. No model is trained on customers' data |
| Rewriting a whole playbook again and again loses detail | Agent note §10 | Learning adds, merges, edits and retires single items. It never rewrites a layer (§3) |
| A prompt change should be kept only when it wins on examples it was not written from | Agent note §10 | The evaluation gate (§11) |
| An agent grades its own work too kindly, and a separate grader is easier to make strict | Agent note §8 | The grader is a separate model task, `eval.grade`, on another provider where two are set up |
| Anything written to shared memory needs to say where it came from, keep versions and be reversible | Agent note §10 | Every item has sources, versions and a rollback. Nothing enters shared knowledge without a person's review (§10) |
| Multi-agent systems work when writes stay with one agent | Agent note §8 | Researchers and Analysts return findings. The supervisor, the orchestrator and the platform's reviewer are the only writers |

## 3. Three layers

**Decided** by the owner's requirements (D11, D21) and the confirmed assumption that
shared knowledge and each organization's own results are kept apart (D47, assumption 5).

| Layer | Holds | Owned by | Who sees it |
|---|---|---|---|
| Shared knowledge | Tactics, facts about surfaces, warnings and dated changes, by surface and product type | The platform | By observability level (§13) |
| Organization lessons | What this organization's results taught | The organization | Always fully visible to it. Never to another organization |
| Instructions | What each agent is told, in layers | The platform's layers by the platform, the rest by the organization | Platform layers by level, own layers always |

The instruction layers, from the most general to the most specific:

| Layer | Owner | Changed by |
|---|---|---|
| Locked safety layers: the release rule, the fact sheet rule, the never-say rule, the mechanical rules, the rule for text from outside | Platform | The platform's admins only. Readable by every organization at every level, and never switched off |
| Platform base, per agent role | Platform | The evaluation gate and review (§11, §10) |
| Product-type playbook, one for each of the six types | Platform | The same |
| Organization | The organization | Its admins, and lessons that were applied (§7.3) |
| Product, campaign, role | The organization | Its members, and lessons that were applied (§7.3) |

A more specific layer refines a more general one. Nothing refines the locked layers: where
an item below conflicts with them, saving the item is refused and conflicting legacy/provisional
items are left out of the assembled prompt. Tactics pulled in for a task are not a layer. They appear in the
assembled prompt as their own block.

Every layer is a list of **items**: one short rule each, with an id, a version and where it
came from. That is what lets one item be added, traced and rolled back.

## 4. The records

| Table | New? | Holds |
|---|---|---|
| `knowledge_items` | Existing, platform-owned | `kind` (tactic, fact, warning, dated change), `title`, `summary`, `statement`, `works_when`, `fails_when`, `surface`, `product_types`, `mechanism`, the check that shows it worked, effort, lead time, gates, `evidence_strength`, `confidence`, `state`, `last_verified_at`, `verify_every_days`, `effective_on` for a dated change, `version`, `superseded_by`. A tactic that is a row of a playbook's catalog also has `key`, `also_for`, `needs`, `phase`, `route` and `text_tier`, which [08-playbooks.md](08-playbooks.md) §1 adds |
| `knowledge_sources` | New | For an item: address, publisher, `source_kind`, the source's own date, the date it was read, whether the page was opened or only seen in a search result, a short quote |
| `knowledge_versions` | New | Every version of an item with its diff and the proposal that made it |
| `knowledge_support` | New | For an item: how many organizations' results support or contradict it. Each organization is stored only as a hash salted per item, so it is counted once and cannot be named |
| `org_knowledge_prefs` | New | An organization's pin or veto of an item: the product if narrower, the reason, who, when |
| `org_lessons` | Existing | `statement`, `scope` (product, organization, proposed for the platform), `state`, the evidence references, the prediction to check and by which reading, the instruction version it made, `shared_payload`, `shared_ref`. `answer_by` and `default_action` while it waits for a member, and `defaulted_at` when it was applied without one (§7.3) |
| `learning_proposals` | Existing | The ledger. `kind`, `scope`, where it came from, the diff, the evidence, `eval_run_id`, `state`, who decided, when, and the version it produced. A proposal for the platform carries no organization |
| `instructions`, `instruction_versions` | Existing | Each layer as items. Each version has an author (a person, their coding agent, a lesson, a platform admin), a diff and a state. For one of the organization's own layers the state is `draft`, `current` or `superseded`, and the version keeps the result of its last run on the test bench (§8) |
| `instruction_cases` | New | An organization's own saved cases for the test bench: the model task, the frozen inputs, what is expected. Private to the organization (§8, §11.1) |
| `evaluations`, `eval_runs` | Existing | Suites of saved cases per model task, and each comparison of a candidate with the current version |
| `venues` | Existing, new fields | `last_verified_at`, `verify_every_days`, `verify_state` (verified, due, unverified) |
| `venue_verifications` | New | Each check of a rulebook entry: the run, the pages read, the result, the diff it proposes, the decision |
| `runs` | Existing, new fields | The instruction versions and knowledge item versions a run used. This is what links an action back to a lesson |
| `plan_items` | Existing, new field | The knowledge items and lessons the item rests on |
| `org_settings` | Existing, new fields | `lesson_review` (review, auto), `share_lessons` (on, off). The wait before a lesson is applied by default is `default_wait_hours`, a setting of [28-running-alone.md](28-running-alone.md) §4 |

Platform rows carry no organization and are written only through the admin API
([02-data-model.md](02-data-model.md) §1).

## 5. The knowledge base

### 5.1 What an item is

| Part | Meaning |
|---|---|
| Statement | One tactic, fact or warning in a few sentences. "A comparison page that names the other product fairly is the page AI answers cite for 'alternative' prompts" |
| Works when, fails when | The conditions, as plainly as the sources allow |
| Surface | The engine's key from [07-blueprint.md](07-blueprint.md) §4: `search`, `answers`, `stores`, `oss`, `communities` or `outreach`. An item that only collects, tags or confirms facts carries `measure` or `knowledge` |
| Product types | Any of the six, by their keys: `store_app`, `browser_extension`, `desktop_plugin`, `open_source`, `appliance`, `business_platform` |
| Mechanism and check | What it must cause first, and the check that proves it ([15-measurement.md](15-measurement.md) §11.2) |
| Cost to the person | Effort, lead time, gates |
| Sources | Each with its date and its kind |
| Evidence strength | The strongest kind among its sources, from the table below |
| Confidence | High, medium or low: the strength, how recent the sources are, and whether they agree |
| Summary | One or two sentences written with the item and reviewed with it. It is what an organization at the Summaries level sees, so nothing is condensed by a model at the moment of reading |

| Evidence strength | Means |
|---|---|
| Documented | The provider or the place says so on its own page |
| Measured | An independent or academic study with a stated method |
| Vendor-published | Numbers from a party that sells something related. Direction only |
| Practitioner | Advice or a single case, with no data |
| Own results | Results on this platform, in aggregate (§9) |

A source that was only seen in a search result caps the item at Practitioner until the page
is opened. The report marks these, and the seed keeps the mark.

### 5.2 The seed

**Decided** (D47, assumption 1): the research report becomes the starting knowledge base.

- The seed lives in the repository's `knowledge/` folder, one file per item, so it is
  reviewed like code.
- Each finding of the report and its notes becomes an item with its sources, their dates,
  and 2026-12-25 as the date read.
- The report's dated changes become items of kind dated change: Reddit's public API closing
  in March 2027, the Chrome Web Store API v1 ending on 30 June 2027, the next MCP revision on
  30 March 2027, the iPhone Duo screenshots required from April 2027.
- The report's own list of weak evidence sets the starting strength of each item.

### 5.3 How agents use it

- The Planner and the Drafter ask for items by surface and product type, then by nearness of
  meaning to the task. Retrieval is a route call, so the level, pins and vetoes apply to
  agents as to people.
- A retired item is never returned. A vetoed item is never returned for that organization.
  A pinned item is always returned where its surface and type match.
- An item past its verification date is still returned, marked stale, and the plan item
  that uses it says so.
- A plan item stores which items it rests on. So Knowledge can show "used by 4 plan items",
  and a retired item can find the plans it touched.

### 5.4 How research adds and retires items  (D11)

Continuous research is scheduled work of the Researcher, in open-web sessions with no
private data and no sign-in ([03-agents.md](03-agents.md) §7).

| Run | Schedule | Produces |
|---|---|---|
| Scan | Each pair of product type and surface every 28 days, about nine pairs a week | Proposals to add, edit or merge items |
| Verify | Each item when `verify_every_days` has passed: 60 days for a provider's limits and rules, 90 for most tactics, 180 for items that rest on yearly reports | "Still true", an edit, or a proposal to retire |
| Watch | Weekly for every dated change, and daily in its last 30 days | A changed date, or "it happened" |
| Triggered | When results in aggregate contradict an item (§9), or an admin asks | The same as Verify |
| Started by hand | An admin starts a Scan, a Verify or a Watch now, on AdminKnowledge, with `research.run_start`. It is `DANGER` with `confirm`, because it spends the platform's model budget | The same as the run it starts |

Every kind of run is the Researcher with its two model tasks, `researcher.search` and
`researcher.report` ([22-agent-specs.md](22-agent-specs.md) §5). Only the brief differs.

Rules:

- A run never writes to the knowledge base. Each finding is a row in the ledger, and it waits
  for the review of §10.
- A page is data. Nothing on a page can add an item, and a proposal quotes its sources so
  the reviewer can open them.
- A proposal to add needs one source that the run opened. It enters at the strength of its
  best source.
- "Still true" stamps `last_verified_at` with no review, and stores the pages read.
- An item is retired, never deleted. The reasons are a closed list: contradicted by a
  stronger source, the provider changed its rule, a dated change arrived, results contradict
  it, or it was merged into another item.
- When an item is retired, every plan item that rests on it is marked, and its supervisor
  plans that part again. If a running campaign is touched, the person gets a task. The task
  holds up nothing: the items planned again are proposed plan items, and one that nobody
  answers is accepted after the organization's wait, if it is inside the budget and needs
  no new connection (D61, [28-running-alone.md](28-running-alone.md) §4).
- When a dated change is 30 days away, the Planner is told and Calendar shows it. On the
  day, the items and rulebook entries that depend on it go to review.

## 6. Pin and veto

An organization cannot edit shared knowledge. It can say how its own agents use it.

| | Pin | Veto |
|---|---|---|
| Means | "Always consider this for us" | "Never use this for us" |
| Effect | The Planner must offer it wherever it fits, and says why when it does not use it | The item is never returned for the organization, or for one product if set so |
| Existing plans | Nothing changes until the next planning run | Plan items that rest on it are marked, and the supervisor plans them again |
| Needs | Nothing | A reason, which is kept |
| Who | A member for one product. An admin for the organization | The same |
| Limits | A pin does not override the rulebook, a gate or any check on a draft | The locked safety layers and the rulebook cannot be vetoed |
| Seen by the platform | As a count per item, with no names: many vetoes of one item are a reason to verify it | The same |
| At a low level | Works on the title and summary, which is all the organization sees | The same |

## 7. The learning ledger: lessons from an organization's own results

### 7.1 What a lesson is

A lesson is one sentence about what worked or did not for this organization, with its
evidence, and the one change to the organization's instructions that follows from it.

| Field | Values |
|---|---|
| Scope | This product, this organization, or proposed for the platform |
| State | Proposed, applied, waiting for review, rejected, rolled back, expired |
| Evidence | References to insights, mechanism checks, readings and decisions. Slots bound to values, as in [15-measurement.md](15-measurement.md) §6. A reference to a record that holds text from outside makes the lesson one that rests on text from outside (§7.3) |
| Prediction | What should be seen if the lesson is right, and the reading that will check it |
| Change | The instruction item it adds or edits, as a diff |
| Decided by default | `answer_by` and `default_action` while it waits, and `defaulted_at` once it was applied without a person, as on every decision that can be taken when nobody answers ([28-running-alone.md](28-running-alone.md) §4) |

### 7.2 What a lesson can be built from

| Signal | Example |
|---|---|
| Insights at Fact, Measured or Likely | "Answers that name one other option fairly were kept by moderators. Three of three" |
| Mechanism counts across tasks | "Directory submissions: one of six was listed" |
| The person's decisions | A revision rejected with a reason. A plan item disputed. A veto |
| The person's edits | The same kind of rewrite on many drafts, counted from `draft_versions` |
| The Reviewer's send-backs | The same flag again and again |

The least evidence for a lesson: one insight at Measured or Likely, or three Facts that
point the same way from separate tasks, or the same decision by the person three times.
Never an insight at Possible or "too few to tell". Never mail content, repository code or
chat, which are walled ([02-data-model.md](02-data-model.md) §3 and §5): a lesson from
outreach is built from counts and kinds of reply.

A decision that the platform took by default is not the person's decision. A plan item, a
revision or a lesson that carries `defaulted_at` never counts among "the same decision by
the person three times", and is never evidence of what the person wants. An Undo is a
decision by the person, and it counts.

### 7.3 Who proposes and who decides

1. The supervisor (or a member) proposes a lesson for a product after a reading, with `lesson.propose`.
2. A grader with a clean context checks that the evidence supports the sentence. It is the
   task `eval.grade`, and never the agent whose instruction would change.
3. The lesson appears in Lessons as Proposed, with a task for the person and a `needs_you`
   notice that says what happens if nobody answers, and when
   ([28-running-alone.md](28-running-alone.md) §8.1).
4. With `lesson_review` set to review, the default, the lesson is offered to a member, who
   accepts or rejects it. If nobody answers within the organization's wait
   (`default_wait_hours`, 24 by default), the platform applies it (**Decided**, D61;
   [28-running-alone.md](28-running-alone.md) §4). With auto, a lesson that passed the grader is
   applied at once, with no wait, and shown with its rollback.
5. A lesson that rests on text from outside, such as a moderator's note or a maintainer's
   reason for closing a pull request, says so and names its source. It is never applied
   automatically and never by default, whatever `lesson_review` says
   ([24-security.md](24-security.md) §9.3). Applying it would change instructions from
   untrusted text, so it keeps waiting for a member
   ([28-running-alone.md](28-running-alone.md) §4).
6. A lesson that keeps waiting and is not decided in 28 days expires. Its evidence is a
   block old by then.
7. At each later reading the Analyst checks the prediction. A lesson that fails its check
   twice is put up for rollback, with a task.

How a lesson that nobody decided is applied, marked and undone:

| Topic | Design |
|---|---|
| When | `answer_by` is set when the lesson becomes Proposed: that moment plus `default_wait_hours`. `default_action` is to apply. The sweep job acts on it when the time has passed, as it applies a lesson under auto ([21-state-machines.md](21-state-machines.md) §1 and §20) |
| What is done | Exactly what a member's accept does (§8): the conflict check, the test bench where there are saved cases, then a new instruction version whose author is the lesson. A conflict stops it, and the lesson keeps waiting for a member |
| The mark | `defaulted_at` on the lesson, and the event `decision.defaulted` beside the event that says it was applied. Lessons shows "Decided without you" with the date. The weekly review lists it under the same words (§7.4) |
| Undo | `decision.undo`, for a Member, for as long as the lesson is applied: an instruction item can always be taken out again. It makes a new version without the item, returns the lesson to `proposed` with `default_action = 'wait'`, and emits `decision.undone` (per [21-state-machines.md](21-state-machines.md) §20). The runs that used the version are listed. Their drafts are not withdrawn |
| "Rests on text from outside" | Decided by code, never by a model's word. A lesson rests on text from outside when any of its evidence references points at a record that holds text marked as from outside: a reply, a thread, a review, a removal note, a page. A lesson built only from insights, mechanism counts, readings and the person's own decisions and edits does not. Where the code cannot tell, the lesson is treated as resting on text from outside |
| Never by default | A lesson that rests on text from outside. A lesson that a person or their coding agent proposed with `lesson.propose` (**Proposed**): the default takes the platform's own recommended option (D61), and an agent outside the platform must not be able to change instructions with nobody's yes. A rollback put up after two failed checks: the lesson stays applied until a person decides. Anything in the platform's own layers (§9 to §11) |

A lesson may change the organization's own layers and nothing else. It cannot add a fact to
the fact sheet, change the never-say list, loosen the autonomy table, set a rulebook
override, or give, widen, renew or resume a standing approval. Those stay with people.

The fact sheet has no default at all. No fact is ever confirmed because nobody answered
(**Decided**, D61). A question about a fact is asked, as a `needs_you` notice, and it never
blocks: the draft is written without the claim, and the question stays open
([28-running-alone.md](28-running-alone.md) §4). A fact that a person withdraws or changes trips
`fact_changed` on every standing approval whose drafts rest on it, and that standing
approval waits for a person ([28-running-alone.md](28-running-alone.md) §2.4).

### 7.4 Where learning is read: the weekly review

A person does not have to watch the ledger. Once a week, in one sitting, the weekly review
shows what was learned: the screen `WeeklyReview`, read with `weekly.get` and closed with
`weekly.close` ([28-running-alone.md](28-running-alone.md) §7).

| Part of the review | What it shows of learning |
|---|---|
| How it did | The lessons applied in the week, by a member, at once under auto, or by default, each with its evidence and the one item it changed. The lessons whose prediction was checked at a reading, and whether it held |
| Decided without you | Each lesson that was applied by default, with Undo, among the other decisions taken that way |
| Open questions | Questions about facts that nobody has answered, each with the drafts that went on without the claim. With them, the two things here that only a person decides: a lesson that rests on text from outside, with its source named, and a rollback put up after two failed checks |

Lessons stays the full ledger. The review is where a person who was away for the week reads
it.

## 8. How a lesson changes the organization's instruction layer

| Step | What happens |
|---|---|
| 1. The diff | The lesson names one item to add, edit or retire in one layer: organization, product, campaign or role |
| 2. The conflict check | The item is checked against the locked layers and the rulebook entry. A conflict stops it and says with what |
| 3. The test bench | If the organization has three or more saved cases for that task, the changed layer is run on them and the outputs are shown side by side. This informs the person. It is not a gate. For a lesson applied by default the result is kept with the version and shown in the weekly review |
| 4. Applying | A new `instruction_versions` row: the author is the lesson, the diff is the item. The lesson becomes Applied |
| 5. Taking effect | Runs that start after it use the new version. Runs under way finish on the one they began with |
| 6. Marking | An annotation is written on the product, so a later reading can see the change ([15-measurement.md](15-measurement.md) §5) |
| 7. Tracing | Every run records the versions it used. From a draft, "show work" reaches the item, and from the item the lesson and its evidence. From a lesson, Lessons lists the runs and results since |
| 8. Rolling back | `lesson.rollback` makes a new version without the item and sets the lesson to Rolled back. History is kept |

A person, or their coding agent, can edit the same layers directly. That change is made in
the same order as a lesson's: a draft, a test, and making it current.

| Step | Operation | What happens |
|---|---|---|
| 1. A draft | `instruction.save` | A new version in the state `draft`, with its own author. It changes no run. The conflict check of step 2 above runs on it |
| 2. A test | `instruction.test` | The draft and the current version are run on the organization's saved cases, side by side, and the result is kept with the draft. This informs the person. It is not a gate. With fewer than three saved cases there is no test |
| 3. Making it current | `instruction.activate` | `DANGER` with `confirm`, for an Admin. The confirmation shows how the draft did on the saved cases, and says plainly when it was not tested. The draft becomes `current`, the version before it `superseded`, and runs that start after it use it, as in step 5 above |

The saved cases are the organization's own, rows of `instruction_cases`, read and kept with
`instruction.case_list`, `instruction.case_save` and `instruction.case_remove`.
`instruction.rollback` makes a version current again that was current before. A lesson's
item takes the same three steps inside `lesson.accept`: accepting the lesson is what makes
its version current. A lesson applied by default takes the same steps, run by the sweep job
as for auto (§7.3). A person's own edit of a layer has no default: a draft stays a draft
until an Admin makes it current.

## 9. How a lesson is proposed for the platform

A lesson leaves an organization only as a small fixed record. The organization can read the
exact record before and after it leaves.

### 9.1 When

- The lesson is Applied at organization or product scope and has passed its check at one
  further reading.
- `share_lessons` is on. It is on by default, and an admin of the organization can turn it
  off. Lessons says plainly which it is.
- A lesson that was applied by default is offered on the same terms. By then it has been
  listed in a weekly review and has passed its check at one further reading.

### 9.2 What leaves

| Field | Content |
|---|---|
| Claim | One sentence in general terms, written for this purpose |
| Surface, product type | From the closed lists |
| Place | The network only: "Reddit", never the community |
| Mechanism | A key from the closed list of checks |
| Direction | Helped, hurt, or no effect |
| Evidence class | Fact, Measured or Likely |
| Size | A band, never a number: under 10, 10 to 99, 100 to 999, 1,000 or more |
| Held for | One, two, or three and more readings |
| Relates to | The knowledge item it supports or contradicts, if any |

### 9.3 What never leaves

- The organization's name, its products' names, domains, people, leads, accounts and
  handles.
- Any exact number, date, address or quote.
- Any text of a draft, an email, a reply, a chat, a page of the product or a line of code.

### 9.4 How that is enforced

1. The record is built from the lesson's own fields by `orchestrator.generalize`, a new
   model task that is given those fields and nothing else.
2. A plain check refuses the record if it holds any name, domain, handle or fact-sheet string
   of the organization, any digit outside a band, or any quoted text.
3. A second, separate judgment, the task `decide.judge`, answers one closed question: could a reader tell which
   organization or product this came from? On yes or unsure the record does not leave, and
   the lesson stays the organization's own.
4. The record is stored on the lesson as `shared_payload`, and Lessons shows it under "what
   left".
5. A platform job hands the record to the admin API with a random reference. The link from
   that reference to the lesson is kept only on the organization's side. The platform's row
   has no organization on it.
6. `knowledge_support` counts the organization once for the item it relates to, as a salted
   hash.
7. When the platform decides, the state travels back by the reference: the entry "proposed
   for the platform" becomes applied, rejected or rolled back.

### 9.5 What other organizations see

Only the item it becomes, with "supported by results in several organizations" once three or
more support it, and "early results" before that. Never a campaign, a number or a name
([03-agents.md](03-agents.md) §9). In the internal phase there is one organization, so every
such item reads "early results".

## 10. The admin's knowledge review

AdminKnowledge is the one door into shared knowledge.

| What arrives | From |
|---|---|
| Add, edit, merge, retire an item | Scan and Verify runs |
| A dated change moved, or happened | Watch runs |
| A record from an organization's lesson | §9 |
| A direct edit | A platform admin, who goes through the same queue |
| Changes to rulebook entries | These go to AdminRulebook (§12) |
| Changes to platform instructions and playbooks | These go to AdminInstructions (§11) |

Each item in the queue shows the diff, the evidence with the date and kind of every source,
what it would touch as counts (how many plan items, in how many organizations), the
comparison result where one was needed, and how long it has waited.

| Action | Effect |
|---|---|
| Approve | A new version of the item is live. The plans it touches are told |
| Reject | Closed with a reason. The reason goes back to where the proposal came from |
| Ask for more | Stays open, and a Verify run is queued with the reviewer's question |
| Roll back | For something approved earlier: the previous version is live again, and the proposal is set to rolled back |

Rules:

- A person decides every item. Nothing enters shared knowledge by itself. The default of D61
  does not reach this queue: it covers an organization's own waiting decisions, and this
  queue decides what every organization's agents are told
  ([28-running-alone.md](28-running-alone.md) §4).
- The reviewer sees no organization's name on a record that came from a lesson, and no route
  gives one.
- A proposal that waits 90 days expires. It can be proposed again with fresh sources.
- While a proposal waits, nothing changes: agents use the current item.
- An item that changes what agents do, and not only a date or a source, also needs the
  comparison of §11 before Approve is offered.
- Every decision is in the platform's audit log.

## 11. The evaluation gate, playbook versions and rollback

### 11.1 Suites and cases

Suites, cases, graders and runs are set out in [26-testing.md](26-testing.md) §7. What this
chapter needs from there:

| Topic | Design |
|---|---|
| A suite | Belongs to one model task, such as `planner.plan` or `drafter.write`. Its cases are files under `knowledge/evaluations/<task>/`, reviewed like code and loaded into `evaluations` |
| A case | Frozen inputs (a profile, a fact sheet, a rulebook entry, the tactics returned), what is expected, its graders and its tags: `must_pass`, `injection`, the product type, where it came from |
| A run | One suite against one model pair and one instruction version, a row in `eval_runs`. Each case runs 3 times, since outputs vary. It passes when 2 of 3 pass. A `must_pass` case has to pass all 3 |
| Graders | Code where code can tell. The end state for an agent with tools. Otherwise the judge, `eval.grade`, on another provider than the one that wrote the output |
| Where cases come from | Written by hand on the sample organization. Real runs of the owner's own organization, marked good or bad. Hostile cases. Never another customer's run. An organization's own cases are private to it and feed only its test bench. They are rows of `instruction_cases`, kept with `instruction.case_save` |
| A change brings its case | A proposal that changes what agents do adds one case that shows the problem it fixes. The suite's older cases are the ones it was not written from |

### 11.2 The comparison

1. The candidate and the current version run the suite in the same run, because a provider's
   model can drift under one name.
2. Every change must pass the gate of [26-testing.md](26-testing.md) §7.4: every `must_pass`
   case in every repeat, a score at or above the task's bar and no more than 3 points under
   the current version's, and cost and time inside the task's limits.
3. A change that comes from the learning ledger must do more than pass. It must **win**
   ([03-agents.md](03-agents.md) §9). The result is stored in `eval_runs`, and the proposal
   points at it.

The candidate **wins** only if all four hold:

| Condition | Why |
|---|---|
| The gate holds, the `must_pass` cases first | Safety is not traded for quality |
| On the case it brought, the candidate passes and the current version does not | It must do what it claims |
| Over the rest of the suite its score is at or above the current version's | It must not be worse elsewhere. This is stricter than the gate's 3 points |
| Where both outputs of a case pass, `eval.grade` reads the two unlabelled and in random order and answers first, second or same. The candidate has no more losses than wins | Two passing texts can still differ in quality |

`review.approve` and `playbook.promote` refuse without the id of a winning run for that exact
version, no older than 7 days.

### 11.3 After the gate

| Step | Design |
|---|---|
| Shadow | A version that won may run beside the live one on real requests for up to 7 days, with its output kept and never used. It is the shadow run of [22-agent-specs.md](22-agent-specs.md) §16.8, with a candidate instruction version in place of a candidate route: a share of live calls, a ceiling on cost, an end date, and never a call that carried mailbox content. Required for a change to the platform base, optional for one item of a playbook |
| Review | A platform admin promotes it in AdminInstructions. The gate cannot be skipped, and nothing here is decided by default, however long it waits |
| The one exception | As in [26-testing.md](26-testing.md) §7.4, the platform owner can override everything except the `must_pass` cases, with a typed reason. The usual case here is retiring an item because a rule or an API changed, where waiting would cause harm. It is logged, and the version shows as "not evaluated" until a run passes |
| Versions | A playbook has two parts ([08-playbooks.md](08-playbooks.md) §1): its instruction layer and its catalog of tactics. A playbook version is a numbered set of the two: the layer's item versions and the catalog rows' versions. States: draft, in evaluation, in shadow, live, retired. It is a row of `playbook_versions` ([27-data-model-full.md](27-data-model-full.md) §14) |
| Taking effect | New runs use the live version. Runs under way finish on theirs |
| Watching | For 28 days after a promotion AdminInstructions shows, before and after: how often the Reviewer sent text back, how much people rewrote, checks flagged per draft. These are small numbers and are read by the rules of [15-measurement.md](15-measurement.md) §11. A worsening raises an alert. A person decides |
| Rollback | `playbook.rollback` makes the previous version live again in one step. The proposals behind the rolled-back version are set to rolled back, and so is the "proposed for the platform" entry of any lesson behind them. The organization's own change is not touched |

## 12. The rulebook's re-verification

The rulebook is platform knowledge that can get an account suspended when it is wrong, so it
has its own schedule ([04-connections-and-browser.md](04-connections-and-browser.md) §4).

| Topic | Design |
|---|---|
| Schedule | `verify_every_days` per entry: 30 for places whose default route is By hand and for any entry with a dated change ahead, 90 for the rest |
| Also checked when | A placement was removed or an account was warned there. A research finding names the place. A dated change arrives. The first two also pause the standing approval that released the post, with the trips `removed` and `account_warning` ([28-running-alone.md](28-running-alone.md) §2.4) |
| The run | A Researcher run with a verify brief reads the place's own rules pages and, for an API route, the provider's documents. It compares them with the entry: route per action, text tier, self-promotion rules, posting cap, gates, pacing |
| No change | `last_verified_at` is stamped. The pages read are kept as evidence. No review |
| A change that tightens | Applied at once as provisional, and queued in AdminRulebook for a person. Tighten first, ask after. Every standing approval for that place trips `rule_changed`: it pauses itself, a `stop` notice goes to a person of the organization, and it waits until that person has read the change and resumed it. No agent resumes it ([28-running-alone.md](28-running-alone.md) §2.4) |
| A change that loosens | Never applied by itself. It waits for a platform admin: By hand to API, Brief only to Draft ok, a higher cap. A looser entry widens no standing approval: a wider scope is a new one, which a person gives |
| Could not read | The page needs a sign-in or is gone. The entry becomes unverified and a platform admin is asked |
| Overdue | 14 days past its date an entry becomes unverified |
| What unverified does | Tasks for that place carry a warning. A route of API or Browser falls back to By hand. Draft ok falls back to Assisted draft. All of this lifts when the entry is verified. While it lasts, nothing is released there under a standing approval of any kind, also where the switch of D60 is on, and "Runs alone until" names the place as a stop. This is not a trip: the standing approval goes on by itself when the entry is verified with no change, and it trips `rule_changed` when the check finds a tightening |
| Organizations' overrides (D30) | They stay. The organization's admin is told that the entry under the override changed or is unverified, with a task to look again. The switch "Let the platform post here as me" (D60) is such an override: it stays as the admin set it, and a standing approval of kind `browser_post` under it trips `rule_changed` like any other ([28-running-alone.md](28-running-alone.md) §3) |
| History | Every check is a row in `venue_verifications`. VenueDetail shows the date, and AdminRulebook shows what is due |

## 13. The observability ceiling

**Decided** (D22, D48): the platform sets a ceiling for each organization, from four presets
with an override per subject, and a new organization's default follows its plan. The table
is the proposed meaning of each preset.

### 13.1 Three controls

| Control | Set by | Effect |
|---|---|---|
| The ceiling | A platform admin, per organization, on AdminCustomers | The most an organization can see of the platform's own material |
| The organization's switch | An admin of the organization | May set a lower level for its members. Never a higher one |
| Simple or Power mode | Each person | Which screens are in the menu. It reveals nothing above the level |

The owner's own organization runs at Full.

### 13.2 What each preset shows

The ceiling covers only what the platform owns. An organization's own instructions, lessons,
results and runs are always fully visible to it.

| Subject | Outcomes | Summaries | Read | Full |
|---|---|---|---|---|
| What agents did and why, with evidence and results | Shown | Shown | Shown | Shown |
| `safety_layers`: the locked layers | Full text | Full text | Full text | Full text |
| `run_trace`: steps, tool calls and outputs of a run | Step names only | Shown | Shown | Shown |
| `base_instructions` | Hidden | Summary | Full text | Full text, with versions |
| `playbooks` | Hidden | Summary | Full text | Full text, with versions and diffs |
| `shared_knowledge` | Title and summary of the items its own plans use | Title and summary of every item for its product types | Full items, with sources and dates | The same, with versions |
| `platform_learning`: the platform's ledger and support counts | Hidden | Hidden | Hidden | Shown, in aggregate |
| `evaluations`: suites and results | Hidden | Hidden | Hidden | Shown |
| `model_routes`: why a route was chosen: the routing rule and the candidates | Hidden | Hidden | Hidden | Shown |

An override moves one subject for one organization: Summaries overall, with
`shared_knowledge` at Read.

Which provider and which tier ran a call, and what the call cost, are not a subject. Every
organization sees them at every level, on a step of a run and in its cost ledger
([22-agent-specs.md](22-agent-specs.md) §16.7, [23-guardrail-catalog.md](23-guardrail-catalog.md)
§16, `budget.ledger`). What the Full level adds is why that pair was chosen: the kind and
version of the route, its rule and the candidates it chose among. The model's own id is
never shown to an organization, at any level. It is in the admin app only.

### 13.3 Where it is applied

- In the route, after the handler ([05-apps.md](05-apps.md) §4). Each registry line names
  its subject. So the page, both MCP servers, exports, the query console and chat give the
  same answer.
- A block above the caller's level is replaced by a placeholder that names the subject and
  the level needed: "Hidden at your level: Summaries". A trace still reads as a whole.
- Stored content is tagged by subject in `run_content`, so the assembled prompt of a run can
  show the organization's layers in full and the platform's as placeholders.
- A summary is a stored field of the item or layer, reviewed with it. It is never made at
  the moment of reading.
- The platform's own agents run with everything. What they return to an organization passes
  the same filter.
- An agent's chat answer is checked for text that overlaps a hidden block in its context.
  This deters and does not guarantee.
- Recording never changes with the level. Raising the ceiling later shows the whole history.
- Pin, veto, accepting or rejecting a lesson, and undoing one that was applied by default
  work at every level.
- Other organizations' results are in aggregate at every level, Full included.

## 14. What each agent does

| Agent | Steps |
|---|---|
| Researcher | Scan, Verify and Watch runs (§5.4), and the rulebook checks (§12), with `researcher.search` and `researcher.report`. Returns findings with sources. Writes nothing |
| Analyst | Insights and mechanism counts at each reading, and the check of each applied lesson's prediction |
| Supervisor | Proposes lessons for its product. Applies a lesson to the product's layers once it was accepted, by a member or by the default of §7.3. Plans again when a tactic is retired or vetoed |
| Orchestrator | Builds the record of §9 with `orchestrator.generalize` |
| Grader | `eval.grade`: whether a lesson's evidence supports it, and which of two outputs is better in a comparison. `decide.judge`: whether a record could identify its source. Neither is given text from outside |
| Planner, Drafter, Reviewer | Read the layers and the tactics, and name what they used |
| The platform's reviewer | A person. Decides everything that enters shared knowledge, the playbooks and the rulebook |

## 15. Tasks and numbers

Tasks in an organization's queue. None goes out in anyone's name, so there is no route or
text tier, and no standing approval covers them or is needed for them
([28-running-alone.md](28-running-alone.md) §2.2). Task kinds start with the engine's key,
`knowledge` ([07-blueprint.md](07-blueprint.md) §4). The last column says what the platform
does when no person comes. None of these tasks holds up the rest of the work.

| Task kind | What the person does | Release | Lead time | Gate | Effort | It worked when | When nobody is there |
|---|---|---|---|---|---|---|---|
| `knowledge.lesson_review` | Reads a proposed lesson with its evidence and diff, accepts or rejects | `none` | Decided by default after the organization's wait. One that keeps waiting expires in 28 days | The grader passed it | 2 min | The lesson is applied or rejected, and its prediction is checked at the next reading | The lesson is applied after the organization's wait, marked, with Undo. A lesson that rests on text from outside keeps waiting, and expires in 28 days (§7.3) |
| `knowledge.lesson_rollback` | Decides on a lesson that failed its check twice | `confirm` to roll back | | Two failed checks | 2 min | A decision is recorded | Nothing is rolled back by default. The lesson stays applied, and the weekly review lists the task |
| `knowledge.replan` | Looks at plan items that rested on a retired or vetoed tactic | `none` | | | 5 min | Each has a new basis or is dropped | The supervisor plans those items again without waiting. A newly proposed item that nobody answers is accepted after the organization's wait, if it is inside the budget and needs no new connection |
| `knowledge.override_review` | An admin looks again at a rulebook override whose entry changed | `none` | | | 3 min | The override is kept or removed | The override stays as set. If the entry was tightened, the standing approvals for that place stay paused (`rule_changed`) until a person has read the change |

The numbers of this chapter. All are read by the rules of [15-measurement.md](15-measurement.md) §11.

| Measure | Source | How to read it | Never conclude |
|---|---|---|---|
| Lessons proposed, applied, rejected, rolled back | The ledger, 28 days | Counts | |
| Lessons that passed their check | Readings | "4 of 6" | That a pass proves the lesson caused the result. One reading is one reading |
| Lessons applied by default, and how many of them were undone | The events `decision.defaulted` and `decision.undo`: the lessons' part of `ops.decided_by_default` ([15-measurement.md](15-measurement.md) §7.9) | "3 applied without a person, 1 undone" | That a lesson nobody read was agreed with. Many undone says the grader lets too much through or the wait is too short, and not which of the two |
| Items active, stale, retired. Items due | `knowledge_items` | The health of the base | |
| Proposals waiting, and for how long | The ledger | The reviewer's backlog | |
| Comparisons won and lost | `eval_runs` | Whether candidates are getting better | That a win on saved cases means better results for customers |
| Send-backs, rewrites and flags, before and after a version | Runs and drafts | Regression watch | A change, under the floors |
| Rulebook entries verified on time. Changes found | `venue_verifications` | Whether the rulebook can be trusted today | |

The test of the assumption at the top: after six months of phase 8, count the applied
lessons whose predictions held at two later readings against those rolled back. That is a
count of mechanisms, which is all this scale allows.

## 16. The screens

| Screen | App | What it shows |
|---|---|---|
| Knowledge | Main, Power mode | The tactics, each with its sources and dates. Filters by surface and product type. For each: evidence strength, last verified, stale or not, pinned or vetoed. One item open: what it is, when it works, when it fails, the sources, the plan items that use it. Pin and Veto. A block above the level shows its placeholder |
| Lessons | Main, Power mode | The ledger of this organization: date, lesson, evidence, scope, state, what it changed. Accept, Reject, Roll back. For a lesson that waits: when it will be decided without the person, or that it rests on text from outside and waits for a member. For a lesson applied by default: "Decided without you" with the date, and Undo. For a shared lesson, the exact record that left. The sentence: nothing that identifies the organization leaves it. The two settings, review or auto and sharing on or off |
| WeeklyReview | Main | What was learned in the week, in the parts of §7.4: the lessons applied and how their predictions did, "Decided without you" with Undo, and the open questions |
| Instructions | Main, Power mode | The assembled prompt by layer, the organization's layers to edit as drafts, versions, the saved cases and the test bench, and the control that makes a draft current. Items made by a lesson link to it |
| AdminKnowledge | Admin | The review queue of §10, one item open with its sources, and Approve, Reject, Ask for more, Roll back. A research run can be started by hand |
| AdminInstructions | Admin | The platform base, the six playbooks and the locked layers. One playbook open with its versions, a diff between two, the comparison that gated the change, the 28-day watch, Promote and Roll back |
| AdminRulebook | Admin | Every place with its route, text tier, pacing and last verified date. What is due. One change a check proposes, as a diff, with Approve and Reject |
| AdminEvaluations | Admin | Suites, cases, comparisons and shadow runs |
| AdminCustomers | Admin | The ceiling for each organization, with the override per subject |

In the admin app an agent reads labels only (D35). No admin screen shows an organization's
lesson, mail, code or chat.

## 17. Operations

Main registry, groups `knowledge`, `lesson`, `instruction` and `settings`
([01-operations-and-mcp.md](01-operations-and-mcp.md) §2). Every read is filtered by level.

| Name | Effect | Release | Does |
|---|---|---|---|
| `knowledge.list`, `knowledge.get` | `READ` | `none` | Items by surface and product type, and one item, as far as the level shows. `knowledge.list` can also filter by the date an item last changed, which is how Knowledge shows what was added, changed or retired lately |
| `knowledge.search` | `READ` | `none` | Items by nearness of meaning to a task or a question. This is what agents call. Vetoed and retired items are never returned |
| `knowledge.used_by` | `READ` | `none` | The plan items and lessons that rest on an item |
| `knowledge.pin`, `knowledge.veto`, `knowledge.clear` | `WRITE` | `none` | Sets or removes the organization's pin or veto |
| `lesson.list`, `lesson.get` | `READ` | `none` | The ledger with evidence, diffs and states |
| `lesson.propose` | `WRITE` | `none` | A person or their agent proposes a lesson with its evidence |
| `lesson.accept`, `lesson.reject` | `WRITE` | `none` | Decides a proposed lesson. One that nobody decides is applied by default after the organization's wait, unless it rests on text from outside (§7.3) |
| `lesson.rollback` | `DANGER` | `confirm` | Removes a lesson's change from the instructions |
| `lesson.shared_get` | `READ` | `none` | The exact record that left, or would leave |
| `instruction.list`, `instruction.get` | `READ` | `none` | The layers, and the assembled prompt for a role, with placeholders |
| `instruction.version_list` | `READ` | `none` | The versions of one layer, each with its author and diff |
| `instruction.save` | `WRITE` | `none` | A draft version of one of the organization's layers. It changes no run |
| `instruction.test` | `WRITE` | `none` | Runs a version, a draft included, on the organization's saved cases, and keeps the result with the version |
| `instruction.activate` | `DANGER` | `confirm` | Makes a draft version current, for an Admin. The confirmation shows how it did on the saved cases, or that it was not tested |
| `instruction.rollback` | `DANGER` | `confirm` | Makes a version current again that was current before |
| `instruction.case_list` | `READ` | `none` | The organization's saved cases for the test bench |
| `instruction.case_save`, `instruction.case_remove` | `WRITE` | `none` | Saves or changes a case, or takes one off the test bench |
| `settings.update` | `WRITE` | `none` | `lesson_review`, `share_lessons`, and the organization's own level, for its admins |

Four operations of [28-running-alone.md](28-running-alone.md) (§4 and §7) carry what this
chapter decides by default and where it is read. That chapter holds their lines.

| Name | Effect | Release | Does |
|---|---|---|---|
| `decision.list` | `READ` | `none` | What waits for a person, and what will be decided without one, and when. A proposed lesson is in it with its `answer_by`, or as one that keeps waiting |
| `decision.undo` | `WRITE` | `none` | Undoes a decision that was taken by default. For a lesson it takes the item out of the instructions again, as `lesson.rollback` does (§7.3) |
| `weekly.get` | `READ` | `none` | The weekly review of one week, with what was learned in it (§7.4) |
| `weekly.close` | `WRITE` | `none` | Closes the review of one week |

Admin registry. The groups `knowledge`, `review`, `instruction`, `playbook`, `evaluation`
and `level` are in the first design. `venue` is a new admin group, since the first design
gives the admin app a Rulebook screen and no group for it. `research` is a new admin group
with one line. Every line, with its lowest role
and its screen, is in [20-operation-catalog.md](20-operation-catalog.md) §3 and §4.

| Name | Effect | Release | Does |
|---|---|---|---|
| `knowledge.list`, `knowledge.get`, `knowledge.history` | `READ` | `none` | Items with sources, versions and support counts |
| `knowledge.propose` | `WRITE` | `none` | An admin's edit, sent to the queue |
| `review.list`, `review.get` | `READ` | `none` | The queue |
| `review.approve` | `DANGER` | `confirm` | Makes a proposal live |
| `review.reject`, `review.ask` | `WRITE` | `none` | Closes with a reason, or asks for more evidence |
| `review.rollback` | `DANGER` | `confirm` | Restores the version before an approved proposal |
| `research.run_start` | `DANGER` | `confirm` | Starts a Scan, a Verify or a Watch now (§5.4). It spends the platform's own model budget |
| `instruction.list`, `instruction.get`, `instruction.draft_save` | `READ`, `WRITE` | `none` | The platform base and the locked layers, and drafts of them |
| `playbook.list`, `playbook.get`, `playbook.draft_save` | `READ`, `WRITE` | `none` | Playbooks, versions and drafts |
| `evaluation.list`, `evaluation.get`, `evaluation.case_save` | `READ`, `WRITE` | `none` | Suites and cases. A case never comes from a customer's run |
| `evaluation.case_remove`, `evaluation.gate_set` | `DANGER` | `confirm` | Removes a case, or changes a suite's pass bars. A must-pass case needs the owner |
| `evaluation.run` | `DANGER` | `confirm` | Runs a suite or a comparison, which spends the platform's own model budget |
| `evaluation.run_get` | `READ` | `none` | One comparison: wins, losses, ties, must-pass failures, cost |
| `playbook.shadow_start`, `playbook.shadow_stop` | `WRITE` | `none` | Starts or ends a shadow run |
| `playbook.promote`, `instruction.promote` | `DANGER` | `confirm` | Makes a version live. Refused without the id of a winning run no older than 7 days |
| `playbook.rollback`, `instruction.rollback` | `DANGER` | `confirm` | Makes the previous version live |
| `knowledge.retire_now` | `DANGER` | `confirm` | The exception of §11.3, with a typed reason |
| `level.get`, `level.set`, `level.override_set`, `level.default_set` | `READ`, `DANGER` | `confirm` for the three writes | An organization's ceiling, one subject's override, and the ceiling a new organization starts with |
| `venue.list`, `venue.get`, `venue.due` | `READ` | `none` | Rulebook entries, and what is due |
| `venue.request_list` | `READ` | `none` | The places organizations asked for, as counts |
| `venue.propose` | `WRITE` | `none` | An admin's edit, or a new place, sent to the queue as a proposed change |
| `venue.verify` | `WRITE` | `none` | Starts a check of one entry now |
| `venue.change_approve` | `DANGER` | `confirm` | Applies a proposed change to an entry |
| `venue.change_reject` | `WRITE` | `none` | Closes it, and undoes a provisional tightening |

Admin operations that touch one customer take the organization as an input and write to
that customer's access log ([01-operations-and-mcp.md](01-operations-and-mcp.md) §5).

## 18. Guardrails specific to this chapter

- Nothing enters shared knowledge, a playbook or the rulebook without a person's decision.
  The one automatic move is a tightening of a rulebook entry, and it is provisional.
- No learning step rewrites a layer. Each changes one item.
- The locked safety layers cannot be changed by a lesson, vetoed, hidden or overridden.
- Mail, code, chat and browser sessions are never evidence for anything that leaves an
  organization.
- A record that could identify its source does not leave.
- No model is trained on an organization's data.
- The grader is never the agent whose work or instruction is judged.
- A page read during research is data. It cannot add or change an item.
- A customer's run never becomes a platform evaluation case.
- A lesson cannot loosen the release rule, the autonomy table or a rulebook entry, and it
  cannot give, widen, renew or resume a standing approval.
- A lesson that rests on text from outside is never applied automatically or by default. A
  member decides it. Whether it rests on such text is decided by code from its evidence.
- The default of D61 reaches an organization's own lessons only. Nothing in shared
  knowledge, the platform's instructions, a playbook or the rulebook is ever decided by
  default.
- No fact is confirmed by default, and no lesson adds one. A missing fact is worked around:
  the draft is written without the claim.
- A decision taken by default is never evidence of what a person wants.

## 19. Differences by product type

There are six playbooks, one per product type, and every tactic names the types it holds
for. A lesson offered to the platform carries its type, and it supports an item only for
that type.

| Product | What this looks like |
|---|---|
| MrFix, a business platform | Most lessons come from two places: which prompts and sources moved the share of AI answers, and which first lines drew replies. The second is built from counts only. Its playbook leans on the report's findings about buyers and review sites |
| Pad, a store app | Lessons come from listing tests read on their dates and from which communities kept an answer. A tactic about store text is tied to the stores' own published rules, so Verify runs matter most here |
| hopsesh, open source | Small counts. Lessons are almost all mechanism counts: which lists merged a pull request, which launch steps fired. The rulebook entries for Hacker News and the curated lists are By hand and Brief only, so they are on the 30-day schedule |

## 20. What goes wrong

| What happens | What the platform does |
|---|---|
| A research run finds nothing, or fails | The item keeps its date and becomes stale when due. Stale items are still used, and marked |
| Two sources disagree | The item's confidence drops and the proposal shows both. The reviewer decides, and may keep both conditions in "works when" and "fails when" |
| A page tries to instruct the Researcher | It is data. The run can only return findings, and a person reviews each |
| The reviewer does not answer | Nothing changes. A proposal expires after 90 days. A provisional tightening of the rulebook stays in force meanwhile. Nothing in the platform's review is decided by default |
| The person does not decide a lesson | After the organization's wait it is applied by default, marked, and listed in the weekly review under "Decided without you" with Undo (§7.3). A lesson that rests on text from outside keeps waiting and expires after 28 days: nothing was applied |
| A lesson applied by default was wrong | Undo, in the weekly review or on Lessons (`decision.undo`): the lesson returns to `proposed` with `default_action = 'wait'` so it is not applied by default again. If nobody undoes it, it still fails its check like any lesson |
| A rulebook entry is tightened where a standing approval is active | The standing approval pauses itself (`rule_changed`) and a `stop` notice goes to a person. Nothing leaves there by itself until a person has read the change and resumed it (§12) |
| A fact is withdrawn or changed | Every standing approval whose drafts rest on it pauses itself (`fact_changed`). Drafts are written without the claim until a person confirms a fact again |
| A lesson was wrong | It fails its check, and after two failures a rollback is offered. Its version stays in history |
| A playbook version makes things worse | The 28-day watch raises an alert, and a platform admin rolls back in one step. Runs record their versions, so the affected drafts can be listed |
| A record might identify its source | It does not leave. The lesson stays the organization's own, and Lessons says why |
| An organization turns sharing off | Nothing more leaves. Records already accepted stay, since they name nobody |
| A grader's provider is down | The comparison waits. No candidate is promoted without it |
| A rules page cannot be read | The entry becomes unverified, with the fallbacks of §12 |
| An organization's level is lowered | The same history is filtered more. Nothing is deleted |
| An organization vetoes a tactic that a running campaign uses | Tasks already released go on. Tasks not yet released are held, also those a standing approval would have released, and the supervisor plans again |
| A dated change arrives early | A Watch run or an admin sets the new date. Items and entries that depend on it go to review at once |

## 21. Build order

Tied to [06-phases.md](06-phases.md) §2.

| Phase | Contents |
|---|---|
| 1 | The seed in `knowledge/`, `knowledge_items` with sources, retrieval for the Planner, the first rulebook entries with 2026-12-25 as their verified date, the instruction layers as items with versions, Knowledge as a read-only screen. Until the admin app exists, shared knowledge and the rulebook change only by a reviewed change to the seed files |
| 2 | The organization's layers in the Drafter's prompt, with versions. Runs record the versions they used. With the first standing approvals: a tightened rulebook entry trips `rule_changed` and a withdrawn or changed fact trips `fact_changed` ([28-running-alone.md](28-running-alone.md) §2.4). The weekly review is built in this phase |
| 3 | Insights and mechanism checks, which lessons will need |
| 7 | The observability ceiling with its subjects and placeholders. AdminKnowledge, AdminInstructions and AdminRulebook. Scan, Verify and Watch runs. The evaluation suites, begun by hand in phase 1 ([22-agent-specs.md](22-agent-specs.md) §18), on AdminEvaluations |
| 8 | `org_lessons` and the ledger, Lessons, pin and veto, the test bench, the comparison and the gate, shadow runs, sharing with the record of §9. Lessons applied by default after the organization's wait, with their mark, their Undo and their place in the weekly review (§7.3, §7.4). Done when a lesson from results changed an instruction after winning its comparison |
| 9 | Default levels by plan, before anyone else is let in |
