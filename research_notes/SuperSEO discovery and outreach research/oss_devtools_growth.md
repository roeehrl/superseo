# How open-source projects and developer tools gain users, stars and contributors, and what GitHub exposes to an outside tool (state as of 2026-12-25)

Reading notes for the report writer:

- Every bullet carries its source and the source's date. "Undated docs" means a live documentation page with no visible date, read on 2026-12-25.
- "[third-party]" marks analyses, press and vendor material. "[not opened]" marks a claim taken from a search-result summary whose page I did not read in full; treat those as leads, not as verified facts.
- github.blog URLs now redirect to blog.github.com; I cite the address that was actually read.
- Legal questions were out of scope and were not researched.

## 1. GitHub discovery: Trending, Explore, topics, search, star velocity, fake stars, README and social preview, releases, Discussions, good first issues, and 2025–2026 changes

### Takeaway
GitHub documents its discovery surfaces (Explore, Trending, topic pages, search, labels) but publishes no ranking rules for Trending or "best match" search; outside analyses agree only that short-term star gain drives Trending. The two 2026 changes that matter most to an outside tool are that public stargazer and watcher lists were closed to everyone except admins and collaborators on 22 July 2026 (replaced on 4 September 2026 by an identity-free star-history endpoint), and that maintainers gained settings to restrict or disable pull requests and issues in response to a flood of low-quality, often agent-written contributions.

### Cited Findings

**Surfaces GitHub itself documents**
- Explore gives personalised project and beginner-issue suggestions "based on your past contributions, stars, and other activities"; Trending shows currently popular repositories; topic pages (github.com/topics/<topic>) list projects and good first issues; Copilot Chat can compile repositories matching criteria such as beginner-friendly labels and a minimum star count; `good first issue` and `help wanted` labels are filterable — [GitHub Docs, Finding ways to contribute to open source](https://docs.github.com/en/get-started/exploring-projects-on-github/finding-ways-to-contribute-to-open-source-on-github) (undated docs)
- Topics: maximum 20 per repository; lowercase letters, numbers and hyphens; 50 characters or fewer; GitHub analyses public repository content and suggests topics that admins accept or decline; topics show on the repository sidebar, topic pages, github.com/topics and in search; featured topics are curated through the `github/explore` repository — [GitHub Docs, Classifying your repository with topics](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics) (undated docs)
- Search: results are sorted by "best match" by default (factors not disclosed); repository search can instead sort by `stars`, `forks`, `help-wanted-issues` or `updated`; each search returns at most 1,000 results; `GET /search/topics` supports `is:featured` — [GitHub Docs, REST search](https://docs.github.com/en/rest/search/search) (undated docs)
- Good first issues: applying the `good first issue` label lets people find issues by label, and GitHub "uses an algorithm to determine the most approachable issues in each repository" and surfaces them; the page names no criteria — [GitHub Docs, Encouraging helpful contributions with labels](https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/encouraging-helpful-contributions-to-your-project-with-labels) (undated docs)
- Social preview image: 1280 × 640 px recommended, 640 × 320 px minimum, under 1 MB, PNG/JPG/GIF; without one, links show basic repository information and the owner's avatar — [GitHub Docs, Customizing your repository's social media preview](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview) (undated docs)
- Releases: subscribers can be notified of new releases without other repository activity; up to 1,000 assets per release, each under 2 GiB, no limit on total size or bandwidth; release notes can be generated from a template; the Releases API exposes asset download counts — [GitHub Docs, About releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) (undated docs)
- Discussions: a central place for announcements, questions (answers can be marked), polls and decisions; discussions can be pinned; open-ended issues can be converted — [GitHub Docs, About discussions](https://docs.github.com/en/discussions/collaborating-with-your-community-using-discussions/about-discussions) (undated docs)

**Trending and star velocity (no official rule; third-party evidence)**
- No GitHub documentation of the Trending algorithm was found. OSSInsight calls it a black box and ranks its own alternative by recent star velocity and activity events [third-party, not opened] — [OSSInsight](https://ossinsight.io/blog/introducing-trending-page); a community post infers the dominant signal is star gain over the past 24–48 hours, explicitly from observation, not documentation [third-party, not opened] — [dev.to](https://dev.to/iris1031/how-to-get-on-github-trending-the-algorithm-the-tactics-and-the-real-data-o5b)
- A survey of 791 developers found about three in four consider the number of stars before using or contributing to a project; the same paper found four distinct star-growth patterns among the 5,000 most-starred repositories — [Borges & Valente, Journal of Systems and Software 2018](https://arxiv.org/abs/1811.07643) (Nov 2018)
- For Show HN posts scoring 258+, the median project went from 0.4 stars/day to 509 on day 1, 40 on day 2, about 9/day on days 3–7 and zero on days 8–30; about 92% of the star impact landed within 48 hours [third-party] — [Daniel King, Show HN by the Numbers](https://danfking.github.io/blog/2026/04/23/show-hn-by-the-numbers/) (23 Apr 2026)

**Fake stars**
- GitHub's Acceptable Use Policies prohibit "inauthentic interactions, such as fake accounts and automated inauthentic activity", "rank abuse, such as automated starring or following", and activity incentivised by rewards such as airdrops, tokens, credits, gifts or give-aways; GitHub retains discretion to suspend or terminate accounts or remove content — [GitHub Acceptable Use Policies](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies) (undated; page source carries a 2026-03-11 localisation marker)
- The StarScout study flagged 6.0 million suspected fake stars and 18,617 repositories with fake-star campaigns between July 2019 and December 2024, with a two-orders-of-magnitude rise in 2024; flagged repositories and accounts were deleted at much higher rates than random ones [third-party academic] — [He et al., arXiv 2412.13459v2](https://arxiv.org/html/2412.13459v2) (v2 6 Sep 2025; accepted at ICSE 2026)
- The same study's abstract: fake stars have a promotion effect only in the short term (under two months) and become a liability in the long term — [arXiv 2412.13459 abstract](https://arxiv.org/abs/2412.13459) (6 Sep 2025)

**README evidence (correlational, third-party academic)**
- A study of 1,950 READMEs across ten languages found popular projects' READMEs are organised with lists and images and include links [not opened beyond summary] — [arXiv 2206.10772](https://arxiv.org/abs/2206.10772) (2022)
- A study of 5,000 repositories found README quality (organisation, being up to date) positively correlated with popularity [not opened beyond summary] — [Wang, Wang & Chen, JSS 2023](https://petertsehsun.github.io/papers/jss_2023_readme.pdf) (2023)

**GitHub changes in 2025–2026 that affect discovery**
- 30 June 2026: GitHub announced that the list-stargazers endpoint (`/repos/{owner}/{repo}/stargazers`) and list-watchers endpoint (`/repos/{owner}/{repo}/subscribers`) would be limited to admins and collaborators, that the web views `/stargazers`, `/stargazers/you_know` and `/watchers` would be restricted the same way, and that `/users/{username}/subscriptions` was deprecated (empty responses, later removal). Stated reason: the lists were being misused for spam — [GitHub Changelog](https://blog.github.com/changelog/2026-06-30-upcoming-access-restrictions-to-public-api-endpoints-and-ui-views/) (30 Jun 2026)
- The restriction took effect on 22 July 2026; unauthorised callers get an empty response or `403`. GitHub says bad actors scraped stargazer lists for spam and phishing; afterwards the database served about 60% fewer stargazer requests — [GitHub Engineering blog](https://blog.github.com/engineering/architecture-optimization/from-2500-requests-to-24-rebuilding-star-history-without-the-stargazers/) (14 Oct 2026)
- 4 September 2026: GitHub released a star-history REST endpoint returning historical star counts with timestamps and no stargazer identities — [GitHub Changelog](https://blog.github.com/changelog/2026-09-04-new-api-endpoint-provides-privacy-safe-star-history-data/) (4 Sep 2026)
- Third-party account of the breakage: after the restriction, star-history charts for repositories the caller did not own returned "Not Found"; only an owner's or collaborator's token still worked [third-party] — [Star History blog](https://www.star-history.com/blog/github-stargazer-api-restriction) (6 Jul 2026, updated Sep 2026)
- February 2026: maintainers can limit pull-request creation to collaborators or disable pull requests entirely; pinned issue comments and temporary interaction limits also shipped; GitHub is exploring requiring a linked issue before a PR, automated triage against CONTRIBUTING.md, and contributor trust signals — [GitHub Blog, "Welcome to the Eternal September of open source"](https://blog.github.com/2026-02-12-welcome-to-the-eternal-september-of-open-source-heres-what-we-plan-to-do-for-maintainers) (12 Feb 2026, Ashley Wolf)
- June 2026: a cap on how many open PRs a user without write access may have in one repository (17 June), with agent-opened PRs counting toward it, and a setting restricting issue creation to collaborators (29 June) [third-party and changelog URLs, not opened] — [Gigazine](https://gigazine.net/gsc_news/en/20260618-github-limit-pull-request) (18 Jun 2026); [Visual Studio Magazine](https://visualstudiomagazine.com/articles/2026/06/30/github-extends-contribution-controls-from-prs-to-issues.aspx) (30 Jun 2026); [GitHub Changelog](https://github.blog/changelog/2026-06-29-restrict-issue-creation-to-collaborators-only/) (29 Jun 2026)
- Octoverse 2026 (data 1 Oct 2025–30 Sep 2026): 225 million+ developers; 2.5 billion public contributions (1.12 billion the year before); more than 40% of pull requests started with an agent's first draft by September 2026 (17% in March); repositories created in 2026 with an agent configuration file logged eight times as many commits as those without; GitHub's "most engaged projects" ranking blends stars, forks and distinct PR and issue creators — [GitHub Blog, Octoverse 2026](https://blog.github.com/news-insights/octoverse/octoverse-commits-pushes-reach-new-highs-in-2026-as-developers-build-with-agents/) (28 Oct 2026, edited 6 Nov 2026)

### Inferences
- A tool can no longer list who starred or watches a repository it does not administer, so stargazer-based outreach, lookalike analysis and third-party star audits are closed off; aggregate star history (weekly buckets with daily counts) remains available.
- Because the documented effect of a launch spike is a one-to-two-day burst, and Trending is believed to key on short-term star gain, concentrating a launch into one or two days is what the available evidence supports; nothing found shows a durable effect from the spike itself.
- Fake or incentivised stars are prohibited, detectable by published methods, and associated with later deletion; a platform should neither buy nor reward stars, including through give-aways.
- With pull requests and issues now gateable per repository, an agent that opens PRs on other people's projects must expect to be blocked or counted against a per-user cap.

### Gaps
- The Trending algorithm, the "best match" search factors and the criteria for good-first-issue recommendations are not published; everything on Trending is third-party inference.
- I found no 2025–2026 official change to Trending, Explore or topic pages.
- The exact pull-request settings behaviour is reported inconsistently (whether a disabled PR tab stays visible), and two changelog dates (4 and 13 February 2026) exist for the same announcement; I did not open the changelog entries.
- No study isolating the effect of GIFs, badges or the social preview image on stars was found.

## 2. Launch channels for developer tools and their practical rules

### Takeaway
Through 2026 the main launch venues tightened rules against machine-written posts and drive-by self-promotion: Hacker News bans generated text and restricted Show HN for new accounts, Lobsters blocks self-promotion for an account's first 70 days, r/opensource excludes young, solo and AI-related projects, and curated lists and newsletters refuse LLM-written submissions. The measurable payoff from a successful Show HN is real but short-lived and loosely tied to score.

### Cited Findings

**Hacker News / Show HN**
- Show HN is for things people can run or hold; off topic are "blog posts, sign-up pages, newsletters, lists, and other reading material"; the work must be something the poster worked on personally and is around to discuss; it should be easy to try, ideally without sign-up; "Please don't ask friends to upvote or comment"; "Don't post quickly-generated one-offs; anybody can do that now" — [Show HN guidelines](https://news.ycombinator.com/showhn.html) (undated; read 2026-12-25)
- General guidelines: "Please don't use HN primarily for promotion"; "Don't solicit upvotes, comments, or submissions"; "Please don't put generated text in HN posts"; "please don't automate posting"; "Don't post generated text or AI-edited text" in comments — [Hacker News Guidelines](https://news.ycombinator.com/newsguidelines.html) (undated; read 2026-12-25)
- March 2026: in the thread "Ask HN: Please restrict new accounts from posting", moderator dang wrote "We're going to at least restrict Show HNs for a while", "Just new ones for now", and declined to publish thresholds because that "would just be an invitation to game the system"; he pointed to news.ycombinator.com/showlim — [Hacker News item 47300329](https://news.ycombinator.com/item?id=47300329) (shown as "9 months ago", about March 2026)
- Scale and odds [third-party]: 188,085 Show HN posts from 2012 to April 2026, 28,302 in 2025; median score 2, 90th percentile 24, 99th percentile 263; 27% link to a GitHub repository — [Daniel King](https://danfking.github.io/blog/2026/04/23/show-hn-by-the-numbers/) (23 Apr 2026)
- Score versus stars [third-party]: correlation r = 0.285 (about 8% of variance); comments r = 0.102; median about 1.4 stars per upvote within 48 hours; best slot for reaching 50+ points was Monday 00:00 UTC (10.8%), worst Thursday 06:00 UTC (2.6%); AI/ML and CLI tools convert slightly better than average — [Daniel King](https://danfking.github.io/blog/2026/04/23/show-hn-by-the-numbers/) (23 Apr 2026)
- A preprint on 138 AI-tool launches (2024–2025) found average gains of 121 stars in 24 hours, 189 in 48 hours and 289 in a week after Hacker News exposure, with posting time a key factor and no statistical advantage for the "Show HN" tag after controls [third-party academic] — [Kraishan, arXiv 2511.04453](https://arxiv.org/abs/2511.04453) (6 Nov 2025)

**Lobsters**
- Invitation-only; "self-promo should be less than a quarter of one's stories and comments in the last year"; the site should not be used as a "write-only tool for product announcements"; for their first 70 days new users cannot submit self-promotion, cannot use the `show` or `vibecoding` tags, and cannot submit links to domains the site has not seen; content "created without meaningful human authorship" is spam; ranking comes from equal user votes with public per-tag hotness modifiers — [Lobsters About](https://lobste.rs/about) (undated; read 2026-12-25)

**Reddit**
- r/opensource, post of 24 October 2026 ("Your tokens aren't valuable: No more AI") [third-party press]: projects must be at least one year old, actively maintained, have multiple contributors ("subjectively 3+"), an existing community, and must not be intended for AI (such as MCP servers); projects that clearly use AI are not wanted; posting LLM output brings a permanent ban — [Linux Magazine](https://www.linux-magazine.com/Online/News/r-opensource-Bans-AI-Assisted-and-AI-Related-Projects) (30 Oct 2026)
- Same change, further details [third-party press]: an OSI licence is required; the poster's Reddit account must be at least a year old with significant contributions; asking moderators for an exception after posting brings a permanent ban; a moderator said "There's no 'objective' way to implement this policy"; a nine-year-old, 300-star, no-AI package was excluded for having one maintainer — [Help Net Security](https://www.helpnetsecurity.com/2026/10/26/reddit-r-opensource-ai-ban) (26 Oct 2026)
- r/programming ran a trial ban on AI/LLM content in April 2026 [third-party; article body not readable] — [Tom's Hardware](https://www.tomshardware.com/tech-industry/artificial-intelligence/the-largest-programming-community-on-reddit-just-banned-all-content-related-to-ai-llms-r-programming-is-prioritizing-only-high-quality-discussions-about-ai); one report says the blanket ban was later replaced by quality-and-relevance rules [third-party, not opened] — [AI Weekly](https://aiweekly.co/alerts/rprogramming-replaces-ai-ban-with-quality-rules)
- r/selfhosted: a single personal blog reports a moderator rule that AI-assisted and "vibe-coded" projects — those under a month old, with a single collaborator, or with obvious signs of vibe-coding — may be posted only on Fridays ("Vibe Code Friday") [third-party, unverified, no link to the announcement] — [Petie Clark blog](https://blog.petieclark.com/the-vibe-code-backlash-is-real-and-im-somewhere-in-the-middle/) (Feb 2026)
- The separate Lemmy community selfhosted@lemmy.world adopted, by community vote, an `[AIP]` tag for promotional posts where AI was used in development in any capacity, with a required disclosure reply (stage and level of AI involvement) or removal [third-party, not opened] — [mirror of the rules post](https://deddit.petersanchez.com/g/selfhosted@lemmy.world/p/8zmvWp42vmcdKvw18x-AI--Promotional-Post-Expanded-Rules) (July 2026)

**dev.to and daily.dev**
- DEV allows AI-assisted and AI-generated articles if they disclose the AI involvement in the post (for example with the #ABotWroteThis tag) and do not "promote any business, program, or course (including your own)"; violations can lead to suspension — [DEV, Guidelines for AI-assisted Articles](https://dev.to/devteam/guidelines-for-ai-assisted-articles-on-dev-17n6) (page shows last update 9 Jan 2023; a search summary gave April 2024)
- daily.dev: anyone can post through the composer to "Everyone" and/or up to three Squads; posts to Everyone from accounts under 250 reputation do not reach other people's feeds; suggesting a source needs 250 reputation and company and personal blogs are not eligible as sources; Community Picks was retired in 2025; paid Boost shows a post labelled as promoted — [daily.dev docs, How to get featured](https://docs.daily.dev/how-to-get-featured/) (last updated 7 Nov 2026)

**Newsletters and curated lists**
- Console reviews 2–3 developer tools a week; criteria include "Is the primary user a developer?", self-service sign-up and "Does it have good documentation?"; reviews are never sponsored (ads are separate and marked); submit by email; its beta listing takes only pre-1.0 or beta/preview releases — [Console, Selection criteria](https://console.dev/selection-criteria) (undated; read 2026-12-25)
- This Week in Rust takes submissions as pull requests against the next issue's draft; "We don't accept articles written by LLMs"; paywalled or email-gated content is refused; the "CFP – Projects" section was eliminated as of issue #680 — [This Week in Rust README](https://raw.githubusercontent.com/rust-lang/this-week-in-rust/master/README.md) (read 2026-12-25)
- The main `awesome` list requires a submitted list to be at least 30 days old, the submitter to review at least four other open pull requests, no unmaintained, archived, deprecated or undocumented items, and states "Fully AI-generated pull requests are not accepted" — [sindresorhus/awesome pull request template](https://raw.githubusercontent.com/sindresorhus/awesome/main/pull_request_template.md) (read 2026-12-25)
- awesome-selfhosted requires software "first released more than 4 months ago" with tagged releases, a free and open-source licence and working install instructions; projects with no activity for 6–12 months may be removed; "Machine/LLM-generated contributions are not allowed and will result in a ban" — [awesome-selfhosted-data CONTRIBUTING](https://raw.githubusercontent.com/awesome-selfhosted/awesome-selfhosted-data/master/CONTRIBUTING.md) (read 2026-12-25)

### Inferences
- A platform that drafts or auto-posts launch text would break the written rules of Hacker News, Lobsters, r/opensource, This Week in Rust and the major awesome lists; on these venues the safe role for software is preparation (timing, checklist, assets), with a human account holder writing and posting.
- Account history is now a gate: Hacker News (undisclosed thresholds), Lobsters (70 days, invitation), daily.dev (250 reputation) and r/opensource (one-year account) all require prior participation, so accounts must be built up well before a launch.
- Project age is a second gate: 30 days (awesome, Homebrew), 4 months (awesome-selfhosted), one year (r/opensource). A launch calendar has to sequence channels by these ages.
- Tooling around AI coding agents is explicitly unwelcome on r/opensource ("intended for AI (such as MCPs)"), so that product shape needs other venues.

### Gaps
- Reddit pages could not be fetched, so no subreddit rule here is quoted from Reddit itself. Current rules of r/programming, r/selfhosted, r/rust, r/commandline and r/macapps were not verified; the r/programming outcome is reported inconsistently across secondary sources.
- Whether the Show HN restriction on new accounts is still in force in December 2026 is not confirmed.
- No reliable source was found for how developer podcasts choose projects, nor for TLDR's submission rules. A search summary said Changelog News encourages self-submission, but I could not tie it to a specific page.
- A reported August 2026 "AI Disclosure" feature with structured tiers on DEV was seen only through a third-party mirror.

## 3. Package managers as distribution and discovery, and which publish download statistics

### Takeaway
Homebrew core has explicit popularity thresholds (75 stars, or 225 if self-submitted, with alternatives in forks and watchers) and a 30-day minimum repository age, while a third-party tap has no threshold but since Homebrew 6.0.0 must be explicitly trusted by the user. npm, PyPI, crates.io, Homebrew and GitHub Releases all expose download numbers a program can read; winget documents none.

### Cited Findings

**Homebrew**
- Notability: a standard submission must meet any one of 30 forks, 30 watchers or 75 stars; a self-submission (submitter owns the repository or is a commit author at the project's domain) needs 90 forks, 90 watchers or 225 stars; a repository under 30 days old is normally ineligible; upstream must be actively maintained and a working `livecheck` is required; software that fails the criteria "can generally be maintained in a third-party tap" — [Homebrew Package Acceptance Policy](https://docs.brew.sh/Package-Acceptance-Policy) (undated docs)
- Core formulae must be open source under a licence compatible with the Debian Free Software Guidelines, build from source (or install platform-independent output), and have a stable release with an immutable tag; proprietary or binary-only software belongs in a cask; a formula whose main output is a macOS `.app` bundle is not eligible — [Homebrew Acceptable Formulae](https://docs.brew.sh/Acceptable-Formulae) (undated docs)
- Casks must pass Homebrew's Gatekeeper checks and "must not require System Integrity Protection or Gatekeeper to be disabled or bypassed"; the shared notability metrics may not fit an established app whose repository only hosts binaries — [Homebrew Acceptable Casks](https://docs.brew.sh/Acceptable-Casks) (undated docs)
- "Casks that fail macOS Gatekeeper checks, deprecated in 5.0.0, remain on track to be disabled in September 2026"; taps and tap-qualified formulae and casks must now "be explicitly trusted before their code is evaluated or run" (official taps stay trusted); `brew bundle` gained winget support; macOS Intel moved to Tier 3 in September 2026 — [Homebrew 6.0.0 release notes](https://brew.sh/2026/06/11/homebrew-6.0.0/) (11 Jun 2026)
- Statistics: public JSON at `/api/analytics/{install|install-on-request|build-error|cask-install}/{30d|90d|365d}.json`, plus per-formula and per-cask JSON; third-party packages keep their tap-qualified names in the reports — [Homebrew Formulae JSON API](https://formulae.brew.sh/docs/api/) (undated docs)
- Analytics events are kept 365 days; events can include non-private GitHub tap names; counts measure install operations, not unique users; users can opt out — [Homebrew Analytics](https://docs.brew.sh/Analytics) (undated docs)

**Windows**
- winget: submit a manifest by pull request to `microsoft/winget-pkgs`; automated validation runs the installer through several antivirus programs, then a moderator reviews; the installer must support non-interactive install, install and uninstall for admins and non-admins, and come directly from the publisher's site over HTTPS; one manifest per submission; a PR awaiting author feedback is closed after 10 days; "Microsoft reserves the right to refuse a submission for any reason"; the page states no popularity threshold and no download statistics — [Microsoft Learn, Submit your manifest to the repository](https://learn.microsoft.com/en-us/windows/package-manager/package/repository) (updated 14 Jul 2026)
- Scoop main bucket: "a reasonably well-known and widely used developer tool" (GitHub example: "at least 500 stars and 150 forks"), latest stable full version, fairly standard install, non-GUI — [Scoop wiki, Criteria for including apps in the main bucket](https://raw.githubusercontent.com/wiki/ScoopInstaller/Scoop/Criteria-for-including-apps-in-the-main-bucket.md) (read 2026-12-25)

**Language registries and containers**
- npm: `https://api.npmjs.org/downloads/point/{period}/{package}` and `/downloads/range/...` with `last-day`, `last-week`, `last-month`, `last-year` or date ranges; bulk queries up to 128 packages and 365 days (scoped packages not supported in bulk); single queries limited to 18 months; earliest data 10 January 2015; per-version counts for the previous 7 days — [npm registry, download-counts.md](https://raw.githubusercontent.com/npm/registry/main/docs/download-counts.md) (read 2026-12-25)
- PyPI: download logs stream into the public BigQuery table `bigquery-public-data.pypi.file_downloads` (one row per download, with installer and Python version); PyPI shows no counts on project pages because of caching, inaccuracy (pip cache, mirrors, inflation) and limited usefulness; BigQuery's free tier is 1 TB of queries a month — [Python Packaging User Guide](https://packaging.python.org/en/latest/guides/analyzing-pypi-package-downloads/) (undated docs)
- pypistats.org API: `/api/packages/<package>/{recent|overall|python_major|python_minor|system}`; time series kept 180 days; IP-based rate limiting; data updates once a day — [PyPI Stats API](https://pypistats.org/api/) (undated)
- crates.io: API users must stay at or below 1 request per second and send an identifying user-agent; a database dump is published every 24 hours at static.crates.io/db-dump.tar.gz — [Rust RFC 3463, crates.io policy update](https://rust-lang.github.io/rfcs/3463-crates-io-policy-update.html) (RFC opened 24 Jul 2023); the dump's `version_downloads` table holds the last 90 days of per-day, per-version counts [not opened] — [crates.io discussion 7973](https://github.com/rust-lang/crates.io/discussions/7973)
- Docker Hub: the API reference lists `GET /v2/namespaces/{namespace}/repositories/{repository}`, with `X-RateLimit-*` headers and `429` plus `Retry-After` on excess — [Docker Hub API reference](https://docs.docker.com/reference/api/hub/latest/) (undated docs); a Docker forum user reports reading `pull_count` from `hub.docker.com/v2/repositories/<namespace>/<image>` [third-party, not opened] — [Docker forums](https://forums.docker.com/t/rate-limits-to-get-pull-counts/147339)
- GitHub Releases: each release asset object includes `download_count` (`GET /repos/{owner}/{repo}/releases/{release_id}/assets`, up to 100 per page) — [GitHub Docs, REST release assets](https://docs.github.com/en/rest/releases/assets) (undated docs)

**Linux**
- AUR: the aurweb RPC (v5 `type=search` / `type=info`) returns `NumVotes` and `Popularity` per package [not opened beyond summary] — [ArchWiki, Aurweb RPC interface](https://wiki.archlinux.org/title/Aurweb_RPC_interface)
- Flathub publishes aggregate statistics, and forum posts describe per-day JSON files with per-app download figures and an API sort by `installs_last_month` [third-party forum, unverified paths] — [Flathub statistics](https://flathub.org/en/statistics); [Flathub Discourse](https://discourse.flathub.org/t/flathub-stats-number-of-downloads/1744)

**Summary: download statistics a program can read**

| Channel | Readable by a program? | Source |
|---|---|---|
| Homebrew core and cask | Yes: public JSON, 30/90/365 days | [formulae.brew.sh API](https://formulae.brew.sh/docs/api/) |
| Homebrew third-party tap | Partly: tap-qualified names appear in public reports; no dedicated endpoint documented | [formulae.brew.sh API](https://formulae.brew.sh/docs/api/) |
| npm | Yes: daily counts, up to 18 months per query | [npm download-counts](https://raw.githubusercontent.com/npm/registry/main/docs/download-counts.md) |
| PyPI | Yes: BigQuery; pypistats.org (180 days) | [PyPA guide](https://packaging.python.org/en/latest/guides/analyzing-pypi-package-downloads/); [pypistats](https://pypistats.org/api/) |
| crates.io | Yes: API and daily dump (90 days per-version) | [RFC 3463](https://rust-lang.github.io/rfcs/3463-crates-io-policy-update.html) |
| GitHub Releases | Yes: `download_count` per asset (cumulative) | [GitHub Docs](https://docs.github.com/en/rest/releases/assets) |
| Docker Hub | Likely: `pull_count` reported by users; field not confirmed in the reference | [Docker forums](https://forums.docker.com/t/rate-limits-to-get-pull-counts/147339) |
| AUR | Votes and popularity, not downloads | [ArchWiki](https://wiki.archlinux.org/title/Aurweb_RPC_interface) |
| winget | None documented | [Microsoft Learn](https://learn.microsoft.com/en-us/windows/package-manager/package/repository) |

### Inferences
- For a new CLI from a small studio, the realistic path is own tap first (no threshold, but users now meet a trust step), then homebrew/core once the repository is 30 days old and has 225 stars (self-submitted) or someone else submits it at 75.
- Mac utilities distributed as casks need a signed and notarised build; unsigned apps can no longer rely on the official cask tap.
- Most download counters retain limited history (PyPI Stats 180 days, crates.io 90 days per version, Homebrew 365 days), so a platform should snapshot them on a schedule, as with GitHub traffic.
- Download counts everywhere include mirrors, CI and bots, and Homebrew counts operations, not people; they suit trend lines, not user counts.

### Gaps
- Whether Homebrew actually disabled Gatekeeper-failing casks in September 2026 was not confirmed from a post-September source; affected casks were observed carrying `disable! date: "2026-09-01"` [not opened].
- Scoop Extras criteria (the contributing file returned 404), winget download statistics, Snap Store metrics, Debian popcon and Repology API details were not verified.
- The exact Docker Hub response schema (`pull_count`, `star_count`) and numeric rate limit were not confirmed in the official reference.
- The live crates.io data-access page could not be read (JavaScript-rendered); the rule is cited from the RFC that proposed it.

## 4. Discovery through the AI agent ecosystem in 2026

### Takeaway
There are now formal listing channels with their own review and metrics — the official MCP Registry (still in preview, metadata only, feeding downstream marketplaces), the GitHub MCP Registry, and Anthropic's plugin directory with a submission portal — while Agent Skills became a cross-vendor standard with no built-in discovery mechanism. Evidence on being "recommended by agents" is early: one independent study shows coding agents have strong default picks and often build instead of adopting, and llms.txt is mostly unread except by coding and agentic tools.

### Cited Findings

**MCP registries**
- The official MCP Registry "is currently in preview"; it is "the official centralized metadata repository for publicly accessible MCP servers", backed by Anthropic, GitHub, PulseMCP and Microsoft; it hosts metadata (`server.json`) pointing at packages on npm, PyPI, Docker Hub and others; it supports open- and closed-source servers but not private ones; names are reverse-DNS namespaces (`io.github.username/server` or `com.example/server`) verified through GitHub, DNS or HTTP challenges; it is "intended to be consumed primarily by downstream aggregators" (polling about hourly), not directly by host applications; security scanning is delegated to package registries and aggregators — [MCP Registry documentation](https://modelcontextprotocol.io/registry/about) (undated; read 2026-12-25)
- GitHub launched its own MCP Registry on 16 September 2025; listings link to GitHub repositories and can be sorted by stars and community activity; servers self-published to the community registry are meant to appear there automatically [not opened] — [GitHub Changelog](https://github.blog/changelog/2025-09-16-github-mcp-registry-the-fastest-way-to-discover-ai-tools/) (16 Sep 2025)

**Plugin and skills marketplaces**
- Anthropic's directory: a plugin is submitted from a GitHub repository through the developer portal at claude.ai/directory/manage; the repository may be private during review but must be public before the listing goes live; each version gets validation plus a security scan and may be held for a human reviewer; an organisation can create up to 10 submissions per 24 hours; updates flow from the tracked branch or tag by push webhook or scheduled check; a published plugin has a Usage tab showing "installs, versions, runs, and error rates"; listed plugins can be added from claude.ai and used in chat, Cowork and Claude Code — [Claude Docs, Submit your plugin](https://claude.com/docs/plugins/submit.md) (undated; read 2026-12-25)
- The submission portal was announced as generally available on 25 September 2026 [not opened] — [Claude changelog](https://claude.com/changelog/claude-directory-submission-portal) (25 Sep 2026)
- In Claude Code the official marketplace is available automatically, a community marketplace exists, and anyone can host their own marketplace [not opened] — [Claude Code Docs, Discover plugins](https://code.claude.com/docs/en/discover-plugins)
- Agent Skills was donated to the Agentic AI Foundation (Linux Foundation) on 22 October 2026; more than 70 agent platforms have integrated it, including ChatGPT, Cursor, GitHub Copilot and VS Code; 1 million skills have been published and nearly 280 million installed; the spec lives at agentskills.io; the announcement describes no directory or discovery mechanism — [Anthropic](https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation) (22 Oct 2026)
- awesome-mcp-servers was among the fastest-growing community projects by distinct contributors in the Octoverse year — [GitHub Blog, Octoverse 2026](https://blog.github.com/news-insights/octoverse/octoverse-commits-pushes-reach-new-highs-in-2026-as-developers-build-with-agents/) (28 Oct 2026)

**Documentation that models can read**
- 28% of 137,210 sampled domains publish llms.txt, and 97% of those files received zero requests in May 2026; named AI bots made up 19.5% of the requests that did occur; Claude-Code ranked behind only statespace-indexer and GPTBot; AI bots made no requests for missing /llms.txt files; the author concludes coding and agentic tools are the most plausible audience and the file is more likely read when a link or instruction points an agent to it [third-party vendor study] — [Ahrefs](https://ahrefs.com/blog/llmstxt-study/) (15 Jun 2026)
- Observed in practice: the MCP and Claude documentation pages returned to my fetches begin with an agent-facing block that names a search endpoint (`/.well-known/search?q=`) and tell readers to fetch the documentation index at `/llms.txt` — [MCP docs](https://modelcontextprotocol.io/registry/about); [Claude docs](https://claude.com/docs/plugins/submit.md) (read 2026-12-25)
- AI agents account for 51.8% of intentional documentation reads on GitBook-hosted docs [third-party vendor platform data, not opened] — [GitBook, State of Docs 2026](https://www.gitbook.com/blog/state-of-docs-2026) (2026)

**Being recommended by coding agents**
- In 2,430 open-ended prompts to Claude Code across 20 tool categories with no tool named, "Custom/DIY" was the most common primary pick (252 of 2,073 identifiable picks, 12%), leading in feature flags (69%) and authentication (48%); strong defaults existed elsewhere (GitHub Actions 93.8%, Stripe 91.4%, shadcn/ui 90.1%); newer models shifted picks (Prisma fell from 79% to 0% and Drizzle rose from 21% to 100% for JavaScript ORMs between Sonnet 4.5 and Opus 4.6); the project's existing stack was the strongest driver; the authors note pick rates cannot be separated from training-data frequency [third-party] — [Amplifying, What Claude Code Actually Chooses](https://amplifying.ai/research/claude-code-picks/report) (Feb 2026)
- In 26,760 agent-authored pull requests, agents imported libraries in 29.5% of PRs but added a new dependency in only 1.3%; 75.0% of new dependencies specified a version; agents drew on a diverse set of libraries [third-party academic] — [Twist & Zhang, arXiv 2512.11589, MSR 2026](https://arxiv.org/abs/2512.11589) (v2 27 Jan 2026)
- A vendor study reported that Claude Code, Codex and Cursor given the same task agree on which tool to use 42% of the time [third-party vendor with a commercial interest, not opened] — [The New Stack](https://thenewstack.io/coding-agents-tool-choice/) (Sep 2026)

### Inferences
- For an MCP server, publishing to the official registry is the upstream step that feeds downstream directories; ranking in those directories (for example GitHub's sort by stars) falls back on ordinary repository signals.
- Anthropic's directory is the only agent-ecosystem channel found that gives publishers usage numbers (installs, runs, error rates); a platform could read those through the portal but no API for them was found.
- Agents mostly use what a project already depends on and rarely add dependencies, so the leverage is at project creation ("set it up") and in being the stack-appropriate default, not in mid-project recommendation.
- llms.txt costs little and is read mainly by coding agents when something points to it, so linking it from the README, docs header and package metadata matters more than merely publishing it.

### Gaps
- No general-availability announcement for the official MCP Registry was found; the docs still say preview as of 2026-12-25.
- Listing rules, review and metrics for other directories (Smithery, PulseMCP, Glama, mcp.so, Cursor, Codex and Gemini CLI extension galleries) were not researched to primary sources.
- No independent study measures what makes a tool more likely to be chosen by an agent, or whether agents send `Accept: text/markdown`; the two most recent studies come from vendors selling influence over agent recommendations.
- The Amplifying study covers early-2026 model versions and one agent only.

## 5. Documentation and site practices that bring users

### Takeaway
Hard evidence is thin: documentation quality is repeatedly reported as decisive by surveys, and README organisation correlates with popularity, but I found no controlled study showing that comparison pages, migration guides or changelogs cause adoption. Several distribution channels do, however, make good documentation and release hygiene a condition of entry.

### Cited Findings
- GitHub's 2017 Open Source Survey found "incomplete or confusing documentation is the biggest problem for open source users" — [Open Source Guides, Building Welcoming Communities](https://opensource.guide/building-community/) (undated; cites the 2017 survey)
- 88% of respondents to a survey of 1,100+ documentation practitioners said a product's documentation is important when they make a purchase, while only 35% thought their own docs affect conversion [third-party vendor survey, not opened] — [GitBook, State of Docs 2026](https://www.gitbook.com/blog/state-of-docs-2026) (2026)
- README organisation and currency correlate with repository popularity (see section 1) [third-party academic, not opened beyond summary] — [Wang, Wang & Chen, JSS 2023](https://petertsehsun.github.io/papers/jss_2023_readme.pdf) (2023)
- A review of 100+ developer-tool landing pages found a fairly consistent hero-section pattern; this is a design observation, not a measured adoption test [third-party, not opened] — [Evil Martians](https://evilmartians.com/chronicles/we-studied-100-devtool-landing-pages-here-is-what-actually-works-in-2025) (2025)
- Practitioner guidance recommends honest comparisons that say when each tool fits, and migration material covering export, import and effort; it offers no outcome data [third-party, not opened] — [daily.dev, Migration marketing for developer tools](https://daily.dev/blog/migration-marketing-developer-tools-winning-users-competitor-products/)
- Channel entry conditions tied to docs and releases: Console asks "Does it have good documentation?" — [Console](https://console.dev/selection-criteria); the `awesome` list rejects items "missing docs" — [sindresorhus/awesome](https://raw.githubusercontent.com/sindresorhus/awesome/main/pull_request_template.md); Homebrew requires a stable release with an immutable tag and a working `livecheck` — [Homebrew Acceptable Formulae](https://docs.brew.sh/Acceptable-Formulae), [Package Acceptance Policy](https://docs.brew.sh/Package-Acceptance-Policy); Anthropic's directory builds the listing from `plugin.json` and the README — [Claude Docs](https://claude.com/docs/plugins/submit.md)
- Releases are a notification channel in their own right: people can subscribe to a repository's new releases only — [GitHub Docs, About releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) (undated docs)

### Inferences
- Comparison pages, migration guides and changelogs should be presented in the knowledge base as common practice with plausible mechanisms (search intent of people ready to switch; lower switching cost; release notifications), not as proven growth levers.
- Given agents' tendency to build instead of adopt (section 4), a migration guide or "why not build this yourself" page may matter more for agent-mediated discovery than for human search, but this is untested.
- Tagged, regular releases do double duty: they notify watchers and satisfy the entry rules of Homebrew and awesome-selfhosted.

### Gaps
- No measured evidence (A/B test, cohort study or maintainer write-up with numbers) was found for comparison pages, migration guides or changelogs driving adoption of open-source tools.
- The State of Docs figures come from a vendor and measure practitioners' opinions, not buyer behaviour.

## 6. Contributors: what brings and keeps them, and trust signals

### Takeaway
The research points to interaction, not labels alone: a fast, human first response and project-member participation in a newcomer's first issue are associated with return and retention, while "good first issue" labels still attract newcomers but are used less and convert worse than before (merge rate down from 61.9% to 42.2%). In 2026 the bigger shift is defensive, with maintainers and GitHub gating contributions against agent-written volume.

### Cited Findings
- A Mozilla study found "contributors who received code reviews within 48 hours had a much higher rate of return and repeat contribution"; the same guide advises clear CONTRIBUTING files, beginner labels, a code of conduct, and reducing friction at each stage of the "contributor funnel" (users → contributors → maintainers) — [Open Source Guides, Building Welcoming Communities](https://opensource.guide/building-community/) (undated; cites Mozilla slides and Mike McQuaid, 2018)
- CHAOSS defines Time to First Response as the time between an activity needing attention and the first response, with filters for responder role and for excluding bots; it says timely responses "can enhance the onboarding experience for new contributors and improve retention" but cites no study — [CHAOSS, Time to First Response](https://chaoss.community/kb/metric-time-to-first-response/) (undated)
- Across first issues in 1,000 GitHub repositories, interaction-related characteristics were more strongly associated with newcomer retention than intrinsic issue attributes; issues with moderate discussion intensity and participation from project members showed higher retention potential [third-party academic] — [Hao et al., arXiv 2603.27136](https://arxiv.org/abs/2603.27136) (28 Mar 2026)
- Across 37 popular repositories (406,826 issues, 1,117 newcomer good-first-issue PRs, July 2021–June 2025): the share of issues labelled good first issue fell significantly from January 2024; newcomer engagement with such issues held at about 27%; the merge rate of newcomer good-first-issue PRs fell from 61.9% to 42.2%; PR description length and code size did not predict merging; the authors recommend continuing to label and adding review support [third-party academic] — [Hoshikawa et al., arXiv 2604.27532](https://arxiv.org/abs/2604.27532) (v2 4 Jun 2026)
- Of 15 onboarding recommendations tested on five Gerrit projects and 1,155 GitHub projects, four correlated positively with first-patch acceptance in most contexts, four were mixed and four were negative for most projects [third-party academic; abstract does not name them] — [Turzo, Sultana & Bosu, IEEE TSE 2025](https://arxiv.org/abs/2407.04159) (v2 9 Mar 2025)
- Expert involvement on good first issues correlated positively with newcomers' successful contributions but negatively with their retention [third-party academic, not opened] — [arXiv 2302.05058](https://arxiv.org/pdf/2302.05058) (2023)
- GitHub's community profile endpoint (`GET /repos/{owner}/{repo}/community/profile`) returns a `health_percentage` and the presence of README, CONTRIBUTING, code of conduct, licence, and issue and pull-request templates — [GitHub Docs, REST community metrics](https://docs.github.com/en/rest/metrics/community) (undated docs)
- GitHub on the 2026 climate: "The cost to create has dropped but the cost to review has not"; it cites curl ending its bug bounty over AI-generated reports and Ghostty moving to invitation-only contributions, and is exploring linked-issue requirements and trust signals based on non-code contributions — [GitHub Blog](https://blog.github.com/2026-02-12-welcome-to-the-eternal-september-of-open-source-heres-what-we-plan-to-do-for-maintainers) (12 Feb 2026)
- first-contributions and is-a-dev/register, both built to welcome newcomers, were among the fastest-growing projects by distinct contributors — [GitHub Blog, Octoverse 2026](https://blog.github.com/news-insights/octoverse/octoverse-commits-pushes-reach-new-highs-in-2026-as-developers-build-with-agents/) (28 Oct 2026)
- OpenSSF Scorecard scores checks 0–10 and aggregates them by risk weight (critical 10, high 7.5, medium 5, low 2.5); high-risk checks include Branch-Protection, Code-Review, Maintained, Signed-Releases, Token-Permissions and Vulnerabilities; low-risk checks include License and Contributors; a badge is available by setting `publish_results: true` in the Scorecard Action; `api.scorecard.dev` serves pre-computed scores from a weekly scan of more than 1.3 million repositories; the public BigQuery dataset is no longer available — [OpenSSF Scorecard README](https://raw.githubusercontent.com/ossf/scorecard/main/README.md) (read 2026-12-25)
- The OpenSSF OSPS Baseline defines minimum security requirements by project maturity level, with versions dated 2026-02-19 and 2026-08-28 listed [not opened] — [OSPS Baseline](https://baseline.openssf.org/)

### Inferences
- The most defensible contributor metric for a platform to track and improve is human time to first response on issues and pull requests, ideally under 48 hours, with bots excluded.
- Labelling alone is no longer enough: with merge rates on newcomer good-first-issue PRs falling, the scarce resource is review attention, so a platform should help maintainers keep a small, current set of well-scoped issues and respond to them.
- Agent-written drive-by pull requests are now a negative signal for many maintainers and can be capped or blocked; contributor outreach should aim at people already using the tool (the contributor funnel), not at volume.
- Scorecard is readable by API for any public repository, so a platform can report it and fix the cheap checks (security policy, licence, token permissions, pinned dependencies) without owner credentials.

### Gaps
- The Mozilla 48-hour finding is cited from slides via the Open Source Guides; I did not locate a published paper or the underlying numbers.
- No rigorous evidence was found that demo environments (dev containers, Codespaces, one-click sandboxes) shorten time to first contribution; available claims are vendor statements or anecdotes.
- No study was found showing that a Scorecard score or OpenSSF badge changes whether developers adopt a dependency or contribute.
- The current OSPS Baseline version is unclear between the two dated releases.
- Octoverse 2026 gives no count of first-time contributors.

## 7. How licence choice affects adoption in practice

### Takeaway
Permissive licences dominate what is published and deployed, source-available licences are too rare to measure but have triggered forks that took the outside contributors with them where a real outside community existed, and several discovery channels admit only free and open-source or OSI-licensed projects. Legal analysis was out of scope and is not covered.

### Cited Findings
- The shift from copyleft to permissive likely crossed over between 2014 and 2017; in GitHub Archive data permissive licences peaked at 82% in 2022 and were 73% in 2025, a drop the author flags as possibly a sampling artefact because deps.dev shows no similar shift; Apache is favoured for commercial use and MIT and ISC are widespread, especially in npm; BSL and SSPL are "too rare to measure statistically and are not trending"; Elastic and Redis returned to an OSI-approved licence (AGPL); the author expects the share of unlicensed projects to grow as code production costs approach zero [third-party analyst] — [RedMonk, open source licensing 2026](https://redmonk.com/sogrady/2026/03/25/open-source-licensing-2026/) (25 Mar 2026)
- OSI licence pages by 2025 human pageviews: MIT 1.53M, Apache-2.0 344k, BSD-3-Clause 214k, BSD-2-Clause 128k, GPL-2.0 76k, GPL-3.0 55k, ISC 35k, AGPL-3.0 20k, MPL-2.0 17k (a measure of interest, not of usage) — [Open Source Initiative, Top Open Source licenses in 2025](https://opensource.org/blog/top-open-source-licenses-in-2025) (17 Dec 2025)
- Relicensing and forks, three cases (CHAOSS research): Elasticsearch and Terraform had almost no outside contributors before relicensing, so contributor impact was small; Redis had an active outside community, and within six months the Valkey fork had 29 contributors at 10 companies, 18 of whom had contributed to Redis, while Redis had no non-employees with five or more commits; OpenTofu had 31 people at 11 companies after a year, none of them prior Terraform contributors [third-party academic, not opened beyond summary] — [Foster et al., arXiv 2411.04739](https://arxiv.org/abs/2411.04739) (Nov 2024); [The New Stack](https://thenewstack.io/what-happens-to-relicensed-open-source-projects-and-their-forks/) (Dec 2024)
- Channel eligibility depends on licence: homebrew/core requires a licence compatible with the Debian Free Software Guidelines, with other software going to casks or taps — [Homebrew Acceptable Formulae](https://docs.brew.sh/Acceptable-Formulae); awesome-selfhosted requires a free and open-source licence — [awesome-selfhosted CONTRIBUTING](https://raw.githubusercontent.com/awesome-selfhosted/awesome-selfhosted-data/master/CONTRIBUTING.md); r/opensource requires an OSI licence [third-party press] — [Help Net Security](https://www.helpnetsecurity.com/2026/10/26/reddit-r-opensource-ai-ban) (26 Oct 2026)
- The official MCP Registry accepts both open- and closed-source servers — [MCP Registry documentation](https://modelcontextprotocol.io/registry/about) (undated; read 2026-12-25)
- Scorecard counts a detected licence as one of its checks (low risk weight) — [OpenSSF Scorecard README](https://raw.githubusercontent.com/ossf/scorecard/main/README.md) (read 2026-12-25)

### Inferences
- For CLIs, SDKs and Rust or Swift libraries, a permissive licence (MIT or Apache-2.0) is the path of least friction: it matches ecosystem norms and keeps every listed channel open.
- A source-available licence forecloses homebrew/core, awesome-selfhosted and r/opensource and, where outside contributors exist, risks losing them to a fork; where a project has no outside contributors the measured contributor cost was small.
- AGPL sits inside the open-source channels (it is OSI-approved and DFSG-compatible) and was the licence Elastic and Redis returned to; evidence on how it affects adoption by companies was not gathered.

### Gaps
- No reliable 2026 breakdown of licence shares across package registries or GitHub was found beyond RedMonk's caveated figures.
- No quantitative evidence was found on how AGPL or source-available licences change user adoption (as opposed to contributor behaviour), nor on company dependency policies.
- The relicensing study covers three database and infrastructure projects; nothing comparable exists for small tools.

## 8. GitHub API: traffic, stars, GitHub App permissions, webhooks, rate limits, listing an App

### Takeaway
Traffic data is available only for the last 14 days and only to callers with the repository "Administration" read permission (or push access), so it must be collected continuously through an installed GitHub App or the owner's token. Since July 2026 per-user stargazer lists are closed to outsiders, but star counts, weekly star history and the `star` webhook remain; reading code and opening pull requests needs Contents and Pull requests permissions, plus Workflows if workflow files are touched.

### Cited Findings

**Traffic**
- Four endpoints: `GET /repos/{owner}/{repo}/traffic/clones` and `/traffic/views` (totals plus a per-day or per-week breakdown, `per=day|week`, for the last 14 days; timestamps aligned to UTC midnight, weeks start Monday); `/traffic/popular/paths` and `/traffic/popular/referrers` ("top 10 … over the last 14 days"); the page shows API version `2026-03-10` — [GitHub Docs, REST repository traffic](https://docs.github.com/en/rest/metrics/traffic) (undated docs)
- For GitHub Apps and fine-grained tokens, all four traffic endpoints sit under the repository permission "Administration" at read level — [GitHub Docs, Permissions required for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps) (undated docs)
- In the web UI, anyone with push access can view traffic; it shows full clones (not fetches), visitors for the past 14 days, referring sites (excluding search engines and GitHub itself) and popular content; clones and visitors update hourly, referrers and popular content daily; all in UTC — [GitHub Docs, Viewing traffic to a repository](https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/viewing-traffic-to-a-repository) (undated docs)

**Stars**
- `GET /repos/{owner}/{repo}/stargazers` with `Accept: application/vnd.github.star+json` returns each star's creation timestamp (`per_page` max 100); the page notes the July 2026 restriction of stargazer listing to admins and collaborators — [GitHub Docs, REST starring](https://docs.github.com/en/rest/activity/starring) (undated docs)
- The Apps permissions page lists `GET /repos/{owner}/{repo}/stargazers` under "Contents" at write level, and lists `stargazers/count` and `stargazers/history` under "Metadata" — [GitHub Docs, Permissions required for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps) (undated docs)
- `GET /repos/{owner}/{repo}/stargazers/count` returns the current count (unstarred users excluded). `GET /repos/{owner}/{repo}/stargazers/history` returns stars "grouped by calendar weeks, most recent first", each with `week`, `total` and a `days` array "starting on Sunday"; `per_page` max 30, `page` max 100; pages run back toward the repository's creation week; "Week and day boundaries are not guaranteed to align with UTC"; a `422` covers validation failure or spam — [GitHub Docs, REST starring](https://docs.github.com/en/rest/activity/starring) (undated docs)
- Before the change, rebuilding the star curve for a repository with about 251,000 stars took about 2,511 requests; the new endpoint needs 24 — [GitHub Engineering blog](https://blog.github.com/engineering/architecture-optimization/from-2500-requests-to-24-rebuilding-star-history-without-the-stargazers/) (14 Oct 2026)
- The `star` webhook fires on `created` and `deleted` (so unstars are reported; `starred_at` is null on delete) and needs "Metadata" read; `watch`, `public` and `repository` also need Metadata — [GitHub Docs, Webhook events and payloads](https://docs.github.com/en/webhooks/webhook-events-and-payloads) (undated docs)

**Permissions to read code and open pull requests**
- `POST /repos/{owner}/{repo}/pulls` needs "Pull requests" write; `PUT /repos/{owner}/{repo}/contents/{path}` and `POST /repos/{owner}/{repo}/git/refs` need "Contents" write; the same write endpoints also appear under "Workflows" write, the permission for changing workflow files; webhook management endpoints sit under "Webhooks" — [GitHub Docs, Permissions required for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps) (undated docs)
- Installation access tokens expire after one hour and attribute actions to the app; user access tokens expire after eight hours with six-month refresh tokens and attribute actions to user and app; from 5 January 2027 newly registered apps on GitHub.com support only expiring user tokens; the app's private key "grants access to every account that the app is installed on"; request minimum permissions — [GitHub Docs, Best practices for creating a GitHub App](https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/best-practices-for-creating-a-github-app) (undated docs)

**Webhooks**
- Respond with 2XX "within 10 seconds" or the delivery counts as failed; verify deliveries with a webhook secret; subscribe only to needed events; use `X-GitHub-Delivery` to detect duplicates (redeliveries reuse the value); after an outage, redeliver missed webhooks yourself — [GitHub Docs, Best practices for using webhooks](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks) (undated docs)
- "Payloads are capped at 25 MB"; event permissions: `fork`, `push`, `release` need Contents read; `issues`, `issue_comment` need Issues read; `pull_request` needs Pull requests read; `discussion`, `discussion_comment` need Discussions read; `installation` and `installation_repositories` go to every app by default; `marketplace_purchase` covers purchased, changed and cancelled plans — [GitHub Docs, Webhook events and payloads](https://docs.github.com/en/webhooks/webhook-events-and-payloads) (undated docs)

**Rate limits**
- REST: 60 requests/hour unauthenticated; 5,000/hour per authenticated user; GitHub App installations 5,000/hour, plus 50/hour for each repository and each organisation user beyond 20, up to 12,500 (15,000 on Enterprise Cloud organisations); `GITHUB_TOKEN` 1,000/hour per repository. Secondary limits: 100 concurrent requests; 900 points/minute for REST (GET 1 point, writes 5); at most 80 content-generating requests per minute and 500 per hour — [GitHub Docs, Rate limits for the REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) (undated docs)
- Search: 30 requests/minute authenticated, 10 unauthenticated; code search 10/minute and authenticated only; queries up to 256 characters and five boolean operators — [GitHub Docs, REST search](https://docs.github.com/en/rest/search/search) (undated docs)
- GraphQL: 5,000 points/hour per user; installations 5,000 scaling to 12,500 (10,000 on Enterprise Cloud); 2,000 points/minute secondary limit; at most 500,000 nodes per call; requests over 10 seconds are terminated and cost extra points — [GitHub Docs, Rate limits and query limits for the GraphQL API](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api) (undated docs)

**Listing a GitHub App**
- A public GitHub App can be installed by any GitHub user from its landing page; a Marketplace listing is optional — [GitHub Docs, Making a GitHub App public or private](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/making-a-github-app-public-or-private) (undated docs)
- Marketplace listing requirements: accept the Marketplace Developer Agreement; valid contact information, description, pricing plan, privacy policy link and support link or email; the app must "provide value to customers and integrate with the platform in some way beyond authentication"; it must be publicly available (not preview or invite-only); it must handle plan-change and cancellation webhook events; "Listings must not actively persuade users away from GitHub". Paid plans additionally need a verified publisher organisation, should have at least 100 installations (200 users for OAuth apps), and must support monthly and annual billing — [GitHub Docs, Requirements for listing an app](https://docs.github.com/en/apps/github-marketplace/creating-apps-for-github-marketplace/requirements-for-listing-an-app) (undated docs)

**Other useful read endpoints**
- Community profile health (`/community/profile`) — [GitHub Docs](https://docs.github.com/en/rest/metrics/community); release asset `download_count` — [GitHub Docs](https://docs.github.com/en/rest/releases/assets) (undated docs)

### Inferences
- A minimal GitHub App for this kind of platform would request: Metadata read (implicit; star count and history, `star` and `watch` events), Administration read (traffic), Contents read to read code and write to push a branch, Pull requests write to open the PR, Workflows write only if it edits workflow files, and Issues and Discussions read for response-time metrics. Administration read is a sensitive permission to ask for, so traffic collection is the piece most likely to need justification to the installer.
- Because the stargazer list endpoint is listed under Contents write, an app that already has write access to contents may still be able to list its own repository's stargazers with timestamps; this should be tested before relying on it.
- Star history is now weekly buckets with daily counts whose boundaries may not align with UTC, so star-versus-launch attribution finer than a day is no longer available from the API; the `star` webhook gives real-time counts going forward for installed repositories.
- With traffic limited to 14 days and top-10 lists, a daily (or more frequent) collector that stores views, clones, referrers and paths is required to build any longer history; referrers exclude search engines and GitHub itself, so they understate those sources.
- A free Marketplace listing has no installation threshold; the 100-installation figure applies to paid plans and is phrased as "should".

### Gaps
- The docs do not state whether `stargazers/count` and `stargazers/history` work without authentication, how fresh they are, or whether unstars are subtracted from history.
- The Contents-read line for reading files was not explicitly quoted in my read of the permissions page (the page is long and was read in parts); it is the standard permission and is confirmed there only indirectly through the Contents-read webhook events.
- The webhook best-practices page does not say whether GitHub retries failed deliveries automatically or how long delivery logs are kept.
- Whether GH Archive or the Events API still expose star events with user identity after the July 2026 restriction was not checked.

## 9. Verification of claim 1: "GitHub keeps only about two weeks of repository traffic data, so a tool must save it continuously"

### Takeaway
Verdict: **Confirmed**, with one precision — GitHub's documentation says the API and the web view expose only the last 14 days; it does not say what GitHub retains internally.

### Cited Findings
- The clones and views endpoints return data "for the last 14 days"; popular paths and referrers return "the top 10 … over the last 14 days" — [GitHub Docs, REST repository traffic](https://docs.github.com/en/rest/metrics/traffic) (undated docs; API version shown `2026-03-10`; read 2026-12-25)
- The web traffic view shows visitors "from the past 14 days" and the page says nothing about longer retention — [GitHub Docs, Viewing traffic to a repository](https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/viewing-traffic-to-a-repository) (undated docs; read 2026-12-25)
- Access needs "Administration" read for a GitHub App or fine-grained token — [GitHub Docs, Permissions required for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps) (undated docs; read 2026-12-25)

### Inferences
- Any history beyond 14 days, and any referrer or path outside the daily top 10, exists only if the tool stored it at the time; collection should start at installation and run at least daily.

### Gaps
- GitHub does not publish its internal retention period, and no source describes a way to request older traffic data.
