# 00 — Overview

Brainstorm notes for SuperSEO, written on 2026-12-25. They record a conversation, so they keep
what the owner asked for apart from what was only suggested.

## Status labels

| Label | Meaning |
|---|---|
| **Owner** | The owner asked for it. Treat it as a requirement. |
| **Decided** | The owner made this choice during the brainstorm. |
| **Proposed** | Suggested during the brainstorm. The owner has neither confirmed nor rejected it. |
| **Assumed** | A reading of what the owner meant, carried forward until corrected. |
| **Verify** | A fact recalled from memory. The research must confirm it before the design relies on it. |
| **Research** | A finding of the research. The owner has not yet reviewed what it changes. |

A heading that carries a label applies it to the whole section. Where a section mixes labels,
each item carries its own.

When the owner confirms a proposal, move it under an Owner or Decided heading and record it in
[07-decisions-and-open-questions.md](07-decisions-and-open-questions.md).

## The problem  (Owner)

The owner has many products: apps, web apps, services and open-source projects. In the owner's
words they are all very good but do not have users, and SEO and GEO are not the owner's
strength.

The owner wants two things, in this order:

1. Extensive web research on the best practices, tips and tricks that maximize SEO, outreach
   and discovery, for each of the different kinds of product the owner works on.
2. A full system, named SuperSEO, that does this work for any organization.

## The idea on one page  (Owner)

1. An organization registers all of its products.
2. The platform learns about each product from the links it is given and, where the user allows
   it, from the code. It asks for more information when it needs it.
3. It knows what type of product it is dealing with and builds the plan of action that fits.
   One product can have several campaigns, each aimed at one defined audience.
4. It executes the plan. For anything posted in public it drafts first: the user rewrites the
   draft in their own words and approves it. Then the user posts it, or the platform submits it
   through the browser. The platform tracks whether it went out, reminds the user if not, and
   monitors the result. Email it sends itself, from a mailbox dedicated to outreach.
5. It connects to the user's accounts and consoles: social and community accounts, website
   analytics, a Gmail mailbox, Google Play Console and App Store Connect.
6. It has a real browser, in the cloud or on the user's own machine. With it the platform reads
   websites through their own pages, signs in where needed, and clicks and types where needed.
7. It keeps a CRM over all of this, reports insights as data comes in, and proposes revisions
   to campaigns.
8. It improves its own knowledge from results and keeps researching best practices and markets.
9. It is driven by AI agents: one orchestrator for the organization, one supervisor per
   product, and subagents as needed.
10. It is reached through a React Native app (web, iOS, Android), an MCP connector with the
    same capabilities as the app, and chats with the agents. A power-user mode shows the AI's
    work in full. A separate super admin app runs the platform.

## Terms

| Term | Meaning |
|---|---|
| SEO | Search engine optimization: being found through search engines |
| GEO | Generative engine optimization: being named or cited in AI answers |
| ASO | App store optimization: being found through app store search |
| Organization | A customer of the platform. It owns products |
| Product | One thing an organization wants discovered |
| Campaign | A plan of action for one product, aimed at one defined audience |
| Draft | Text the platform prepares for a person to rewrite and approve before it is posted |
| Release | A person's approval that lets a staged message go out |
| Super admin | The platform's own team, working in a separate app |

## What happens next

The research was done on 2026-12-25. Its report is in `reports/`, and
[07-decisions-and-open-questions.md](07-decisions-and-open-questions.md) §5 and §6 record what it
confirmed and what it changed. A first version of the design is in
[docs/design/](../design/00-overview.md). Next come the starting knowledge base, the owner's
review of the design and a phased build.
