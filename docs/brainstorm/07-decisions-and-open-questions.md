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
| 28 | Once the user has approved the text, the platform may itself submit a post or a comment in a community, through the browser signed in as the user. It never posts text the user has not approved | Decided. [08-browser-control.md](08-browser-control.md) §6 |

## 2. Working assumptions  (Assumed or Proposed)

The owner has read these and moved on without objecting. None is confirmed.

| # | Assumption | Where |
|---|---|---|
| 1 | The research is written up as a report, and then becomes the platform's starting knowledge base | [00-overview.md](00-overview.md) |
| 2 | SuperSEO is a real product for other organizations, with the owner's own company as its first customer. It is not only an internal tool | [06-first-customer.md](06-first-customer.md) |
| 3 | "Execute" means agents stage and a person applies. The platform acts alone only on reversible things inside the customer's own property | [03-agents-and-release-rule.md](03-agents-and-release-rule.md) §2 |
| 4 | "YC accounts" means Hacker News | [02-connections.md](02-connections.md) §2 |
| 5 | "Self-improving" means shared knowledge per product type plus private results per organization, with nothing leaking between customers | [01-product.md](01-product.md) §6 |
| 6 | The release rule: agents stage, a person releases, and the confirmation comes from the person | [03-agents-and-release-rule.md](03-agents-and-release-rule.md) §3 |
| 7 | Store console access is read-only by default | [02-connections.md](02-connections.md) §5 |
| 8 | The main app reuses InAction's stack | [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §1 |
| 9 | Billing goes through NimerPay | [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §3.2 |
| 10 | The system is built in phases, starting with one complete loop on the owner's own products | [01-product.md](01-product.md) §8 |
| 11 | A browser write outside a signed-in scope that speaks for the organization, such as a directory submission, still passes the guardrails and is recorded. The organization's admin can tighten it | [08-browser-control.md](08-browser-control.md) §6 |
| 12 | Sign-in secrets are entered in the app, write-only, and nobody can read them back. With a self-hosted runner they stay on the user's machine | [08-browser-control.md](08-browser-control.md) §5 and §7 |

## 3. Open questions

| # | Question | Working answer |
|---|---|---|
| 1 | May a coding agent send email with no confirmation from the person? The owner was asked and has not answered | No. See assumption 6 |
| 2 | Are four observability presets right, and what is the default for a new organization? | Four presets with a per-subject override. The default follows the plan |
| 3 | Is a customer told when the platform team opens their workspace? | Yes, in the customer's own access log |
| 4 | Are chat threads private to one person or shared with the team? | Private by default, shareable |
| 5 | Which of the proposed additions and power-user features are wanted, and in which phase? | Not answered |
| 6 | What can "connect" mean for each social network? | Depends on the research |
| 7 | May the platform read a sign-in code that a site sends by email from the connected outreach mailbox? | No. It goes to the user as a hand-off |
| 8 | Is the browser runner's source published, so that a customer can see what runs on their machine? | Undecided |

Answered since the first version of these notes:

- Whether the platform may hold sign-in secrets and sign in by itself. It may (decision 25).
- Whether an approved browser write includes submitting a post or a comment in a community. It
  does (decision 28).

## 4. Not discussed yet

- Pricing and plans for customers.
- Hosting, backend and database.
- Which AI providers and models to start with.
- The languages of the app.
- Legal and compliance work: privacy law, email law, each provider's terms.
- The scope of the first phase in detail.
- The domain and the brand.
- Whether the source is open or closed.

## 5. Facts to verify in the research  (Verify)

These were recalled from memory during the brainstorm. Each one shapes the design, so each must
be checked against a current source.

| # | Claim | Affects |
|---|---|---|
| 1 | Hacker News has no API for posting | What "connect" means there |
| 2 | X and Reddit restrict API access for outside apps and charge for it | The cost and reach of the social providers |
| 3 | Google requires a security review of any public app that reads mail | Cost and lead time of the Gmail connection |
| 4 | The rules for unsolicited business email differ by country | The email guardrails |
| 5 | Apple needs an API key created by an admin of the developer account. Google needs a service account invited into Play Console. Neither offers a simple "sign in and allow" | How store consoles are connected |
| 6 | The store consoles do not report keyword rankings or competitor data | Whether the platform must measure rankings itself |
| 7 | Both stores hide small numbers for privacy | How useful the early data is for an app with few users |
| 8 | Both stores accept a campaign tag on a link | Attribution from a post to an install |
| 9 | GitHub keeps only two weeks of traffic data | Whether the platform must save it continuously |
| 10 | Which MCP clients can show a person a confirmation prompt that comes from the server | How the release rule works inside a coding agent |
| 11 | Sites may challenge or block sign-ins and traffic that come from cloud addresses | Which sites need the self-hosted runner in place of the cloud browser |
| 12 | Many sites' terms restrict automated access, even by the account's own holder | What the browser may do on each site |
| 13 | A site may treat several copies of one signed-in session as suspicious | Whether sessions can run side by side on one account |

## 6. Next steps

1. The owner says when to start the research.
2. Research best practice for each product type and each channel, and what each provider's API
   and terms allow.
3. Write the findings as a report and seed the knowledge base from it.
4. Design the system: the operations registry, the data model, the agents, the connectors and
   the two apps.
5. Agree a phase plan and build the first loop.
