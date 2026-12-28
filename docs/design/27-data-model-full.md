# 27 — The data model, complete

Every table of the platform in one list. [02-data-model.md](02-data-model.md) named the first
tables. Chapters 07 to 26 each added tables and fields and marked them new, and
[28-running-alone.md](28-running-alone.md) added the records by which the platform works
alone for days (D59 to D62). This chapter gathers them: for each table who owns it, which wall it sits behind, what one row is, its key
fields, and how long rows are kept where a chapter says so. It adds tables of its own only
where a chapter plainly needed a record that no chapter had named. Those are owned by this
chapter, marked "New, 27 §22", and listed in §22 with the reason for each.

Everything is **Proposed** unless a line says **Decided**. Tenancy by row-level security, the
walls and the write-only secrets are rules of the first design ([00-overview.md](00-overview.md)
§1, rules 5 and 6). Column lists are still left to the migrations, as chapter 02 says: the
"key fields" below are the ones a chapter names, and a field written in plain words has no
agreed name yet. The numbers in brackets, such as (D34), point to the decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.

| Section | Contents |
|---|---|
| 1 | How to read a row |
| 2 to 18 | The tables, by area |
| 19 | Fields added to tables that chapter 02 already had |
| 20 | Database roles and row-level security |
| 21 | Keys that are kept in fields: task kinds and the other dotted names |
| 22 | Records that were missing, and how each was settled |
| 23 | Names that were settled |

## 1. How to read a row

**Owned by** names the chapter and section that defines the table's fields. "02" alone means
that only the first design describes it. The owning chapter's names win where two chapters
differ ([07-blueprint.md](07-blueprint.md) §10 lists the chapters).

**Wall** says who can reach a row, in the words of chapter 02 §1 and §3.

| Word | Means | Enforced by |
|---|---|---|
| Organization | A customer row. It carries `org_id` | Row-level security: the row's `org_id` equals the caller's ([24-security.md](24-security.md) §2) |
| Product | An organization's row that also names one product, by `product_id` or through its parent | The same policy. The pipeline also refuses a supervisor or subagent that names another product's record ([22-agent-specs.md](22-agent-specs.md) §1.1) |
| Platform | A row with no organization. The main API may read it, filtered by observability level. Only the admin API writes it (except the four `apiWrite: true` tables: `mcp_clients`, `shadow_runs`, `shadow_calls`, `provider_notices`). `support_sessions`, `platform_approvals`, `feature_switches`, `plan_limits`, `shadow_calls`, and `provider_notices` carry nullable `org_id` columns under `shape_platform` and rely on route omission plus the query console's `search_path = pg_catalog` sandbox for tenant isolation | Table grants |
| Mixed | Rows with an organization belong to it. Rows without one belong to the platform | Both of the above |
| Person | A row that belongs to one person and to no organization | Row-level security: the row's identity equals the caller's. It is the shape `person` of the table-to-shape map (§20) |

| Mark | Means |
|---|---|
| walled | No route and no grant in the admin app, in "View as" included (02 §3, 24 §2) |
| private | The owner's only, unless shared (D48) |
| secret | Write-only. No route returns its value (24 §8) |
| log | Append-only. The serving roles may add rows and may not change or delete one |
| monthly | Partitioned by month (02 §5) |

**Kept** is filled only where a chapter states a period. Everywhere else a row stays until its
organization is deleted, which removes the organization's rows and files as a unit (02 §5).

## 2. Tenancy and people

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `identities` | 02 §4 | Person | One person who can sign in | The Google identity or the email address | |
| `organizations` | 02 §4 | Organization | One customer | Name, plan, time zone, languages | Deleting it is a `person` release |
| `memberships` | 02 §2 and §4 | Organization | One person in one organization | The role: owner, admin, member or viewer | Removing one ends that person's sessions and agent logins at once (24 §4) |
| `org_settings` | 02 §4. Fields from [23](23-guardrail-catalog.md) §15, 24 §3, [16](16-knowledge-and-learning.md) §4, [28](28-running-alone.md) §4 and §8.2 | Organization | The settings of one organization | The observability ceiling set by the platform and the organization's own switch, `autonomy`, `breakpoints`, `approver_rule` (`any_member`, `admins`, `account_owner`), the sign-in setting, how long an approval waits (1 to 14 days), `lesson_review` (review, auto), `share_lessons` (on, off), `default_wait_hours` (how long a decision waits for a person: 24 by default, 0 to 168, D61), `backup_person_id` (the member who is also told when a `stop` notice is not acted on in 4 hours) | |
| `invitations` | New, 27 §22. Used by [24](24-security.md) §4 | Organization | One invitation of one email address to one organization | `email`, `role`, `invited_by` (empty when the platform invited the first owner with `customer.invite`), the hash of its token, `state` (`open`, `accepted`, `cancelled`, `expired`), `expires_at` | An open invitation expires after 7 days (**Assumed**) |
| `gui_prefs` | 02 §4. `mode` and `theme` from [20](20-operation-catalog.md) §3 `gui` | Person | One person's own settings in one app | The identity, the app, the showing level, `mode` (`simple`, `power`), `theme` (`day`, `night`). The admin app has no mode | |
| `notifications` | 02 §4, [05](05-apps.md) §6, [28](28-running-alone.md) §8. `state` from 21 §27 | Organization | One notice: one thing that people of the organization are told about, to act on or to know. A notice is one row however many people and channels it reaches | `event` (the event that raised it), the record it is about, `urgency` (`stop`, `needs_you`, `fyi`), `belongs_to` (the membership it goes to first), `state` (`sent`, `nudged`, `escalated`, `snoozed`, `acted`, `closed`), `next_nudge_at`, `snoozed_until` and `snoozed_by` ("Leave it until", set with `notification.snooze`), `acted_at`, `acted_by`. At most one notice that is not `acted` or `closed` exists for one event and one record | |
| `notification_rules` | New, 28 §8.4 | Platform | The platform's rule for one event | `event`, `urgency`, `channels` (`in_app`, `push`, `email`, `digest`), the nudge times, who is reached: the person it belongs to, the backup person after 4 hours, every owner after 24. Read with `notification.rule_list` | Changed with a release. No operation writes it ([20](20-operation-catalog.md) §4) |
| `notification_deliveries` | New, 28 §8.4 | Organization, log, monthly | One send of one notice to one person on one channel | The notice, the membership, `channel` (`in_app`, `push`, `email`, `digest`), `step` (`first`, `nudge`, `escalation`), `due_at` (when the step was due: with the notice, the membership and the channel it is unique, so a job that runs twice sends once), `sent_at`, `opened_at`, `failed_reason` (set when the channel could not deliver, or the mail service reported a bounce: [05](05-apps.md) §6.8). Whether the notice was acted on, and by whom, is read from its notice. Read with `notification.delivery_list` | 90 days (**Assumed**) |
| `notification_prefs` | New, 27 §22. Used by 05 §6 | Organization | One person's switch for one kind of event on one channel, in one organization | The membership, the kind of event, the channel (`push`, `email`, `in_app`), on or off. A missing row means the default, which is the channels of the event's row in `notification_rules`. A channel may be off for a `needs_you` or an `fyi` notice. The last remaining channel of a `stop` notice cannot be turned off | |
| `notification_schedules` | New, 27 §22. Used by 05 §6 | Organization | One person's quiet hours, the time of their daily digest and the day of their weekly review, in one organization | The membership, `quiet_from`, `quiet_until`, the time zone, `digest_at`, `review_day` (new, 28 §7: the day of the week the person chose for the weekly review). A missing row, or an empty field, means off. Quiet hours never hold a `stop` notice | |
| `weekly_reviews` | New, 27 §22. Used by [28](28-running-alone.md) §7 | Organization | One person's weekly review of one week | The membership, `week_start`, `opened_at` (set the first time `weekly.get` is read for that week on the person's own session), `closed_at` (set by `weekly.close`), and the counts it showed: what went out by itself, what was decided without the person, what is asked. One row for a membership and a `week_start` | |
| `devices` | 02 §4 | Person | One phone registered for push, or one desktop browser where the person allowed web push | The push token, or the browser's push subscription | |

## 3. Products, and what the platform knows of a product

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `products` | 02 §4. `state` from [21](21-state-machines.md) §2. `key` from [18a](18a-screens-product-work.md) §4 | Organization | One thing to be discovered | `key` (a short key, lower case, unique in its organization, set at registration and never changed, used in addresses as `/p/:product`), `type` (`store_app`, `browser_extension`, `desktop_plugin`, `open_source`, `appliance`, `business_platform`), `state` (`registered`, `learning`, `profile_proposed`, `planning`, `plan_proposed`, `planned`, `archived`), `weekly_minutes` | |
| `product_sources` | 02 §4, [04](04-connections-and-browser.md) §2 | Product | One link, repository or store page of a product | What was learned from it. For a repository the GitHub App installation, `pr_paths`, `pr_base_branch`. For a store listing the store, the item's id and the storefront. `is_demo` | |
| `product_profile` | 02 §4 | Product | One version of what the platform understands about the product | The version, the open questions, `traits` ([08](08-playbooks.md) §1). Each open question carries when it was asked, `answer_by` and `default_action`, which for a question is always `write_without`: drafts are written without the claim, and the question stays open (28 §4) | |
| `facts` | 02 §4, [23](23-guardrail-catalog.md) §4 | Organization, or product where narrower | One true statement a draft may make | The statement, its source, `state` (`proposed`, `confirmed`, `rejected`, `retired`). Retiring a fact marks every waiting draft that cites it as stale | |
| `never_say` | 02 §4, 23 §5 | Organization, or product where narrower | One thing that is never said | The phrase or topic | |
| `name_rules` | New, 23 §5 | Organization, or product where narrower | One name and how a draft may use it: the organization's part of the names and trademarks check | `kind` (`own_name`: how one of the product's own names is written. `other_product`: another product a draft may name), the spelling to use, who set it and when. Read with `fact.names_get` and set with `fact.names_set` | |
| `audiences` | 02 §4. Outreach fields from [14](14-engine-outreach.md) §3.1 | Product | One defined group of people | `traits`, `roles`, `disqualifiers`, `signals`, each written so that a public fact can check it. A proposed one carries `answer_by`, `default_action` and `defaulted_at` (28 §4) | |

## 4. Plans, campaigns and tasks

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `plans` | 02 §4 | Product | The current plan of one product | The product | |
| `plan_items` | 02 §4, [07](07-blueprint.md) §2, 21 §3. The default from 28 §4 | Product | One thing worth doing, with its decision record | What is proposed, the reasoning, dated evidence, rejected alternatives, confidence, gate, lead time, mechanism, how we will know, effort, `state` (`proposed`, `accepted`, `running`, `done`, `disputed`, `withdrawn`), `gate_state` (`open`, `blocked_until`, `blocked_on`, `unknown`), the knowledge items and lessons it rests on, `answer_by`, `default_action` (`accept`, or `wait` for an item outside the budget or one that needs a new connection), `defaulted_at`. A withdrawn item keeps its reason | |
| `campaigns` | 02 §4, 21 §5 | Product | A plan of action for one product and one audience (D7) | `state` (`proposed`, `active`, `paused`, `finished`, `discarded`), `kind` (`ongoing`, `launch`), `answer_by`, `default_action` (`accept`, or `wait` for a campaign outside the budget or one that needs a new connection or account), `defaulted_at` | |
| `tasks` | 02 §4, 07 §3 and §4, 21 §4 | Product | One piece of work in the queue | `kind` and `engine` (§21), `plan_item_id`, venue, route, text tier, due date, owner, `state` (`scheduled`, `preparing`, `needs_person`, `held`, `sending`, `done`, `skipped`, `not_posted`, `cancelled`), `queue_group` (`approve`, `post_by_hand`, `unblock`; on screen the third is "Would move faster with you", and `post_by_hand` is optional work), `held_reason`, `remind_at`, `gates`, `handoff_tries` (0 to 3: how often the task was tried again after its hand-off lapsed) | |

## 5. Drafts, approvals and placements

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `drafts` | 02 §4, 21 §6 | Product | Text for one venue. For a Brief only place, a brief with no prose | `state` (`drafting`, `flagged`, `ready`, `waiting_approval`, `sent_back`, `approved`, `sent`, `stale`, `discarded`), `fields` for a place with several fields | |
| `draft_versions` | 02 §4, 21 §6 | Product | One saved version. It never changes | The author (an agent, the person, the person's coding agent), `check_state` (`checking`, `passed`, `flagged`, `not_run`), `facts_used`, `open_slots` | |
| `guardrail_checks` | 02 §4, 21 §7, [23](23-guardrail-catalog.md) §2 | Product | One check on one version, or on one asset | The check, `result` (`pending`, `pass`, `warn`, `fail`, `not_run`, `overridden`, `stale`), what it flagged, who accepted a flag and why | |
| `approvals` | 02 §4, 21 §8, 24 §7, [28](28-running-alone.md) §2.1 | Organization | One item that leaves in a person's name, or one request that waits for a person's yes to one exact payload. Every item that leaves has one row, whichever kind of yes it left under | The payload and its hash, who asked, `kind` (`item`: a person's yes for that item. `standing`: it left under a standing approval. `breakpoint`: a breakpoint made the request), `standing_approval_id`, `decided_by` (who approved; empty on a `standing` row), under which session, through which channel, `state` (`pending`, `approved`, `used`, `sent_back`, `expired`, `cancelled`, `void`), `expires_at`, `use_by`, `leaves_at`, `waits_because` (`no_standing`, `standing_paused`, `never_standing`, `check`, `second_reader`, `agent_text`, `breakpoint`, `pause`), `second_reader` (`agreed`, `disagreed`, `not_run`; empty when it was not asked) and `second_reader_reason` | A request expires 7 days after it was made unless an admin set 1 to 14. One send must happen within 72 hours of the approval (21 §8). A `standing` row is born `approved` and is never `pending` |
| `standing_approvals` | New, 28 §2.1. `state` from 21 §8.1 | Organization | One scope a person approved once (D59): for this product, in this place, from this account, this kind of text may go out by itself, inside these caps, until this date | `product_id`, `kind` (`post_api`, `reply_api`, `review_reply`, `email_first`, `email_answer`, `listing_change`, `directory_form`, `browser_post`), `venue_id`, `account_id`, `route`, `scope`, `caps`, `budget_cents`, `spent_cents`, `starts_at`, `ends_at`, `hold_minutes`, `examples`, `fingerprint` (a hash of the scope), `state` (`proposed`, `active`, `paused`, `ended`, `declined`), `given_by`, `given_at`, `trip` (which trip paused it: `removed`, `account_warning`, `complaint`, `mail_health`, `sent_back`, `fact_changed`, `rule_changed`, `budget`; empty when a person paused it), `paused_at`, `miss_streak` (items in a row that failed a check or were refused by the second reader), who proposed it and why. For one `fingerprint` at most one row is `proposed`, and at most one is `active` or `paused` | It always ends: 28 days after it was given by default, 90 at most. The row stays after it ended |
| `placements` | 02 §4, 21 §9 | Product | One thing that went out | The address, the route, who posted it, `state` (`recorded`, `live`, `not_found`, `removed`), `verified_by` (`api`, `listener`, `person`), `live_verified_at`, `last_checked_at`, `live_text`, `capture`, and for a pull request `pr_number` and `pr_state` (`open`, `merged`, `closed`) | |
| `links` | [15](15-measurement.md) §3 and §9 | Product | One tagged link of one placement, or one store campaign token of one channel | `tag`, form, destination, parameters. Made with `link.mint` | |

`link_clicks` is with the numbers, in §13.

## 6. Venues, accounts and the rulebook

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `venues` | 02 §4. Fields from [13](13-engine-communities.md) §3 | Platform | One rulebook entry: a network, or a community inside it where its rules differ. A store listing, a review reply box, the customer's own repository and a kind of lead under the network `email` are entries too | `listen_route`, `post_route`, `reply_route`, `text_tier`, `tier_reason`, `self_promotion`, `disclosure_maker`, `disclosure_ai`, `pacing`, `account_gates`, `stale_after_hours`, `rules_source`, `fields`, `browser_rule`, `tags`, `title_form`, `links_max`, `language`, `last_verified_at`, `verify_every_days`, `verify_state` (verified, due, unverified) | |
| `venue_verifications` | New, [16](16-knowledge-and-learning.md) §4 and §12 | Platform | One check of one rulebook entry | The run, the pages read, the result, the diff it proposes, the decision | The pages read are kept as evidence |
| `org_venue_overrides` | 02 §4, 13 §3, [28](28-running-alone.md) §3 | Organization | One organization's override for one venue (D30, D60) | The route override, a tighter tier, stricter pacing, `autopost` (new, D60: "Let the platform post here as me" for a by-hand site. It holds the accounts it is on for, and for each who switched it on and when. Empty means off. Set with `venue.autopost_set`, by an admin, never an agent) | |
| `accounts` | 02 §4. Fields from 13 §3 and [12](12-engine-open-source.md) §3 | Organization | One connected account on one network | `handle`, `created_on`, `karma`, `standing` (`good`, `new`, `limited`, `restricted`, `unknown`), `standing_reason`, `is_brand_account`, `github_login`, promotional share, recent activity, `runs_on` (`runner_first`, `cloud_only`, `runner_only`, new, D58), `code_source` (`none`, `authenticator`, `mailbox_rule`, `both`, new, D62: where the platform may take a sign-in code for the account. Set with `account.code_source_set`) | Removing an account removes its browser profiles. Its placements stay |

A product's tie to a venue, and the conversations found there, are in §11. A product's listing
in a place is `venue_listings`, in §8.

## 7. Search

All new in [09-engine-search.md](09-engine-search.md) §3. Every row carries `org_id` and
`product_id`.

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `site_pages` | New, 09 §3 | Product | One page of the product's own site | `url`, `canonical_url`, `kind`, `language`, `title`, `repo_path`, `query_group_id`, `content_hash`, `content_changed_at`, `lastmod_declared`, `index_state`, `index_checked_at`, `state` (`new`, `ok`, `needs_refresh`, `competing`, `weak`, `retired`) | |
| `audits` | New, 09 §3 | Product | One run of the Auditor on one source | `engine`: `search`, `answers` or `oss` | |
| `audit_findings` | New, 09 §3. Named in 22 §17 | Product | One check of one audit, for a page or a template | `engine`, `check`, `result` (`pass`, `fail`, `warn`, `not_applicable`, `could_not_check`), `severity`, `evidence`, `fix` (`pull_request`, `person`), `first_failed_at`, `state` (`open`, `task_queued`, `fixed`, `dismissed`), `task_id` | |
| `search_rows` | New, 09 §3 | Product, monthly | One day's row from Search Console or Bing | `source`, `date`, `search_type`, `scope`, `query`, `page`, `country`, `device`, `clicks`, `impressions`, `position`, `data_state` (`fresh`, `final`) | |
| `query_groups` | New, 09 §3 | Product | One group of queries that want the same thing | `label`, `intent`, `branded`, `page_id` | |
| `search_queries` | New, 09 §3 | Product | One query | `text`, `group_id`, `origin` | |
| `tracked_queries` | New, 09 §3. Store terms from [11](11-engine-stores.md) §5.2 | Product | One query whose results page is sampled. A tracked term of a store listing is a row too, with the store as its `engine` | `text`, `group_id`, `engine`, `setting`, `state` | |
| `page_sets` | New, 09 §3 | Product | One set of pages built from one template and one dataset | `dataset_source`, `required_fields`, `completeness_min`, `intent`, `pilot_size`, `kill_rule`, `state` (`proposed`, `pilot`, `expanding`, `frozen`, `retired`) | |
| `earned_links` | New, 09 §3 | Product | One link, or one mention with no link, on someone else's site | `from_url`, `to_url`, `rel`, `linked`, `first_seen`, `last_seen`, `found_by`, `task_id` | |

## 8. AI answers

All new in [10-engine-ai-answers.md](10-engine-ai-answers.md) §3. Every row carries `org_id`
and `product_id`. One answer is a row of `samples` (§13).

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `prompt_sets` | New, 10 §3. `state` also in 21 §18 | Product | One version of the set of prompts for one product in one setting | `version`, `state` (`draft`, `waiting_release`, `released`, `retired`), `approval_id`, `setting`, `engines`, `runs_per_round`, `ends_on`, `answer_by`, `default_action` (`release` for a later version that follows a released one and keeps its engines, runs and pacing, and for the renewal of a set that ends, when it fits the sampling budget and no coding agent wrote it; `wait` for any other, the first set of a product among them), `defaulted_at` | |
| `prompts` | New, 10 §3 | Product | One question, as a person would type it | `text`, `need`, `kind`, `origin`, `origin_ref`, `state` (`pilot`, `active`, `retired`), `added_by` | A retired prompt keeps its answers |
| `sample_rounds` | New, 10 §3. `state` from 21 §18 | Product | One weekly round of sampling, or one extra round | `set_version`, `trigger` (`schedule`, `person`), `opens_at`, `closed_at`, `planned`, `read`, `failed`, `cost`, `state` (`planned`, `open`, `closed`, `skipped`, `stopped`) | |
| `answer_mentions` | New, 10 §3 | Product | One product named in one answer | `sample_id`, `named_product_id`, `order`, `stance`, `described`, `quote` | As long as the product exists (10 §4.3) |
| `answer_citations` | New, 10 §3 | Product | One source that one answer cited | `sample_id`, `url`, `host`, `position`, `cited_source_id` | The same |
| `cited_sources` | New, 10 §3 | Product | One page that the engines cite for this product's prompts | `url`, `host`, `kind`, `names_us` (`yes`, `no`, `unknown`), `checked_at`, `venue_id`, `way_in` | |
| `named_products` | New, 10 §3 | Product | One product name seen in answers | `name`, `aliases`, `is_ours`, `is_competitor` | |
| `venue_listings` | New, 10 §3. Used by 12 §3 | Product | The product's presence in one place: a directory, a review site, a registry, a curated list, an assistant's directory | `venue_id`, `kind`, `state` (`absent`, `submitted`, `listed`, `rejected`, `out_of_date`), `url`, `facts_shown`, `checked_at` | |
| `agent_trials` | New, 10 §3. Read by 12 §3 | Product | One trial of one coding agent with the product | `kind` (`install`, `pick`), `agent`, `image`, `instruction`, `result`, `stopped_at`, `transcript`, `duration`, `cost` | |

## 9. Stores

All new in [11-engine-stores.md](11-engine-stores.md) §3.

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `store_listings` | New, 11 §3 | Product | What one store shows for the product in one locale, as read once. A row is written only when a reading differs from the last | Product, store, locale, every field with its value, how it was read (API or public page), when | Every row stays: the table is the listing's history |
| `store_experiments` | New, 11 §3 and §5.3. Read by 15 §10 | Product | One listing test | Store, locale, the one element tested, the variants and their assets, the share of visitors, the start, `read_after`, the last day it may run, `state` (`planned`, `waiting_release`, `in_review`, `running`, `ended`, `read`, `applied`, `stopped`), the result as read from the console with its screenshot | |
| `store_reviews` | New, 11 §3 | Product | One review | Store, territory or language, stars, the text, marked as text from outside, the app version, when written and changed, its sorted kind, the draft and the placement of our reply | Kept after the store's API stops returning it |
| `assets` | New, 11 §3. Used by 12 §3 | Product | One image, video or kit | Product, `kind` (`screenshot`, `preview_video`, `icon`, `feature_graphic`, `promo_tile`, `social_preview`, `press_kit`, `demo_recording`), the store size it fits, locale, the file, `state` (`current`, `needs_update`, `missing`), where it is used, how it was made, the result of the demo-data check | |
| `capture_scripts` | New, 11 §3 | Product | One scripted demo: one scene of the product's capture plan | The steps, the demo workspace it runs against, the sizes and languages to capture. Read with `asset.capture_plan_get` and saved with `asset.capture_plan_save` | |

## 10. Open source

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `install_paths` | New, [12](12-engine-open-source.md) §3 | Product | One way to install the product | `kind` (`homebrew_tap`, `homebrew_core`, `scoop_bucket`, `scoop_main`, `winget`, `npm`, `pypi`, `crates`, `github_release`, `docker`), its name there, the install line, `state` (`live`, `planned`, `gate_not_met`, `broken`), the systems it was last tested on with the result, the metric source for its downloads | |

This engine keeps its other records in tables of other areas: the repository in
`product_sources`, its checks in `audits` and `audit_findings` with `engine` = `oss`, an issue
that needs an answer in `opportunities` with `origin` = `own`, a list or registry entry in
`venue_listings`, and a pull request in `placements`.

## 11. Communities

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `opportunities` | New, [13](13-engine-communities.md) §3. Named in 22 §17 | Product | One conversation worth looking at, however many feeds returned it | Product, venue, address, `origin` (`found`, `own`, `reply`, `added`), kind (`question`, `comparison`, `complaint`, `launch_thread`, `issue`, `reply`), title and extract, marked as text from outside, the author's handle, when posted and when seen, `fit` from 0 to 1 (shown as a whole number from 0 to 100), `freshness` (`fresh`, `aging`, `stale`), reasons with quoted evidence, risks, the route and text tier read from the rulebook, `state` (`new`, `queued`, `dismissed`, `expired`, `answered`), the dismissal reason, the task | |
| `product_venues` | New, 13 §3 | Product | One product's tie to one venue | `fit` and why, `state` (`watching`, `active`, `paused`, `closed`, with the reason), the account used there, pacing used this week, last activity | |
| `listening_queries` | New, 13 §3 | Product | One thing that is listened for | Product, network, the query, the language, the state, and for a paid network the reads it used this month | |

## 12. Outreach and the CRM

Fields are from [14-engine-outreach.md](14-engine-outreach.md) §3.1. "The lead's organization"
never means the customer.

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `leads` | 02 §4, 14 §3.1, 21 §10 | Product | One target of outreach: an organization with people in it, or one person who acts alone | `product_id`, `campaign_id`, `kind` (`buyer`, `partner`, `editor`, `creator`, `reviewer`, `curator`, `maintainer`, `contributor`), `name`, `domain`, `country`, `stage` (Found, Qualified, In sequence, Replied, In conversation, Won, Closed), `stage_changed_at`, `fit_score`, `fit_summary`, `owner_member_id`, `next_step`, `next_step_due`, `snoozed_until`, `closed_reason`, `reference_permission` | |
| `lead_people` | New, 14 §3.1 | Product, walled | One person of a lead | `name`, `role`, `email`, `email_source_url`, `email_read_at`, `email_check`, `timezone`, `is_primary` | |
| `lead_facts` | New, 14 §3.1 | Product | One public fact about a lead | `claim`, `source_url`, `read_at`, a short quote kept as data, a capture, and what it is used for | |
| `lead_events` | 02 §4, 14 §3.1 | Product | One thing that happened to a lead | The kind of event, when, by whom | |
| `mailboxes` | New, 14 §3.1. `state` from 21 §13 | Organization | One connected mailbox | The `connections` row it uses, `owner_member_id` (the member who connected it, whose mailbox it is), `address`, `domain`, `sender_name`, `state` (`connecting`, `checks_failing`, `ramping`, `sending`, `paused_itself`, `paused`, `reconnect_needed`, `removed`), `state_reason`, `ramp_started_at`, `ramp_step` (1 to 8: 5, 8, 10, 12, 14, 16, 18, 20 a day), `cap_today`, `cap_ceiling` (20 by default, 50 at most), `sending_hours`, `opt_out_host`, `header_unsubscribe`, the result of each sending check | |
| `mail_health` | 02 §4, 14 §3.1 | Organization | One mailbox on one day | Planned, sent, hard bounces, soft bounces, policy blocks, complaints, unsubscribes, replies from people, automatic replies | |
| `sequences` | 02 §4, 14 §3.1, 21 §12 | Product | One approved series of emails to a small list | `name`, `product_id`, `campaign_id`, `mailbox_id`, `lead_kind`, `state` (Draft, Waiting for approval, Running, Paused itself, Paused, Finished, Stopped), `cap_per_day`, `not_before`, `not_after`, `stop_rules`, `approval_id`, `payload_hash` | |
| `sequence_steps` | 02 §4, 14 §3.1 | Product | One step of a sequence | `position`, `subject` (first step only), `body`, `wait_days` | |
| `sequence_enrollments` | New, 14 §3.1 | Product | One person in one sequence | `state` (Scheduled, Waiting, Held, Replied, Stopped, Done), `step_sent`, `next_send_at`, `stopped_reason`, `thread_id` | |
| `sequence_messages` | New, 14 §3.1. `state` from 21 §12 | Product, walled | The exact text of one step for one person, frozen at release | The `lead_facts` row its observation rests on, its own hash, `state` (`planned`, `retrying`, `sent`, `bounced`, `skipped`, `cancelled`) | |
| `mail_threads` | 02 §4, 14 §3.1, 21 §11 | Product, walled | One conversation with a lead in the outreach mailbox | The Gmail thread id, the lead, `state` (`awaiting_reply`, `needs_reading`, `needs_answer`, `answer_waiting`, `handled`, `closed`) | Never used to improve shared knowledge or shared models (02 §5) |
| `mail_messages` | 02 §4, 14 §3.1 | Product, walled | One message of a thread | The Gmail message id, direction, the headers the Sorter needs, the body as a file, `reply_kind`, `reply_detail`, `sort_confidence`, `sorted_by` | The same |
| `suppression` | 02 §4, 14 §3.1 and §7 | Organization | One entry of the do-not-contact list. It holds for every product and campaign | `kind` (address or domain), `value`, `reason`, `source`, `maybe_automatic`, `added_at`, `added_by` | Until an admin lifts it with `suppression.remove`. No agent can |
| `opt_out_tokens` | New, 27 §22. Used by 14 §7 | Organization | The opt-out link of one address | The hash of the token, the address, the mailbox, when it was made, when it was used, when "this was a mistake" undid it. The public route has no caller, so a function of `superseo_system` looks the token up | It never expires, and it stays when the lead is deleted |

## 13. Measurement

Fields are from [15-measurement.md](15-measurement.md) §3.

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `metric_defs` | New, 15 §3 and §7 | Platform | One metric of the catalog | `key`, surface, unit, how days are added up, which sources can supply it, its floor, how to read it, what never to conclude | |
| `metric_sources` | 02 §4, 15 §3 and §4 | Product | One thing that is collected for a product | The connection, the property, app or repository, the schedule, `state` (ok, late, at risk), `last_ok_at`, `expires_after_days` | |
| `collector_runs` | New, 15 §3 | Product | One run of one collector | Source, start and end, state, the days it covered, rows read, the raw file, the error if any | The raw file: 13 months by default |
| `metric_snapshots` | 02 §4, 15 §3 and §6 | Product, log, monthly | One collected value | Metric key, product, the source's own day and time zone, dimensions, value, `withheld`, `fetched_at`, the run, the raw file and the row in it, `supersedes` | Only ever added to. The values stay. Raw files: 13 months by default, and the organization can shorten that |
| `samples` | 02 §4, 15 §3 and §8. Answer fields from 10 §3, rank fields from 09 §3 | Product, monthly | One repeated observation: an AI answer, a web results page, a store results page | `kind` (`ai_answer`, `web_rank`, `store_rank`), engine, `setting`, time, `state` (`planned`, `ok`, `retrying`, `failed`, with the reason). For an answer: `prompt_id`, `round_id`, `run_no`, `interface`, `asked_at`, `searched`, `fanout_queries`, `named`, `named_first`, `named_by`, `in_headline`, `raw`, `reader_version`. For a rank: `tracked_query_id`, `in_top10`, `position`, `result_url`, `ai_overview_shown`, `confirmed` | Only ever added to. An answer's text stays as long as the product exists. Screenshots and accessibility trees: 13 months by default. The session's recording: as `recordings` (§16) |
| `link_clicks` | New, 15 §3 | Product | One day of one short link | Day, clicks, clicks judged automatic. Nothing about the visitor | |
| `annotations` | New, 15 §3. Kinds also from 09 §3, 10 and 11 | Mixed | One dated mark that numbers are read against | `subject`, `kind`, `starts_on`, `ends_on`, `source`, `bundle_id`. A mark for an outside event carries no organization | |
| `mechanism_checks` | New, 15 §3 and §11.2 | Product | One check that a task or placement did what it must do first | The check, `due_by`, result (fired, did not fire, unknown), the evidence | |
| `readings` | New, 15 §3 and §5 | Product | One product's reading of one 28-day block | The block, `read_at`, state (due, read, read again), the Analyst's run | |
| `insights` | 02 §4, 15 §3, 21 §19 | Product | One thing the numbers show | `product_id`, `campaign_id`, `reading_id`, surface, kind, the sentence with its slots, evidence references, `confidence`, `confidence_reason`, mechanism, other explanations considered, `state` (`new`, `disputed`, `dismissed`, `acted`, `superseded`), `revision_id` | |
| `revisions` | 02 §4, 15 §3, 21 §19 | Product | One proposed change to a campaign, as a diff | `campaign_id`, the insights behind it, the diff, reasoning, expected effect, risk, `state` (`proposed`, `in_discussion`, `accepted`, `applied`, `rejected`, `expired`), who decided and when, `answer_by`, `default_action` (`accept`, or `wait` for one that discards a campaign and for one in discussion), `defaulted_at` | Accepted by default when nobody answers by `answer_by` (28 §4). One that keeps waiting expires when the next 28-day reading comes |

## 14. Knowledge and learning

Fields are from [16-knowledge-and-learning.md](16-knowledge-and-learning.md) §4.

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `knowledge_items` | 02 §4, 16 §4 and §5. Catalog fields from 08 §1. `state` from 21 §21 | Platform | One tactic, fact, warning or dated change of the shared knowledge base. A row of a playbook's catalog is an item of the kind tactic | `kind`, `title`, `summary`, `statement`, `works_when`, `fails_when`, `surface`, `product_types`, `mechanism`, `evidence_strength`, `confidence`, `state` (`live`, `due`, `retired`), `last_verified_at`, `verify_every_days`, `effective_on`, `version`, `superseded_by`. For a catalog row also `key`, `also_for`, `needs`, `phase`, `route`, `text_tier` | Retired, never deleted |
| `knowledge_sources` | New, 16 §4 | Platform | One source of one item | Address, publisher, `source_kind`, the source's own date, the date it was read, whether the page was opened, a short quote | |
| `knowledge_versions` | New, 16 §4 | Platform | One version of one item | The diff, the proposal that made it | |
| `knowledge_support` | New, 16 §4 | Platform | For one item, how many organizations' results support or contradict it | Each organization only as a hash salted per item, so it is counted once and cannot be named | |
| `org_knowledge_prefs` | New, 16 §4 and §6 | Organization | One organization's pin or veto of one item | The product if narrower, the reason, who, when | |
| `org_lessons` | 02 §4, 16 §4 and §7, 21 §20 | Organization | One thing this organization's results taught | `statement`, `scope` (product, organization, proposed for the platform), `state` (`proposed`, `applied`, `waiting_review`, `rejected`, `rolled_back`, `expired`), the evidence references, the prediction to check, the instruction version it made, `shared_payload`, `shared_ref`, `answer_by`, `default_action` (`apply`, or `wait` for a lesson that rests on text from outside), `defaulted_at` | Applied by default when nobody answers by `answer_by` (28 §4). One that keeps waiting expires after 28 days |
| `learning_proposals` | 02 §4, 16 §4 and §10, 21 §21 | Mixed | One proposed change to knowledge or instructions, in the ledger | `kind`, `scope`, where it came from, the diff, the evidence, `eval_run_id`, `state` (`proposed`, `comparing`, `compared`, `approved`, `rejected`, `rolled_back`, `expired`), who decided, when, the version it produced. A proposal for the platform carries no organization | Not decided in 90 days: it expires (21 §21) |
| `instructions` | 02 §4, 16 §4 and §8, 22 §1.3 | Mixed | One layer of instructions: platform, product-type playbook, organization, product, campaign or role | The layer, its items | |
| `instruction_versions` | 02 §4, 16 §4 and §8 | Mixed | One version of a layer | The author (a person, their coding agent, a lesson, a platform admin), the diff, `state`. For one of an organization's own layers the state is `draft`, `current` or `superseded` (21 §25), and the row keeps the result of its last test on the saved cases | |
| `instruction_cases` | New, 16 §4 and §8 | Organization | One saved case of an organization's test bench | The model task, the frozen inputs, what is expected, who saved it. Private to the organization | |
| `playbook_versions` | New, 27 §22. Used by 16 §11.3 | Platform | One numbered version of one playbook | The product type, `version`, the item versions of its instruction layer and the versions of its catalog rows, `state` (`draft`, `in_evaluation`, `in_shadow`, `live`, `retired`), the `eval_runs` row that it won | Retired, never deleted |
| `evaluations` | 02 §4, 16 §11, [26](26-testing.md) §7 | Platform | A suite of saved cases for one model task | The task, the cases, their tags (`must_pass`, `injection`) | |
| `eval_runs` | 02 §4, 16 §11, 26 §7 | Platform | One comparison of a candidate with the current version | The suite, the candidate, the result. A passing run is what `model.route_set` asks for | |

## 15. Agents, runs and traces

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `agent_types` | 02 §4, [22](22-agent-specs.md) §1.1 and §17 | Platform | One role an agent can have | `operations`, the fixed list it may call, and `safety`, the three flags of 22 §1.5 | |
| `agents` | 02 §4, 22 §17 | Organization | The organization's orchestrator, one supervisor per product, or an own subagent definition | The type, the product for a supervisor, `event_cursor` | |
| `agent_directives` | New, 22 §17 | Product | What the Orchestrator tells one supervisor | `kind` (`budget_share`, `focus`, `hold`, `ask`), a payload, an expiry | |
| `agent_notes` | New, 22 §17 | Organization | One note in the working memory of the Orchestrator or a supervisor, with the editable notes saved from chats | The agent, the version, the author | |
| `runs` | 02 §4, 22 §17, 21 §15 | Organization. A supervisor's runs and its subagents' name a product | One run of an agent | `trigger`, `parent_run_id`, `budget`, `spent`, `state` (`queued`, `running`, `waiting`, `done`, `failed`, `stopped_budget`, `stopped`), the instruction versions and knowledge item versions it used | |
| `run_steps` | 02 §4, 21 §15 | Organization, monthly | One step of a run: a model call, a tool call, a hand-off to a subagent, or a wait | Time, cost, `state` (`running`, `done`, `failed`, `waiting`) | |
| `run_content` | 02 §4, [03](03-agents.md) §8 | Organization, walled | What went into and came out of one step, stored apart from the trace so that levels can be enforced. A candidate's answer in a shadow run is kept here too, beside the live step it copies, and marked as a shadow answer (22 §16.8) | The step, the content | A shadow answer is removed once it is graded, and at the latest when its shadow run ends |
| `chat_threads` | 02 §4, [05](05-apps.md) §5 | Organization, private, walled | One conversation with the orchestrator, a supervisor or a subagent | The owner, whether it is shared, what it is anchored to | |
| `chat_messages` | 02 §4 | Organization, private, walled | One message of a chat thread | | |
| `model_calls` | 02 §4, 22 §16.7 | Mixed, monthly | One call of a model | Organization, run step, task, provider, model, route version and kind, attempt, the five token counts, the cost, milliseconds, the outcome or error, whether it was a shadow call or a batch call. Platform spending carries no organization | |
| `budgets` | 02 §4, 22 §16.7, 23 §16 | Organization | One budget: for the organization, a product, a campaign or an agent, by day or by month. Also the monthly budget for paid reads of one connection (13 §3) | The subject, the period, the amount | |

## 16. Connections, secrets and the browser

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `connections` | 02 §4, 04 §3, 21 §16 | Organization | One connection to a provider | Kind, scopes, where its credential lives, `state` (`connecting`, `healthy`, `degraded`, `lost`, `paused`, `removed`) | |
| `connection_secrets` | New, 24 §8 | Organization, secret, walled | A customer's provider token | The ciphertext, encrypted with the organization's data key, with the row's id and organization bound in | |
| `org_keys` | New, 24 §8 | Organization, secret | One organization's data key, wrapped by the master key | The wrapped key. It is wrapped again when the master key changes, once a year | |
| `vault_entries` | 02 §4, 24 §8 | Organization, secret, walled | One sign-in secret for a cloud browser session, signed-in sessions in the cloud included (D58), sealed to the broker's or a runner's public key. On a runner the platform holds only a label (D47) | A label, the origin, `kind` (`password`, or `totp_seed`, new, D62: an authenticator secret from which the broker computes a sign-in code and types it), when it was set, when it was last used | |
| `browser_profiles` | 02 §4, 24 §10 | Organization, walled | One profile of one account in one place. At most one for an account in each place (D58) | The account, `place` (`cloud`, `runner`), `runner_id` for a runner, `state` (`signing_in`, `ready`, `needs_sign_in`), `signed_in_origins`, and for a cloud profile its file and `wrapped_key` | Removed with its account. A cloud profile's file is in no backup |
| `browser_sessions` | 02 §4, 21 §14 | Organization | One browser session | Its task, its allow-list, `place` and `runner_id`: where it ran (new, D58), `state` (`queued`, `starting`, `running`, `handoff`, `closing`, `finished`, `stopped`, `failed`) | |
| `recordings` | 02 §4, 24 §10 | Organization, walled | The recording of one session. A file in R2, or on the runner | The session, the file | 30 days by default, and the organization can shorten that |
| `handoffs` | 02 §4, 21 §14 | Organization | One step that waits for a person | The session, why, `state` (`open`, `taken`, `returned`, `lapsed`, `cancelled`), `assigned_to` (the member named with `browser.handoff_assign`, if any), when each reminder went out. Nothing a person types in a hand-off is a field of any table. A code that the broker enters itself (D62) opens no hand-off and is a field of no table either | |
| `runners` | 02 §4, 24 §11 | Organization | One enrolled machine | Version, health, last seen | |
| `provider_apps` | 02 §4, 24 §8 | Platform, secret | The platform's own app credentials at one provider: Google, GitHub, X and others | The credential, encrypted with the platform's data key, and quota use. Changed once a year | |
| `provider_keys` | New, 24 §8 | Platform, secret | One model provider's key | The ciphertext, encrypted with the platform's data key. Changed every 90 days | |

## 17. MCP, sessions and events

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `sessions` | 02 §4, 24 §4 | Person | One sign-in of one person in one app | The hash of the session id, the app, the device, last use | Main app: 30 days, or 14 days unused. Admin app: 12 hours, or 1 hour unused |
| `support_sessions` | New, 27 §22. Used by 24 §12 | Platform | One "View as" session | The platform owner's identity, the organization, the typed reason, when it started, `ends_at` (30 minutes later), whether writing was turned on and the reason given for that, how it ended. Each one also writes a row to the customer's own `access_log` (D48) | |
| `mcp_clients` | 02 §4, 24 §5 | Platform. Written by the sign-in flow of each API | One registered MCP client (`api_write: true`) | How it registered, its return address, whether it is verified | A client with no login is removed after 7 days |
| `mcp_logins` | 02 §4, 24 §5, 21 §17 | Mixed (`platform_rows: hidden`) | One approved login of one person's agent, bound to one server and one organization | The person, the client, the level, `state` (`pending`, `active`, `expired`, `ended`, `refused`) | Read only and Operate: 30 days from the last renewal. Administer: 8 hours (D40) |
| `api_tokens` | 02 §4, 24 §5 | Mixed (`platform_rows: hidden`) | One token hash: of a login's access or refresh token, or of a token made for a script | The hash, the server it was issued for, the level, the expiry | An access token 15 minutes. A script's token 90 days at most |
| `mcp_calls` | 02 §4, 24 §5 and §13 | Mixed (`platform_rows: hidden`), log, monthly | One call through a connector, refused ones included | Who, level, client, tool, operation, outcome, milliseconds. No bodies | |
| `events` | 02 §4, [01](01-operations-and-mcp.md) §8, 21 §1 | Mixed (`platform_rows: hidden`), monthly | One change, numbered per organization. Its name is `record.what_happened` | The record's id, the state before and after, who caused it | 14 days |
| `audit_log` | 02 §4, 24 §13 | Mixed (`platform_rows: hidden`), log, monthly | One change: the operation, the record, both identities where there are two, the outcome, the time | Ids and names, never content. A hash of each day's rows is written to R2 each night, so a later change to an old row can be shown | |
| `access_log` | 02 §4, 24 §13 | Organization, log, monthly | One read that deserves a record: an agent reading a repository file or a mail thread, a person watching a recording, a support session, an admin operation that named the customer, a sign-in code read by rule from the connected mailbox ("a sign-in code was read by rule from <sender>", 28 §5) | Who read, what, when | |
| `security_events` | New, 27 §22. Used by 24 §13 | Mixed, log, monthly | One security event | `kind` (`refresh_token_reuse`, `approval_hash_mismatch`, `policy_refusal`, `runner_pass_refused`, `possible_injection`, `standing_release_invalid`, `failed_sign_ins`, `runner_new_address`, `admin_name_public`, `secret_in_log`, `runner_two_connections`, `runner_key_changed`, `runner_release_refused`), the organization where it concerns one, the record's id, when. Ids only, never content | |
| `event_counters` | New, 27 §22. Used by 01 §8 | Organization | Per-organization event sequence counter | `org_id`, next event number, so event numbers keep rising after old events are deleted | |
| `customer_notes` | New, 27 §22. Used by 20 §4 `customer.note_add` | Organization | An internal platform note on a customer organization (no main app route returns it; `api_write: false`, query console isolated via `search_path = pg_catalog`) | `org_id`, author identity, note text, created time | |
| `job_acks` | New, 27 §22. Used by 20 §4 `job.ack` | Platform | Acknowledgement of a failed platform job by staff | job id, acknowledged by, reason, acknowledged time | |
| `venue_requests` | New, 27 §22. Used by 20 §3 `venue.request_add`, `venue.report`, `venue.request_list` | Organization | A customer request to add or update a rulebook venue | `org_id`, requested venue/network, state, answer | |
| `idempotency_keys` | New, 27 §22. Used by 01 §9 | Mixed (`platform_rows: hidden`) | One write that was answered | The key, the caller, the operation, a hash of the body, the stored answer, `expires_at`. Written in the transaction of the write, so the same key with the same body returns the first answer and the same key with another body is refused | 24 hours (**Assumed**) |
| `files` | New, 27 §22. Used by 24 §2 | Mixed (`platform_rows: hidden`) | One file a person can list or download: an export, an upload, a capture, an exported trace | `kind` (`export`, `upload`, `capture`, `trace`), `state` (`preparing`, `ready`, `failed`, `deleted`), its key in R2, size, type, who made it, `expires_at`. A recording and a collector's raw file have their own tables | An export: 7 days (**Assumed**). An upload or a capture: as long as an asset uses it |
| `webhooks` | New, 27 §22. Used by 01 §8 | Organization | One outside address that the organization's events are sent to | The address, the event names, `state` (`active`, `failing`, `paused`), `last_ok_at`, `paused_at`, the last event number that arrived, who made it. Its signing secret is write-only and is a row of `connection_secrets` | |
| `webhook_deliveries` | New, 27 §22. Used by 01 §8 | Organization, log, monthly | One try to deliver one event to one webhook | The webhook, the event's number, the try, the response code, milliseconds, `state` (`delivered`, `retrying`, `failed`). No body: the event is in `events` | 14 days, as `events` |
| `saved_queries` | New, 27 §22. Used by 18b, `Data` | Organization | One query of the query console, saved under a name | The name, the text, who saved it. Text only: a saved query holds no result | |
| `query_runs` | New, 27 §22. Used by 18b, `Data` | Organization, log | One run of a query by one person | Who, when, the text, the rows returned, milliseconds. No result. Each person reads their own history | 90 days (**Assumed**) |
| `export_schedules` | New, 27 §22. Used by 18b, `Data` | Organization | One export that repeats | What it holds, how often, the last and the next run, who set it. Each run is a row of `files` | |
| `trace_destinations` | New, 27 §22. Used by 18b, `Data` | Organization | The standing outside address that the organization's traces are sent to. One row at most | The address, what is carried, when its header was set. The header is write-only and is a row of `connection_secrets` | |

The platform's own changes are rows of `audit_log` too, shown on AdminRecords.

## 18. Operations of the platform

| Table | Owned by | Wall | One row is | Key fields | Kept |
|---|---|---|---|---|---|
| `ai_providers` | 02 §4, 22 §16.1 | Platform | One model provider | Whether it is enabled (`provider.disable`). Its key is in `provider_keys` | |
| `models` | 02 §4, 22 §16.1 | Platform | One model of one provider | The tier, and `capabilities`: tools, structured output, images, prompt caching, context size, effort levels, embeddings, batch | |
| `model_routes` | 02 §4, 22 §16.4 | Mixed. Only the platform team writes it | One version of the route of one model task | `task`, `org_id`, empty for the platform's route, `kind` (`fixed`, `rule`, `decision`), `pairs`, `rules`, `deadline_ms`, `retries`, `version`, `active`, `draft` (kept with `model.route_draft_save`: it serves nothing until `model.route_set`), `changed_by`, `note`, `is_starting_guess` | Every change is a new version, and an older one can be made active again |
| `prices` | 02 §4, 22 §16.7 | Platform | The price of one kind of token of one model from one date | The start date, the size step, the price in millionths of a dollar | A new price is a new row, so the ledger can be computed again |
| `shadow_runs` | New, 22 §16.8 and §17 | Platform | One trial of a candidate route, or of a candidate instruction version, beside the live one (`api_write: true`) | The task, the candidate, the share of live calls, the ceiling on cost, the end date | A shadow runs for 7 days at most (16 §11.3) |
| `shadow_calls` | New, 22 §16.8 and §17 | Platform | One sampled live call, sent again to the candidate (`api_write: true`) | The `model_calls` rows of the live call and of the candidate's call, the grade (first, second or same), the difference in cost and time. No text: the candidate's answer is behind the organization's wall, in `run_content` (§15) | |
| `feature_switches` | 02 §4. The kill switches from 25 §12 | Platform | One switch, for everyone or for one organization. The platform's kill switches are rows here: `kill.outbound`, `kill.org_agents`, `kill.browser`, `read_only` and `mcp`. So is a suspension of one organization's sending, or of the organization (`abuse.sending_suspend`, `abuse.suspend`), and the platform's stop on one mailbox (`abuse.mailbox_suspend`), which names the mailbox. `cloud_signed_in` (new, D58) is the switch "Signed-in sessions in the cloud", per organization, on for the internal one | The switch, the organization if any, its state, who set it and when | |
| `plan_limits` | 02 §4 | Platform | One limit of one plan, or of one organization above or below its plan | The limit, the value | |
| `abuse_flags` | New, 27 §22. Used by 23 §18 | Organization (`org_id not null`, `shape_org`) | One flag raised on one organization | The organization, the kind (bounces, complaints, outbound volume, two mailboxes paused at once), the counts and the level they passed, `state` (`open`, `resolved`), who closed it and the note. Counts only, never a message | |
| `platform_staff` | New, 27 §22. Used by 24 §12 | Platform | One person of the platform's own team | The identity, the admin role (Support, Scoped, Admin, Owner), the scope of a scoped admin, `state` (`invited`, `active`, `removed`), last sign-in | |
| `platform_approvals` | New, 27 §22. Used by 24 §12 | Platform | One request for a `person` line of the admin registry, such as `customer.delete` | The operation, the organization it names, a hash of the exact input, who asked and why, `state` (`pending`, `approved`, `rejected`, `expired`, `used`), who decided and when. Never content | |
| `platform_settings` | New, 27 §22. Used by 24 §11 | Platform | One setting that holds for the whole platform | The rules for every runner: the oldest release that still gets work, and the timings (`runner.policy_set`). Who changed it and when | |
| `provider_notices` | New, 27 §22. Used by 18b, `AdminAbuse` | Platform | One notice a provider sent about the platform's own sending (`api_write: true`) | The provider, the kind, the date, the organization and mailbox where the notice names one, `state` (`new`, `read`). Never a customer's message | |
| `releases` | New, 27 §22. Used by 25 §6 | Platform | One release of the servers, an app or the runner | `kind` (`server`, `web`, `phone`, `runner`), the commit, the images by digest, the migrations it ran, who and when. For a runner release also its channel, its signature and `state` (`offered`, `withdrawn`) | |

## 19. Fields added to tables that chapter 02 already had

One row for each addition. "Values" means that the field was in the first design and a later
chapter fixed what it may hold.

| Table | Field | Added by | Meaning |
|---|---|---|---|
| `products` | `state` | 21 §2 | From `registered` to `planned`, or `archived` |
| `products` | `key` | 18a §4 | A short key for the product, unique in its organization, used in addresses (`/p/:product`). Set at registration and never changed |
| `products` | `paused`, with who and when | 25 §12 | A product's own pause (`product.pause`). A pause is not a state (21 §1) |
| `organizations` | `billing_ref` | 27 §22, for phase 9 | The organization's customer id at NimerPay. Invoices are not stored: `billing.invoice_list` reads them from there |
| `gui_prefs` | `mode`, `theme` | 20 §3 `gui` | Simple or Power, and day or night. They follow the person to every device |
| `products` | `weekly_minutes` | 08 §2 | The minutes a week the person can give this product. 40 by default |
| `products` | `type`, values | 08 §1 | The six keys of the product types |
| `product_sources` | `pr_paths`, `pr_base_branch` | 09 §3 | The folders a pull request may touch, and the branch it targets |
| `product_sources` | `is_demo` | 11 §3 | Marks a workspace, account or data set as demo data, for the asset rule |
| `product_profile` | `traits` | 08 §1 | Pricing, where it runs, how it is distributed, its licence, and the traits that playbook rows name in `needs` |
| `facts` | `state`, values | 23 §4 | `proposed`, `confirmed`, `rejected`, `retired` |
| `audiences` | `traits`, `roles`, `disqualifiers`, `signals` | 14 §3.1 | What makes a lead fit or not, each checkable against a public fact |
| `plan_items` | mechanism, how we will know, effort | 07 §2 | The three parts of the decision record that the first design lacked |
| `plan_items` | `state`, the value `withdrawn` | 21 §3 | It will not be done, and the reason is kept |
| `plan_items` | `gate_state` | 21 §3 | `open`, `blocked_until` a date, `blocked_on` a named thing, `unknown` |
| `plan_items` | The knowledge items and lessons it rests on | 16 §4 | What links a plan item to what the platform knew |
| `campaigns` | `state`, values | 21 §5 | `proposed`, `active`, `paused`, `finished`, `discarded` |
| `campaigns` | `kind` | 13 §3 | `ongoing` or `launch` |
| `tasks` | `engine`, `plan_item_id` | 07 §3 and §4 | The engine whose kind of work it is, and the plan item that caused it |
| `tasks` | `kind`, values | The task catalog of each engine chapter | §21 |
| `tasks` | `state`, values. `queue_group`, `held_reason`, `remind_at` | 21 §4 | The task machine, the group on `Main`, why it is held, when a snoozed task returns |
| `tasks` | `gates` | 11 §3. Shared with 12 and 13 | The gates copied from the plan item, each `met`, `not_met`, `failed` or `unknown` |
| `drafts` | `state`, values | 21 §6 | The draft machine |
| `drafts` | `fields` | 11 §3 | One value per field, for a place with several fields |
| `draft_versions` | `check_state` | 21 §6 | `checking`, `passed`, `flagged`, `not_run` |
| `draft_versions` | `facts_used`, `open_slots` | 09 §3. Used by 23 §4 | Which facts the text states, and which parts still wait for the person |
| `guardrail_checks` | `result`, values | 21 §7 | `pending`, `pass`, `warn`, `fail`, `not_run`, `overridden`, `stale` |
| `approvals` | `state`, values. `use_by` | 21 §8 | The approval machine, and the last moment an approved payload may be sent |
| `placements` | `state` | 21 §9 | `recorded`, `live`, `not_found`, `removed` |
| `placements` | `pr_number`, `pr_state`, `live_verified_at` | 09 §3 | A pull request is the placement of a change to the site: recorded when opened, `live` when merged and the page was fetched |
| `placements` | `verified_by`, `last_checked_at`, `live_text`, `capture` | 13 §3 | Who saw it live, when it was last looked for, the text as found, a capture of the page |
| `links` | `tag`, form, destination, parameters | 15 §3 and §9 | The tagged link, in its two forms |
| `venues` | `listen_route`, `post_route`, `reply_route`, `text_tier`, `tier_reason`, `self_promotion`, `disclosure_maker`, `disclosure_ai`, `pacing`, `account_gates`, `rules_source` | 13 §3 | The rulebook entry as fields |
| `venues` | `stale_after_hours` | 21 §4. Set per place in 13 §3, which calls it the reply window | How long a conversation there is worth answering. 48 by default |
| `venues` | `fields` | 11 §3 | For a place with several fields: each with its limit and rules |
| `venues` | `tags`, `title_form`, `links_max`, `language` | 23 §7 | What the Rulebook check tests by code |
| `venues` | `browser_rule` | 24 §10. Used by 23 §14 | What the Operator may use on the site, and how a session's allow-list is set |
| `venues` | `last_verified_at`, `verify_every_days`, `verify_state` | 16 §4 | The re-verification cycle |
| `accounts` | `handle`, `created_on`, `karma`, `standing`, `standing_reason`, `is_brand_account` | 13 §3 | The account as read, with dates |
| `accounts` | `github_login` | 12 §3 | A member's GitHub login, so that their pull request on a list is recognised and a reply goes out in their name |
| `connections` | `state`, values | 21 §16 | `connecting`, `healthy`, `degraded`, `lost`, `paused`, `removed` |
| `browser_profiles` | `signed_in_origins` | 24 §10 | The sites this profile is signed in to, which decides when a write needs a `person` release |
| `browser_profiles` | `place`, `runner_id`, `state`, `wrapped_key` | 04 §7.1, 21 §14.1, 24 §8. New with D58 | Where the profile lives, for its whole life. Whether it is ready or needs a sign-in. For a cloud profile, the key of its file, wrapped with the organization's data key |
| `accounts` | `runs_on` | 04 §7.1. New with D58 | Where the account's signed-in sessions run: `runner_first` (the default), `cloud_only`, `runner_only` |
| `browser_sessions` | `place`, `runner_id` | 21 §14.1. New with D58 | Where the session ran. Fixed when it starts |
| `browser_sessions`, `handoffs` | `state`, values | 21 §14 | The session and hand-off machines |
| `leads`, `lead_events`, `sequences`, `sequence_steps`, `mail_threads`, `mail_messages`, `suppression`, `mail_health` | The fields of §12 | 14 §3.1 | The first design left these columns to the migrations |
| `mail_threads` | `state` | 21 §11 | From `awaiting_reply` to `closed` |
| `metric_sources` | `state`, `last_ok_at`, `expires_after_days` | 15 §3 | ok, late, at risk. The last good run. How long the source itself remembers |
| `metric_snapshots` | `withheld`, `fetched_at`, `supersedes` | 15 §3 | A value the source withheld, when it was fetched, and the row a corrected value replaces |
| `samples` | `kind` and the fields of §13 | 15 §3, 10 §3, 09 §3 | One table for AI answers, web ranks and store ranks |
| `samples` | `state`, values | 21 §18 | `planned`, `ok`, `retrying`, `failed`, with a reason |
| `insights`, `revisions` | `state`, values, and the fields of §13 | 21 §19, 15 §3 | The two machines |
| `knowledge_items` | `key`, `also_for`, `needs`, `phase`, `route`, `text_tier` | 08 §1 | What makes an item a row of a playbook's catalog |
| `knowledge_items` | The other fields of §14 | 16 §4 | The item in full |
| `knowledge_items`, `learning_proposals`, `org_lessons` | `state`, values | 21 §20 and §21 | The three machines |
| `org_lessons` | `shared_payload`, `shared_ref` | 16 §4 and §9 | The exact record that left the organization, and the random reference it left under |
| `runs` | `trigger`, `parent_run_id`, `budget`, `spent`, `state` | 22 §17 | What started the run, its parent, its budget |
| `runs` | The instruction versions and knowledge item versions it used | 16 §4 | What links an action back to a lesson |
| `run_steps` | `state` | 21 §15 | `running`, `done`, `failed`, `waiting` |
| `agent_types` | `operations`, `safety` | 22 §17 | The fixed operation list, and the three flags |
| `agents` | `event_cursor` | 22 §17 | The last event an Orchestrator or a supervisor has read |
| `model_routes` | The fields of §18 | 22 §16.4 | A route as versions |
| `model_calls` | The fields of §15 | 22 §16.7 | The cost ledger |
| `org_settings` | `autonomy`, `breakpoints` | 23 §15 | The autonomy table, and the closed list of breakpoints |
| `org_settings` | `agents_paused`, `outbound_paused`, each with who and when | 25 §12 | The organization's two pauses (`org.agents_pause`, `org.outbound_pause`). The platform's own switches are rows of `feature_switches` (§18) |
| `org_settings` | `approver_rule` | 24 §3 | Who may approve a release (D45) |
| `org_settings` | `lesson_review`, `share_lessons` | 16 §4 | Whether a lesson waits for a member, and whether lessons may be offered to the platform |
| `mcp_logins` | `state`, values | 21 §17 | `pending`, `active`, `expired`, `ended`, `refused` |
| `approvals` | `kind`, `standing_approval_id`, `decided_by` | 28 §2.1, 21 §8 | `item`, `standing` or `breakpoint`. The standing approval an item left under. Who approved: empty on a `standing` row, which no person decided one by one |
| `approvals` | `waits_because`, `second_reader`, `second_reader_reason`, `leaves_at` | 21 §8, 23 §12.1 and §12.2 | Why an item waits for a person though a standing approval exists or might. What the second reader said. When a released item may leave: now, after the hold, or at the next free slot under a full cap |
| `plan_items`, `campaigns`, `audiences`, `revisions`, `org_lessons`, `prompt_sets`, and each open question of `product_profile` | `answer_by`, `default_action`, `defaulted_at` | 28 §4, 21 §26 | The time by which an answer is asked: when it was proposed plus `org_settings.default_wait_hours`. What the platform does then: `accept`, `apply`, `release`, `write_without`, or `wait` for a decision that is never taken by default. When it did. `decision.undo` clears `defaulted_at` and sets `default_action` to `wait` |
| `org_settings` | `default_wait_hours`, `backup_person_id` | 28 §4 and §8.2 | How long a decision waits, set with `settings.default_wait_set`. The backup person, set with `settings.backup_person_set` |
| `org_venue_overrides` | `autopost` | 28 §3 | The switch "Let the platform post here as me" for a by-hand site (D60) |
| `accounts` | `code_source` | 28 §5 | Where the platform may take a sign-in code (D62) |
| `vault_entries` | `kind`, the value `totp_seed` | 28 §5, 24 §8 | An authenticator secret. Write-only, like every vault entry |
| `notifications` | `event`, `urgency`, `belongs_to`, `state`, `next_nudge_at`, `snoozed_until`, `snoozed_by`, `acted_at`, `acted_by` | 28 §8, 21 §27 | A notice is now one row for one thing, with its life. Each send is a row of `notification_deliveries` |
| `notification_schedules` | `review_day` | 28 §7 | The day of the person's weekly review |
| `tasks` | `handoff_tries` | 21 §4, 28 §4 | A task whose hand-off lapsed is tried again 3 times at most |
| `products`, `organizations` | `runs_alone_until`, `first_stop_at`, `first_stop`. On `products` also `streams` | 28 §6, 21 §28 | Until when the planned outward work can go on if no person does anything, and what stops first and why. A product's `runs_alone_until` is the earliest date among its running streams, and its `first_stop_at` is the same day. An organization's `first_stop_at` is the earliest date among its products and its `runs_alone_until` the latest. `streams` holds the product's streams: for each its kind of work and place, its date or that it has stopped, why, and who it waits for. Written by the job `runway.compute`, read with `queue.runway_get` |

## 20. Database roles and row-level security

[02-data-model.md](02-data-model.md) §1 sets the rule and [24-security.md](24-security.md) §2
gives the detail. The tests are in [26-testing.md](26-testing.md) §5.

| Role | Used by | May |
|---|---|---|
| `superseo_owner` | Migrations only | Owns the tables. Never used while serving |
| `superseo_api` | `api`, and `worker` for route calls and an organization's jobs | Read and write under the policies. It cannot bypass them and owns nothing |
| `superseo_admin` | `admin api` | Platform tables. Customer tables only where an admin route exists. No grant at all on the walled tables |
| `superseo_system` | The event dispatcher, partition upkeep, deleting what is past its kept-for period | A short list of functions written by the owner role |
| `superseo_backup` | The nightly backup job | Reads everything, writes nothing |

- Each request runs in one transaction that first sets the caller: `app.caller_kind`,
  `app.identity_id`, `app.app`, `app.org_id`, `app.role`, and for a platform agent
  `app.agent_type`, `app.run_id` and `app.product_id`. The settings last for that transaction
  only.
- Every customer table has row-level security enabled and forced, and carries `org_id` itself.
  The policy is one line. With no organization set, nothing matches.
- `chat_threads` and `chat_messages` add a second condition: the caller owns the thread, or
  it was shared.
- The walled tables of 24 §2 are `mail_threads`, `mail_messages`, `sequence_messages`,
  `lead_people`, `chat_threads`, `chat_messages`, `run_content`, `vault_entries`,
  `connection_secrets`, `browser_profiles` and `recordings`.
- Every table is listed in the table-to-shape map, `services/db/tenancy-map.ts`, with one of
  the shapes `org`, `org_private`, `platform`, `secret`, `log` or `person`. A table that is
  missing from the map fails the build. The tables of chapter 28 have the shapes `org`
  (`standing_approvals`, `weekly_reviews`), `log` (`notification_deliveries`) and `platform`
  (`notification_rules`). None of them is on the walled list. The admin app shows standing
  approvals as counts by kind and state for each organization, and no admin route returns
  the example drafts of one or the text of an item that left under it.
- `person` is a sixth shape, **new** here, for a table that belongs to one person and to no
  organization: `identities`, `sessions`, `gui_prefs` and `devices`. Its policy is one line:
  the row's identity equals `app.identity_id`. A "View as" session is not a row of
  `sessions`: it has its own platform table, `support_sessions` (§17).

## 21. Keys that are kept in fields

Six kinds of name are written with a dot and are not operations. Each has one owner.

| Kind | Form | Example | Kept in | The list is in |
|---|---|---|---|---|
| Task kind | `<engine key>.<kind>` | `search.page_refresh` | `tasks.kind`. The part before the dot is `tasks.engine` | The task catalog of each engine chapter, below |
| Playbook row | `<playbook>.<row>` | `store.reviews` | `knowledge_items.key` | [08-playbooks.md](08-playbooks.md) §3 to §9 |
| Model task | `<agent>.<task>` | `analyst.read_answer` | `model_routes.task`, `model_calls` | [22-agent-specs.md](22-agent-specs.md) §16.3 |
| Event | `<record>.<what happened>` | `approval.approved` | `events` | [21-state-machines.md](21-state-machines.md), the Event column of each machine |
| Metric | `<source>.<measure>` | `search.clicks` | `metric_defs.key`, `metric_snapshots` | [15-measurement.md](15-measurement.md) §7 |
| Job kind | `<area>.<what it does>` | `notify.send` | The worker's task list. No table holds it | [21-state-machines.md](21-state-machines.md) §28 |

The engine keys are those of [07-blueprint.md](07-blueprint.md) §4. A playbook's prefix is not
an engine key: the row `store.reviews` asks for tasks of the kind `stores.review_reply`, and
the row `oss.lists` for `oss.list_submission`. One name is used twice on purpose:
`placement.live` is an event in chapter 21 and a metric in chapter 15, and both say that a
placement was seen live.

The values of `tasks.kind`:

| Engine key | Kinds | Defined in |
|---|---|---|
| `search` | `search.connect`, `search.site_fix`, `search.page_new`, `search.guide_new`, `search.comparison_page`, `search.free_tool`, `search.page_set_pilot`, `search.page_set_expand`, `search.page_refresh`, `search.page_merge`, `search.section_prune`, `search.page_translate`, `search.journalist_request`, `search.data_study`, `search.mention_reclaim` | 09 §6 |
| `answers` | `answers.prompt_set_release`, `answers.crawler_access`, `answers.facts_page`, `answers.listing_fix`, `answers.author_ask`, `answers.review_request`, `answers.demo_video`, `answers.description_fix`, `answers.agent_docs_fix`, `answers.agent_install_fix`, `answers.agent_directory_submission` | 10 §6 |
| `stores` | `stores.connect`, `stores.listing_change`, `stores.listing_locale`, `stores.asset_capture`, `stores.listing_experiment`, `stores.experiment_read`, `stores.review_reply`, `stores.store_event`, `stores.featuring_nomination`, `stores.custom_page`, `stores.marketplace_entry`, `stores.store_code_fix`, `stores.console_read` | 11 §6 |
| `oss` | `oss.connect`, `oss.repo_fix`, `oss.repo_settings`, `oss.release_notes`, `oss.install_path`, `oss.install_test`, `oss.list_submission`, `oss.issue_reply`, `oss.first_issues`, `oss.docs_page`, `oss.registry_listing` | 12 §6 |
| `communities` | `communities.community_reply`, `communities.community_post`, `communities.thread_reply`, `communities.launch_post`, `communities.take_part`, `communities.account_setup`, `communities.venue_review`, `communities.directory_submission`, `communities.listening_setup`, `communities.standing_check` | 13 §6 |
| `outreach` | `outreach.audience`, `outreach.mailbox_setup`, `outreach.list_review`, `outreach.release`, `outreach.reply`, `outreach.unsorted`, `outreach.offer`, `outreach.challenge`, `outreach.outcome`, `outreach.reconnect` | 14 §10 |
| `measure` | `measure.connect`, `measure.repair`, `measure.handoff`, `measure.enter`, `measure.reading` | 15 §13 |
| `knowledge` | `knowledge.lesson_review`, `knowledge.lesson_rollback`, `knowledge.replan`, `knowledge.override_review` | 16 §15 |

A kind belongs to the engine on whose surface the work happens, even when another engine's
plan asks for it. So the search and answers engines ask for
`communities.directory_submission`, and the answers engine asks for
`communities.community_reply`, `oss.repo_fix`, `oss.registry_listing` and
`oss.list_submission`. One task is made.

## 22. Records that were missing, and how each was settled

Twenty-three records that a chapter plainly needed and that no chapter had named. Each is settled
here, as **Proposed**, and has moved into its area above. This chapter owns the new tables
until the chapter that uses one takes it over. The numbers are kept, because other chapters
point to them.

| # | What was missing | Settled as | Where it is now | Said in |
|---|---|---|---|---|
| 1 | The shape of a table that belongs to a person and to no organization: `identities`, `sessions`, `gui_prefs`, `devices` | A sixth shape, `person`: the row's identity equals the caller's | §1, §20 | 24 §2, 26 §5 |
| 2 | Behind which wall a shadow call's stored answer sits | Behind the organization's. The answer is a row of `run_content`. `shadow_calls` is a platform table that holds the two calls and the grade, and no text | §15, §18 | 22 §16.8 |
| 3 | Invitations | `invitations`, an organization table | §2 | 24 §4 |
| 4 | Exports and uploaded files | `files`, one table of files per organization, with kind, state and a kept-for period | §17 | 24 §2 |
| 5 | Webhooks and their deliveries | `webhooks` and `webhook_deliveries`. The signing secret is a row of `connection_secrets` | §17 | 01 §8 |
| 6 | A person's notification switches | `notification_prefs`, per person and organization | §2 | 05 §6 |
| 7 | Where the pauses and the kill switches are stored | Fields of `org_settings` and `products` for an organization's own pauses. Rows of `feature_switches` for the platform's switches and suspensions | §18, §19 | 25 §12 |
| 8 | Abuse flags | `abuse_flags`, an organization table (`org_id not null`, `shape_org`) readable by all admins and written by the admin API (`apiWrite: false`) plus the narrow `SECURITY DEFINER` function `app.raise_abuse_flag` used by mail sync | §18 | 23 §18 |
| 9 | "View as" sessions with their typed reason | `support_sessions`, a platform table. Each session also writes to the customer's `access_log` | §17 | 24 §12 |
| 10 | Releases of the apps, the servers and the runner | `releases`, a platform table | §18 | 25 §6 |
| 11 | Playbook versions | `playbook_versions`, a platform table | §14 | 16 §11.3, 21 §25 |
| 12 | The tracked terms of a store listing | Rows of `tracked_queries` with the store as `engine`. No new table | §7 | 11 §5.2 |
| 13 | Idempotency keys of writes | `idempotency_keys`, a mixed table (`platform_rows: hidden`) in PostgreSQL, so that the key is stored in the transaction of the write | §17 | 01 §9 |
| 14 | The token of an opt-out link | `opt_out_tokens`, a table of its own, so that a link still works after its lead was deleted | §12 | 14 §7 |
| 15 | Security events | `security_events`, a log table of its own. `audit_log` stays a log of changes only | §17 | 24 §13 |
| 16 | Invoices | No table. They stay at NimerPay and are read from there (D47). The organization keeps only its customer id there, `organizations.billing_ref` | §19 | 20 §3, `billing` |
| 17 | A person's quiet hours and digest time | `notification_schedules`, per person and organization | §2 | 05 §6 |
| 18 | Saved queries, the history of queries run, exports that repeat, and the standing destination for traces | `saved_queries`, `query_runs`, `export_schedules` and `trace_destinations`. The destination's header is a row of `connection_secrets` | §17 | 18b, `Data` |
| 19 | The platform's own team | `platform_staff`, a platform table | §18 | 24 §12 |
| 20 | Requests for a `person` line of the admin registry | `platform_approvals`, a platform table. An organization's `approvals` hold no platform request | §18 | 24 §12 |
| 21 | The rules that hold for every runner | A row of `platform_settings` | §18 | 24 §11 |
| 22 | Notices from providers about the platform's own sending | `provider_notices`, a platform table of dates and kinds | §18 | 18b, `AdminAbuse` |
| 23 | That a person held their weekly review of one week, and when | `weekly_reviews`, per person and organization. `weekly.close` needs a record to write | §2 | 28 §7 |

Nothing in this list is left for the owner. Each point follows from a rule that already
stands: the walls of [02-data-model.md](02-data-model.md) §3, support access shown in the
customer's access log (D48), and billing through NimerPay (D47). Three periods are
**Assumed** and are tuned when the system runs: 7 days for an open invitation and for an
export file, and 24 hours for an idempotency key. Rows 17 to 22 came with the operations
that the screens of chapter 18b needed ([18b-screens-control-and-admin.md](18b-screens-control-and-admin.md) §7).
A fourth period is **Assumed** with them: 90 days for the history of queries run. Row 23
came with [28-running-alone.md](28-running-alone.md). The three tables that chapter names
itself, `standing_approvals`, `notification_rules` and `notification_deliveries`, are owned
by it and are not in this list. A fifth period is **Assumed** there: 90 days for a row of
`notification_deliveries`.

## 23. Names that were settled

Where two chapters named one thing differently, the owning chapter's name was kept and the
other chapter was changed in place.

| Thing | Was | Is now | Changed in |
|---|---|---|---|
| A task kind | A bare word in chapters 09 to 13, such as `page_refresh` | `<engine key>.<kind>`, such as `search.page_refresh`, as chapters 14 to 16 already wrote it | §6 of chapters 09 to 13, and wherever they use a kind |
| The task to connect a source | `search_connect`, `store_connect`, `oss_connect` | `search.connect`, `stores.connect`, `oss.connect`, beside `measure.connect`. Where an engine has its own, that one task is made | 09 §6, 11 §6 and §12, 12 §6, 15 §13 |
| A directory listing | `directory_listing` in 09, `source_listing` in 10, `directory_submission` in 13 | `communities.directory_submission` | 09 §6, 10 §6, 13 §6 |
| An answer in a thread that AI answers cite | `cited_thread_answer` in 10, `community_reply` in 13 | `communities.community_reply` | 10 §6, 13 §6 |
| A brief for a curated list | `agent_curated_list` in 10, `list_submission` in 12 | `oss.list_submission` | 10 §6, 12 §6 |
| An entry in a registry agents use | `agent_registry_listing` in 10, `registry_listing` in 12 | `oss.registry_listing` | 10 §6, 12 §6 |
| A repository fix after an audit or a trial | `agent_readme_fix` and `agent_trial_fix` in 10, `repo_fix` in 12 | `oss.repo_fix` | 10 §6, 12 §6 |
| A playbook row and a task kind | Both called a task kind | A row has a key with the playbook's prefix (`store.reviews`). A task has a kind with the engine's key (`stores.review_reply`) | 08 §3, 12 §6 |
| The state of one gate of a task | `open`, `met`, `failed`, `unknown` | `met`, `not_met`, `failed`, `unknown`. `open` stays the word of `plan_items.gate_state`, where it means that nothing blocks | 11 §3, 21 §4 |
| The states of a plan item | Five in 07 | Six, with `withdrawn` | 07 §2 |
| The kinds of lead | Four in 02, 07 and 22 | The eight of 14 §3.2 | 02 §4, 07 §2, 22 §11 |
| What an answer cited and named | Fields of `samples` in 15 | Rows of `answer_citations` and `answer_mentions`, as 10 has it | 15 §3 |
| The walled tables | 24 §2 left out two that 14 §3.1 walls | `sequence_messages` and `lead_people` are on the list | 24 §2 |
| Model tasks | `analyst.read_answer`, `orchestrator.generalize` and `guard.asset` were used in 10, 16 and 11 and not listed | Listed in 22 §16.3, each with a suite in 26 §7.3 | 22 §16.3, 26 §7.3 |
| States with no machine | Sixteen records kept their states only in an engine chapter | Listed in 21 §25, with the owner of each | 21 §25 |
| The key of a product in an address | A new field proposed in 18a §4 | `products.key` | 02 §4, §3 and §19 here |
| A person's mode and theme | Kept on the device | `gui_prefs.mode` and `gui_prefs.theme`, read and set with `gui.prefs_get` and `gui.prefs_set` | 02 §4, §2 and §19 here, 20 §3 |
| The return of a snoozed task, and the reminder of a by-hand task | No event | `task.due`, raised by the sweep. No state changes | 21 §4 |
| An organization's override for a venue | `venue_overrides` in 28 §3 | `org_venue_overrides`, as 02 and 13 have it. The new field is `org_venue_overrides.autopost` | 28 §3 |
| A notice | One row of `notifications` for each person and channel | One row of `notifications` for each notice. Each send to one person on one channel is a row of `notification_deliveries` | §2 and §19 here |
| Where an account's sign-in codes come from | "`none`, `authenticator`, `mailbox_rule`, or both" in 28 §5 | `accounts.code_source` with the four values `none`, `authenticator`, `mailbox_rule`, `both` | §6 here, 20 §3 `account` |
| Who approved | "Who approved" in plain words | `approvals.decided_by`, as 28 §2.1 names it | §5 here |

Three names were marked new by more than one chapter and are one thing each:
`audit_findings` (defined in 09 §3, named in 22 §17), `opportunities` (defined in 13 §3, named
in 22 §17), and `tasks.gates` with `task.gate_check` (defined in 11, shared with 12 and 13).
`draft_versions.facts_used` is defined in 09 §3 and used by 23 §4.
`venues.stale_after_hours` is new in 21 §4, and 13 calls it the reply window.
