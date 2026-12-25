# App Store optimization on Apple's App Store and what App Store Connect exposes to an outside tool (state as of 2026-12-25)

Note on sources: every page was retrieved on 2026-12-25. Apple's developer pages carry no publication date (footer "© 2026") unless a date is given below. "Third-party" marks vendor or press claims that Apple has not confirmed.

## 1. Search ranking and metadata: limits, indexed fields, localization, tags, screenshot text, custom product pages in search, 2025 and 2026 changes

### Takeaway
Apple documents four text-relevance fields (name, subtitle, keyword field, primary category) plus behaviour signals (downloads, ratings and reviews); the description and promotional text are not ranking inputs. Since 2025 the store has added Apple-generated tags, keyword-assigned custom product pages in organic results and (October 2026) a dedicated search-results creative, while screenshot-text indexing remains an unconfirmed third-party claim.

### Cited Findings

Ranking factors and fields
- Apple's stated factors: "text relevance (matches for your app's title, subtitle, keywords, and primary category), as well as user behavior (downloads, ratings and reviews, and more)". — [Apple, App Store search (undated)](https://developer.apple.com/app-store/search/)
- Primary and optional secondary category "are indexed by our search algorithm"; games may add up to two subcategories; irrelevant categories are grounds for rejection. — [Apple, App Store search](https://developer.apple.com/app-store/search/)
- Ratings and reviews "can influence how your app ranks in App Store search". — [Apple, App Store search](https://developer.apple.com/app-store/search/)
- "Promotional text doesn't affect your app's search ranking". — [Apple, App Store search](https://developer.apple.com/app-store/search/)
- Description: "Don't add unnecessary keywords to your description in an attempt to improve search results." — [Apple, Creating your product page](https://developer.apple.com/app-store/product-page/). The description "will be used for web engine search results". — [Apple, Platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information)
- "Your app is searchable by app name and company name, so you shouldn't duplicate these values in the keyword list." — [Apple, Platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information)
- Search results can also show promoted In-App Purchases, In-App Events (event card for people who already downloaded; screenshots for those who have not), custom product pages, categories, editorial content and Apple Ads; people can search for an In-App Event directly. — [Apple, App Store search](https://developer.apple.com/app-store/search/); [Apple, In-App Events](https://developer.apple.com/app-store/in-app-events/)
- Apple now says "People can use natural, everyday language when performing a search". — [Apple, App Store search](https://developer.apple.com/app-store/search/)

Field limits
- App name: 2 to 30 characters. Subtitle: up to 30 characters. — [Apple, App information reference](https://developer.apple.com/help/app-store-connect/reference/app-information/app-and-compliance-information)
- Keyword field: "limited to 100 characters total, with terms separated by commas and no spaces"; do not repeat words already in name, subtitle or category; plurals count as duplicates; avoid "app", "game", filler words, competitor names and trademarks. — [Apple, App Store search](https://developer.apple.com/app-store/search/). The reference page words the limit as "up to 100 bytes", each keyword longer than two characters. — [Apple, Platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information)
- Promotional text: 170 characters, editable without a new version. Description: 4,000 characters, plain text. What's New: 4,000 characters. — [Apple, Platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information)
- Up to 10 screenshots and up to 3 app previews (each up to 30 seconds) per localization; the first one to three screenshots show in search results when there is no preview. — [Apple, Creating your product page](https://developer.apple.com/app-store/product-page/)
- Promoted In-App Purchases: up to 20, name 35 characters, description 55 characters. — [Apple, Creating your product page](https://developer.apple.com/app-store/product-page/)
- In-App Event: name 30, short description 50, long description 120 characters. — [Apple, In-App Events](https://developer.apple.com/app-store/in-app-events/)

Localization and cross-localization
- Apple's own rule: if you add French, "Users can search for your app using localized keywords in all countries or regions where the App Store supports French." — [Apple, Localize app information](https://developer.apple.com/help/app-store-connect/manage-app-information/localize-app-information)
- Apple's storefront table lists, for the United States, English (US) plus Arabic, Chinese (Simplified), Chinese (Traditional), French, Korean, Portuguese (Brazil), Russian, Spanish (Mexico) and Vietnamese; Germany lists German plus English (U.K.). — [Apple, App Store localizations](https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations)
- Apple's localization page lists 50 languages and locales for metadata. — [Apple, App Store localizations](https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations). Eleven were added on 2026-03-30 (Bangla, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Slovenian, Tamil, Telugu, Urdu). — [Apple, App Store Connect release notes, 2026-03-30](https://developer.apple.com/help/app-store-connect/release-notes/)
- Third-party: keywords in each indexed locale count for that storefront, but words are not combined across locales ("bus" in en-US plus "metro" in es-MX does not rank for "metro bus"); based on fake-keyword tests run for a 2022 book. — [AppTweak, 2023-03-23](https://www.apptweak.com/en/aso-blog/how-to-benefit-from-cross-localization-on-the-app-store)

App Store Tags (introduced at WWDC 2025)
- Tags "are generated using large language models (LLMs) based on the metadata you've provided in App Store Connect" and may appear in search results. — [Apple, App Store search](https://developer.apple.com/app-store/search/)
- Tags are built from en_US metadata, "artificial intelligence, and human curation"; they appear in search results, on the Search landing page and on the product page; "Currently, tags are only supported and displayed to users across the App Store in the United States"; developers can only deselect tags, and "Deselecting all tags may affect your discoverability". Roles: Account Holder, Admin, App Manager, Marketing. — [Apple, Manage app tags](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-tags)
- WWDC25 wording: "Your app's metadata, its description, category, even screenshots hold very useful information about your app that's often buried"; "The tags are all human reviewed". — [Apple, WWDC25 session 328, June 2025](https://developer.apple.com/videos/play/wwdc2025/328/)

Is screenshot text indexed?
- Apple's published ranking factors do not list screenshots. — [Apple, App Store search](https://developer.apple.com/app-store/search/)
- Third-party claim: "Apple is now extracting text from your app's screenshot captions and treating that text as part of your keyword metadata"; evidence is observed rank movement, no controlled test, and the signal "doesn't seem to be as strong of a signal alone". — [Appfigures, 2025-06-12](https://appfigures.com/resources/guides/app-store-algorithm-update-2025)
- Press: Apple said it uses AI, not OCR, to draw on screenshots and other metadata for tags; developers "shouldn't need to add keywords to the screenshots". — [TechCrunch, 2025-06-14](https://techcrunch.com/2025/06/14/the-app-stores-new-ai-generated-tags-are-live-in-the-beta)
- Third-party: "There is no conclusive proof that Apple directly indexes screenshot text as a ranking factor." — [AppTweak, 2026-01-19](https://www.apptweak.com/en/aso-blog/ai-reshaping-app-store-relevance). Phiture's article states the indexing as fact in its summary but says in the body it "has since been denied by Apple" (secondhand). — [Phiture, 2026-03-19](https://phiture.com/blog/aso-trends-in-2026/)

Custom product pages in organic search
- "Enable your custom product pages to appear in search results for those selected keywords, rather than your default product page"; each keyword combination should be unique to one page. — [Apple, App Store search](https://developer.apple.com/app-store/search/)
- Keywords are chosen from "your latest approved app version"; the page is searchable only after it is approved and set visible; up to 70 pages per app. — [Apple, Configure multiple product page versions](https://developer.apple.com/help/app-store-connect/create-custom-product-pages/configure-multiple-product-page-versions)
- "As long as you're just assigning keywords, you can make this live without needing to submit for review"; "You can also view search traffic per custom product page in app analytics." — [Apple, WWDC25 session 328](https://developer.apple.com/videos/play/wwdc2025/328/)
- Third-party: live since July 2025; keywords present in title or subtitle cannot be selected; the page replaces the default page when the app already ranks for the term. — [AppTweak, 2026-02-01](https://www.apptweak.com/en/aso-blog/guide-to-custom-product-pages-cpp); [MobileAction, 2025-08-01](https://www.mobileaction.co/blog/custom-product-pages-meet-organic-search/)

Dated changes, 2025 and 2026
- 2025-04-15: up to 10 In-App Events published and 15 approved at a time. 2025-10-01: webhooks configurable in App Store Connect. 2025-10-28: 70 custom product pages. 2025-10-29: offer codes for consumables, non-consumables and non-renewing subscriptions. — [Apple, App Store Connect release notes](https://developer.apple.com/help/app-store-connect/release-notes/)
- Early June 2025: third-party detected the largest US search-result anomaly it has recorded (2025-06-05); results began to mix several intents per query; Apple did not announce it. — [AppTweak, 2026-01-08](https://www.apptweak.com/en/aso-blog/aso-trends-to-watch-in-2026)
- 2025-12-17 announcement, live from 2026-03-03: a second Apple Ads placement in search results (up to two ads per query; no separate bid). — [9to5Mac, 2025-12-17](https://9to5mac.com/2025/12/17/apple-announces-more-ads-are-coming-to-app-store-search-results/); [AppTweak, 2026-03-03](https://www.apptweak.com/en/aso-blog/apple-ads-search-results-are-expanding)
- 2026-03-25: Analytics overhaul (see section 5). — [Apple news, 2026-03-25](https://developer.apple.com/news/?id=hh6v4b55)
- 2026-05-30 to 06-02: third-party detected an App Store algorithm update in English-speaking countries; none detected April to May or 2026-08-09 to 09-07. — [AppTweak, 2026-09-19](https://www.apptweak.com/en/aso-blog/app-store-optimization-news-app-store-updates)
- WWDC 2026 (June): creative assets for product page header and search results, Asset Library, product page preview tool, Personalized Collections ("can appear on the Apps, Games, and Search tabs"; "currently available in select countries and regions for a limited number of apps"), review summaries in 8 more English storefronts. — [Apple, What's new for the App Store](https://developer.apple.com/app-store/whats-new/)
- 2026-10-05: creative assets, Asset Library and preview went live in App Store Connect. — [Apple, App Store Connect release notes, 2026-10-05](https://developer.apple.com/help/app-store-connect/release-notes/)
- Search-results creative: 3:2, 1920x1280 to 3840x2560, image or looping muted video; header 21:9 (3840x1646); a 16:9 "universal" PNG serves both; video 5 to 30 seconds. — [Apple, Creative assets specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/creative-assets-specifications)
- Creative assets are optional, separate from screenshots, shown on iOS 27 and iPadOS 27 or later, reviewable on their own and swappable on a live version without a new build. — [Apple, Manage your App Store assets](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-your-app-store-assets)
- "Starting April 2027, any apps or games submitted will need to include screenshots for iPhone Duo." — [Apple, What's new for the App Store](https://developer.apple.com/app-store/whats-new/)

### Inferences
- The 100-character keyword field multiplies across the extra locales a storefront indexes (ten locales in the US), which is Apple-documented behaviour, not only vendor lore; the "no cross-locale combination" rule is vendor-tested only.
- Assigning one distinct keyword set per custom product page gives per-page search traffic in Analytics, the closest thing Apple offers to keyword-level organic data.
- Tags depend on en_US metadata and show only in the US, so non-US storefronts gain nothing from tag tuning today.
- From October 2026 the search result row is partly a creative contest (dedicated 3:2 asset, video allowed), so conversion work now starts in search, on iOS 27 and later only.
- Treat screenshot captions as a conversion asset with possible, unproven ranking value.

### Gaps
- No Apple statement on how fields are weighted, or whether screenshot text, reviews text or In-App Purchase names feed ranking.
- Apple does not publish how Personalized Collections select apps.
- Release dates of individual API versions are not shown on Apple's release-note pages.
- Whether the search-results creative fully replaces the screenshot strip in results is stated by MobileAction ("can replace the default screenshot strip"), not by the Apple pages read. — [MobileAction, 2026-06-18](https://www.mobileaction.co/blog/wwdc-2026-updates/)

## 2. Conversion: screenshots, preview video, icon, ratings, Product Page Optimization, custom product pages, in-app events, review prompts, replies

### Takeaway
Apple gives small studios free native tools to lift conversion: one A/B test at a time (up to three treatments, 90 days), up to 70 custom product pages, In-App Events, a capped rating prompt and public review replies. Results are read in Analytics, with data appearing only after five first-time downloads.

### Cited Findings
- Previews autoplay muted; poster frame shows when autoplay is off; first one to three screenshots appear in search. — [Apple, Creating your product page](https://developer.apple.com/app-store/product-page/)
- Product Page Optimization: test icons, screenshots and previews; up to three treatments against the original; one test at a time, up to 90 days; traffic share is chosen by the developer; shown on iOS and iPadOS 15 or later; treatments need App Review; alternate icons must ship in the binary; tests without icons can be submitted independently of a version; a test cannot be changed once started. — [Apple, Product page optimization](https://developer.apple.com/app-store/product-page-optimization/)
- Apple's own example: a preview video as first asset lost to the original page (screenshots only), "contrary to the developer's hypothesis". — [Apple, Product page optimization](https://developer.apple.com/app-store/product-page-optimization/)
- Test results use Bayesian analysis; tests appear "once at least five first-time downloads are attributed to the test"; 90% confidence triggers "Performing Better" or "Performing Worse"; table shows unique impressions, conversion rate, improvement, confidence. — [Apple, Analytics: Product Page Optimization](https://developer.apple.com/help/app-store-connect-analytics/acquisition/product-page-optimization)
- Creative assets (header, search result) can be used on custom product pages and tested with product page optimization. — [Apple, What's new for the App Store](https://developer.apple.com/app-store/whats-new/)
- Custom product pages: up to 70, iPhone and iPad; vary screenshots, previews, promotional text; unique URL (a product page ID parameter); deep link on iOS 18 or later; reviewed independently of an app update; usable for pre-orders. — [Apple, Custom product pages](https://developer.apple.com/app-store/custom-product-pages/)
- Per-page data appears after "at least five first-time downloads"; export only in detailed reports. — [Apple, Analytics: Custom Product Pages](https://developer.apple.com/help/app-store-connect-analytics/acquisition/custom-product-pages)
- In-App Events: last up to 31 days, promoted up to 14 days before start; appear on the product page, in search, and in editorial and personalized placements; purpose setting (new, existing, lapsed users) feeds personalization. — [Apple, In-App Events](https://developer.apple.com/app-store/in-app-events/)
- Ratings: summary rating is per territory and can be reset with a new version; "having few ratings may discourage potential users". — [Apple, Ratings, reviews, and responses](https://developer.apple.com/app-store/ratings-and-reviews/)
- Review prompt: "You can prompt for ratings up to three times in a 365-day period." — [Apple, Ratings, reviews, and responses](https://developer.apple.com/app-store/ratings-and-reviews/)
- Third-party report (mid-2026): Apple "has reportedly started rejecting apps that prompt users for a rating on first launch or during onboarding". — [AppTweak, 2026-09-19](https://www.apptweak.com/en/aso-blog/app-store-optimization-news-app-store-updates)
- Replies: any review can be answered; "the reviewer is notified and has the option to update their review"; one response per review, editable; up to 24 hours to appear; roles Account Holder, Admin or Customer Support. — [Apple, Ratings, reviews, and responses](https://developer.apple.com/app-store/ratings-and-reviews/); [Apple, Respond to reviews](https://developer.apple.com/help/app-store-connect/monitor-ratings-and-reviews/respond-to-reviews)
- LLM review summaries show on product pages in the US plus Australia, Canada, India, Ireland, New Zealand, Singapore, South Africa and the UK; developers can report a concern. — [Apple, Ratings, reviews, and responses](https://developer.apple.com/app-store/ratings-and-reviews/)
- People who redeem a promo code cannot rate or review. — [Apple, Request and manage promo codes](https://developer.apple.com/help/app-store-connect/offer-promo-codes/request-and-manage-promo-codes)
- Apple's conversion rate definition: total downloads and pre-orders divided by unique device impressions. — [Apple, Analytics dashboard](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-dashboard)
- Peer benchmarks show the 25th, 50th and 75th percentile for conversion rate, retention, crash rate and monetization by category and business model. — [Apple, Peer group benchmarks](https://developer.apple.com/help/app-store-connect-analytics/benchmarks/peer-group-benchmarks)

### Inferences
- A low-traffic app will rarely reach 90% confidence inside 90 days; tests should change one large element (icon or first screenshots) and run on the highest-traffic localization.
- Because replies notify the reviewer, answering low-star reviews after a fix is the one documented path to a changed rating.
- Review-prompt timing matters twice: the yearly cap of three, and reported enforcement against prompting during onboarding.

### Gaps
- No Apple figures for the lift from preview video, icon or rating level. Third-party conversion benchmarks found (AppTweak) used inconsistent definitions across pages and were not opened, so no number is reported.
- No measured data on how In-App Events affect downloads for small apps.

## 3. Getting featured: nominations, what editors look for, lead times

### Takeaway
Featuring is requested through Featuring Nominations in App Store Connect (also available by API); Apple lists seven quality factors and asks for two to three weeks' minimum notice, up to three months for wider consideration.

### Cited Findings
- "Featuring lead time varies — please give our team a minimum of two weeks notice. For wider featuring consideration, we recommend submitting a nomination up to three months in advance." — [Apple, Getting featured on the App Store](https://developer.apple.com/app-store/getting-featured/)
- The help page says "a minimum lead time of 3 weeks". — [Apple, Nominate your app for featuring](https://developer.apple.com/help/app-store-connect/manage-featuring-nominations/nominate-your-app-for-featuring)
- Nomination types: New Content, App Enhancements, App Launch (including pre-order). Fields: description, publish date or range, up to 10 related apps, platforms, countries, localizations, attached In-App Event, up to 5 supplemental URLs (TestFlight public links allowed), helpful details (accessibility, inclusivity, team). Bulk CSV import. Roles: Account Holder, Admin, App Manager, Marketing. — [Apple, Nominate your app for featuring](https://developer.apple.com/help/app-store-connect/manage-featuring-nominations/nominate-your-app-for-featuring)
- Factors: user experience, UI design, innovation, uniqueness, accessibility, localization, and the product page (screenshots, previews, descriptions, ratings and reviews); "there's no checklist". Games add gameplay, art, controls, story, replayability, sound, performance, value. — [Apple, Getting featured on the App Store](https://developer.apple.com/app-store/getting-featured/)
- Surfaces: Today stories, collections, App of the Day and Game of the Day (open to old and new apps), lists, In-App Events, pre-orders, Editors' Choice; selections are regional. Apple emails Admin, App Manager and Marketing users for artwork; the App Store Connect app notifies of selected Today placements. — [Apple, Getting featured on the App Store](https://developer.apple.com/app-store/getting-featured/)
- API: create, list, read, modify and delete nominations; attributes include type (APP_LAUNCH, APP_ENHANCEMENTS, NEW_CONTENT), publishStartDate, publishEndDate, locales, deviceFamilies, supplementalMaterialsUris, state (DRAFT, SUBMITTED, ARCHIVED). Added in API 3.8. — [Apple, Featuring nominations (API)](https://developer.apple.com/documentation/appstoreconnectapi/featuring-nominations); [Apple, API 3.8 release notes](https://developer.apple.com/documentation/appstoreconnectapi/app-store-connect-api-3-8-release-notes)
- 2026: nominations can propose in-game offers for the Apple Games app (badges In-Game Offer, Now On Sale, Try Before You Buy), US first. — [Apple, What's new for the App Store](https://developer.apple.com/app-store/whats-new/)

### Inferences
- A platform can draft and submit nominations programmatically, timed three weeks to three months before a launch or update; the API exposes no outcome field, so success is only visible as a browse-traffic spike or an App Store Connect notification.
- Accessibility labels, localization breadth and a polished product page are both ranking-adjacent and explicit editorial criteria.

### Gaps
- Apple publishes no acceptance rate or feedback on nominations.

## 4. Free, freemium and paid dynamics: pricing, subscriptions, offers, pre-orders, App Clips, public TestFlight links

### Takeaway
Apple's levers for a no-budget studio are price points and regional pricing, the 15% Small Business rate, promoted In-App Purchases that appear in search, four offer types plus offer codes, pre-orders that count as conversions, App Clips as an attributed source, and public TestFlight links for up to 10,000 testers.

### Cited Findings
- Pricing: up to 800 price points, plus 100 higher ones on request (up to $10,000); a base storefront drives automatic prices on "the other 174 storefronts and 43 currencies"; a paid app needs the Paid Apps Agreement. — [Apple, Set a price](https://developer.apple.com/help/app-store-connect/manage-app-pricing/set-a-price)
- Small Business Program: 15% commission for developers with up to 1 million USD proceeds in the prior calendar year, and for new developers. — [Apple, App Store Small Business Program](https://developer.apple.com/app-store/small-business-program/)
- Subscriptions: 70% in a subscriber's first year, 85% after one year of paid service; Small Business members get 85% from the start. — [Apple, Auto-renewable subscriptions](https://developer.apple.com/app-store/subscriptions/)
- Promoted In-App Purchases (up to 20) "appear on your product page, can display in search results, and may be featured". — [Apple, Auto-renewable subscriptions](https://developer.apple.com/app-store/subscriptions/)
- Offer types: introductory, promotional, win-back, offer codes. Offer codes: up to 1 million per app per quarter; one-time codes expire within six months; custom codes (for example SPRINGPROMO) redeemable by URL or in app. — [Apple, Set up subscription offer codes](https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-subscription-offer-codes)
- Offer codes now cover consumables, non-consumables and non-renewing subscriptions; up to 10 active offers per In-App Purchase; redeeming installs the app if missing. — [Apple, WWDC25 session 328](https://developer.apple.com/videos/play/wwdc2025/328/)
- Promo codes give a free copy, valid four weeks, single use. — [Apple, Request and manage promo codes](https://developer.apple.com/help/app-store-connect/offer-promo-codes/request-and-manage-promo-codes)
- 2026 additions: monthly subscriptions with a 12-month commitment (not in the US or Singapore), Bundles and Suites, multiseat and Group Purchases, Retention Messaging at cancellation. — [Apple, What's new for the App Store](https://developer.apple.com/app-store/whats-new/)
- Pre-orders: new apps 2 to 180 days before release; discoverable in search; analytics by date, region, source type. — [Apple, Offering your app for pre-order](https://developer.apple.com/app-store/pre-orders/). A pre-order counts toward conversion rate and is not counted again on download. — [Apple, Analytics dashboard](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-dashboard)
- App Clips: default experience invoked from Safari, Messages, NFC, QR and links; "App Clip" is its own source type, and a later full download is attributed to the clip. — [Apple, Overview of App Clips](https://developer.apple.com/help/app-store-connect/offer-app-clip-experiences/overview-of-app-clips); [Apple, Analytics: Acquisition](https://developer.apple.com/help/app-store-connect-analytics/acquisition/acquisition)
- TestFlight: up to 10,000 external testers per app; public link open to anyone or filtered by device and OS criteria, with an optional tester limit of 1 to 10,000; builds test for 90 days; first build needs beta review. — [Apple, Invite external testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers); [Apple, TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview)

### Inferences
- A free app with promoted In-App Purchases occupies more search-result surface than a paid app and feeds the download signal Apple names as a ranking factor.
- Custom offer codes and campaign links are the two Apple-native ways to tie an outside promotion to a measurable result.
- A public TestFlight link doubles as pre-launch audience building and as supporting material for a featuring nomination.

### Gaps
- Apple documents no chart mechanics (Top Free versus Top Paid thresholds). One vendor glossary seen only in a search summary says about 2% of apps are paid up-front; not verified. — [MWM, April 2026](https://mwm.ai/glossary/top-paid)
- App Clip size limits were not checked.

## 5. App Store Connect API: access, Analytics Reports, Sales and Trends, reviews, metadata, experiments, custom product pages, webhooks, rate limits

### Takeaway
Access is by JWT signed with an API key created inside the developer's account (API version 4.6.1 is current); there is no delegated sign-in. Exposure data comes from the Analytics Reports API as daily, weekly and monthly files with a two-to-three-day completeness lag, an Admin-role key is needed to switch reporting on, and webhooks cover build and review state but not analytics or customer reviews.

### Cited Findings

Access
- Version 4.6.1 is the newest listed release; the OpenAPI specification is downloadable. — [Apple, App Store Connect API release notes](https://developer.apple.com/documentation/appstoreconnectapi/app-store-connect-api-release-notes)
- "The Account Holder must request access to the API"; team keys are generated by "Account Holder or Admin"; "Team API keys are applied across all apps, so app access can't be limited"; name and access level cannot be edited after creation; keys download once. — [Apple, App Store Connect API (help)](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api)
- The API reference says "To generate team keys, you must have an Admin account". — [Apple, Creating API keys](https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api)
- Individual keys: any user by default (one active key each) unless an Admin removes the permission; they carry the user's own apps and roles and "aren't able to use Provisioning endpoints, access Sales and Finance, or notaryTool". — [Apple, Creating API keys](https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api); [Apple, App Store Connect API (help)](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api)
- Third parties: "If you share an API key for your developer account with a third party for analyzing or processing your reports, select the SALES_AND_REPORTS role"; it reaches sales reports but not finance reports. — [Apple, Analytics Reports](https://developer.apple.com/documentation/analytics-reports)
- Tokens: lifetime over 20 minutes is rejected for most requests; an optional `scope` claim restricts a token to listed requests (for example `GET /v1/apps/123`). — [Apple, Generating tokens](https://developer.apple.com/documentation/appstoreconnectapi/generating-tokens-for-api-requests)
- Third-party connector practice matches: team key, Issuer ID, Key ID, .p8, vendor number; Admin is "the only role that can create analytics report requests". — [Airbyte docs, December 2026](https://docs.airbyte.com/integrations/sources/app-store-connect)
- Third-party: key roles offered are Admin, App Manager, Developer, Finance, Sales and Reports; replying to reviews needs an Admin key. — [ASO.dev, 2026-12-04](https://aso.dev/app-store-connect/api-key-access-levels/)

Analytics Reports API
- Categories: App Store Engagement, App Store Commerce, App Usage, Framework Usage, Performance. — [Apple, Downloading Analytics Reports](https://developer.apple.com/documentation/appstoreconnectapi/downloading-analytics-reports)
- Roles: Admin creates and deletes report requests; Sales and Reports and Finance can list and download. "Apple does not generate reports until you create a valid Analytics Report Request." — [Apple, Analytics (API)](https://developer.apple.com/documentation/appstoreconnectapi/analytics); [Apple, Analytics Reports](https://developer.apple.com/documentation/analytics-reports)
- Access types: `ONGOING` (daily, weekly, monthly files) and `ONE_TIME_SNAPSHOT` (all available history, one per month). First report in 1 to 2 days. Instances are deleted after 35 days. A request left unread becomes `stoppedDueToInactivity`. — [Apple, Downloading Analytics Reports](https://developer.apple.com/documentation/appstoreconnectapi/downloading-analytics-reports); [Apple, Analytics Reports](https://developer.apple.com/documentation/analytics-reports)
- Files are "compressed, tab-delimited text files (.txt.gz)"; rely on column names, not positions. — [Apple, Analytics Reports API (help)](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-reports-api); [Apple, Analytics Reports](https://developer.apple.com/documentation/analytics-reports)
- App Store Discovery and Engagement report: platforms iOS, iPadOS, macOS, tvOS, visionOS; daily every day, weekly on Friday, monthly on the 5th; history from 2024-01-01 on request; complete within three days. Fields: Date, Event (Impression, Page view, Tap), Page Type, Source Type (App Store search, App Store browse, App referrer, Web referrer, App Clip, Notification, Unavailable), Engagement Type, Device, Platform Version, Territory, Counts, Unique Counts; detailed-only: Page Title, Source Info, Campaign. "App Store search" includes Search Ads results. — [Apple, App Store Discovery and Engagement](https://developer.apple.com/documentation/analytics-reports/app-store-discovery-and-engagement)
- App Store Downloads report: complete within two days; Download Type (first-time, redownload, manual update, auto-update, restore), Source Type, Page Type, Pre-Order flag, Territory, Counts; detailed-only: Source Info, Campaign, Page Title. — [Apple, App Store Downloads](https://developer.apple.com/documentation/analytics-reports/app-download)
- Later instances overwrite earlier ones for the same date; do not merge. — [Apple, Data completeness and corrections](https://developer.apple.com/documentation/analytics-reports/data-completeness-corrections)
- Other reports: Web Preview, Retention Messaging, Pre-orders, Purchases, Subscription State, Subscription Event, Installations and Deletions, Sessions, Opt-in, Crashes, Platform App Installs. — [Apple, Analytics Reports](https://developer.apple.com/documentation/analytics-reports)
- 2026-03-25: 100+ new metrics, cohorts, two monetization benchmarks, two subscription reports exportable by API, up to seven filters. — [Apple news, 2026-03-25](https://developer.apple.com/news/?id=hh6v4b55)

Sales and Trends
- Requires a team key. — [Apple, Sales and Finance](https://developer.apple.com/documentation/appstoreconnectapi/sales-and-finance)
- Daily reports arrive the next day, generally by 8 a.m. Pacific; kept one year. — [Apple, Sales and Trends reports availability](https://developer.apple.com/help/app-store-connect/reference/reporting/sales-and-trends-reports-availability)
- `INSTALLS` report type stopped generating on 2026-11-04, "no replacement"; remaining types include SALES, PRE_ORDER, SUBSCRIPTION, SUBSCRIPTION_EVENT, SUBSCRIBER, SUBSCRIPTION_OFFER_CODE_REDEMPTION, WIN_BACK_ELIGIBILITY. — [Apple, Download sales and trends reports](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-salesreports)

Customer reviews
- List by app or version; filter by territory and rating; `exists[publishedResponse]`; sort by date or rating; limit 200. Attributes: rating, title, body, reviewerNickname, createdDate, territory. — [Apple, List all customer reviews for an app](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-apps-_id_-customerreviews)
- Create, replace or delete a response (`responseBody`); "Each customer review can have at most one review response". — [Apple, Customer Review Responses](https://developer.apple.com/documentation/appstoreconnectapi/customer-review-responses)
- AI review summary readable per territory and platform (API 4.0). — [Apple, Customer Reviews](https://developer.apple.com/documentation/appstoreconnectapi/customer-reviews); [Apple, API 4.0 release notes](https://developer.apple.com/documentation/appstoreconnectapi/app-store-connect-api-4-0-release-notes)

Metadata, media, experiments, custom product pages
- Version localizations: description, keywords, marketingUrl, promotionalText, supportUrl, whatsNew; promotional text editable any time; search-keyword endpoints exist for version and custom-product-page localizations. — [Apple, App Store Version Localizations](https://developer.apple.com/documentation/appstoreconnectapi/app-store-version-localizations); [Apple, App Custom Product Page Localizations](https://developer.apple.com/documentation/appstoreconnectapi/app-custom-product-page-localizations)
- App tags: list and opt out (API 4.1); the tag-territories relationship was deprecated in 4.5. — [Apple, App tags](https://developer.apple.com/documentation/appstoreconnectapi/app-tags); [Apple, API 4.5 release notes](https://developer.apple.com/documentation/appstoreconnectapi/app-store-connect-api-4-5-release-notes)
- API 4.5.1: App Asset Library (upload once, place on version, custom product page, event or experiment localizations); App Screenshot Sets, App Screenshots, App Preview Sets and App Previews resources are deprecated. — [Apple, API 4.5.1 release notes](https://developer.apple.com/documentation/appstoreconnectapi/app-store-connect-api-4-5-1-release-notes)
- Experiments: create, modify, delete, treatments and localizations; experiment attributes are name, platform, state, trafficProportion, startDate, endDate, reviewRequired. — [Apple, App Store version experiments](https://developer.apple.com/documentation/appstoreconnectapi/app-store-version-experiments); [Apple, AppStoreVersionExperimentV2 attributes](https://developer.apple.com/documentation/appstoreconnectapi/appstoreversionexperimentv2/attributes-data.dictionary)
- Custom product pages, versions (deepLink, state), localizations; in-app events; review submissions for all of these. — [Apple, App Store (API)](https://developer.apple.com/documentation/appstoreconnectapi/app-store)

Webhooks and limits
- Twelve event types: app version state, build upload state, external beta build state, TestFlight screenshot and crash feedback, four background-asset events, three alternative-distribution events. — [Apple, WebhookEventType](https://developer.apple.com/documentation/appstoreconnectapi/webhookeventtype); [Apple, Understanding webhook events](https://developer.apple.com/documentation/appstoreconnectapi/webhook-events)
- Per app, many allowed; HMAC-SHA256 signature in `x-apple-signature`; test ping, delivery log and redelivery endpoints. — [Apple, Configuring webhook notifications](https://developer.apple.com/documentation/appstoreconnectapi/configuring-webhook-notifications)
- Rate limit is per key, reported in `X-Rate-Limit` (example `user-hour-lim:3500`), rolling hour, "Actual limits can vary"; excess returns HTTP 429 `RATE_LIMIT_EXCEEDED`. — [Apple, Identifying rate limits](https://developer.apple.com/documentation/appstoreconnectapi/identifying-rate-limits)

### Inferences
- Least-privilege setup for a reading tool: the developer (or an Admin key used once) creates the `ONGOING` request, then the platform runs on a Sales and Reports team key; write features (metadata, review replies, nominations) need App Manager or Admin keys.
- A team key always spans every app in the account; only individual keys or token `scope` narrow it.
- The platform must poll: no webhook fires for new reviews or new analytics instances, and an unread request silently stops.
- A daily pull must keep only the latest instance per date and expect final numbers after two to three days.
- Experiment results (conversion, lift, confidence) are not in the experiment resource; they are only documented for the Analytics dashboard.
- Any integration built on screenshot-set endpoints needs migration to the App Asset Library.

### Gaps
- Whether one team key can hold several roles is not stated in the pages read.
- Apple's help says the review-reply role is Admin or Customer Support; whether a Customer Support key works through the API is unconfirmed (vendor says Admin only).
- Aggregate star-rating counts are not in the customer review resource; no Apple doc was found for reading them through this API.
- The report-segment object description calls the files "CSV" while the help page says tab-delimited; the help page wording is the more specific.

## 6. Campaign links and attribution

### Takeaway
A campaign token (`ct`) plus the account's provider token (`pt`) on an App Store link is reported in Analytics and in detailed reports, with a floor of five on every metric.

### Cited Findings
- Link form: `https://apps.apple.com/app/apple-store/id123456789?pt=123456&ct=test1234&mt=8`; campaign name up to 30 characters; `pt` identifies the developer account and is issued only by generating a link in App Store Connect. — [Apple, Campaign links](https://developer.apple.com/help/app-store-connect-analytics/acquisition/campaign-links)
- Captured per token: impressions, product page views, downloads, usage, sales and subscriptions, by territory, device or page type. — [Apple, Campaign links](https://developer.apple.com/help/app-store-connect-analytics/acquisition/campaign-links)
- Thresholds: each metric shows only at "a minimum threshold of 5 in the date range selected"; a campaign appears after "first-time downloads from at least five individual users" and at least 24 hours; the Campaigns tab exists only once the app has data. — [Apple, Campaign links](https://developer.apple.com/help/app-store-connect-analytics/acquisition/campaign-links)
- Attribution: a first-time download within 24 hours of the link counts; the most recent link gets credit for later sales. — [Apple, Campaign links](https://developer.apple.com/help/app-store-connect-analytics/acquisition/campaign-links)
- Tokens also work in Smart App Banners and `SKStoreProductViewController`; links redirect each user to their own storefront. — [Apple, Campaign links](https://developer.apple.com/help/app-store-connect-analytics/acquisition/campaign-links)
- Export: "Campaign" column in the detailed Discovery and Engagement and Downloads reports, available since 2024-11-19; rows for very small groups "might be withheld or combined". — [Apple, App Store Discovery and Engagement](https://developer.apple.com/documentation/analytics-reports/app-store-discovery-and-engagement); [Apple, Campaign links](https://developer.apple.com/help/app-store-connect-analytics/acquisition/campaign-links)
- Referrers: Safari traffic is "Web referrer" (last URL in a redirect chain); on iOS, links opened in other browsers or apps count as "App referrer"; sources reset on a manual redownload. — [Apple, Analytics: Acquisition](https://developer.apple.com/help/app-store-connect-analytics/acquisition/acquisition)

### Inferences
- With a floor of five per metric and date range, many narrow campaigns on a small app will show nothing; fewer tokens over longer ranges are readable.
- Campaign tokens can be combined with a custom product page URL, giving both message match and attribution.

### Gaps
- No Apple statement on a maximum number of campaign tokens.

## 7. What the console does not provide, how rank trackers get it, and third-party providers

### Takeaway
App Store Connect reports search only as an aggregate source type: no search terms, no keyword positions, no named competitor data. Rank trackers build those by querying the public store per keyword and storefront and by reading Apple Ads search popularity; prices run from about $10 prepaid to five-figure contracts.

### Cited Findings
- Apple's Analytics metric, filter and report pages list source type, referrer, campaign, page, territory and device; none lists search term or keyword position. — [Apple, Filters and dimensions](https://developer.apple.com/help/app-store-connect-analytics/reference/filters-and-dimensions); [Apple, App Store Discovery and Engagement](https://developer.apple.com/documentation/analytics-reports/app-store-discovery-and-engagement)
- Peer benchmarks are aggregate percentiles: "directional insight, not an exact ranking", built with differential privacy. — [Apple, Peer group benchmarks](https://developer.apple.com/help/app-store-connect-analytics/benchmarks/peer-group-benchmarks)
- Apple's separate ads API (Apple Ads Platform API 1.0, August 2026; 1.1, December 2026; OAuth) returns search term popularity by country and genre (`searchPopularity1to100`, `searchPopularity1to5`, `rankInGenre`; weekly or monthly) and impression-share rank among advertisers. The older Campaign Management API sunsets on 2027-01-26. — [Apple, Insights endpoints](https://developer.apple.com/documentation/apple-ads-platform-api/insights-endpoints); [Apple, Apple Ads Platform API changelog](https://developer.apple.com/documentation/apple-ads-platform-api/changelog-apple-ads-platform-api)
- Apple's public iTunes Search API "is limited to approximately 20 calls per minute". — [Apple, Search API](https://performance-partners.apple.com/search-api)
- How ranks are obtained: a commercial scraper returns ordered organic results with `position` per term, country and device (up to 200); an open-source library calls "an iTunes API or web page" for search, suggestions, reviews and ratings; Appfigures shows "the live search results for a selected store, country, and device". — [SerpApi](https://serpapi.com/apple-app-store); [app-store-scraper](https://github.com/facundoolano/app-store-scraper); [Appfigures help, 2026](https://help.appfigures.com/en/article/app-store-optimization-aso-overview-aylnb9/)
- Popularity: vendors surface Apple's Search Ads popularity score; Sensor Tower is described by a competitor as using its own panel and models. — [Sonar, 2026-07-24](https://trysonar.app/blog/aso-apis-compared-2026-pricing-and-data.md); [Sonar, 2026-09-01](https://trysonar.app/blog/sensor-tower-api.md)

Providers (all third-party; prices as listed in December 2026)
- AppTweak API: Lite €166/month (20K credits), Pro €249 (50K), Power €833 (300K), Enterprise custom; 7-day trial; ASO tool from €79/month. — [AppTweak pricing](https://www.apptweak.com/en/pricing)
- Appfigures: Connect $9.99, Monitor $44.99 (100 keywords), Optimize $149.99 (500), Boost $599.99 (1,000), Amplify $1,399.99 (2,500) per month. API: 1,000 requests a day; public data by credits (keywords 10, estimates 30 per request); linked own-store data at no data cost; CLI and MCP. — [Appfigures pricing](https://appfigures.com/pricing); [Appfigures help, 2026-10-27](https://help.appfigures.com/en/article/appfigures-api-access-limits-and-add-ons-1seiibo/)
- MobileAction: Lite $15 (100 keywords), Basic $69 (500), Pro $239 (1,500) per month; API sold separately, price on request. — [MobileAction pricing](https://www.mobileaction.co/pricing/)
- ASO.dev: Console $19, Indie $39 (10,000 API credits), Pro $89 (30,000), Marketing $199 (50,000) per seat per month; developer API and MCP. — [ASO.dev pricing](https://aso.dev/pricing/)
- Sonar: keyless free tier, prepaid credits from $10; ASOMobile from about $69/month. — [Sonar, 2026-07-24](https://trysonar.app/blog/aso-apis-compared-2026-pricing-and-data.md)
- Sensor Tower: no public price; a competitor citing Vendr gives a median contract of $74,415/year plus $5,000 to $20,000/year for API. — [Sonar, 2026-09-01](https://trysonar.app/blog/sensor-tower-api.md)
- Astro (Mac app): $108/year, unlimited apps and keywords. — [Astro](https://tryastro.app/)
- AppFollow: no public prices. — [AppFollow pricing](https://appfollow.io/pricing)

### Inferences
- Keyword rank is observable from outside for any app, so the developer's console adds nothing there; the console's unique value is impressions, page views, downloads and conversion by source.
- Rank times popularity is an estimate of exposure; only Analytics "App Store search" impressions confirm it, and only in aggregate.
- Apple's ads API is now an official source of search popularity, but it needs an Apple Ads account.

### Gaps
- No vendor publishes its exact collection method; AppTweak's developer changelog (2026-11-02) reportedly rescaled credits, so per-call costs were not confirmed.
- One blog claims WWDC 2026 added keyword-level metrics to the API; Apple's documentation shows none. — [appeak.net, 2026](https://appeak.net/insights/wwdc-2026-aso-changes)
- SerpApi plan prices and Apple Ads API eligibility without ad spend were not checked.

## 8. Mac App Store versus direct distribution

### Takeaway
The Mac App Store supplies search, editorial and Analytics reach but fewer merchandising tools than iOS; direct distribution keeps more revenue and freedom and leaves all discovery to the developer.

### Cited Findings
- Mac App Store: discovery, "Potential to be featured", distribution and payment "in 175 regions", hosting, automatic updates; sandboxing required. Outside: Developer ID and notarization; hosting, payment, updates, support and marketing "Managed by developer"; In-App Purchase and Game Center "Not available". — [Apple, Distributing software on macOS](https://developer.apple.com/macos/distribution/)
- Custom product pages are "for iPhone and iPad"; product page optimization shows on iOS and iPadOS 15 or later; In-App Events "are only available on iPhone and iPad apps"; creative assets are for iOS and iPadOS 27. — [Apple, Custom product pages](https://developer.apple.com/app-store/custom-product-pages/); [Apple, Product page optimization](https://developer.apple.com/app-store/product-page-optimization/); [Apple, Nominate your app for featuring](https://developer.apple.com/help/app-store-connect/manage-featuring-nominations/nominate-your-app-for-featuring); [Apple, Manage your App Store assets](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-your-app-store-assets)
- Analytics covers macOS (impressions from macOS 10.14.1, usage from macOS 11); for macOS apps, taps from non-Safari browsers count as web referrers. — [Apple, Analytics dashboard](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-dashboard); [Apple, App Store Downloads](https://developer.apple.com/documentation/analytics-reports/app-download)
- Third-party interviews: sandbox rules keep some utilities out of the store; direct sellers ship fixes "in minutes"; "getting people to notice it is the hard part"; no sales-split figures given. — [The Sweet Bits, 2026-06-18](https://thesweetbits.com/we-asked-indie-mac-developers-about-ship-outside-the-app-store/)

### Inferences
- For a Mac app, store-side levers reduce to metadata, screenshots, previews, ratings, nominations and campaign links; a directly distributed app has no Apple exposure data at all, so discovery must be measured on the developer's own site.
- Shipping both ways is possible only if the app fits the sandbox.

### Gaps
- No 2025 or 2026 data comparing sales or discovery between the two channels was found.

## 9. Verification of the four claims

### Takeaway
Claims 3 and 4 are confirmed outright; claim 2 is confirmed with one caveat; claim 1 holds in substance but is only partly true as worded.

### Cited Findings
- Claim 1, no "sign in and allow", key made by an admin. Verdict: Partly. The API authorizes only by JWT from a key issued in the account, and Apple's route for third parties is a shared key with the Sales and Reports role; team keys need Account Holder or Admin, after the Account Holder requests API access. Not exact because any user can generate an individual key by default. — [Apple, App Store Connect API (help), undated](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api); [Apple, Analytics Reports, undated](https://developer.apple.com/documentation/analytics-reports)
- Claim 2, no rank per search term and nothing about competitors. Verdict: Confirmed, with a caveat. Search appears only as the "App Store search" source type; the sole comparison data is anonymized peer-group percentiles. — [Apple, App Store Discovery and Engagement, undated](https://developer.apple.com/documentation/analytics-reports/app-store-discovery-and-engagement); [Apple, Peer group benchmarks, undated](https://developer.apple.com/help/app-store-connect-analytics/benchmarks/peer-group-benchmarks)
- Claim 3, small numbers hidden. Verdict: Confirmed. "Thresholding: Omits values with data from fewer than 5 users or 5 unique devices"; usage reports are not generated below five users; noise is added (99.7% of values within +/- 6). Dashboard dimensions unlock at five first-time downloads. — [Apple, Protecting user privacy in report data, undated](https://developer.apple.com/documentation/analytics-reports/privacy); [Apple, Filters and dimensions, undated](https://developer.apple.com/help/app-store-connect-analytics/reference/filters-and-dimensions)
- Claim 4, campaign tag on a link is reported back. Verdict: Confirmed. `ct` and `pt` parameters; shown in Analytics and in the detailed reports' Campaign column (since 2024-11-19), subject to the floor of five. — [Apple, Campaign links, undated; clarified per release notes 2026-08-19](https://developer.apple.com/help/app-store-connect-analytics/acquisition/campaign-links)

### Inferences
- For the single-developer test phase, the developer is the Account Holder and can create the needed team key in minutes; onboarding is a key hand-off (Issuer ID, Key ID, .p8), not a login.
- Sparse breakdowns are structural for a small app: aggregate first, split by territory or source only where counts clear five.

### Gaps
- Claim 2 rests on the absence of such fields across Apple's documentation; Apple makes no explicit statement that keyword ranks are withheld.
