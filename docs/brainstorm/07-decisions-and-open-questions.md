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

## 2. Working assumptions  (Assumed or Proposed)

The owner has read these and moved on without objecting. None is confirmed, except where a row
says it has since been decided.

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

| # | Question | Working answer |
|---|---|---|
| 1 | Are four observability presets right, and what is the default for a new organization? | Four presets with a per-subject override. The default follows the plan |
| 2 | Is a customer told when the platform team opens their workspace? | Yes, in the customer's own access log |
| 3 | Are chat threads private to one person or shared with the team? | Private by default, shareable |
| 4 | Which of the proposed additions and power-user features are wanted, and in which phase? | Not answered |
| 5 | What can "connect" mean for each social network? | Depends on the research |
| 6 | May the platform read a sign-in code that a site sends by email from the connected outreach mailbox? | No. It goes to the user as a hand-off |
| 7 | Is the browser runner's source published, so that a customer can see what runs on their machine? | Undecided |
| 8 | The guidelines' MCP decisions that are still open: shape, parity, levels and login lifetimes, tenants, pairing, Stop, showing | Working answers in [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2.3 |

Answered since the first version of these notes:

- Whether the platform may hold sign-in secrets and sign in by itself. It may (decision 25).
- Whether an approved browser write includes submitting a post or a comment in a community. It
  does (decision 28).
- Whether a coding agent may send email with no confirmation from the person. It may not
  (decision 33).
- Three of the ten decisions the MCP guidelines put to the owner: danger (decision 33), what an
  agent may never do (decision 34) and reading (decision 35).
- Whether the phone apps take part in steering, marks and reading. Not at first (decision 36).

## 4. Not discussed yet

- Pricing and plans for customers.
- Which AI providers and models to start with.
- The languages of the app.
- The scope of the first phase in detail.
- The domain and the brand.
- Whether the source is open or closed.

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

## 6. What the research changed  (Research)

Proposals in these notes that the research overturned or sharpened. The owner has reviewed the
row on posting, which became decision 30, and the row on capturing a confirmation, which became
decision 33. The other rows are not yet reviewed.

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
2. The owner reviews the rest of what the research changed (§6), and the seven working answers
   to the MCP guidelines' decisions that are still open
   ([04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2.3).
3. Seed the knowledge base from the report.
4. In progress: the system design. A first version is in [docs/design/](../design/00-overview.md).
   It covers the operations registry, the two MCP servers, the data model, the agents, the
   connectors and the two apps.
5. Agree a phase plan and build the first loop.
