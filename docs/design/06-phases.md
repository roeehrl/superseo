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
| 0. Foundation | The server and addresses of [00-overview.md](00-overview.md) §6, the repository, the provider interface with the Anthropic and Gemini adapters, the string catalog with English as its one locale, the API pipeline, tenancy with its isolation test, sign-in, the mail-sending service for the platform's own email (sign-in links now, and the notices of phase 2), the event hub, the registry with the parity test, the main MCP server through build steps 1 to 4, the first admin routes with the `ops` command-line tool ([25-running-it.md](25-running-it.md) §5), the screen list | A coding agent signs in with OAuth, lists operations and creates a product. The parity test is in the build |
| 1. Understand and plan | Products and sources, the GitHub App, daily collection of GitHub traffic and package downloads (GitHub keeps 14 days), the learner, researcher, auditor and planner, reading by web search and plain fetching, the knowledge base seeded from the report, the first rulebook entries, chats, the run timeline | MrFix, Pad and hopsesh each have a profile and a plan with reasons (D51) |
| 2. Draft and follow through | Campaigns, the daily queue, the orchestrator, the drafter and reviewer, the guardrails, approvals, placements by hand as optional work, tagged links, the phone app. Posting through an official API on the networks whose default is API. With it, everything that lets the platform work alone ([28-running-alone.md](28-running-alone.md)): standing approvals of kind `post_api` and `reply_api` with their trips, the second reader (`reviewer.second`), decisions taken by default after the wait (D61), "Runs alone until" (`queue.runway_get`), the weekly review, and the notifier: three urgencies, in-app notices, push, email, the digest, nudges, the backup person and "Leave it until" ([05-apps.md](05-apps.md) §6) | The owner works the queue for two weeks, from the app and from a coding agent. Then the platform works for a week with the owner away: posts go out under a standing approval, a trip pauses one and reaches the owner by push and by email, and one weekly review closes the week |
| 3. Measure | Connections and collectors for Search Console, Analytics, the rest of GitHub, both stores and the Chrome Web Store, an early cloud browser for the open web only, samples of search results and of AI answers read with no sign-in or through an engine's API ([10-engine-ai-answers.md](10-engine-ai-answers.md) §13), the listener and the analyst, insights and revisions. The stores' API route for listing text and review replies, with standing approvals of kind `review_reply` and `listing_change` ([11-engine-stores.md](11-engine-stores.md) §13). A connection that will lapse is counted in "Runs alone until" | Each product has its funnel, and one revision was proposed from data |
| 4. Outreach | The Gmail connection, leads, sequences with `person` release, the sorter, the inbox, suppression, mail health. Standing approvals of kind `email_first` and `email_answer`, with the trip `mail_health`. The rule that reads a sign-in code from the connected mailbox (D62) | One small list was mailed after a person approved it, and the replies were handled. Then new people who match an audience rule were written to under a standing approval, inside its caps |
| 5. Browser | Signed-in sessions in the cloud, the vault, hand-offs, recordings, the operator, screen-only numbers, signed-in sampling of AI answers, then the runner, with the setting of where each account runs and the fall-back to the cloud when the runner is off (D58). Sign-in codes typed by the broker from an authenticator secret in the vault, and sessions kept alive (D62). The switch "Let the platform post here as me" for the four by-hand sites, with standing approvals of kind `browser_post` (D60), and of kind `directory_form` | A screen-only number is collected on its schedule, a signed-in write went out after a release, and signed-in work went on with the runner switched off. A sign-in that asked for an authenticator code went through with nobody there |
| 6. Show the work | Build steps 6 to 9: views, the agent bar, marks, reading, show hints | A coding agent's work is followed live in the open tab |
| 7. Admin | The admin app, which takes over from `ops`, and its MCP server, the AI screen, observability levels, the knowledge review queue, kill switches, "View as". Standing approvals as counts for each organization, and the notifier's health | A second organization runs at a lower level than the owner's |
| 8. Learning and power tools | The learning ledger with comparisons, the remaining power-user screens, own subagents, the organization's own MCP data source. Lessons that do not rest on text from outside are applied after the wait when nobody answers (D61) | A lesson from results changed an instruction after winning its comparison |
| 9. Open to others | Billing through NimerPay, plans and limits, Google's verification for the mail scope or the self-hosted route | After the lawyer's audit |

Posting through an official API is built in phase 2 for the networks whose default is API.
It is the first thing that leaves in a person's name, so standing approvals, the second
reader and the notifier are built with it: from the first phase in which anything goes out,
the platform can go on without a person and can reach one. Each other kind of standing
approval arrives with the phase of its route: the stores in phase 3, email in phase 4, the
browser in phase 5. Posting through the browser waits for phase 5.

The guidelines advise starting the page work with the app people look at more. That is the
main app, so phase 6 comes before the admin app gets its bar.

## 3. What the owner decided, and what is still open

Decided on 2026-12-25, after the first version of this design was read:

| Decision | What |
|---|---|
| D32 | Three call tools split by effect, where the guidelines have one |
| D33 | `confirm: true` inside the platform, and a person's approval in the app for anything that goes out in the user's name, for billing changes and for deleting data. Amended by D59: for what goes out, the approval may be a standing one, given once for a scope |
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
| D48 | Four observability presets, support access shown in the customer's access log, chats private by default, no reading of sign-in codes from the mailbox. That last part was replaced by D62 |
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

Decided on 2026-12-26, after the owner read the whole design and said that it had become too
dependent on a person, so that it would feel like something that needs babysitting: the
platform should be able to do its tasks and work alone for days. The owner also asked that
notices and nudges by email and in the app are designed and wired up, to reach the person who
operates the platform when a hand or an approval is needed. The design that follows is
[28-running-alone.md](28-running-alone.md), and every other chapter was brought to it.

| Decision | What |
|---|---|
| D59 | The platform must be able to work alone for days. A person may give a standing approval: a scope approved once. Inside it the platform releases posts, emails and listing changes by itself when every check passes. Outside it, or when a check flags, the item waits for a person. Amends D28 and D33 |
| D60 | Reddit, Hacker News, X replies and Product Hunt stay by hand by default. For each site an admin may switch on posting through the browser signed in as the user, under a standing approval with strict pacing. The screen shows what the account risks. Builds on D30 |
| D61 | When a decision waits and nobody answers, after a wait the person sets, 24 hours by default, the platform takes its own recommended option if the decision can be undone, records that it did, and works around a missing fact. What cannot be undone, or costs money beyond the budget, keeps waiting |
| D62 | The platform may enter a sign-in code itself: from an authenticator secret in the vault, typed by the browser broker, and by a fixed rule with no model that reads a code from the connected mailbox. No agent sees a code. Codes by SMS, CAPTCHAs and device approvals still go to the person. Replaces the last sentence of D48 |
| D63 | An agent may pause a mailbox and add a do-not-contact entry, and may never resume a mailbox or lift an entry. Both `outreach.mailbox_resume` and `suppression.remove` stay `agents: never`, as two rows added to the named exceptions of D34. A mailbox that paused itself is resumed only by its owner or an organization owner, and an entry is lifted only by an admin |
| D64 | Saving a newer version of a draft does not cancel an open approval request. The request stays bound to its exact version and fingerprint, and says that a newer version exists. Asking for approval of the newer version withdraws the older request |

These four closed no question of the list below. Everything else in chapter 28 is
**Proposed**: the fields and the limits of a standing approval, the eight trips, the second
reader, which decisions are taken after the wait, the three urgencies of a notice with their
timing, and the weekly review.

Questions 2 and 3 below were confirmed by the owner as D63 and D64, matching the chapters as
written. They keep their numbers, 2 and 3: question 1 was decided by D58 and is no longer in
the list.

| # | Question | Recommended | Where it shows |
|---|---|---|---|
| 2 | May an agent ever resume a mailbox, or lift a do-not-contact entry? | Never. A mailbox that paused itself is resumed only by the person whose mailbox it is or by an organization owner, and an entry is lifted only by an admin. An agent may pause a mailbox and add an entry. Both lines are `agents: never`, as two rows added to the named exceptions of D34. Chapter 28 keeps to this: a mailbox that paused itself is never resumed by default either, and a standing approval that sends from it stays paused until a person resumes both | [20-operation-catalog.md](20-operation-catalog.md) §6, [14-engine-outreach.md](14-engine-outreach.md) §4.4 and §7 |
| 3 | Should saving a newer version of a draft cancel an open approval request? | No. The request stays bound to its exact version and fingerprint, and says that a newer version exists. Asking for approval of the newer version withdraws it. An unfinished edit that fails a check then does not destroy a valid request, and the approver still sees the exact text that would leave | [21-state-machines.md](21-state-machines.md) §6 |

The companion file on marks and overlays has not been supplied. InAction's implementation is
the reference meanwhile.
