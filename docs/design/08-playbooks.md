# 08 — Playbooks

The six product-type playbooks, written as plans the Planner can execute, and then the first
plans for MrFix, Pad and hopsesh. [07-blueprint.md](07-blueprint.md) shows where the Planner
sits in the loop, and [22-agent-specs.md](22-agent-specs.md) §7 specifies the Planner itself.

Everything is **Proposed** unless marked. **Decided:** plans are aware of the product type
(D6), a product has one campaign per audience (D7), and the first three products are MrFix,
Pad and hopsesh (D51). Also **Decided:** a person may give a standing approval, and inside it
what a row sends goes out by itself (D59). The by-hand sites stay by hand unless an admin
switches posting on for one (D60). A decision nobody answers is taken after a wait when it can
be undone (D61). The home of these rules is [28-running-alone.md](28-running-alone.md), and §3
says what they mean for a row. Every statement about a store, a site or a community comes from
the research, and is cited by a short name and a section, such as (apple §5):

| Short name | File in `research_notes/SuperSEO discovery and outreach research/` |
|---|---|
| apple | [aso_apple.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/aso_apple.md) |
| play | [aso_google_play.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/aso_google_play.md) |
| ext | [extensions_desktop_plugins.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/extensions_desktop_plugins.md) |
| oss | [oss_devtools_growth.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/oss_devtools_growth.md) |
| b2b | [b2b_security_gtm.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/b2b_security_gtm.md) |
| community | [community_launch_playbooks.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/community_launch_playbooks.md) |
| email | [email_outreach.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/email_outreach.md) |
| seo | [web_seo.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/web_seo.md) |
| geo | [geo_ai_answers.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/geo_ai_answers.md) |
| measure | [analytics_measurement.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/analytics_measurement.md) |
| report | [The research report](../../reports/SuperSEO%20discovery%20and%20outreach%20research.md), section "Six product types need six different plans" |

Each reason in a catalog also says how strong its evidence is, in one word. The words are the
evidence strengths of [16-knowledge-and-learning.md](16-knowledge-and-learning.md) §5.1, in
short form:

| Word here | Strength in chapter 16 | Meaning |
|---|---|---|
| documented | Documented | The store, site or provider says so on its own pages |
| measured | Measured | An independent or academic study with a stated method |
| vendor | Vendor-published | Numbers from a company that sells something in that field. Direction only |
| practice | Practitioner | Advice or a single case, with no data behind it |

The minutes in the "effort" columns, and the weekly totals, are **Assumed**. They are replaced
by measured times once the queue is in use. They are the minutes of a person who gives a yes
for each item. Where a standing approval covers a row its minutes fall away, and what is left
is the weekly review ([28-running-alone.md](28-running-alone.md) §7).

## 1. What a playbook is  (Proposed)

A playbook is what the platform knows about getting one type of product found. It has two
parts.

| Part | Stored as | Changed by |
|---|---|---|
| The instruction layer: how agents should think about this type | `instructions`, layer `playbook`, one per product type ([03-agents.md](03-agents.md) §9) | The platform team, gated by evaluations (`AdminInstructions`) |
| The catalog: one row for each thing worth doing | One `knowledge_items` row per catalog row, of kind `tactic` | Learning adds, merges and retires single rows through the ledger. A playbook is never rewritten whole ([03](03-agents.md) §9) |

[16-knowledge-and-learning.md](16-knowledge-and-learning.md) §4 owns `knowledge_items`. It
already gives an item what most catalog columns need:

| Catalog column (§3) | Held in |
|---|---|
| Plan item | `title` and `statement` |
| Reason | `knowledge_sources`, one row per source with its date, and `evidence_strength` |
| Gate, lead time, effort | The item's gates, lead time and effort |
| The mechanism and the 28-day outcome | `mechanism` and its check ([15-measurement.md](15-measurement.md) §11.2) |
| The playbook it belongs to | `product_types` |
| The engine | `surface`, written with the engine keys of [07-blueprint.md](07-blueprint.md) §4. Rows that only collect, tag or confirm facts carry `measure` or `knowledge`, two values that chapter 16's list of six surfaces must add |

A catalog row needs seven more. They are **new fields** of `knowledge_items`:

| Field | Meaning |
|---|---|
| `key` | A stable name, such as `store.test`. A plan item cites the row by its key and version |
| `also_for` | Traits that bring the row to a product of another type, such as `direct_download` |
| `needs` | Traits the product must have in any case, such as `ios` or `freemium` |
| `not_for` | Traits that exclude the row for a product, such as `launched` on `store.pricing` |
| `phase` | `before_launch`, `launch` or `weekly` |
| `route`, `text_tier` | The defaults. The venue's rulebook entry wins where the two differ |

The six types, with the keys used in `products.type`:

| Key | Type | How products of this type get found, in one line |
|---|---|---|
| `store_app` | Store app | Inside a store that ranks it and reports its own funnel |
| `browser_extension` | Browser extension | In the extension store, where installs are weighed against uninstalls |
| `desktop_plugin` | Desktop software or audio plugin | On its own download page and through editors and hubs, losing people at the operating system's trust prompt |
| `open_source` | Open source or developer tool | On GitHub and in communities that reject machine-written text |
| `appliance` | Security or office appliance | On a buyer's shortlist, which is formed before the vendor hears of the deal |
| `business_platform` | Business platform | By the same buyers, through search, AI answers and the profession's own channels |

A product has one type. It also has **traits**, read from the confirmed profile and stored as
`product_profile.traits` (a **new field**): how it is priced (`free`, `freemium`, `paid`),
where it runs (`ios`, `android`, `mac`, `windows`, `web`), how it is distributed (`store`,
`direct_download`, `package_manager`, `self_hosted`), its licence (`open_licence`,
`source_available`, `closed`), and a few more that rows name in their `needs`: `has_site`,
`audio_plugin`, `agent_tool` (a server, plugin or skill for coding agents), `one_profession`,
`hr_buyer`, `via_partners`, `launched`. A row applies when the product's type is in the row's
`product_types` or the product has a trait in its `also_for`, the product has every trait
in its `needs`, and the product has none of the traits in its `not_for`. That is how Pad, a store app whose host apps are direct downloads, also gets the
download-page rows of the desktop playbook.

## 2. How the Planner turns a playbook into a plan  (Proposed)

The Planner is a subagent with read access only. The supervisor starts it after the Learner,
the Auditor and the Researcher have returned, and saves what it proposes.

| Step | What the Planner does | Done by |
|---|---|---|
| 1. Select | Takes every row that applies to the product by its type and traits (§1). Drops rows the knowledge base marks retired and rows the organization vetoed | Code |
| 2. Check what exists | Marks a row done when the Auditor found it already in place, with the evidence. A product that is already live skips most `before_launch` rows this way | Code, from the audit |
| 3. Check gates | Reads each gate against facts: the project's age, an account's age and standing, the licence, a connection, an asset, a date. A gate is open, blocked until a date, blocked on a named thing, or unknown | Code where a number or a date decides. Otherwise a question to the person, which holds back only that row: the rest of the plan goes on |
| 4. Order | Collection and tagging first, because data expires and attribution cannot be rebuilt later. Then the rows with the longest lead times. Then the weekly rows | Code |
| 5. Keep changes apart | Never schedules two changes to one page or one listing in the same 28-day window, so that each can be judged (measure §12) | Code |
| 6. Fit the effort | Plans the unattended effort first, into the rows that run alone: collection, samples, pull requests, and what a standing approval covers or could cover (API posts and replies, review replies, listing fields, first emails, directory forms). These are fitted to the budget and the pacing, not to the person. Then fits the rows that need the person, such as By hand rows and rewrites, to the minutes the person said they can give for this product: `products.weekly_minutes`, a **new field**, 40 by default. What does not fit is left out of the week, and its reason says so. A By hand row is optional work, so the plan never rests on one ([28-running-alone.md](28-running-alone.md) §3) | Model, checked by code |
| 7. Write the record | For each item: what, why with the row's dated evidence and the audit's finding, what else was considered, the confidence, the gate, the lead time, the mechanism and the proof, the person's effort | Model |
| 8. Hand over | Returns 5 to 15 items to act on ([22-agent-specs.md](22-agent-specs.md) §7). Rows gated to a later date are listed as well and do not count: they cost the person nothing until the gate opens. Each item says how it leaves: by itself, under a standing approval of a named kind (§3), or by the person's own hand | |

The person then accepts or disputes each item on `Onboard4Plan` or `ProductPlan`. An accepted
item becomes tasks inside a campaign. A new campaign and its audience are confirmed by a person
once ([19-workflows.md](19-workflows.md) §5, step 3b). When nobody answers, both are accepted
after the organization's wait, if they are inside the budget and need no new connection or
account, and that can be undone until the campaign's first item has left (28 §4). An item
that nobody answers does not wait
for ever (**Decided**, D61). After the organization's wait, `default_wait_hours`, 24 by default,
the platform accepts it, if it is inside the budget and needs no new connection. The item is
marked as decided without the person, the weekly review lists it under "Decided without you",
and `decision.undo` takes it back ([28-running-alone.md](28-running-alone.md) §4). An item that
needs a new connection, or money beyond the budget, keeps waiting, and holds back nothing but
itself.

With the plan, the supervisor proposes the standing approvals that its rows could run under
(`standing.propose`): each for one place and one account, with three example drafts.
Onboarding ends by asking how much the platform should do alone, and offers them as starters.
Nothing is switched on without the person's yes. Later the supervisor proposes one when a
person has approved the same kind of item as written several times (28 §2.5 and §7).

The Planner runs again at every 28-day reading, when a gate opens, when a dated change arrives,
and when an accepted revision changes the plan.

When it cannot do its work:

| What goes wrong | What happens |
|---|---|
| A gate is unknown, such as whether the maker's account may post a Show HN | The item is proposed as blocked with the reason "unknown", and one task asks the person to check. The rest of the plan goes on |
| A row's evidence is old: its last verification is past the row's review date | The item is still proposed, with lower confidence and the date shown. A Researcher run is asked for |
| The product type is uncertain | The Learner's best type is used, its confidence is shown, and the plan is limited to the rows every product with a site gets (§3) until the person confirms the type |
| The knowledge base has too little for this product | Fewer items, each marked low confidence (chapter 22 §7) |
| A connection is missing | Rows that need it are blocked on it. The first item of the plan is to connect it. Connecting is a person's act (D34), so this item is never accepted by default |
| The person gives no weekly minutes | The default is used and said |
| A person disputes an item | The Planner changes it or withdraws it. It never proposes the same item again unchanged |
| Nobody answers a proposed item | After the organization's wait it is accepted, when it is inside the budget and needs no new connection. Otherwise it keeps waiting and holds back only itself (28 §4) |
| Nobody takes up a By hand row | Its task ends as `not_posted`. Nothing waited on it. The supervisor plans around it, and the plan says which rows that run alone got the effort (28 §3) |

## 3. How to read a catalog, and the rows every product gets  (Proposed)

| Column | Meaning |
|---|---|
| Key | The row's stable name. The prefix is the playbook: `base`, `store`, `ext`, `desk`, `oss`, `sec`, `biz`, and `b2b` for rows the two business types share. A key names a row, not a task. The tasks a row asks for have the kinds of the engine chapters (09 to 16, each in its catalog of tasks), written `<engine key>.<kind>` with the engine keys of [07-blueprint.md](07-blueprint.md) §4: the row `store.reviews` asks for `stores.review_reply` tasks, and the row `oss.lists` for `oss.list_submission` |
| Plan item | What is done |
| Reason | The finding, the note it is in, and the strength word |
| Gate | What must be true first. "—" means nothing. A gate that is the person's answer or act holds back only its own row |
| Lead time | How early it must start, or when its effect can first be read |
| Route | **API**, **Browser**, **By hand** or **Pull request**, in the words of the product. "—" means nothing leaves the platform: a collector, a check, a minted link, a decision. A By hand row is optional work: the platform prepares it and offers it, and nothing waits on it ([28-running-alone.md](28-running-alone.md) §3) |
| Text tier | **Brief only**, **Assisted draft** or **Draft ok**. "—" means there is no text. The venue's rulebook entry decides in the end |
| Effort | The person's minutes when they give a yes for each item. A row inside a standing approval costs none: it is read in the weekly review |

The route also fixes the release ([01-operations-and-mcp.md](01-operations-and-mcp.md) §3). A
release of the strength `person` is met in one of two ways (**Decided**, D59): a person's yes
for that exact item, or a standing approval whose scope the item is inside
([28-running-alone.md](28-running-alone.md) §1 and §2). The kinds of standing approval are
the closed list of 28 §2.2.

| Route of the row | How it is released | Can a standing approval cover it |
|---|---|---|
| API: a post or a reply on a network | `person` | Yes, in a place whose text tier is Draft ok: `post_api` and `reply_api`. An Assisted draft still needs the person's rewrite, and a Brief only place gets no draft |
| API: a reply to a store review | `person` | Yes: `review_reply`, for a range of stars |
| API: a change to a store listing | `person`. It goes out in the organization's name | Yes: `listing_change`, for the fields it names. Never the start of a listing experiment |
| API from the outreach mailbox | `person`. A sequence is released once, with its people, its caps and its dates | Yes: `email_first`, for first emails and their follow-ups to new people who match an audience rule, inside the sequence caps. And `email_answer`, for answers by kind of reply. Never an answer to a complaint or a hostile message |
| Browser inside a signed-in scope | `person` (D26) | In two cases only. A directory's form: `directory_form`. A by-hand site where an admin switched on "Let the platform post here as me": `browser_post` (**Decided**, D60), with the strict pacing of 28 §3: half the rulebook's pace, and at most one post a day for each account and place |
| Browser outside a signed-in scope, such as a directory's form | The listing text is approved by a person once, as an item. Each submission is then `browser.act` with `confirm`: it passes the guardrails and is recorded, with no release for each form (D26) | `directory_form` widens where the approved text may go: to directories of a named kind, with no yes for each directory |
| By hand | None. The person's own posting is the act | No, and none is needed. The row is optional work and blocks nothing |
| Pull request | The platform opens it on the customer's own repository by itself, and merging stays with the customer. An admin may tighten this in the autonomy table ([03-agents.md](03-agents.md) §6) | No kind, and none is needed |

The text that a directory's form carries is still text the person has approved once, because
the owner's rule is that nothing public goes out without a yes
([06-first-customer.md](../brainstorm/06-first-customer.md) §3,
[23-guardrail-catalog.md](23-guardrail-catalog.md) §14).
`ProductPlan` shows such a listing with the gate "you approved the text".

Inside a standing approval an item leaves by itself only when all eight checks pass with none
overridden, the second reader agrees, the caps and the budget have room, no breakpoint matches,
no pause is on, and the text was written by a platform agent or a member (28 §2.3). An item
that a check or the second reader flags becomes an ordinary request and says why. A full cap
makes it wait for the next day, not for a person. Some things always need a yes for the item,
whatever stands (28 §2.2). Five of them touch a playbook's rows: the start of a listing
experiment, an answer to a complaint or a hostile message, the first use of a newly connected
account, anything a breakpoint catches, and any text that a person's coding agent supplied.
An organization that gives no standing approval works row by row, as before: every `person`
row waits for a yes.

Each playbook ends with a table of what the person does each week. Its minutes are the week
of an organization that gives no standing approval. Its last column says what becomes of the
row when one is given: it goes out by itself and is read in the weekly review (28 §7), or it
stays the person's. A By hand row is optional in both cases, and a week in which the person
does none of them is a normal week.

These rows apply to every product that has a site. Chapters 09, 10 and 15 hold their detail.

| Key | Plan item | Reason | Gate | Lead time | Route | Text tier | Effort |
|---|---|---|---|---|---|---|---|
| `base.facts` | Confirm the fact sheet and the never-say list | Every draft is checked against them. Nothing is drafted before | — | Before the first draft | — | — | 15 once |
| `base.collect` | Connect Search Console, Analytics and Bing Webmaster Tools, and start the collectors | Search Console lags 2 to 3 days and Analytics re-credits for up to 12. A verdict needs a stored 28-day window to compare with (measure §12, documented) | A person connects (D34) | 28 days to the first baseline | — | — | 15 once |
| `base.links` | One tagged link per placement | Visits from chat apps and several networks arrive with no referrer. A link that exists in one place is the only dependable evidence (measure §6, measured, 2023) | — | — | — | — | 0 |
| `base.site` | The technical baseline: title, text, canonical address and structured data in the first HTML, an accurate sitemap, page speed inside Google's three limits. Software markup with name, category, system and price, and ratings only where first-party reviews are on the page | Google's documented baseline. Misused rating markup was a shared trait of demoted sites (seo, documented and vendor) | The GitHub App on the site's repository | Days to be indexed | Pull request | Draft ok | 5 each |
| `base.crawlers` | Check that `robots.txt` and the firewall admit the engines' search crawlers and user-triggered fetchers. Submit the site to Bing | Blocking a training crawler does not remove a site from answers. Blocking a search crawler does. Firewalls block even where `robots.txt` allows (geo, documented) | As above | Days | Pull request | — | 5 once |
| `base.answers` | Pages whose titles and paragraphs match the questions people ask, with plain facts, prices and dates. Update an existing page before adding one | The pages an engine retrieved explained about 32% of the variation in citations, page properties 2.8%. 75% of cited pages were updated within a year (geo, measured and vendor) | `base.facts` | The next sample for AI answers. A quarter for search | Pull request | Draft ok | 10 each |
| `base.compare` | A few honest comparison pages that say who each alternative suits | 51.1% of ChatGPT's citations in 40 software categories pointed at vendors' own pages, mostly comparisons. Self-ranked "best" lists at volume are a demotion pattern (geo, seo, vendor) | The facts about the other product are confirmed | As above | Pull request | Draft ok | 15 each |
| `base.tool` | One working free tool, or one hands-on guide with original data | Links to guides inside Google's AI features were clicked at 1.4 times the usual rate, home pages at 0.06 (seo, vendor) | — | A quarter | Pull request | Draft ok | 15 each |
| `base.panel` | An AI answer panel: 12 to 20 needs that do not name the product, in 3 to 5 wordings each, so about 40 to 60 prompts, at least 8 runs of each on each engine in each window, read from the consumer interface | One answer is noise. A leader shows after 7 or 8 runs (geo, measured) | A person releases the first prompt set (`sample.set_release`, `person`). A later version, or the renewal of a set that ends, that nobody answers within the organization's wait is released for the next round, inside the sampling budget (D61, [10-engine-ai-answers.md](10-engine-ai-answers.md) §5.1). The weekly rounds, 2 runs of each prompt on each engine, then run inside the sampling budget with nobody there | 28 days a reading | — | — | 10 once |
| `base.directories` | A short list of 10 to 20 real directories, each with its own link | About 160 submissions gave 171 visits and 2 traced sign-ups, and one site sent more than half (community §7, one maker's account) | The listing text is approved once, as an item (above) | — | Browser where the form needs no sign-in, or where a standing approval of kind `directory_form` covers the directory. Otherwise By hand | Draft ok | 5 each By hand. None for a form the browser fills |
| `base.press` | A press page: price, platforms, date, store link, raw images | It serves editors, newsletter writers and creators alike (community §8, practice) | Images show demo data only | — | Pull request | Draft ok | 10 once |
| `base.heard` | Ask "how did you hear of us" at sign-up or first run | The only input for what cannot be tagged (measure §6, practice) | A change in the product | — | Pull request | — | 5 once |

Every playbook also inherits the rules of [07-blueprint.md](07-blueprint.md) §8. They are
checks, not rows, and no plan can leave them out.

## 4. Store apps: free, freemium and paid  (Proposed, from the research)

**How they get found.** Inside the store. Apple names what its search reads: the name, the
subtitle, the keyword field and the primary category, plus behaviour (downloads, ratings and
reviews). The description and the promotional text do not rank (apple §1). Google says only
that ratings, reviews, downloads "and other factors" count. What it does publish are quality
gates: above a crash rate of 1.09% or a "not responding" rate of 0.47% over 28 days, Play may
reduce an app's visibility (play §1). Both stores now read the listing with language models,
so plain copy that states use cases serves a keyword index and a model at once. Neither store
tells the developer where the app ranks for a search term. What a plan can drive and measure
is outside demand that lands on a tagged store link.

| Order | Engine | Weight | Why |
|---|---|---|---|
| 1 | `stores` | Main | The store ranks the app and reports its own funnel by source and campaign |
| 2 | `communities` | Strong | Request threads and creators send people who already want the thing. The link carries a campaign token |
| 3 | `search` | Supporting | "How do I" guides on the product's own site, each ending at the store |
| 4 | `outreach` | Supporting | One email to one named editor or creator at a time |
| 5 | `answers` | Measure first | No study covers how assistants recommend consumer apps (geo). Sample, and act only on what the samples show |

| Phase | What happens | Ends when |
|---|---|---|
| Before launch | Both consoles connected and collected daily. The pricing model decided. On a new personal Play account, the closed test: 12 testers for 14 continuous days. Listing text, screenshots from a scripted demo, campaign tokens, a press page. On Apple, a pre-order or a public TestFlight link, and a featuring nomination 3 weeks to 3 months ahead | The listing is live and the first numbers are stored |
| Launch | A staggered sequence and not one burst (community §9): a small first exposure, fixes, the main venue, a second venue days later with another angle, then one community at a time inside each cap. The calendar is built around the days the maker can answer | Each spike is over, in about 48 hours |
| Weekly loop | Answer request threads by hand. Reply to low-star reviews once the fix has shipped. One listing change or one test at a time. Read the numbers at 28 days. Keep the listing current | — |

| Key | Plan item | Reason | Gate | Lead time | Route | Text tier | Effort |
|---|---|---|---|---|---|---|---|
| `store.collect` | Connect both consoles and collect every day from the first day | Apple deletes report files after 35 days and stops a report request that is left unread. Nothing arrives by webhook (apple §5, documented) | Apple: a key made inside the account, and one step by an account admin to switch the reports on. Play: a service account with the account-level permission for bulk reports. A person connects (D34) | Apple is complete after 2 to 3 days. Play's files are monthly, 3 to 7 days late | — | — | 20 once |
| `store.tokens` | One campaign token per channel, not per post: Apple's `pt` and `ct`, Play's `referrer` with `utm_source` and `utm_campaign` | Apple shows a campaign after 5 first-time downloads. Play groups low volumes under "Other" (apple §6, play §7, documented) | — | — | — | — | 0 |
| `store.apple_text` | Apple's name (30 characters), subtitle (30) and keyword field (100, repeating no word of the name, subtitle or category). Then the keyword fields of the extra locales the storefront indexes | Apple's documented text fields. That words do not combine across locales is vendor-tested only (apple §1) | `ios`. A key that may write | Goes live with an app version. **Assumed** from apple §1, which says only that promotional text needs none | API | Draft ok | 5 |
| `store.play_text` | Play's title (30), short description (80) and full description (4,000) as plain use-case copy, with no ranking, price or call-to-action words in the title or the images | Repeated keywords can lead to suspension. Ask Play and Gemini summarise the listing and its reviews (play §1, documented) | `android` | Days | API | Draft ok | 5 |
| `store.vitals` | Watch the crash rate and the "not responding" rate, and alert before 1.09% or 0.47% | Above them Play may show the app less (play §1, documented) | `android` | A 28-day measure | —. The fix is the team's own work | — | 0 unless alerted |
| `store.assets` | Screenshots and a preview captured from a scripted demo: at least four at 1,080 pixels on Play, and a search-results image or looping video on Apple | Play's minimum for its recommendation formats. Apple's search row became a creative surface in October 2026, on iOS 27 and later (play §1, apple §1, documented) | Demo data only | Apple: with an app version, **Assumed** as in the row above | API | — | 10 to approve. None where a standing approval of kind `listing_change` names the screenshots |
| `store.pages` | One keyword-assigned custom product page (Apple, up to 70) or keyword-targeted custom listing (Play, up to 50) for each distinct use case | Traffic per page is the closest either store gives to keyword-level data (apple §1, play §2, documented) | More than one use case. Readable only after 5 first-time downloads on Apple or a minimum of impressions on Play | Apple reviews pages apart from app updates | Apple: API. Play: By hand in the Console, which has no public API for them | Draft ok | 10 each |
| `store.test` | One listing test at a time, on one large element, on the busiest localization | Apple: one test, three treatments, 90 days, a result flagged at 90% confidence. Play: one default-graphics experiment or up to five localized ones. A small app rarely reaches confidence, so only large changes are worth testing (apple §2, play §2, documented) | No other change to that listing in the window | At least 14 days. Never read before its end | Apple: API. Play: Browser as the signed-in user after a person's release, and By hand in the Console until phase 5. The start of a test always has its own yes: it is never inside a standing approval (28 §2.2). Results are on console screens only | Draft ok | 5 to approve, 5 to set up on Play |
| `store.prompt` | Ask for a rating after real use. Never at first launch, never after a "do you like it?" question | Apple allows three prompts in 365 days. Play's quota means the dialog may not show (apple §2, play §2, documented) | The app's repository | With the next version | Pull request | — | 5 |
| `store.reviews` | Reply to a low-star review once the fix has shipped | On both stores the reviewer is told and can change the review. Through Play's API a reply has 350 characters and the review must be from the last week (apple §2, play §2, documented) | A fix to point to | Play: within 7 days of the review | API | Draft ok | 2 each. None inside a standing approval of kind `review_reply`, which names a range of stars |
| `store.nomination` | An Apple featuring nomination | Apple asks for 2 to 3 weeks at least, up to 3 months, and names seven quality factors. No outcome is reported back, so browse traffic is watched (apple §3, documented) | `ios`. A dated launch or major update | 3 weeks to 3 months before | API | Draft ok | 5 |
| `store.closed_test` | Schedule Play's closed test before any launch date | 12 testers opted in for 14 continuous days, then an application for production access (play §5, documented) | A personal Play account made after 13 November 2023 | 14 days and the review | By hand | — | 30 once |
| `store.pricing` | Decide the pricing model before launch. Freemium on Apple: promoted in-app purchases and offer codes. Paid: a pre-order 2 to 180 days ahead and a public TestFlight link | A free app on Play can never be made paid. Promoted purchases can show in search, and pre-orders count as conversions (play §4, apple §4, documented) | Not `launched` | Before launch | By hand in App Store Connect | — | A decision |
| `store.video` | One short vertical video, and a listing kept current | Google's own checklist for Ask Play, Gemini and Play Shorts. Whether every developer can upload was not confirmed (play §3, documented) | `android`. Demo data only | — | By hand | — | 15 once |
| `store.threads` | Answer request threads where the audience talks, one community at a time | In the one launch with a full funnel, Reddit sent the fewest sign-ups and the best sign-up-to-paid rate (community §11, one vendor's case) | The account's standing, and the community's cap | — | By hand | Assisted draft | 5 each |
| `store.editors` | One email to one named editor or creator whose recent work fits: under 200 words, one follow-up after 3 to 7 days | 88% of journalists disregard a pitch outside their beat, and 50% anything that looks like mass mail (email, a vendor's survey) | `base.press`. A way to give access: a person who redeems an Apple promo code cannot rate the app | — | API, from the outreach mailbox | Assisted draft | 5 each |

| Number | Source | Delay and floor | Read it as |
|---|---|---|---|
| Impressions, page views and first-time downloads by source type, territory and campaign | App Store Connect's report files | Complete after 2 to 3 days. Rows under 5 users are left out | The funnel. Split it only where the counts allow |
| Installs and listing visitors by search term, source and campaign | Play's monthly files | Monthly, 3 to 7 days late. Low volumes are "Other" | Which searches and channels bring installs |
| Listing clicks and click rate, peer benchmarks, test results | Console screens only, read through the browser as the signed-in user | From phase 5 | Whether a test won |
| Crash and "not responding" rates | Play's reporting API | A 28-day measure | A gate, not a goal |
| Ratings and reviews | Both stores' APIs, polled | No webhook exists | Count and average per territory |
| Keyword readings | Samples bought from outside | Results vary with personalisation | "Among the first results or not", on two days |

Never concluded: a rank for a search term from the console, a test before its end, a campaign
below the floor, or a change in a breakdown that the store hides for small numbers.

Common mistakes:

- Keyword-list copy. It is a suspension risk on Play and a poor input for the stores' models.
- Copying the store's rating into the site's markup. Google wants ratings given by users on
  that page (seo).
- A rating prompt at first launch.
- Reading a test early, or making two changes to one listing in one window.
- A campaign token for every post. Nothing clears the floor of five.
- Launching on Product Hunt with no audience: it multiplies an audience and does not supply
  one. One team got 1 upvote after six weeks of preparation (community §3).
- Treating "Apple reads the words inside screenshots" as a fact. One vendor saw ranks move,
  another says there is no proof (apple §1). Captions are for people.
- Short video for a tool. One maker's 12,400 views brought 37 visitors and no sign-ups
  (community §6).
- Leaving Apple's report request unread. It stops without a word.

| What the person does each week | Minutes | Route | With a standing approval (§3) |
|---|---|---|---|
| Answers two or three request threads in their own words | 15 | By hand | Stays the person's, and optional. Only where an admin switched "posts as you" on for the place can `browser_post` cover it |
| Approves the review replies | 5 | API | `review_reply`: replies inside its range of stars go out by themselves. The others wait for a yes |
| Approves one listing change, or sets up one test. One per listing per window | 5 | API or By hand | `listing_change`, for the fields it names. A test's start keeps its own yes |
| Approves one email to an editor or a creator | 5 | API | Stays the person's: it is an Assisted draft, which needs the rewrite |
| Merges a pull request on the site | 3 | Pull request | The platform opens it by itself. The merge stays the person's |
| Reads the week's numbers | 2 | — | Part of the weekly review |
| **Total** | **35** | | The weekly review, the merges, and the by-hand rows the person chooses to do |

## 5. Browser extensions  (Proposed, from the research)

**How they get found.** In the Chrome Web Store, search is ranked on the listing's metadata,
and the overall ranking uses ratings and "the number of downloads vs. uninstalls over time",
with setup, onboarding and ease of use named as factors (ext §1). So the first minute after
install is a ranking input: installs that turn into quick uninstalls hurt. Badges do not raise
rank. Self-nomination for the Featured badge is gone, and since 16 December 2026 "Editors'
choice" is editorial only. The one badge a developer can still earn is Established Publisher.
A new publisher gets two extension slots. The store's API now returns the whole funnel, so
this is the best-measured surface of all.

| Order | Engine | Weight | Why |
|---|---|---|---|
| 1 | `stores` | Main | Metadata relevance, then installs against uninstalls. Fully readable by API |
| 2 | `communities` | Strong | The people the extension serves, in their own places. A tagged store link attributes every install |
| 3 | `search` | Supporting | A guide or a standard-length video that answers one "how do I" search |
| 4 | `answers` | Measure first | No study covers extensions (geo) |
| 5 | `outreach` | Light | A few newsletter writers or creators, one at a time |

| Phase | What happens | Ends when |
|---|---|---|
| Before launch | Publisher identity verified early, since the badge needs months. Name, summary, description and images. The onboarding page and the uninstall survey in the code. Tagged links minted. The slot limit planned for | The item is published and the API returns numbers |
| Launch | As for store apps: staggered, each step with something new | Each spike is over |
| Weekly loop | Read installs against uninstalls and the survey answers. Answer threads by hand. Reply to reviews. One listing change per window | — |

| Key | Plan item | Reason | Gate | Lead time | Route | Text tier | Effort |
|---|---|---|---|---|---|---|---|
| `ext.collect` | Connect the Chrome Web Store and collect its numbers daily | API v2 returns impressions, page views, installs, uninstalls and users, one dimension a call. The store's optional Analytics property keeps 2 months (ext §1, documented) | A person's Google sign-in with a read-only scope (D34) | — | — | — | 10 once |
| `ext.links` | Tag every link to the listing with `utm_source`, `utm_medium` and `utm_campaign` | The store forwards these values and the API returns them (ext §1, documented) | — | — | — | — | 0 |
| `ext.text` | The name (75 characters at most) and the 132-character summary, matched to what people search for | These are the fields shown in search results, and metadata is a stated ranking input (ext §1, documented) | — | The store reviews changes | By hand in the developer dashboard | Draft ok | 10 |
| `ext.lint` | Check the description: no keyword lists, no keyword more than 5 times, no anonymous testimonials | Listing policy. A breach means rejection or suspension (ext §1, documented) | — | — | —: a mechanical rule on every draft | — | 0 |
| `ext.images` | Five screenshots at 1280×800, the small promo tile and the marquee image | A missing icon, description or screenshot means rejection (ext §1, documented) | Demo data only | — | By hand in the dashboard | — | 10 once |
| `ext.onboarding` | A short page on first install that gets the user to one successful action, and an uninstall address with a one-question survey | Ranking weighs installs against uninstalls. The platform's hooks exist for this (ext §1 and §4, documented) | The extension's repository | With the next version | Pull request | Draft ok | 10 |
| `ext.verify` | Complete publisher identity verification early | Established Publisher needs verification and "at least a few months" of clean record (ext §1, documented) | — | Months | By hand | — | 15 once |
| `ext.privacy_address` | Give the listing a privacy policy address | The store requires one for every new submission and update from January 2027 (ext §1, documented). The text of the policy is the owner's, not the platform's | — | Before the next submission | By hand | — | The owner's |
| `ext.reviews` | Reply to reviews, knowing the user is not told | "Users will not be notified when you reply to a review." The API has no reply method (ext §1, documented) | — | — | By hand | Draft ok | 2 each |
| `ext.other_stores` | List on Edge Add-ons and Firefox, and nominate for Firefox's Recommended programme by email | Edge ranks on name, description, popularity and ratings. Firefox takes nominations and reads tags on listing links. Its programme page dates from 2019 (ext §1, documented) | A build for each browser | — | By hand | Draft ok | 30 once |
| `ext.slots` | Plan around two extension slots. No "lite" and "pro" pair, no duplicates | The default limit for new publishers, raised with quality and usage. Duplicates are a spam-policy risk (ext §1, documented) | A new publisher | — | — | — | A decision |
| `ext.threads` | Answer questions where the extension's users talk | Outside demand on a tagged link is the path a plan can drive and measure (ext §1, the note's inference) | The account's standing, the community's cap | — | By hand | Assisted draft | 5 each |
| `ext.video` | One standard-length video that answers a "how do I" search, with the tagged link in its description | Search-driven tutorials can convert where short video does not (community §6, self-reported) | Demo data only | — | API to YouTube | Draft ok for the description | 30 once |

| Number | Source | Delay and floor | Read it as |
|---|---|---|---|
| Impressions, page views, installs, uninstalls, users, by campaign, source and country | The store's API v2 | Daily. One dimension a call | The funnel from being shown to being removed |
| Installs against uninstalls | The same | — | The health of onboarding, and a ranking input |
| Answers to the uninstall survey | The product's own page | — | Why people leave, as counts |
| Rating and reviews | The store's API | — | Recent reviews weigh more |
| Weekly users on Edge | The Edge dashboard, a screen only | — | A reading by hand, or by browser from phase 5 |

Never concluded: that a badge raises rank (the store says it does not), or that an
impression-to-install rate is good or bad against others, since no reliable benchmark was
found.

Common mistakes:

- Repeating a keyword more than five times.
- Driving installs that leave at once. The uninstalls count against the item.
- Planning three extensions as a new publisher.
- Waiting for a badge.
- Expecting a reply to reach the reviewer.
- Collecting through API v1, which ends on 30 June 2027. The planner tracks the date.

| What the person does each week | Minutes | Route | With a standing approval (§3) |
|---|---|---|---|
| Answers one or two threads in their own words | 10 | By hand | Stays the person's, and optional. `browser_post` only where "posts as you" is on for the place |
| Posts the replies to reviews | 5 | By hand | Stays the person's: the store has no way to reply but its dashboard. Optional |
| Publishes one listing change, at most one per window | 5 | By hand | Stays the person's: the store's API does not take listing text |
| Merges a pull request | 3 | Pull request | The platform opens it by itself. The merge stays the person's |
| Reads installs against uninstalls and the survey | 2 | — | Part of the weekly review |
| **Total** | **25** | | Little changes: this playbook leaves by hand. Collection, the lint and the pull requests run alone |

## 6. Desktop software and audio plugins  (Proposed, from the research)

**How they get found.** There is no store funnel unless the product is also in a store. The
largest loss that can be avoided sits between the click and the first run, at the operating
system's trust prompt. On Windows a newly signed binary can still show a SmartScreen warning,
reputation takes "several weeks and hundreds of clean installs", and an EV certificate no
longer skips it. On macOS a build that is not signed and notarized can no longer be opened
with a Control-click (ext §2 and §3). Editors and hubs are people with stated preferences.
TidBITS prints its exact pitch format and warns against pitches written by AI. KVR Audio,
the largest audio plugin database, says on its submissions page that AI agents must not
email it (ext §2 and §5). So here the platform prepares, and the person writes and sends.

| Order | Engine | Weight | Why |
|---|---|---|---|
| 1 | `search` | Main | The product's own site and download page are the whole funnel, and the only place it can be measured |
| 2 | `stores` | Strong | The Microsoft Store removes the warning from the first day. Package managers reach people who already use one |
| 3 | `communities` | Strong | A few communities and hubs with scarce posting slots |
| 4 | `outreach` | Supporting | Editors, one at a time, each in their own stated format |
| 5 | `answers` | Measure first | Sample it. Nothing specific is known |

| Phase | What happens | Ends when |
|---|---|---|
| Before launch | Every build signed, and notarized on the Mac. A download page with one main button. The first-run event in the product's own analytics. The press kit. For plugins, a database entry with exact format tags | A stranger can download and run it without a warning they were not told of |
| Launch | The scarce slots are spent on the strongest release: the one monthly post, the one news item per release, the editors' emails | — |
| Weekly loop | Mostly quiet between releases. Answer where asked. One page per format or host. Read page-to-download and download-to-first-run | — |

| Key | Plan item | Reason | Gate | Lead time | Route | Text tier | Effort |
|---|---|---|---|---|---|---|---|
| `desk.sign` | Sign and notarize every Mac build. Sign every Windows build with one identity, and ship fewer, longer-lived builds | The trust prompts above. Code-signing certificates now last at most 460 days, and a renewal may reset reputation (ext §3, documented) | A developer identity and a certificate | Weeks for Windows reputation | Pull request, to the build pipeline | — | The team's |
| `desk.ms_store` | List the Windows app in the Microsoft Store, as a package or as an installer by address | The only route with no warning from the first day. Registration is free (ext §3, documented) | `windows` | Store review | By hand in Partner Center | Draft ok | 45 once |
| `desk.warning_copy` | Outside the Store, explain the SmartScreen prompt beside the download button | Microsoft's own advice to "communicate with early adopters" (ext §3, documented) | `windows`, `direct_download` | — | Pull request | Draft ok | 5 |
| `desk.page` | Detect the visitor's system, show one main button, and state pairing needs or beta limits before the download | No test data was found. Stating limits early follows the stores' own onboarding advice (ext §4, practice) | `direct_download` | — | Pull request | Draft ok | 5 |
| `desk.first_run` | Count downloads and first runs in the product's own analytics | A directly distributed app has no exposure data from Apple or Microsoft at all (apple §8, ext §2) | A change in the product | — | Pull request | — | 5 |
| `desk.winget` | A winget manifest | It needs a direct HTTPS installer address, a silent install and clean antivirus results. No install counts come back (ext §3, documented) | `windows` | Automated checks, then review | By hand: the platform prepares the manifest and the person opens the pull request | — | 15 once |
| `desk.cask` | A Homebrew cask, only when the project is notable enough | 75 stars, or 225 for a self-submission, on a repository at least 30 days old. A vendor's own tap must be trusted by each user (ext §2, oss §3, documented) | `mac`. The thresholds | 30 days of repository age | By hand | — | 15 once |
| `desk.editors` | Pitch editors one at a time, in each outlet's stated format, with a press kit and a reviewer licence. Answer replies personally | TidBITS asks for a plain subject line, the problem first, a fact block and one screenshot, and says AI-written pitches "often don't do it very well" (ext §2, documented) | `base.press` | — | API from the outreach mailbox. By hand where the outlet's rulebook entry says so | Assisted draft | 10 each |
| `desk.slots` | Keep the scarce community slots, such as one promotional post in 30 days or a weekly thread, for the strongest release | Posting caps per community. The rules of r/macapps were read only through third parties (ext §2) | Earlier participation in that community | Months of account history | By hand | Assisted draft | 10 each |
| `desk.plugin_db` | A developer account at KVR Audio, a product entry with exact format tags, and one factual news item per release | KVR edits out hyperbole and says AI agents must not email it (ext §5, documented) | `audio_plugin` | — | By hand. The venue is marked person only | Brief only | 20 a release |
| `desk.free_plugin_press` | Email Bedroom Producers Blog directly about anything free, and consider KVR's yearly Developer Challenge | The blog reports 300,000 monthly visitors and 40,000 newsletter readers. The challenge had 56 entrants in 2026 (ext §5, the outlets' own figures) | `audio_plugin`, `free` or a free edition | — | By hand | Assisted draft | 10 each |
| `desk.formats` | One compatibility page per plugin format and host (VST3, AU, AAX, CLAP) | Each is a separate search need. No source measured the demand (ext §5, practice) | `audio_plugin` | A quarter | Pull request | Draft ok | 10 each |
| `desk.free_edition` | A free edition for an email sign-up, with the paid step designed from the start | Developers' anecdotes only. Most of such a list will not buy (ext §5, practice) | `paid` | — | — | — | A decision |

| Number | Source | Delay and floor | Read it as |
|---|---|---|---|
| Page to download, download to first run | The product's own analytics | Needs `desk.first_run` | The funnel, and where the trust prompt costs |
| Acquisitions by campaign | Partner Center, by the `cid` campaign id | Documented for packaged apps. Unclear for installers by address | Store installs per channel |
| Cask installs | Homebrew's public figures | It counts operations, not people | A trend |
| Visits from each tagged link | Analytics | — | Which placement worked |
| Mac App Store numbers | App Store Connect, if the app is listed there | Fewer tools than on iOS | As for a store app |
| winget, download sites, plugin hubs | Nothing is exposed | — | Shown as "no source", never estimated |

Never concluded: that a hub or an editor "sent" a number that only referral visits can show.

Common mistakes:

- Shipping unsigned, or counting on an EV certificate to skip the warning.
- Many short-lived builds, each starting its reputation again.
- A pitch that reads as written by a machine or sent to a list.
- Any email from an agent to a venue that forbids it.
- Spending the one monthly slot on a small release.
- Submitting a cask below the thresholds.
- A free plugin with no paid step planned.

| What the person does each week | Minutes | Route | With a standing approval (§3) |
|---|---|---|---|
| Rewrites and approves one pitch, or writes one hub entry in a release week | 10 | API or By hand | Stays the person's: a pitch to an editor is an Assisted draft, and a hub entry is their own |
| Answers where the product was asked about | 10 | By hand | Stays the person's, and optional |
| Merges a pull request | 3 | Pull request | The platform opens it by itself. The merge stays the person's |
| Reads the download funnel | 2 | — | Part of the weekly review |
| **Total** | **25**, and about an hour more in a release week | | Little changes. The scarce slots are the person's to spend |

## 7. Open source and developer tools  (Proposed, from the research)

**How they get found.** On GitHub itself, through launch venues, package managers, curated
lists and newsletters, and now through coding agents. The venues answered a flood of
machine-written volume with written rules. Hacker News says "please don't put generated text
in HN posts" and "please don't automate posting". The main `awesome` list does not accept
fully AI-generated pull requests (oss §2). So on these venues the platform prepares and a
human account holder writes and posts. Two gates follow: the history of the account, and the
age of the project. What a good launch buys is real and short. For top-scoring Show HN posts
about 92% of the star effect fell inside 48 hours (oss §2). The goal also includes
contributors, and for them the measure is how fast a person answers. Coding agents choose
mostly from memory and from the project's existing stack, so the leverage is at project
creation and in the documentation an agent reads (oss §4).

| Order | Engine | Weight | Why |
|---|---|---|---|
| 1 | `oss` | Main | The repository is the product page, and GitHub reports its own traffic |
| 2 | `communities` | Strong | One launch venue gives the largest early spike. Each wants the maker's own words |
| 3 | `answers` | Strong | Agent readiness: whether an assistant or a coding agent can find, read, install and use the project |
| 4 | `search` | Supporting | The documentation, and comparison and migration pages |
| 5 | `outreach` | Light | A newsletter through its own process. Never a maintainer by harvested email |

| Phase | What happens | Ends when |
|---|---|---|
| Before launch | The GitHub App installed and traffic stored from that day. The repository's face. A tagged release. The project's own tap or bucket. The posting accounts active for months. Documentation an agent can read. At least 28 days of stored traffic, so the launch has something to be compared with | Every gate of `oss.show_hn` is open |
| Launch | One or two days. The release, then the main venue by hand, with the maker present for 48 hours. Days later a second venue with another angle. Then the lists whose age gate is open | A week after: the spike is over, and the fixes it asked for are released |
| Weekly loop | Answer issues within 48 hours. A release on a regular rhythm. One list or package step as each gate opens. Take part in the communities with nothing to promote | — |

| Key | Plan item | Reason | Gate | Lead time | Route | Text tier | Effort |
|---|---|---|---|---|---|---|---|
| `oss.collect` | Install the GitHub App and store traffic every day from that day. Snapshot the download counters too | Only the last 14 days and the top 10 referrers and paths are exposed. PyPI's statistics keep 180 days, crates.io 90 per version, Homebrew 365 (oss §8 and §3, documented) | The App with read access to Administration, which the connect screen has to explain | From the first day | — | — | 10 once |
| `oss.face` | Up to 20 topics, a 1280×640 social preview, and a README whose first screen says what, why and how, with an install line | Topics feed topic pages and search. README organisation correlates with popularity, which is not proof of cause (oss §1, documented and measured) | — | — | Pull request. Topics and the preview are repository settings | Draft ok | 10 |
| `oss.releases` | Tagged releases with notes, on a regular rhythm | A release notifies watchers and meets the entry rules of Homebrew and awesome-selfhosted (oss §5, documented) | — | — | API: the notes are stored on GitHub as a draft release, which nobody outside can see. The maintainer edits and publishes it ([12-engine-open-source.md](12-engine-open-source.md) §5.5) | Draft ok | 10 each |
| `oss.packages` | Package managers in order: the project's own Homebrew tap first, Homebrew core at 30 days and 75 stars (225 if self-submitted), Scoop's main bucket at about 500 stars, winget with no threshold | Published thresholds. Since Homebrew 6.0.0 a user must trust a third-party tap explicitly (oss §3, documented) | The thresholds, and an open licence for Homebrew core | 30 days of age | By hand. The platform prepares the manifest | — | 15 each |
| `oss.accounts` | Keep the posting accounts active well ahead: about two useful comments a week, none about the product. Never ask for a vote | Show HN is restricted for new accounts since March 2026, with thresholds kept unpublished. Lobsters blocks self-promotion for an account's first 70 days. Hacker News penalises solicited votes (oss §2, community §2, documented) | — | Four weeks at the least. Months are better | By hand, by the person only | Brief only | 10 a week |
| `oss.show_hn` | A Show HN: something people can run without signing up, a short plain title, the maker there to answer, the launch kept inside one or two days | The median Show HN scores 2 points and 1.7% reach 100. Titles under 30 characters did better and titles with an AI word did worse, both correlations (community §2, measured) | The four gates of [13-engine-communities.md](13-engine-communities.md) §5.11, the one list | The maker free for 48 hours | By hand | Brief only | 60 on the day |
| `oss.lists` | Curated lists, in the order the project's age allows: 30 days for lists submitted to the main `awesome` list (which lists lists, not single projects), 4 months for awesome-selfhosted, a year for r/opensource | Each list's entry rules, and its ban on machine-written submissions (oss §2, documented) | The project's age. An open licence where asked. r/opensource also shuts out projects meant for AI, by press reports | As gated | By hand: the person opens the pull request in their own words | Brief only | 15 each |
| `oss.newsletters` | Pitch Console by email, and submit to a language's newsletter through its own process | Console reviews two or three tools a week and asks whether the documentation is good. This Week in Rust refuses LLM-written articles (oss §2, documented) | Good documentation | — | API from the outreach mailbox, or By hand through the newsletter's own form | Assisted draft | 10 each |
| `oss.agent_dirs` | For a server, plugin or skill for coding agents: publish to the official MCP Registry and submit to the assistant's plugin directory | The registry is a preview that feeds other directories. The plugin directory shows installs, runs and error rates, with no API (oss §4, documented) | `agent_tool` | — | By hand | Draft ok | 20 once |
| `oss.agent_ready` | Link `llms.txt` from the README, the documentation header and the package metadata. Serve the documentation as Markdown. Test that a coding agent can install and use the project from the documentation alone | 97% of published `llms.txt` files got no requests, and coding agents are the likeliest readers when something points to the file (oss §4, vendor). It is useful for developer tools only | — | — | Pull request | Draft ok | 10 |
| `oss.issues` | A small, current set of well-scoped starter issues, and an answer in person to every newcomer within 48 hours | Project members joining a newcomer's first issue was tied to retention more than the issue's own traits. The merge rate of newcomers' "good first issue" pull requests fell from 61.9% to 42.2% (oss §6, measured) | — | — | API as the maintainer, after that maintainer has rewritten and released the answer ([12-engine-open-source.md](12-engine-open-source.md) §6), or By hand. The starter issues are labelled by the API once the maintainer accepts the list | Assisted draft | 8 a week |
| `oss.scorecard` | Fix the cheap OpenSSF Scorecard checks: security policy, licence, token permissions, pinned dependencies | The score can be read for any public repository. No study shows it changes adoption (oss §6, documented) | — | — | Pull request | — | 5 once |
| `oss.pages` | Comparison and migration pages, among them "why not build this yourself" | Common practice with a plausible mechanism and no measured evidence. Coding agents often build instead of adopting (oss §5 and §4, practice) | `has_site` | A quarter | Pull request | Draft ok | 15 each |
| `oss.social` | Posts for a release where an official API exists: Bluesky, and a Mastodon server chosen for its rules | Mastodon's rules are per server: one large server requires that AI use is disclosed, and one open-source server forbids commercial promotion (community §5, documented). That such posts bring users is common practice only | The server's rules | — | API | Draft ok on the project's own channel, Assisted draft in someone else's thread, as chapter 13 §5.3 and §5.4 have it for both networks. With the disclosure the server asks for | 2 each |
| `oss.article` | One how-to article on dev.to after a release, with its own angle | A how-to stays findable after launch week, and the comparison pages can link to it (practice) | The release is out | — | API to dev.to | Assisted draft | 25 once |

Two things in this playbook are not rows. The first is a hard rule: nobody found through
GitHub, a contributor or a stargazer, is ever emailed. GitHub's policy bars it, and the list
of stargazers is closed to outsiders since July 2026 (oss §1). The second is a gate on the
whole playbook: a `source_available` licence closes Homebrew core, awesome-selfhosted and
r/opensource, so such a product gets a shorter list and the plan says why (oss §7).

| Number | Source | Delay and floor | Read it as |
|---|---|---|---|
| Views and unique visitors, clones and unique cloners, top 10 referrers and paths | GitHub, through the App | 14 days are exposed, so it is stored daily. Referrers leave out search engines and GitHub itself | A trend, set against what went out |
| Stars | The count, the weekly history with daily counts, and the star event | No identities | A spike of two days. Not users |
| Release downloads | GitHub | — | Per release |
| Package downloads | npm, PyPI, crates.io, Homebrew | Short histories, so stored. They include mirrors and build machines | Trend lines only |
| Human time to first response | Issues and pull requests, bots left out | — | Under 48 hours is the aim |
| Show HN points and comments | The Hacker News API | — | Whether the mechanism fired, not a goal |
| Scorecard | The OpenSSF API | — | Checks passed |

Never concluded: that stars are users, that downloads are people, or that a launch failed
because it scored low. A Show HN's score explained about 8% of the variation in stars.

Common mistakes:

- Generated text on Hacker News or Lobsters, or in a pull request to a curated list.
- Asking friends for votes. The voting-ring detector is the usual reason a post disappears.
- Launching from a new account, or before the project can be run without signing up.
- Submitting to a list before its age gate.
- Buying or rewarding stars. It is prohibited and detectable, helped for under two months in
  the one academic study, and was a liability afterwards (oss §1).
- Agent-written pull requests on other people's projects.
- Posting similar text in several places on one day.
- Choosing a source-available licence without seeing the three doors it closes.

| What the person does each week | Minutes | Route | With a standing approval (§3) |
|---|---|---|---|
| Writes and posts in their own words: a list entry, a venue post, an article | 12 | By hand, or API after the rewrite | Stays the person's: these places are Brief only or Assisted draft |
| Reads and approves drafts, release notes and pull requests | 10 | API, Pull request | `post_api` and `reply_api` for notes and replies from the project's own accounts, where the tier lets a draft go as written ([13-engine-communities.md](13-engine-communities.md) §5.3). Release notes stay a draft until the maintainer publishes. Pull requests are opened by the platform, and the merge stays the person's |
| Keeps the accounts' history: two useful comments, none about the product | 10 | By hand | Stays the person's. No agent writes these |
| Answers newcomers within 48 hours, in their own words | 8 | API as the maintainer, or By hand | Stays the person's: an Assisted draft, rewritten by the maintainer |
| **Total** | **40**, as on `Onboard4Plan`. A launch week takes about two and a half hours, most of it in the thread | | The least of the six playbooks: its places want the maker's own words |

## 8. Security and office appliances  (Proposed, from the research)

**How they get found.** They are not found during a purchase. Buyers arrive with a short
list of names they already know. In a 2026 study of 3,596 purchases of $25,000 or more, 91.7%
of winning vendors were on the buyer's shortlist on the first day, and the first contact with
a seller came about 59% of the way through (b2b §1). In a survey of 1,862 buyers of all deal
sizes, 79% had heard of the product they bought before they began, and 87% bought either a
market leader or a tool for one niche. For a vendor with few customers the limit is being
known beforehand inside a narrow group of buyers, and "a tool for one niche" is the lane the
data shows open. Security buyers add a trust problem: what moves them is evidence they can
check (b2b §4). For organizations under about 100 people the efficient path is the managed
service provider, a firm that runs IT for many small clients (b2b §5).

| Order | Engine | Weight | Why |
|---|---|---|---|
| 1 | `outreach` | Main | Being known beforehand is built one named person and one partner at a time |
| 2 | `search` | Strong | Category, pricing and trust pages are what a buyer with a shortlist checks |
| 3 | `communities` | Strong | Months of answering under a disclosed name, and the founder's own LinkedIn posts |
| 4 | `answers` | Supporting | How far assistants open a second door is disputed: 33% of buyers bought from a vendor they had not heard of in one vendor's survey, while another found 26% used an assistant to find new vendors at all (b2b §1) |

| Phase | What happens | Ends when |
|---|---|---|
| Before the first outreach | The category pages, the price, the trust page. Review profiles claimed. The pipeline's buyer steps agreed. The outreach mailbox connected, with its sending checks passing. Its ramp starts with the first email and takes about eight weeks to the ceiling. The founder's accounts active in the communities | A buyer who checks finds a price, proof and a way to try |
| Launch | For these products a launch is a cohort and not a day: the design partners, the first partners, and where a free edition exists, its Show HN by hand | The cohort's end date |
| Weekly loop | One small campaign at a time. Replies. One post. One answer in a community. A look at the pipeline | — |

Rows with the prefix `b2b` belong to this playbook and to the next one.

| Key | Plan item | Reason | Gate | Lead time | Route | Text tier | Effort |
|---|---|---|---|---|---|---|---|
| `sec.categories` | Attach the product to the category names buyers already type and to named incumbents: one page for each existing category a combined box replaces, and one page that explains the bundle | A third of first AI prompts name a category and nearly a third a competitor. A coined category is one nobody prompts for (b2b §2, vendor) | `base.facts` | A quarter | Pull request | Draft ok | 15 each |
| `b2b.pricing` | Publish the price and a total-cost comparison. Make the home page say what it is, for whom and at what price on its first screen | Clear pricing has been buyers' first wish four years running. In one agency's data the home page got 31.9% of AI-referred visits (b2b §2, vendor) | The owner's decision | — | Pull request | Draft ok | A decision, then 10 |
| `sec.trust` | A public trust page: a dated security overview with data flows, a named security contact and disclosure policy, the advisory history, the summary of an independent test, what the box stores and where, how updates are signed | 79% of 5,000 decision-makers find a new vendor hard to judge, and the top driver of trust was "verifiable artifacts" (b2b §4, a vendor-commissioned survey) | Each statement confirmed by the person who can vouch for it | — | Pull request | Draft ok | 30 once |
| `b2b.profiles` | Claim the free profiles on G2 and Capterra, then TrustRadius | One company now owns the four sites that supply most of the review pages assistants cite. G2's free tier carries no website link, so its worth is evidence and citation (b2b §3, documented) | — | — | By hand | Draft ok | 30 once |
| `b2b.reviews` | Ask every real user for a review: never only the happy ones, never staff, never for a reward | The review sites' own rules. G2 weighs unrewarded reviews more. The owner's rule allows no reward at all (b2b §3, documented) | Real users | — | API from the outreach mailbox | Draft ok | 5 each |
| `sec.partners` | Recruit five to ten managed service providers by hand. Publish monthly pricing per client and a free licence for their own use. Give them the founder directly | They adopt what they can run across clients: one console for many, API access, a wholesale margin. The large marketplace is curated and has a waitlist (b2b §5, practice) | `via_partners`. The product can be managed for many sites from one place | Months | API from the mailbox. LinkedIn By hand | Draft ok | 30 a week |
| `sec.free_edition` | A free edition that runs: a virtual machine or container image with no registration, bounded by size | An established pattern. It qualifies for a Show HN, which a landing page does not. No conversion figure exists for appliance trials (b2b §9, practice) | A product decision | — | —. Its launch is By hand | Brief only for the launch | A decision |
| `sec.design_partners` | One cohort of five to twelve design partners: a discount, regular meetings, a hard end date and a yes-or-no ask | Investor guidance and success stories only (b2b §10, practice) | — | A quarter | By hand, tracked in the CRM | — | The founder's own time |
| `b2b.cases` | Case studies with the size of the deployment, the time to deploy and a measured before and after | The same expectation of evidence that can be checked (b2b §10) | The customer's permission, recorded with its date | — | Pull request | Draft ok | 20 each |
| `b2b.outbound` | Outreach in campaigns of 20 to 50 people who share one trigger: up to three short messages over about two weeks, one or two people per company | Lists of 21 to 50 replied at 6.2% against 2.4% for lists over 500. One or two people per company: 5.1% against 3.5% (email, b2b §8, vendor) | A healthy outreach mailbox. A list approved by hand, or an audience rule that a person approved in a standing approval of kind `email_first` | A new mailbox ramps for about eight weeks to the ceiling (starting from 5 a day) | API from the mailbox, after one release of the sequence, or under `email_first` for new people who match its audience rule ([14-engine-outreach.md](14-engine-outreach.md) §6) | Draft ok. Each message names the public fact about the recipient that it rests on, so the approver can check it, and the weekly review can | 10 a campaign, then the replies. Under `email_first` and `email_answer`: the weekly review, and the replies that say they are interested |
| `b2b.linkedin` | Posts from the founder's own profile on two or three buyer problems, with an answer to everyone who comments | LinkedIn says its feed favours identifiable expertise and is curbing automated comments (b2b §7, documented) | — | — | API for the post. Replies By hand | Draft ok | 10 a week |
| `b2b.threads` | Answer existing questions in the buyers' communities from a disclosed personal account. Use the weekly vendor thread. Ask the moderators before any announcement | Almost all of these communities ban or ration promotion, and one counts a request for product feedback as promotion (b2b §6, documented and third-party) | The account's history there | Months | By hand | Assisted draft | 5 each |
| `b2b.security_package` | Send the security documents during evaluation, and keep the security and budget review as its own stage | The security review is the largest delay after a vendor is chosen, for 39% of buyers (b2b §4 and §12, vendor) | `sec.trust`, or its equivalent | — | API from the mailbox | Draft ok | 5 each |
| `b2b.pipeline` | Turn on the buyer steps of the pipeline (below), and agree what ends each | A stage is left by something the buyer did. "No decision" is its own ending (b2b §12, the note's proposal) | — | — | — | — | 10 once |
| `sec.marketplace` | List a subscription or a licence on a cloud marketplace, where the design allows | AWS charges 3% on software-as-a-service offers and 20% on machine images. It helps buying more than finding (b2b §5, documented) | — | — | By hand | Draft ok | 60 once |

The pipeline. The stages of a lead are those of
[14-engine-outreach.md](14-engine-outreach.md) §3.3: Found, Qualified, In sequence, Replied,
In conversation, Won, Closed. For a `buyer` of either business type, In conversation has four
steps. This playbook supplies what ends each one. The list was assembled by the research note
from practitioner sources and is not a published standard (b2b §12).

| Step inside In conversation | Left when |
|---|---|
| Discovery held | The buyer agrees to evaluate |
| Evaluation | Written success criteria and an end date exist |
| Pilot or design partner | The criteria are met and terms are proposed |
| Security and commercial review | A verbal yes |

Closed keeps its reason: lost, no decision or does not fit. Won also records the reference
permission. A `partner` is a lead of its own kind with its own steps: in conversation, own
use, first client, active (chapter 14 §3.2 and §3.3).

| Number | Source | Delay and floor | Read it as |
|---|---|---|---|
| Leads by stage and step, and time in each | The CRM | — | The pipeline, "no decision" included |
| Replies by kind, conversations, meetings | The outreach mailbox, sorted | — | Counts. There are no opens to read |
| Partners by step | The CRM | — | The second pipeline |
| Requests for the security documents, and the length of the review stage | The CRM | — | Whether the trust material shortens a sale |
| Reviews on each profile | Read by hand, or by the browser | — | A count |
| The share of AI answers that name the product, on category and competitor prompts | Samples | 28 days | A share with its range |
| Queries and clicks | Search Console | 2 to 3 days | By page |
| Installs and running copies of a free edition | The product's own opt-in count | — | Awareness, more than leads |

Two planning rates may be used until the organization has its own, and should be replaced
within a quarter: 1% to 2% of site visitors become leads, and about 30% of qualified
opportunities under $10,000 a year close. Both come from vendors' compilations that were seen
only as summaries (b2b §12).

Common mistakes:

- Coining a category nobody types.
- Hiding the price.
- Waiting for a formal attestation before publishing a trust page. Whether one is needed
  depends on the size of the deal.
- Applying to a curated partner marketplace before there are partners to show.
- Asking a community what it thinks of the product. There that is promotion.
- Reviews from staff, from happy customers only, or for a reward.
- One large list, or more than two people per company.
- A pilot with no written success criteria and no end date.

| What the person does each week | Minutes | Route | With a standing approval (§3) |
|---|---|---|---|
| Edits and releases the answers to replies | 15 | API | `email_answer`, by kind of reply: an answer to "not now", or to a question the fact sheet answers, goes out by itself. An out-of-office note needs no answer. An answer to an interested reply stays the person's, and so does any answer to a complaint or a hostile message |
| Approves one post and answers its comments | 15 | API, then By hand | `post_api` for the post, where the person wants it. Answering the comments stays theirs |
| Approves one small campaign, or its next step | 10 | API | `email_first`: new people who match the audience rule get the first email and its follow-ups, inside the sequence caps and the mailbox's cap |
| Answers one question in a community | 10 | By hand | Stays the person's, and optional |
| Looks at the pipeline | 5 | — | Part of the weekly review |
| **Total** | **55** | | The weekly review, the interested replies, and the by-hand rows the person chooses to do |

Calls with partners and meetings with design partners are the founder's own time and are not
in the queue.

## 9. Business platforms  (Proposed, from the research)

**How they get found.** By the same buyers and the same pattern as in §8, with two
differences in where discovery happens (b2b §11). First, some categories have a layer of
specialist analysts, directories and awards that a small vendor can enter for modest fees.
Learning platforms are the example the research covered. Second, software for a single
profession is found through that profession's own associations, events and publications more
than through technology channels. The evidence for the second point is thin: practitioner
writing seen only as summaries, and nothing specific to small architecture practices. Free
and trial tiers convert slowly, at a median of 8% of free sign-ups paying within six months
in a survey of 200 products (b2b §9).

| Order | Engine | Weight | Why |
|---|---|---|---|
| 1 | `search` | Main | Buyers type a use case, a category or a competitor's name. 80% of them still use search (b2b §1) |
| 2 | `answers` | Strong | Assistants are now the most common place to start. In a small study of 40 software categories, single pages supplied four of the recommended brands in three of them (geo) |
| 3 | `outreach` | Strong | Small lists to named people. LinkedIn first where the buyer is in HR |
| 4 | `communities` | Supporting | The profession's own forums and associations, review directories, the founder's LinkedIn |

| Phase | What happens | Ends when |
|---|---|---|
| Before the first outreach | Use-case and comparison pages. The AI answer panel and its first reading. Review profiles. The pipeline's buyer steps. The mailbox connected, with its sending checks passing. The list of the profession's associations | A buyer who searches or asks finds a page that answers |
| Launch | The first small lists, the category's directory or award, the first reference customers | The first references are recorded |
| Weekly loop | As in §8, with one page a month | — |

This playbook has every `b2b` row of §8, and these of its own:

| Key | Plan item | Reason | Gate | Lead time | Route | Text tier | Effort |
|---|---|---|---|---|---|---|---|
| `biz.use_cases` | Use-case pages that match how buyers search and prompt, and alternatives pages for the three to five competitors that come up in real conversations | The first-prompt data of §8. The conversion figures quoted for such pages are agencies' claims and are never used as forecasts (b2b §2, vendor) | `base.facts`. The competitors are those real conversations and samples name | A quarter | Pull request | Draft ok | 15 each |
| `biz.directory` | Enter the category's directory, one award a year and one ranked-list application | For learning platforms an analyst's directory covers more than 40 systems, and one award cost $795 an entry in 2026 (b2b §11, documented) | A category that has them | The award's own calendar | By hand | Draft ok | 60 once |
| `biz.associations` | For software for one profession: list every trade association with its directory, newsletter and yearly event, and win reference customers inside it | The second difference above (b2b §11, practice) | `one_profession` | Months | By hand. The Researcher builds the list | Assisted draft | 20 a month |
| `biz.linkedin_first` | For HR buyers: LinkedIn first with three short messages, then email | HR and talent roles had the highest LinkedIn reply rate of any function in one agency's data, 10.9%. Three messages got 9.8% replies against 5.0% for five or more (b2b §11, vendor) | `hr_buyer` | — | By hand on LinkedIn. The email step by API | Assisted draft | 15 a week |
| `biz.trial` | A trial with written success criteria and an end date | Pilots convert when the criteria, a sponsor and the terms are agreed before they start (b2b §10, practice) | A product decision | — | — | — | A decision |
| `biz.references` | Record, for every customer, the level of reference permission and its date | It decides what outreach may say (b2b §10, practice) | — | — | — | — | 2 each |

| Number | Source | Delay and floor | Read it as |
|---|---|---|---|
| Impressions, visits, demo requests, customers | Search Console, Analytics, the CRM | 2 to 3 days. Analytics re-credits for 12 | The funnel on `ProductOverview` |
| The share of AI answers that name the product, and who else is named | Samples | 28 days | A share with its range, per engine |
| Replies by kind, demos booked | The mailbox and the CRM | — | Counts |
| Trial to paid, and time in each stage | The CRM | Months | The slow end of the funnel |
| Visits from each directory and association | Tagged links | — | Which listing earns its place |

Common mistakes: a self-ranked "best" list; a forecast built on an agency's conversion claim;
email first to HR buyers; a trial with no end date; technology channels for a product whose
buyers meet in their profession's own rooms; a closed deal with no reason recorded.

| What the person does each week | Minutes | Route | With a standing approval (§3) |
|---|---|---|---|
| Edits and releases the answers to replies | 10 | API | `email_answer`, by kind of reply, as in §8 |
| Approves one post and answers its comments | 10 | API, then By hand | `post_api` for the post, where the person wants it. Answering the comments stays theirs |
| Approves one small campaign, or its next step | 10 | API | `email_first`, as in §8 |
| Answers one question where the profession talks | 10 | By hand | Stays the person's, and optional |
| Merges a pull request with a page | 3 | Pull request | The platform opens it by itself. The merge stays the person's |
| Looks at the pipeline and the numbers | 2 | — | Part of the weekly review |
| **Total** | **45** | | The weekly review, the interested replies, the merges, and the by-hand rows the person chooses to do |

## 10. The first three plans  (products Decided, D51; the plans are Proposed)

Each plan below is what the Planner should propose when the product is registered in phase 1
of [06-phases.md](06-phases.md). The weeks count from the day of registration. What each
product is comes from `mockups/kit/WORLD.md`. The traits, and what the Auditor will find
already in place, are **Assumed** until the Learner and the Auditor have run. Three things
happen during onboarding and are not plan items to accept: the facts are confirmed
(`Onboard3Profile`), the connections are made (`Onboard5Connect`), and links and tokens are
minted by the platform.

The same rule holds in all three: at week 8 the plan is judged first on which mechanisms
fired, and only then on 28-day outcomes, read as counts.

A route named Browser is By hand until the browser phase is built
([06-phases.md](06-phases.md), phase 5). The plans below say what the route becomes.

Each plan ends with "What runs alone": what leaves with nobody there, what a standing approval
adds, and what stays the person's. The standing approvals named there are those of the sample
world on its sample day, Tuesday 12 January 2027 (`mockups/kit/WORLD.md`, point 28). No plan
assumes one. The supervisor proposes them, and a person gives or declines each
([28-running-alone.md](28-running-alone.md) §2.5). In week 1 of every plan the person is also
asked how much the platform should do alone, at the end of onboarding (28 §7).

The minutes in the person's column of each week table are those of a yes for each item. In a
week when the person is away, the work that needs no yes goes on. A revision nobody answers
is accepted after the organization's wait, unless it discards a campaign, and a lesson that
rests on nothing from outside is applied (28 §4). Each is listed under "Decided without you"
in the weekly review, with Undo.

### 10.1 MrFix: a business platform

Plan reviews for architecture and engineering studios, sold from its own site. Audiences:
small studios of 3 to 20 people, QA leads, engineering consultancies. Traits: `web`,
`has_site`, `closed`, `one_profession`, `launched`. Playbook: §9, with the `b2b` rows of §8.
Weekly effort: 45 minutes.

| # | Key | The item, for MrFix | Week | Route | Text tier |
|---|---|---|---|---|---|
| 1 | `base.panel` | A baseline sample: prompts taken from real queries and customers' own words (56 in the sample world), 8 runs each on 4 engines in each 28-day window, with AI Overviews read from search results | 1, then a round every week | — (`person` for the first set, §3) | — |
| 2 | `base.site`, `base.crawlers` | Crawl basics: the sitemap, canonical addresses, robots rules, and a check that the engines' search crawlers can read the site | 2 | Pull request | — |
| 3 | `base.heard` | The demo request form records how the visitor arrived | 2 | Pull request | — |
| 4 | `base.directories`, `b2b.profiles` | Listings in an architecture tools directory and a startup directory, then a request to the review directory that the answers cite | 2 to 4 | Browser, where the form needs no sign-in. Otherwise By hand | Draft ok |
| 5 | `biz.associations` | The Researcher lists the associations of architects and engineers in the first target countries, with each one's directory, newsletter and event | 2 to 3 | By hand | Assisted draft |
| 6 | `biz.use_cases` | One page: plan set QA before submission, for a studio of five. The existing guide that answers already cite is kept current first | 3 | Pull request | Draft ok |
| 7 | `b2b.linkedin` | A series of four posts on plan set QA from Dana's own profile, one a week | 3 to 6 | API | Draft ok |
| 8 | `base.compare` | An honest comparison with the product the answers name most often, which is Sheetwise in the sample world | 4 | Pull request | Draft ok |
| 9 | `b2b.outbound` | The sending domain is checked and the mailbox is connected in week 3. A list of 38 Nordic studios, each with its public reason. One sequence: 3 steps over 9 days for each person, starting at most 12 new people a day. The mailbox's ramp starts with the first email, in week 5 | 3 to 7 | API, after one release, or under `email_first` | Draft ok |
| 10 | `b2b.pipeline` | The buyer steps of §8, with "demo held" as the discovery step | 4 | — | — |
| 11 | `b2b.threads` | Listen in the architecture communities, and answer the two open questions in the thread that the answers cite, one answer a week | 6 and 7 | By hand | Assisted draft |
| 12 | `b2b.pricing` | A pricing page | Waits for Dana's answer | Pull request | Draft ok |

Gates and a question in this plan:

- Item 4: the listing text is approved once. Each form that takes it needs no new release
  (§3). A standing approval of kind `directory_form` would let the same text go to further
  directories of that kind.
- Item 8 waits on three facts about the other product that Dana must confirm, each with a
  source and a date. No fact is ever confirmed by default (28 §4). A statement she has not
  confirmed stays out of the page, and with none confirmed the page waits. Nothing else waits
  on it.
- Item 9 waits on the sending domain's checks. The mailbox's ramp starts with its first
  email, at 5 messages a day, and goes one step up after each clean week of sending: 5, 8,
  10, 12 ([14-engine-outreach.md](14-engine-outreach.md) §4.3). So the mailbox's cap, and not
  the sequence's cap of 12 new people a day, sets the pace, and the last steps leave in
  about week 7.
- Item 12 shows a gate that is a question. The playbook proposes the page with its evidence,
  and the item waits on Dana's answer about the price (`Main` shows the question). Only this
  item waits: until she answers, other drafts are written without a price (28 §4). In the
  sample world she answers that the price per seat is not public and that drafts should say
  "pricing on request". The fact sheet gets that wording. If she disputes the page itself, the
  item is recorded as disputed with her reason, the Planner does not propose it again
  unchanged, and the home page still says what MrFix is and for whom.
- Not in the first plan, and why: `b2b.reviews` and `b2b.cases` wait for reference
  permissions, `biz.directory` waits for a category that has one, and `biz.trial` is a product
  decision.

| Week | The platform | Dana | What can be read |
|---|---|---|---|
| 1 | The Learner reads the site. The Auditor checks it. Collectors start. The prompt set is proposed | Registers, answers the questions, confirms the facts, connects three sources, accepts or disputes the plan, and says how much the platform should do alone. About an hour, once | Nothing yet. The baselines start |
| 2 | The first weekly sample round. Two pull requests. The listing text and the first two forms. The association list | Releases the first prompt set, approves the listing text, merges. 25 minutes | Pages fetched and indexed. The form records its first answers |
| 3 | The use-case page. The first post of the series. The sending domain's checks | Connects the mailbox, approves the post, merges. 35 | Clicks on the post's link |
| 4 | The comparison page waits on three facts. The Outreach agent builds the list of 38 | Confirms the facts, reads the list, merges. 40 | The first full 28-day window of search |
| 5 | The sequence waits for its release, then sends inside its caps: 5 emails a day, the first step of the mailbox's ramp. The fourth weekly sample round | Approves the sequence once. The first use of a newly connected mailbox always has its own yes (28 §2.2). Approves a post. 35 | The AI answer share for the first 28-day window, with its range |
| 6 | The Sorter classifies replies. Answers are drafted. Stage changes are proposed | Edits and releases the answers. Answers two questions by hand. 45 | Replies, as counts by kind |
| 7 | A second page, or a free checklist tool. A second small list, for QA leads | Approves, merges. 40 | Mechanisms: which pages are indexed and shown |
| 8 | The 28-day reading of the changes of weeks 2 to 4. Insights, at least one revision, one lesson | Accepts or rejects the revisions. 30 | Impressions and clicks of the new pages. The share with its range. Demos booked |

What runs alone in this plan:

- **With nobody there, from the first day:** the collectors, the weekly sample rounds, and
  the pull requests of items 2, 3 and 6, then of items 8 and 12 once their facts are there.
  The platform opens each one, and each merge is Dana's. The forms of item 4 go out once the
  listing text is approved.
- **Under a standing approval, if Dana gives one:** the posts of item 7 (`post_api`), the
  first emails of item 9 to new people who match its audience rule (`email_first`), and
  answers to replies that say "not now" or ask a question the fact sheet answers
  (`email_answer`). An out-of-office reply needs no answer. An answer to an interested
  reply stays hers.
- **Dana's own, and optional:** the two answers of item 11. If she writes neither, the tasks
  end as `not_posted` and the plan goes on.
- **In the sample world**, on its sample day, no standing approval for MrFix is active. Dana
  approved the sequence to the 38 studios once, and its last emails leave by Thursday 14
  January. On Monday 11 January the supervisor asked for a second wave and, with the
  request, proposed a standing approval of kind `email_first`: studios of 3 to 20 people in
  Norway, Sweden, Denmark and Finland, found by the same rule, at most 12 new people a day,
  3 steps over 9 days, until Monday 8 February, with a budget of $12. Dana can approve only
  that wave, or give the standing approval. Until she does either, MrFix's email outreach
  runs alone until Thursday 14 January, which is the first stop in the whole organization.
  The LinkedIn series is on her personal profile, where she keeps a yes for each post.

Honest expectations. Of 38 emails, one to three replies would match the small-list data, and
none is within chance. New pages are judged in quarters: in one large sample only 1.74% of new
pages reached the top 10 within a year, so at week 8 the proof is indexing and impressions
(seo).

`ProductPlan` shows the same product later, at version 4 of its plan with 23 items in six
groups. The first plan is still visible in it: the crawl basics, the form that records how a
visitor arrived, the guide, the baseline sample, two directory listings, the mailbox checks,
the first sequence and the LinkedIn series are its done and running rows. Its proposed rows
are what the readings added, such as a second sequence that waits for the reading of the
first.

### 10.2 Pad: a store app

Turns an iPad or Android tablet into a pressure-sensitive pen tablet for a Mac or PC. Free.
On the App Store and Google Play, with host apps as direct downloads. Audience: hobby and
student artists with a tablet and no pen display. Traits: `ios`, `android`, `mac`, `windows`,
`free`, `store`, `direct_download`, `has_site`, `launched`. Playbook: §4, and through
`direct_download` the download-page rows of §6. Weekly effort: 35 minutes.

Because Pad is already live, `store.closed_test` and `store.pricing` are skipped via
`not_for: ["launched"]`. `desk.sign` on the host apps is currently checked manually (a
binary signing/notarization probe is not yet automated in the Auditor).

| # | Key | The item, for Pad | Week | Route | Text tier |
|---|---|---|---|---|---|
| 1 | `store.assets` | Screenshots and a preview for each store size, captured by the Operator from a scripted demo | 2 | API | — |
| 2 | `store.apple_text` | Name, subtitle and keyword field around the use case in the audience's own words | 2 | API | Draft ok |
| 3 | `store.test` | On Google Play, one element at a time: a new first screenshot, then a new short description, each for 50% of visitors, for 14 days | 2 to 4 | By hand in the Console. Browser after a release, from phase 5 | Draft ok |
| 4 | `desk.page` | The host apps' download page: one button for the visitor's system, and the pairing with the tablet app stated before the download | 3 | Pull request | Draft ok |
| 5 | `desk.warning_copy` | Beside the Windows button, what the SmartScreen prompt is | 3 | Pull request | Draft ok |
| 6 | `base.tool` | A guide: an iPad as a pen tablet on Windows, ending at the store with the site's token | 3 | Pull request | Draft ok |
| 7 | `store.threads` | Request threads in tablet and drawing communities, one community at a time | 4 onwards | By hand | Assisted draft |
| 8 | `store.reviews` | Replies to low-star reviews, each after its fix | 4 onwards | API | Draft ok |
| 9 | `base.compare` | An honest comparison page for tablet-as-pen-display apps | 4 | Pull request | Draft ok |
| 10 | `base.press` | The press page, with demo images | 5 | Pull request | Draft ok |
| 11 | `store.editors` | One email each to a few small, active drawing creators and to one editor of an indie app column | 6 to 7 | API | Assisted draft |
| 12 | `base.panel` | A small panel of prompts. Nothing is planned from it until a reading shows something | 1, then a round every week | — (`person` for the first set, §3) | — |

Gates in this plan:

- Tokens are per channel, so that each clears Apple's floor of five: communities, creators,
  press, the site, the host apps. Five tokens, not one per post.
- Items 2 and 3 touch different listings. On the Play listing nothing else changes while the
  test runs, and it is not read before day 14. The full description (`store.play_text`) waits
  for the next window.
- Item 7 needs an account with history in each community, and keeps to each cap. In the
  sample world that is 2 posts a week in one community.
- Item 11 needs the press page and the outreach mailbox.
- Later, and why: `store.pages` waits until the two strongest use cases are known from Play's
  search terms, `store.nomination` waits for a dated major update, and `store.prompt` goes
  with the next version.

| Week | The platform | Dana | What can be read |
|---|---|---|---|
| 1 | The Learner reads the listings, the site and the repository. The Auditor checks both listings and the host builds. Daily collection starts. Tokens are minted | Registers, hands over the Apple key, invites the Play service account, confirms the facts. About an hour, once | Nothing yet. Apple's numbers are complete after 2 to 3 days |
| 2 | The capture plan runs. Apple's text is drafted. The Play test is prepared, with every setting listed | Approves the assets and the text. Starts the test in the Console at the end of the week. 30 minutes | Apple's change is live with the next version |
| 3 | Two pull requests for the download page. The guide | Merges. 25 | The guide is indexed |
| 4 | The Listener finds request threads and scores them. Review replies are drafted. The comparison page. On Friday the test reaches day 14 | Answers two threads in her own words. Approves the replies. Merges. 35 | Placements live, clicks per token |
| 5 | The test's result is read through the browser, or by Dana on the Console screen. The press page | Applies the winner or drops it. Merges. 35 | The test's result. The first 28-day window of store numbers |
| 6 | The Outreach agent proposes creators and one editor, each with the public reason | Rewrites and approves two emails. 35 | Delivered, and replies as counts |
| 7 | Follow-ups, one each. More threads | 35 | Installs by campaign, where they clear five |
| 8 | The 28-day reading of weeks 2 to 4. Insights, a revision, a lesson | Accepts or rejects. 30 | Page views, first-time downloads and page-to-install, against the window before |

What runs alone in this plan:

- **With nobody there:** daily collection, the capture plan, the weekly sample rounds, and
  the pull requests of items 4, 5, 6, 9 and 10, each opened by the platform and merged by
  Dana.
- **Under a standing approval, if one is given:** replies to reviews, for a range of stars
  (`review_reply`), and changes to named fields of a listing (`listing_change`), which would
  cover item 2, and item 1 where the screenshots are a named field. The start of the test in
  item 3 never is: it has its own yes each time.
- **Dana's own:** the request threads of item 7, which are optional. The emails of item 11
  are Assisted drafts, so each needs her rewrite and her yes.
- **In the sample world** two standing approvals for Pad are active on the sample day. One
  is for replies to Google Play reviews of 4 and 5 stars, at most 5 a day, given by Dana on
  Monday 4 January and ending on Monday 1 February: 11 went out. The three drafted replies to
  low-star reviews are outside it, which is why they are still drafts (item 8). The other is
  for posts on X from `@codonic`, at most 3 a week, given by Omar on Thursday 7 January and
  ending on Thursday 4 February, for work that this first plan does not hold. Pad runs alone
  until Monday 1 February.

Honest expectations. With installs in the hundreds a window, most breakdowns will be under
the stores' floors, so the reading is the whole funnel and the tokens that cleared five. The
listing test is small: with 224 Play installs in 28 days, each arm gets about 56 in 14 days,
and only a large difference can be told from chance
([11-engine-stores.md](11-engine-stores.md) §5.3). The plan item says so before the test
starts. The mockups' sample day looks like week 4 of this plan: the test is on day 11 of 14,
and the comparison page is waiting to be merged.

### 10.3 hopsesh: an open-source project

Continue a coding-agent session on another machine or in another agent. On GitHub, with a
Homebrew tap and a Scoop bucket. A CLI, a TUI and a desktop app. Audience: developers who use
coding agents on more than one machine. Traits: `open_licence`, `package_manager`,
`direct_download`, `mac`, `windows`, `has_site`, `launched`. The Learner found no server,
plugin or skill for coding agents, so `agent_tool` is not set. Playbook: §7. Weekly effort: 40
minutes.

This is the plan that `Onboard4Plan` shows on the day of registration, Monday 14 December
2026: 15 items on four surfaces, 14 accepted and one disputed. The numbers below are the
mockup's.

| # | Key | The item, for hopsesh | When | Route | Text tier |
|---|---|---|---|---|---|
| 01 | `oss.face` | Topics, a preview image, a demo at the top of the README | Week 1 | Pull request | Draft ok |
| 02 | `oss.collect` | Store GitHub traffic every day, starting on the first day | Week 1, then daily | — | — |
| 03 | `oss.releases` | Release 0.9 on Thursday 14 January with written notes, and the fix release after it | Weeks 5 and 6 | API, as a draft release that Dana publishes | Draft ok |
| 04 | `oss.packages` | Stay on the project's own Homebrew tap until 75 stars | Waits for its gate | By hand | — |
| 05 | `oss.scorecard` | Three cheap Scorecard checks | Week 2 | Pull request | — |
| 06 | `oss.issues` | Five starter issues kept open, and an answer to every newcomer within 48 hours | Every week | By hand on the mockup. API as the maintainer once the App is authorized | Assisted draft |
| 07 | `oss.accounts` | Two useful comments a week, none about hopsesh | Weeks 1 to 4, then on | By hand | Brief only |
| 08 | `oss.show_hn` | The Show HN, on the day 0.9 ships | Week 5 | By hand | Brief only |
| 09 | `oss.social` | Bluesky and Mastodon posts for 0.9, on the project's own two accounts | Week 5 | API | Draft ok |
| 10 | `oss.article` | A dev.to article: one session, two machines | Week 6 | API to dev.to | Assisted draft |
| 11 | `oss.lists` | Pull requests to three curated lists, as the project's age allows | From 15 January. The third from 2 September | By hand | Brief only |
| 12 | `oss.newsletters` | One pitch to a developer-tools newsletter | Disputed, see below | API from the mailbox | Assisted draft |
| 13 | `base.panel` | 24 prompts on 4 engines, in weekly rounds | First 28-day reading Tuesday 12 January | — | — |
| 14 | `oss.agent_ready` | Link `llms.txt` from the README and the documentation | Week 1 | Pull request | Draft ok |
| 15 | `oss.pages` | Two comparison pages and one migration guide | Weeks 1 to 3 | Pull request | Draft ok |

Gates, a dispute and what was left out:

- The launch is in week 5, 31 days after registration, so that a full 28-day window of
  traffic is stored first. GitHub would otherwise have forgotten all but 14 days of it.
- Item 08 is held behind the gates of a Show HN. The one list of them is in
  [13-engine-communities.md](13-engine-communities.md) §5.11, and `Brief` shows them. The
  account's gate is unknown until Dana checks, so week 1 asks her to.
- Item 04 is blocked on a number: Homebrew core needs 75 stars if someone else submits and 225
  if Dana does. The repository has 14 at registration and 23 four weeks later.
- Item 11 is gated by age: 30 days is met (for `sindresorhus/awesome` lists of lists, not single projects), 4 months is met on 2 January, and a year on 2
  September 2027.
- Item 12 is disputed by Dana: "Not before 0.9 has been out for a week. Ask me again on 21
  Jan." The Planner answers in the item's thread and moves the item. It does not propose it
  again unchanged.
- Left out, and the plan says why: `oss.agent_dirs`, because there is nothing to list.
  Scoop's main bucket, which expects about 500 stars. A post in r/opensource, which wants a
  project at least a year old with several contributors. Press reports say it also shuts out
  tooling meant for AI, so the Researcher reads the rule itself before 2 September 2027.
- `desk.sign` on desktop host builds is currently checked manually (no automated binary
  signing/notarization Auditor probe yet); when unsigned, it joins the plan through `direct_download`.
- Never: an email to anyone found through GitHub, a request for votes, a bought or rewarded
  star.

The mockup counts the catalog a little differently from §7: the table above lists 14 `oss.*`
tactics and one `base.*` tactic (`base.panel`). The catalog of §7 is the reference,
and chapter [18a](18a-screens-product-work.md) brings the screen in line. The plan's 15 items are within the 5 to 15 that
[22-agent-specs.md](22-agent-specs.md) §7 gives for a first plan. **Proposed:** that range
counts the items that take the person's time in the first eight weeks. Items that only wait
for a gate or run by themselves, here 02, 04 and 13, are listed without counting.

| Week | Dates | The platform | Dana | What can be read |
|---|---|---|---|---|
| 1 | From 14 Dec | The Learner reads the repository, the releases and the guides. Traffic, stars and downloads are stored daily from today. The first sample runs. Two pull requests | Registers, installs the GitHub App, confirms the facts, connects four accounts, checks her Hacker News account, merges two pull requests. About 25 minutes once, beside the week's 40 | Nothing yet. The baseline starts |
| 2 | 21 Dec | The Scorecard pull request. The first comparison page. Starter issues are proposed | Merges, picks the starter issues, writes her two comments. 40 | The changes are live |
| 3 | 28 Dec | The second comparison page and the migration guide. The test on `AgentReadiness`: can a coding agent install and use hopsesh from the documentation alone | Merges. 40 | Pages indexed. Where an agent stopped |
| 4 | 4 Jan | The gates are checked. The release notes are drafted. The install line is tested on three systems. The brief is written. The calendar holds launch day and the two days after | Reads the draft release notes, records the demo, reads the brief, starts her own text. In the sample world she also gives two standing approvals on Monday 4 January (below). 40 | The gates, as states |
| 5 | 11 Jan | Tuesday: the first 28-day reading. Thursday: the release, then, after Dana posts, the Listener reads the thread every few minutes and reports the comments worth an answer, which the supervisor queues. The Bluesky and Mastodon posts go out once Dana has approved them: they are on the project's own channel, where the tier is Draft ok ([13](13-engine-communities.md) §5.3), and a coding agent wrote them, so each needs her yes for the item. Saturday: the 48-hour reading | Tags 0.9 by publishing the draft release. Writes and posts the Show HN between 15:00 and 17:00 UTC. Answers in the thread in her own words, most of all in the first two hours. About two and a half hours this week | Posted, points, stars, cloners and installs on days one and two |
| 6 | 18 Jan | Fixes from the feedback. The notes of the fix release credit the people whose reports led to them. The article is prepared. On the 21st the Planner asks again about the newsletter | Rewrites the article in her words, edits and publishes the notes of the fix release. 40 | Release downloads, visits by referrer |
| 7 | 25 Jan | A brief for each list that is open. The pitch, if Dana accepts it now. The package gates are checked again | Writes two short list entries and opens the pull requests. Rewrites the pitch. 40 | Merged or not. Visits from each list |
| 8 | 1 Feb | Prepares the second 28-day reading, which closes on 9 February: the window with the launch against the stored baseline. Insights, a revision, a lesson | Accepts or rejects. 30 | Unique cloners, stars, downloads, time to first response, the AI answer share |

What runs alone in this plan:

- **With nobody there:** traffic, stars and downloads stored daily, the weekly sample rounds,
  the install trial, the pull requests of items 01, 05, 14 and 15, and the draft of the
  release notes, which nobody outside sees until Dana publishes it.
- **Under a standing approval:** replies and weekly notes from the project's own accounts on
  Bluesky and Mastodon (`reply_api`, `post_api`). The launch posts of item 09 are not inside
  one: in the sample world a coding agent supplied their text, which always needs a yes for
  the item (28 §2.2).
- **Dana's own:** items 07, 08 and 11 are By hand and Brief only. They are hers to write, and
  nothing else waits on them. If the Show HN is not posted, its task ends as `not_posted`,
  and the release, the fixes and the documentation go on.
- **In the sample world** Dana gave two standing approvals on Monday 4 January, each until
  Monday 1 February. Bluesky, from `@hopsesh.codonic.dev`, at most 4 a week: 4 went out, and
  it is active. Mastodon, at most 4 a week, a young account that is already paced at half: 3
  went out, and it paused itself on Saturday 9 January, when the server's moderators removed
  that day's weekly note as advertising (the trip `removed`, 28 §2.4). In the weekly review
  of Monday 11
  January Dana chose "Leave it until Thu 14 Jan". hopsesh runs alone until Monday 1 February
  on Bluesky. The Show HN on Thursday 14 January is her own, by hand, and blocks nothing.

Honest expectations. The median Show HN scores 2 points and 1.7% reach 100. The launch is
therefore planned so that it is worth doing at 2 points: the release, the fixes and the
documentation stand by themselves, and the Show HN is one chance among several. If it gets no
attention, there is no second post that week, and nobody is asked to vote. The Hacker News
rules allow a small number of reposts when a story had no significant attention, and the
moderators' second-chance pool reaches a submitter by the email in the profile (community
§2). With numbers this small the reading will usually say "too few numbers to tell" and list
which mechanisms fired, as on `Insights`. The mockups' sample day, Tuesday 12 January 2027,
is in week 5 of this plan: the brief is on `Main` and the release is two days away.

## 11. What goes wrong with a playbook  (Proposed)

| What happens | What the platform does |
|---|---|
| A place changes its rules | The rulebook entry is re-verified on its schedule. Rows that name the place are marked for review, and plan items that rest on them show the date. When the entry is tightened, a standing approval for that place pauses itself until a person has read the change (the trip `rule_changed`, [28-running-alone.md](28-running-alone.md) §2.4) |
| A dated change arrives: Reddit's public API closing in March 2027, the Chrome Web Store API v1 ending on 30 June 2027, the next MCP revision on 30 March 2027 | The planner carries the date as a gate on every row that depends on it, and the calendar shows it |
| A product fits two types | It gets one type, and traits bring the other playbook's rows. If the person changes the type, the Planner runs again and the old plan's open items are closed with that reason |
| The person has less time than the weekly rows need | Rows that run alone stay. Of the rows that need the person, the Planner drops weekly rows from the bottom of the surface order, and rows whose evidence is "practice" before rows that are "documented". The plan says what was dropped |
| Nobody is there for days | Rows that run alone go on. A proposed item, campaign, audience or revision that can be undone is accepted after the organization's wait (28 §4). By hand tasks end as `not_posted`. What keeps waiting holds back only itself, is named as the first stop under "Runs alone until", and reaches the person as a notice (28 §6 and §8) |
| A standing approval ends, or stops itself | The rows it covered go back to a yes for each item, and nothing else changes. The person was told 3 days before the end, or at once when it stopped itself. Only a person renews or resumes it (28 §2.4 and §2.5) |
| Results contradict a row | The result is first a lesson, private to the organization, and the Planner uses it for that organization at once. A change to the shared row is a proposal in the ledger, accepted only after it wins a comparison and passes review ([03-agents.md](03-agents.md) §9) |
| A row rests on one vendor's data or one maker's account | Its strength word says so, the decision record repeats it, and the item's confidence is lower |
| A launch venue refuses the account | The item stays blocked with the venue's reason. The Planner does not move the same text to another venue. It proposes the next venue with its own brief |
| A console asks for a sign-in code while a screen-only number is read | The browser broker enters the code where the account has a code source: an authenticator secret in the vault, or the fixed rule that reads it from the connected mailbox (**Decided**, D62, 28 §5). A code by SMS, a CAPTCHA or a device approval goes to a person as a hand-off. If nobody takes it in 60 minutes the session closes and the reading is tried again later, at most 3 times. Until then the number shows its last value with its date |
| The first reading shows nothing at all | Mechanisms are checked first: was the page indexed, was the listing changed, was the link clicked. A plan whose mechanisms fired is kept for a second window before it is revised |

## 12. Build order  (Proposed; the phases are Decided, D49)

| Phase in [06-phases.md](06-phases.md) | What of this chapter is built |
|---|---|
| 1. Understand and plan | The six catalogs seeded as knowledge items from the report, with their strength words and dates. The traits. The Planner's steps of §2. The three plans of §10, which are also the Planner's first evaluation cases |
| 2. Draft and follow through | The weekly rows whose route is By hand or Pull request, and API posts where the default route is API. With them, what lets a plan run alone: standing approvals of the kinds `post_api` and `reply_api`, the second reader, a plan item accepted by default, and the weekly review |
| 3. Measure | The "numbers" tables, and the week 8 readings. A later version of a prompt set released by default. With the stores' API route ([11-engine-stores.md](11-engine-stores.md) §13), the kinds `review_reply` and `listing_change` |
| 4. Outreach | The rows that go through the outreach mailbox: `store.editors`, `desk.editors`, `oss.newsletters` and the `b2b` rows. The kinds `email_first` and `email_answer` |
| 5. Browser | Console numbers that exist only on screens, `base.directories` through forms, and the Browser alternative on rows that are By hand in a console. The kind `directory_form`, and `browser_post` on a by-hand site where an admin switched posting on |
| 7. Admin | Editing a playbook's instruction layer and reviewing its rows (`AdminInstructions`, `AdminKnowledge`) |
| 8. Learning | Rows that change through the ledger. A lesson applied by default |

The store, open-source and business playbooks are proven first, on Pad, hopsesh and MrFix.
The other three are seeded from the same research and stay marked as untried until a product
of their type is registered.
