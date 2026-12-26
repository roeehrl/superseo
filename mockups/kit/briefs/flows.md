# Group `flows`: how the work moves

Folder `mockups/screens/flows/` (and your generator in `mockups/flowgen/`). Page `flows`,
shell `raw`. Read `mockups/kit/DIAGRAMS.md` first and follow it exactly: these are diagrams on
a design canvas, built from separate placed elements.

Ten diagrams. Each one must be correct against the design documents (`docs/design/`), clear at
a glance, and handsome. Rows read left to right. Colour says who acts: an agent, a person, the
platform, the outside world. Every diagram has a title, one line under it, and a legend.

| name | title | row | order |
|---|---|---|---|
| FlowLoop | The loop: from a product to its results and back | How the work moves | 1 |
| FlowOnboarding | Registering a product | How the work moves | 2 |
| FlowDraftToPlacement | From a task to a live placement | How the work moves | 3 |
| FlowRelease | How a release happens | How the work moves | 4 |
| FlowOutreach | Email outreach | How the work moves | 5 |
| FlowBrowser | A browser session and its hand-off | How the system does it | 11 |
| FlowAgentSignIn | A coding agent connects and shows its work | How the system does it | 12 |
| FlowSampling | Sampling AI answers | How the system does it | 13 |
| FlowLearning | How the platform learns | How the system does it | 14 |
| FlowArchitecture | The system | How the system does it | 15 |

Sources for each:

- **FlowLoop**: `03-agents.md` section 3. Understand, Plan, Campaigns, Daily queue, Follow
  through, Measure, Revise, and back to Plan. Under each stage, what it produces. Mark where a
  person decides.
- **FlowOnboarding**: `03-agents.md` sections 2 and 3, `05-apps.md`. Register (links), the
  Learner reads, a proposed profile with questions, the person confirms, the Planner proposes
  a plan with reasons, the person accepts or disputes each item, connections, the first daily
  queue.
- **FlowDraftToPlacement**: `03-agents.md` sections 5 and 6, `04-connections-and-browser.md`
  section 4. A task is queued (by the Planner or the Listener). The Drafter writes a draft, or
  for a brief-only place a brief. The eight checks in order. A flag goes back. The person
  approves the exact text. Then the route decides: API, Browser, or By hand. Each ends in a
  recorded placement, the Listener checks it is live, and the numbers are collected.
- **FlowRelease**: `01-operations-and-mcp.md` sections 1, 3 and 4. Three callers (the page, a
  platform agent, a coding agent) reach one route. By effect and release: `READ` runs,
  `WRITE` runs, `DANGER` inside the platform needs `confirm: true`, and release `person` is
  stored as a request: the caller gets `pending_approval` with a link, the person approves in
  the app under their own signed-in session, bound to the exact payload, the job runs, an
  event is written, and `superseo_wait` returns. Show the refusals.
- **FlowOutreach**: `04-connections-and-browser.md` section 6, `03-agents.md`. Leads are found
  from public information and qualified. A sequence is drafted and checked. A person releases
  it once, with its caps and dates. It sends within the caps. A reply stops it. The Sorter
  classifies the reply: interested (an answer is drafted, a person approves it), not now,
  unsubscribe (applied at once to the do-not-contact list), bounce (counts toward the level
  that pauses the mailbox).
- **FlowBrowser**: `04-connections-and-browser.md` sections 7 and 8,
  `docs/brainstorm/08-browser-control.md`. A task needs a browser. The broker starts a session
  on the runner with a private copy of the signed-in profile. The Operator acts inside its
  allow-list. A write inside a signed-in scope needs a person's release; outside one it passes
  the guardrails and is recorded. A sign-in code or a challenge: hand-off, the person takes
  over, hands back. The session ends and the recording is kept.
- **FlowAgentSignIn**: `01-operations-and-mcp.md` sections 5 to 8 and 11, and the guidelines.
  The agent adds the server. OAuth 2.1 with PKCE. The approval page: organization and level.
  A token bound to one organization. The catalog, then calls. Each answer carries `show`
  hints. The person's open page pairs with the agent: the bar, the marks. Stop and Disconnect.
- **FlowSampling**: the research (`research_notes/geo_ai_answers.md`,
  `analytics_measurement.md`). A prompt set from real queries. Every 28 days, each prompt is
  run 8 times on each engine through the consumer interface. Each answer is read: is the
  product named, named first, which sources are cited. Samples are stored. The share is
  computed with its range. The Analyst reads it and proposes tasks.
- **FlowLearning**: `03-agents.md` section 9. Results, an insight, a lesson in the ledger for
  this organization, applied to the organization's layer, proposed for the platform with
  nothing that identifies the organization, the admin's knowledge review, the evaluation gate,
  a new playbook version, and the way back (rollback).
- **FlowArchitecture**: `00-overview.md`. The two apps, the API with its one pipeline, the two
  MCP servers, the worker, the database, the cache, file storage, the browser broker, the
  runner on the customer's machine, the model providers behind one interface, the outside
  providers, and the event hub.
