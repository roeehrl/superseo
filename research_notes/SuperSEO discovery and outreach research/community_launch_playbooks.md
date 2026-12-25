# Community and launch playbooks for small software studios (state as of 2026-12-25)

Reading notes for the report writer:

- "Official" means the platform's own page, read on 2026-12-25. "Third-party" means a founder, vendor or blog; vendors that sell a related tool are flagged.
- "Snippet only" means the figure came from a search-result summary and the page itself could not be opened (403, 404 or blocked). Treat those as leads to re-verify.
- reddit.com, redditinc.com and stackoverflow.com could not be opened from this environment. Reddit's Help Center (support.reddithelp.com) could, so site-wide Reddit rules below are from the Help Center; individual subreddit rules are from third-party databases.
- Legal questions are out of scope and were not researched.

---

## 1. Reddit: site-wide spam rules, subreddit rule patterns, 2025–2026 changes, AI-content rules, Reddit's business tools, finding request threads, shadow bans

### Takeaway
Reddit's site-wide rule has no numeric self-promotion ratio any more: it bans "repeated or unsolicited" mass engagement and leaves the real decision to each subreddit's moderators, most of whom ban or restrict promotion. In 2025–2026 Reddit added human verification for bot-like accounts, an AI-disclosure line in its manipulated-content policy, a strict policy on automated posting, and free Reddit Pro keyword monitoring, while large technical subreddits (r/programming, r/opensource) moved against AI-made projects and posts.

### Cited Findings

**Site-wide rules (official)**
- Spam is defined as "repeated or unsolicited actions (whether automated or manual) that negatively affect users, communities, and/or Reddit itself". Listed violations include "Mass-posting repetitive content for the purpose of exposure or financial gain", mass unsolicited chat or private messages, and "Using tools (e.g., bots, generative AI tools) that may break Reddit or facilitate the proliferation of spam". Page shows "Updated 1 month ago" (about November 2026) — [Reddit Help: Spam](https://support.reddithelp.com/hc/en-us/articles/360043504051-Spam)
- Listed examples of violations include "Programming a bot that continuously promotes specific products or services within a community or across many communities" and "Repeatedly posting unrelated/off-topic/link-farmed content" — [Reddit Help: Spam](https://support.reddithelp.com/hc/en-us/articles/360043504051-Spam)
- Guidance to avoid the spam label: "Post authentic content into communities where you have a personal interest"; "If your contributions to Reddit consist primarily of links to a business that you run, own, or otherwise benefit from, please be thoughtful about the frequency of posting, or consider advertising"; and "community moderators adjudicate what constitutes unwanted/spammy content in their communities". The page contains no 9:1 or 10% ratio — [Reddit Help: Spam](https://support.reddithelp.com/hc/en-us/articles/360043504051-Spam)
- Vote manipulation is banned "whether manual, programmatic, or otherwise", including "Engaging in coordinated voting with an organized group of people (or bots) to target a specific post". "Community disruption" includes "Being repeatedly reported for violating community rules across several communities" and "Being banned across several communities dealing with the same topics". Using other accounts to get round a community ban is ban evasion — [Reddit Help: Disrupting Communities](https://support.reddithelp.com/hc/en-us/articles/360043066412-Disrupting-Communities)
- A "Brand Affiliate" tag exists for users "who need to identify their posts or comments as incentivized or having commercial intent" (page updated about October 2026) — [Reddit Help: brand affiliate tag](https://support.reddithelp.com/hc/en-us/articles/23972085214484-What-s-a-brand-affiliate-tag)

**AI-written content (official, plus reporting)**
- Reddit's policy text: "Content created or modified using generative AI technologies is generally allowed on Reddit – subject to each community's specific rules and the Reddit Rules." It prohibits AI-generated content "that presents itself as human-generated" and says "be transparent and include a tag (or other form of indication) disclosing that the content was generated or modified by AI" (page updated about November 2026; Help Center index date September 12, 2025) — [Reddit Help: Manipulated Content and Misleading Behavior](https://support.reddithelp.com/hc/en-us/articles/41180423371156-Manipulated-Content-and-Misleading-Behavior)
- TechCrunch's report of the March 25, 2026 announcement says using AI to write posts or comments does not violate Reddit's policies, while moderators may set their own rules. This reads more permissively than the Help Center line above; both are current — [TechCrunch, 2026-03-25](https://techcrunch.com/2026/03/25/reddit-bots-new-human-verification-requirements)

**2025–2026 platform changes**
- March 25, 2026: Reddit announced an "[App]" label for permitted automated accounts, human verification for accounts that look automated (triggers include "how quickly an account writes or posts content"; methods include passkeys, third-party biometrics, World ID, and government ID only where local rules require), and said it removes about 100,000 accounts per day. Verification is not site-wide. Accounts that fail may be restricted — [TechCrunch, 2026-03-25](https://techcrunch.com/2026/03/25/reddit-bots-new-human-verification-requirements)
- Responsible Builder Policy (first indexed October 28, 2025; page shows "Updated 8 days ago", about December 17, 2026): it "applies to everyone ... accessing or interacting with Reddit's services, whether by automated or other means". "Programmatic activity outside of Devvit is strictly limited to explicitly approved use cases." Any automated workflow is prohibited from "Engaging in spamming activity through automated posts, comments, or direct messages. This includes posting identical or substantially similar content across subreddits." App accounts must be labelled and not mixed-use — [Reddit Help: Responsible Builder Policy](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy)
- Subreddit AI rules were rare but growing: a Cornell-led study of subreddit rules found AI rules more than doubled in a year, are more common in large communities, and mostly target quality and authenticity (snippet only; study data ends November 2024) — [arXiv 2410.11698](https://arxiv.org/abs/2410.11698)
- r/programming (over 6 million members) announced a trial ban on LLM content on April 1, 2026 covering posts about LLMs, "how I use AI to code" articles, benchmarks and AI tool comparisons; third-party, dated April 22, 2026 — [dev.to, 2026-04-22](https://dev.to/alanwest/rprogramming-just-banned-all-llm-posts-the-backlash-against-ai-slop-hit-critical-mass-knc). One aggregator reports the ban was later replaced by quality and relevance rules whose details are unpublished (single source, snippet only) — [aiweekly](https://aiweekly.co/alerts/rprogramming-replaces-ai-ban-with-quality-rules)
- r/opensource (rules announced the weekend before October 26, 2026): bars any project that "uses AI, is made by AI, or is intended for AI"; requires the project to be at least a year old, actively maintained, OSI-licensed, with "subjectively 3+" contributors; requires the poster's Reddit account to be at least a year old with "significant Reddit contributions"; asking for an exception after a rejection earns a permanent ban; non-English speakers are told to "find a different community". A maintainer of a nine-year-old, 300-star solo package reported no longer qualifying — [Help Net Security, 2026-10-26](https://helpnetsecurity.com/2026/10/26/reddit-r-opensource-ai-ban)

**Subreddit rule patterns (third-party databases; verify each sidebar before posting)**
- A July 13, 2026 review of 49 subreddits that founders commonly pitch found 39% ban self-promotion outright, 22% limit it, 37% decide case by case (usually a relevant reply or a weekly thread) and 2% (r/SideProject only) openly welcome it; 24 of the 49 had to be reclassified after reading the live rules, "almost always toward stricter". Vendor source (sells a Reddit tool) — [OneUp, 2026-07-13](https://oneup.today/blog/reddit-selfpromo-rules-study-2026)
- Examples from that review: r/Entrepreneur's rule reads "Do not use this community to sell, promote, recruit, hire"; r/marketing states a "zero tolerance policy to Advertising, Self-Promotion, and Spam"; r/devops, r/Notion, r/smallbusiness and r/EtsySellers confine promotion to a weekly thread — [OneUp, 2026-07-13](https://oneup.today/blog/reddit-selfpromo-rules-study-2026)
- A November 8, 2026 reading of 99 subreddits: r/SaaS allows a brand mention with disclosed affiliation, capped at 1 mention or 3 links per 60 days, no affiliate links, no selling by DM; r/startups and r/Entrepreneur route promotion to a stickied thread; r/indiehackers allows one self-promotion post under a specific flair; r/smallbusiness allows a brand mention in a relevant reply but no links. Only 7 of 95 communities publish a numeric karma or account-age gate, so most gates are unpublished AutoModerator settings — [Citenzo, 2026-11-08](https://citenzo.com/tools/reddit-self-promotion-rules/)
- r/macapps and r/iosapps (aggregator, snippet only): developer posts limited to once per 30 days per developer, relationship to the app must be disclosed, about 10 subreddit karma needed, otherwise use the monthly megathread — [LeadsRover](https://leadsrover.io/subreddits/r/macapps)

**How filtering and "shadow bans" work**
- Every account has a Contributor Quality Score "based on a host of signals including past actions taken on a user's account, network and location signals, and steps a user has taken to secure their account (e.g. email verification)", sorted into five tiers (Highest to Lowest); moderators can filter on it in AutoModerator together with karma (page updated about October 2026) — [Reddit Help: Contributor Quality Score](https://support.reddithelp.com/hc/en-us/articles/19023371170196-What-is-the-Contributor-Quality-Score)
- The optional Reputation filter holds content from "potential spammers", accounts "likely to have content removed" or "unestablished accounts", and "does not filter based on the post content, but instead on the user behavior of the account posting" — [Reddit Help: Reputation filter](https://support.reddithelp.com/hc/en-us/articles/27441485903124-Reputation-filter)
- Reddit replaced shadow bans with visible suspensions in November 2015 "for the vast majority of real humans", and did not rule out using shadow bans in future — [Search Engine Journal, 2015-11-11](https://www.searchenginejournal.com/reddit-finally-ends-shadowbans-replaces-account-suspensions/144902/)
- Third-party description of today's practice: silent site-wide filtering still hits accounts flagged for spam; factors named are account age, link and comment karma per subreddit, and email verification; a post hidden in one subreddit only is a moderator or AutoModerator action with no admin appeal. Vendor help page, undated — [Postpone help](https://help.postpone.app/platforms/reddit/spam-suspensions-and-shadowbans)

**Reddit's own tools for businesses**
- Reddit Pro is "a free suite of organic business tools", in beta, for "eligible businesses and organizations", in English-speaking countries; it is "not a paid advertising tool" — [Reddit Help: What is Reddit Pro?](https://support.reddithelp.com/hc/en-us/articles/24368510335892-What-is-Reddit-Pro)
- Its Trends tab monitors keywords "to see where, when, and how they're being discussed", lists posts and comments mentioning the keyword, the communities talking about it, related keywords, and an AI-generated summary of top discussions; "smart keywords" add conversation volume (index date March 26, 2026) — [Reddit Help: Reddit Pro Trends](https://support.reddithelp.com/hc/en-us/articles/47619216411284-Reddit-Pro-Feature-Trends)
- May 2025 additions: suggested profile bios and pinning community posts or comments about the business to the profile — [TechCrunch, 2025-05-08](https://techcrunch.com/2025/05/08/reddit-intros-new-profile-tools-for-business-customers). Publisher tools ("community snapshots" with each subreddit's rules and activity, verification checkmark) reported April 1, 2026 (snippet only) — [Press Gazette, 2026-04-01](https://pressgazette.co.uk/platforms/reddit-says-publisher-post-views-up-46-after-pro-tools-rollout/)

**Evidence on results**
- One tracked B2B launch (January 2026): two subreddit posts brought 1,610 visits, 84 trial signups and 11 paid customers in 30 days; Reddit had the fewest signups of three channels but the best signup-to-paid rate (13.1% versus 6.1% for Product Hunt and 3.6% for Hacker News). Published September 1, 2026 by a vendor, no named author — [welaunch.sh, 2026-09-01](https://www.welaunch.sh/blog/launch-teardown-2026-we-tracked-one-product-across-product-hunt-reddit-and-hacke)

### Inferences
- The binding constraint is the subreddit, not the site: the same account and text can be fine in one community and removed in the next, and most gates are invisible. A per-subreddit rule record with a "last checked" date is a precondition for drafting anything.
- Reddit's own wording now makes three things risky regardless of subreddit: the same or near-same text across subreddits, an account whose history is mostly links to one business, and AI text presented as human-written. Replies written for one thread, from an account with other activity, that state the affiliation, sit on the safe side of all three.
- Request threads ("looking for a tool that…") can be found with Reddit's own free Trends keyword monitor, which avoids scraping that the Responsible Builder Policy restricts.
- Because the Contributor Quality Score uses network signals and account behaviour, posting bursts from a fresh or rarely used account are more likely to be held, even when a human approved every post.
- Technical subreddits are tightening fastest; small studios whose product is AI-assisted or AI-related should expect some large communities to be closed to them entirely.

### Gaps
- The Reddit Rules page (redditinc.com) and every subreddit's own rules page were unreachable; subreddit rules above rest on third-party databases, two of them vendors.
- No reliable account of the current r/selfhosted rules was found (secondary sources mention an AI disclaimer, a three-month project age and a Friday-only rule for new or AI-built projects, none confirmed).
- No independent data on how often disclosed founder replies are removed versus undisclosed ones. Reported comment-strategy results (for example 847 signups and 23 paid in 30 days) come from vendors selling Reddit tools and were not verified — [SubredditSignals](https://www.subredditsignals.com/blog/reddit-marketing-case-studies-for-saas-startups).
- Reddit publishes nothing on what moves an account between quality tiers.

---

## 2. Hacker News: Show HN rules, timing data, second-chance pool, flagging, voting-ring detection, title and first comment

### Takeaway
Show HN is for something people can try now, written by the maker in their own words; Hacker News now explicitly bans generated or AI-edited text and automated posting, and since about March 2026 restricts Show HN for new accounts. Outcomes are extremely skewed (median 2 points; under 2% reach 100), timing shifts the odds only slightly, and asking anyone to upvote or comment is the surest way to be demoted.

### Cited Findings

**Rules (official)**
- Show HN is for things people "can run on their computers or hold in their hands"; not for blog posts, sign-up pages, newsletters, lists, landing pages or fundraisers; not for work that is not ready to try; new features and upgrades are generally not substantive enough. The page adds: "Don't post quickly-generated one-offs; anybody can do that now." Make it easy to try, "ideally without barriers such as signups or emails". Title must begin "Show HN". Asking friends to upvote or comment is not ok — [Show HN rules](https://news.ycombinator.com/showhn.html)
- Every Show HN appears on /shownew and reaches /show after a small points threshold — [Show HN rules](https://news.ycombinator.com/showhn.html)
- Guidelines: "Please don't use HN primarily for promotion. It's ok to post your own stuff part of the time, but the primary use of the site should be for curiosity." "Don't solicit upvotes, comments, or submissions." "Please don't put generated text in HN posts. Write your text yourself—HN is for sharing between humans." "For the same reason, please don't automate posting." For comments: "Don't post generated text or AI-edited text." — [HN guidelines](https://news.ycombinator.com/newsguidelines.html)
- Title rules: no uppercase or exclamation points for emphasis, remove the site name, crop "gratuitous number or number + adjective", do not editorialize — [HN guidelines](https://news.ycombinator.com/newsguidelines.html)

**Ranking, flags, reposts (official)**
- Rank is points divided by a power of time since submission, adjusted by user flags, anti-abuse software, software that demotes overheated discussions, account or site weighting, and moderator action. Higher-karma users do not rank higher — [HN FAQ](https://news.ycombinator.com/newsfaq.html)
- On asking for upvotes: "We penalize or ban submissions, accounts, and sites that break this rule." On asking for comments: readers "will detect it, flag it, and use unkind words like 'spam'" — [HN FAQ](https://news.ycombinator.com/newsfaq.html)
- Flagging and vouching need a small karma threshold; [dead] means killed by software, flags or moderators; moderators "sometimes turn flags off when they are unfair" — [HN FAQ](https://news.ycombinator.com/newsfaq.html). A third-party list puts both thresholds at 31 karma and says accounts under two weeks old show green — [minimaxir, hacker-news-undocumented](https://github.com/minimaxir/hacker-news-undocumented)
- Reposts: "If a story has not had significant attention in the last year or so, a small number of reposts is ok"; do not delete and resubmit — [HN FAQ](https://news.ycombinator.com/newsfaq.html)

**New-account restriction (2026)**
- About March 2026, moderator dang wrote "We're going to at least restrict Show HNs for a while", applying to "Just new ones for now", declined to publish criteria "because that would just be an invitation to game the system", and said "even when there's a bar, it's a low one"; he cited the volume of people seeking feedback and warned the system "is in danger of collapsing" — [HN item 47300772](https://news.ycombinator.com/item?id=47300772)
- About April 2026 a week-old account got "Sorry, your account isn't able to submit this site."; a commenter (not a moderator) advised emailing hn@ycombinator.com, who can enable an account that has "something interesting you made yourself" — [HN item 47875235](https://news.ycombinator.com/item?id=47875235)

**Second-chance pool**
- Described by dang on April 30, 2021: moderators and a few reviewers pick overlooked submissions by hand ("Of course it's manual"); software then places a random pool item on the lower part of the front page; if readers do not take it up "it falls off". For older posts the team emails the submitter and asks for a repost, so an email address in the profile is needed. Suggestions go to hn@ycombinator.com — [HN item 26998308, 2021-04-30](https://news.ycombinator.com/item?id=26998308)

**Voting rings**
- July 2014: Sam Altman wrote that when a post disappears, "The answer is almost always that it trips our voting ring detector", and that YC companies trigger it "when they ask their batchmates to votes them up". dang: "YC startups routinely get hit hard by HN's ring detector"; "We occasionally override the ring penalty when a story has clear merit for HN" — [HN item 7972941, 2014-07](https://news.ycombinator.com/item?id=7972941)
- Third-party summary: the detector "will prevent caught submissions from hitting the front page", and sending friends a /newest link to upvote "doesn't actually work" — [minimaxir, hacker-news-undocumented](https://github.com/minimaxir/hacker-news-undocumented)
- A December 2026 blog post claims about 20 fake accounts upvoting a rival's links can get the rival penalised; it offers no data, and no moderator reply appears in the thread (submitted 2026-12-18) — [HN item 50947831 via mirror](https://zeli.app/story/50947831.md)

**Timing and outcome data (third-party analyses of the public API)**
- 46,138 Show HN posts, October 1, 2025 to September 30, 2026 (about 126 a day): median 2 points; 33.4% never passed 1 point; 62% had no comments; 8.2% reached 10+, 3.0% reached 50+, 1.7% reached 100+, 0.13% reached 500+. The top 1% of posts took 40.3% of all points. Published October 31, 2026 — [CodeTrendy, 2026-10-31](https://codetrendy.com/blog/show-hn-data-study)
- Same study, share reaching 100 points: by hour (UTC) 15:00–18:00 was best at 2.2%, 06:00–09:00 worst at 0.8%; by day Sunday 2.0%, Monday 1.9%, Saturday 1.8%, Wednesday lowest at 1.4%. Monthly volume peaked at 6,217 posts in February 2026, when the 100-point share fell to 1.3% — [CodeTrendy, 2026-10-31](https://codetrendy.com/blog/show-hn-data-study)
- Same study, title patterns (share reaching 100 points, baseline 1.7%): under 30 characters 2.6%; says open source 2.1%; says "I/we built/made" 2.0%; 70+ characters 1.2%; contains an AI word 1.0% versus 2.0% without, and 34.2% of all Show HN titles contained an AI word. Text-only posts 0.9% versus 1.7% with a link — [CodeTrendy, 2026-10-31](https://codetrendy.com/blog/show-hn-data-study)
- 188,085 Show HN posts, 2012 to April 2026: median 2 points, 90th percentile 24, 99th percentile 263. Best slot for reaching 50+ points (2021 onward) was Monday 00:00 UTC (Sunday evening US Eastern) at 10.8%; worst Thursday 06:00 UTC at 2.6%. Annual volume rose from about 10,000 (2012–2019) to 28,302 in 2025. Published April 23, 2026 — [Dan King, 2026-04-23](https://danfking.github.io/blog/2026/04/23/show-hn-by-the-numbers/)
- Same study, GitHub effect for top-scoring repositories: median about 1.4 stars per HN point; about 509 stars on day one, about 40 on day two, about 9 a day for days 3–7, then effectively none; about 92% of the star effect is over within 48 hours. HN score explains about 8% of the variance in stars (r = 0.285) — [Dan King, 2026-04-23](https://danfking.github.io/blog/2026/04/23/show-hn-by-the-numbers/)
- A June 2025 analysis of 23,000 posts reported about twice the average comments for posts made between midnight and 1 a.m., when only 2% of posts are made (snippet only; time zone not confirmed) — [HN item 44569046](https://news.ycombinator.com/item?id=44569046)

**Title and first comment**
- Y Combinator's instructions for its own Launch HN posts: tag line "neutral and factual, not salesy", title 80 characters or fewer; the text should say what it does in one clear sentence, the problem and where the makers met it, backstory, the solution with technical detail, what is different, how it makes money, and an open invitation for feedback. "Don't write in a marketing, sales, or PR style. It doesn't work on HN." Avoid superlatives; no feature lists; remove signup barriers on launch day; make pricing transparent. "Make sure your friends don't post booster comments", called "the worst mistake you can make on HN". Reply as comments arrive; find something to agree with in objections — [YC Launch HN instructions](https://news.ycombinator.com/yli.html)

### Inferences
- Because HN bans generated and AI-edited text and automated posting, a drafting platform's output for HN should be a brief (facts, structure, points to cover) that the maker writes up and posts by hand, not finished text.
- Timing studies agree only on a mild weekend and Sunday-evening (US) advantage; the effect is about one percentage point, far smaller than the title and try-ability effects. A short, plain title without AI words roughly doubles the 100-point rate in the 2025–2026 data, though this is correlation.
- An aged account with ordinary participation is now a prerequisite for Show HN. The legitimate recovery paths for a missed post are the second-chance pool (email in profile, or a polite note to the moderators) and one later repost, not friends' votes.
- HN traffic is a 48-hour event; anything meant to capture it (docs, no-signup demo, pricing page) has to exist before posting.

### Gaps
- Moderators publish no thresholds for the ring detector, the new-account bar, or flag weights.
- The date when the "generated text" lines entered the guidelines was not verified (one marketing blog says March 11, 2026).
- No current moderator statement on whether sharing a direct item link reduces vote weight.

---

## 3. Product Hunt: how featuring and launches work now, and whether a launch is still worth it

### Takeaway
Product Hunt launches are free and scheduled for 12:01 a.m. Pacific, but only launches the staff choose to feature appear on the homepage leaderboard, and third-party counts put the featured share at roughly one in seven or lower in 2026 as submissions more than doubled. A launch still pays for products with an existing audience and a polished, available product; with no audience it typically returns close to nothing.

### Cited Findings

**Mechanics and rules (official)**
- "Every launch goes live at 12:01 AM Pacific Time on the day you schedule." Launching is free. The team manually picks which launches to feature; "featuring is an editorial decision: meeting them doesn't guarantee a spot." Position depends on points, comments, time since launch and other signals; "We don't share the exact formula, because that would make it easier to game." Only personal accounts can submit or comment; a verified email is required; no separate hunter is needed. Buying upvotes "can get your launch removed and your account banned." The article recommends taking part for weeks before launch day. Dated November 2, 2026 — [Product Hunt Help: How Product Hunt works](https://help.producthunt.com/en/articles/17734306-1-how-product-hunt-works)
- Featuring criteria: useful, novel, high craft, creative ("Featured launches don't need to score high in every category"). Not featured: waitlisted products without immediate access, directories or lists, templates, boilerplates, podcasts, courses, books, services, stores, off-topic items, most hardware. Also passed over: vaporware and "minimal, undifferentiated products" built mainly for immediate revenue. Engagement matters but is not the only factor; decisions are usually final. Updated March 10, 2026 — [Product Hunt Help: Featuring Guidelines](https://help.producthunt.com/en/articles/9883485-product-hunt-featuring-guidelines)
- Third-party guides (not confirmed on the official pages read): asking for a visit and a comment is allowed but asking for an upvote is not; votes from established accounts carry more points than new accounts; an account must be about a week old before it can schedule a launch; scheduling up to 30 days ahead — [dev.to guide, 2026-12-10](https://dev.to/tombakerbuilds/product-hunt-launch-guide-2026-the-rules-the-timeline-and-launch-day-2ecc). Dated changes reported by other guides (snippets only): points replaced raw upvote counts in December 2024; "Coming soon" pages ended August 28, 2025 in favour of a forum thread per product; the one-week account minimum dates from April 26, 2026 — [Divv Launches guide](https://www.divvlaunches.com/blog/how-to-launch-on-product-hunt), [Aakash Gupta guide](https://www.aakashg.com/product-hunt-launch/)
- Relaunch interval: sources conflict. Community answers cite six months plus a major update; one guide reports a two-month gap confirmed October 21, 2026; Product Hunt's own forum post says "you can launch as often as you have new significant product iterations". An approved relaunch is not guaranteed featuring (all snippet only) — [Product Hunt Help: Can I relaunch](https://help.producthunt.com/en/articles/484934-can-i-relaunch-my-product), [Product Hunt forum](https://www.producthunt.com/p/producthunt/how-often-should-you-launch-on-product-hunt)

**Volume and featuring data (third-party; a compilation page dated 2026 is the access point for several)**
- 48,176 products launched from January 1 to November 19, 2026 versus 21,479 in all of 2025; 14% of 2026 launches were featured, down from 64% in 2023 (attributed to PandorLabs) — [Shno compilation, 2026](https://www.shno.co/marketing-statistics/product-hunt-launch-statistics)
- One day in late August 2026: 899 launches, 28 featured (about 3%), per the tracker hunted.space (snippet only) — [advertisingishard.com, 2026](https://advertisingishard.com/skills/product-hunt-worth-it-2026)
- May 2026 weekly samples of about 3,800–3,900 launches: the median launch had about one vote and only 8.6% passed 10 votes (snippet only; site unreachable) — [findsimilarstartups, 2026-W19](https://www.findsimilarstartups.com/en/blog/product-hunt-weekly-launch-analysis-2026-w19)
- Leaderboard launches, first half of 2026 (3,869 launches): 49% were AI products; solo makers averaged 123 upvotes, teams of 2–3 averaged 188, teams of 4+ averaged 288; Tuesday was busiest (875 launches, average 142 upvotes), Sunday quietest (189 launches, average 250) with a 39.7% top-three rate versus 8.6% on Tuesday. Published June 24, 2026 by a data vendor — [Anysite, 2026-06-24](https://anysite.io/blog/who-actually-launched-on-product-hunt-in-2026/)
- Median upvotes for the daily #1 fell from 591 to 487 and for daily #5 from 251 to 204 (October 2025–September 2026, attributed to LaunchPact); Sunday launches reached the top five 6.9% of the time versus 2.9% on Tuesday (PandorLabs) — [Shno compilation, 2026](https://www.shno.co/marketing-statistics/product-hunt-launch-statistics)

**Traffic and conversion**
- Third-party ranges: featured launches 1,000–5,000 visitors and 10–150 signups on launch day; non-featured 100–500 visitors and 1–15 signups (attributed to Awesome Directories, November 2025) — [Shno compilation, 2026](https://www.shno.co/marketing-statistics/product-hunt-launch-statistics)
- Four launches between May 5 and May 19, 2026 that finished 2nd to 6th: 7-day signups of about 80, 450, 71 and 150 (median about 115); paid conversion 0% to about 20%, three of four at or below 4%; preparation 40–65 hours each. Vendor blog reporting founders' numbers — [HappySupport roundup, 2026](https://www.happysupport.ai/en/blog/product-hunt-launch-roundup-2026)
- One tracked B2B launch (January 2026): 4,820 visits, 312 trial signups, 19 paid at day 30; Product Hunt kept sending traffic into week two after the other channels faded — [welaunch.sh, 2026-09-01](https://www.welaunch.sh/blog/launch-teardown-2026-we-tracked-one-product-across-product-hunt-reddit-and-hacke)
- Rank does not predict revenue: one maker's 2023 launch with 300 upvotes converted 91 paying customers, while a 2024 launch with 612 upvotes and #1 of the day converted 1 (attributed to Awesome Directories) — [Shno compilation, 2026](https://www.shno.co/marketing-statistics/product-hunt-launch-statistics)
- Failure: a free tool with six weeks of profile warm-up and no audience launched Tuesday October 20, 2026 and got 1 upvote and 0 comments in 24 hours; the makers' diagnosis is that Product Hunt "multiplies an existing audience" — [FeedPulse postmortem, 2026-11](https://feed-pulse.com/blog/product-hunt-launch-postmortem-2026)

### Inferences
- The two official gates are eligibility (a usable product, not a list, template or waitlist) and editorial selection; everything about upvotes only matters after being featured. A studio should check its product against the "not featured" list before spending the 40–65 hours founders report.
- Best fit: polished, immediately usable consumer or prosumer software and AI tools with a team and an audience. Poor fit: products with no audience, directories, templates, services, and infrastructure aimed at developers who are better reached through Hacker News.
- Weekend launches trade lower traffic for a much higher chance of a top placement and badge; weekday launches suit teams that can bring several hundred real supporters.
- With the featured share falling, the realistic value for many small studios is a permanent product page, a badge and some comments, not a user spike.

### Gaps
- Product Hunt publishes no featured rate, vote weights or account-age rule; all such numbers are third-party and inconsistent (14% for the year versus about 3% on one day).
- The current relaunch interval could not be confirmed on the official article.
- No dataset links featuring to product type for small studios specifically.

---

## 4. X and LinkedIn: what the feeds reward in 2026, and "building in public"

### Takeaway
X's published ranking code scores each post by predicted actions, discounts posts shown to non-followers, and in Buffer's data leaves non-paying accounts with a median of under 100 impressions and 0% engagement, so X mostly works for accounts that already have followers or pay for Premium. LinkedIn says it is pushing down engagement bait, recycled posts, pods and automated comments in favour of substantive posts from real people; "building in public" is the main first-customer channel for a minority of indie makers and depends on audience fit.

### Cited Findings

**X: rules that affect drafted-and-approved posting (official)**
- "Use non-API-based forms of automation, such as scripting the X website. The use of these techniques may result in the permanent suspension of your account." Users are "ultimately responsible for the actions taken with your account, or by applications associated with your account". Updated April 2026 — [X Help: Automation rules](https://help.x.com/en/rules-and-policies/x-automation)
- "sending automated replies to posts based on keyword searches alone is not permitted"; automated replies need the recipient's prior opt-in and one reply per interaction; "the deployment or operation of any AI reply bot requires prior written and explicit approval from X"; no duplicative or substantially similar posts on one or several accounts; automated likes are not allowed — [X Help: Automation rules](https://help.x.com/en/rules-and-policies/x-automation)
- From February 23–24, 2026 replies sent through the self-serve API are limited to posts that mention or quote the replying account (third-party report) — [PiunikaWeb, 2026-02-24](https://piunikaweb.com/2026/02/24/x-api-blocks-automated-spam-replies/)

**X: ranking (official code repository)**
- The For You feed is built by Home Mixer from in-network posts (Thunder) and retrieved posts (Phoenix); Phoenix predicts per-viewer probabilities of favorite, reply, repost, quote, shares, clicks (including link clicks), dwell, follow, and negatives (not interested, mute, block, report). "Final Score = Σ (weight_i × P(action_i))". After scoring: an author-diversity decay for repeated posts by one author, a discount for posts from accounts the viewer does not follow, and a boost for authors below an impression threshold. Posts older than 48 hours are filtered out. Updates logged in August–October 2026 include training retrieval to surface posts people read all the way through — [xai-org/x-algorithm README](https://github.com/xai-org/x-algorithm)
- Third-party readings of the published weights say replies, quotes and shares weigh several times a like, and that a link click is a small positive, not a penalty; X's head of product and Elon Musk said in 2026 that links are not down-ranked (snippet only; weights not verified in the repository) — [RecurPost, 2026](https://blog.recurpost.com/drive-traffic-from-x-twitter/)

**X: outcome data (third-party)**
- 18.8 million posts from 71,000 accounts, August 2024–August 2025: Premium accounts got about 10 times the reach per post; median impressions were under 100 for regular accounts, about 600 for Premium and over 1,550 for Premium+; regular accounts' median engagement rate fell to 0% by March 2025; link posts from regular accounts had 0% median engagement from March 2025. Published October 2, 2025 — [Buffer, 2025-10-02](https://buffer.com/resources/x-premium-review/)
- Across Buffer users, X's median engagement rate was about 2.5–2.8% of reach in 2025, text posts did best (3.56%), and accounts that skipped a week under-performed their own follower-growth baseline. This figure is far above the 0% median for regular accounts in Buffer's October 2025 study; the two use different samples and definitions and the report does not reconcile them. Published March 5, 2026 — [Buffer, 2026-03-05](https://buffer.com/resources/state-of-social-media-engagement-2026/)

**LinkedIn: stated direction and rules (official)**
- March 12, 2026: LinkedIn said the feed will show more posts with "genuine insight, actionable ideas, and thoughtful perspectives", and less engagement bait (such as "comment to agree"), fewer "repetitive, low-substance posts" and "recycled and click-driven posts"; it aims to curb tools that "create fake conversations" and to make engagement pods "ineffective" — [LinkedIn News, 2026-03-12](https://news.linkedin.com/2026/ImprovingTheFeed)
- March 13, 2026: "Automated comments are comments posted to LinkedIn using a browser extension, script, or third party tool" and are not allowed; detected ones may be hidden from "Most Relevant" and from people outside the commenter's network, and the member's access may be restricted; pods are not allowed — [LinkedIn News, 2026-03-13](https://news.linkedin.com/2026/authentic-content-and-conversations)
- Help page (updated about early December 2026): LinkedIn does not permit unauthorized third-party software, including bots and browser plug-ins or extensions, that automates activity; "Using approved third-party software, including official APIs and authorized agentic tools, is permitted"; unauthorized tools "may result in a degraded user experience, restricted functionality, or account restriction" — [LinkedIn Help: Prohibited software and extensions](https://www.linkedin.com/help/linkedin/answer/a1341387)
- July 31, 2026: LinkedIn said it blocks hundreds of thousands of automated comment attempts a day, added a "seems like AI slop" feedback option on posts, and is removing its own "enhance your post" tool; a cited Pangram study flagged 40% of long-form and 30% of short-form LinkedIn posts as fully AI-generated — [Fortune, 2026-07-31](https://fortune.com/2026/07/31/linkedin-seems-like-ai-slop-button-billions-automated-comments-attempts/)
- LinkedIn's March 12, 2026 engineering post describes LLM-based retrieval and a "Generative Recommender" ranking model that reads over a thousand past interactions per member (secondary summary; the original was not opened) — [PPC Land](https://ppc.land/linkedin-rebuilds-its-feed-from-scratch-with-llms-and-gpu-powered-ranking/)

**LinkedIn: outcome data (third-party)**
- Buffer users, 2025: LinkedIn had the highest median engagement rate of the networks measured (about 6.2%); carousels (document posts) had a median 21.77% versus 7.35% for video and 6.52% for images; replying to comments was associated with about 30% more engagement — [Buffer, 2026-03-05](https://buffer.com/resources/state-of-social-media-engagement-2026/)
- Studies disagree on links: one 2026 study of 1.3 million posts reports one external link cutting median reach by 18.8%; another of 900,000+ posts reports 26.5%; a third of about 398,000 posts found multi-link posts did better; LinkedIn staff say there is no link penalty. The same 1.3-million-post study is reported to put the reach penalty for fully AI-generated posts at 30–40% and reach for active creators down about 60% over two years (snippets only; primary report paywalled) — [Forbes, 2026-11-26](https://www.forbes.com/sites/jodiecook/2026/11/26/7-linkedin-algorithm-secrets-uncovered-by-studying-13-million-posts/), [Ordinal](https://www.tryordinal.com/blog/linkedin-link-penalty-study)

**Building in public**
- In a review of 50 indie makers' own accounts of their first customers, building in public on X was the main channel for 8 (16%), behind launch platforms at 15 (30%) and ahead of direct outreach at 6 (12%) and communities at 5 (10%). One maker reports about one in four paying customers from X; another reports 550+ customers in about four months, mostly from X, starting with an existing audience. Published October 8, 2026 by a directory site — [IndieMakerList, 2026-10-08](https://indiemakerlist.com/guides/how-indie-makers-got-their-first-100-customers/)
- Third-party commentary in 2026 agrees that daily revenue screenshots no longer earn attention, that the audience must match the buyer, and that payoff takes months; none of it comes with measured conversion data — [BoilerplateHub, 2026](https://boilerplatehub.com/blog/build-in-public-2026)

### Inferences
- On X, replying well under other people's posts is the only reach available to a small, non-paying account, since its own posts start with under 100 impressions; X Premium is effectively the price of being seen.
- X, LinkedIn and Discord all prohibit operating an ordinary user account through scripts or unapproved extensions. A platform that drives the person's logged-in browser session falls on the wrong side of the X and LinkedIn wording unless the person performs the final action or an approved API is used; this is a platform-rule risk to the account, separate from content quality.
- LinkedIn is the stronger text channel for business software: highest engagement rates, document posts outperform, and replies to commenters compound. Its stated crackdown targets exactly the patterns a drafting tool could produce at volume (generic comments, recycled posts).
- Building in public works where the maker's followers are the buyers (tools for makers, developers, marketers). For other markets it builds peer audience, not customers.

### Gaps
- X's published weights were not read directly; third-party readings may be out of date after the August–October 2026 releases.
- LinkedIn publishes no ranking weights; link-penalty studies conflict and the largest is paywalled.
- No measured follower-to-customer conversion data for building in public was found.

---

## 5. Discord and Slack, Indie Hackers, Bluesky, Threads and Mastodon, question-and-answer sites, niche forums

### Takeaway
These channels are small-audience, norm-driven rooms: each has an explicit rule against unsolicited promotion, several require stating affiliation or AI use, and what works is being a participant who answers questions and uses the designated showcase space. Evidence of user numbers from them is thin and mostly anecdotal.

### Cited Findings

**Discord and Slack**
- Discord's guidelines (effective September 29, 2025): do not send unsolicited bulk messages; "Each account must be associated with a human, not a bot" (self-bots prohibited); "Do not engage with our service in an inauthentic way", including manipulating engagement metrics — [Discord Community Guidelines](https://discord.com/guidelines)
- Third-party founder guides: most servers and workspaces have explicit self-promotion rules and a designated channel or weekly thread; breaking them in the first week "is unrecoverable"; feedback-framed posts are better received than announcements; Slack communities tolerate promotion less than Discord servers; showcase posts with unanswered replies read as abandoned — [dev.to founder guide](https://dev.to/aaronkuai/discord-and-slack-communities-a-founders-entry-guide-4gof), [CrossMind](https://crossmind.io/blog/discord-community-for-founders)
- One older first-100-users breakdown: Reddit 60, Discord 25, Indie Hackers 15, X 0, Hacker News 0 (post about three years old; snippet only) — [Indie Hackers](https://www.indiehackers.com/post/how-i-got-my-first-100-users-2fc9d71c34)

**Indie Hackers**
- Members describe the site as more liberal about self-promotion than most communities, and others complain it is "turning into a marketing sink" (snippets only) — [Indie Hackers thread](https://www.indiehackers.com/post/how-do-you-deal-with-self-promotion-hate-0d64208508), [Indie Hackers thread](https://www.indiehackers.com/post/i-watch-how-ih-is-turning-into-a-marketing-sink-and-i-feel-sad-a107459d92)
- A 2024 study cited second-hand reports 23.1% conversion per engaged post on Indie Hackers versus 3.1% per launch on Product Hunt (definitions unclear) — [Shno compilation, 2026](https://www.shno.co/marketing-statistics/product-hunt-launch-statistics)

**Bluesky**
- Guidelines (last updated September 19, 2025): "Do not send spam or repeatedly post content in ways that disrupt normal conversations"; "Do not artificially manipulate features or social signals to gain unearned reach"; "Do not post undisclosed commercial content, sponsored material, or advertising". No general rule on AI-generated text — [Bluesky Community Guidelines](https://bsky.social/about/support/community-guidelines)
- Buffer users, 2025: median of about 4 interactions per post (down from about 5 as volume nearly quadrupled); replying to comments associated with +5% engagement — [Buffer, 2026-03-05](https://buffer.com/resources/state-of-social-media-engagement-2026/)

**Threads**
- Buffer users, 2025: median engagement about 3.6% (down about 18% year on year); replying to comments associated with +42% engagement, the largest effect measured on any network — [Buffer, 2026-03-05](https://buffer.com/resources/state-of-social-media-engagement-2026/)
- Instagram's head has said Threads does not deliberately punish link posts and that replies are about as valuable as posts; since November 2024 Threads shows more from followed accounts, which makes reaching strangers harder (third-party summaries, snippet only) — [Threadgehog](https://threadgehog.com/answers/do-links-hurt-reach-on-threads)

**Mastodon (rules are per server)**
- mastodon.social: "Content created by others must be attributed, and use of generative AI must be disclosed"; "Accounts may not solely post AI-generated content" — [mastodon.social rules](https://mastodon.social/api/v1/instance/rules)
- fosstodon.org (open-source focus): "DO NOT post commercial promotions, or advertise"; link-only posts, excessive hashtags and repetitive self-promotion for profit count as ads; "DO NOT use automated tools to post without also monitoring and/or interacting from your account" — [fosstodon.org rules](https://fosstodon.org/api/v1/instance/rules)

**Question-and-answer sites**
- Quora's help centre: "If a user writes an answer about their own company or product, they should clearly state their affiliation in the answer"; spam is content "whose purpose appears to be to direct traffic to external commercial sites" (snippet only) — [Quora help](https://quoraadsupport.zendesk.com/hc/en-us/articles/360029041832)
- Stack Overflow: a mirror of its policy (revision dated July 29, 2026) says generative AI use in posts is prohibited, with site-by-site variation across the network; its self-promotion help page could not be opened — [policy mirror](https://toolongdidntread.it.com/companies/stack-overflow/guidelines/v/20260729_rev01)

**Niche forums**
- Lobsters (invitation only): "self-promo should be less than a quarter of one's stories and comments in the last year"; users are "new" for 70 days and new users "are not allowed to submit self-promo" or use the show tag; the spam flag covers content "designed to promote a commercial service" or "created without meaningful human authorship"; inviters can lose invitation rights when invitees are banned; no shadow banning — [Lobsters About](https://lobste.rs/about)
- DEV (dev.to): AI-assisted articles are allowed under its guidelines; promotion is acceptable if the content "has value beyond promotion" (snippets only) — [DEV guidelines](https://dev.to/guidelines-for-ai-assisted-articles-on-dev)

### Inferences
- The common pattern is a three-part test: is this account a participant, is the post in the sanctioned place, and is the affiliation (and on some servers AI use) stated. Drafts for these channels should carry all three.
- Mastodon requires choosing the server before the message: an open-source project is welcome on a general server with disclosure but commercial posts break fosstodon's rules outright.
- Threads and LinkedIn reward replying to one's own commenters far more than X or Bluesky do, which argues for follow-up drafting, not more top-level posts.
- Lobsters is unusable for a new maker for at least 70 days after invitation and penalises the inviter for misuse; it is not a launch channel.

### Gaps
- Indie Hackers' own guidelines page and Stack Overflow's promotion page could not be opened.
- No 2025–2026 measured user counts from Discord, Slack, Bluesky, Threads or Mastodon for software launches were found.
- Slack community rules vary by workspace and no representative sample was found.

---

## 6. YouTube and short video for apps and tools; pitching creators and newsletter writers

### Takeaway
The available evidence says short-form views rarely become installs for tools (links are not clickable in the Shorts feed), while low-view search-driven tutorials can convert; the large short-video successes are high-volume slideshow operations for consumer mobile apps and are self-reported. Small creators answer pitches far more often than large ones, but the only outreach data found is from indie games.

### Cited Findings
- A developer of a free desktop tool posted 15 Shorts totalling 2,674 views and gained 1 subscriber; about 81% of views came from the Shorts feed, where links cannot be clicked; one 75-second standard video outperformed all the Shorts combined (snippet only) — [dev.to](https://dev.to/fxdgif/15-youtube-shorts-2674-views-1-subscriber-promoting-a-dev-tool-without-showing-my-face-2m8j)
- Another maker: 12,400 short-video views led to 37 visitors, 4 downloads and 0 sign-ups (snippet only) — [Indie Hackers](https://www.indiehackers.com/post/12-400-views-37-visitors-4-downloads-0-sign-ups-then-i-installed-my-own-app-like-a-stranger-XhSIHoxmY6Stx7C7ZADo)
- Search-driven long-form (founder-reported, via a YouTube-marketing vendor): one software company attributes most users to YouTube and says its main proof video gets 65% of views from YouTube search; a tutorial with 370 views in four months produced three paying customers for another (snippets only) — [SellOnTube case list](https://sellontube.com/blog/youtube-marketing-case-studies)
- Faceless TikTok slideshows for consumer mobile apps (self-reported, several via tool vendors): one maker reports 2–5 million views a month and 100,000+ downloads with no paid ads; one app reports 20,000 Google Play downloads from two slideshow-only accounts with 9.3 million views; a study app reports 10,000 downloads in a month from five accounts and 17 million views (snippets only) — [Tap & Swipe](https://tap-and-swipe.com/episodes/alberto-tiktok-slideshows), [Social Growth Engineers](https://www.socialgrowthengineers.com/20k-downloads-from-one-single-format)
- The best-documented app success on Shorts used more than 500 creators and about 1,500 videos a month, not a small-team model (snippet only) — [StealWhatWorks](https://stealwhatworks.com/blogs/news/youtube-shorts-viral-apps-now)
- Creator outreach, indie games (proxy for apps): one developer who pitched 200 streamers got a 25% reply rate from active channels under 20,000 subscribers versus 0.5% from channels above 50,000; about 30% of accepted keys became coverage. A guide reports 15–25% replies for researched emails versus 2–5% for generic blasts (snippets only) — [GameOutreach](https://gameoutreach.co/blog/how-to-find-youtubers-to-play-your-indie-game/), [Game Launch Guide](https://gamelaunchguide.com/blog/streamer-outreach-indie-games/)
- An indie developer of three mobile apps reports about 1 reply per 20–30 creators or celebrities contacted (snippet only) — [Small Start](https://small-start.com/en/cases/case-indie-dev-3-apps-200k-month/)
- Buffer users, 2025: TikTok median engagement about 4.6%; on Instagram, Reels get about 1.36 times the reach of carousels but lower engagement — [Buffer, 2026-03-05](https://buffer.com/resources/state-of-social-media-engagement-2026/)

### Inferences
- For developer tools, desktop apps and business software, the format that fits the evidence is a short standard-length video answering a specific "how do I…" search, with the link in the description, rather than Shorts.
- Short-form volume plays suit consumer mobile apps with a visual, emotional hook; they need many posts across accounts, which collides with platform rules on duplicate content and is beyond what a per-post approval workflow comfortably supports.
- Pitches should go to small, currently active creators, be personal, short, and include immediate access; the same shape applies to newsletter writers (see section 7).

### Gaps
- No platform-published data on how people search YouTube for software, and no 2025–2026 funnel data (views to installs) beyond single anecdotes.
- No app-specific creator outreach dataset; the reply rates above are from games.
- YouTube and TikTok rules on repetitive or AI-generated content were not researched.

---

## 7. Newsletters, directories and launch sites by product type: which send real users in 2026

### Takeaway
Most launch directories send tens of visits or fewer; in the one detailed 2026 experiment about 160 submissions produced 171 visits and 2 traced signups, with one site sending more than half. A short list chosen by product type, plus two or three editorial newsletters whose readers match the product, is what the evidence supports.

### Cited Findings

**Directories and launch sites**
- A B2B product submitted to about 160 directories (reported September 2026): 89 listings went live; together they sent 171 of roughly 3,300 site visits; BetaList sent 94, the next best 15; 2 signups were traced. A second founder submitted five sites to 200+ directories: about 110 went live, 60+ were dead or fake, 30+ asked for payment despite being listed as free. Article dated December 18, 2026; the author runs a directory — [dev.to, 2026-12-18](https://dev.to/avinash201199/which-startup-directories-are-worth-submitting-to-in-2026-bmm)
- Same article, queue and price facts for December 2026: BetaList is paid; Uneed's free queue is at least 50 days, a $19.99 fast track cuts it to about 14; Launching Next takes 2–4 months; Peerlist gives a website link only to the top five weekly projects — [dev.to, 2026-12-18](https://dev.to/avinash201199/which-startup-directories-are-worth-submitting-to-in-2026-bmm)
- A 25-platform benchmark (Ahrefs data, March–September 2026; links verified October 6, 2026): estimated monthly organic visits of about 279,000 for Product Hunt, 76,000–119,000 for Peerlist, 5,720 for Uneed, 2,652 for DevHunt and 383 for Fazier despite a domain rating of 83. Free tiers carry conditions: Uneed's link becomes followed at a score of 20; Fazier requires a badge or link back; DevHunt is free only in weeks with under 15 tools; MicroLaunch's free queue is 2–3+ months. First-hand: 87 sessions in 7 days from BetaList — [M0-AR benchmark, 2026](https://github.com/M0-AR/mvp-launch-platforms-benchmark-2026)
- One 12-month referral log reports signup rates of about 2.2% of visits from Peerlist and 1.8% from SaaSHub (vendor, snippet only) — [ListMySaaS](https://listmysaas.xyz/blog/which-saas-directories-bring-real-users-not-just-backlinks-tested-list)

**Newsletters**
- Console (developer tools): features 2–3 tools a week judged on being "interesting and useful to developers", self-service signup and active maintenance; no sponsored reviews; submit by email to hello@console.dev — [Console selection criteria](https://console.dev/selection-criteria). Its advertising page claims 68% of readers have signed up for a featured tool, with about 30,000 subscribers (publisher claim, snippet only) — [StartupBase](https://startupbase.io/blog/best-newsletters-to-launch-your-startup)
- 9to5Mac's Indie App Spotlight: weekly since August 2024 (123 stories by December 2026), invites indie developers to email an app that recently launched or had a major update to the named editor — [9to5Mac Indie App Spotlight](https://9to5mac.com/guides/indie-app-spotlight/)
- The Verge's Installer newsletter takes reader recommendations at installer@theverge.com and from replies on Threads and Bluesky (newsletter text via mirrors, snippet only) — [Installer archive](https://installerarchive.alexmeub.com/)
- Audience size does not predict signups: a sponsorship agency reports one placement with 1,003 clicks and no signups, while a newsletter with about 15,000 subscribers produced downloads and signups (snippet only; the agency sells sponsorship services) — [Hackmamba](https://hackmamba.io/tech-influencer-marketing/developer-newsletters-to-sponsor/)
- One vendor-published launch week found Hacker News sent the most visitors (7,900) at a 2.0% signup rate while a niche newsletter converted 11.5% of its visitors (snippet only; the exact page was not pinned down, it surfaced in the same result set as this guide) — [daily.dev business blog](https://business.daily.dev/resources/hacker-news-marketing-developer-tools-show-hn-launch-day-sustained-coverage/)

### Inferences
- By product type, the places with some evidence behind them:
  - Developer tools and open source: Show HN, Console, DevHunt, GitHub itself; Lobsters only for long-standing members.
  - Mac and iOS apps: 9to5Mac Indie App Spotlight, Installer, the app-focused subreddits' monthly threads.
  - Business software: Product Hunt if eligible, Peerlist, SaaSHub, BetaList (paid); software review sites were not verified.
  - AI tools: the large AI directories are now paid-only.
- Directory work is a one-off of 10–20 relevant sites with per-site tracking; domain rating is not traffic, and bulk submission services are poor value.
- Newsletter fit beats newsletter size. Editorial inclusion (free, by email, on merit) is realistic for tools that are immediately usable and actively maintained.

### Gaps
- No independent, cross-newsletter data on signups from free editorial mentions.
- Traffic figures for directories are third-party estimates that vary several-fold between sources (DevHunt 2,652 to about 32,000; Peerlist 76,000 to about 270,000).
- Nothing reliable was found for self-hosted software newsletters, Android-focused outlets, or browser-extension directories.

---

## 8. Press for indie apps and tools: who covers them and how to pitch

### Takeaway
For small studios the reachable press is a handful of named editors who run recurring indie columns and recommendation newsletters; they are pitched by one short, personal email with a working product and ready assets. Almost all "how to pitch" material is third-party advice without outcome data.

### Cited Findings
- 9to5Mac runs a weekly Indie App Spotlight (Saturdays), open to apps that recently launched, had a major update, or are "otherwise interesting", by email to its editor — [9to5Mac Indie App Spotlight](https://9to5mac.com/guides/indie-app-spotlight/)
- MacStories publishes reviews of apps its writers have tested and has no public submission form; pitches go to editors through the contact page (third-party directory, snippet only) — [VentureList guide](https://venturelist.app/guides/promote-a-mac-or-ios-app)
- A developer's public press-outreach tracker notes that The Verge's general pitches address is for reported stories, not cold app pitches, and routes app suggestions to the Installer newsletter's author instead (third-party, snippet only) — [GitHub issue](https://github.com/brightdigit/atleast.app/issues/94)
- Third-party pitch advice (2026): under 150 words; lead with a reason this outlet's readers care (a narrowly solved problem, a significant release, an unusual technical approach, an accessibility improvement); "We launched a new app" gets deleted; do not guess private addresses; give price in real numbers, platforms, release date and store link; host the press kit on your own domain with raw screenshots; follow up once after 48–72 hours and once more after 5–7 days (snippets only) — [ASOHack press kit template](https://asohack.com/blog/mobile-app-press-kit-template), [AppWispr](https://www.appwispr.com/blog/indie-app-press-kit-sprint-produce-a-journalist-ready-asset-pack-in-90-minutes)
- A third-party guide warns that a spotlight on a crashing app is worse than none, so pitch after the app is stable (snippet only) — [VentureList guide](https://venturelist.app/guides/promote-a-mac-or-ios-app)
- Y Combinator advises its companies not to coordinate a Hacker News launch with press, and to launch on HN after any press exclusive ends — [YC Launch HN instructions](https://news.ycombinator.com/yli.html)

### Inferences
- Press for small studios is editor-by-editor, not outlet-by-outlet: the unit of work is one researched email to one named person whose recent pieces match the product.
- A press page with price, platforms, date, store link and raw images is a reusable asset that also serves newsletter writers and creators.
- A maximum of two follow-ups is the consistent norm in the advice found.

### Gaps
- No editor-authored 2025–2026 pitching guidance from the main Apple, Android, Windows, Linux or developer outlets was found, and no data on reply or coverage rates for app pitches.
- No measured download effect of a 9to5Mac, MacStories or Installer mention was found.
- Outlets for Android apps, browser extensions, self-hosted and business software were not identified from primary sources.

---

## 9. Sequencing a launch: burst versus drip, follow-up cadence, turning feedback into the next release

### Takeaway
Each launch venue gives a spike that is mostly over in 48 hours, and venues limit repeats (Hacker News: a small number of reposts after about a year without attention, and Show HN only for major overhauls; Product Hunt: only for significant new iterations), so the evidence favours a staggered sequence with fixes between steps over a single burst. Advice on the order of Product Hunt and Hacker News conflicts.

### Cited Findings
- About 92% of the GitHub-star effect of a successful Show HN is over within 48 hours (day one about 509 stars, day two about 40, days 3–7 about 9 a day) — [Dan King, 2026-04-23](https://danfking.github.io/blog/2026/04/23/show-hn-by-the-numbers/)
- In one tracked launch, Product Hunt and Show HN ran the same Tuesday morning and Reddit posts followed over three days; Product Hunt kept sending traffic into week two. Totals over 30 days: 15,770 visits, 983 trial signups, 51 paid, $969 monthly revenue; the founder had about 10 hours a week — [welaunch.sh, 2026-09-01](https://www.welaunch.sh/blog/launch-teardown-2026-we-tracked-one-product-across-product-hunt-reddit-and-hacke)
- Hacker News: reposts are allowed in small numbers if a story "has not had significant attention in the last year or so"; deleting and resubmitting is not; new features and upgrades are generally not a new Show HN but a major overhaul probably is — [HN FAQ](https://news.ycombinator.com/newsfaq.html), [Show HN rules](https://news.ycombinator.com/showhn.html)
- The second-chance pool gives an overlooked post one more front-page placement at the moderators' discretion; one founder reports the first submission got about 30 points, a moderator invited a repost, and the repost spent about 13 hours on the front page for 11,000 unique visitors and 300+ sign-ups (snippet only) — [HN item 26998308](https://news.ycombinator.com/item?id=26998308), [Indie Hackers postmortem](https://www.indiehackers.com/post/front-page-of-hn-the-full-postmortem-traffic-lessons-surprises-cbe9e0a7f6)
- Product Hunt says a product can launch again when there are "new significant product iterations" (snippet only) — [Product Hunt forum](https://www.producthunt.com/p/producthunt/how-often-should-you-launch-on-product-hunt)
- Order: several 2026 guides say Product Hunt first, then a differently framed, more technical Show HN two to four days later once first-wave bugs are fixed; another says developer tools should do Show HN first "when it's try-able" and Product Hunt "when it's polished" (snippets only) — [Smol Launch](https://smollaunch.com/compare/product-hunt-vs-hacker-news), [Science of Apps](https://scienceofapps.com/blog/product-hunt-vs-indie-hackers-vs-hacker-news/)
- A failed launch's lessons: build an audience first, re-measure every claim in the launch copy in launch week, pick a quiet day, stagger cross-posts by at least 48 hours and lead later posts with lessons, not "we're live" — [FeedPulse postmortem, 2026-11](https://feed-pulse.com/blog/product-hunt-launch-postmortem-2026)
- An open-source desktop client reached 1,000 GitHub stars in ten weeks with 41 releases in eleven weeks; the maintainer credits shipping early, adding a plugin system in week 4–5 so others could contribute, honest release notes, and fast public thanks for contributions over any single launch — [Tabularis, 2026-04-14](https://tabularis.dev/blog/from-zero-to-1000-github-stars)
- YC's guidance for launch day: keep the day free, reply as comments arrive, find something to agree with in each objection, and treat critics as helping win over silent readers — [YC Launch HN instructions](https://news.ycombinator.com/yli.html)
- Subreddit frequency caps bound any drip: for example one mention per 60 days in r/SaaS and one developer post per 30 days in r/macapps (third-party) — [Citenzo, 2026-11-08](https://citenzo.com/tools/reddit-self-promotion-rules/), [LeadsRover](https://leadsrover.io/subreddits/r/macapps)

### Inferences
- A workable shape: a small first exposure to test wording and find breakage; fix; then the main venue for the product type; then the second venue with a different framing days later; then per-community posts spaced to each community's cap. Each later step should carry something new (a fix prompted by feedback, a release, a lesson), because venues reject repeats without substance.
- Same-day cross-posting of similar text is both less effective (FeedPulse's lesson) and against Reddit's and X's duplicate-content wording.
- Feedback becomes distribution when the people who gave it are answered and credited in the next release note; the Tabularis account and the Threads/LinkedIn reply data point the same way.
- Since spikes last 48 hours and every caller wants the maker present, a launch calendar has to be built around the maker's availability to reply, not around platform timing tables.

### Gaps
- No controlled comparison of burst versus drip launches exists; the above rests on platform rules and single cases.
- No data on follow-up cadence (how soon and how often to return to a community) beyond the subreddit caps.

---

## 10. Community rules on AI-written posts and comments, and on undisclosed self-promotion (cross-channel summary)

### Takeaway
By late 2026 the technical communities reject AI-written text outright (Hacker News, Stack Overflow, Lobsters, r/programming, r/opensource), the large networks allow AI assistance but penalise generic or automated output (Reddit site-wide, LinkedIn, X), and nearly every venue requires affiliation to be stated. Several also prohibit automating the act of posting from a personal account, whatever the text says.

### Cited Findings

**AI-written text**
- Hacker News: "Please don't put generated text in HN posts. Write your text yourself"; for comments, "Don't post generated text or AI-edited text"; "please don't automate posting" — [HN guidelines](https://news.ycombinator.com/newsguidelines.html)
- Hacker News moderator, 2026: the rules "are never fully specified, and not all-or-nothing", and he did not notice LLM-style writing in one Show HN "because the community reaction to the project was so positive" — [HN item 47300772](https://news.ycombinator.com/item?id=47300772)
- Reddit site-wide: AI content "generally allowed" subject to community rules, but not if it "presents itself as human-generated"; tag it — [Reddit Help: Manipulated Content](https://support.reddithelp.com/hc/en-us/articles/41180423371156-Manipulated-Content-and-Misleading-Behavior)
- Reddit communities: r/opensource bars projects that use, are made by, or are for AI, and bars non-English speakers because moderators "cannot distinguish between AI-written and AI-translated" — [Help Net Security, 2026-10-26](https://helpnetsecurity.com/2026/10/26/reddit-r-opensource-ai-ban); r/programming's April 2026 LLM-content ban — [dev.to, 2026-04-22](https://dev.to/alanwest/rprogramming-just-banned-all-llm-posts-the-backlash-against-ai-slop-hit-critical-mass-knc)
- Lobsters: spam includes content "created without meaningful human authorship" — [Lobsters About](https://lobste.rs/about)
- mastodon.social: "use of generative AI must be disclosed" — [mastodon.social rules](https://mastodon.social/api/v1/instance/rules)
- LinkedIn: automated comments are not allowed and are hidden when detected; users can flag posts as AI slop; LinkedIn's product chief says AI use "isn't always bad" — [LinkedIn News, 2026-03-13](https://news.linkedin.com/2026/authentic-content-and-conversations), [Fortune, 2026-07-31](https://fortune.com/2026/07/31/linkedin-seems-like-ai-slop-button-billions-automated-comments-attempts/)
- X: AI reply bots need prior written approval; keyword-triggered automated replies are not permitted — [X Help: Automation rules](https://help.x.com/en/rules-and-policies/x-automation)
- Stack Overflow: generative AI in posts prohibited (policy mirror, revision July 29, 2026) — [policy mirror](https://toolongdidntread.it.com/companies/stack-overflow/guidelines/v/20260729_rev01)
- The Product Hunt and Bluesky pages read contain no general rule on AI-written text; Show HN's rules add "Don't post quickly-generated one-offs" about the product itself — [Product Hunt Featuring Guidelines](https://help.producthunt.com/en/articles/9883485-product-hunt-featuring-guidelines), [Bluesky Community Guidelines](https://bsky.social/about/support/community-guidelines), [Show HN rules](https://news.ycombinator.com/showhn.html)
- In 2025–2026 Show HN data, titles containing an AI word reached 100 points half as often (1.0% versus 2.0%) — [CodeTrendy, 2026-10-31](https://codetrendy.com/blog/show-hn-data-study)

**Self-promotion and disclosure**
- Hacker News: own work "part of the time"; never solicit votes or comments; no booster comments from friends — [HN guidelines](https://news.ycombinator.com/newsguidelines.html), [YC Launch HN instructions](https://news.ycombinator.com/yli.html)
- Reddit: no numeric site-wide ratio; moderators decide; r/SaaS requires disclosed affiliation; a Brand Affiliate tag exists — [Reddit Help: Spam](https://support.reddithelp.com/hc/en-us/articles/360043504051-Spam), [Citenzo, 2026-11-08](https://citenzo.com/tools/reddit-self-promotion-rules/), [Reddit Help: brand affiliate tag](https://support.reddithelp.com/hc/en-us/articles/23972085214484-What-s-a-brand-affiliate-tag)
- Lobsters: self-promotion under a quarter of one's activity; none for new users — [Lobsters About](https://lobste.rs/about)
- Bluesky: no "undisclosed commercial content, sponsored material, or advertising" — [Bluesky Community Guidelines](https://bsky.social/about/support/community-guidelines)
- Quora: state affiliation when answering about your own product (snippet only) — [Quora help](https://quoraadsupport.zendesk.com/hc/en-us/articles/360029041832)
- fosstodon: no commercial promotion at all — [fosstodon.org rules](https://fosstodon.org/api/v1/instance/rules)
- Product Hunt: no bought or inauthentic upvotes; personal accounts only — [Product Hunt Help: How Product Hunt works](https://help.producthunt.com/en/articles/17734306-1-how-product-hunt-works)

**Automating the posting step from a personal account**
- X: non-API automation "such as scripting the X website" may bring permanent suspension — [X Help: Automation rules](https://help.x.com/en/rules-and-policies/x-automation)
- LinkedIn: unauthorized bots, plug-ins and extensions that automate activity are not permitted; approved APIs and "authorized agentic tools" are — [LinkedIn Help](https://www.linkedin.com/help/linkedin/answer/a1341387)
- Reddit: programmatic activity outside its developer platform is limited to approved use cases; no identical or substantially similar content across subreddits — [Reddit Help: Responsible Builder Policy](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy)
- Discord: "Each account must be associated with a human, not a bot" — [Discord Community Guidelines](https://discord.com/guidelines)
- fosstodon: automated posting only if the account is also monitored and interacted from — [fosstodon.org rules](https://fosstodon.org/api/v1/instance/rules)

### Inferences
- Three tiers for a drafting tool: (a) venues where the person must write the text themselves and the tool may only supply facts and structure (Hacker News, Stack Overflow, Lobsters, AI-hostile subreddits); (b) venues where assisted drafts are tolerated if specific, disclosed and posted by the person (most of Reddit, Bluesky, Mastodon general servers, Product Hunt comments); (c) venues where assistance is fine but detection targets volume and sameness (LinkedIn, X).
- "Approved by the person, then posted from their account" satisfies the disclosure and authorship norms only if the person can truthfully stand behind the text, and it does not by itself satisfy the anti-automation wording on X, LinkedIn, Reddit and Discord; the safest reading of those rules is that the person performs the final submit, or an approved API is used.
- Affiliation statements are close to universal and cost little; undisclosed promotion is the most consistently punished behaviour across venues.

### Gaps
- No venue publishes how it detects AI-written text or its false-positive rate; LinkedIn mentions language and volume patterns only.
- Whether AI-assisted translation by non-native speakers is tolerated is unsettled (Hacker News moderator: not all-or-nothing; r/opensource: not accepted).
- Indie Hackers, Threads and Slack have no located written rule on AI-written posts.

---

## 11. Case studies 2024–2026 with numbers: where the first hundred and first thousand users came from, including failures

### Takeaway
Across the cases found, launch platforms and Hacker News supply the largest early spikes, Reddit and niche newsletters supply fewer but better-converting users, and directories and short video supply almost none; failures cluster around launching with no audience, misplaced effort on high-view low-intent formats, and rank without fit. Most cases are single, self-reported, and several are published by vendors.

### Cited Findings

**Multi-channel and first-customer evidence**
- 50 indie makers' main first-customer channel (from their own write-ups): launch platforms 30%, building in public on X 16%, direct outreach 12%, communities 10%, marketplaces and lifetime deals 10%, search and content 8%, existing audience 6%, viral post 4%, paid ads 4%. Seven of the 50 concern free users. Examples: about 30,000 visits yielded about 10 paying customers after one launch; about 100 personal emails yielded 5–7 customers; one maker launched widely and had no real customers for about a year. Published October 8, 2026 — [IndieMakerList, 2026-10-08](https://indiemakerlist.com/guides/how-indie-makers-got-their-first-100-customers/)
- B2B tool, two-person team, January 2026, 30 days: Show HN 9,340 visits, 587 signups, 21 paid; Product Hunt 4,820 visits, 312 signups, 19 paid; two subreddits 1,610 visits, 84 signups, 11 paid; total 983 signups and 51 paid ($969 monthly revenue). Vendor-published, unnamed author — [welaunch.sh, 2026-09-01](https://www.welaunch.sh/blog/launch-teardown-2026-we-tracked-one-product-across-product-hunt-reddit-and-hacke)
- Four Product Hunt launches in May 2026 finishing 2nd–6th: 71 to about 450 signups in seven days — [HappySupport roundup, 2026](https://www.happysupport.ai/en/blog/product-hunt-launch-roundup-2026)
- A link-management startup, March 2024: #1 of the day, week and month, 1,085 upvotes, 663 signups on launch day, about eight times its daily average (company-reported, via compilation) — [Shno compilation, 2026](https://www.shno.co/marketing-statistics/product-hunt-launch-statistics)

**Open source**
- Free desktop database client, 2026: about 270 stars at week 4, 1,000 at week 10, 1,086 stars, 70 forks, 15 contributors and 7,100+ downloads at week 11; channels named are Reddit, Hacker News, X, daily.dev and dev.to, then word of mouth; no per-channel split — [Tabularis, 2026-04-14](https://tabularis.dev/blog/from-zero-to-1000-github-stars)
- Top-scoring Show HN repositories gain a median of about 1.4 stars per point, nearly all within two days; several now-large projects gained few stars from their Show HN and grew by other means — [Dan King, 2026-04-23](https://danfking.github.io/blog/2026/04/23/show-hn-by-the-numbers/)
- An open-source billing company took six months to reach 1,000 stars, then 14 days to reach 1,500 after a Hacker News front-page run (company blog, snippet only) — [Lago](https://www.getlago.com/blog/how-we-got-our-first-1000-github-stars)

**Browser extensions and apps**
- A Chrome extension sat at about 60 users for weeks, then one social post took it to about 3,500 users in four days (snippet only) — [Padezhnov](https://padezhnov.com/en/blog/60-to-3-500-users-in-4-days-a-chrome-extension-case-study/)
- Consumer mobile apps with slideshow-driven growth report 10,000 to 100,000+ downloads (self-reported; see section 6) — [Social Growth Engineers](https://www.socialgrowthengineers.com/20k-downloads-from-one-single-format)

**Failures and weak results**
- Product Hunt, October 20, 2026: 1 upvote, 0 comments after six weeks of preparation and no audience — [FeedPulse postmortem, 2026-11](https://feed-pulse.com/blog/product-hunt-launch-postmortem-2026)
- Product Hunt #1 of the day in 2024 with 612 upvotes converted 1 paying customer (second-hand) — [Shno compilation, 2026](https://www.shno.co/marketing-statistics/product-hunt-launch-statistics)
- About 160 directory submissions produced 171 visits and 2 traced signups; another founder joined about 30 directories in a month and got no users — [dev.to, 2026-12-18](https://dev.to/avinash201199/which-startup-directories-are-worth-submitting-to-in-2026-bmm)
- 12,400 short-video views produced 37 visitors, 4 downloads, 0 sign-ups; 15 Shorts produced 2,674 views and 1 subscriber (snippets only) — [Indie Hackers](https://www.indiehackers.com/post/12-400-views-37-visitors-4-downloads-0-sign-ups-then-i-installed-my-own-app-like-a-stranger-XhSIHoxmY6Stx7C7ZADo), [dev.to](https://dev.to/fxdgif/15-youtube-shorts-2674-views-1-subscriber-promoting-a-dev-tool-without-showing-my-face-2m8j)
- Show HN base rate, October 2025–September 2026: a third of posts never pass 1 point and 62% get no comments — [CodeTrendy, 2026-10-31](https://codetrendy.com/blog/show-hn-data-study)
- A nine-year-old, 300-star solo open-source package became ineligible to be posted in r/opensource under the October 2026 rules — [Help Net Security, 2026-10-26](https://helpnetsecurity.com/2026/10/26/reddit-r-opensource-ai-ban)
- A newsletter sponsorship that produced 1,003 clicks and no signups (snippet only) — [Hackmamba](https://hackmamba.io/tech-influencer-marketing/developer-newsletters-to-sponsor/)

### Inferences
- Visits and paying users come from different places: in the one launch with full funnel data, Hacker News gave 60% of signups but the lowest paid rate, and Reddit gave 9% of signups at the highest paid rate. Channel plans should be judged on activated or paying users, not visits.
- The first hundred users most often come from one launch venue plus direct, personal contact; the first thousand need something that repeats (releases, contributors, search, an audience).
- The common failure is expecting a venue to supply an audience. Product Hunt, short video and directories all amplify existing demand and return near zero without it.
- Realistic planning numbers for a small studio from the cases above: a Show HN that reaches the front page, several thousand visits and a few hundred signups; a featured Product Hunt top-six finish, roughly 70–450 signups; two good subreddit posts, tens of signups; a directory, single digits.

### Gaps
- Few cases give a full funnel by channel; the best one is vendor-published with no named author, and it is a single product.
- No 2024–2026 case with numbers was found for self-hosted software via its subreddit, for Mac or iOS apps via press, or for small business software via LinkedIn.
- No well-documented case of an account ban followed by a published analysis was found; ban accounts in circulation are anecdotes inside vendor posts.
- Survivorship bias is strong: makers publish wins and dramatic failures, rarely the ordinary 2-point Show HN.
