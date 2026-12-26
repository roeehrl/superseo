# 01 — Operations and the MCP servers

How everything the platform can do is reached, by a person in the page, by a person's coding
agent, and by the platform's own agents. This file applies the owner's
[MCP guidelines](../guidelines/mcp-server-guidelines.md) to SuperSEO. Section numbers written
as G3 or G12 point into the guidelines. Everything is **Proposed** unless marked.

## 1. One pipeline, three kinds of caller

Every route runs through the same steps: identify the caller, set the database session,
check the role, run the handler, filter the answer by observability level, write the audit
row, publish the event.

| Caller | Who it is | How it calls |
|---|---|---|
| A person | A member of an organization, in the page or the phone app | HTTP with their session |
| A person's agent | An MCP client approved by that person. It works at the lower of the approved level and the person's role today (G5.1) | A tool builds an internal request and runs it through the same pipeline in-process (G2) |
| A platform agent | The organization's orchestrator, a product's supervisor or a subagent. It is a system caller of one organization with the role its agent type is given | The worker makes the same in-process call |

No tool and no agent opens the database, the queue or a provider by itself. The audit row
names both identities where there are two: the member's name "via MCP" with the client's
name, or "supervisor of Pad, run 8f2".

## 2. The operation registry

One line per route, in `packages/api-contract`, next to the route's schema. Parameters, body
and required role are read from the route table when the server starts (G3).

| Field | Meaning |
|---|---|
| `name` | `group.verb`, such as `draft.save` or `outreach.sequence_start` |
| `effect` | `READ`, `WRITE` or `DANGER` |
| `sentence` | One sentence an agent can choose by |
| `release` | `none`, `confirm` or `person` (§3). Derived from the effect unless the line says `person` |
| `agents` | `yes`, or `never` with the screen where the person does it (§4) |
| `show` | The screen and parameters where the work and its result are seen (§11) |
| `subject` | The observability subject the answer belongs to, if any ([05-apps.md](05-apps.md) §4) |

Groups in the main registry:

| Group | Covers |
|---|---|
| `org`, `member`, `billing`, `settings` | The organization, its people, plan, autonomy table, per-site route overrides, observability switch |
| `product`, `source`, `fact`, `audience` | Registered products, their links and repositories, the fact sheet and never-say list |
| `plan`, `campaign`, `task`, `queue` | Plans, plan items with their reasoning, campaigns, the daily queue |
| `draft`, `approval`, `placement`, `link` | Drafts and versions, releases, what was posted and where, tagged links |
| `venue`, `account` | The rulebook as the organization sees it, connected accounts and their standing |
| `store`, `asset` | Store listings, tracked terms, reviews and listing experiments. Images, videos and captures. Both added by [11-engine-stores.md](11-engine-stores.md) |
| `lead`, `thread`, `outreach`, `suppression` | The CRM, mail threads, sequences, the do-not-contact list |
| `metric`, `sample`, `insight`, `revision` | Collected numbers with lineage, rank and AI-answer samples, insights, proposed revisions |
| `connection`, `browser`, `runner` | Provider connections, browser sessions and recordings, runners |
| `agent`, `run`, `instruction`, `knowledge`, `lesson`, `budget` | Agent roles, runs and steps, instruction layers, the knowledge browser, the learning ledger, costs |
| `chat` | Threads and messages with the orchestrator and the supervisors |
| `notification`, `event`, `file` | Notifications, the event cursor, downloads |
| `mcp`, `gui` | Agent logins, the screen list, views and intents |

The admin registry is separate, over the admin route table: `customer`, `approval`, `plan`,
`switch`, `level`, `provider`, `model`, `price`, `evaluation`, `instruction`, `playbook`,
`knowledge`, `review`, `research`, `venue` (the rulebook, added by [16-knowledge-and-learning.md](16-knowledge-and-learning.md) §17), `connector`, `job`, `worker`, `kill`, `runner`, `abuse`, `support`, `staff`, `audit`, `release`, `mcp`, `gui`.
Five of them were added when the admin screens were specified
([18b-screens-control-and-admin.md](18b-screens-control-and-admin.md) §7): `approval`, where
the platform owner approves a `person` line of this registry, `research`, `worker`, `staff`
for the platform's own team, and `mcp` for agent logins on the admin server and the admin
registry itself.

Routes a plain call cannot carry go in the second list with the tool that covers each (G3):

| Route | Covered by |
|---|---|
| The event stream | `superseo_watch` |
| Downloads: exports, screenshots, recording frames | `superseo_file` |
| The live browser view | `superseo_file` for a current frame. The stream itself is a named exception: it is watched in the page |
| Chat streaming | `chat.send` answers with a run id, and `superseo_wait` returns the reply |

## 3. Three strengths of release  (mixed)

**Decided** (D33): the three strengths in this table, for every caller alike. A platform
agent's send stops at `pending_approval` just as a coding agent's does, so a coding agent
cannot send email by itself. This replaces the two-step token of the earlier notes, and it
answers the guidelines' decision 5.

| `release` | Used for | What happens |
|---|---|---|
| `none` | `READ` and ordinary `WRITE` | Runs |
| `confirm` | `DANGER` that stays inside the platform: deleting a product, pausing all agents, discarding a campaign, starting a paid collection. Also what the platform does outside under its own name: opening a pull request on the customer's own repository, a browser write outside any signed-in scope | Needs `confirm: true`. The server's instructions tell the agent to ask the person first unless they asked for exactly that (G4) |
| `person` | Anything that goes out in the user's name: an email or a sequence, a post or comment submitted by the platform, any browser write inside a signed-in scope. Also billing changes and deleting an organization's data | The call stores an approval request and answers `pending_approval` with its id and a link. A person approves in the app, by a push notification, or on the approval page, under their own signed-in session. Then the work runs |

**Proposed** rules for an approval:

- The request holds the exact payload: recipient or venue, account, route and the final text.
  The person is shown that payload, never an agent's summary of it. The approval stores a hash
  of it, and the sender refuses anything whose hash differs.
- A sequence, or a batch of drafts, can be approved once with its caps and dates.
- `approval.get` and `superseo_wait` report the state. `approval.cancel` withdraws it.
- An approval expires, by default after 7 days, and a changed draft needs a new one. Saving a
  newer version does not cancel an open request: the request stays bound to its exact version
  and says that a newer one exists, and asking for approval of the newer version withdraws it
  ([21-state-machines.md](21-state-machines.md) §6).
- A client's own prompt is welcome as a second layer and is never the record.

## 4. Named exceptions to parity  (Decided, D34)

Each has a registry line with `agents: never`. The tool answers with the reason and the link
to the screen (G4, "credentials never go to an agent"). The last two rows are not part of the
decision. The hand-off row follows from the browser notes, where such a step is held for the
user. The mailbox row is **Proposed**, and the owner is asked to confirm it
([06-phases.md](06-phases.md) §3).

| Operation | Why |
|---|---|
| Connecting a provider account, and granting it permissions | It is a credential hand-over in the provider's own pages |
| Entering or changing a sign-in secret for the browser vault | Credential |
| Enrolling a runner | A one-time code that grants a machine access |
| Issuing an API token, approving an agent's login | Grants power |
| Inviting or removing a member, changing a role | Grants power |
| Giving an approval | §3 |
| Typing in a hand-off: a CAPTCHA, a device approval, a passkey | It needs the person, in the live browser view |
| Resuming a mailbox, and lifting a do-not-contact entry | These two guards stop mail that should not leave. An agent may pause a mailbox and add an entry, and may never undo either ([14-engine-outreach.md](14-engine-outreach.md) §4.4 and §7) |

Everything else the page can do, an agent can do:

- Reading members, billing state, connection health, the vault's list of entries without
  their values, and the log of agent logins are ordinary `READ` operations.
- Exporting the organization's data is an ordinary operation.
- Changing billing and deleting data are operations an agent can ask for. They wait for a
  person's approval (§3).

## 5. Two servers

SuperSEO has two apps with different people, so it has two servers (G1). They share the
`packages/mcp` library and nothing else.

| | Main server | Admin server |
|---|---|---|
| Address | `/mcp` on the main API host | `/mcp` on the admin API host, reachable only where the admin app is |
| Tool prefix | `superseo_` | `superseoadmin_` |
| Sign-in | The main app's session and approval page | The admin app's session and approval page |
| Tokens | Bound to this server and to one organization | Bound to this server. A main token is refused, and the reverse |
| Levels | Read only, Operate, Administer | Read only, Administer |
| Login life | 30 days, renewing. Administer: 8 hours | 8 hours |
| Audit | The organization's audit log and access log | The platform audit log, and the customer's access log whenever a customer is named |
| Agent bar | Names the agent | A different colour, and says "administering" |

- The main server's tools, instructions and refusals never mention admin operations. Where
  something is done by the platform team, the refusal says "ask SuperSEO support".
- Admin tools that touch one customer take the organization as an explicit input.
- "View as" is never offered to an agent. The walls hold for agents as for people: no admin
  operation returns mailbox contents, repository code, chat history, browser sessions or
  secrets.
- Ids travel between the two, so a staff agent connected to both can carry a task across.
- There is no gateway over both.
- Each server has a switch, `MCP=off`, and refuses requests from a foreign `Origin` (G2).

## 6. Tools

**Layer 1 reaches everything.**

| Tool | Does |
|---|---|
| `superseo_operations` | The catalog: by group, by words, and one operation's exact input schema |
| `superseo_read` | Runs a `READ` operation by name |
| `superseo_write` | Runs a `WRITE` operation by name |
| `superseo_act` | Runs a `DANGER` operation by name. Needs `confirm: true`, or answers `pending_approval` |

**Decided** (D32). The guidelines use one call tool. There are three here because the
assistant directories reject a tool that mixes safe and unsafe operations and require a truthful read-only or
destructive mark on each tool (research finding 16). A token at the Read only level is not
shown the other two. This is the one place the design departs from the guidelines.

**Layer 2 is the common work.**

| Tool | Does |
|---|---|
| `superseo_overview` | Who you are, the organization, your level, the products, what is running, what waits for a person, today's queue in brief |
| `superseo_queue` | Today's tasks for the person, with each task's draft, venue rules and link |
| `superseo_product_register` | Registers a product from its links and starts the learning run |
| `superseo_guide` | The rules for authoring: a venue's rulebook entry, its text tier, the fact sheet, the never-say list, allowed values |
| `superseo_draft_save` | Dry run through the guardrails, returning the problems, then the save |
| `superseo_release_request` | Sends an approved-ready draft, email or sequence for a person's approval |
| `superseo_placement_record` | Records that the person posted by hand, with the address, so tracking starts |
| `superseo_ask` | Sends a message to the orchestrator or a supervisor, and returns the reply |
| `superseo_trace` | A run as a compact tree, filtered by the organization's observability level |
| `superseo_wait`, `superseo_watch` | §8 |
| `superseo_file` | Downloads and images |
| `superseo_gui`, `superseo_gui_show`, `superseo_gui_state`, `superseo_gui_mark`, `superseo_open_gui` | §11 |

The admin server has `superseoadmin_overview`, `_operations`, `_read`, `_write`, `_act`,
`_wait`, `_watch`, `_file` and the five show tools. Workflow tools are added there as the
admin app's common jobs become clear.

Rules for every tool, from G4:

- It lists the operations it uses, and a test checks that they exist.
- Answers have a default size and a hard limit, and say how to narrow the call when cut.
- A refusal carries the reason, the level or role needed, the wrong field and the next step.
- Text from outside, such as a lead's reply, a forum thread or a page, is returned in named
  fields apart from the server's own guidance, and labelled as data.
- Tools that act inside someone else's web app through the browser are kept out of any tool
  set submitted to a public directory (research finding 16).

## 7. Signing in

| Topic | Design |
|---|---|
| Flow | OAuth 2.1, authorization code with PKCE, served by the API. Protected-resource metadata is published, and only tokens issued for this server are accepted |
| Client registration | Both the Client ID Metadata Document and dynamic registration, because clients differ |
| Approval page | Uses the person's existing session, asks for nothing typed, cannot be framed. Shows the client's name and return address, the organization picker, and the levels. Never offers a level above the person's own, and never preselects the highest |
| Organization | Chosen on the approval page and bound into the token. It is never a tool parameter. A person in two organizations approves twice |
| Levels | Read only: `READ`. Operate: also `WRITE` and `DANGER` that a member may do. Administer: also the organization's settings, for its admins only |
| Tokens | Short access tokens, rotating refresh tokens, and the login ends when a used refresh token comes back. Only hashes are stored |
| API tokens | For scripts: made on AgentLogins with a level and an expiry, shown once |
| Agent logins | A screen listing each login with its client, level, last use and an End button |
| Protocol | Revision 2026-07-28, with no protocol session. Handles such as run ids and approval ids are authorized on every call |

The person's browser session is not kept alive by their agent's activity (G7).

## 8. Work that takes time

Almost everything an agent starts here takes time: a learning run, an audit, a collection, a
browser session, an approval that waits for a person.

- A write answers at once with a run, job or approval id and a state.
- `superseo_wait` holds for up to 50 seconds and returns the state, the result and the last
  progress lines. It follows runs, jobs, approvals and hand-offs alike.
- `superseo_watch` returns the next events from a cursor: runs finished, approvals asked and
  given, hand-offs, alerts, replies from leads, new opportunities. A cursor older than the
  kept window answers "missed: read the state again".
- **One hub.** Every change writes a row to an `events` table in the same transaction, with a
  rising number per organization. A dispatcher publishes it through Redis. The page's stream,
  `superseo_watch`, progress on held calls and push notifications all read that one source.
  The cursor is the event number, and events are kept for 14 days.
- An organization can also have its events sent to an outside address, a webhook
  (`event.webhook_save`). The addresses are rows of `webhooks` and each try is a row of
  `webhook_deliveries` ([27-data-model-full.md](27-data-model-full.md) §17).
- **When a delivery fails** (Proposed). A delivery that fails is tried 12 times over 24
  hours, with growing gaps. A try fails when the address does not answer within 10 seconds
  or answers with anything but a success. From the first failed try the webhook is shown as
  `failing`. When one delivery has failed all 12 times, the webhook pauses itself and the
  person who made it is told, with the last answer the address gave. Nothing more is sent
  to it. Resuming is by a person: an admin calls `event.webhook_resume`, on Data. Sending
  then starts with the next event. What was missed is not sent in a burst: it is read with
  `event.list` from the last event number that arrived, inside the 14 days that events are
  kept. The events are `webhook.failing`, `webhook.paused_itself` and `webhook.resumed`
  ([21-state-machines.md](21-state-machines.md) §25).

## 9. Safety and limits

- Idempotency keys on every write, so a retried call does not act twice. A key is stored with
  its answer in `idempotency_keys`, in the transaction of the write, for 24 hours
  (**Assumed**; [27-data-model-full.md](27-data-model-full.md) §17).
- Rate limits per login and a ceiling on answer size.
- A call log with who, level, client, tool, operation, outcome and time, including refused
  calls. No bodies.
- Secrets are removed in the route, before a tool sees the answer.
- Tool annotations are hints. Enforcement is the role check in the route.
- The observability level is applied in the route too, so a hidden block reaches an agent as
  the same labelled placeholder the page shows.

## 10. Keeping the servers from falling behind

One test per server, run on every change. It fails when:

- a route has no registry line, or a line names a route that is gone;
- the front end's source calls an API address that has no line;
- a tool names an operation that does not exist;
- a `never` line has no screen to point to, or a `person` line can run without an approval;
- a screen in the screen list cannot be opened by the show tool, or the committed manifest
  differs from the list;
- the two servers' conventions differ, or a main-server text mentions an admin operation.

Tool tests run each tool against the real routes with a test database: the happy path, each
refusal, each level, that `DANGER` without `confirm` does nothing, and that a second
organization's token sees nothing. The rule for contributors is the guidelines' own: a feature
is not done until its route has a line, and the test is never weakened to pass.

## 11. The page: showing the work

Built for the web build of each app. **Decided** (D36): the phone apps do not take part at
first. They show the same live updates, with no steering, marks or reading.

| Piece | Design |
|---|---|
| Screen list | `apps/app/src/gui/screens.ts` and `apps/admin/src/gui/screens.ts`. Each entry has a stable name, an address pattern, a sentence, its parameters with types and allowed values, and who may open it. Navigation is derived from it, and a test checks the Expo route tree against it. A manifest with a hash is generated into `api-contract` |
| View state | Filters, the selected record, tabs and ranges are address parameters |
| Unsaved edits | One signal, raised by the draft editor, the instruction editor and every form |
| Work the page did not start | The page listens to the hub. A run's state comes from the run, never from the button. Running work has an address: the run timeline with the run selected, or the queue |
| Views and intents | As G11: a tab registers a view, an agent links to the same account's focused tab with no prompt, and intents are `show`, `mark`, `clear` and `look`. The page acts only after the backend accepts its answer. Sign-in pages, the approval page and the live browser view never register a view |
| Agent bar | Cannot be covered or closed. Names the agent and what it is doing, with Stop, Resume, Disconnect and the showing level. Stop pauses the showing in that tab and the work goes on |
| Show hints | Each registry line may name its `show` screen. Every tool result carries `show.while`, `show.result` and `show.link`, built in one place |
| Showing level | `off`, `result`, `checkpoints` or `steps`, per account and app, `checkpoints` by default |
| Marks | The shapes, anchors and limits of G13. Controls carry test ids |
| Reading | **Decided** (D35): content in the main app, controls only in the admin app. Never a password field, a chosen file or HTML |

An approval is never given through the page by an agent: `show` can bring the person to the
approval, and only the person's own click approves it.

The platform's own agents are shown the same way. A run started by a supervisor appears in
the run timeline as it happens, because it publishes to the same hub.

## 12. Build order

The guidelines' nine steps, in SuperSEO's terms. The phase plan is in
[06-phases.md](06-phases.md).

| Step | Contents |
|---|---|
| 1 | The main endpoint, off by default. In-process route calls as the caller. API tokens |
| 2 | The registry with effects and release, the catalog and the three call tools, the parity test |
| 3 | OAuth with the approval page, levels and the organization picker. Agent logins, the audit form, the call log |
| 4 | The event hub, wait and watch, the overview, approvals as `pending_approval`, the first workflow tools, the instructions |
| 5 | The admin server, with its own sign-in |
| 6 | The screen list, state in the address, the unsaved-edits signal, pushed updates |
| 7 | Views, links, `show`, state, the agent bar, the show tools |
| 8 | Marks, then reading |
| 9 | Show hints on operations, the level setting, the instructions block |
