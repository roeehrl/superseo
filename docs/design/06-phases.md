# 06 — Phases, first tests and open decisions

Everything is **Proposed**, except the decisions listed in §3. The owner is the only user until the lawyer's audit (D29), so the
first phases are built for one organization with the tenancy already in place.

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

## 2. Phases

Each phase ends with something the owner uses on real products. The connector grows with
every phase, since a feature is not done until its route has a registry line.

| Phase | Contents | Done when |
|---|---|---|
| 0. Foundation | The server and addresses of [00-overview.md](00-overview.md) §6, the repository, the provider interface with the Anthropic and Gemini adapters, the string catalog with English as its one locale, the API pipeline, tenancy with its isolation test, sign-in, the event hub, the registry with the parity test, the main MCP server through build steps 1 to 4, the screen list | A coding agent signs in with OAuth, lists operations and creates a product. The parity test is in the build |
| 1. Understand and plan | Products and sources, the GitHub App, the learner, researcher, auditor and planner, the knowledge base seeded from the report, the first rulebook entries, chats, the run timeline | MrFix, Pad and hopsesh each have a profile and a plan with reasons (D51) |
| 2. Draft and follow through | Campaigns, the daily queue, the drafter and reviewer, the guardrails, approvals, placements by hand, tagged links, reminders, push notifications, the phone app | The owner works the queue for two weeks, from the app and from a coding agent |
| 3. Measure | Connections and collectors for Search Console, Analytics, GitHub, both stores and the Chrome Web Store, samples of search results and AI answers, insights and revisions | Each product has its funnel, and one revision was proposed from data |
| 4. Outreach | The Gmail connection, leads, sequences with `person` release, the sorter, the inbox, suppression, mail health | One small hand-approved list was mailed, and the replies were handled |
| 5. Browser | The cloud broker, open-web and signed-in sessions, the vault, hand-offs, recordings, screen-only numbers, then the runner | A screen-only number is collected daily, and a signed-in write went out after a release |
| 6. Show the work | Build steps 6 to 9: views, the agent bar, marks, reading, show hints | A coding agent's work is followed live in the open tab |
| 7. Admin | The admin app and its MCP server, the AI screen, observability levels, the knowledge review queue, kill switches, "View as" | A second organization runs at a lower level than the owner's |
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

Nothing is waiting for the owner.

The companion file on marks and overlays has not been supplied. InAction's implementation is
the reference meanwhile.
