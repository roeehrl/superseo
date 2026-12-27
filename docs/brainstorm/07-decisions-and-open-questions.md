# 07 — Decisions, working assumptions and open questions

The state of the brainstorm on 2026-12-25. Status labels are explained in
[00-overview.md](00-overview.md).

## 1. What the owner asked for or decided

| # | Requirement or decision | Notes |
|---|---|---|
| 1 | Research first, then the system. The owner says when the research starts | Not started |
| 2 | The system is named SuperSEO | |
| 3 | React Native, working on the web and as native mobile apps | |
| 4 | Organizations register all their products. The platform learns about them and may ask for more information | |
| 5 | Sources: links to GitHub, landing pages and store pages, and a SuperSEO app installed on private repositories | |
| 6 | Plans that are aware of the product type | Free, freemium, paid, open source, security, and more |
| 7 | Several campaigns per product, each for one defined audience | |
| 8 | Public posts and comments are only drafted. The user rewrites and posts them. The platform tracks, reminds and monitors | Amended by decision 28 |
| 9 | A CRM for monitoring | |
| 10 | Insights as data is gathered, and proposed revisions to campaigns | |
| 11 | Self-improving knowledge, plus continuous web research | |
| 12 | Many social providers, to explore on the user's behalf and propose posts and comments | X, Reddit, YC accounts "and much more" |
| 13 | Google's website statistics, with the user's consent | "and much more" |
| 14 | AI-driven: an orchestrator per organization, a supervisor per product, subagents as needed | |
| 15 | A Gmail connection for outreach. The platform recommends a dedicated account. It can send, manage leads and reply | |
| 16 | An MCP connector with full parity with the GUI. The GUI is needed only for sensitive things and perhaps setup | |
| 17 | Google Play Console and App Store Connect connections, for exposure statistics | |
| 18 | Power-user mode with as much observability as possible: seeing and refining prompts, seeing agents work together, an execution log, diagram views | The owner asked for more suggestions |
| 19 | A separate super admin app where everything is managed, including AI providers. InAction is the reference | |
| 20 | AI chats with the orchestrator and the supervisors, with proper history | |
| 21 | Full observability of what the platform has learned | |
| 22 | The super admin sets the observability level per organization | Decided, in response to the concern about exposing playbooks |
| 23 | The brainstorm is documented in this repository | |
| 24 | Browser control: the platform reads websites through their user-facing GUI and not only by fetching, and writes and clicks if needed. NimerPAM is the reference for a cloud browser with saved sign-ins | [08-browser-control.md](08-browser-control.md) |
| 25 | The platform may sign in to sites as needed. The organization's admin can configure this, and it is on by default | Decided. [08-browser-control.md](08-browser-control.md) §5 |
| 26 | Writing in the browser needs no approval, as long as it is not done inside a signed-in user's web app scope | Decided. [08-browser-control.md](08-browser-control.md) §6 |
| 27 | A deployable SuperSEO VM or container, so that the browser runs on the user's own machine and not in the cloud | [08-browser-control.md](08-browser-control.md) §7 |
| 28 | Once the user has approved the text, the platform may itself submit a post or a comment in a community, through the browser signed in as the user. It never posts text the user has not approved | Decided. [08-browser-control.md](08-browser-control.md) §6. Amended by decision 30 |
| 29 | Legal questions are not part of the research or the design work. The owner's lawyer audits the whole system once it is ready. Until then the system is in testing and the owner is its only user | Decided |
| 30 | The route for an approved post is chosen per site. Where an official API exists, the post goes out through it. On X replies, Reddit, Hacker News and Product Hunt the default is posting by hand: the platform prepares the text, opens the right page and tracks whether the user posted. The organization's admin can override the default per site | Decided after the research. Amends decision 28 |
| 31 | The whole system has a robust MCP, built to the owner's guidelines | [mcp-server-guidelines.md](../guidelines/mcp-server-guidelines.md), [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2.1 |
| 32 | The connector's call tool is split in three by effect: read, write and act. The guidelines have one call tool | Decided. The one departure from the guidelines. [01-operations-and-mcp.md](../design/01-operations-and-mcp.md) §6 |
| 33 | A dangerous call that stays inside the platform takes `confirm: true`. Anything that goes out in the user's name (an email, a post, a signed-in browser write) waits for a person's approval in the app, whoever started it. So do billing changes and deleting data. A coding agent cannot send email by itself | Decided. Replaces the two-step token. [01-operations-and-mcp.md](../design/01-operations-and-mcp.md) §3 |
| 34 | Out of an agent's reach: credentials, issuing tokens, enrolling a runner, changing members and roles, and giving an approval. Exporting data is an ordinary operation an agent can run | Decided. Replaces the earlier app-only list. [01-operations-and-mcp.md](../design/01-operations-and-mcp.md) §4 |
| 35 | An agent may read screen content in the main app, and only labels in the admin app | Decided. Differs from InAction, which allows content in both |
| 36 | The phone apps take no part in steering, marks or screen reading at first. Those are built for the web build | Decided |
| 37 | The stack is InAction's, hosted on Hetzner | Decided. [00-overview.md](../design/00-overview.md) §2 |
| 38 | Two MCP servers with their own sign-ins and tool prefixes, `superseo_` and `superseoadmin_`. The admin server is reachable only where the admin app is. No gateway. The main server never describes admin operations | Decided. [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2.3 |
| 39 | Parity is everything the page can do, with the named exceptions of decision 34 | Decided. [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2.3 |
| 40 | Agent login levels. Main server: Read only, Operate, and Administer for an organization's admins. Read only and Operate last 30 days and renew, Administer lasts 8 hours. Admin server: Read only and Administer, 8 hours each | Decided. [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2.3 |
| 41 | An agent login is bound to one organization, picked on the approval page. A person in two organizations approves twice | Decided. [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2.3 |
| 42 | An agent connects to the person's focused tab with no prompt. The agent bar is the notice | Decided. [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2.3 |
| 43 | Stop pauses the showing in that tab until the person presses Resume, and the work continues. In a new or reloaded tab the agent may connect again. Stopping the work is a separate operation | Decided. [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2.3 |
| 44 | The showing level is `checkpoints` by default. The run timeline and the queue are where running work is shown | Decided. [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2.3 |
| 45 | Any member may approve a release. An organization can narrow this to admins, or to the member who owns the connected account | Decided. [02-data-model.md](../design/02-data-model.md) §2 |
| 46 | Every change the research proposed is accepted (§6) | Decided |
| 47 | The working assumptions are confirmed (§2) | Decided |
| 48 | Four observability presets with a per-subject override, and the default for a new organization follows its plan. A customer is told in their own access log when the platform team opens their workspace. Chat threads are private by default and can be shared. The platform never reads a sign-in code from the outreach mailbox: it goes to the user as a hand-off | Decided. These were open questions with working answers |
| 49 | The phase plan is adopted, with the proposed additions and power-user features in the phases it gives them. The first products are one store app, one open-source project and one business product | Decided. [06-phases.md](../design/06-phases.md) §2. Which three products is still open |
| 50 | Several model providers and models can be set up, starting with Anthropic and Gemini. The provider code is modular, so that another provider can be written and plugged in at any time. Each task uses its own (provider, model) pair. A decision model may route between models, and may also be used for making decisions | Decided. [03-agents.md](../design/03-agents.md) §10 |
| 51 | The first three products are MrFix, Pad and hopsesh | Decided. A business platform, a store app and an open-source project |
| 52 | The source is closed at the start, in a private repository on the owner's GitHub account | Decided |
| 53 | For now SuperSEO is for the owner's internal use. Pricing and plans, the brand, and whether the runner's source is published are deferred | Decided. The app's language was settled afterwards (decision 55) |
| 54 | The domain is `superseo.codonic.dev` | Decided. The design recommends where to host it: [00-overview.md](../design/00-overview.md) §6 |
| 55 | The app is in English, with support for several locales built in from the very beginning, so that languages are added as needed | Decided. [05-apps.md](../design/05-apps.md) §7 |
| 56 | Hosting for the internal phase: one Hetzner server of its own for the platform, a runner on the owner's own Mac mini for signed-in browsing, files and backups in R2, one stack at first, and an admin app that is not on the public internet | Decided. [00-overview.md](../design/00-overview.md) §6 |
| 57 | Which model each task uses is not fixed in advance. It is defined and refined as the system is planned, built and observed | Decided. [03-agents.md](../design/03-agents.md) §10 |
| 58 | Signed-in browser sessions run in the cloud as well as on the owner's runner, already in the internal phase, so that the work goes on when the local machine is off | Decided on 2026-12-26. [04-connections-and-browser.md](../design/04-connections-and-browser.md) §7 and §8, [24-security.md](../design/24-security.md) §10 and §11 |
| 59 | The platform must be able to work alone for days. A person may give a standing approval: a scope approved once (product, place, account, kind of text, caps, budget, end date). Inside it the platform releases posts, emails and listing changes by itself when every check passes. Outside it, or when a check flags, the item waits for a person | Decided on 2026-12-26. Amends decisions 28 and 33. [03-agents.md](../design/03-agents.md) §6, [23-guardrail-catalog.md](../design/23-guardrail-catalog.md) |
| 60 | Reddit, Hacker News, X replies and Product Hunt stay by hand by default. For each site the admin may switch on posting through the browser signed in as the user, under a standing approval with strict pacing. The screen shows what the account risks | Decided on 2026-12-26. Builds on decision 30. [13-engine-communities.md](../design/13-engine-communities.md) |
| 61 | When a decision waits for a person and nobody answers, after a wait the person sets (24 hours by default) the platform takes its own recommended option if the decision can be undone, records that it did, and works around a missing fact instead of using it. Decisions that cannot be undone or that cost money beyond the budget keep waiting | Decided on 2026-12-26. [23-guardrail-catalog.md](../design/23-guardrail-catalog.md) |
| 62 | The platform may enter a sign-in code itself. An account's authenticator secret may be kept in the vault and typed by the browser broker, and a fixed rule with no model may read a sign-in code from the connected mailbox. No agent sees a code. Codes by SMS, CAPTCHAs and device approvals still go to the person | Decided on 2026-12-26. Replaces the last sentence of decision 48. [04-connections-and-browser.md](../design/04-connections-and-browser.md) |
| 63 | Text that a person's coding agent wrote and supplied never leaves under a standing approval. It passes the checks and waits for a person's yes for that item. The coding agent may instead ask the platform to write the text, which can then leave under a standing approval | Decided on 2026-12-26. Confirms the rule proposed in [28-running-alone.md](../design/28-running-alone.md) §2.2 and §2.3 |

## 2. Working assumptions  (Decided)

The owner confirmed all of these on 2026-12-25 (decision 47). They keep their numbers here
because other notes refer to them.

| # | Assumption | Where |
|---|---|---|
| 1 | The research is written up as a report, and then becomes the platform's starting knowledge base | [00-overview.md](00-overview.md) |
| 2 | SuperSEO is a real product for other organizations, with the owner's own company as its first customer. It is not only an internal tool | [06-first-customer.md](06-first-customer.md) |
| 3 | "Execute" means agents stage and a person applies. The platform acts alone only on reversible things inside the customer's own property | [03-agents-and-release-rule.md](03-agents-and-release-rule.md) §2 |
| 4 | "YC accounts" means Hacker News | [02-connections.md](02-connections.md) §2 |
| 5 | "Self-improving" means shared knowledge per product type plus private results per organization, with nothing leaking between customers | [01-product.md](01-product.md) §6 |
| 6 | The release rule: agents stage, a person releases, and the confirmation comes from the person | [03-agents-and-release-rule.md](03-agents-and-release-rule.md) §3. Since decided: decision 33 |
| 7 | Store console access is read-only by default | [02-connections.md](02-connections.md) §5 |
| 8 | The main app reuses InAction's stack | [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §1. Since decided: decision 37 |
| 9 | Billing goes through NimerPay | [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §3.2 |
| 10 | The system is built in phases, starting with one complete loop on the owner's own products | [01-product.md](01-product.md) §8 |
| 11 | A browser write outside a signed-in scope that speaks for the organization, such as a directory submission, still passes the guardrails and is recorded. The organization's admin can tighten it | [08-browser-control.md](08-browser-control.md) §6 |
| 12 | Sign-in secrets are entered in the app, write-only, and nobody can read them back. With a self-hosted runner they stay on the user's machine | [08-browser-control.md](08-browser-control.md) §5 and §7 |

## 3. Open questions

None is open. The topics the owner deferred are listed in §4.

Answered since the first version of these notes:

- Whether the platform may hold sign-in secrets and sign in by itself. It may (decision 25).
- Whether an approved browser write includes submitting a post or a comment in a community. It
  does (decision 28).
- Whether a coding agent may send email with no confirmation from the person. It may not
  (decision 33).
- Three of the ten decisions the MCP guidelines put to the owner: danger (decision 33), what an
  agent may never do (decision 34) and reading (decision 35).
- Whether the phone apps take part in steering, marks and reading. Not at first (decision 36).
- The other seven of the MCP guidelines' decisions (decisions 38 to 44).
- The observability presets, telling a customer about support access, the privacy of chat
  threads, and sign-in codes in the outreach mailbox (decision 48).
- Which additions and power-user features are wanted, and in which phase (decision 49).
- What "connect" means for each social network. The research answered it, and the route table
  is in [04-connections-and-browser.md](../design/04-connections-and-browser.md) §4.
- Which model providers to start with (decision 50), and which three products go first
  (decision 51).

## 4. Deferred

Deferred by the owner while SuperSEO is for internal use (decision 53):

- Pricing and plans for customers.
- The brand.
- Whether the browser runner's source is published.

## 5. Facts checked in the research

These were recalled from memory during the brainstorm and checked on 2026-12-25. The sources are
in the [research report](../../reports/SuperSEO%20discovery%20and%20outreach%20research.md) and
in the notes behind it, under `research_notes/`.

| # | Claim | Verdict | What the research found |
|---|---|---|---|
| 1 | Hacker News has no API for posting | Confirmed | The official API is read-only |
| 2 | X and Reddit restrict API access for outside apps and charge for it | Partly | X is pay-per-use only. Reddit is closing its public API: new access ended in October 2026 and all public access ends in March 2027. Reddit publishes no price, and the Reddit part rests on press reports, because Reddit's own pages could not be read |
| 3 | Google requires a security review of any public app that reads mail | Partly | Reading mail needs a restricted scope, which brings verification and, by most of Google's pages, a yearly security assessment. Sending alone needs only a lighter verification. An app that only the owner's own account authorizes needs none |
| 4 | The rules for unsolicited business email differ by country | Not researched | Left to the owner's lawyer (decision 29) |
| 5 | Apple needs an API key created by an admin of the developer account. Google needs a service account invited into Play Console. Neither offers a simple "sign in and allow" | Partly | Apple: access needs a key issued inside the account, but any user can generate an individual key. Only an admin key can switch on the analytics reports. Google: a service account is the recommended route, and signing in as an individual user is also documented |
| 6 | The store consoles do not report keyword rankings or competitor data | Partly | Neither reports a rank per search term. Both show anonymous peer benchmarks, never a named competitor |
| 7 | Both stores hide small numbers for privacy | Confirmed | Apple omits values from fewer than 5 users. Google does not publish its thresholds |
| 8 | Both stores accept a campaign tag on a link | Confirmed | Apple shows a campaign after 5 first-time downloads. Google reports the source and the campaign |
| 9 | GitHub keeps only two weeks of traffic data | Confirmed | The API exposes the last 14 days, and only the top 10 referrers and paths |
| 10 | Which MCP clients can show a person a confirmation prompt that comes from the server | Confirmed, with a caveat | Several can, including Claude's apps, Claude Code and VS Code Copilot. A prompt inside a coding agent is not proof that a person answered it, because a hook can answer in their place |
| 11 | Sites may challenge or block sign-ins and traffic that come from cloud addresses | Confirmed | Cloud and hosting addresses are scored as higher risk by firewalls and sign-in systems |
| 12 | Many sites' terms restrict automated access, even by the account's own holder | Not researched | Left to the owner's lawyer (decision 29) |
| 13 | A site may treat several copies of one signed-in session as suspicious | Confirmed | One large site documents detecting it, and a cloud browser vendor warns that sites may force a log-out |

## 6. What the research changed  (Decided)

Proposals in these notes that the research overturned or sharpened. The owner accepted all of
them on 2026-12-25 (decision 46).

| Where | Earlier proposal | What the research says |
|---|---|---|
| [08-browser-control.md](08-browser-control.md) §2 and §3 | Several sessions can use one account at once, each from a copy of the master profile | Keep one live session per account profile, and finish the write-back before the next session starts |
| [08-browser-control.md](08-browser-control.md) §7 | A connected account can run in the cloud or on a runner | Plan a fresh sign-in when a profile moves between them. Chrome on Windows now binds Google session cookies to the device. A Linux container is not affected today |
| [03-agents-and-release-rule.md](03-agents-and-release-rule.md) §3 | Where the client supports it, the MCP server shows a confirmation prompt inside the coding agent | Take a confirmation only through a link that opens the platform's own approval page under the person's signed-in session, or a tap on a phone notification. **Decided** as decision 33 |
| [08-browser-control.md](08-browser-control.md) §6 and decision 28 | An approved post may be submitted through the browser | The decision stands. Choose the route per site: the official API where one exists, and hand-posting by default on sites whose rules suspend accounts for automating the website, Reddit and Hacker News above all. Approval alone does not protect an account, so each site also needs pacing rules. **Decided** as decision 30 |
| [01-product.md](01-product.md) §4 | The platform encourages the user to rewrite a draft | On Hacker News, some subreddits and curated lists, generated text is banned outright. There the rewrite is required |
| [02-connections.md](02-connections.md) §4 | A warm-up period for a new mailbox | Do not use warm-up tools: Google forced the ones connected through its API to shut down. Ramp the volume slowly |
| [02-connections.md](02-connections.md) §5 | Play Console search terms and click numbers come through the connection | Search terms come only from a monthly export file that needs an account-level permission. Click metrics are on the console screen only for now |
| [02-connections.md](02-connections.md) §6 | The Chrome Web Store as a source of exposure numbers | Its API now returns installs, uninstalls, impressions and page views, so the browser is not needed there |
| [01-product.md](01-product.md) §7 | AI-answer visibility: ask the engines and track whether the product is named | A single answer is noise. Sample each question several times and report a share, not a rank |

## 7. Next steps

1. Done: the research. See the
   [report](../../reports/SuperSEO%20discovery%20and%20outreach%20research.md).
2. Done: the owner accepted what the research changed and closed the MCP decisions.
3. Seed the knowledge base from the report.
4. In progress: the system design. A first version is in [docs/design/](../design/00-overview.md).
   It covers the operations registry, the two MCP servers, the data model, the agents, the
   connectors and the two apps.
5. Agree a phase plan and build the first loop.

## Confirmed during the build (D63–D64)

- **D63 (mailbox resume and do-not-contact removal):** An agent may pause a mailbox and add a
  do-not-contact entry, and may never resume a mailbox or lift an entry. Both
  `outreach.mailbox_resume` and `suppression.remove` stay `agents: never`
  ([06-phases.md](../design/06-phases.md) §3, [18a](../design/18a-screens-product-work.md) §14 row 1).
- **D64 (newer draft versions and open approvals):** Saving a newer version of a draft does not
  cancel an open approval request. The request stays bound to its exact version and fingerprint,
  and says that a newer version exists. Asking for approval of the newer version withdraws the
  older request ([06-phases.md](../design/06-phases.md) §3,
  [18a](../design/18a-screens-product-work.md) §14 row 16).
- **Web search provider:** Self-hosted SearXNG inside the stack (no external paid search API key).
- **Payment provider:** NimerPay via the pinned `nimerpay-sdk` package; customer-initiated plan
  changes and per-seller catalogue pricing follow NimerPay's API.
- **Platform transactional and pager mail:** Brevo (REST API `https://api.brevo.com/v3/smtp/email`,
  Bearer-authenticated transactional webhook at `/hooks/brevo`, and Grafana alert SMTP via
  `smtp-relay.brevo.com:587` with `PAGER_MAIL_USER` and `pager_mail_key`).
