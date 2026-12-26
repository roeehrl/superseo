# Group `surfaces`: where people find the product

Folder `mockups/screens/surfaces/`. Page `surfaces`, shell `app`.
`ProductAIAnswers.html` is already done (row "Where people find the product", order 2). Do not
change it. Read it closely: `AnswerPrompt`, `AnswerSources` and `AgentReadiness` are its sister
views and carry the same segmented control at the top, with their own item lit.

| name | title | row | order | nav | product | tab | crumbs |
|---|---|---|---|---|---|---|---|
| ProductSearch | Search | Where people find the product | 1 | mrfix | mrfix | search | Codonic / MrFix / Search |
| AnswerPrompt | AI answers: one prompt | Where people find the product | 3 | mrfix | mrfix | answers | Codonic / MrFix / AI answers / Prompts |
| AnswerSources | AI answers: sources | Where people find the product | 4 | mrfix | mrfix | answers | Codonic / MrFix / AI answers / Sources |
| AgentReadiness | Agent readiness | Where people find the product | 5 | hopsesh | hopsesh | answers | Codonic / hopsesh / AI answers / Agent readiness |
| ProductStores | Stores | Stores, open source and communities | 11 | pad | pad | stores | Codonic / Pad / Stores |
| ProductOpenSource | Open source | Stores, open source and communities | 12 | hopsesh | hopsesh | oss | Codonic / hopsesh / Open source |
| ProductCommunities | Communities | Stores, open source and communities | 13 | hopsesh | hopsesh | communities | Codonic / hopsesh / Communities |

Read the research for each surface before designing its screen (`research_notes/web_seo.md`,
`geo_ai_answers.md`, `aso_apple.md`, `aso_google_play.md`, `oss_devtools_growth.md`,
`community_launch_playbooks.md`). The screens should show what actually moves that surface.

## ProductSearch
The search workspace for MrFix. Clicks, impressions, click rate (Search Console, to 9 Jan).
The queries people type, set in `.voice`, grouped by what they want. The pages, each with its
state (indexed, needs a refresh, two pages competing for one query). The Auditor's technical
check (sitemap, structured data, canonical addresses, speed), passed and failed. The content
plan: the next pages and why (a comparison page, a checklist guide, a free tool). Links
earned, and the rule that none are bought or swapped. Proposed changes go out as pull
requests.

## AnswerPrompt
One prompt in depth: "best software to check architectural drawings before submission". The
prompt, large, in `.voice`. A grid of its runs: 4 engines by 8 runs, each cell showing whether
MrFix was named, named first, or absent, so that the scatter itself explains why the figure is
a range. The share with its range for each engine. Two answers side by side, with the products
marked. The sources the answers cited, counted over all runs, and whether MrFix is on each.
A short explanation of why the range is wide. Beside it: the prompt set, how its prompts were
chosen (from real queries and customers' own words), the kinds of prompt, add and remove.

## AnswerSources
Where the engines get their answers, and where MrFix is missing. A table of the cited sources
(generic names: a review directory, a community thread, an industry blog, documentation, a
video, our own guide), with the share of answers that cite each, whether MrFix is there, and
the action with its route and effort. The two ways a product comes to be named: the engine
retrieves a page that names it, or the model already knows it. What each needs. The tasks that
would close the gaps. The honest notes: no text addressed to models, and an `llms.txt` file
helps developer tools only.

## AgentReadiness
For hopsesh: can an assistant or a coding agent find it, read about it, install it and use it
without a person? A checklist with states: documentation readable without scripts, `llms.txt`
(it applies here: a developer tool), an install line that works without prompts, the README's
first screen says what, why and how, package metadata, listings in the places agents look
(registries, curated lists, assistant directories), a changelog a machine can read. The test:
prompts that should lead to hopsesh, and whether each engine names it (soundings). The agent
test: three coding agents were asked to install and use it from the documentation alone, two
succeeded, and where the third stopped. Fixes proposed as pull requests.

## ProductStores
The stores workspace for Pad. App Store and Google Play side by side: the state of the
listing (title, subtitle or short description, Apple's 100-character keyword field,
screenshots, preview video, ratings as read from the store with the date, languages). The
keywords as a table (term, how we show for it as a dated reading, change). The running
listing experiment: two variants, 50% of visitors, day 11 of 14, not read before day 14. The
review replies waiting for approval, and the rule that reviews are never rewarded. What the
collectors keep (Apple's figures expire after 35 days). One listing change waiting for
approval.

## ProductOpenSource
The open source workspace for hopsesh. The repository's health (the README's first screen,
topics, social preview, how often releases come, the install paths: Homebrew and Scoop).
Traffic: unique cloners in 14 days, with the note that GitHub keeps only 14 days, so it is
collected every day. Stars over time as a chart, with marks for what went out. Where visitors
came from, as a table. Curated lists: the pull requests and their state. Issues and
discussions that need an answer (route API). The checklist for the 0.9 launch with its gates.
A link to the Show HN brief (`Brief`).

## ProductCommunities
The communities where hopsesh fits. For each: how well it fits, its rules in one line, the
route, the text tier, the state and age of our account there, the pacing used this week, the
last activity. A map as one chart: fit against openness to makers. The conversations found
this week (link to `Opportunities`). The share of the account's activity that is promotion,
against the limit.
