# App store optimization for Google Play, and what Play Console exposes to an outside tool (state as of 2026-12-25)

Source conventions: "Google" means Google's own documentation or blog. Play Console Help pages carry no publication date, so they are marked "undated, read 2026-12-25". Anything from an ASO vendor or other outside party is labelled THIRD-PARTY. Legal questions were out of scope and were not researched.

## 1. Search ranking and listing: field limits, indexed fields, ratings, retention, vitals thresholds, listing rules, 2025 and 2026 changes

### Takeaway
Google publishes hard field limits (name 30, short description 80, full description 4,000 characters) and hard quality thresholds (crash 1.09%, ANR 0.47%, excessive partial wake locks 5%), but it does not publish which fields are indexed or how they are weighted; it says only that search leans on relevance and that ratings, reviews, downloads and "other factors" count. The largest 2026 changes are discovery moving into conversational surfaces (Ask Play, Play in Gemini, Play Shorts) and store listing reporting switching from acquisitions and conversion rate to unique install clicks and click-through rate.

### Cited Findings
Field limits and listing rules (Google)
- App name 30 characters, short description 80, full description 4,000; the limits are the same for full-width and half-width characters. "Repetitive or irrelevant keyword usage" in any of the three can lead to suspension. — [Create and set up your app, Play Console Help](https://support.google.com/googleplay/android-developer/answer/9859152?hl=en) (undated, read 2026-12-25)
- Metadata policy: title 30 characters or less; no emojis, emoticons or repeated special characters; no ALL CAPS unless it is the brand; title, icon and developer name may not carry ranking text ("#1", "Popular", "App of the year"), price or promotion text ("10% off", "free for limited time only") or Play program text ("Editor's choice", "New"); no unattributed or anonymous user testimonials; no word blocks or keyword lists. — [Metadata policy](https://support.google.com/googleplay/android-developer/answer/9898842?hl=en) (undated, read 2026-12-25)
- Best practice page adds: do not use deal words such as "Free" or "No Ads" in the title, do not repeat the short description in the full description, no comparisons with other apps. — [Best practices for your store listing](https://support.google.com/googleplay/android-developer/answer/13393723?hl=en) (undated, read 2026-12-25)
- Graphics: icon 512 x 512 PNG up to 1,024 KB; feature graphic 1,024 x 500; phone screenshots 2 to 8; at least two screenshots overall to publish. To be eligible for recommendation formats an app needs at least four screenshots at 1,080 px minimum in 16:9 or 9:16; a game needs at least three. Preview video is a single YouTube URL with ads off; only the first 30 seconds may autoplay. Assets may not contain ranking words ("Best", "#1", "Top", "New", "Million Downloads"), price words ("Free", "Sale", "Discount") or calls to action ("Download now"). — [Add preview assets, Play Console Help](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en) (undated, read 2026-12-25)
- Up to five tags per app; tags and category "help users search for and discover" apps; tag changes can take up to 24 hours to show. — [Choose a category and tags](https://support.google.com/googleplay/android-developer/answer/9859673?hl=en) (undated, read 2026-12-25)
- If a language is not supplied, Play shows an automated translation or the default language. — [Create and set up your app](https://support.google.com/googleplay/android-developer/answer/9859152?hl=en) (undated)

What Google says about ranking
- Factors named: user relevance, quality of the app experience (including icon, title, screenshots, description, stability, responsiveness), editorial value, ads, and user experience on Play. Weighting differs by surface: Top Charts lean on popularity, search leans on relevance to the query. Narrow-audience apps are shown prominently only when Google is highly confident the user wants that kind of app. — [App Discovery and Ranking](https://support.google.com/googleplay/android-developer/answer/9958766?hl=en) (undated, footer 2026)
- Apps are ranked by "a combination of ratings, reviews, downloads, and other factors"; exact weights are proprietary; the description should follow "SEO best practices" without keyword spam; the title should be unique and avoid common terms. — [Get discovered on Google Play search](https://support.google.com/googleplay/android-developer/answer/4448378?hl=en) (undated, read 2026-12-25)
- THIRD-PARTY: title, short description and long description are all indexed, the title carries the most weight, and there is no separate keyword field (unlike the App Store). — [AppTweak, Google Play ranking factors](https://www.apptweak.com/en/aso-blog/google-play-ranking-factors) (2025-06-23); [AppTweak, Play Store keyword research](https://www.apptweak.com/en/aso-blog/play-store-keyword-research) (undated 2026 article)
- THIRD-PARTY: install volume, install velocity, update frequency, localization, retention and engagement are described as ranking inputs, with no weights given; "96% of featured apps are rated 4.0 or higher". — [AppTweak](https://www.apptweak.com/en/aso-blog/google-play-ranking-factors) (2025-06-23)

Ratings
- The public Play rating is weighted toward recent ratings, not a lifetime average; ratings do not reset with a new version; new ratings and reviews are held about 24 hours before they become public. — [View and analyze ratings and reviews](https://support.google.com/googleplay/android-developer/answer/138230?hl=en) (undated, read 2026-12-25)
- Users see a rating specific to their country (phones, since November 2021) and to their device type (since early 2022). — [Android Developers Blog](https://android-developers.googleblog.com/2021/08/making-ratings-and-reviews-better-for.html) (2021-08-23)

Android vitals thresholds (Google)
- Core vitals "affect your app's visibility on Google Play". Bad behavior thresholds: user-perceived crash rate 1.09% overall and 8% per phone model; user-perceived ANR rate 0.47% overall and 8% per phone model; excessive partial wake locks 5% overall; excessive battery usage (Wear OS watch faces) 1%. Above a threshold "Play may reduce the visibility of your title" and "may also show users a warning on your store listing". Evaluation uses the last 28 days. — [Android vitals](https://developer.android.com/topic/performance/vitals) (undated, read 2026-12-25)
- Memory usage, bitmap memory usage and DEX code optimization have thresholds now, and "may see store visibility impact starting February 15, 2027". — [Android vitals](https://developer.android.com/topic/performance/vitals) (read 2026-12-25)
- Vitals only shows data "if we have enough to make anonymous reports", counts only certified devices and Play installs, and measures per daily active user. — [Android vitals](https://developer.android.com/topic/performance/vitals)
- Titles that exceed a bad behavior threshold on specific devices are not promoted to users on those devices. — [Getting featured guide](https://google.play/business/guides/featuring/) (2026 page)

Retention and engagement
- "User metrics for Play details page treatments (beta)": user loss rate under 5% and DAU divided by MAU over 8%, assessed over at least 24 days in a 30-day period with a sufficient number of users; used as eligibility criteria for tools such as the Inline Installs API and for "quality treatments on certain surfaces". Monitored under Statistics, Compare to peers. — [User metrics on Google Play](https://developer.android.com/quality/core-value/user-metrics) (undated, read 2026-12-25)

Changes in 2025 and 2026 (Google)
- 2025-03: new vitals metric for low-memory kills. 2025-05-20 (I/O 2025): topic browse pages, curated spaces, hero content carousel and YouTube playlist carousel on listings (from July 2025), audio samples, asset library. — [Play Console what's new](https://google.play/business/whats-new/) (rolling changelog); [I/O 2025: What's new in Google Play](https://android-developers.googleblog.com/2025/05/io-2025-whats-new-in-google-play.html) (2025-05-20)
- 2026-05-19 (I/O 2026): Ask Play (conversational search overlay, built on AI Q&A that "already answers 95% of user queries"), Ask Play highlights on results pages, Play Shorts (US users and select developers), app discovery in the Gemini app, Engage SDK content on store listings. — [I/O 2026: What's new in Google Play](https://developer.android.com/blog/posts/i-o-2026-what-s-new-in-google-play) (2026-05-19)
- 2026-10-13: Ask Play side-by-side app comparisons that summarize "your store listing and user reviews"; Game finder (US English); Play in Gemini drove "over 6 million app installs in just two months since launch". Google's own checklist: keep listings, tags and events fresh; high-resolution media; validate deep links; integrate Engage SDK. — [Android Developers Blog](https://developer.android.com/blog/posts/google-play-discovery-engagement-growth) (2026-10-13)
- June and July 2026: store listing reports count unique user clicks on Install, Open and Pre-register; click-through rate replaces conversion rate; Store analysis page deprecated in favour of Grow overview; new Reach metrics. — [Play Console Help](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en) (undated); [what's new](https://google.play/business/whats-new/)
- Q3 2026: new app quality requirements around memory and the Restore Credentials API. — [The Latest from Google Play, Q3 2026](https://google.play/the-latest/2026-q3/) (2026-10-27)

### Inferences
- Because Ask Play and Gemini summarise the listing text and reviews to answer a described need, plain descriptive copy that states use cases and features is now read by a model as well as by a keyword index; keyword-list copy is both a policy risk and a poor input for those summaries.
- For a small app, the vitals thresholds and the screenshot minimums are the only fully documented, checkable gates on visibility; everything else about ranking is either unpublished or vendor inference.

### Gaps
- Google does not state which listing fields are indexed, whether reviews text or developer name is indexed, or any field weights. All such statements are vendor claims.
- The date on which excessive partial wake locks became a visibility-affecting core vital was not confirmed from a fetched source.
- No Google source gives a minimum rating below which an app is excluded from surfaces. A vendor claim about apps under three stars losing Explore visibility appeared in search snippets only and was not verified.
- The November 18, 2026 post on large-screen quality requirements for games was seen by title only.

## 2. Conversion and listing tools: experiments, custom store listings, promotional content, pre-registration, review replies, review prompts

### Takeaway
Experiments and custom store listings are open to every developer and are the main free conversion levers; promotional content is open to all games but, for apps, only above large usage or spend thresholds. Since July 2026 experiments optimise toward unique install clicks, and Gemini can generate a custom listing from a keyword recommendation.

### Cited Findings
Store listing experiments (Google)
- One default graphics experiment or up to five localized experiments at a time. Default graphics tests icon, feature graphic and screenshots; localized tests icon, feature graphic, screenshots and descriptions in up to five languages. Experiments run on the default and on custom listings. Settings: audience percentage, minimum detectable effect, confidence level. Experiments stop automatically after 6 months. Target metrics are unique user install clicks, open clicks or pre-registration clicks. — [Run store listing experiments](https://support.google.com/googleplay/android-developer/answer/6227309?hl=en) (undated, read 2026-12-25)
- 2026-10: experiments can test immersive headers and an "unset" variant that removes a header or promo video. — [what's new](https://google.play/business/whats-new/)
- THIRD-PARTY: experiments moved to an Experiments tab under Store listings, Google recommends a single variant, and submission now asks whether assets were made or edited with AI. — [yellowHEAD](https://www.yellowhead.com/blog/new-google-play-console-metrics-aso/) (2026-08-10, modified 2026-11-29)

Custom store listings (Google)
- Up to 50 listings. Targeting: country, pre-registration, search keywords, ads traffic, user state (churned, lapsed), purchase behaviour, custom audiences, or a unique URL: `https://play.google.com/store/apps/details?id=[packageName]&listing=[parameter]`. Per listing: app name, icon, descriptions, graphics. Not auto-translated. Gemini can draft descriptions from the default listing and chosen keywords. "Performance breakdowns only show data for listings that receive a minimum number of user impressions." — [Create custom store listings](https://support.google.com/googleplay/android-developer/answer/9867158?hl=en) (undated, read 2026-12-25)
- Clicking a keyword recommendation on the Grow overview page creates a custom listing tailored to that keyword. — [I/O 2026 post](https://developer.android.com/blog/posts/i-o-2026-what-s-new-in-google-play) (2026-05-19); [what's new, August 2026](https://google.play/business/whats-new/)

Promotional content (Google)
- Available for all games; for apps only if they meet Premium growth tools criteria. Types: offers, time-limited events, major updates (including pre-registration announcements). Shown on the Apps or Games tab, Events tab (games, listed countries), search results and the store listing. — [Understand promotional content](https://support.google.com/googleplay/android-developer/answer/12929029?hl=en) (undated, read 2026-12-25)
- Premium growth tools baseline for a title: at least 1.6M MAU over three months with 1.6M active installs, or 2.0M MAU in the last month, or US$40,000 per month spend for three months, or US$50,000 in the last month; a reduced tier exists for account groups with US$5M yearly consumer spend. New apps: not available. — [Premium growth tools guide](https://google.play/business/guides/premium-growth-tools/) (2026 page)
- 2026-11: Gemini drafts promotional content events from a campaign brief. — [what's new](https://google.play/business/whats-new/)

Pre-registration (Google)
- 90-day window per country; at most two apps in pre-registration at a time; one optional reward; auto-install at launch for apps up to 2 GB; personal accounts created after November 13, 2023 must first meet the testing requirement. Statistics: pre-registered users and conversions within 14 days. — [Pre-registration](https://support.google.com/googleplay/android-developer/answer/9084187?hl=en) (undated, read 2026-12-25)

Replying to reviews (Google)
- One public reply per review, editable; the user is notified; needs the "Reply to reviews" permission; suggested replies exist for recent English reviews. — [Ratings and reviews](https://support.google.com/googleplay/android-developer/answer/138230?hl=en) (undated)
- By API: reply limit 350 characters; only production reviews with a text comment, created or modified in the last week; quotas 200 GET per hour and 2,000 POST per day per app. — [Reply to Reviews API](https://developers.google.com/android-publisher/reply-to-reviews) (undated, read 2026-12-25)

Review prompts (Google)
- The In-App Review API shows Play's own card. Rules: prompt after the user has used the app enough; do not ask a question first ("Do you like the app?"); do not alter or overlay the card; a time-bound quota means a call "more than once during a short period of time (for example, less than a month) might not always display a dialog", so never bind it to a button. — [In-app reviews](https://developer.android.com/guide/playcore/in-app-review) (undated, read 2026-12-25)

### Inferences
- For a small non-game app, promotional content and featuring requests are out of reach; experiments, custom listings (including by keyword and by URL) and the review flow are the available tools.
- Custom listing URLs (`&listing=`) plus UTM tags give a no-cost way to match a landing listing to each outreach channel and read it back per listing.

### Gaps
- The maximum number of variants per experiment and the selectable confidence levels were not confirmed from Google's page.
- Google's page does not say whether app name can be tested in an experiment; it is not in the list of testable assets.

## 3. Getting featured and other surfaces on Play

### Takeaway
Featuring is editorial and requested through the promotional content workflow, which most small apps cannot access; the reachable surfaces for a small studio are search, recommendations (gated by quality), Engage SDK surfaces, Play Shorts as it opens, and Ask Play and Gemini answers built from the listing.

### Cited Findings
- Featuring is requested while creating a promotional content event; meeting all guidelines "does not guarantee placement". Quality is judged on core value, user experience, technical quality, privacy and security: good quality gives eligibility for more discovery, featuring needs great quality. Premium (paid) titles can be nominated for store sales through a form; 2026 sale calendar: September Sale, Cyber Week (from November 26, 2026), Year End Deals (from December 18, 2026). — [Getting featured guide](https://google.play/business/guides/featuring/) (2026 page)
- Editors select on novelty, design, usefulness, breadth of appeal and quality; "Editors' Choice" marks the best for a topic. — [App Discovery and Ranking](https://support.google.com/googleplay/android-developer/answer/9958766?hl=en) (undated)
- Engage SDK surfaces reach "over 30 million monthly active users", now in over 80 markets, with content on store listings and tablet Collections; by October 2026 it supports 9 categories including Education and Health & Fitness. — [I/O 2026 post](https://developer.android.com/blog/posts/i-o-2026-what-s-new-in-google-play) (2026-05-19); [October 2026 post](https://developer.android.com/blog/posts/google-play-discovery-engagement-growth) (2026-10-13)
- Play Shorts: full-screen vertical video feed; from September 2026 Shorts can be uploaded and tracked in Play Console with metrics by country and language. — [what's new](https://google.play/business/whats-new/); [I/O 2026 post](https://developer.android.com/blog/posts/i-o-2026-what-s-new-in-google-play)
- The Gemini app has "over 1 billion monthly active users" and surfaces app recommendations, including by voice in Gemini Live. — [Notes from Google Play 2026](https://developer.android.com/blog/posts/notes-from-google-play-2026) (2026-12-16)
- Programs: Best of Play awards (2026 winners include "under-the-radar picks"), Indie Games Fund in Africa (US$1M across 10 studios), Google Play Apps Accelerator. — [Notes from Google Play 2026](https://developer.android.com/blog/posts/notes-from-google-play-2026) (2026-12-16)
- Link formats exist for store listing, developer page, search results (`https://play.google.com/store/search?q=<query>&c=apps`) and chart collections (Top Free, Top Paid, Top New Free, Top Grossing, Trending). — [Linking to Google Play](https://developer.android.com/distribute/marketing-tools/linking-to-google-play) (undated, read 2026-12-25)

### Inferences
- A short vertical video and an accurate, feature-rich listing are the inputs to the three newest surfaces (Shorts, Ask Play, Gemini); none of them requires spend.

### Gaps
- Whether Play Shorts upload is open to every developer or still to selected ones as of December 2026 was not confirmed.
- No Google source describes a nomination form for free apps outside the promotional content workflow.

## 4. Free, freemium and paid dynamics

### Takeaway
A free app can never be made paid, so the pricing model is a launch decision; from mid-2026 Google charges a 10% service fee on a developer's first US$1M a year (plus a 5% billing fee when Play billing is used) in launched regions, and paid games gained trials and wishlists.

### Cited Findings
- Paid can change to free; once free, an app cannot be changed back to paid (a new package name is required). Paid apps need a payments profile. Pricing templates ended on October 27, 2025. — [Set up your app's prices](https://support.google.com/googleplay/android-developer/answer/6334373?hl=en) (undated, read 2026-12-25)
- Service fee from June 30, 2026 (US, EEA, UK first): 10% on the first US$1M of annual earnings and on all auto-renewing subscriptions; otherwise 20% for new installs (25% in-app for existing installs), 15% for Apps Experience or Games Level Up participants on new installs. A separate billing fee of 5% applies only when Google Play's billing is used. The initial purchase of a paid app is charged at the same tier rates. Rollout: AU and JP by September 30, 2026; KR, TR, ZA by December 31, 2026; rest of world by September 30, 2027. — [Service fees, Play Console Help](https://support.google.com/googleplay/android-developer/answer/16954621?hl=en) (undated, read 2026-12-25); [Android Developers Blog](https://developer.android.com/blog/posts/expanded-billing-choice-and-lower-fees-on-google-play) (2026-06-24)
- Paid and PC games: Game Trials ("try before you buy", May 2026), Wishlists, and Buy Once, Play Anywhere bundling. — [Notes from Google Play 2026](https://developer.android.com/blog/posts/notes-from-google-play-2026) (2026-12-16); [what's new](https://google.play/business/whats-new/)
- Top charts are separate lists for free, paid and grossing. — [Linking to Google Play](https://developer.android.com/distribute/marketing-tools/linking-to-google-play) (undated)
- Play reaches "over 890 million purchase-ready users in more than 190 markets". — [Notes from Google Play 2026](https://developer.android.com/blog/posts/notes-from-google-play-2026) (2026-12-16)

### Inferences
- Paid apps compete in a separate, smaller chart, and trials reduce the install barrier for paid games; for a no-budget studio, free with in-app purchase keeps every discovery surface open while paid narrows the audience but faces fewer chart competitors.

### Gaps
- No dated 2025 or 2026 figure for the share of free versus paid apps or their relative conversion on Play was found; treat any such number as unverified.
- Whether paid apps (non-games) have a trial mechanism was not confirmed.

## 5. Requirements that affect a small developer's launch

### Takeaway
A new personal account must run a closed test with 12 testers for 14 continuous days before production; new apps and updates must target API level 36 since August 31, 2026; and developer verification began enforcement on September 30, 2026 in four countries, with Play developers mostly covered automatically.

### Cited Findings
- Personal accounts created after November 13, 2023 must run a closed test with at least 12 testers opted in continuously for 14 days, then apply for production access with answers about the test, the app and readiness. Production and Pre-registration stay disabled until then. — [App testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en) (undated, read 2026-12-25)
- From August 31, 2026, new apps and updates must target Android 16 (API level 36); an extension to November 1, 2026 could be requested. Existing apps must target API level 35 or higher to stay available to new users on newer Android versions; otherwise they "stop being discoverable" to those users. — [Target API level requirements](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en) (undated, read 2026-12-25)
- Developer verification: APIs, limited distribution accounts and the advanced flow launched August 2026; from September 30, 2026 protections apply in Brazil, Indonesia, Singapore and Thailand on certified devices running Android 8 or higher; global expansion in 2027. — [Android developer verification](https://developer.android.com/developer-verification) (read 2026-12-25)
- For most Play developers "no new action" is needed for identity; 99% of Play apps had package names registered automatically; new apps are registered when created in Play Console. — [Verification guide for Play Console](https://developer.android.com/developer-verification/guides/google-play-console) (read 2026-12-25)
- Limited distribution accounts let students, teachers and hobbyists share apps with up to 50 devices without government ID or a fee. — [Android developer verification](https://developer.android.com/developer-verification) (read 2026-12-25)
- Account users other than the owner do not pay the US$25 registration fee; only the owner and admins can invite users. — [Manage users and permissions](https://support.google.com/googleplay/android-developer/answer/9844686?hl=en) (undated, read 2026-12-25)
- Individuals in the US and UK can install personal AI Studio apps on their own device through Play with no developer account; these apps do not appear in search or listings. — [Notes from Google Play 2026](https://developer.android.com/blog/posts/notes-from-google-play-2026) (2026-12-16)

### Inferences
- The 12-tester, 14-day rule sets a minimum of roughly two to three weeks between first build and public listing for a new solo developer, which a launch plan must schedule before any outreach.

### Gaps
- Whether organisation accounts remain exempt from the testing rule is not stated on the fetched page.
- Whether the API 36 extension form is still open after November 1, 2026 was not checked.

## 6. APIs and exports: what a program can read, how access is granted, data delay

### Takeaway
Three programmatic sources exist: the Google Play Developer API (listings, images, tracks, reviews, purchases, users), the Play Developer Reporting API (publicly documented for Android vitals only), and monthly CSV reports in a private Cloud Storage bucket (installs, ratings, crashes, reviews, store performance with search term and UTM columns, finance). Store listing click metrics, peer benchmarks and experiment results are documented only for Console screens; Google announced Reach metrics for the Reporting API in July 2026, but the public API reference still lists none.

### Cited Findings
Google Play Developer API (androidpublisher v3)
- Resources include `edits.listings` (get, list, patch, update, delete), `edits.images`, `edits.details`, `edits.tracks`, `edits.testers`, `edits.countryavailability`, `reviews` (get, list, reply), `applications.tracks.releases` (list), `users` and `grants`, plus purchases, orders and monetization. No resource for statistics, acquisition, store performance or search terms. — [REST reference](https://developers.google.com/android-publisher/api-ref/rest) (undated, read 2026-12-25)
- `edits.listings` covers localized title, short description, full description and video URL. — [edits.listings reference](https://developers.google.com/android-publisher/api-ref/rest/v3/edits.listings) (undated)
- 2026-03: release status endpoint; 2026-07: track country targeting became writable. — [what's new](https://google.play/business/whats-new/)
- `appstorecatalog.recentAppViews` and `recentUpdateEvents` belong to the Play Catalog API for third-party app stores; events limited to the last 36 hours, 2 QPS. — [Play Catalog API guide](https://developers.google.com/android-publisher/play-catalog) (undated)
- Reviews by API: only production reviews with text, created or modified within the last week; older reviews need the CSV; ratings without text are not returned. — [Reply to Reviews API](https://developers.google.com/android-publisher/reply-to-reviews) (undated)

Play Developer Reporting API
- Endpoint `https://playdeveloperreporting.googleapis.com`; versions v1beta1 (preferred) and v1alpha1; OAuth scope `https://www.googleapis.com/auth/playdeveloperreporting`. Resources: `vitals.crashrate`, `anrrate`, `excessivewakeuprate`, `stuckbackgroundwakelockrate`, `slowstartrate`, `slowrenderingrate`, `lmkrate`, `anonrssandswapmemoryusage`, `bitmapmemoryusage`, `vitals.errors.counts`, `errors.issues`, `errors.reports`, `anomalies`, `apps`. Nothing for installs, acquisition, reach, ratings or store performance. — [Discovery document v1beta1](https://playdeveloperreporting.googleapis.com/$discovery/rest?version=v1beta1) (revision 2026-12-16); [REST reference](https://developers.google.com/play/developer/reporting/reference/rest) (undated)
- Daily data only in `America/Los_Angeles`; hourly only in UTC; caller needs "View app information (read-only)" for the app; `distinctUsers` is rounded to the nearest 10, 100, 1,000 or 1,000,000. — [vitals.crashrate](https://developers.google.com/play/developer/reporting/reference/rest/v1beta1/vitals.crashrate) (undated)
- A GET on each metric set returns freshness, the time of the latest datapoint, per granularity. — [Metric sets intro](https://developers.google.com/play/developer/reporting/metricset-intro) (undated)
- Google announcement: "New Reach metrics, including Total impressions, Unique device impressions, and Unique user impressions, are now available across Play Console, the Play Developer Reporting API, and MCP." — [what's new, July 2026](https://google.play/business/whats-new/); contradicted by the [discovery document](https://playdeveloperreporting.googleapis.com/$discovery/rest?version=v1beta1) (revision 2026-12-16), which has no such resource
- The Play metrics library gives API names `userAcquisition` and `deviceAcquisition` with dimensions `regionCode`, `apiLevel`, `deviceModel`, `trafficSource`, `acquisitionMechanism`, without naming the API; Carrier and incremental acquisitions from featuring have no API name; Store listing clicks are "Maintained in Google Play Console. Coming to the API at a later date." — [Play metrics library, acquisitions](https://play.google.com/console/metrics/acquisitions/) (library launched November 2026)

Cloud Storage report exports
- Private bucket per developer account, URI starting `pubsite_prod_rev`; "Data is captured daily and posted within 3 to 7 days in monthly CSV files"; build systems that "don't depend on the exports being updated at a specific time". Files: `reviews/reviews_[package]_YYYYMM.csv`; `stats/installs/`, `stats/crashes/`, `stats/ratings/` by dimension (app version, carrier, country, device, language, OS version); `stats/store_performance/store_performance_[package]_[yyyyMM]_[breakdown].csv`; sales, earnings and subscription files. Files are UTF-16. — [Download and export monthly reports](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en) (undated, read 2026-12-25)
- Store performance has two breakdowns. `country`: Date, Package name, Country, Store listing acquisitions, Store listing visitors, Store listing conversion rate. `traffic_source`: adds Traffic source, Search term (Google Play search only), UTM source and UTM campaign (third-party referrals only). Each value "can be Other if this value does not reach certain minimum thresholds". — [Download and export monthly reports](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en) (undated)
- "Legacy CSV downloadable reports in Cloud Storage will continue to support the original (acquisitions) metrics only"; the same page's FAQ says "Both legacy (acquisitions) and new (clicks) metrics are available in the Statistics page and via CSV exports in Cloud Storage." — [Understand and grow your app's user base](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en) (undated, read 2026-12-25); the two sentences conflict
- Removed from exports: detailed crash and ANR reports (May 2018), retained installers and buyers (October 2021), organic Google Search dimension (June 2019). — [Download and export monthly reports](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en)

Console screens
- Store listing reports (Grow users > Store presence > Store listings): impressions, unique install, open and pre-registration clicks, CTR; dimensions traffic source, country, language, search term, UTM source, UTM campaign, install state, store listing; peer median and 25th and 75th percentile CTR. "Export report" downloads the chart and table as displayed. — [Understand and grow your app's user base](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en) (undated)
- Statistics page: installs, uninstalls, user loss, DAU, MAU, retention at 2, 3, 7, 14, 28 days, ratings, store listing acquisitions and impressions, revenue; Pacific Time (revenue in UTC); recent days may be labelled preliminary; CSV export; Compare to peers. — [View app statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en) (undated)

Access
- Recommended path: create a service account in a Cloud project, enable the API, then in Play Console open Users & Permissions, invite the service account's email and grant rights. "You no longer need to link your developer account to a Google Cloud Project". An OAuth client is the alternative "when the API must act for an individual user", limited to that user's Console permissions. — [Getting started](https://developers.google.com/android-publisher/getting_started) (undated, read 2026-12-25)
- OAuth web server flow with scope `https://www.googleapis.com/auth/androidpublisher`, authorised while "logged in with your Google Play Console account", yielding a refresh token; access tokens last one hour. — [Authorization](https://developers.google.com/android-publisher/authorization) (undated)
- Permissions: "View app information (read-only)" (app level), "View app information and download bulk reports (read-only)" (account level only), "View app quality information (read-only)", "View financial data", "Manage store presence", "Reply to reviews", release permissions. Access can carry an expiry date; invitations lapse after 30 days. — [Manage users and permissions](https://support.google.com/googleplay/android-developer/answer/9844686?hl=en) (undated)
- Bulk reports need "View app information" set to Global; finance reports need "View financial data" Global; fetch with scope `devstorage.read_only`. — [Download and export monthly reports](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en)
- THIRD-PARTY practice: one vendor asks for a service account JSON key with per-app "View app information", "Manage store presence" and optionally "Reply to reviews", and also offers Google account sign-in in its desktop app requesting Developer API access. — [ASO.dev service account](https://aso.dev/google-play/service-account/) and [Google account](https://aso.dev/google-play/google-account/) (both 2026-12-04). Another asks the developer to invite a vendor email address as a Console user. — [AppTweak developer docs](https://developers.apptweak.com/reference/google-play-console) (2026-11-03)

Delay
- THIRD-PARTY: Console data is "usually a 3-day difference" behind today; organic search term data keeps changing, so the vendor waits 6 days; Google revises recent days. — [AppTweak developer docs](https://developers.apptweak.com/reference/google-play-console) (2026-11-03)
- THIRD-PARTY: new click metrics exist only from July 10, 2026; legacy metrics keep full history in Statistics. — [yellowHEAD](https://www.yellowhead.com/blog/new-google-play-console-metrics-aso/) (2026-08-10)

### Inferences
- Search-term data is available outside the Console screen only in the Cloud Storage `traffic_source` CSV, with legacy metrics (visitors, acquisitions, conversion rate), monthly files, a 3 to 7 day posting delay and low-volume terms folded into "Other". No API returns search terms.
- Reading the bucket needs an account-level permission, so a connection scoped to one app cannot read exports; the platform must ask for the account-level "download bulk reports" right or for the developer to grant it per account.
- The click-based metrics, CTR by search term, reach, peer benchmarks, experiment results and custom listing performance are, on the documented evidence, readable only on Console screens or by the manual Export report button. A program would need either a signed-in browser session or the developer to export files.
- Custom store listings and experiments have no resource in the public Developer API resource list, so they cannot be created or read through it.

### Gaps
- Unresolved conflict: Google says Reach metrics are in the Reporting API and "MCP", yet the public discovery document (revision 2026-12-16) and REST reference show only vitals. No official Google MCP server documentation was found; only community servers appeared in search. The metric may be allowlisted, undocumented or served elsewhere.
- Whether click-based metrics appear in any Cloud Storage CSV is unclear because Google's page contradicts itself.
- Google publishes no delay for Console store listing data and no propagation time for a newly invited service account.
- Whether the `androidpublisher` scope requires Google's OAuth app verification for a third-party product was not confirmed.
- Reporting API quotas were not found.

## 7. Campaign links and attribution

### Takeaway
A Play Store link can carry a URL-encoded `referrer` string with UTM keys; Play Console reports `utm_source` and `utm_campaign` for third-party referral traffic, and the app can read the whole string through the Install Referrer API for 90 days.

### Cited Findings
- Google's example: `https://play.google.com/store/apps/details?id=com.sample.package&referrer=utm_source%3Dsearch%26utm_medium%3Dcpc%26utm_campaign%3Dsummerpromo`. "The referrer string must be URL encoded, 512 characters or less, and included in the referrer query parameter". The page says this works as on mobile Android. — [Play Games on PC user acquisition](https://developer.android.com/games/playgames/user-acquisition) (undated, read 2026-12-25)
- Install Referrer library version 2.2 returns the referrer string, referrer click timestamp, install begin timestamp and an instant-experience flag; the information "is available for 90 days and doesn't change unless the app is reinstalled"; call it once on first run. — [Play Install Referrer Library](https://developer.android.com/google/play/installreferrer/library) (undated, read 2026-12-25)
- Console dimensions: UTM source is "the value of the utm_source URL parameter in deep links to your store listing" and is "only available when traffic source is filtered by ads and referrals"; UTM campaign likewise. Low-volume values fall under "Other". — [Understand and grow your app's user base](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en) (undated)
- The Cloud Storage `traffic_source` CSV has UTM source and UTM campaign columns for third-party referrals. — [Download and export monthly reports](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en) (undated)
- All Google Ads visits fall under "ads and referrals"; Play Console does not report Ads impressions or conversions. — [Understand and grow your app's user base](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en)
- Store listing reports count clicks from the listing page, the inline install overlay and a mini-detail page. — [Understand and grow your app's user base](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en)

### Inferences
- Only source and campaign come back in the Console; medium, term and content are visible only to the app through the Install Referrer API, so per-post or per-click detail needs the app (or its analytics SDK) to read the referrer.
- For a small app, each outreach channel should have enough traffic to clear the unpublished threshold, or it will be reported as "Other"; fewer, broader campaign names are more likely to appear.

### Gaps
- The Play Console help page does not show the `referrer=` wrapper; the only Google example found is on the Play Games on PC page. An end-to-end test is needed to confirm UTM values inside `referrer` populate the Console dimensions.
- No published minimum for a UTM value to be shown individually.

## 8. What the Console does not provide, and how rank-tracking tools obtain it

### Takeaway
Play Console shows the search terms that led visitors to the listing but no ranking position, no search volume and no named competitor data (only anonymous peer benchmarks); rank trackers get positions by querying the public store search by country and language, and they model search volume.

### Cited Findings
- The search term dimension is defined as the term searched before reaching the listing; documented metrics are impressions or visitors, clicks, acquisitions and CTR. No position or volume metric is documented. — [Understand and grow your app's user base](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en) (undated)
- Peer data is limited to medians and percentiles for a peer set, and is hidden without enough peer data. — [Understand and grow your app's user base](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en); [View app statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en)
- Ratings benchmarks compare topic ratings with the app's category, in English only. — [Ratings and reviews](https://support.google.com/googleplay/android-developer/answer/138230?hl=en)
- Public search results have a documented URL: `https://play.google.com/store/search?q=<query>&c=apps`. — [Linking to Google Play](https://developer.android.com/distribute/marketing-tools/linking-to-google-play)
- THIRD-PARTY: rank tracking means monitoring where an app appears in store search results per keyword, per store and country; one vendor refreshes hourly. — [Appfigures guide](https://appfigures.com/resources/guides/how-to-track-aso-keyword-ranks) (2026-11-10)
- THIRD-PARTY: a rank-tracking tool states its data "is derived from publicly accessible endpoints", selects results by storefront country code, tracks the top 200 per store and recommends daily runs. — [Apify actor listing](https://apify.com/slothtechlabs/aso-keyword-rank-tracker.md) (sample data 2026-12-11)
- THIRD-PARTY: vendors sell "search volume estimates" and difficulty scores as their own metrics. — [AppTweak, Play Store keyword research](https://www.apptweak.com/en/aso-blog/play-store-keyword-research) (2026 article)
- THIRD-PARTY: legacy visitor and install figures are returned for only the top 50 search terms globally, while the newer metrics cover more terms. — [AppTweak developer docs](https://developers.apptweak.com/reference/google-play-console) (2026-11-03)

### Inferences
- A platform can compute its own rank readings from public search pages per country and language, but results vary with personalisation, device and experiments, so a rank is a sample, not a fact Google confirms.
- Play Console keyword recommendations on the Grow overview are the only Google-supplied hint about untapped search terms, and they are a Console screen feature.

### Gaps
- No vendor document explaining device simulation, sampling depth for Google Play or volume modelling in detail was found; snippet-level claims (for example that the web search page lists about 30 apps) were not verified.
- Google has not documented any official keyword volume or rank API.

## 9. Other Android distribution channels worth a listing in 2026

### Takeaway
Outside Play, the channels with real reach are Samsung Galaxy Store (preinstalled on Samsung phones), Amazon Appstore (Fire devices only since August 2025), regional stores, F-Droid for open source, and, in the US since July 2026, third-party stores that list Play apps through Play's own catalog sharing.

### Cited Findings
- From July 22, 2026, US Play listings (name, icon, descriptions, screenshots, videos) are made available to enrolled third-party US Android app stores by default; the download completes through Google Play on the same terms and Play's service fee still applies; opt-out is under Manage account > Play apps settings > General settings > Third-party app stores (all, per store, or none). — [Play Console Help](https://support.google.com/googleplay/android-developer/answer/17187609?hl=en) (undated, read 2026-12-25)
- Registered App Stores program: optional, for stores meeting quality and safety benchmarks, giving a streamlined install flow. — [Android Developers Blog](https://android-developers.googleblog.com/2026/03/a-new-era-for-choice-and-openness.html) (March 2026)
- THIRD-PARTY: Aptoide (about 25 million monthly users) was the first enrolled store visible in Play in the US; Galaxy Store is preinstalled on Samsung phones with its own billing; Amazon Appstore serves Fire tablets and Fire TV; F-Droid is open source only with no billing; ONE Store (Korea) and Xiaomi GetApps matter outside the US. — [RevenueCat](https://www.revenuecat.com/blog/growth/third-party-android-app-stores-us) (2026-08-31); [TechCrunch](https://techcrunch.com/2026/08/10/aptoide-becomes-the-first-rival-app-store-to-return-to-google-play-in-the-us/) (2026-08-10)
- THIRD-PARTY: Amazon ended its Appstore on non-Amazon Android devices on August 20, 2025; it continues on Fire TV and Fire tablets. — [TechCrunch](https://techcrunch.com/2025/02/20/amazon-is-shutting-down-its-app-store-on-android/) (2025-02-20)
- Play also distributes to Windows PCs (Play Games on PC, unified Console distribution), cars, Android XR and Googlebook laptops. — [Notes from Google Play 2026](https://developer.android.com/blog/posts/notes-from-google-play-2026) (2026-12-16)
- Developer verification applies to apps installed from participating stores on certified devices in the enforcement regions. — [Android developer verification](https://developer.android.com/developer-verification) (read 2026-12-25)

### Inferences
- Catalog sharing gives extra storefront exposure with no work, but the fetched Google page does not say how those installs are attributed, so they may not be separable in Console reports.
- A separate Galaxy Store or regional-store listing is a second submission and a second analytics source; for a no-budget studio the cost is maintenance time rather than fees.

### Gaps
- Official developer terms, reach and fees for Galaxy Store, Huawei AppGallery, Xiaomi GetApps and Epic Games Store mobile in 2026 were not fetched from primary sources.
- How third-party-store-originated installs appear in Play Console statistics is not documented on the page read.

## 10. Verification of five claims

### Takeaway
Three claims hold as stated or with small limits (hidden small numbers, campaign tags, Console-only numbers); the two about access and competitor data are only partly right, because a user-consent OAuth route exists and the Console does show anonymous peer benchmarks.

### Cited Findings
| # | Claim | Verdict | Evidence | Source and date |
|---|---|---|---|---|
| 1 | No simple "sign in and allow" for third parties; access needs a service account the developer invites into Play Console | Partly | Google calls the service account the choice for "most cases" and documents inviting its email under Users & Permissions. Google also documents an OAuth client "when the API must act for an individual user" with scope `androidpublisher`, and the Reporting API has its own OAuth scope. Vendors use all three routes: service account key, Google sign-in, or inviting a vendor email as a Console user. Bulk report access needs an account-level permission. | [Getting started](https://developers.google.com/android-publisher/getting_started) (undated, read 2026-12-25); [Authorization](https://developers.google.com/android-publisher/authorization) (undated); [Reporting API discovery](https://playdeveloperreporting.googleapis.com/$discovery/rest?version=v1beta1) (revision 2026-12-16); THIRD-PARTY [ASO.dev](https://aso.dev/google-play/google-account/) (2026-12-04), [AppTweak](https://developers.apptweak.com/reference/google-play-console) (2026-11-03) |
| 2 | Play Console does not report where an app ranks for each search term, or anything about competitors | Partly | No rank or position metric is documented; search terms come with visitors, clicks and acquisitions only. The second half is too strong: the Console shows anonymous peer medians and 25th and 75th percentiles, Compare to peers, and category rating benchmarks, though never a named competitor. | [Understand and grow your app's user base](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en) (undated, read 2026-12-25); [View app statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en) (undated); [Ratings and reviews](https://support.google.com/googleplay/android-developer/answer/138230?hl=en) (undated) |
| 3 | Google hides small numbers for privacy, so breakdowns for an app with few users are sparse | Confirmed | "Google will not display data that falls under certain minimum thresholds." Low-volume search terms and UTM values are grouped as "Other". Vitals shows data only "if we have enough to make anonymous reports". Custom listing breakdowns need a minimum number of impressions. Benchmarks are hidden without enough peer data. Thresholds are not published. | [Changes to your Play Console data](https://support.google.com/googleplay/android-developer/answer/9023647?hl=en) (undated, read 2026-12-25); [Download and export monthly reports](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en) (undated); [Android vitals](https://developer.android.com/topic/performance/vitals) (undated); [Custom store listings](https://support.google.com/googleplay/android-developer/answer/9867158?hl=en) (undated) |
| 4 | A campaign tag can be put on a Play Store link and is reported back | Confirmed | Console and the Cloud Storage CSV report `utm_source` and `utm_campaign` for ads and referrals traffic; the app can read the full referrer string for 90 days. Limits: only source and campaign are reported in Console, and low volume shows as "Other". | [Understand and grow your app's user base](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en) (undated, read 2026-12-25); [Play Games on PC user acquisition](https://developer.android.com/games/playgames/user-acquisition) (undated); [Install Referrer Library](https://developer.android.com/google/play/installreferrer/library) (undated) |
| 5 | Some numbers shown on Console screens are not returned by any API or export | Confirmed | Store listing clicks are "Maintained in Google Play Console. Coming to the API at a later date."; incremental acquisitions from featuring and the Carrier dimension have no API name; Cloud Storage store performance files carry only legacy acquisition metrics; the Reporting API's public reference is vitals only; peer benchmarks and experiment results have no documented export; the reviews API omits ratings without text and anything older than a week. | [Play metrics library](https://play.google.com/console/metrics/acquisitions/) (launched November 2026); [Understand and grow your app's user base](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en) (undated); [Reporting API discovery](https://playdeveloperreporting.googleapis.com/$discovery/rest?version=v1beta1) (revision 2026-12-16); [Reply to Reviews API](https://developers.google.com/android-publisher/reply-to-reviews) (undated) |

### Inferences
- Claim 1 matters for design: a single test user can connect through either a service account they create or their own Google sign-in, and each route reaches the same APIs; neither route reaches Console-only screens.
- Claim 5 is likely to shrink over time, since Google says clicks are coming to an API and has announced Reach for the Reporting API.

### Gaps
- Claim 1: whether a third-party product needs Google's verification to request the `androidpublisher` scope from outside users was not confirmed.
- Claim 5: the announced Reporting API Reach metrics could not be located in public API documentation, so their real availability is unverified.
