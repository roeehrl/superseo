# 02 — Connections

What the platform connects to, why, and what is known so far about each connection. Status
labels are explained in [00-overview.md](00-overview.md).

Several statements here are marked **Verify**. They were recalled from memory during the
brainstorm. The research must confirm them, because they decide what "connect" can mean for each
provider.

## 1. Product sources  (Owner)

- Links the user gives: GitHub repositories, landing pages, app store pages.
- A SuperSEO app that the user installs on their own private repositories. It gives the
  platform access to the code, for better knowledge and understanding of the product.

**Proposed:** the same GitHub app is the way technical fixes come back, as pull requests
([01-product.md](01-product.md) §7).

## 2. Social and community accounts  (Owner)

- The platform has many social providers. The user connects their X account, Reddit accounts,
  YC accounts "and much more".
- The purpose is to let the platform explore on the user's behalf and propose posts, or comments
  on other people's posts.
- The platform posts nothing the user has not approved. See [01-product.md](01-product.md) §4.

**Assumed:** "YC accounts" means Hacker News.

**Verify:**

- Hacker News has no API for posting.
- X and Reddit restrict API access for outside apps and charge for it.

If these hold, "connect" means something different for each network. For some it is reading and
monitoring through an API. For others it is only watching public pages and checking that the
user posted. The research must establish this network by network.

Where a network has no usable API, the browser is the other route: the platform reads the
network as the signed-in user sees it ([08-browser-control.md](08-browser-control.md)).

## 3. Website analytics  (Owner)

The platform can connect to Google's statistics for a website, with the user's consent and
connection, "and much more".

**Proposed:** Google Search Console for the organization's sites, alongside Google Analytics.

## 4. Email outreach through Gmail  (Owner)

- The platform can connect to the user's Gmail account.
- It should recommend a dedicated account for outreach.
- Through it the platform can send, manage leads, reply "and so on".

**Proposed** detail:

| Topic | Proposal |
|---|---|
| Dedicated mailbox | The platform recommends an outreach mailbox separate from the user's main one, and the user connects that. The platform sends from it, reads the replies, and keeps every thread attached to a lead in the CRM |
| Who counts as a lead | It depends on the product type. Buyers for a security product, reviewers and newsletter editors for apps, maintainers and possible contributors for open source |
| Inbox handling | Incoming replies are sorted (interested, not now, unsubscribe, bounce, out of office). The platform drafts answers and schedules follow-ups |
| Guardrails | Daily caps, a warm-up period for a new mailbox, a check that the domain's mail authentication is set up, an opt-out in every message, and a do-not-contact list |

Who releases an outgoing email is covered in
[03-agents-and-release-rule.md](03-agents-and-release-rule.md) §3.

**Verify:**

- Google requires a security review of any public app that reads mail, which adds cost and lead
  time.
- The rules for unsolicited business email differ by country. This one is not researched: legal
  questions are left to the owner's lawyer
  ([07-decisions-and-open-questions.md](07-decisions-and-open-questions.md), decision 29).

## 5. Store consoles  (Owner)

The platform can connect to the app's or the developer's Google Play Console and App Store
Connect, to get statistics on the app's exposure.

**Proposed** detail:

| Topic | Proposal |
|---|---|
| What it pulls | For each store app: how many people saw it, opened its page and installed it, split by where they came from (store search, browsing, a web link) and by country, plus ratings and reviews |
| What it is for | The main funnel view for store apps. It feeds the listing and screenshot work |
| Access | Read-only report access by default. Pushing approved listing changes or review replies through the same connection is a later opt-in |
| Tracked links | A campaign tag on a store link lets a post the platform drafted be matched to page views and installs |

**Verify:**

- Neither store offers a simple "sign in and allow". Apple needs an API key that an admin of the
  developer account creates. Google needs a service account that the developer invites into
  Play Console.
- The consoles do not report where an app ranks for each search term, or anything about
  competitors. The platform has to measure those itself.
- Both stores hide small numbers for privacy, so for an app with few users the early breakdowns
  are coarse.
- Both stores accept a campaign tag on a link.

**Proposed:** numbers that a console shows on screen but no API returns can be read through the
browser ([08-browser-control.md](08-browser-control.md) §4).

## 6. Other consoles, by product type  (Proposed)

The same idea as the store consoles, applied to the other product types:

| Product type | Source of exposure numbers |
|---|---|
| Browser extension | The Chrome Web Store |
| Open-source repository | GitHub traffic. **Verify:** GitHub keeps only two weeks of it, so the platform must save it continuously |
| Command-line tool | Download counts from package managers |
| Website | Google Search Console |

## 7. How a connection is set up  (Proposed)

- Connecting an account and granting permissions happens in the app, not through the MCP
  connector. It is on the short list of things only the GUI does
  ([04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2).
- Keys and tokens are write-only. No agent can read them.
- The same holds for the passwords and code seeds the platform uses to sign in to sites through
  the browser ([08-browser-control.md](08-browser-control.md) §5).
- Each connection asks for the least access that does the job, read-only by default.
- The customer has an access log: which agent read which repository file or email, and when.

## 8. The customer's own data sources  (Proposed)

A power user can plug in their own MCP server as a data source for the agents, for example a
product's own metrics server. See [05-observability.md](05-observability.md) §5.
