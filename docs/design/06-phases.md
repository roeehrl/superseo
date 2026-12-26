# 06 — Phases, first tests and open decisions

Everything is **Proposed**, except the decisions listed in §3. The questions that wait for
the owner are at the end of §3. The owner is the only user until the lawyer's audit (D29), so
the first phases are built for one organization with the tenancy already in place.

## 1. Test before building on them

The research left six points that are cheap to settle directly. A seventh comes from this
design.

| # | Test | What depends on it |
|---|---|---|
| 1 | Can a personal Google app hold the restricted mail-reading scope? | Phase 4 |
| 2 | Do campaign values in a Play Store referrer reach the Console's campaign dimensions? | Attribution for store apps |
| 3 | How does the container image store cookies, and does a copied profile stay readable? | The browser broker |
| 4 | How does each target MCP client behave on `pending_approval`, and on a long `wait`? | The release flow over MCP |
| 5 | How often is the platform's browser challenged on each site it must read, from the cloud and from a home address? | Cloud or runner by default |
| 6 | Does the Search Console API return clicks under its AI scope? | AI visibility numbers |
| 7 | Does the dial-out runner carry the automation channel and a live view well enough over one connection? | The runner |

The test plans are in [26-testing.md](26-testing.md) §12. Chapters 11 and 12 (§13 of each) add
three smaller checks: the lowest App Store Connect role that reads listings and reviews,
whether a GitHub App with Administration at read level gets traffic, and whether a small tap
shows in Homebrew's public files.

## 2. Phases

Each phase ends with something the owner uses on real products. The connector grows with
every phase, since a feature is not done until its route has a registry line.

| Phase | Contents | Done when |
|---|---|---|
| 0. Foundation | The server and addresses of [00-overview.md](00-overview.md) §6, the repository, the provider interface with the Anthropic and Gemini adapters, the string catalog with English as its one locale, the API pipeline, tenancy with its isolation test, sign-in, the event hub, the registry with the parity test, the main MCP server through build steps 1 to 4, the first admin routes with the `ops` command-line tool ([25-running-it.md](25-running-it.md) §5), the screen list | A coding agent signs in with OAuth, lists operations and creates a product. The parity test is in the build |
| 1. Understand and plan | Products and sources, the GitHub App, daily collection of GitHub traffic and package downloads (GitHub keeps 14 days), the learner, researcher, auditor and planner, reading by web search and plain fetching, the knowledge base seeded from the report, the first rulebook entries, chats, the run timeline | MrFix, Pad and hopsesh each have a profile and a plan with reasons (D51) |
| 2. Draft and follow through | Campaigns, the daily queue, the orchestrator, the drafter and reviewer, the guardrails, approvals, placements by hand, tagged links, reminders, push notifications, the phone app | The owner works the queue for two weeks, from the app and from a coding agent |
| 3. Measure | Connections and collectors for Search Console, Analytics, the rest of GitHub, both stores and the Chrome Web Store, an early cloud browser for the open web only, samples of search results and of AI answers read with no sign-in or through an engine's API ([10-engine-ai-answers.md](10-engine-ai-answers.md) §13), the listener and the analyst, insights and revisions | Each product has its funnel, and one revision was proposed from data |
| 4. Outreach | The Gmail connection, leads, sequences with `person` release, the sorter, the inbox, suppression, mail health | One small hand-approved list was mailed, and the replies were handled |
| 5. Browser | Signed-in sessions in the cloud, the vault, hand-offs, recordings, the operator, screen-only numbers, signed-in sampling of AI answers, then the runner, with the setting of where each account runs and the fall-back to the cloud when the runner is off (D58) | A screen-only number is collected on its schedule, a signed-in write went out after a release, and signed-in work went on with the runner switched off |
| 6. Show the work | Build steps 6 to 9: views, the agent bar, marks, reading, show hints | A coding agent's work is followed live in the open tab |
| 7. Admin | The admin app, which takes over from `ops`, and its MCP server, the AI screen, observability levels, the knowledge review queue, kill switches, "View as" | A second organization runs at a lower level than the owner's |
| 8. Learning and power tools | The learning ledger with comparisons, the remaining power-user screens, own subagents, the organization's own MCP data source | A lesson from results changed an instruction after winning its comparison |
| 9. Open to others | Billing through NimerPay, plans and limits, Google's verification for the mail scope or the self-hosted route | After the lawyer's audit |

Posting through an official API can be added to phase 2 for the networks whose default is
API. Posting through the browser waits for phase 5.

The guidelines advise starting the page work with the app people look at more. That is the
main app, so phase 6 comes before the admin app gets its bar.

## 3. What the owner decided, and what is still open

Decided on 2026-12-25, after the first version of this design was read:

| Decision | What |
|---|---|
| D32 | Three call tools split by effect, where the guidelines have one |
| D33 | `confirm: true` inside the platform, and a person's approval in the app for anything that goes out in the user's name, for billing changes and for deleting data |
| D34 | Credentials, issuing tokens, enrolling a runner, changing members and roles, and giving an approval stay out of an agent's reach. Exporting data is an ordinary operation |
| D35 | Screen reading: content in the main app, labels only in the admin app |
| D36 | The phone apps take no part in steering, marks or reading at first |
| D37 | InAction's stack, on Hetzner |

Decided later the same day, when the owner closed the remaining decisions as recommended:

| Decision | What |
|---|---|
| D38 to D44 | The other seven MCP decisions: two servers, parity with named exceptions, login levels and lifetimes, one organization per login, pairing with no prompt, Stop pauses the showing only, `checkpoints` by default |
| D45 | Any member may approve a release, and an organization can narrow it |
| D46, D47 | Every change the research proposed, and the working assumptions, billing through NimerPay among them |
| D48 | Four observability presets, support access shown in the customer's access log, chats private by default, no reading of sign-in codes from the mailbox |
| D49 | The phase plan in §2, starting with one store app, one open-source project and one business product |

Decided after that:

| Decision | What |
|---|---|
| D50 | Several model providers behind one interface, starting with Anthropic and Gemini, a (provider, model) route per task, and a decision model |
| D51 | The first products: MrFix, Pad and hopsesh |
| D52 to D54 | Closed source in a private repository, internal use for now, the domain `superseo.codonic.dev` |

Deferred by the owner (D53): pricing and plans, the brand, and whether the runner's source is
published. The app is in English with locale support from the start (D55).

Decided last: the hosting of [00-overview.md](00-overview.md) §6 (D56), and that the model for
each task is tuned as the system is built and observed, with no list fixed in advance (D57).
And that signed-in browser sessions run in the cloud as well as on the owner's runner,
already in the internal phase, so that the work goes on when the local machine is off (D58).
This was question 1 of the list below. The recommendation was the runner only, and the owner
decided the other way. The design that follows from it is in
[04-connections-and-browser.md](04-connections-and-browser.md) §7.1 and
[24-security.md](24-security.md) §10 and §11.

Two questions wait for the owner. Each has a recommendation. The chapters are already
written to the recommendation, and they change if the owner says otherwise. They keep their
numbers, 2 and 3: question 1 was decided by D58 and is no longer in the list.

| # | Question | Recommended | Where it shows |
|---|---|---|---|
| 2 | May an agent ever resume a mailbox, or lift a do-not-contact entry? | Never. A mailbox that paused itself is resumed only by the person whose mailbox it is or by an organization owner, and an entry is lifted only by an admin. An agent may pause a mailbox and add an entry. Both lines are `agents: never`, as two rows added to the named exceptions of D34 | [20-operation-catalog.md](20-operation-catalog.md) §6, [14-engine-outreach.md](14-engine-outreach.md) §4.4 and §7 |
| 3 | Should saving a newer version of a draft cancel an open approval request? | No. The request stays bound to its exact version and fingerprint, and says that a newer version exists. Asking for approval of the newer version withdraws it. An unfinished edit that fails a check then does not destroy a valid request, and the approver still sees the exact text that would leave | [21-state-machines.md](21-state-machines.md) §6 |

The companion file on marks and overlays has not been supplied. InAction's implementation is
the reference meanwhile.
