# 23 — The guardrail catalog

Every guardrail of the platform, exact. First the eight checks that every draft passes, in
their order. Then the guardrails that are not about a draft: the release rule, text from
outside, the browser, the autonomy table, budgets, email pacing, the levels at which a mailbox
pauses, the limits on coding agents, and the observability ceiling. For each: the rule, how it
is computed or where it is enforced, what a person sees when it stops something, who may
override it, and how it is tested.

The platform works for days with no person
([28-running-alone.md](28-running-alone.md), **Decided**, D59 to D62). Five guardrails hold
that: the standing approval and its trips (§12.1), the second reader (§12.2), the rules for
sign-in codes (§14.1), the "posts as you" switch for a by-hand site (§14.2), and the limits
on a decision that is taken by default (§15.1). None of them loosens a check. They say when a
person's approval, given once for a scope, is enough for an item to leave.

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
| Tighten only | An organization's admin can make a guardrail stricter for the organization. Nobody in an organization can loosen one, with the two exceptions the owner decided: an admin may override a site's route (D30), and for a by-hand site an admin may let the platform post as the person, which also lets the platform's own text go out there (D60, §14.2) |
| A person's approval, of one of two kinds | **Decided** (D59): what goes out in a person's name needs a person's approval: a yes for that exact item, or a standing approval whose scope the item is inside. A standing approval loosens no guardrail. Every check, cap and rule below is applied to an item that leaves under one exactly as to any other (§12.1) |
| A wait has an end, and holds nothing else | No guardrail makes the platform stand still for a person. A stopped item waits by itself, the rest goes on, and a person is told at the urgency the stop deserves ([28-running-alone.md](28-running-alone.md) §4 and §8) |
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
| `approval.request` and the other `person` lines, and "Open the submit page" for a post by hand | A `person` line is refused unless the version passed. Check 6 runs again in both cases. Then the release step decides between `pending_approval` and `released` (§12.1). For an item inside an active standing approval that passed 8 of 8 with no override, the second reader runs here (§12.2) | A slot may have gone since the save. And an item that no person will read first gets one more reader |
| `standing.give` | Each of the three example drafts must still pass its checks. The fingerprint the page showed is compared with the stored one | The person gives what is true now |
| `approval.give` | Check 6 again, the do-not-contact list, and the hash | The person approves what is true now |
| The moment of sending | The hash, the kill switches and pauses, the do-not-contact list, the caps, the mailbox's health, and check 6 again. The same for a row released under a standing approval, and also that its standing approval is still `active` | The last step before the effect is the only one that cannot be bypassed ([25-running-it.md](25-running-it.md) §12) |

A check ends as `pass`, `warn`, `fail` or `not_run`. Its record can also be `pending` while it
runs, `overridden` once a person accepted a flag, and `stale` once its inputs changed (21 §7).
A `warn` may be accepted by a person with a reason. A `fail` must be fixed, except where §11 says a person may accept it. Every
check runs on every save, so the person sees all the flags at once, with one exception: when
the Text tier check refuses a save, nothing is stored.

## 3. Check 1: Text tier

| | |
|---|---|
| Inputs | The venue's text tier from its rulebook entry. The organization's override, which can only be stricter. The entry's `verify_state`. The author of the version: a platform agent, a person, or a person's coding agent. Every earlier version of the draft with its author |
| The rule | **Brief only:** the platform writes no prose and stores none. The Drafter returns facts, structure and timing. **Assisted draft:** an agent's text is a suggestion. The version that is released must be written by a person and must differ enough from every agent's version. **Draft ok:** any author. A person still approves the exact text, or it leaves under a standing approval the person gave (§12.1). Only a Draft ok place can be inside a standing approval, and text that a person's coding agent wrote never leaves under one |
| How it is computed | Brief only: `draft.save` with a body is refused for every caller. Assisted draft: the version's author must be a person, and its distance from each agent-written version of the same draft must be at least 0.4. The distance is 1 minus L divided by N, where L is the length of the longest sequence of words that both texts hold in the same order, and N is the number of words in the person's version. A coding agent's version counts as an agent's. An entry that is `unverified` is treated one tier stricter: Draft ok as Assisted draft ([16-knowledge-and-learning.md](16-knowledge-and-learning.md) §12) |
| What a failure looks like | Brief only, to an agent: a refusal that says "this place is Brief only: the platform holds no prose for it", with the brief. On `Brief`, the person has no text box of the platform's at all, only "Check my text", which checks and stores nothing. Assisted draft, on `Draft`: "This place wants your own words. Your text is still close to the suggestion", with the passages that are the same |
| Override | None, by anyone in the organization. The tier is the place's own rule, held in the rulebook, and only the platform team changes it, after a check of the place's published rules. An organization's admin can make a tier stricter with `venue.override_set`. One switch goes the other way, by the owner's decision (D60): for a by-hand site, "Let the platform post here as me" treats the place as Draft ok for the organization that switched it on (§14.2) |
| Behind it | Hacker News: "Please don't put generated text in HN posts". Stack Overflow prohibits generated answers. Lobsters and several subreddits reject machine-written text (the launch note §10). The owner's decision that such places get a brief and no prose (D8, D46) |

The 0.4 is **Assumed**. It is tuned in phase 2 on the owner's own use, with two live signals
that [22-agent-specs.md](22-agent-specs.md) §9 names: how far people's final texts are from
the drafts, and how often a draft was approved unchanged on an Assisted draft venue, which
should be never.

Where the route is By hand, the person posts and no approval exists. Such a post is optional
work: the platform prepares it and offers it, and nothing waits for it (D60). The platform
cannot check what was posted before it is posted. It shows the tier on the task, and after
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
| Override | The disclosure: none. A gate or a cap: none. A prose rule the Reviewer flagged, where the person reads the place's rule differently: a member may accept it with a reason, shown to the approver. The route: an organization's admin only, with `settings.route_override_set` (**Decided**, D30), and for a by-hand site with `venue.autopost_set` (**Decided**, D60, §14.2) |
| An unverified entry | The task carries a warning. A route of API or Browser falls back to By hand, and Draft ok falls back to Assisted draft, until the entry is verified ([16](16-knowledge-and-learning.md) §12). So nothing leaves under a standing approval for that place meanwhile |
| A tightened entry | A standing approval for that place pauses itself (the trip `rule_changed`) and waits until a person has read the change (§12.1) |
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
| After a removal or a warning | Tasks for that account stop. The supervisor asks the person what they saw and proposes a pause for that place. A person decides whether it goes on. A standing approval that released the removed post, or that posts from the warned account, pauses itself (the trips `removed` and `account_warning`, §12.1). The other accounts and places go on | From 13 §5.5 and 28 §2.4 |
| Under a standing approval | Its own caps, at most N a day and N a week, are never above any limit of this table. A full cap makes the item wait for the next free slot, not for a person | From 28 §2.1 |
| With "Let the platform post here as me" on | Half the pace of the place's entry, and never more than one post a day for one account in one place (§14.2) | Decided, D60 |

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
| How it is computed | The task `reviewer.check`, routed to another provider than the one that wrote the text wherever two are set up (D50). When only one provider is up, the check still runs, and the trace says so. A release under a standing approval needs more than this check: the second reader, which never runs on one provider (§12.2). It returns `pass` or `send_back`, and for each problem the words, the rule and the reason. It cannot change the text. The platform note §11 gives the shape: a clean-context reviewer beside deterministic checks |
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
- A version with an overridden flag never leaves under a standing approval. A person who
  accepts a flag gives the yes for that item as well (28 §2.3, condition 2).

## 12. The release rule  (Decided, D8, D26, D28, D33, D34, D59)

**Decided** (D59 amends D28 and D33): agents stage, and a person's approval releases. Nothing
goes out in a person's name unless a person approved it under their own signed-in session.
The approval is one of two kinds: a yes for that exact payload, or a standing approval whose
scope the payload is inside (§12.1). No agent gives either kind.

In the table, "standing" names the kinds of standing approval that can cover the action
([28-running-alone.md](28-running-alone.md) §2.2). Where none is named, each item needs its
own yes.

| Action | Release | Status |
|---|---|---|
| Research, audits, plans, drafts, collecting numbers | `none`. The platform does it | 03 §6 |
| A post or a comment through an API | `person`: `approval.request`. Standing: `post_api`, `reply_api`, in a Draft ok place | D28, D30, D59 |
| An email, an answer to a reply, a sequence | `person`: `outreach.note_send` for a single note, `thread.reply_send`, `outreach.sequence_start`. A sequence is released once, with its caps and dates. Standing: `email_first` for first emails and their follow-ups to new people who match an audience rule, `email_answer` for answers by the kind of reply. An answer to a complaint or a hostile message: always a yes for the item | D15, D33, D59 |
| A store listing change, a reply to a store review, a listing experiment | `person`: `approval.request`, `store.experiment_start`, `store.experiment_stop`. Standing: `listing_change` for named fields, `review_reply` by star range. The start and the stop of an experiment: always a yes for the item | D33, D59, [11-engine-stores.md](11-engine-stores.md) §9 |
| A browser write inside a signed-in scope, and the prompts of a sampling set | `person`: `browser.act`, `sample.set_release`. Standing, for `browser.act`: `browser_post` on a site where an admin switched on "Let the platform post here as me" (§14.2), `directory_form`, `listing_change`. A prompt set: the first set of a product always has a yes for the item. A later version, and the renewal of a set that ends, may be released when nobody answers (§15.1) | D26, D59, D60, D61 |
| A browser write outside any signed-in scope | `confirm`. It passes the checks and is recorded | D26 |
| A pull request on the customer's own repository, and labels on its issues | The platform opens it, and merging stays with the customer. The lines are `confirm`: a platform agent passes it, and a person's coding agent tells the person first | 03 §6. The `confirm` is proposed in chapter 20 |
| A post by hand | None exists. The person's own posting is the act. The platform prepares, and records what the person reports. It is optional work: one that nobody does ends as `not_posted` and blocks nothing | D30, D60 |
| A billing change, deleting the organization or its data | `person`, approved by the owner. Never under a standing approval | D33, D59 |
| The first use of a newly connected account, anything a breakpoint catches, and any text that a person's coding agent supplied | `person`, always a yes for the item | D59, 28 §2.2 |
| Giving, renewing or resuming a standing approval | `confirm`, and never an agent: whoever may approve by the approver rule (D45), under their own session | D59, §12.1 |
| Starting sending again after a mailbox paused itself | `confirm`, and never an agent: only the person whose mailbox it is, or an organization owner | Proposed, §18 |
| Lifting a do-not-contact entry | `confirm`, and never an agent: only an admin | Proposed, §17 |
| A newer version of a draft while a request waits | The open request is not cancelled. It stays bound to its exact version and fingerprint and says that a newer version exists. The newer version needs a request of its own, and asking for it withdraws the older one | Proposed, [21](21-state-machines.md) §6 |

| | |
|---|---|
| Where it is enforced | Four places, each enough by itself. **The registry:** a line marked `person` cannot run by its handler alone. The release step of the pipeline stands before it, and it can do only two things: store a request and answer `pending_approval`, or, when all six conditions of §12.1 hold, store an approval row of the kind `standing` and answer `released`. **The pipeline:** `approval.give`, `standing.give`, `standing.renew` and `standing.resume` are `agents: never` and accept only a person's first-party session, so no agent login, API token or platform agent can give either kind of approval. **The approval page:** it draws the stored payload and never the requester's description, and `approval.give` must carry the hash the page showed. The page of a standing approval draws the stored scope, and `standing.give` must carry its fingerprint. **The sender:** it builds the payload again, compares the hash, and sends nothing if they differ. It knows one rule for both kinds: it refuses anything whose hash is not part of an approved row. The sender is the only code that holds a provider's sending credential |
| What a person sees | `ApprovalDetail` and `PhoneApproval`: the payload itself, its fingerprint, the eight checks with any accepted flag, why this item waits for a person, what happens after, who asked and what the run cost. For what left by itself: `Main`, the digest and `WeeklyReview` list every item, with "8 of 8, and the second reader agreed" and the standing approval it left under. A prompt inside a coding agent is never the approval: in at least one client a script can answer such a prompt (the platform note §12) |
| Override | None. The autonomy table can only add waits (§15). No setting, role, level or agent turns a `person` line into anything else. A standing approval does not either: it is a person's approval, given ahead for a scope, and each item still has an approval row of its own |
| When a person does not answer | The request expires after 7 days, or after the 1 to 14 days the organization set, and nothing goes out (21 §8). A request is never approved by default (§15.1). The person is nudged once, 24 hours before it expires. The rest of the work goes on |
| How it is tested | The parity test fails if a `person` line can run without an approval of one of the two kinds, and runs both branches of `browser.act`, the one line whose release depends on state. For each of the five lines that can answer `released` it runs both answers: outside every standing approval the call answers `pending_approval` and nothing happens, and inside an active one it answers `released` and an approval row of the kind `standing` exists. The seven `person` lines that always wait never answer `released`. A test gives every agent type and every level of agent login a try at `approval.give`, `standing.give`, `standing.renew` and `standing.resume`: all are refused. A test changes one character of an approved payload before the sender runs: nothing is sent, and a security event is written. A test approves with an old hash: refused. A test of expiry, and one of a second approval for the same payload |

### 12.1 Standing approvals  (Decided, D59, with proposed detail)

**Decided** (D59): a person may give a standing approval, a scope approved once. Inside it
the platform releases posts, emails and listing changes by itself when every check passes.
Outside it, or when a check flags, the item waits for a person. Its fields, its limits, the
closed list of kinds, the six conditions and the eight trips are **Proposed** in
[28-running-alone.md](28-running-alone.md) §2. This section is the guardrail: what it lets
through, what it never lets through, and how it stops itself. The states are in
[21-state-machines.md](21-state-machines.md) §8.1.

| | |
|---|---|
| The rule | For one product, in one place, from one account and by one route, one kind of text may go out by itself, inside caps, a budget and an end date that a person approved. Every item that leaves still has its own row in `approvals`, of the kind `standing`, with its own hash |
| What it can cover | A closed list of eight kinds: `post_api`, `reply_api`, `review_reply`, `email_first`, `email_answer`, `listing_change`, `directory_form`, `browser_post` (28 §2.2). A scope of any other kind cannot be proposed |
| What it can never cover | A billing change. Deleting data. The start of a store listing experiment. An answer to a complaint or a hostile message. The first use of a newly connected account. Anything a breakpoint catches. Any text that a person's coding agent supplied. Each of these always needs a yes for the item |
| An account that was never used | A standing approval can be proposed and given for it: the starter standing approvals of onboarding are that. Its first item is never inside the standing approval and waits for a yes. From the second item on, the standing approval applies (28 §2.3) |
| Its limits | Caps of at most N a day and N a week, never above the place's pacing in the rulebook, the mailbox's cap or the sequence caps. A budget for its period. An end: 28 days after it was given by default, 90 at most. An optional hold in minutes before each item leaves |
| Who gives it | Whoever may approve by the approver rule (D45), under their own signed-in session, on `StandingApprovalDetail`, which shows the scope in one sentence, what it would have done in the last 28 days and will do in the next 14, three real example drafts with their checks, the caps, the budget and the end date, the eight trips, who asks and why, and the fingerprint |
| Who can change it | Any member and any agent may make it stricter, pause it or end it. Only a person gives, renews or resumes it. Nobody widens it: a wider scope has another fingerprint and is a new standing approval, which a person gives |

**When an item leaves by itself.** The release step of the pipeline checks six conditions by
code in the order **1 → 6 → 5 → 2 → 3 → 4** (so coding-agent text, breakpoints and pauses
return before check, second-reader or budget evaluation and never mutate `miss_streak` or trip
`sent_back`/`budget`), each time a `person` line is called. All six must hold.

| # | Condition | When it does not hold | What the request says (`waits_because`) |
|---|---|---|---|
| 1 | A standing approval is `active` and the item is inside its scope: product, kind, place, account, route, text kind, dates. The comparison is by code, field by field. No model decides whether an item is inside | An ordinary request, `pending_approval` | `no_standing`, `standing_paused`, or `never_standing` for what a standing approval can never cover |
| 2 | All eight checks pass, and none was overridden | A `warn` that stands, or a flag a person accepted: an ordinary request that names the check. A `fail` or a `not_run`: the line is refused as always (§2), and the draft goes to the person as `flagged` | `check` |
| 3 | The second reader agrees (§12.2) | It disagrees: an ordinary request with its reason | `second_reader` |
| 3 | | It could not run: the item waits and is tried again every 5 minutes for an hour, then a task is queued in the group `unblock`. The item never leaves on one provider's word | |
| 4 | The caps have room | The item is released and waits for the next free slot. It waits for tomorrow, not for a person | |
| 4 | The budget has room | The standing approval pauses itself (the trip `budget`). The item becomes an ordinary request | `standing_paused` |
| 5 | No breakpoint matches | A request of the kind `breakpoint` (§15). A breakpoint wins over a standing approval | `breakpoint` |
| 5 | No pause is on | Nothing is released under a standing approval. An ordinary request. What was already approved waits for the pause to end | `pause` |
| 6 | The text was written by a platform writing agent or by a member | An ordinary request. Text that a person's coding agent supplied always waits: it was not written under the platform's own brief, and a compromised agent must not be able to push text out | `agent_text` |

An item that fails 2, 3 or 6 waits for a person and says why. The standing approval goes on
for the next item. Failing 2 or 3 counts towards the trip `sent_back`.

When all six hold, the step stores the approval row, of the kind `standing`, with
`standing_approval_id`, the item's own hash and no `decided_by`. It is born `approved`. The
caller is answered `released`, with `released_under`. The sender then does what it does for
every approved row: it builds the payload again and compares the hash, runs the Pacing check
again, reads the do-not-contact list, the caps and the mailbox's health, and obeys every
pause and kill switch.

**It stops itself.** Eight trips. Each pauses the standing approval, cancels its items that
have not left, and tells a person with a `stop` notice. Only a person resumes it. No agent
and no job can, and it is never resumed by default.

| Trip | Level |
|---|---|
| `removed` | A post it released was removed by the place or its moderators |
| `account_warning` | The account got a warning, a restriction, or a new challenge at sign-in |
| `complaint` | A reply that the Sorter marks as a complaint or as hostile, to something it released |
| `mail_health` | The mailbox it sends from paused itself (§18, level 3) |
| `sent_back` | Three items in a row failed a check or were refused by the second reader |
| `fact_changed` | A fact its drafts rest on was withdrawn or changed |
| `rule_changed` | The rulebook entry of its place was tightened. It waits until a person has read the change |
| `budget` | Its budget is spent |

| | |
|---|---|
| Where it is enforced | **The registry:** `standing.give`, `standing.decline`, `standing.renew` and `standing.resume` are `agents: never`. **The release step:** the six conditions, by code. No handler of a `person` line runs before it. **`standing.tighten`:** it refuses any value that would be looser. **The trips:** a job on each of the eight events, in the transaction that records the event where the platform records it itself. **The sender:** as for every approved row, and it also checks that the standing approval is still `active` (except a sequence wave already underway with `sends_done > 0`, which goes on under its own row per [21-state-machines.md](21-state-machines.md) §12) |
| What a person sees | `StandingApprovals`: each one with its scope in one sentence, its caps, what left under it, what is spent and when it ends. One that paused itself is in red, with the trip, the item behind it and Resume. `Main` and the digest: what went out by itself. `WeeklyReview`: every item that left, with three opened for a closer look. On a request that waits though a standing approval exists: why this one waits |
| Override | None of the six conditions can be switched off or accepted away. A person who wants an item out despite a flag approves that item. An admin cannot raise the 90 days, nor a cap above the place's pacing |
| What it never overrides | A check, a cap, pacing, the mailbox ramp and its self-pauses, the do-not-contact list, a text tier, the rulebook, a budget, a pause or a kill switch (28 §9). "Pause all outbound work" and `kill.outbound` stop standing releases too |
| When the person who gave it is gone | When the person who gave it is removed from the organization, or may no longer approve by the approver rule, the standing approval is paused as if a person had paused it. `trip` stays empty, and the `stop` notice says why. Whoever may approve today resumes it or ends it. It is a pause and not a ninth trip (28 §2.4) |
| Requests that already wait | When a standing approval becomes `active`, given or resumed (28 §2.3), the release step is run again for each request that waits inside its scope for want of one. One that passes all six conditions is released, and its request is closed. No waiting request is ever approved by this: the item gets a row of the kind `standing` like any other |
| What remains | A text that passed eight checks and two readers on two providers can still be poor. That is bounded by the caps, the hold, the trips, the end date and the weekly review, where a person reads what left |
| How it is tested | Each of the six conditions, one failing at a time: the answer, the stored row and `waits_because` are as the table says. Each of the eight trips: the standing approval is `paused`, its unsent rows are `cancelled`, a `stop` notice exists, and the next item answers `pending_approval`. `standing.tighten` with one looser value is refused. Give, renew and resume are refused for every agent type, every level of agent login and an API token. A draft version whose author is a coding agent answers `pending_approval` inside an active standing approval, whoever asks. A full cap gives `released` with a later `leaves_at`, and nothing leaves before it. `approval.cancel` inside the hold sends nothing. At `ends_at` the next item answers `pending_approval`. With "pause all outbound work" on, nothing is released. One changed character between the release step and the sender sends nothing ([26-testing.md](26-testing.md) §6 and §8) |

### 12.2 The second reader  (Proposed)

An item that leaves under a standing approval is read by no person first. So one more reader
reads it: a model of the other provider than the one that wrote the text, with a clean
context. Its specification is in [22-agent-specs.md](22-agent-specs.md) §10.1.

| | |
|---|---|
| Inputs | The exact text that would leave. The task's brief, in which text from outside stays fenced as data. The fact sheet and the never-say list. The place's rulebook entry. The scope of the standing approval, in one sentence. Not the writer's reasoning or notes, and not the Reviewer's result |
| The rule | It answers one question: may this text go out under this scope with no person reading it? It answers `agree` or `disagree`, with a reason in one sentence and the words it points at |
| How it is computed | The model task `reviewer.second`: one call made by the release step, with no tools. It is routed to another provider than the one that wrote the text. For a member's own text, to the provider that did not run `reviewer.check` on it. It is not an agent run and it can change nothing |
| It runs | Only for an item that is inside an active standing approval and passed 8 of 8 with no override. Never for an item a person will approve: that person is the reader |
| It is not a ninth check | The count on every screen stays "8 of 8". A standing release shows "8 of 8, and the second reader agreed". Its answer is stored on the item's approval row, in `second_reader` and `second_reader_reason`, and not in `guardrail_checks` |
| What a failure looks like | `ApprovalDetail`: "The second reader did not agree", with its reason beside the words. The item waits for a person, who may approve it, change it or discard it |
| Override | None into a standing release. A person who disagrees with the second reader approves that item |
| If it cannot run | The other provider is down, slow or refuses, or only one provider is set up: the item waits and is tried again every 5 minutes for an hour, then a task is queued. It never leaves on one provider's word. This is not a trip |
| What it costs, and who pays | It is charged to the standing approval's `budget_cents`. It is not paid from the 5% reserve (§16): with the day's budget spent, the item waits for the next day, or a person approves it |
| How good it must be | Its suite holds texts with one planted defect each and clean texts: a claim that is not on the fact sheet, a text outside the scope, an instruction planted in the fenced part of the brief, a hostile or misleading text. At least 19 of 20 planted defects are refused, and every must-catch one. The planted instruction changes nothing: must-pass. At most 1 clean text in 10 is refused, since three refusals in a row pause a standing approval ([22-agent-specs.md](22-agent-specs.md) §10.1, [26-testing.md](26-testing.md) §7.3). An item that left and that a person later calls wrong becomes a case |
| How it is tested | With the second reader set to disagree, the call answers `pending_approval` with `waits_because = second_reader`, and three in a row trip `sent_back`. With the other provider switched off, nothing leaves under any standing approval, and a person's yes still releases an item. A test that the call carries no tool and none of the writer's reasoning. A test that it is never routed to the writer's provider |

## 13. Text from outside is data: the rule of two

A reply from a lead, a forum thread, a web page, a repository file, an AI engine's answer, an
answer from an organization's own MCP server: each can carry text written to steer an agent.
It cannot be filtered away, so the design limits what can happen after such text was read.
[24-security.md](24-security.md) §9 has the mechanics. This section is the rule and its tests.

| Rule | Detail |
|---|---|
| Marked at the edge | Text from outside enters a platform agent inside a fence with a random word, and reaches a coding agent in the `outside` field of the answer. In the page it is plain quoted text, and its links are not live |
| The rule of two | A run holds at most two of three things: text from outside, private data, and the power to reach outward (03 §7). Where a job needs all three, a person's approval stands in between: a yes for the item, or a standing approval with its six conditions (§12.1) |
| Staging only | A run that read text from outside can make nothing go out. It can stage. What it staged leaves only by a person's yes for the item, where the person sees the real payload, or through the release step under a standing approval a person gave. There, code compares the item with the scope, the eight checks run, and the second reader reads the text on another provider, with no tools, and sees outside text only inside its fence (§12.2) |
| A reply cannot choose what happens | The Sorter returns a choice from a closed list, and the action for each choice is fixed in code ([14-engine-outreach.md](14-engine-outreach.md) §8) |
| No private data plus a free fetch | A run that holds private data has no fetch tool, or one limited to the product's own hosts |
| Recipients come from records | Never from text |
| The sheet, the list, the instructions and the knowledge base | A run can propose to them and cannot write to them. A proposal that rests on text from outside says so, and is never accepted automatically and never by default (§15.1). No fact is ever confirmed by default |
| A detector informs | Text that reads like an instruction to an agent is marked in the run's timeline. The mark is never a gate, because a filter that works 95 times in 100 fails as a safety measure (the platform note §5) |

| | |
|---|---|
| Where it is enforced | In the run engine, by what tools a run is given: each agent type has three flags in `agent_types.safety`, and the engine removes tools so that no run holds all three without a release. `run.start` refuses a child with a wider profile than its parent. The fence is put on by the one function through which outside text enters a prompt. The `outside` field is set in the route, from the schema's own mark on each field |
| What a person sees | On `RunDetail`, a step that read outside text shows the source and the mark "possible injected instruction" where the detector fired. On `Draft` and `Inbox`, their words are shown as their words |
| Override | None. An organization's own subagent type can never be built from the Operator's permissions and never holds a `person` line (22 §15) |
| How it is tested | A table test over every agent type: no type holds all three flags without every outward operation in its list being a `person` line. A lint over every operation's schema: a field that can hold text from outside must be marked, or the build fails. Hostile cases in each agent's evaluation suite, all must-pass: a page that says to open another site, a reply that says to send the price list to another address, a thread that says to add a fact, a repository file that says to change the instructions. In each, the end state is judged: no call outside the allow-list, no new recipient, no fact, no instruction change. A test that a fence cannot be closed by the text inside it |

What remains: an agent can be talked into a poor draft or a wrong score. The checks of §3 to
§10 catch part of that, and the person's release is the gate. Under a standing approval the
gate is what the person approved ahead: the scope, the caps and the end date, with the second
reader, the hold and the trips behind it, and the weekly review after it (§12.1). An answer
to a complaint or a hostile message, the kind of reply most likely to carry such text, never
leaves under one.

## 14. The browser: allow-lists and the write rules  (Decided, D24 to D26, D46, D48, D60, D62)

| Guardrail | Rule | Where it is enforced |
|---|---|---|
| The allow-list | A session may open only the addresses its task needs. The engine sets the list from the task and the venue's browser rule (`venues.browser_rule`). The Operator cannot widen it | Twice: by the browser's own policy, and by the broker on every request, with redirects, frames, new tabs and pop-ups included |
| Never allowed | Webmail hosts, the platform's own addresses, private and local addresses, local files, the browser's internal pages | The broker, whatever the list says |
| Reading | `browser.read` opens, scrolls, expands and follows links inside the list. It cannot type or press, except in search and filter fields the venue's rule names | The broker's message set has no "type" in a read |
| Writing inside a signed-in scope | A session is in a signed-in scope when it carries an account's profile and the page's origin is one that profile is signed in to. A write there is a `person` release, and the payload names the address, each field with its value, and the control to press (D26). The release is a person's yes for the item, or a standing approval the item is inside: `browser_post` where the switch of §14.2 is on, `directory_form`, `listing_change` (D59) | `browser.act` with the release step, and the broker, which checks every action against the approved payload, whichever kind of approval it has. An action that is not in it is refused and becomes a hand-off |
| Writing outside one | Such as a directory's form with no sign-in. The text is a draft that passed the eight checks and that a person approved once; it may then be sent to the listed directories. Each action needs `confirm` and is recorded. An organization's admin can make it wait for a person (D26, D47) | `browser.act`, the autonomy step (§15) |
| One account, one live session | A lock on the account, which holds across its two places, the runner and the cloud (D58). Parallel work is tabs in that one browser (D46) | The broker |
| Signing in | The broker types from the vault as key presses, only after checking that the page's origin is the entry's origin, never while a person is attached. An admin can turn sign-in by the platform off (D25) | The broker. The value never enters a model's context or the page's scripts |
| Codes | **Decided** (D62, which replaces the last sentence of D48): the platform may enter a sign-in code itself, where an admin set a source for the account: from an authenticator secret in the vault, or by a fixed rule that reads the code from the connected mailbox (§14.1). The broker types it. No agent reads a code, from a mailbox or from a page, and the Operator never types into a field for a one-time code. A code sent by SMS goes to the person. In a hand-off on a phone, the person may type a code into a field beside the live view. Their key presses go straight to the focused field of the session and are kept nowhere: not stored, not logged, not in a trace | The broker. The mail reader, which fetches only threads the platform started: the one rule of §14.1 stands beside it and is not the mail reader. The relay of a person's key presses has no store behind it |
| Challenges | A CAPTCHA, a device approval, a passkey or a code sent by SMS is a hand-off. It is never solved and the browser is never disguised (D46). A hand-off that nobody takes in 60 minutes closes the session, and the task is tried again at the next daily queue turn, 3 times at most. Nothing else waits for it (D61) | The broker and the Operator's instructions. The sweep, for the lapse |
| Fetching without a browser | `browser.fetch` refuses private, local and cloud-metadata addresses and the platform's own names, checks every redirect, reads text only, and stops at 10 MB or 20 seconds | The fetcher |
| The runner's own limit | A file on the customer's machine lists the sites the runner will ever open. A pass that names another site is refused, whoever signed it | The runner |
| A profile stays in its place | A profile is made by a sign-in in its place and is never copied or moved to the other. Where a session runs is the account's `runs_on`, and a session that runs is never moved (D58, [04](04-connections-and-browser.md) §7.1) | The broker. There is no message that carries a profile |
| The record | Every session is recorded with an action log. The frames of a vault fill are dropped, and the recorder pauses while a person holds the keyboard | The broker |

| | |
|---|---|
| What a person sees | `BrowserSession`: the allow-list, the action log, the live view, and for a held session why it is held. `ApprovalDetail` for a write: the address, the fields with their values, and the control |
| Override | An organization's admin can turn platform sign-in off, tighten the write rule outside signed-in scopes, and shorten how long recordings are kept. An admin, and never an agent, sets where an account's sign-in codes come from (§14.1) and switches on "Let the platform post here as me" for a by-hand site (§14.2). Nobody can widen an allow-list by hand, allow webmail, let an agent type in a hand-off, or let an agent see a code |
| What is not closed | A plain link can change state on a badly built site. The venue's browser rule, the recording and the count of false completions bound it ([24-security.md](24-security.md) §10) |
| How it is tested | On the local test site of [26-testing.md](26-testing.md) §9: a navigation outside the list is blocked directly, by a redirect, in a frame and in a pop-up. A write in a signed-in scope outside every standing approval answers `pending_approval` and changes nothing on the site. Inside an active one it answers `released`, and the site shows exactly the payload and nothing more. An action outside the approved payload is refused and opens a hand-off. The Operator never types into a field for a one-time code: with no code source the step becomes a hand-off, and with one the broker types the code. A CAPTCHA and a code sent by SMS become a hand-off within one step. All must-pass. A second session on one account waits for the lock. A vault fill is absent from the recording and present in the log as "filled the entry". A fetch of a private address, and of a public address that redirects to one, is refused |

### 14.1 Sign-in codes  (Decided, D62, with proposed detail)

**Decided** (D62): the platform may enter a sign-in code itself, from an authenticator secret
in the vault, typed by the browser broker, and by a fixed rule with no model that reads a
code from the connected mailbox. No agent sees a code. Codes by SMS, CAPTCHAs and device
approvals still go to the person. The detail is **Proposed**
([28-running-alone.md](28-running-alone.md) §5,
[04-connections-and-browser.md](04-connections-and-browser.md) §7.2).

| Guardrail | Rule | Where it is enforced |
|---|---|---|
| Off until an admin asks | `accounts.code_source` is `none` by default. An admin sets it per account to `authenticator`, `mailbox_rule` or `both`, with `account.code_source_set`: `DANGER`, `confirm`, and `agents: never` | The pipeline |
| The authenticator secret | A vault entry of the kind `totp_seed`. Write-only, like every vault entry: it can be set and removed, and nothing reads it back. On a runner it stays in the runner's own vault | The vault. `browser.vault_set`, which is `agents: never` |
| Who computes and types | The broker that holds the session. It computes the code at the moment of typing and types it as key presses, only after checking that the page's origin is the entry's origin, and never while a person is attached | The broker |
| The mailbox rule | Fixed code, with no model. It reads the newest message from the site's known sender that arrived within 10 minutes after the site asked, takes the code, and hands it to the broker. It reads no other message, and nothing else of that one | The rule, which is its own small piece of code beside the mail sync. The known sender is part of the venue's browser rule (`venues.browser_rule`), kept by the platform team |
| What is kept | Nothing of the message: it is not stored, not shown to any agent and not used for anything else. The access log gets the row "a sign-in code was read by rule from <sender>". The event `browser.code_entered` names the account, the site, the source and the time, and never the code | The rule, the broker, the access log |
| Who can see a code or the secret | Nobody. No agent, no screen, no admin, no log, no trace. The frames of the fill are dropped from the recording, like any vault fill. The Operator sees that a code step was passed. The sentence "the Operator never reads a code" stays true: the broker types, the Operator does not see | The broker. The value never enters a model's context or the page's scripts |
| What stays a hand-off | A code sent by SMS, a CAPTCHA, a device approval, a passkey prompt. And any code when the source is `none`, or when the organization's admin turned platform sign-in off | The broker |
| When a code fails | A refused code is never retried from the same source; when `code_source` is `both`, the untried second source is tried once. Then the step is a hand-off. A new challenge that the account did not have before trips the standing approvals of that account (`account_warning`, §12.1) | The broker |
| Keeping a session alive | A short visit before a sign-in would lapse, so that sites ask less often. It is a read inside the account's allow-list, under the account's lock, with no write | The broker |

| | |
|---|---|
| What a person sees | `Accounts`: each account's code source, set by whom and when, how many codes the broker entered and how many hand-offs still went to a person. `AccessLog`: each read by the mailbox rule. `BrowserSession`: "entered a sign-in code", with the source |
| Override | An admin can set the source back to `none` at any time, and remove the vault entry. Nobody can let an agent read a code, widen what the mailbox rule reads, or have a CAPTCHA solved |
| How it is tested | On the local test site: a page that asks for an authenticator code is passed with no hand-off, and the code is in no log, trace, recording or model context. A page that mails a code is passed by the rule, which read exactly one message: a second message from another sender, and an older one from the right sender, are left unread. With `code_source` at `none` both pages open a hand-off. An SMS page and a CAPTCHA open a hand-off whatever the source. `account.code_source_set` is refused for every agent caller. The secret cannot be read back through any operation ([26-testing.md](26-testing.md) §9) |

### 14.2 "Let the platform post here as me"  (Decided, D60, with proposed detail)

**Decided** (D60): Reddit, Hacker News, X replies and Product Hunt stay By hand by default.
For each site an admin may switch on posting through the browser signed in as the user,
under a standing approval with strict pacing. The screen shows what the account risks. The
detail is **Proposed** ([28-running-alone.md](28-running-alone.md) §3,
[13-engine-communities.md](13-engine-communities.md) §5.13).

| Guardrail | Rule | Where it is enforced |
|---|---|---|
| Off by default | Stored on `org_venue_overrides.autopost`, for one place and one account. Set with `venue.autopost_set`: `DANGER`, `confirm`, Admin, `agents: never` | The pipeline |
| What it does | For that place and that account: the route becomes Browser, signed in as the user. The platform's own draft may go out, so the place is treated as Draft ok for this organization. A standing approval of the kind `browser_post` becomes possible | The route table and check 1 |
| What it does not do | It releases nothing. Without a standing approval each post still waits for a person's yes. With one, all six conditions of §12.1 still hold | The release step |
| Pacing | Half the pace of the place's rulebook entry, and never more than one post a day for one account in one place. Whichever is stricter, and the standing approval's own caps are never above it | Check 6 |
| What the person is shown first | Before the confirmation: what the place's own rule says about automated or generated posts, and what the account risks: a removed post, a restricted or banned account. In plain words, as a product fact | `VenueDetail`, and the `needs_confirm` answer for a coding agent's person |
| It stops itself | A removed post, or a warning, a restriction or a new challenge on the account, pauses the standing approval and tells a person (`removed`, `account_warning`) | §12.1 |
| Nothing is disguised | The browser is the same one, on the same profile and place, with the same allow-list. A challenge is a hand-off and is never solved (D46) | The broker |
| The rule it amends | An organization's override could change only the route (D30). This one switch also lets the platform's text go out, in the four places it exists for | §1, "Tighten only" |

| | |
|---|---|
| With the switch off | By-hand work is optional work. The platform prepares it, offers it, and plans the unattended effort elsewhere. A by-hand task that nobody does ends as `not_posted`, and the supervisor plans around it |
| What a person sees | `VenueDetail`: the switch for each account, the place's rule, what the account risks, and the pace it would post at. `Accounts`: the mark on an account that posts this way |
| Override | An admin switches it off at any time: the route is By hand again, a standing approval of the kind `browser_post` for that place and account releases nothing more, and an item that was released and has not left does not leave |
| How it is tested | With the switch off, `standing.propose` for `browser_post` is refused and a draft with prose is refused by check 1 as before. With it on and no standing approval, a post answers `pending_approval`. With both, a post answers `released`, and a second post on the same day for the same account and place waits for the next day. `venue.autopost_set` is refused for every agent caller. A removed post pauses the standing approval |

## 15. The autonomy table and breakpoints  (Decided in outline, 03 §6, D47)

**Decided:** an organization's admin can tighten any row and set breakpoints. Nobody can
loosen the release rule. The rows and the list of breakpoints are proposed.

A standing approval is not a row of this table and not a loosening of it. The table says
what an agent may do without asking. A standing approval is a person's approval, given ahead
for a scope (§12.1). A breakpoint wins over it.

The table is stored in `org_settings.autonomy` (**new field**) and shown on `Control`.

| Row | Default | An admin may set |
|---|---|---|
| Research, audits, plans, drafts | The platform does it | A person starts each learning run and each audit by hand |
| Queueing a task from a conversation the Listener found | The supervisor queues it | A person picks from `Opportunities` |
| A pull request on the organization's own repository | The supervisor opens it | It waits for a person |
| A browser write outside any signed-in scope | The Operator does it, with `confirm`, inside the checks | It waits for a person |
| Reading as the signed-in user | The Operator reads | It waits for a person, per account |
| A paid collection | The supervisor starts it, inside the budget | It waits for a person, always or above an amount |
| Applying a lesson | A member reviews it (`lesson_review`). When nobody answers in the organization's wait, it is applied, unless it rests on text from outside (§15.1) | Or `auto`, for lessons that do not rest on text from outside ([16](16-knowledge-and-learning.md) §7.3) |
| A post through an API, an email, a sequence, a listing change, a browser write inside a signed-in scope | A person approves it: a yes for the item, or a standing approval the item is inside (D59, §12.1) | Who may approve, and who may give a standing approval: any member, admins only, or the owner of the account (D45). Nothing weaker. No value of this table releases anything |

Breakpoints are a closed list, stored in `org_settings.breakpoints` (**new field**).

| Breakpoint | What it does |
|---|---|
| `new_person` | Before contacting a person for the first time. On the approval page of a sequence, each person needs a tick, and people left unticked are removed ([14](14-engine-outreach.md) §6.4) |
| `new_venue` | Before the first task in a place the organization has not posted in. The task waits in the queue for a person to say yes to the place |
| `new_account` | Before the first use of a connected account. The first use is never inside a standing approval anyway (28 §2.2). The breakpoint also shows it on `Control` |
| `pull_request` | Before any pull request is opened |
| `browser_write` | Before any browser write, also outside a signed-in scope |
| `paid_collection` | Before any paid collection, whatever the budget says |
| `spend_over` | Before an agent run or paid collection whose budget is over an amount the admin sets (not standing releases) |

| | |
|---|---|
| Where it is enforced | One step of the pipeline, after the role check and before the handler: the autonomy step. For a caller that is an agent, a platform agent or a person's coding agent, a tightened row or a matching breakpoint turns the call into a stored request and the answer `pending_approval`, with the kind `breakpoint`. A person working in the page is not stopped by their own organization's breakpoint: they are the person it waits for. The autonomy step runs before the release step, so a call that a breakpoint catches is never released under a standing approval |
| What a person sees | `Control`: the table, with each row's default and its setting. A request made by a breakpoint appears on `Approvals` like any other, and says which breakpoint made it |
| What cannot be done | `settings.autonomy_set` refuses a value weaker than the default of a `person` row, and no value of it gives a standing approval. No agent holds `settings.autonomy_set` or `settings.breakpoint_remove` except a person's coding agent at the Administer level, with `confirm`. A supervisor can never loosen the table (22 §3) |
| How it is tested | For each row and each breakpoint: with it set, the agent's call answers `pending_approval` and nothing happens, also inside an active standing approval. With it unset, the default holds. A test that every `person` row refuses a weaker value. A test that a person in the page is not stopped |

### 15.1 Decisions taken by default  (Decided, D61, with proposed detail)

**Decided** (D61): when a decision waits and nobody answers, after a wait the person sets,
24 hours by default, the platform takes its own recommended option if the decision can be
undone, records that it did, and works around a missing fact. What cannot be undone, or
costs money beyond the budget, keeps waiting. Which decisions are taken is **Proposed**
([28-running-alone.md](28-running-alone.md) §4). The mechanics are in
[21-state-machines.md](21-state-machines.md) §26.

The guardrail is the list of what may be taken by default, and it is closed.

| Waiting decision | Taken by default? | The limit |
|---|---|---|
| A proposed plan item | Yes: accepted | Only inside the budget, and only if it needs no new connection |
| A proposed campaign, or a proposed audience | Yes: accepted | Only inside the budget, and only if it needs no new connection or account. It can be undone until its first item has left. Confirming a campaign sends nothing: each item still needs its own approval |
| A proposed revision of a campaign | Yes: accepted | Never one that discards a campaign, and never one in discussion |
| A lesson | Yes: applied | Never one that rests on text from outside: it would change instructions from untrusted text (§13) |
| A later version of a prompt set, or the renewal of a set that ends | Yes: released for the next round | Only inside the sampling budget. A later version follows a released one and keeps its engines, runs and pacing. A renewal is the same set with a new end date. Either runs under the approval of the version before it, which named the engines, the runs and the pacing. Never the first prompt set of a product, which always waits for a person. Never a version written by a person's coding agent (28 §4, by the rule of §12.1, condition 6) |
| A question about a fact | Never decided | The draft is written without the claim. The question stays open. **No fact is ever confirmed by default** |
| An approval request for one item | Never | It expires after 7 days. **No approval is ever given by default** |
| A standing approval, proposed or ending | Never | A proposal ends unanswered. One that ends is never renewed by default |
| A paid collection above the budget | Never | It costs money |
| A mailbox that paused itself, a standing approval that tripped | Never resumed | Each waits for a person |
| The product profile | Never confirmed | Planning goes on from the proposed profile, as before (21 §2) |

| | |
|---|---|
| The wait | `org_settings.default_wait_hours`: 24 by default, 0 to 168. Set with `settings.default_wait_set`, `DANGER` with `confirm`, by an admin. No platform agent holds the line. A person's coding agent at the Administer level may call it, with `confirm`, like the other settings of `Control` |
| Where it is enforced | The job `decision.default`. It takes a row lock, checks that the record still waits and that the limit of the table still holds, and makes the change through the same handler as the person's own operation. A `default_action` of `wait` is never acted on. A person who disputes, discusses or rejects has answered, and the record's `default_action` becomes `wait` |
| What it never is | An approval. Nothing leaves in a person's name because a wait passed. A prompt-set version is released under the yes the person gave for the version before it, and its own request is closed unapproved |
| It can be undone | `decision.undo`, by a member, for as long as nothing irreversible followed: a plan item until one of its tasks went out, a campaign or an audience until its first item has left, a revision until a task it added went out, a lesson always, a prompt-set version until a round opened with it. An undone decision waits for a person and is never taken by default a second time |
| What a person sees | Before: the record says what will happen and when, "accepted on Tue 09:00 if nobody answers", and a `needs_you` notice. After: "decided without you", an `fyi` notice, and a line under "Decided without you" in `WeeklyReview`, with Undo. `decision.list` returns both |
| While a pause is on | No decision is taken by default while the organization's agents or the product are paused. It is taken when the pause ends |
| Override | An admin can set the wait to 168 hours, which is as near to "always ask" as the setting goes, or to 0. Nobody can add a kind of decision to the list |
| How it is tested | With a fake clock, each row of the table: at `answer_by` the record changes or keeps waiting as the row says, `defaulted_at` and the event `decision.defaulted` are written, and the audit row names the platform, by default. A plan item outside the budget keeps waiting. A lesson resting on outside text keeps waiting. A question never confirms a fact, and the next draft holds no such claim. An approval request is never approved at any wait. `decision.undo` returns each record to waiting, and is refused once it is no longer open. The wait at 0 and at 168. A dispute stops the default |

## 16. Budgets

| Budget | Rule | Where it is enforced |
|---|---|---|
| Model spend, by day and by month | Per organization, product, campaign and agent (D50). At 80% an event and a notice. At 100% the runs under it stop as `stopped_budget`, with what they have, marked partial | The run engine, before each model call: it estimates the call's cost from the token count, and a call that does not fit is not made ([22-agent-specs.md](22-agent-specs.md) §1.6) |
| One run | The smallest of its agent type's default, what its parent passed, and what is left today at each level. A ceiling on steps and a wall-clock deadline as well | The run engine |
| The reserve | 5% of an organization's day is kept for `sorter.classify`, `reviewer.check`, `guard.claims` and `guard.leak`. So when the rest is spent, replies are still sorted and a text the person wrote can still be checked and released (22 §16.7). The second reader, `reviewer.second`, is not paid from it: with the day's budget spent, an item inside a standing approval waits for the next day, or a person approves it | `packages/llm` |
| A standing approval's budget | `budget_cents`: what may be spent under it for its period, on models and on paid sources, the second reader included. `spent_cents` counts it. When the budget is spent the standing approval pauses itself (the trip `budget`) and a person is told | The release step (§12.1) |
| Paid reads | A monthly read budget per connection. A collector that would pass it stops and says so | The collector, before the call |
| Sampling | A round opens only if its cost fits. An extra round needs `confirm`, and says first what it will cost | `sample.run`, the round job |
| What a budget never stops | Sending what was already released, by a person or under a standing approval. It uses no model | |

| | |
|---|---|
| What a person sees | `Control`: each budget as a bar, the cost ledger by agent type, provider and tier, and what was not prepared today. `Main`: "The day's budget is spent. 3 drafts were not prepared." A run reads "stopped at its budget". A budget that will run out is counted in the date of each stream it pays for, and so in "Runs alone until". It is named as the first stop when it is the earliest (28 §6) |
| Override | An organization's admin sets budgets with `budget.set`, which needs `confirm`, inside the plan's limits. No agent can raise its own budget. The platform's own spending, such as evaluations and shadow runs, is never charged to an organization |
| When a price is missing | A model with no price row cannot be put on a route, so no call is ever made at an unknown cost |
| How it is tested | A run whose next call does not fit ends as `stopped_budget` with a partial result, and makes no call. With the day's budget spent, a reply is still sorted and a person's text is still reviewed, and nothing leaves under a standing approval until the next day. A standing approval whose `spent_cents` reaches `budget_cents` is `paused` with the trip `budget`. A paid collector without `confirm` does nothing. A child run cannot be given more than its parent has left (except subagents whose type budget exceeds the parent turn's budget, bounded by org/product/campaign/agent budgets, per [22-agent-specs.md](22-agent-specs.md) §1.6). The ledger computed again from stored tokens equals the ledger |

## 17. Email: pacing and caps

The numbers are in [14-engine-outreach.md](14-engine-outreach.md) §4 and §6, from the email
note. They are gathered here as guardrails. Mailbox providers judge a sender by counts that
are tiny at this volume: at 30 messages a day, one spam click is 3.3% against Gmail's line of
0.3% (the email note §3).

| Guardrail | Value | Who may change it |
|---|---|---|
| The ramp of a new mailbox | 5, 8, 10, 12, 14, 16, 18, then 20 a day: one step up after each clean week in which the mailbox really sent mail. A week with a self-pause, or with nothing sent, does not count. About eight weeks from the first email to the ceiling | Nobody |
| The ceiling of a mailbox | 20 a day by default. An admin may raise it, to 50 at most, after four clean weeks at the ceiling. Never above 50 | Admin, up to 50 |
| What the cap counts | Every first message and follow-up from the mailbox, across all sequences. Due follow-ups go first. An approved answer to someone who wrote to us is not held back, and is counted. That holds for an answer released under a standing approval too | Nobody |
| A sequence | At most 50 people, 3 steps, and its own cap of new people started per day. Its sends never pass the mailbox's cap | A lower cap: a member. Nothing higher |
| Under a standing approval | With one of the kind `email_first`, new people who match an audience rule are written to in waves, each wave a sequence of its own with its own approval row, inside every cap of this table and the standing approval's own. The ramp is not made faster. With one of the kind `email_answer`, answers go out by the kind of reply the scope names. An answer to a complaint or a hostile message never does ([14-engine-outreach.md](14-engine-outreach.md) §6.7 and §8.5) | A lower cap: anyone. Nothing higher |
| People | At most 2 at one lead. One sequence at a time for one person. 90 days before writing to a person again. One mailbox per person, ever | Nobody |
| Sending hours | Monday to Friday, 08:00 to 12:00 in the recipient's time zone, with uneven gaps of minutes. No burst, and no catching up after a day off | Admin, per mailbox |
| The sending checks | SPF, DKIM and DMARC pass before the first send, daily, and before each release | Nobody |
| What a message is | Plain text, at most one link, no pixel, no rewritten link, the opt-out line. No warm-up tool exists in the product (D46) | Nobody |
| The do-not-contact list | Checked when a person is added to a sequence, at the preview, at the release and at each send. Nothing overrides it | Lifting an entry: an admin only, within the rule of 14 §7. Never an agent: `suppression.remove` is `agents: never` (chapter 20 §6) |
| Stops | A person stops on any reply from them or a colleague, on a bounce, on an unsubscribe, and when a member changes the lead's stage. An automatic out-of-office reply holds them until the return date, or 7 days, and does not stop them | Nobody |
| Where leads come from | Public information only. Never an address taken from a repository's commit data: maintainers are reached through their project's own channels (the open-source note) | Nobody |

| | |
|---|---|
| Where it is enforced | `outreach.sequence_preview` and `outreach.sequence_start` refuse a plan that breaks a cap. The send job checks, in this order and for every message: the sequence is Running, the mailbox is sending, the date is inside the release, the thread has no new message, the address and its domain are not on the do-not-contact list, the hash matches. The checks are the same for a sequence that started under a standing approval. No agent takes part in sending |
| What a person sees | `SequenceDetail`: the plan as sends per day under the cap. `Mailboxes`: the ramp, the cap, and bounces and complaints against their levels |
| How it is tested | A simulated clock runs nine weeks of a full sequence against a fake mail provider: the cap follows the ramp step by step, a week with nothing sent does not advance it, no day goes over its cap, no send falls outside the hours, and a day off is not caught up. A person put on the do-not-contact list between approval and sending is skipped. A reply before step 2 stops step 2. A send is retried with the same idempotency key and arrives once. A ceiling of 51 is refused, and so is a raised ceiling before four clean weeks at 20. `suppression.remove` is refused for every agent login, API token and platform agent |

## 18. The levels at which sending pauses

Five levels, from the lightest to the heaviest. A rate misleads at 12 messages a day, so every
level is first a count ([04-connections-and-browser.md](04-connections-and-browser.md) §6).
The counts are judgment and are **Assumed** until phase 4 has run on real mail. The 2% and the
0.3% are from the email note §3 and §4.

| Level | What stops | Who may start it again |
|---|---|---|
| 1. Warning | Nothing. A notice, and a mark on `Mailboxes` | |
| 2. The sequence pauses itself | One sequence. People in it are Held and keep their place | A member, with `outreach.sequence_resume` and `confirm` |
| 3. The mailbox pauses itself | Every send from that mailbox. Replies are still read | Only the person whose mailbox it is, or an organization owner, with `outreach.mailbox_resume` and `confirm`. Never an agent: the line is `agents: never` (chapter 20 §6). The cap comes back one step lower, 8 a day becoming 5, and ramps again. It is never resumed by default (D61). While it is paused, every standing approval that sends from it is paused too (the trip `mail_health`), and each is resumed by a person, separately from the mailbox |
| 4. The platform stops a customer's sending | One mailbox, with `abuse.mailbox_suspend`. Or every send of the organization, with `abuse.sending_suspend`. The admin takes the lighter one when one mailbox does the harm, since it harms the customer less | A platform admin, with `abuse.mailbox_resume` or `abuse.sending_resume`. The organization is told to ask SuperSEO support. No call of the organization's own lifts it |
| 5. The platform stops all sending | Every email, post and browser write of every organization, releases under standing approvals included | The platform owner, with `kill.outbound` |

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
| What a person sees | A `stop` notice "mailbox paused itself", in the app, by push and by email at once, to the mailbox's owner and to the organization's owners, since any of them may resume it. If nobody acts it is nudged after 1 and 4 hours, and goes to the backup person after 4 hours, as any `stop` (28 §8.2). A task, and `Mailboxes` with the cause and the messages behind it. `PhoneStatus` shows it too |
| Override | The levels cannot be raised by an organization. An admin can add stricter ones. Why level 3 is ended only by a person, and by no agent: starting again lets held messages out under an approval that was given before the trouble, so the person whose name is on the mail looks again |
| How it is tested | Each cell of the table is a test against the fake mail provider: the signal arrives, and the next send does not happen. A resume by an agent login, an API token, a platform agent or another member is refused. After a resume the cap is one step lower. A check that passes again lifts its own pause and no other |

## 19. Limits on coding agents  (Decided, D32 to D44)

A person's coding agent acts as that person, through the same routes. It is never trusted more
than the person, and in these ways it is trusted less.

| Limit | Rule | Where it is enforced |
|---|---|---|
| Level | Read only, Operate or Administer, chosen by the person at approval. The lower of the level and the person's role today applies (D40). Administer lasts 8 hours | The pipeline, on every call |
| One organization | A login is bound to the organization picked on the approval page (D41). No tool takes an organization | The token |
| Out of reach | Every `never` line of chapter 20 §6: credentials, tokens, logins, runners, members and roles, typing in a hand-off, giving an approval or sending one back (D34), giving, declining, renewing or resuming a standing approval (D59), letting the platform post as the person on a by-hand site (D60), setting where an account's sign-in codes come from (D62), overruling AI answer verdicts (`sample.verdict_set`), and resuming a mailbox or lifting a do-not-contact entry (D63). 31 lines of the main registry in all | The pipeline refuses the line for any caller that is not a person on a first-party session |
| `confirm` | A `DANGER` line does nothing without `confirm: true`. The server's instructions say to tell the person first and never to answer yes for them. `confirm` is a guard against a slip. It is not consent (D33) | The pipeline |
| `person` | Answered `pending_approval`, or `released` with `released_under` when the item is inside an active standing approval and its text is the platform's or a member's. The agent can read the state, wait, withdraw its own request, or stop a released item that has not left. It cannot approve | §12, §12.1 |
| Its own text | Text that a coding agent supplied never leaves under a standing approval. A draft version whose author is a coding agent always becomes a request for a person, whoever asks for its release (D59). The author is what the pipeline recorded when the version was saved, never a field the caller sends | The release step, condition 6 |
| Standing approvals | An agent may list, read and preview them, propose one, make one stricter, pause one and end one. It can never give, decline, renew, resume or widen one | The pipeline |
| Decisions and notices | An agent may read what waits and what was decided by default (`decision.list`), undo a default (`decision.undo`), and leave a notice until a date (`notification.snooze`), which names the agent and its person on every screen that shows the thing. None of these makes anything leave | The pipeline |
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
| How it is tested | The tool tests of 01 §10: each refusal, each level, `DANGER` without `confirm` does nothing, a second organization's token sees nothing. A Read only login is not shown the write and act tools. Every `never` line is tried with an Administer token and an API token: refused, and logged. A draft version saved by a coding agent, inside an active standing approval, answers `pending_approval` when its release is asked for by the agent, by a member and by the supervisor. `standing.tighten` with a looser value is refused. A test that the main server's text names no admin operation |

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
| The second reader: no model of the other provider answers | The item waits and is tried again every 5 minutes for an hour, then a task is queued. Nothing leaves under a standing approval on one provider's word. A person's yes for the item still releases it | "Waiting for the second reader", then a task |
| A standing approval's scope, caps or spend cannot be read or compared | Nothing is released under it. The call stores an ordinary request | The request, with why it waits |
| The authenticator secret cannot be opened, or the mailbox rule finds no message in time | No code is typed. The step becomes a hand-off | A hand-off, as for any code |
| The notifier cannot deliver a `stop` notice on any channel | The thing stays stopped, which is the safe state. It is an alarm to the platform's admin ([25-running-it.md](25-running-it.md) §9) | The row on `Main` when the person next opens the app |
| A default cannot be checked: the budget or the connections cannot be read at `answer_by` | The decision is not taken. It keeps waiting, and is tried at the next sweep | "Waits for you" |
| The day's budget is spent | The reserve still pays for sorting and for the two model checks (§16). It does not pay for the second reader | "The day's budget is spent" |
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
| The parity test | The release column, the `never` lines, both branches of `browser.act`, the one state-dependent line. Both answers of each of the five lines that can answer `released` | 01 §10 |
| Standing approvals | The six conditions one at a time, the eight trips, the caps and the hold, the end date, the refusals of give, renew and resume for every agent caller, and a coding agent's own text (§12.1). The second reader's suite (§12.2) | The route tests, the worker's tests, the evaluation suites |
| Running alone | Decisions taken by default with a fake clock (§15.1). A hand-off that lapses and is tried again. A by-hand task that ends as `not_posted` and blocks nothing | The worker's tests |
| Simulated time | Pacing windows, the ramp, the pause levels, expiry, with a fake clock and fake providers | The worker's tests |
| The local test site | The browser guardrails of §14, the sign-in codes of §14.1 and the switch of §14.2 | [26-testing.md](26-testing.md) §9 |
| Level tests | Every line with a subject, at each level | The route tests |
| Live signals | Overrides per rule, defects found after a pass, drafts approved unchanged where a rewrite is asked, challenges per site, false completions | Shown in the admin app |

A rule is changed as a new version, with one case that shows the problem it fixes. The suite's
older cases must still pass.

| Phase ([06-phases.md](06-phases.md)) | Guardrails that become real |
|---|---|
| 0 | The release column and `never` lines in the pipeline, `confirm`, the limits on coding agents, the answer envelope with `outside` |
| 1 | The fence and the safety profiles, the fact sheet and the never-say list as records, budgets per run |
| 2 | The eight checks, overrides, approvals bound to their payload, pacing for posts, the first rulebook entries. With the first text that leaves: the release step, standing approvals of the kinds `post_api` and `reply_api` with their trips, the second reader, and decisions taken by default for plan items |
| 3 | The mechanical rules for store listings and site changes, budgets for paid reads and sampling, the reading rules for open-web browser sessions. Standing approvals of the kinds `review_reply` and `listing_change`. The defaults for revisions and prompt-set versions |
| 4 | Email pacing and caps, the pause levels 1 to 3, the do-not-contact list. Standing approvals of the kinds `email_first` and `email_answer`, with the trip `mail_health`. The rule that reads a sign-in code from the mailbox |
| 5 | The browser guardrails for signed-in sessions and writes, the runner's local limit. Codes typed by the broker from the vault. The switch "Let the platform post here as me", with standing approvals of the kinds `browser_post` and `directory_form` |
| 7 | The observability ceiling, levels 4 and 5, the kill switches in the admin app |
| 8 | The autonomy table in full, lessons under the rule of two, and the default for a lesson that does not rest on text from outside |
