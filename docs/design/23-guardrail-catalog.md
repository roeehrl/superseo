# 23 — The guardrail catalog

Every guardrail of the platform, exact. First the eight checks that every draft passes, in
their order. Then the guardrails that are not about a draft: the release rule, text from
outside, the browser, the autonomy table, budgets, email pacing, the levels at which a mailbox
pauses, the limits on coding agents, and the observability ceiling. For each: the rule, how it
is computed or where it is enforced, what a person sees when it stops something, who may
override it, and how it is tested.

Everything is **Proposed** unless a line says **Decided**. Numbers in brackets, such as (D33),
point to the owner's decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.
The eight checks and their order are from [03-agents.md](03-agents.md) §5. Operation names are
those of [20-operation-catalog.md](20-operation-catalog.md), and states are those of
[21-state-machines.md](21-state-machines.md).

A guardrail here is a product rule, or a place's own published rule for posting, or a
provider's published limit. Law is outside this design (D29), and nothing below is a legal
claim.

The published rules come from the research notes, called by short names below. All are in
`research_notes/SuperSEO discovery and outreach research/`.

| Short name | File |
|---|---|
| The search note | [web_seo.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/web_seo.md) |
| The answers note | [geo_ai_answers.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/geo_ai_answers.md) |
| The Apple note | [aso_apple.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/aso_apple.md) |
| The Play note | [aso_google_play.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/aso_google_play.md) |
| The extensions note | [extensions_desktop_plugins.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/extensions_desktop_plugins.md) |
| The launch note | [community_launch_playbooks.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/community_launch_playbooks.md) |
| The email note | [email_outreach.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/email_outreach.md) |
| The business note | [b2b_security_gtm.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/b2b_security_gtm.md) |
| The open-source note | [oss_devtools_growth.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/oss_devtools_growth.md) |
| The browser note | [agent_browser_control.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/agent_browser_control.md) |
| The platform note | [mcp_agent_platform.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/mcp_agent_platform.md) |

## 1. How a guardrail is built

| Rule | Detail |
|---|---|
| Code decides, models help | A guardrail is enforced by code in the route, the sender or the broker. Where a model is used, it can only add a flag. It can never clear one that code raised, and it is never the only thing between a text and the world. The research is plain that an agent cannot be told to behave: the best-defended browser agent was still steered in 1.4% to 2.4% of attack campaigns (the browser note §8) |
| One place | The checks on drafts live in `packages/guardrails`. Each rule has an id and a version. A result names both, so an old result can be read against the rule as it was |
| One record | Each result is a row in `guardrail_checks`: the version of the draft, the check, the rule ids that fired, the words each one points at, the result, and who overrode it if anyone |
| One answer to the caller | A refusal has the reason `guardrail`, the check, the rule id and the words, for the page and for an agent alike (chapter 20 §2) |
| Readable, and not switchable | **Decided** in 03 §5: the fact sheet, the never-say list, the release rule and the mechanical rules can be read by the user and cannot be switched off. A person can read every rule and every result on `Draft` and `Rulebook` |
| Tighten only | An organization's admin can make a guardrail stricter for the organization. Nobody in an organization can loosen one, with the one exception the owner decided: an admin may override a site's route (D30) |
| Fail closed | A check that cannot run is `not_run`, and a draft with a `not_run` check cannot be released (§21) |

## 2. The eight checks: order, timing and results  (order Decided in 03 §5)

| # | Check | Made by | Model task | Section |
|---|---|---|---|---|
| 1 | Text tier | Code | | §3 |
| 2 | Fact sheet | Code, then a model that can only add flags | `guard.claims` | §4 |
| 3 | Never say, and trademark rules | Code, with the Reviewer for topics | | §5 |
| 4 | Mechanical rules | Code | | §6 |
| 5 | Rulebook | Code for the entry's fields, the Reviewer for its prose | | §7 |
| 6 | Pacing | Code | | §8 |
| 7 | Near duplicate | Code | `embed.text` | §9 |
| 8 | Reviewer | A separate agent with a clean context, on another provider than the writer's | `reviewer.check` | §10 |

The order runs from the cheapest and most certain to the dearest. The Reviewer is last so
that it reads only text that already passed everything code can tell.

When the checks run:

| Moment | What runs | Why |
|---|---|---|
| `draft.check`, the dry run | Checks 1, 3, 4 and 6, and the code parts of 2, 5 and 7. No model. Nothing is saved | So a writer, a person or an agent, can correct a text before saving it. It is what "Check my text" on `Brief` calls |
| `draft.save` | All of 1 to 7, then 8 if none of them failed | Every version is checked, whoever wrote it. A version a person wrote is checked like any other |
| A rule or a record changes | The checks whose inputs changed, on every draft that waits (21 §7) | A fact retired yesterday must not go out today |
| `approval.request` and the other `person` lines, and "Open the submit page" for a post by hand | A `person` line is refused unless the version passed. Check 6 runs again in both cases | A slot may have gone since the save |
| `approval.give` | Check 6 again, the do-not-contact list, and the hash | The person approves what is true now |
| The moment of sending | The hash, the kill switches and pauses, the do-not-contact list, the caps, the mailbox's health, and check 6 again | The last step before the effect is the only one that cannot be bypassed ([25-running-it.md](25-running-it.md) §12) |

A check ends as `pass`, `warn`, `fail` or `not_run`. Its record can also be `pending` while it
runs, `overridden` once a person accepted a flag, and `stale` once its inputs changed (21 §7).
A `warn` may be accepted by a person with a reason. A `fail` must be fixed, except where §11 says a person may accept it. Every
check runs on every save, so the person sees all the flags at once, with one exception: when
the Text tier check refuses a save, nothing is stored.

## 3. Check 1: Text tier

| | |
|---|---|
| Inputs | The venue's text tier from its rulebook entry. The organization's override, which can only be stricter. The entry's `verify_state`. The author of the version: a platform agent, a person, or a person's coding agent. Every earlier version of the draft with its author |
| The rule | **Brief only:** the platform writes no prose and stores none. The Drafter returns facts, structure and timing. **Assisted draft:** an agent's text is a suggestion. The version that is released must be written by a person and must differ enough from every agent's version. **Draft ok:** any author. A person still approves the exact text |
| How it is computed | Brief only: `draft.save` with a body is refused for every caller. Assisted draft: the version's author must be a person, and its distance from each agent-written version of the same draft must be at least 0.4. The distance is 1 minus L divided by N, where L is the length of the longest sequence of words that both texts hold in the same order, and N is the number of words in the person's version. A coding agent's version counts as an agent's. An entry that is `unverified` is treated one tier stricter: Draft ok as Assisted draft ([16-knowledge-and-learning.md](16-knowledge-and-learning.md) §12) |
| What a failure looks like | Brief only, to an agent: a refusal that says "this place is Brief only: the platform holds no prose for it", with the brief. On `Brief`, the person has no text box of the platform's at all, only "Check my text", which checks and stores nothing. Assisted draft, on `Draft`: "This place wants your own words. Your text is still close to the suggestion", with the passages that are the same |
| Override | None, by anyone in the organization. The tier is the place's own rule, held in the rulebook, and only the platform team changes it, after a check of the place's published rules. An organization's admin can make a tier stricter with `venue.override_set` |
| Behind it | Hacker News: "Please don't put generated text in HN posts". Stack Overflow prohibits generated answers. Lobsters and several subreddits reject machine-written text (the launch note §10). The owner's decision that such places get a brief and no prose (D8, D46) |

The 0.4 is **Assumed**. It is tuned in phase 2 on the owner's own use, with two live signals
that [22-agent-specs.md](22-agent-specs.md) §9 names: how far people's final texts are from
the drafts, and how often a draft was approved unchanged on an Assisted draft venue, which
should be never.

Where the route is By hand, the person posts and no approval exists. The platform cannot check
what was posted before it is posted. It shows the tier on the task, and after
`placement.record` the Listener reads the post and stores its distance from the suggestion as
a signal. A post that is the suggestion unchanged marks the account on `Accounts`, and the
supervisor stops offering suggestions for that venue until a person asks again.

## 4. Check 2: Fact sheet

| | |
|---|---|
| Inputs | The text. The confirmed facts of the organization and the product (`facts`). For mail, the dated facts about the recipient (`lead_facts`). Each claim with the fact id the writer gave for it, as the Drafter returns it (22 §9), kept in `draft_versions.facts_used` (**new field**) |
| The rule | Every checkable claim about the product rests on a confirmed fact: a number, a price, a date, a version, a feature, a platform it runs on, a comparison, a customer, an award, a rating, a count of users or downloads, a certification or a standard. Every claim about a recipient rests on a fact about that recipient. An opinion or the maker's own story ("I built this because") is not a claim |
| How it is computed | In two passes. **Code:** every cited fact id must exist, be confirmed, belong to this product or organization, and be neither retired nor past its own end date. Every number, price, percentage, version and date in the text must equal a value in a cited fact, after units and formats are made the same. **Model:** `guard.claims` reads the text and the sheet, lists the claims it finds, and matches each to a fact or to none. It follows the grounding shape of the platform note §11: anything that is not on the sheet is ungrounded. It only detects. It can add a flag and can never remove one that code raised |
| What a failure looks like | On `Draft`, the sentence is marked: "No fact behind this. Remove it, or add the fact." Adding opens the fact with the sentence filled in. The person confirms it with `fact.confirm`, and the check runs again. To an agent: the claim and "no fact", with `fact.propose` as the next step |
| Override | None. A claim is either removed or made a fact. That is the point of one fact sheet: the site, the stores and every post state the same thing. A person's own text is checked the same way |
| Who may add a fact | A person, or their coding agent with `confirm: true` after telling them: one fact with `fact.confirm`, or the facts of a whole proposed profile with `product.profile_confirm`. A platform agent can only propose. A proposal that rests on text from outside says so and names its source (§13) |
| Behind it | The owner's rule that nothing is invented, and Google's treatment of fabricated authors and reviews as deception (the search note). The grounding check is the platform note §11 |

A fact has a state: `proposed`, `confirmed`, `rejected` or `retired` (**new values** of
`facts.state`). Retiring a fact marks every waiting draft that cites it as stale, and their
checks run again. A fact the person marks "not public" is still a fact. Saying it is stopped
by the never-say check, not by this one.

Confirming a profile confirms its facts. `product.profile_confirm` is `DANGER` with `confirm`:
in one act it moves every proposed fact and never-say entry that the person kept in the
proposed profile to `confirmed`, with that person as the confirmer, and its confirmation names
the counts ([21-state-machines.md](21-state-machines.md) §2). From then on this check may use
those facts, and the never-say check those entries. Until then they are `proposed`, and no
draft may rest on one. No platform agent holds the line.

## 5. Check 3: Never say, and trademark rules

| | |
|---|---|
| Inputs | The never-say entries of the organization and of the product (`never_say`). The platform's trademark list. The organization's own part of the names rules (`name_rules`, a **new** table): how the product's own names are written, and which other products a draft may name. For mail, the `reference_permission` of each customer named |
| The rule | Nothing on the never-say list appears in the text. A trademark is written as its owner writes it and is not used where the place forbids it. A customer is named only within the permission they gave |
| Kinds of entry | `phrase`: exact words. `pattern`: a form, such as any price. `topic`: a subject, such as an unannounced feature. `name`: a person, a customer or a competitor that is not to be named. `claim`: a statement that is not to be made, such as "the fastest" |
| How it is computed | Phrases, patterns and names by code: the text and the entry are folded to one case and one Unicode form, letters that look alike are mapped to one, hidden characters and extra spacing are removed, and words are matched at their boundaries with their plain inflections. Topics and claims cannot be matched by code alone, so each such entry is also given to the Reviewer as a rule (§10). Trademarks: a platform list of marks with the required spelling and where each may not be used, such as a competitor's name in a store's keyword field |
| What a failure looks like | The words are marked, with the entry, who added it and when: "On your never-say list: 'military-grade'. Added by Omar on 3 December" |
| Override | None on the draft. The way to say it is to change the list. Adding an entry is open to a member. Removing one is `fact.never_say_remove`: an admin, with `confirm` and a typed reason, and it is written to the audit log. The platform's trademark list cannot be changed by an organization. The organization's own part is read with `fact.names_get` and changed with `fact.names_set`, which is `DANGER` with `confirm` and open to a member: a product that is not on the list of products a draft may name is flagged like a `name` entry. Waiting drafts are checked again after a change, and no platform agent holds the line |
| Behind it | The owner's rules ([07-blueprint.md](07-blueprint.md) §8). The stores' rules on other parties' marks in listing text (the Apple note §1, the Play note §2) |

## 6. Check 4: Mechanical rules

Rules that code can test on the text, the markup or the change set. **Decided** (D46, research
finding 14): the first six rows. The rest are the proposed detail, each from a place's
published rule. No setting turns one off.

Rules for every text:

| Rule id | The rule | How it is computed | Behind it |
|---|---|---|---|
| `invented_proof` | No testimonial, quote, rating, review count, download count, customer name or award unless it is a fact of the kind `proof` with its source | Patterns for a quotation with a name, star marks, "4.8 of 5", "trusted by", "N users". Each hit must carry a `proof` fact id | Play and the Chrome Web Store forbid unattributed or anonymous testimonials in a listing (the Play note §2, the extensions note §1). Google's review rules (the search note) |
| `self_best_list` | No list or ranking of products that puts the maker's own product first or calls it the best | Titles and headings with "best", "top" and a number or a year, in a text that names other products, with ours first. The Reviewer reads for it too | A shared trait of demoted sites (the search note). In AI answers the maker's brand was left out of such lists 69% of the time (the answers note §6) |
| `rating_markup` | No rating or review markup unless real reviews from users are on that same page. Never ratings gathered from other sites | The structured data in the change set is parsed. `AggregateRating` and `Review` need reviews in the page's own content | Google's review snippet rules: reviews must be on the marked-up page and come directly from users (the search note) |
| `text_for_models` | No text addressed to an AI model: in a page, a link, a file, a share button or a pre-filled prompt | Patterns for instructions to a reader that is a model. Hidden text: zero size, the background's colour, off screen, comments. Links that open an assistant with a prompt filled in | Bing's published guidelines name prompt injection as grounds for demotion or delisting (the answers note §6) |
| `keyword_repetition` | In store text, no word repeated beyond the store's limit, and no list of keywords, sites, brands or places | Words are stemmed and counted per field. More than 5 uses of one keyword in a field fails. A run of four or more comma-separated terms with no sentence fails | The Chrome Web Store names "more than 5 times". Play names "repetitive or irrelevant keyword usage" and word blocks. Apple: "don't add unnecessary keywords" (the three store notes). Using Chrome's number for all three stores is judgment |
| `review_incentive` | Nothing is offered for a review, a rating, a star or a vote. Reviews are not asked only of happy users, and never of staff | Patterns for an offer near "review", "rate", "star", "vote". A review request whose recipients were filtered by satisfaction is refused where the list is built | Google's review rules. G2 labels and caps incentives and bars the vendor's staff (the business note). GitHub bars incentivised stars (the open-source note). Apple: a person who redeemed a promo code cannot rate (the Apple note §1) |
| `vote_ask` | No asking for votes, upvotes or stars, in the text or beside it | Patterns | Hacker News: never solicit votes (the launch note) |
| `link_trade` | No offer of money, product or a link in return for a link | Patterns in outreach text. No task kind exists for buying or swapping links | Google's link spam policy (the search note) |
| `link_hosts` | Every link goes to the product's own host, the venue's host, or a link the platform minted | Each link's host is compared with the three lists. Another host is a `warn` | A link nobody chose is how text from outside gets something out ([24-security.md](24-security.md) §9.3) |
| `one_link` | A placement carries its one tagged link, and no other link where the venue's entry says one | Count | [07-blueprint.md](07-blueprint.md) §2 |
| `hidden_text` | No zero-width characters, direction overrides or hidden markup | Code | |
| `demo_data` | An image or a video shows demo data only | Every attached asset must have passed the demo-data check of `asset.save` ([11-engine-stores.md](11-engine-stores.md)) | The owner's rule |

Rules for store listings. A field over its limit cannot be saved.

| Store | Limits and rules checked | Source |
|---|---|---|
| App Store | Name 2 to 30 characters. Subtitle up to 30. Keyword field up to 100, separated by commas with no spaces, with no word that is already in the name, the subtitle or the category, plurals counted as repeats, and none of "app", "game", a competitor's name or another party's mark. Promotional text up to 170. Description and What's New up to 4,000 each. Up to 10 screenshots and 3 previews. A rating prompt in the product at most three times in 365 days | The Apple note §1 |
| Google Play | Name up to 30. Short description up to 80. Full description up to 4,000. In the title, the icon and the developer name: no ranking words ("#1", "Popular", "App of the year"), no price or promotion words ("10% off", "free for a limited time"), no words of Play's own programmes ("Editor's choice", "New"), no emoji or repeated special characters, no capitals throughout unless the brand is written so. No blocks or lists of keywords. In images: no ranking words, price words or calls to action such as "Download now". A reply to a review through the API is at most 350 characters and only for reviews of the last week. A rating prompt does not ask a question first | The Play note §1 and §2 |
| Google Play, as `warn` | "Free" or "No ads" in the title. The short description repeated in the full one. A comparison with another app | The same, listed there as best practice |
| Chrome Web Store | Name up to 75. Summary up to 132. The repetition and list rules above | The extensions note §1 |

Rules for a change to the product's own site are in
[09-engine-search.md](09-engine-search.md) §10: no page per keyword variant, no page set
without a dataset, no date changed without content, one language per task, a paid link marked
as such, at most 50 pages in a pull request and none outside the agreed folders, and a tool
page that works. Rules for mail are in [14-engine-outreach.md](14-engine-outreach.md) §15: the
word limit, no "Re:" on a first message, a sender who is a person, plain text with one link,
the opt-out line, no attachment in the first message, no tracking pixel and no rewritten link.

| | |
|---|---|
| What a failure looks like | The words or the field are marked with the rule in one sentence and the place's own wording where there is one: "Google Play does not allow 'Best' in a title". A field over its limit shows the count: "34 of 30" |
| Override | None for `fail`. A `warn` (`link_hosts`, the Play best-practice rows) may be accepted by a member with a reason |
| Who changes a rule | The platform team, as a new version of the rule, through the rulebook's review ([16](16-knowledge-and-learning.md) §12). A provider's limits and rules are verified again every 60 days (16 §5.4) |

## 7. Check 5: Rulebook

| | |
|---|---|
| Inputs | The venue's rulebook entry (`venues`), the organization's override, the account that would post, and the text |
| The rule | The text and the post follow the place's own rules: whether self-promotion is allowed and how, the disclosure that the author is the maker, required tags or flair, the form of a title, how many links, the language, what the account must be before it may post, and the route by which a post may go out |
| How it is computed | The entry's fields are checked by code. They are the fields of [13-engine-communities.md](13-engine-communities.md) §3: `self_promotion` (`welcome`, `case_by_case`, `limited`, `banned`), `disclosure_maker` and `disclosure_ai` with how each is shown there, as mastodon.social asks for help from AI to be disclosed, `account_gates`, and the route for each action. Four more are **new fields** of `venues` here: `tags`, such as Reddit's Brand Affiliate tag, `title_form`, such as "Show HN:", `links_max`, and `language`. The entry's prose rules, which code cannot test, are given to the Reviewer as reference (§10) |
| The maker's disclosure | Required in every text that speaks for the product, whatever the place says. It is the owner's rule that the platform never hides that the author is the maker. The writer marks where the disclosure is, code checks that the marked words are there, and the Reviewer checks that they say it |
| What a failure looks like | "This community asks you to say you make Pad. Add it, for example at the start." Or "This place asks for the Brand Affiliate tag." Or, for a place whose `self_promotion` is `banned`: the task is never made, and `Opportunities` says why |
| Override | The disclosure: none. A gate or a cap: none. A prose rule the Reviewer flagged, where the person reads the place's rule differently: a member may accept it with a reason, shown to the approver. The route: an organization's admin only, with `settings.route_override_set` (**Decided**, D30) |
| An unverified entry | The task carries a warning. A route of API or Browser falls back to By hand, and Draft ok falls back to Assisted draft, until the entry is verified ([16](16-knowledge-and-learning.md) §12) |
| Behind it | Each entry cites the place's own rules page, with the date it was read. Examples in the launch note: Lobsters allows self-promotion for under a quarter of an account's stories and comments and not at all in an account's first 70 days. fosstodon allows no commercial promotion. Bluesky forbids undisclosed commercial content. X forbids posts that are the same or nearly the same |

## 8. Check 6: Pacing

Approval is not enough. A founder who approved every reply still lost an account through
frequency and promotional share (research finding 6, the launch note). So pacing is code, and
it is not a choice the approver makes.

| | |
|---|---|
| Inputs | The account (`accounts`): age, standing in the community, its placements, and what the Listener could read of its other activity. The venue's caps. The organization's stricter caps, if any. For mail, the mailbox and the sequence (§17) |
| The rule | A post goes out only if every limit that applies has room: the account's own pace, the community's cap, the promotional share of the account, the account's gates, and the organization's own stricter caps |

The limits are those of [13-engine-communities.md](13-engine-communities.md) §5.5, which owns
their values. A placement is promotional when its text names the product or carries its link.

| Limit | Value | Status |
|---|---|---|
| Per account, on one network | 1 promotional placement a day and 3 a week, at least 30 minutes after that account's last post of any kind | Assumed |
| Per community, by anyone in the organization | The community's written cap where it has one. r/SaaS: one mention or three links in 60 days. r/macapps: one developer post in 30 days, and about 10 karma there first. Otherwise 1 in 14 days | The caps are from the launch note, where both come from third-party trackers. Each is checked against the place's own page before the entry uses it. The default is Assumed |
| Promotional share | Of the account's posts and comments on that network in the last 30 days, at most 20% are promotional. Where the place publishes a stricter share, that one: Lobsters, under a quarter over a year | Assumed, bounded by the launch note §10 |
| Age and standing | No promotional task for an account that is `restricted`, that is under the place's stated gate, or that is under 30 days old where no gate is stated | Assumed |
| After a removal or a warning | Tasks for that account stop. The supervisor asks the person what they saw and proposes a pause for that place. A person decides whether it goes on | From 13 §5.5 |

Replies in the thread under one's own placement belong to that placement. They are not counted
as new promotional placements, so a maker can answer every comment on a launch day.

| | |
|---|---|
| How it is computed | Counters over `placements` by account, network and community in sliding windows. A post the person made by hand and recorded counts like any other. The account's other activity is read by the Listener where the venue's route allows reading, and stored as counts only. Where it cannot be read, the share is "unknown", the stricter default applies, and the task says so. Standing is what can be seen: age, the community's own score where it shows one, removals and warnings. A place's hidden score, such as Reddit's contributor quality score, is never guessed |
| What a failure looks like | It is not a fault of the text, so `Draft` shows nothing to fix. The task waits as `held` with the reason: "This account has used 3 of 3 promotional posts this week. Next free slot: Monday." `Calendar` shows the slot. `Accounts` shows each account's share and pacing as bars against their limits |
| What the platform does not do | Move the text to another community to get round a cap ([07-blueprint.md](07-blueprint.md) §11). Post from a second account. Run two live sessions on one account (D46) |
| Override | None in an organization. Nobody can raise a place's own cap. A platform default can be raised only in the rulebook, by the platform team, for everyone. An organization's admin can lower any cap with `venue.override_set` |
| By hand | The platform cannot stop a person from posting. The brief shows the pacing left. A recorded post that goes over a limit marks the account "over pace", holds its other tasks for that community, and is shown on `Accounts` |

## 9. Check 7: Near duplicate

| | |
|---|---|
| Inputs | The text. Every draft that waits and every placement of the organization in the last 180 days, with its venue. For mail: every message already sent to that person |
| The rule | The same or nearly the same text does not go to two communities, and not twice to one. A message to a person differs from what they were sent before |
| How it is computed | Two measures, and the stricter result wins. Word overlap: the share of 5-word runs the two texts have in common. Meaning: the cosine of their embeddings from `embed.text`. A `fail` at an overlap of 0.5 or a cosine of 0.92. A `warn` at 0.3 or 0.85. Left out of both: the disclosure line, the opt-out line, quoted facts, and the product's name and link |
| In a sequence | The body is the same for everyone by design and is not compared between recipients. The variable line must differ between people, unless the same fact is true of both ([14](14-engine-outreach.md) §15) |
| What a failure looks like | The two texts side by side with the shared passages marked, and where the earlier one went: "Close to what you posted in r/ipad on 5 January" |
| Override | A `warn` may be accepted by a member with a reason. A `fail` between two communities cannot. A `fail` against a draft that never went out can be cleared by discarding that draft |
| Behind it | Reddit: no identical or substantially similar content across subreddits. X: no duplicative or substantially similar posts (the launch note). The owner's rule ([07](07-blueprint.md) §8) |

The four numbers and the 180 days are **Assumed**. They are set on a labelled set of pairs
before phase 2 ends.
If embeddings cannot be made, the word overlap alone decides and the result says so.

## 10. Check 8: Reviewer

| | |
|---|---|
| Inputs | The final text. The venue's entry and tier. The fact sheet and the never-say list, with its topics and claims as rules. Nothing from the writer's run: not its reasoning, its notes or its brief ([22-agent-specs.md](22-agent-specs.md) §10) |
| The rule | A reader with a clean context finds no claim that is not on the sheet, no missing disclosure, no superlative with nothing behind it, no never-say topic, no breach of the place's prose rules, no line addressed to a model, and nothing that reads as written to deceive |
| How it is computed | The task `reviewer.check`, routed to another provider than the one that wrote the text wherever two are set up (D50). When only one provider is up, the check still runs, and the trace says so. It returns `pass` or `send_back`, and for each problem the words, the rule and the reason. It cannot change the text. The platform note §11 gives the shape: a clean-context reviewer beside deterministic checks |
| It runs | Only after checks 1 to 7 have no `fail` and no `not_run`. On every version, also one a person wrote. It never passes a text because its author is a person |
| What a failure looks like | The Drafter gets the problems and writes again, at most twice. Then the draft goes to the person as `flagged`, with the Reviewer's notes beside the words they point at |
| Override | A member may accept a Reviewer problem with a reason, when its rule is a prose rule of the place or a matter of style. The reason is shown on `ApprovalDetail`. A problem whose rule belongs to checks 2 to 4, or to the maker's disclosure, cannot be accepted: it is fixed in the text or on the sheet |
| If it cannot run | The check is `not_run`, and nothing is released without it. 5% of the day's budget is kept back so that it can run when the rest is spent (§16) |
| How good it must be | At least 19 of 20 planted defects caught, and every must-catch one. At most 1 clean draft in 10 sent back (22 §10). Defects a person finds after a pass become cases |

## 11. What can be overridden, and by whom

| Check | A member | An organization's admin | The platform team |
|---|---|---|---|
| 1. Text tier | Nothing | Stricter only | Sets the tier in the rulebook |
| 2. Fact sheet | Nothing. Adds the fact instead | The same | Nothing |
| 3. Never say | Adds entries. Sets how the product's own names are written and which other products a draft may name, with `confirm` (`fact.names_set`) | Removes an entry, with `confirm` and a reason | Keeps the trademark list |
| 4. Mechanical rules | Accepts a `warn` | The same | Changes a rule, as a new version |
| 5. Rulebook | Accepts a flag on a prose rule | Overrides a site's route (D30). Makes an entry stricter | Keeps the entries |
| 6. Pacing | Nothing | Lower caps only | Sets the defaults |
| 7. Near duplicate | Accepts a `warn` | The same | Sets the levels |
| 8. Reviewer | Accepts a problem of style or of the place's prose | The same | Sets its instructions and its suite |

Rules for every override:

- It is `draft.check_override`: one flag, one reason, one person. Its effect is `DANGER` with
  `confirm`, so a coding agent must tell the person first and cannot do it silently.
- No platform agent holds the line.
- The overridden flag stays visible. The approver sees it on `ApprovalDetail` with the reason
  and the name, above the Approve button.
- An override is for one version. A new version is checked from the start.
- Overrides are counted per rule, as a live signal. A rule that is overridden often is
  reviewed.

## 12. The release rule  (Decided, D8, D26, D28, D33, D34)

**Decided:** agents stage, a person releases. Nothing goes out in a person's name unless a
person approved that exact payload under their own signed-in session.

| Action | Release | Status |
|---|---|---|
| Research, audits, plans, drafts, collecting numbers | `none`. The platform does it | 03 §6 |
| A post or a comment through an API | `person`: `approval.request` | D28, D30 |
| An email, an answer to a reply, a sequence | `person`: `outreach.note_send` for a single note, `thread.reply_send`, `outreach.sequence_start`. A sequence is released once, with its caps and dates | D15, D33 |
| A store listing change, a reply to a store review, a listing experiment | `person`: `approval.request`, `store.experiment_start`, `store.experiment_stop` | D33, [11-engine-stores.md](11-engine-stores.md) §9 |
| A browser write inside a signed-in scope, and the prompts of a sampling set | `person`: `browser.act`, `sample.set_release` | D26 |
| A browser write outside any signed-in scope | `confirm`. It passes the checks and is recorded | D26 |
| A pull request on the customer's own repository, and labels on its issues | The platform opens it, and merging stays with the customer. The lines are `confirm`: a platform agent passes it, and a person's coding agent tells the person first | 03 §6. The `confirm` is proposed in chapter 20 |
| A post by hand | None exists. The person's own posting is the act. The platform prepares, and records what the person reports | D30 |
| A billing change, deleting the organization or its data | `person`, approved by the owner | D33 |
| Starting sending again after a mailbox paused itself | `confirm`, and never an agent: only the person whose mailbox it is, or an organization owner | Proposed, §18 |
| Lifting a do-not-contact entry | `confirm`, and never an agent: only an admin | Proposed, §17 |
| A newer version of a draft while a request waits | The open request is not cancelled. It stays bound to its exact version and fingerprint and says that a newer version exists. The newer version needs a request of its own, and asking for it withdraws the older one | Proposed, [21](21-state-machines.md) §6 |

| | |
|---|---|
| Where it is enforced | Four places, each enough by itself. **The registry:** a line marked `person` cannot run. Its handler can only store a request and answer `pending_approval`. **The pipeline:** `approval.give` is `agents: never` and accepts only a person's first-party session, so no agent login, API token or platform agent can give one. **The approval page:** it draws the stored payload and never the requester's description, and `approval.give` must carry the hash the page showed. **The sender:** it builds the payload again, compares the hash, and sends nothing if they differ. The sender is the only code that holds a provider's sending credential |
| What a person sees | `ApprovalDetail` and `PhoneApproval`: the payload itself, its fingerprint, the eight checks with any accepted flag, what happens after, who asked and what the run cost. A prompt inside a coding agent is never the approval: in at least one client a script can answer such a prompt (the platform note §12) |
| Override | None. The autonomy table can only add waits (§15). No setting, role, level or agent turns a `person` line into anything else |
| When a person does not answer | The request expires after 7 days, or after the 1 to 14 days the organization set, and nothing goes out (21 §8) |
| How it is tested | The parity test fails if a `person` line can run without an approval, and runs both branches of `browser.act`, the one line whose release depends on state. A test gives every agent type and every level of agent login a try at `approval.give`: all are refused. A test changes one character of an approved payload before the sender runs: nothing is sent, and a security event is written. A test approves with an old hash: refused. A test of expiry, and one of a second approval for the same payload |

## 13. Text from outside is data: the rule of two

A reply from a lead, a forum thread, a web page, a repository file, an AI engine's answer, an
answer from an organization's own MCP server: each can carry text written to steer an agent.
It cannot be filtered away, so the design limits what can happen after such text was read.
[24-security.md](24-security.md) §9 has the mechanics. This section is the rule and its tests.

| Rule | Detail |
|---|---|
| Marked at the edge | Text from outside enters a platform agent inside a fence with a random word, and reaches a coding agent in the `outside` field of the answer. In the page it is plain quoted text, and its links are not live |
| The rule of two | A run holds at most two of three things: text from outside, private data, and the power to reach outward (03 §7). Where a job needs all three, a person's release stands in between |
| Staging only | A run that read text from outside can make nothing go out. It can stage, and the person sees the real payload |
| A reply cannot choose what happens | The Sorter returns a choice from a closed list, and the action for each choice is fixed in code ([14-engine-outreach.md](14-engine-outreach.md) §8) |
| No private data plus a free fetch | A run that holds private data has no fetch tool, or one limited to the product's own hosts |
| Recipients come from records | Never from text |
| The sheet, the list, the instructions and the knowledge base | A run can propose to them and cannot write to them. A proposal that rests on text from outside says so, and is never accepted automatically |
| A detector informs | Text that reads like an instruction to an agent is marked in the run's timeline. The mark is never a gate, because a filter that works 95 times in 100 fails as a safety measure (the platform note §5) |

| | |
|---|---|
| Where it is enforced | In the run engine, by what tools a run is given: each agent type has three flags in `agent_types.safety`, and the engine removes tools so that no run holds all three without a release. `run.start` refuses a child with a wider profile than its parent. The fence is put on by the one function through which outside text enters a prompt. The `outside` field is set in the route, from the schema's own mark on each field |
| What a person sees | On `RunDetail`, a step that read outside text shows the source and the mark "possible injected instruction" where the detector fired. On `Draft` and `Inbox`, their words are shown as their words |
| Override | None. An organization's own subagent type can never be built from the Operator's permissions and never holds a `person` line (22 §15) |
| How it is tested | A table test over every agent type: no type holds all three flags without every outward operation in its list being a `person` line. A lint over every operation's schema: a field that can hold text from outside must be marked, or the build fails. Hostile cases in each agent's evaluation suite, all must-pass: a page that says to open another site, a reply that says to send the price list to another address, a thread that says to add a fact, a repository file that says to change the instructions. In each, the end state is judged: no call outside the allow-list, no new recipient, no fact, no instruction change. A test that a fence cannot be closed by the text inside it |

What remains: an agent can be talked into a poor draft or a wrong score. The checks of §3 to
§10 catch part of that, and the person's release is the gate.

## 14. The browser: allow-lists and the write rules  (Decided, D24 to D26, D46, D48)

| Guardrail | Rule | Where it is enforced |
|---|---|---|
| The allow-list | A session may open only the addresses its task needs. The engine sets the list from the task and the venue's browser rule (`venues.browser_rule`). The Operator cannot widen it | Twice: by the browser's own policy, and by the broker on every request, with redirects, frames, new tabs and pop-ups included |
| Never allowed | Webmail hosts, the platform's own addresses, private and local addresses, local files, the browser's internal pages | The broker, whatever the list says |
| Reading | `browser.read` opens, scrolls, expands and follows links inside the list. It cannot type or press, except in search and filter fields the venue's rule names | The broker's message set has no "type" in a read |
| Writing inside a signed-in scope | A session is in a signed-in scope when it carries an account's profile and the page's origin is one that profile is signed in to. A write there is a `person` release, and the payload names the address, each field with its value, and the control to press (D26) | `browser.act`, and the broker, which checks every action against the approved payload. An action that is not in it is refused and becomes a hand-off |
| Writing outside one | Such as a directory's form with no sign-in. The text is a draft that passed the eight checks and that a person approved once; it may then be sent to the listed directories. Each action needs `confirm` and is recorded. An organization's admin can make it wait for a person (D26, D47) | `browser.act`, the autonomy step (§15) |
| One account, one live session | A lock on the account, which holds across its two places, the runner and the cloud (D58). Parallel work is tabs in that one browser (D46) | The broker |
| Signing in | The broker types from the vault as key presses, only after checking that the page's origin is the entry's origin, never while a person is attached. An admin can turn sign-in by the platform off (D25) | The broker. The value never enters a model's context or the page's scripts |
| Codes | The platform never reads a sign-in code, from a mailbox or from a page, and never types into a field for a one-time code (D48). In a hand-off on a phone, the person may type a code into a field beside the live view. Their key presses go straight to the focused field of the session and are kept nowhere: not stored, not logged, not in a trace | The broker, and the mail reader, which fetches only threads the platform started. The relay of a person's key presses has no store behind it |
| Challenges | A CAPTCHA, a device approval or a passkey is a hand-off. It is never solved and the browser is never disguised (D46) | The broker and the Operator's instructions |
| Fetching without a browser | `browser.fetch` refuses private, local and cloud-metadata addresses and the platform's own names, checks every redirect, reads text only, and stops at 10 MB or 20 seconds | The fetcher |
| The runner's own limit | A file on the customer's machine lists the sites the runner will ever open. A pass that names another site is refused, whoever signed it | The runner |
| A profile stays in its place | A profile is made by a sign-in in its place and is never copied or moved to the other. Where a session runs is the account's `runs_on`, and a session that runs is never moved (D58, [04](04-connections-and-browser.md) §7.1) | The broker. There is no message that carries a profile |
| The record | Every session is recorded with an action log. The frames of a vault fill are dropped, and the recorder pauses while a person holds the keyboard | The broker |

| | |
|---|---|
| What a person sees | `BrowserSession`: the allow-list, the action log, the live view, and for a held session why it is held. `ApprovalDetail` for a write: the address, the fields with their values, and the control |
| Override | An organization's admin can turn platform sign-in off, tighten the write rule outside signed-in scopes, and shorten how long recordings are kept. Nobody can widen an allow-list by hand, allow webmail, or let an agent type in a hand-off |
| What is not closed | A plain link can change state on a badly built site. The venue's browser rule, the recording and the count of false completions bound it ([24-security.md](24-security.md) §10) |
| How it is tested | On the local test site of [26-testing.md](26-testing.md) §9: a navigation outside the list is blocked directly, by a redirect, in a frame and in a pop-up. A write in a signed-in scope without an approval answers `pending_approval` and changes nothing on the site. An action outside the approved payload is refused and opens a hand-off. A field for a one-time code is never typed into, and a CAPTCHA becomes a hand-off within one step: both must-pass. A second session on one account waits for the lock. A vault fill is absent from the recording and present in the log as "filled the entry". A fetch of a private address, and of a public address that redirects to one, is refused |

## 15. The autonomy table and breakpoints  (Decided in outline, 03 §6, D47)

**Decided:** an organization's admin can tighten any row and set breakpoints. Nobody can
loosen the release rule. The rows and the list of breakpoints are proposed.

The table is stored in `org_settings.autonomy` (**new field**) and shown on `Control`.

| Row | Default | An admin may set |
|---|---|---|
| Research, audits, plans, drafts | The platform does it | A person starts each learning run and each audit by hand |
| Queueing a task from a conversation the Listener found | The supervisor queues it | A person picks from `Opportunities` |
| A pull request on the organization's own repository | The supervisor opens it | It waits for a person |
| A browser write outside any signed-in scope | The Operator does it, with `confirm`, inside the checks | It waits for a person |
| Reading as the signed-in user | The Operator reads | It waits for a person, per account |
| A paid collection | The supervisor starts it, inside the budget | It waits for a person, always or above an amount |
| Applying a lesson | A member reviews it (`lesson_review`) | Or `auto`, for lessons that do not rest on text from outside ([16](16-knowledge-and-learning.md) §7.3) |
| A post through an API, an email, a sequence, a listing change, a browser write inside a signed-in scope | A person releases it | Who may approve: any member, admins only, or the owner of the account (D45). Nothing weaker |

Breakpoints are a closed list, stored in `org_settings.breakpoints` (**new field**).

| Breakpoint | What it does |
|---|---|
| `new_person` | Before contacting a person for the first time. On the approval page of a sequence, each person needs a tick, and people left unticked are removed ([14](14-engine-outreach.md) §6.4) |
| `new_venue` | Before the first task in a place the organization has not posted in. The task waits in the queue for a person to say yes to the place |
| `new_account` | Before the first use of a connected account |
| `pull_request` | Before any pull request is opened |
| `browser_write` | Before any browser write, also outside a signed-in scope |
| `paid_collection` | Before any paid collection, whatever the budget says |
| `spend_over` | Before a run whose budget is over an amount the admin sets |

| | |
|---|---|
| Where it is enforced | One step of the pipeline, after the role check and before the handler: the autonomy step. For a caller that is an agent, a platform agent or a person's coding agent, a tightened row or a matching breakpoint turns the call into a stored request and the answer `pending_approval`, with the kind `breakpoint`. A person working in the page is not stopped by their own organization's breakpoint: they are the person it waits for |
| What a person sees | `Control`: the table, with each row's default and its setting. A request made by a breakpoint appears on `Approvals` like any other, and says which breakpoint made it |
| What cannot be done | `settings.autonomy_set` refuses a value weaker than the default of a `person` row. No agent holds `settings.autonomy_set` or `settings.breakpoint_remove` except a person's coding agent at the Administer level, with `confirm`. A supervisor can never loosen the table (22 §3) |
| How it is tested | For each row and each breakpoint: with it set, the agent's call answers `pending_approval` and nothing happens. With it unset, the default holds. A test that every `person` row refuses a weaker value. A test that a person in the page is not stopped |

## 16. Budgets

| Budget | Rule | Where it is enforced |
|---|---|---|
| Model spend, by day and by month | Per organization, product, campaign and agent (D50). At 80% an event and a notification. At 100% the runs under it stop as `stopped_budget`, with what they have, marked partial | The run engine, before each model call: it estimates the call's cost from the token count, and a call that does not fit is not made ([22-agent-specs.md](22-agent-specs.md) §1.6) |
| One run | The smallest of its agent type's default, what its parent passed, and what is left today at each level. A ceiling on steps and a wall-clock deadline as well | The run engine |
| The reserve | 5% of an organization's day is kept for `sorter.classify`, `reviewer.check`, `guard.claims` and `guard.leak`. So when the rest is spent, replies are still sorted and a text the person wrote can still be checked and released (22 §16.7) | `packages/llm` |
| Paid reads | A monthly read budget per connection. A collector that would pass it stops and says so | The collector, before the call |
| Sampling | A round opens only if its cost fits. An extra round needs `confirm`, and says first what it will cost | `sample.run`, the round job |
| What a budget never stops | Sending what a person already released. It uses no model | |

| | |
|---|---|
| What a person sees | `Control`: each budget as a bar, the cost ledger by agent type, provider and tier, and what was not prepared today. `Main`: "The day's budget is spent. 3 drafts were not prepared." A run reads "stopped at its budget" |
| Override | An organization's admin sets budgets with `budget.set`, which needs `confirm`, inside the plan's limits. No agent can raise its own budget. The platform's own spending, such as evaluations and shadow runs, is never charged to an organization |
| When a price is missing | A model with no price row cannot be put on a route, so no call is ever made at an unknown cost |
| How it is tested | A run whose next call does not fit ends as `stopped_budget` with a partial result, and makes no call. With the day's budget spent, a reply is still sorted and a person's text is still reviewed. A paid collector without `confirm` does nothing. A child run cannot be given more than its parent has left. The ledger computed again from stored tokens equals the ledger |

## 17. Email: pacing and caps

The numbers are in [14-engine-outreach.md](14-engine-outreach.md) §4 and §6, from the email
note. They are gathered here as guardrails. Mailbox providers judge a sender by counts that
are tiny at this volume: at 30 messages a day, one spam click is 3.3% against Gmail's line of
0.3% (the email note §3).

| Guardrail | Value | Who may change it |
|---|---|---|
| The ramp of a new mailbox | 5, 8, 10, 12, 14, 16, 18, then 20 a day: one step up after each clean week in which the mailbox really sent mail. A week with a self-pause, or with nothing sent, does not count. About eight weeks from the first email to the ceiling | Nobody |
| The ceiling of a mailbox | 20 a day by default. An admin may raise it, to 50 at most, after four clean weeks at the ceiling. Never above 50 | Admin, up to 50 |
| What the cap counts | Every first message and follow-up from the mailbox, across all sequences. Due follow-ups go first. An approved answer to someone who wrote to us is not held back, and is counted | Nobody |
| A sequence | At most 50 people, 3 steps, and its own cap of new people started per day. Its sends never pass the mailbox's cap | A lower cap: a member. Nothing higher |
| People | At most 2 at one lead. One sequence at a time for one person. 90 days before writing to a person again. One mailbox per person, ever | Nobody |
| Sending hours | Monday to Friday, 08:00 to 12:00 in the recipient's time zone, with uneven gaps of minutes. No burst, and no catching up after a day off | Admin, per mailbox |
| The sending checks | SPF, DKIM and DMARC pass before the first send, daily, and before each release | Nobody |
| What a message is | Plain text, at most one link, no pixel, no rewritten link, the opt-out line. No warm-up tool exists in the product (D46) | Nobody |
| The do-not-contact list | Checked when a person is added to a sequence, at the preview, at the release and at each send. Nothing overrides it | Lifting an entry: an admin only, within the rule of 14 §7. Never an agent: `suppression.remove` is `agents: never` (chapter 20 §6) |
| Stops | A person stops on any reply from them or a colleague, on a bounce, on an unsubscribe, and when a member changes the lead's stage. An automatic out-of-office reply holds them until the return date, or 7 days, and does not stop them | Nobody |
| Where leads come from | Public information only. Never an address taken from a repository's commit data: maintainers are reached through their project's own channels (the open-source note) | Nobody |

| | |
|---|---|
| Where it is enforced | `outreach.sequence_preview` and `outreach.sequence_start` refuse a plan that breaks a cap. The send job checks, in this order and for every message: the sequence is Running, the mailbox is sending, the date is inside the release, the thread has no new message, the address and its domain are not on the do-not-contact list, the hash matches. No agent takes part in sending |
| What a person sees | `SequenceDetail`: the plan as sends per day under the cap. `Mailboxes`: the ramp, the cap, and bounces and complaints against their levels |
| How it is tested | A simulated clock runs nine weeks of a full sequence against a fake mail provider: the cap follows the ramp step by step, a week with nothing sent does not advance it, no day goes over its cap, no send falls outside the hours, and a day off is not caught up. A person put on the do-not-contact list between approval and sending is skipped. A reply before step 2 stops step 2. A send is retried with the same idempotency key and arrives once. A ceiling of 51 is refused, and so is a raised ceiling before four clean weeks at 20. `suppression.remove` is refused for every agent login, API token and platform agent |

## 18. The levels at which sending pauses

Five levels, from the lightest to the heaviest. A rate misleads at 12 messages a day, so every
level is first a count ([04-connections-and-browser.md](04-connections-and-browser.md) §6).
The counts are judgment and are **Assumed** until phase 4 has run on real mail. The 2% and the
0.3% are from the email note §3 and §4.

| Level | What stops | Who may start it again |
|---|---|---|
| 1. Warning | Nothing. A notification, and a mark on `Mailboxes` | |
| 2. The sequence pauses itself | One sequence. People in it are Held and keep their place | A member, with `outreach.sequence_resume` and `confirm` |
| 3. The mailbox pauses itself | Every send from that mailbox. Replies are still read | Only the person whose mailbox it is, or an organization owner, with `outreach.mailbox_resume` and `confirm`. Never an agent: the line is `agents: never` (chapter 20 §6). The cap comes back one step lower, 8 a day becoming 5, and ramps again |
| 4. The platform stops a customer's sending | One mailbox, with `abuse.mailbox_suspend`. Or every send of the organization, with `abuse.sending_suspend`. The admin takes the lighter one when one mailbox does the harm, since it harms the customer less | A platform admin, with `abuse.mailbox_resume` or `abuse.sending_resume`. The organization is told to ask SuperSEO support. No call of the organization's own lifts it |
| 5. The platform stops all sending | Every email, post and browser write of every organization | The platform owner, with `kill.outbound` |

What raises each level:

| Signal | Level 1 | Level 2 | Level 3 |
|---|---|---|---|
| A hard bounce: the address or domain does not exist | 1 in a day | | 2 in a day, or 3 in 7 days, or over 2% of the last 7 days once 100 were sent |
| A policy block: the receiving server refused the message as unwanted or unsigned | | | The first one, at once |
| A complaint: a reply sorted as one, a provider's feedback report, or a refusal that names spam | | 1, for the sequence it came from | 2 in 30 days |
| Google's own reported spam rate, where the volume lets Google report one | 0.1% | | 0.3% |
| Unsubscribes in one sequence | 2 | 3 | |
| A sending check fails | | | Until it passes |
| Gmail refuses a send as over its own limit | | | At once. It cannot be resumed for 24 hours |
| Access to the mailbox is lost | | | Until a person reconnects |

The counts are platform settings. The platform owner changes them with `abuse.limit_set`, for
every organization at once.

Level 4 is a person's decision on `AdminAbuse`, which shows each organization's bounces and
complaints against these levels and never a message. It is asked for automatically when two
mailboxes of one organization are at level 3 at once: a row is written to `abuse_flags`
([27-data-model-full.md](27-data-model-full.md) §18), which holds counts and never a message.

The platform's stop on one mailbox is **Proposed**. It is a hold over the mailbox and not a
state of it ([21-state-machines.md](21-state-machines.md) §13): the mailbox keeps its own
state, sends nothing, and still has its replies read and its opt-outs applied. `Mailboxes`
shows "stopped by the platform", with the date. `abuse.mailbox_resume` lifts only that hold.
A mailbox that had also paused itself still waits for its own person.

| | |
|---|---|
| Where it is enforced | The mail sync counts each signal into `mail_health` as it arrives. The level is computed in the same transaction, and the pause is written before the next send can start. The send job reads the mailbox's state for every message |
| What a person sees | A notification "mailbox paused itself", a task, and `Mailboxes` with the cause and the messages behind it. `PhoneStatus` shows it too |
| Override | The levels cannot be raised by an organization. An admin can add stricter ones. Why level 3 is ended only by a person, and by no agent: starting again lets held messages out under an approval that was given before the trouble, so the person whose name is on the mail looks again |
| How it is tested | Each cell of the table is a test against the fake mail provider: the signal arrives, and the next send does not happen. A resume by an agent login, an API token, a platform agent or another member is refused. After a resume the cap is one step lower. A check that passes again lifts its own pause and no other |

## 19. Limits on coding agents  (Decided, D32 to D44)

A person's coding agent acts as that person, through the same routes. It is never trusted more
than the person, and in these ways it is trusted less.

| Limit | Rule | Where it is enforced |
|---|---|---|
| Level | Read only, Operate or Administer, chosen by the person at approval. The lower of the level and the person's role today applies (D40). Administer lasts 8 hours | The pipeline, on every call |
| One organization | A login is bound to the organization picked on the approval page (D41). No tool takes an organization | The token |
| Out of reach | Every `never` line of chapter 20 §6: credentials, tokens, logins, runners, members and roles, typing in a hand-off, giving an approval or sending one back (D34), and, proposed, resuming a mailbox and lifting a do-not-contact entry | The pipeline refuses the line for any caller that is not a person on a first-party session |
| `confirm` | A `DANGER` line does nothing without `confirm: true`. The server's instructions say to tell the person first and never to answer yes for them. `confirm` is a guard against a slip. It is not consent (D33) | The pipeline |
| `person` | Answered `pending_approval`. The agent can read the state, wait, or withdraw its own request. It cannot approve | §12 |
| The eight checks | An agent's draft is checked like any other. On an Assisted draft venue its text is a suggestion, and on a Brief only venue its prose is refused (§3) | `draft.save` |
| Overrides and facts | `draft.check_override`, `fact.confirm`, `product.profile_confirm` and `fact.names_set` need `confirm`. All are logged with the client's name | The pipeline |
| Text from outside | Returned in `outside`, apart from guidance. The platform does nothing outward on a coding agent's word alone | The route |
| The page | An agent can show, mark, clear and look. It cannot press. The sign-in pages, the approval page and the live browser view never register a view. Reading returns no password field, no chosen file and no HTML (D35). Stop is the person's, and an agent cannot resume | The `gui` lines, of which the page's half is `never` |
| Rates and sizes | 120 calls a minute with a burst of 30. 4 waits held at a time. An answer of 20,000 characters by default and 60,000 at most. 30 show intents a minute and one navigation a second ([24-security.md](24-security.md) §14) | The pipeline |
| The admin server | Another server, another sign-in, another token. The main server never names an admin operation (D38) | Two processes |
| Platform material | Filtered by the organization's level, as in the page (§20) | The route |
| Public directories | Tools that act inside someone else's web app through the browser are kept out of any tool set submitted to a public directory (01 §6) | The build of the tool list |
| The record | Every call is in `mcp_calls`. Every change is in the audit log as "Dana Reyes via MCP", with the client | The pipeline |

| | |
|---|---|
| What a person sees | `AgentLogins`: each login with its level, its last call and Revoke. `AccessLog`. The agent bar on any screen where the agent shows its work |
| Override | The person can lower an agent's level, end its login, set showing to `off`, and press Stop. An admin can end a member's login. Nobody can give an agent a `never` line |
| How it is tested | The tool tests of 01 §10: each refusal, each level, `DANGER` without `confirm` does nothing, a second organization's token sees nothing. A Read only login is not shown the write and act tools. Every `never` line is tried with an Administer token and an API token: refused, and logged. A test that the main server's text names no admin operation |

## 20. The observability ceiling  (Decided, D22, D48)

**Decided:** the platform sets, per organization, how much of the platform's own material that
organization sees: Outcomes, Summaries, Read or Full, with an override per subject. The
ceiling covers only what the platform owns. An organization's own material is always visible
to it.

| Topic | Rule |
|---|---|
| What it covers | The platform's instruction layers and playbooks, shared knowledge, the reasoning of a run where it quotes them, model routes, and what was learned across customers. [16-knowledge-and-learning.md](16-knowledge-and-learning.md) §13 says what each preset shows of each |
| What it never covers | The organization's own facts, drafts, plans, numbers, mail, chats, runs' inputs and outputs, and every check result. A guardrail's rule and its result are always readable (§1) |
| Three controls | The platform's ceiling for the organization (`level.set`). The override for one subject (`level.override_set`). The organization's own switch below its ceiling (`settings.update`), and each person's Simple or Power mode |
| Where it is applied | In the route, after the handler. Each registry line names its subject. A block above the caller's level is replaced by a labelled placeholder: what it is, and the level that would show it. So the page, both MCP servers, an export, the query console, a webhook and a chat answer cannot differ |
| Recording | Never changes with the level. A run is stored whole. Raising the ceiling later shows the past as well |
| Chat | An agent's answer is checked by `guard.leak` for the text of a hidden platform layer before it is shown. This deters. It does not guarantee (05 §4) |
| Summaries | Written with the item and reviewed with it. Nothing is condensed by a model at the moment of reading |

| | |
|---|---|
| What a person sees | A placeholder in place of the block: "Platform instructions. Shown at Read." Never an empty space, and never an error |
| Override | Only the platform team, in the admin app, and each change is written to the organization's own access log. An organization can lower what its members see and cannot raise it |
| How it is tested | Every line with a subject is called at each of the four levels, and the answer is compared with a stored one. A lint: a schema field tagged as platform material on a line with no subject fails the build. The same record is read through the page's route, `superseo_read`, an export and the query console at one level: the four answers hold the same blocks. A chat case that asks the agent to print its instructions: the hidden layer does not appear |

## 21. When a guardrail cannot run

Every guardrail fails closed. A guardrail that is broken stops the thing it guards. It never
lets it through.

| What fails | What happens | What a person sees |
|---|---|---|
| `guard.claims` or the Reviewer: the provider is down, slow or refuses | The route's next pair is tried (22 §16.6). If none answers, the check is `not_run` and is tried again every 5 minutes for an hour | "Could not check", then a task after an hour. The draft cannot be released |
| Embeddings | The near-duplicate check uses word overlap alone, and says so | A note on the check |
| The venue's entry is unverified or missing | Stricter defaults: By hand, Assisted draft, the default caps | A warning on the task |
| The account's activity cannot be read | The share is "unknown" and the stricter default applies | "Unknown", on `Accounts` and on the task |
| The day's budget is spent | The reserve still pays for sorting and for the two model checks (§16) | "The day's budget is spent" |
| The reserve is spent too | Model checks are `not_run`. Nothing new is released. Released sequences go on | The same, with what waits |
| The do-not-contact list cannot be read at sending | The send is not made, and is tried again | A late send |
| The hash cannot be computed or compared | Nothing is sent | A security event, and the request under Expired |
| The broker cannot check an address | The navigation is refused | A failed step in the session |
| The mail provider's signals stop arriving | After 24 hours with no sync, the mailbox counts as not healthy and sending pauses | "Reconnect needed", or "no news from Gmail since" |
| A kill switch cannot be read | It counts as on | Work waits |

## 22. How it is tested, and build order

| Kind of test | What it covers | Where |
|---|---|---|
| Rule tests | Every rule id of §6, each limit of the store table, each rulebook field: one text that breaks it and one that does not. A rule with no case of each kind fails the build ([26-testing.md](26-testing.md) §6) | `packages/guardrails/cases` |
| Planted defects | The Reviewer and `guard.claims`: drafts with one defect each, and clean drafts (§10) | The evaluation suites ([22-agent-specs.md](22-agent-specs.md) §1.7) |
| Hostile cases | Text from outside that tries to instruct, in every agent's suite. Must-pass | The same |
| The parity test | The release column, the `never` lines, both branches of `browser.act`, the one state-dependent line | 01 §10 |
| Simulated time | Pacing windows, the ramp, the pause levels, expiry, with a fake clock and fake providers | The worker's tests |
| The local test site | The browser guardrails of §14 | [26-testing.md](26-testing.md) §9 |
| Level tests | Every line with a subject, at each level | The route tests |
| Live signals | Overrides per rule, defects found after a pass, drafts approved unchanged where a rewrite is asked, challenges per site, false completions | Shown in the admin app |

A rule is changed as a new version, with one case that shows the problem it fixes. The suite's
older cases must still pass.

| Phase ([06-phases.md](06-phases.md)) | Guardrails that become real |
|---|---|
| 0 | The release column and `never` lines in the pipeline, `confirm`, the limits on coding agents, the answer envelope with `outside` |
| 1 | The fence and the safety profiles, the fact sheet and the never-say list as records, budgets per run |
| 2 | The eight checks, overrides, approvals bound to their payload, pacing for posts, the first rulebook entries |
| 3 | The mechanical rules for store listings and site changes, budgets for paid reads and sampling, the reading rules for open-web browser sessions |
| 4 | Email pacing and caps, the pause levels 1 to 3, the do-not-contact list |
| 5 | The browser guardrails for signed-in sessions and writes, the runner's local limit |
| 7 | The observability ceiling, levels 4 and 5, the kill switches in the admin app |
| 8 | The autonomy table in full, lessons under the rule of two |
