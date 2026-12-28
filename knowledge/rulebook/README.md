# The rulebook

What each place on the web allows, one file for each place. Chapter 13 section 5.12 says what an entry is for, and
chapter 27 names its fields. `services/db/seed/60_rulebook.ts` puts each file that is missing into the table `venues`.

## Files

`<network>/_network.json` is the entry of a site, a store, a list of mails or an answer engine.
`<network>/<community>.json` is a place inside it: a subreddit, a server, a repository, a kind of recipient. A `/` in
the name of a community is written `__`, so `r/macapps` is `reddit/r__macapps.json`.

The names of the fields are the columns of `venues`. A field that is left out was not read. It is never guessed:
an account limit that a place keeps to itself is the word `unknown`, and a place whose rules nobody read is
`unverified`, and has a `self_promotion` only where something was heard of it.

| Field | What it holds |
|---|---|
| `rules` | Each rule with the page it was read on. Words between “ and ” are the place's own, the rest is ours |
| `rules_source` | `own_page`, or `third_party` where only others told what the place says, an extract in a search result among them |
| `works_there`, `gets_removed` | In our words, what follows from the rules above and from the chapters. They are advice and no quotes of the place |
| `tier_reason` | The rule that the text tier rests on, quoted where there is one |
| `verify_state`, `last_verified_at` | `verified` with the day on which the rules were read, or `unverified` with none. What was seen only in a search result was not read. An unverified place keeps what was heard about it in `rules`, and the platform is stricter there |
| `verify_every_days` | 30 where a person posts by hand, and for each entry of a provider with a dated change ahead (`datedChanges`), 90 elsewhere |
| `pacing` | Only what the place or the design says beside the platform's defaults (13 section 5.5) |
| `fields` | For a store, a form or a mail: each field with its limits. Those of the stores are the ones of `storeListingRules` |
| `browser_rule` | What the browser may do there. `may_write` is on only where the design has the browser write: the prompts of an answer engine, a form with no sign-in, and the four sites below, where nothing is written before an admin turned the switch on |
| `hosts` | The hosts an address of the place is on. A host is in one network only, since an address is found by it. A community without hosts has those of its network |

`browser_rule.hosts` has the sign-in pages of an answer engine too, because a sign-in session opens these addresses and no
other (04 section 7.1). A sign-in host such as accounts.google.com serves many places, so it is never in `hosts`.

`disclosure_ai` is about help by AI with the text that goes out. What a place asks about AI in the making of a product is a
rule in `rules`.

`own_site` and `email` are `verified` with no day: their rules are the design's own, so there is no page to read
again.

A site for which "Let the platform post here as me" exists (13 section 5.13) has `automation_rule`,
`automation_rule_read_on` and `account_risk`: Reddit, Hacker News, X and Product Hunt. `own_site` is the only
network whose `post_route` is `pull_request`.

## The words of `directory_kind`

A standing approval names a kind of directory, so the words are a closed list, which `60_rulebook.ts` holds. The seed refuses another word. A place
that is no directory has none.

| Word | A place that lists |
|---|---|
| `startup_directory` | New companies and products |
| `launch_site` | Products by the day or the week of their launch |
| `software_directory` | Software of every kind, with alternatives |
| `review_site` | Software with reviews of its customers |
| `app_directory` | Apps for Apple's systems |
| `download_site` | Programs to download |
| `audio_plugin_database` | Plugins for music software |
| `assistant_directory` | Plugins and connectors of an AI assistant |
| `marketplace` | Products that it sells itself, after it chose them |

## Changing it

Add a file for a new place, or correct one, and run

```
pnpm --filter @superseo/db test seed-rulebook
```

A file is read once in each database, when its place is not there yet. **A change of a file does not reach a
place that a database has already**: from then on the entry belongs to the platform's team, who change it in the
admin app, and the checks by date read its pages again. So a correction that must reach a running platform is made
there, and here as well for the next new database.
