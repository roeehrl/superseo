# 01 — The product

What the platform does for an organization. Status labels are explained in
[00-overview.md](00-overview.md).

## 1. Registering and understanding a product  (Owner)

- An organization registers all of its different products on the platform.
- For each product the user can give links: GitHub repositories, landing pages, app store pages.
- The user can install a SuperSEO app on their own private repositories, so the platform can
  read the code and understand the product better.
- The platform learns about each product from these sources and may ask the user for more
  information.

## 2. Product types  (Owner)

The platform is aware of the product type, and uses it to define and create the best plan of
action. The owner named these as examples and expects more: free app, freemium app, paid app,
open-source project, security product.

What "being discovered" means differs by type. This table was drawn from the owner's own
portfolio during the brainstorm. It is **Proposed** as a starting classification.

| Type | Where its users come from |
|---|---|
| Store apps (free, freemium, paid) | Store search and listings, reviews, niche communities |
| Browser extensions | The extension store's search, communities of the people it serves |
| Desktop software and plugins | Directories for that kind of software, forums, video |
| Open source | GitHub discovery, Show HN, Reddit, curated lists, package managers. The goal includes contributors as well as users |
| Security and office appliances | Buyers, not installs: comparison searches, trust material, direct outreach, a sales pipeline |
| Business platforms | Buyer-intent search, demos, outreach |

## 3. Plans and campaigns  (Owner)

- For each product the platform plans and executes the best plan of action to raise SEO,
  exposure and outreach, and to find customers or open-source contributors.
- One product can have several campaigns. Each campaign is aimed at one defined audience.
- As data is gathered and monitored, the platform provides insights and may propose revisions
  to a product's campaigns.

## 4. Drafts first, and nothing posted unapproved  (Owner)

The owner's reason: it is highly recommended not to have an AI post on a person's behalf. So for
anything posted in public:

1. The platform only drafts.
2. It encourages the user to refine the draft in their own words.
3. It tells the user where to post it.
4. It keeps track of whether the user has done it, and reminds the user if not.
5. It then monitors what was posted.

The same rule covers comments the platform proposes on other people's posts.

**Decided** later in the brainstorm, with browser control: once the user has approved the text,
the platform may submit the post or the comment itself, through the browser signed in as the
user. It never posts text the user has not approved. The user can still post by hand, and the
platform then tracks and reminds as above. See [08-browser-control.md](08-browser-control.md)
§6.

**Decided** after the research: the route is chosen per site. An official API is used where one
exists. On X replies, Reddit, Hacker News and Product Hunt the default is posting by hand, and
the organization's admin can override it per site
([07-decisions-and-open-questions.md](07-decisions-and-open-questions.md), decision 30).

Email is different, because the platform itself sends it. See
[02-connections.md](02-connections.md) §4 for the mailbox and
[03-agents-and-release-rule.md](03-agents-and-release-rule.md) §3 for who releases a message.

## 5. CRM and monitoring  (Owner)

The platform has a CRM for monitoring all of this.

**Proposed** scope: every post, reply, lead and contributor, with each email thread attached to
its lead.

## 6. Self-improvement and research  (Owner)

- The platform is self-improving. It has its own knowledge, which gets better over time.
- Even so, it always conducts web research, to keep up with best practices and with markets.
- The owner wants full observability of what was learned. See
  [05-observability.md](05-observability.md).

**Assumed** reading of "self-improving": two layers. One is shared knowledge of what works for
each product type. The other is each organization's private results. One customer's data never
leaks to another.

## 7. Proposed additions  (Proposed)

The owner said the brief was a minimum, and asked for more features and refinements. These were
suggested in response. None is confirmed, with one exception: the MCP connector, first suggested
here, has since become a requirement ([04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2).

| Addition | What it does |
|---|---|
| AI-answer visibility | Regularly asks ChatGPT, Claude, Perplexity and Google's AI answers the questions buyers ask, and tracks whether the product is named, compared with competitors |
| Opportunity radar | Listens continuously for people asking for exactly what a product does. Each find is scored and queued with a draft reply |
| Fix-it pull requests | Technical SEO and repository fixes (metadata, structured data, sitemap, README, topics) arrive as pull requests through the GitHub app |
| Store module | Listing keywords, screenshot experiments, and review monitoring with reply drafts |
| Community rulebook | Each community's current self-promotion rules are checked before every draft, so accounts are not banned |
| Attribution | A tracked link per draft ties each post to clicks, installs, stars and signups |
| Guardrails per organization | A never-say list, a sheet of true facts and trademark rules, checked on every draft |
| Business track | For products sold to organizations: target accounts, comparison pages, trust material, outreach emails, a pipeline |
| Daily queue | A ten-minute list of what to do today, with push notifications. The main reason for the native app |
| Cost budget | A budget for agent runs |

More proposals sit with their topics: connections in [02-connections.md](02-connections.md),
power-user features in [05-observability.md](05-observability.md), the super admin app and the
chats in [04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md).

## 8. Scope and phasing  (Proposed)

The full system is large. The proposal is to build it in phases. The first phase is one complete
loop on the owner's own products: register a product, understand it, plan, draft, and track
follow-through. A phase plan follows the research.
