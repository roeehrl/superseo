# Generative engine optimization (GEO): how software products get named and cited in AI answers, and how to measure it (state as of 2026-12-25)

Reading guide for the report writer:

- **[Engine doc]** = stated by the engine or platform itself. **[Academic]** = paper (mostly arXiv preprints; peer-review status noted where known). **[Third-party]** = vendor, agency or trade-press study; almost all of these come from companies that sell GEO tools or services. **[Secondary]** = I saw the figure only in a write-up or search summary and did not open the primary source.
- **[>1 yr]** = source dated before 2025-12-25, so possibly outdated.
- All pages were retrieved on 2026-12-25. Where a page shows no date, it says "undated".
- Legal questions were out of scope and were not researched.

---

## 1. For each engine: which index or crawler feeds it, the user agents, robots.txt control, and live retrieval versus training data

### Takeaway
Every major engine now splits its bots into three roles: a training crawler, a search-index crawler, and a user-triggered fetcher. Blocking the training bot does not remove a site from answers, but blocking the search bot does, and the user-triggered fetchers of OpenAI, Perplexity and Meta are documented as not bound by robots.txt. Google's AI Overviews and AI Mode ride on the normal Google index, Copilot rides on Bing, ChatGPT runs its own retrieval that overlaps little with Google or Bing, and xAI publishes no crawler documentation at all.

### Cited Findings

**Summary table (engine-documented unless marked)**

| Engine | Search/index bot (controls appearing in answers) | Training bot | User-triggered fetcher | Index behind answers |
|---|---|---|---|---|
| ChatGPT / ChatGPT Search | `OAI-SearchBot` | `GPTBot` | `ChatGPT-User` (robots.txt "may not apply") | Own retrieval plus unnamed "search providers" |
| Google AI Overviews / AI Mode | Googlebot (normal Search index) | `Google-Extended` token does not apply to Search | n/a | Google Search index |
| Gemini app | Existing Google crawlers; `Google-Extended` token governs grounding and training | `Google-Extended` (token only, no own UA) | n/a | Google (grounding) |
| Perplexity | `PerplexityBot` | None declared (says it does not crawl for foundation models) | `Perplexity-User` ("generally ignores robots.txt") | Own index; Bing dependence claimed by third parties, unconfirmed |
| Claude | `Claude-SearchBot` | `ClaudeBot` | `Claude-User` (honors robots.txt) | Not named by Anthropic; Brave claimed by third parties |
| Microsoft Copilot | Bingbot | Separate AI-training preference from Feb 2027 | n/a | Bing index |
| Meta AI | `Meta-WebIndexer` | `Meta-ExternalAgent` | `Meta-ExternalFetcher` ("may bypass robots.txt") | Unnamed "select web search engines" plus own indexing (third-party reading) |
| Grok | None documented | None documented | None documented | Live web search tool plus X search |

**ChatGPT and ChatGPT Search**

- [Engine doc, undated] `OAI-SearchBot` "is used to surface websites in search results in ChatGPT's search features". Sites that opt out will not be shown in ChatGPT search answers, though they can still appear as navigational links. Distinctive UA part: `compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot`. IP list: `https://openai.com/searchbot.json`. — [OpenAI crawler docs](https://developers.openai.com/api/docs/bots)
- [Engine doc, undated] `GPTBot` crawls content that may be used to train foundation models; it is controlled by its own robots.txt token, independent of `OAI-SearchBot`. UA: `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.4; +https://openai.com/gptbot`. IP list: `https://openai.com/gptbot.json`. — [OpenAI crawler docs](https://developers.openai.com/api/docs/bots)
- [Engine doc, undated] `ChatGPT-User` handles user-initiated actions in ChatGPT and Custom GPTs. Because users initiate these, "robots.txt rules may not apply". It "is not used for crawling the web in an automatic fashion" and "is not used to determine whether content may appear in Search". UA: `...compatible; ChatGPT-User/1.0; +https://openai.com/bot`. IP list: `https://openai.com/chatgpt-user.json`. — [OpenAI crawler docs](https://developers.openai.com/api/docs/bots)
- [Engine doc, undated] `OAI-AdsBot` "only visits pages submitted as ads" on ChatGPT to check landing-page safety and relevance; its data is not used for training. — [OpenAI crawler docs](https://developers.openai.com/api/docs/bots)
- [Engine doc, undated] If a site allows both `OAI-SearchBot` and `GPTBot`, OpenAI "may use the results of one crawl for both purposes". Search-related robots.txt changes take about 24 hours to take effect. — [OpenAI crawler docs](https://developers.openai.com/api/docs/bots)
- [Engine doc, page showed "Updated: 2 days ago"] ChatGPT searches on its own "when your question would benefit from current information". When it uses search partners it "typically rewrites your query into one or more targeted queries that it sends those providers". It "sometimes partners with other search providers"; the page links the Microsoft and Shopify privacy policies but does not name Bing. Memory, location, custom instructions and the conversation can influence the rewritten query. — [OpenAI Help: ChatGPT search](https://help.openai.com/en/articles/9237897-chatgpt-search)
- [Academic, Oct 10, 2026] In 158,099 answers and 468,037 citations collected over two 90-day windows, every page ChatGPT cited had been retrieved by its own search, and ChatGPT's retrieved results "rarely coincide with Google's or Bing's". — [Chen & Koudas, arXiv 2610.15033](https://arxiv.org/abs/2610.15033)
- [Academic, Oct 11, 2026, v2 Dec 12, 2026, accepted at WSDM 2027] Across four ChatGPT Web settings (GPT-5.2 to GPT-5.5, Instant and Thinking), Instant modes are mostly single-round retrieval while GPT-5.4 Thinking often runs several rounds. Google Search and the OpenAI Responses API used together as proxies recover only about one quarter of the URLs ChatGPT Web cites. — [Jiang et al., arXiv 2610.15382](https://arxiv.org/abs/2610.15382)
- [Academic, via July 2026 survey] Schulte et al. (2026) found that 57.8% of repeated ChatGPT runs did not activate web search at all, so those answers came from model memory. — [Martinez survey, arXiv 2607.14035 (HTML)](https://arxiv.org/html/2607.14035v1)
- [Third-party, Aug 2025, >1 yr] Ahrefs found only 12% of URLs cited by ChatGPT, Gemini and Copilot rank in Google's top 10 for the same prompt (15,000 prompts). — [Ahrefs](https://ahrefs.com/blog/ai-search-overlap/)
- [Secondary, unverified] Third-party "which index does each assistant read" guides disagree on ChatGPT: some say Bing, some say OpenAI's own index, some say a mix. One cites a 1,200-answer test in which 1.5% of cited URLs were in Bing's top 20. — [SurfacedBy](https://surfacedby.com/blog/ai-assistant-search-indexes); [Connective Web Design](https://connectivewebdesign.com/blog/ai-search-platforms-compared)

**Google AI Overviews and AI Mode**

- [Engine doc, undated] AI features use retrieval-augmented generation that relies on "our core Search ranking systems to retrieve relevant, up-to-date web pages from our Search index". The model issues "a set of concurrent, related queries" (query fan-out). — [Google Search Central: AI features](https://developers.google.com/search/docs/appearance/ai-features)
- [Engine doc, undated] To be eligible a page must be "indexed and eligible to be shown in Google Search with a snippet". There are no extra technical requirements. — [Google Search Central: AI features](https://developers.google.com/search/docs/appearance/ai-features)
- [Engine doc, undated] A "Search generative AI control" in Search Console "manages whether content from your site is used for grounding or displayed (including links)" in AI Overviews and AI Mode. It "doesn't affect generative AI model training" and "isn't used as a ranking or inclusion signal for other parts of Google Search". — [Google: generative AI controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls)
- [Engine doc, undated] `nosnippet` and `max-snippet` "give you the option to prevent your content from being used as a direct input for AI Overviews and AI Mode"; `noindex` removes a page from Search results "including Search generative AI features". — [Google: generative AI controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls)
- [Third-party, March 2026] Ahrefs (863K SERPs, about 4M AI Overview URLs): 37.1% of AI Overview citations come from the organic top 10, 26.2% from positions 11–100, and 36.7% from outside the top 100. The figure a year earlier was 76%. — [Ahrefs](https://ahrefs.com/blog/ai-overview-citations-top-10/)
- [Academic, via July 2026 survey] Kirsten et al. (2026): page overlap across two months was 18% for AI Overviews versus 45% for organic Google. Xu et al. (2026): AI Overviews activated for 13.7% of queries overall but 64.7% of question-phrased queries. Grossman et al. (2026): URL-level Jaccard among organic Google, AI Overviews and Gemini was 0.11–0.18. — [Martinez survey, arXiv 2607.14035 (HTML)](https://arxiv.org/html/2607.14035v1)

**Gemini (the app)**

- [Engine doc, undated] `Google-Extended` "doesn't have a separate HTTP request user agent string. Crawling is done with existing Google user agent strings; the robots.txt user-agent token is used in a control capacity." — [Google common crawlers](https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers)
- [Engine doc, undated] `Google-Extended` "limits how your content is used to train and ground certain commercially available generative AI products and services"; it "is not used as a ranking signal in Search and doesn't affect a site's inclusion in Search". — [Google: generative AI controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls)
- [Engine doc, Oct 2026; read via search summary, page not opened] Google's blog on a shared training control says sites that allow `Google-Extended` are eligible to appear in responses and receive clicks via grounding in Gemini Apps, and that grounding is independent of training. — [Google Search Central blog, Oct 2026](https://developers.google.com/search/blog/2026/10/ai-training-control?hl=en); [How Google-Extended works](https://developers.google.com/crawling/docs/google-extended)
- [Engine doc, undated] Google "intends to support the shared machine-readable training preference signal (with `user-agent: __usage_ai-training`) in early 2027". — [Google common crawlers](https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers)
- [Engine doc, undated] Other Google AI-related crawlers: `GoogleOther` (generic, non-Search product teams) and `Google-CloudVertexBot` (crawls requested by site owners building Vertex AI Agents; no effect on Search). — [Google common crawlers](https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers)

**Perplexity**

- [Engine doc, undated] `PerplexityBot` "is designed to surface and link websites in search results on Perplexity. It is not used to crawl content for AI foundation models." UA: `Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)`. IP list: `https://www.perplexity.ai/perplexitybot.json`. — [Perplexity crawler docs](https://docs.perplexity.ai/guides/bots)
- [Engine doc, undated] `Perplexity-User` "supports user actions within Perplexity"; "since a user requested the fetch, this fetcher generally ignores robots.txt rules". It is not used for crawling or training. UA: `Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)`. IP list: `https://www.perplexity.ai/perplexity-user.json`. — [Perplexity crawler docs](https://docs.perplexity.ai/guides/bots)
- [Secondary, unverified] Vendor guides conflict on whether Perplexity relies mainly on its own index or on Bing; none cite Perplexity documentation. — [Fokal](https://www.fokal.com/ai-seo/how-perplexity-chooses-sources/); [Lumen GEO](https://lumengeo.co/blog/perplexity-seo)

**Claude**

- [Engine doc, Nov 4, 2026] Three bots: `ClaudeBot` (collects content that could contribute to training), `Claude-User` (fetches pages when a Claude user asks a question that needs it), `Claude-SearchBot` (crawls to improve search result quality). Blocking `Claude-SearchBot` "prevents indexing your content for search, which may reduce visibility and accuracy in user search results". — [Anthropic Help Center](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler)
- [Engine doc, Nov 4, 2026] All three honor robots.txt, and Anthropic supports the non-standard `Crawl-delay` extension. IP blocking is discouraged because it stops the bots reading robots.txt. Crawler IPs are listed at `claude.com/crawling/bots.json`. Since Oct 30, 2026 Anthropic also recognizes a machine-readable "no AI training" preference signal; rules naming `ClaudeBot` take priority. — [Anthropic Help Center](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler)
- [Engine doc, read via search summary] Claude decides when to search based on the prompt; the search loop can repeat several times in one request; citations are always enabled for web search and include URL, title and up to 150 characters of cited text. — [Claude web search tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool)
- [Secondary, unverified] Third-party guides say Claude's web search uses Brave's index; they disagree on whether Anthropic has confirmed it. Anthropic's own pages that I searched do not name a search provider. — [Dev.to "3-index playbook"](https://dev.to/cygaco/the-3-index-ai-search-playbook-google-gsc-regexes-bing-indexnow-and-brave-search-for-claude-9bg); [SurfacedBy](https://surfacedby.com/blog/ai-assistant-search-indexes)

**Microsoft Copilot**

- [Engine doc, Dec 9, 2026] Microsoft describes grounding as connecting "AI-generated responses to reliable, verifiable sources". AI systems may split one request into several related queries that "are not necessarily the words the shopper used". Allowing grounding makes content eligible but "doesn't guarantee inclusion, citations, or traffic". — [Microsoft Advertising blog (Krishna Madhavan, Bing)](https://about.ads.microsoft.com/en/blog/post/december-2026/geo-in-2026-whats-changed-what-still-works)
- [Engine doc, Dec 9, 2026] Bingbot must be able to reach key pages; common blockers are robots.txt rules, CDN/firewall settings and wrong `noindex` tags. IndexNow notifies Bing of added, updated or deleted pages but "doesn't guarantee an immediate recrawl or updated AI response". — [Microsoft Advertising blog](https://about.ads.microsoft.com/en/blog/post/december-2026/geo-in-2026-whats-changed-what-still-works)
- [Engine doc, Dec 9, 2026] Microsoft announced separate preferences for AI training and grounding on Oct 30, 2026 and will begin honoring them when crawling on Feb 1, 2027. Restricting grounding has a cost: `DisallowExtended` "reduces AI visibility for content significantly". — [Microsoft Advertising blog](https://about.ads.microsoft.com/en/blog/post/december-2026/geo-in-2026-whats-changed-what-still-works); [Bing: New AI Preferences help page](https://www.bing.com/webmasters/help/new-ai-preferences-2t1cc16d)
- [Engine doc, Feb 2026] Bing's AI Performance report covers citations "across Microsoft Copilot, AI-generated summaries in Bing, and select partner integrations", which confirms these surfaces share Bing's grounding layer. — [Bing Webmaster blog](https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview)
- [Secondary] SEO guides quote the Bing Webmaster Guidelines as saying "Bing and Copilot search experiences rely on the same core crawling, indexing, and ranking foundation as traditional search". I could not open the guidelines page itself (it returned only a title). — [Cognizo](https://www.cognizo.ai/blog/how-to-earn-copilot-citations)

**Meta AI**

- [Engine doc, undated] `Meta-WebIndexer` (UA `meta-webindexer/1.1`) crawls to "improve AI search result quality for users"; "allowing Meta-WebIndexer in your robots.txt file helps us cite and link to your content in Meta's AI products". — [Meta web crawlers docs](https://developers.facebook.com/docs/sharing/webmasters/web-crawlers)
- [Engine doc, undated] `Meta-ExternalAgent` (UA `meta-externalagent/1.1`) crawls for "training foundation AI models or improving products by indexing content directly". `Meta-ExternalFetcher` (UA `meta-externalfetcher/1.1`) "fetches individual links at a user's request" and "may bypass robots.txt rules". Crawlers may cache robots.txt for up to 24 hours. — [Meta web crawlers docs](https://developers.facebook.com/docs/sharing/webmasters/web-crawlers)
- [Secondary, unverified] Meta said in April 2024 that Meta AI shows real-time results from Google and Bing [>1 yr]; it now refers only to "select web search engines", and reports that it is building its own index are unconfirmed. — [PPC Land](https://ppc.land/meta-webindexer/); [Searchable](https://www.searchable.com/blog/meta-ai-crawlers)

**Grok**

- [Engine doc, undated] xAI documents two server-side tools: Web Search, which lets Grok "search the web in real-time and browse web pages", and X Search over posts, users and threads. Citations are returned as a full source list and as inline links. — [xAI docs: search tools](https://docs.x.ai/docs/guides/tools/search-tools); [xAI docs: citations](https://docs.x.ai/developers/tools/citations)
- [Third-party, 2026] xAI publishes no crawler page, user-agent token, IP ranges or robots.txt policy for Grok's web fetches. Tokens circulated by third-party guides (`xAI-Grok`, `xAI-SearchBot`) are not confirmed by xAI. — [StackFox](https://stackfox.co/research/grok-user-agent); [CloudsPress](https://www.cloudspress.com/how-grok-bot-crawls-and-captures-websites-what-xai-documents/)

**Live retrieval versus training data, across engines**

- [Academic, via July 2026 survey] Sharma (2026): ChatGPT recognized 99.4% of 112 startups when they were named, but surfaced them in only 3.32% of organic discovery queries; for Perplexity the figures were 94.3% and 8.29%. — [Martinez survey, arXiv 2607.14035 (HTML)](https://arxiv.org/html/2607.14035v1)
- [Academic, Oct 10, 2026] ChatGPT "writes brands it knows into its searches", names brands even without a supporting page, and in controlled experiments brand names reordered its ranking of products with identical facts. — [Chen & Koudas, arXiv 2610.15033](https://arxiv.org/abs/2610.15033)
- [Third-party, Aug 2026] In one vendor test the ChatGPT API with search off returned sources for 26% of prompts versus 84% in the consumer interface, and 87% of the API's citations pointed to a homepage. — [Promptwatch](https://promptwatch.com/blog/ui-vs-api-for-ai-search-visibility)

### Inferences
- The practical robots.txt rule for a small studio that wants visibility: allow `OAI-SearchBot`, `PerplexityBot`, `Claude-SearchBot`, `Meta-WebIndexer`, Googlebot and Bingbot. Blocking `GPTBot`, `ClaudeBot`, `Meta-ExternalAgent` or `Google-Extended` is a separate training decision, with one catch: disallowing `Google-Extended` also removes eligibility for Gemini-app grounding, and Microsoft warns its grounding restriction cuts Copilot visibility.
- Because ChatGPT, Claude and other assistants answer a large share of prompts from memory without searching, a new product has two separate problems: getting into retrieval (search index plus query match) and getting into model memory (which only changes with new training runs). The 99.4% recognition versus 3.3% discovery gap suggests that being "known" is not the bottleneck; being selected for unbranded category prompts is.
- Bing indexing probably matters beyond Copilot: Bing's grounding layer serves "select partner integrations", and OpenAI's help page links Microsoft's privacy statement where it describes search providers. But academic evidence says ChatGPT's retrieval overlaps little with Bing or Google rankings, so ranking in either is not a reliable proxy.
- Firewalls and CDN bot rules can block AI search bots even when robots.txt allows them; Microsoft names this explicitly for Bingbot.

### Gaps
- Anthropic's search provider: I found no Anthropic page naming it. The Brave claim rests on third-party blogs.
- Exact composition of ChatGPT's retrieval (own index versus Bing versus other providers): not disclosed by OpenAI; academic work shows only that it differs from Google and Bing.
- Perplexity's index sources: no official statement beyond "gather and index information from the internet".
- Grok: no crawler documentation exists, so robots.txt control cannot be described.
- Meta AI: current search partners are not named.
- I could not open the Bing Webmaster Guidelines page to verify the "same core crawling, indexing, and ranking foundation" wording.
- Gemini-specific user-triggered fetchers (if any) were not covered on the Google pages I read.

---

## 2. Which kinds of sources get cited most (Reddit, Wikipedia, YouTube, review sites, listicles, documentation, GitHub), with study numbers and dates

### Takeaway
Across 2026 datasets, YouTube and Reddit lead on Google's AI surfaces while ChatGPT's mix is flatter and has swung sharply (Reddit in particular rose and collapsed more than once), so no "top domain" figure is stable for more than a few months. For software recommendations specifically, small studies find that vendor-owned comparison content and niche blogs supply most ChatGPT citations, and that G2-type review sites supply very few.

### Cited Findings

**Cross-engine domain leaderboards (all third-party, all from GEO tool vendors)**

- [Third-party, Dec 23, 2026] LLM Pulse, 11.4M unbranded answers, Jan 1–Dec 22, 2026, eight countries; metric is the share of answers citing a domain at least once. Overall: youtube.com 11.5%, reddit.com 5.9%, facebook.com 4.2%, instagram.com 3.6%, linkedin.com 2.2%, tiktok.com 1.5%, google.com 1.4%, wikipedia.org 1.1%, nih.gov 1.0%. — [LLM Pulse](https://llmpulse.ai/blog/domains-ai-cited-most-2026/)
- [Third-party, Dec 23, 2026] Same study per engine: Google AI Overviews youtube.com 34.8%, facebook.com 14.9%. Google AI Mode youtube.com 19.9%, reddit.com 7.7%. Perplexity reddit.com 4.4%, youtube.com 3.1%. Gemini reddit.com 2.2%, youtube.com 1.6%. ChatGPT reddit.com 4.1%, nih.gov 2.0%, google.com 1.5%, with YouTube 27th at 0.3%. In the week to Oct 29, 2026 Reddit fell outside ChatGPT's top 10. — [LLM Pulse](https://llmpulse.ai/blog/domains-ai-cited-most-2026/)
- [Third-party, updated Nov 3, 2026] Ahrefs Brand Radar, 3M+ US queries, Google AI Overviews only; "mention share" among the top 50 sources: youtube.com 24.5%, reddit.com 18.1%, facebook.com 12.4%, google.com 8.6%, instagram.com 5.4%, quora.com 4.4%, en.wikipedia.org 4.4%, tiktok.com 3.0%, amazon.com 2.5%, linkedin.com 0.6% (#16), medium.com 0.3% (#31). GitHub and G2 are not in the top 50. — [Ahrefs](https://ahrefs.com/blog/most-cited-domains-ai-overviews/)
- [Secondary, Nov 2026; primary page would not load] Peec AI: YouTube was the most-cited source in Google AI Mode (20.0% of answers) and AI Overviews (38.0%); Reddit was #2 overall at 8.6% of AI answers; ChatGPT cited Reddit in 28.8% of answers in May 2026 and 0.3% in November 2026; ChatGPT's #1 source in November was NIH at 3.7%. — [Peec AI](https://peec.ai/blog/top-domains-cited-by-ai-search-analysis-based-on-30m-sources)
- [Third-party, March 10, 2026; chart title and secondary coverage only] Semrush, 325,000 prompts from Jan–Feb 2026 on ChatGPT Search, Google AI Mode and Perplexity: Reddit was the top cited domain across all three, and LinkedIn ranked second among all cited domains. — [eMarketer chart citing Semrush](https://www.emarketer.com/chart/c/368764/reddit-top-cited-domain-across-chatgpt-search-google-ai-mode-perplexity-368764); [PPC Land](https://ppc.land/linkedin-ranks-2-in-ai-citations-what-89k-urls-reveal-about-b2b-visibility/)
- [Secondary, unverified shares] A write-up of that Semrush study gives Reddit 11.29%, LinkedIn 11.03%, Wikipedia 9.53%. — [CiteAura](https://citeaura.com/blog/top-domains-cited-by-llms)
- [Third-party, June 11, 2025, >1 yr] Ahrefs Brand Radar (76.7M AI Overviews, 957k ChatGPT prompts, 953.5k Perplexity prompts): Wikipedia was the top domain in all three (ChatGPT 16.3%, Perplexity 12.5%, AI Overviews 8.4%); YouTube 16.1% on Perplexity and 9.5% on AI Overviews; Reddit 7.4% and Quora 3.6% on AI Overviews; ChatGPT leaned on news outlets. — [Ahrefs](https://ahrefs.com/blog/top-10-most-cited-domains-ai-assistants)
- [Secondary, 2025, >1 yr] Semrush June 2025 (150,000+ citations): Reddit in 40.1% of answers, Wikipedia 26.3%. Semrush also tracked ChatGPT citing Reddit in close to 60% of answers in early August 2025 and about 10% by mid-September 2025. — [Breef summary](https://www.breef.com/breefingroom/articles/where-ai-search-gets-answers-reddit-youtube-linkedin); [AuthorityTech summary](https://authoritytech.io/blog/reddit-dominating-ai-search-results-brand-strategy-2026)

**Source types and overlap**

- [Academic, WSDM 2027] In ChatGPT Web, "video and forum sites were consistently cited less often" than other candidates, across all four model settings studied. — [Jiang et al., arXiv 2610.15382](https://arxiv.org/abs/2610.15382)
- [Third-party, July 24, 2026] Seer Interactive (7,683 dated pages, 47,097 citations, March–June 2026, four brands): marketplaces and comparison content are about half of Gemini's citations; blogs and guides are 46% of ChatGPT's; Perplexity cites more older reference material. About 98% of cited content was third-party rather than the brand's own. — [Seer Interactive](https://www.seerinteractive.com/insights/study-content-recencys-impact-on-ai-visibility-in-2026)
- [Academic, via July 2026 survey] Engines disagree with each other: Bing Chat and Perplexity shared 26% of cited domains (Li & Sinnamon 2024, >1 yr); URL-level Jaccard among organic Google, AI Overviews and Gemini was 0.11–0.18 (Grossman et al. 2026). — [Martinez survey, arXiv 2607.14035 (HTML)](https://arxiv.org/html/2607.14035v1)
- [Secondary] Peec AI estimated self-promotional listicles at about 11% of citations across 232,000 citations; it found ChatGPT's self-promotional listicle rate stable at 3–5%. — [WikiAP roundup of four 2026 studies](https://wikiap.org/en/articles/self-promotional-listicle-ai-citation-effect)

**Software and SaaS recommendations specifically**

- [Third-party, June 18, 2026] DerivateX, 40 B2B SaaS categories, one buyer-intent prompt each in ChatGPT with web search; 233 recommendations, 188 with a third-party citation. Citation share by source type: vendor-owned content 51.1%, independent and niche sites 22.9%, recognized media 14.9%, community (Reddit, LinkedIn) 9.6%, review aggregators 1.1%. G2 and Capterra received zero citations. Niche sites (43 citations) beat all recognized media combined (28). — [DerivateX](https://derivatex.agency/report/chatgpt-software-recommendation-sources/)
- [Third-party, June 18, 2026] Same study: most vendor citations are comparison posts that rank the vendor favorably, and single pages supplied four brand recommendations each in three categories ("one page can decide a category"). — [DerivateX](https://derivatex.agency/report/chatgpt-software-recommendation-sources/)
- [Secondary, Aug 2026] A separate small analysis found 65.9% of 367 ChatGPT software citations pointed at a vendor's own website and the five established review aggregators took 4.1% between them. — [Nathan Mzumara](https://nathanmzumara.com/insights/who-chatgpt-actually-cites)
- [Third-party, Q3 2026; methodology page seen in search results only] A "SaaS Citation Index" tracks which pages ChatGPT, Google AI Mode and AI Overviews cite for software-buying questions across 80 categories: 2,359,854 citations across 58,678 domains. — [Foundation SaaS Citation Index](https://foundationinc.co/saas-citation-index/methodology/)

### Inferences
- Platform-hosted content (YouTube, Reddit, LinkedIn, Facebook) is the most-cited class on Google's AI surfaces. For a studio with no budget, a demo video and genuine Reddit/LinkedIn presence are plausible low-cost routes into those citation pools, though the correlation studies do not prove this.
- ChatGPT's source mix is the least stable: Reddit's share moved from near 60% to about 10% in six weeks in 2025 and from 28.8% to 0.3% within 2026. Any plan that depends on one domain being favored by ChatGPT is fragile.
- For software category prompts, the page that gets cited is often a vendor's or a niche blog's comparison or list page, not an authority site. This is the "long tail supplies the evidence" pattern, and it is the same content class Google has started to treat as spam when it is self-serving (see section 6).
- Leaderboard numbers are not comparable across studies: some report share of answers, some share of citations, some share within a top-50 list.

### Gaps
- GitHub and documentation sites: I found no study reporting their citation share in general answers. Ahrefs' AI Overviews top 50 excludes GitHub. A claim that GitHub is the first recommendation in 91% of CI/CD answers was attributed to a "GetIntel AI Software Index 2026" in a search summary, but I could not locate that source, so it is not reported as a finding.
- Copilot, Claude, Grok and Meta AI citation mixes: none of the leaderboards I opened covered them.
- Wikipedia's 2026 share in ChatGPT is inconsistent across datasets (1.1% overall in LLM Pulse; "top three" in others); an aggregator figure of 47.9% of ChatGPT's top-10 share is unverified.
- Review-site influence (G2, Capterra, Product Hunt, AlternativeTo) on Gemini, Perplexity or Copilot software answers: not found.
- The Semrush March 2026 full domain table was not retrieved.

---

## 3. Tactics with evidence: answer-first structure, statistics and quotations, freshness, brand mentions versus links, "best X" lists, comparison pages, entity consistency, schema; the academic GEO work and 2025–2026 replications

### Takeaway
The strongest evidence says the main lever is retrieval: a page must match the engine's own rewritten sub-queries, and its own domain being retrieved raises brand-mention rates from about 3% to about 50%. On-page tweaks (schema, formatting, FAQ blocks) show little or no effect once site-level differences are controlled, the famous "up to 40%" gains from adding quotations and statistics hold only for content already in the model's context, and off-site brand mentions correlate with visibility far more than backlinks but have not been shown to cause it.

### Cited Findings

**The original academic GEO paper [>1 yr]**

- [Academic, Nov 2023, KDD 2024, >1 yr] Aggarwal et al. introduced GEO and GEO-bench (10,000 queries; results on the 1K test split) and reported that GEO "can boost visibility by up to 40%". — [arXiv 2311.09735](https://arxiv.org/abs/2311.09735)
- [Academic, >1 yr] Per-method change in Position-Adjusted Word Count versus baseline (computed from the paper's Table 1): Quotation Addition +40.9%, Statistics Addition +30.6%, Fluency Optimization +28.0%, Cite Sources +27.5%, Technical Terms +17.6%, Easy-to-Understand +14.0%, Authoritative +10.4%, Unique Words +6.2%, Keyword Stuffing −8.3%. — [arXiv 2311.09735 v3 (HTML)](https://arxiv.org/html/2311.09735v3)
- [Academic, >1 yr] On Perplexity.ai: Quotation Addition about +21–22% and Statistics Addition about +9% on the same metric, with +30% and +37% on subjective impression. Cite Sources raised visibility by 115.1% for sites ranked fifth, while the top-ranked site's visibility fell 30.3%. — [arXiv 2311.09735 v3 (HTML)](https://arxiv.org/html/2311.09735v3)

**2025–2026 academic re-examinations**

- [Academic, July 15, 2026] A critical survey of 45 studies (Nov 2023–July 2026) concludes the foundational paper's gains are "conditional on a source already being present in a fixed context" and establish neither organic discoverability nor durable traffic. It finds "topical relevance and context position are the most reproducible levers", that generic heuristics transfer poorly, that competition erodes individual gains, and that citation-oriented rewrites can impair retrieval. No reviewed technique shows a stable, cross-platform effect on organic discoverability. — [Martinez, arXiv 2607.14035](https://arxiv.org/abs/2607.14035)
- [Academic, July 15, 2026] The same survey lists keyword stuffing as null or negative across multiple benchmarks; says extractable information (figures, definitions, quotations, references) "has held up as helpful" with effects depending on domain and initial rank; notes that Vishwakarma et al. (2026) found formatting changes alone have weak effects but found effects for explicit prices and recent dates; and says recency helps time-sensitive queries but not necessarily stable definitions. — [Martinez survey (HTML)](https://arxiv.org/html/2607.14035v1)
- [Academic, Oct 10, 2026] Chen & Koudas: the set of pages retrieved for ChatGPT's rewritten sub-queries explains about 32% of the variation in citations, versus 2.8% for page properties. Within a website, pages whose titles and paragraphs match the questions people ask are cited more. FAQ blocks, structured data, summary boxes and page speed "appear effective only across websites, not between pages of the same site". Findings were replicated in a market of small B2B vendors. — [arXiv 2610.15033](https://arxiv.org/abs/2610.15033)
- [Academic, Oct 2026, WSDM 2027] In ChatGPT Web, candidates that were retrieved more often across runs, ranked higher, or overlapped more with the query were more likely to be cited in all four model settings. The authors say GEO work should separate retrieval visibility from citation visibility and re-evaluate when the deployed model changes. — [Jiang et al., arXiv 2610.15382](https://arxiv.org/abs/2610.15382)
- [Academic, Sep 19, 2026; single-author preprint using one vendor's data] Fitted stage model on 34,960 unbranded prompt-engine observations (75 projects, June–Sep 2026). Brand-mention rate with no own-domain exposure and no branded fan-out: 2.8% (GPT), 3.8% (Gemini). With the brand's own domain cited in retrieval: 49.0% and 58.4%. With own-domain exposure plus a branded fan-out query: 91.4% and 100%. — [Tannenbaum, arXiv 2609.23162](https://arxiv.org/abs/2609.23162)
- [Academic, Sep 19, 2026] Same paper, persistence: prior non-mention with no current exposure gives a next-run mention rate of 1.6% (GPT) and 1.9% (Gemini); prior mention with current exposure gives 80.5% and 83.7%. The model is "predictive and observational, not a causal description". — [Tannenbaum, arXiv 2609.23162](https://arxiv.org/abs/2609.23162)
- [Academic, search-result snippets only] Related 2026 work: a competitor-aware GEO paper (EMNLP 2026) argues that optimizing a document in isolation fails when other documents also use GEO strategies; SAGEO Arena finds body-text optimization alone "largely insufficient" across the full pipeline. — [EMNLP 2026 paper](https://aclanthology.org/2026.emnlp-main.516.pdf); [SAGEO Arena, arXiv 2602.12187](https://www.arxiv.org/pdf/2602.12187)

**Brand mentions versus links (third-party, correlational)**

- [Third-party, Nov 3, 2026] Ahrefs, 10,000 US brands, 260M non-branded prompts (AI Overviews, AI Mode, ChatGPT). Spearman correlation with AI brand mentions: Reddit mentions 0.75, domain mentions 0.70, webpage mentions 0.70, news mentions 0.67, YouTube mentions 0.64, TikTok mentions 0.60. — [Ahrefs](https://ahrefs.com/blog/mention-types-ai-visibility/)
- [Third-party, Nov 3, 2026] Same study: 10x more webpage mentions goes with about 3.7x more AI mentions (AI Overviews 3.5x, AI Mode 3.0x, ChatGPT 2.2x); Reddit 5.5x. Within brand-search-volume bands the webpage-mention correlation drops to 0.34–0.54 (0.54 for brands under 500 monthly searches). Authors: "We can't say mentions cause AI visibility." — [Ahrefs](https://ahrefs.com/blog/mention-types-ai-visibility/)
- [Secondary, 2025 data, likely >1 yr] Ahrefs' earlier 75,000-brand study: branded web mentions correlated 0.664 with AI Overview visibility versus 0.218 for backlinks. — [Blckalpaca summary](https://blckalpaca.at/en/knowledge-base/seo-geo/geo-generative-engine-optimization/brand-mentions-vs-backlinks-the-ahrefs-75k-brand-study); primary at [Ahrefs](https://ahrefs.com/blog/ai-brand-visibility-correlations) (not opened)
- [Engine doc, undated] Google: "seeking inauthentic 'mentions' across the web isn't as helpful as it might seem." — [Google Search Central: AI features](https://developers.google.com/search/docs/appearance/ai-features)

**Freshness**

- [Third-party, July 24, 2026] Seer Interactive: 75% of pages cited by ChatGPT, Gemini and Perplexity had been updated within the past year (88% within two years). On 4,124 pages with both dates, 72% were fresh by last update but only 42% had been published in the past year. By engine (updated within a year): Gemini 78%, ChatGPT 73%, Perplexity 65%. By content type: marketplaces 78%, comparison and reviews 77%, reference 74%, brand pages 72%, blogs and guides 67%, news 45%. Correlational; four brands. — [Seer Interactive](https://www.seerinteractive.com/insights/study-content-recencys-impact-on-ai-visibility-in-2026)
- [Secondary, July 2025, >1 yr] Ahrefs (about 17M citations): AI-cited content averaged 1,064 days old versus 1,432 for the organic top 10, about 25.7% fresher. — [roundup](https://www.geosoftwarerankings.com/blog/content-freshness-and-ai-citations-25-sourced-statistics-on-how/)
- [Secondary, Sept 2026] An Otterly date-only update test reported citations +31.5% versus −10.6% for controls; its author called it directional, not conclusive. — [AiRankLab summary](https://www.airanklab.com/blog/content-freshness-ai-citations)

**Schema / structured data**

- [Third-party, May 11, 2026] Ahrefs difference-in-differences test: 1,885 pages that added JSON-LD versus about 4,000 matched controls, 30 days before and after. Effect on citations: Google AI Overviews −4.6% (statistically significant but confounded by a pre-existing decline), AI Mode +2.4% and ChatGPT +2.2% (both indistinguishable from zero). All pages were already heavily cited, and schema types were pooled. — [Ahrefs](https://ahrefs.com/blog/schema-ai-citations)
- [Engine doc, undated] Google: "Structured data isn't required for generative AI search, and there's no special schema.org markup you need to add." — [Google Search Central: AI features](https://developers.google.com/search/docs/appearance/ai-features)
- [Secondary, conflicting] A searchVIU-style test found zero of five AI systems extracted values placed only in hidden markup during live retrieval; a Feb 2026 test by Mark Williams-Cook found ChatGPT and Perplexity did extract an address from invalid JSON-LD. An AirOps figure (April 2026) had 38.5% of pages with JSON-LD cited in ChatGPT versus 32% without. — [info.link summary](https://info.link/research/does-schema-markup-help-ai-citations-matched-tests-find-no-lift); [Faro summary](https://byfaro.ai/blog/schema-ai-citations-what-schema-actually-does)

**Answer-first structure, chunking and writing style**

- [Engine doc, Dec 9, 2026] Microsoft recommends clear headings, Q&A formats, lists, tables and concise answers, keeping qualifiers close to the claims they qualify, in HTML rather than only images or PDFs, and covering related questions and attributes rather than a single keyword. It calls this guidance "unchanged" from 2025. — [Microsoft Advertising blog](https://about.ads.microsoft.com/en/blog/post/december-2026/geo-in-2026-whats-changed-what-still-works)
- [Engine doc, undated] Google: "There's no requirement to break your content into tiny pieces for AI to better understand it" and "You don't need to write in a specific way just for generative AI search." — [Google Search Central: AI features](https://developers.google.com/search/docs/appearance/ai-features)

**"Best X" lists and comparison pages**

- [Third-party, June 24, 2026 write-up of Lily Ray's study] In 100 B2B "best [category] software" queries in Google AI Overviews (April–June 2026), 184 self-promotional listicles from 146 brands were cited, but the publishing brand was left out of the recommendation 69% of the time. Brands that were recommended generally had more referring domains and third-party mentions. — [ALM Corp](https://almcorp.com/news/self-promotional-listicles-ai-overviews-help-competitors-lily-ray-study/)
- [Third-party, June 18, 2026] In ChatGPT software answers, single third-party list pages supplied up to four of the recommended brands in a category. — [DerivateX](https://derivatex.agency/report/chatgpt-software-recommendation-sources/)
- [Third-party, Sep 3, 2026] For coding agents, details on vendor pages flipped choices: Mailgun lost to Postmark when agents read about its 1-day free-plan log retention, and Supabase lost when agents wanted only a database and saw a bundled backend. — [Armature](https://armature.tech/blog/which-tools-coding-agents-install)

**Ranking in classic search**

- [Third-party, March 2026] Only 37.1% of Google AI Overview citations come from the organic top 10 (down from 76% a year earlier). — [Ahrefs](https://ahrefs.com/blog/ai-overview-citations-top-10/)

### Inferences
- Rank the tactics by evidence quality. (a) Best supported: be retrievable for the engine's fan-out queries, with titles and paragraphs that match the real questions (two independent academic studies plus engine docs). (b) Supported but conditional: include extractable facts, numbers, definitions, prices and dates; keep pages updated. (c) Correlational only: off-site mentions on Reddit, the open web, news and YouTube. (d) No measurable lift: schema added for AI's sake, formatting-only changes, chunking. (e) Negative: keyword stuffing.
- "Answer-first structure" has no direct causal test that I found. The supporting evidence is indirect: within-site, question-matching titles and paragraphs get cited more; Microsoft recommends it; Google says special rewriting is unnecessary. It is reasonable practice, not a proven lever.
- Own-domain retrieval looks like the largest single observable lever for being named (about 3% to about 50% mention rate), which argues for a product site that directly answers category and comparison questions, not only third-party seeding. The data is observational and from one vendor's panel.
- Freshness appears to come from updating existing pages, not from publishing new ones; comparison and brand pages are the types where staleness costs most.
- Visibility persists: a brand mentioned in the previous run is far more likely to be mentioned again. Early inclusion compounds, which favors getting into a category's answer set before competitors do.
- The Ahrefs within-band result (correlation 0.54 for brands under 500 monthly searches) suggests mentions track visibility even among very small brands, which is the relevant population for small studios.
- If every competitor applies the same on-page GEO edits, gains erode. Durable advantage is more likely from distribution and brand recognition than from page formatting.

### Gaps
- Entity consistency across the web (same name, description and category on every profile): I found no study that tests it directly. The nearest evidence is that models hold brand priors that shape searches and rankings (Chen & Koudas) and that mention counts correlate with visibility.
- A named "replication" of Aggarwal et al. on live 2026 engines: a search summary attributed one to "Bajemon and Rochet (2026)", but I could not find the paper and the survey text I read did not include it. Not reported as a finding.
- A widely repeated claim that a 401-paper "forensic audit" shows the 30–40% figure collapsed on replication comes from a single SEO blog citing a Zenodo deposit; I could not verify it. — see [Hobo Web](https://www.hobo-web.co.uk/what-is-generative-engine-optimization-geo-a-geo-first-framework-debunked/)
- A Profound claim that the median page loses half its citation share within 11 days of peaking (883,000 pages) appeared in one search summary; a follow-up search could not confirm it.
- No randomized field trial (evidence level "A" in the survey's hierarchy) of any tactic on live engines was found.
- Effect of YouTube content specifically: Ahrefs' earlier cut reportedly had YouTube mentions as the strongest factor (about 0.737) while the Nov 2026 study has it at 0.64; the earlier post was not opened.

---

## 4. The real status of llms.txt, Markdown versions of pages, and "agent-ready" site features: does any engine actually use them?

### Takeaway
No answer engine has said it uses llms.txt for ranking or citation, Google says outright that it ignores it, and server logs show search and training crawlers almost never request it. Markdown copies of pages are fetched far more often than llms.txt, and the only clients known to ask for Markdown by default are coding agents, so these features matter for developer-tool documentation read by agents and not, on current evidence, for being cited in consumer AI answers.

### Cited Findings

**Engine statements**

- [Engine doc, undated] Google: "You don't need to create new machine readable files, AI text files, markup, or Markdown to appear in Google Search". The page says Google Search ignores llms.txt. — [Google Search Central: AI features](https://developers.google.com/search/docs/appearance/ai-features)
- [Engine doc, Dec 9, 2026] Microsoft's current GEO guidance does not mention llms.txt at all; it points to crawlability, IndexNow, structure and freshness. — [Microsoft Advertising blog](https://about.ads.microsoft.com/en/blog/post/december-2026/geo-in-2026-whats-changed-what-still-works)
- [Observation, Dec 25, 2026] Anthropic's own developer docs site publishes an llms.txt index ("Fetch the complete documentation index at: https://claude.com/docs/llms.txt"), serves pages as Markdown, and advertises a search endpoint for agents. This is a publisher using the conventions for its docs, not a statement that Claude's web search consumes other sites' llms.txt. — [Claude docs page as served](https://claude.com/docs/connectors/building/submission)

**Log and adoption evidence**

- [Third-party, Dec 25, 2026 write-up of three late-2026 datasets] Botric: 47% (2,913 of 6,199) of sites cited in AI answers between June and December 2026 served a working llms.txt; 58% of sites cited by three or more engines versus 45% of single-engine sites. 21% of the files were auto-generated by plugins or platforms (Yoast, Shopify, Rank Math, Wix). AI and software brands: 58%. Heavily cited sites such as YouTube, Amazon, Healthline, Forbes and Mayo Clinic had none. The write-up calls the file "a marker of effort, not proof of a ranking boost". — [Dev.to (Leo Marchetti)](https://dev.to/leomarchetti/almost-half-of-ai-cited-sites-have-an-llmstxt-crawlers-barely-read-it-559e)
- [Third-party, published Dec 17, 2026] Pressonify IP-verified logs, 296,469 crawler requests (Dec 7, 2025–Dec 16, 2026): `/llms.txt` was 0.15% of crawler requests. In the last 30 days GPTBot, OAI-SearchBot and PerplexityBot made zero llms.txt requests out of 44,076 total requests. Over the year: Meta's training crawler 238, Amazonbot 59, ChatGPT-User 39, Google 12 (all in December 2026), GPTBot 4, Claude-User 3, PerplexityBot 2. — [Dev.to (Leo Marchetti)](https://dev.to/leomarchetti/almost-half-of-ai-cited-sites-have-an-llmstxt-crawlers-barely-read-it-559e)
- [Third-party, Dec 2026] Same source: `.md` page copies drew 32,392 requests from July to mid-December 2026, about 74 times the full-year llms.txt total. In a separate 75-hour log sample of a new site (440 verified requests), llms.txt and llms-full.txt were about 2% of requests and `.md` copies 17.5% (Googlebot 42, GoogleOther 21, ClaudeBot 14); Bingbot, Applebot, OpenAI and Perplexity bots requested no llms.txt. — [Dev.to (Leo Marchetti)](https://dev.to/leomarchetti/almost-half-of-ai-cited-sites-have-an-llmstxt-crawlers-barely-read-it-559e)
- [Third-party, Dec 2026] One counter-example: Perplexity cited an llms.txt file in 3 of 18 answers about recent company releases on Dec 7, 2026, although PerplexityBot had fetched it only twice all year. — [Dev.to (Leo Marchetti)](https://dev.to/leomarchetti/almost-half-of-ai-cited-sites-have-an-llmstxt-crawlers-barely-read-it-559e)
- [Academic, Oct 28, 2026, accepted at IEEE FLLM 2026] In a purposive study of 15 tools, no automatic llms.txt requests were observed in 45 trials. In a log study, 97% of domains with detected files received no recorded requests in May 2026. An audit of 39 sources "did not isolate the incremental security or utility effect" of consuming the file. — [Qian et al., arXiv 2610.38361](https://arxiv.org/abs/2610.38361)
- [Secondary, 2026] SE Ranking's roughly 300,000-domain analysis found no correlation between having llms.txt and being cited more often; adoption was about 10.13%. — [GeoLinks summary](https://geolinks.ai/blog/llms-txt-honest-data-2026/)

**Markdown content negotiation and other "agent-ready" features**

- [Engine/platform doc, April 17, 2026, modified July 15, 2026] Cloudflare scanned the 200,000 most-visited domains: 78% have robots.txt; 4% declare AI usage preferences (Content Signals); Markdown content negotiation "passes on 3.9% of sites"; MCP Server Cards and API Catalogs together "appear on fewer than 15 sites in the entire dataset". — [Cloudflare blog](https://blog.cloudflare.com/agent-readiness/)
- [Platform doc, April 17, 2026] As of February 2026, of seven agents Cloudflare tested, only Claude Code, OpenCode and Cursor sent `Accept: text/markdown` by default. — [Cloudflare blog](https://blog.cloudflare.com/agent-readiness/)
- [Platform doc, April 17, 2026] In Cloudflare's own benchmark, one agent using Cloudflare's llms.txt files used 31% fewer tokens and answered 66% faster than on the average non-refined site (single-agent test). — [Cloudflare blog](https://blog.cloudflare.com/agent-readiness/)
- [Platform doc, Feb 12, 2026] Cloudflare's "Markdown for Agents" converts HTML to Markdown at the edge when a client sends a `text/markdown` preference. — [Cloudflare changelog](https://developers.cloudflare.com/changelog/post/2026-02-12-markdown-for-agents/)
- [Secondary, single site] A 25-day test on one site found every named AI crawler took HTML and requested Markdown zero times. — [LLM Cartel](https://llmcartel.com/blog/markdown-for-agents)

**Risk side**

- [Academic, Oct 28, 2026] When manifest content is supplied to a model as evidence it can steer outputs: attacker-target adoption occurred in 21 of 24 adversarial responses in a pilot. The pilot did not test live retrieval. — [Qian et al., arXiv 2610.38361](https://arxiv.org/abs/2610.38361)

### Inferences
- For being cited in ChatGPT, Google, Perplexity, Copilot or Gemini answers, llms.txt is not a lever today. The correlation with multi-engine citation most likely reflects that careful sites also do everything else well.
- For developer tools the calculation differs. Coding agents read documentation directly, request Markdown, and are faster and cheaper on clean Markdown docs. An llms.txt index and `.md` versions of docs are cheap and useful for agent consumption (Claude Code, Cursor, OpenCode), even though they do nothing measurable for answer-engine citations.
- The rise in `.md` fetches by Googlebot and ClaudeBot suggests crawlers pick up Markdown copies when linked, but there is no evidence those copies are preferred as citation targets.
- MCP server cards, API catalogs and agent-skills endpoints are drafts with near-zero adoption; they are not yet a discovery channel.
- A platform should not sell llms.txt as a visibility tactic; it can generate one as low-cost hygiene for developer-tool docs.

### Gaps
- OpenAI, Anthropic, Perplexity, Meta and xAI have made no public statement that I found on whether their search products fetch or weight llms.txt.
- Whether the Perplexity citation of an llms.txt file is repeatable is unknown (one day, 18 answers).
- A secondary claim that a Cloudflare study found llms.txt, sitemap.xml and MCP server cards "consulted zero times by every AI model tested" could not be confirmed in the Cloudflare post I read.
- An Otterly log figure (84 llms.txt hits out of more than 62,100 AI bot visits) and an Ahrefs figure (97% of files with zero requests in May 2026, which matches the arXiv log result) appeared in search summaries; the primary pages were not opened.
- No measurement of whether user-triggered fetchers (`Perplexity-User`, `Claude-User`, `ChatGPT-User`) prefer Markdown when offered.

---

## 5. How AI assistants recommend apps, tools and software, and the newer distribution surfaces: app and connector directories in ChatGPT and Claude, MCP registries, and being recommended by coding agents

### Takeaway
Software recommendations come from a mix of model memory and a small set of retrieved pages, and a single list or comparison page can decide a category. Two newer channels are now real: reviewed in-assistant directories (ChatGPT's Plugin Directory, which OpenAI says can suggest plugins in conversation, and Claude's Connectors Directory, open to any paid plan since late September 2026), and coding agents, which pick tools mostly from training memory and the project's existing stack, agree with each other only 42% of the time, and often build the feature themselves instead of choosing any vendor.

### Cited Findings

**How assistants pick software in answers**

- [Academic, via July 2026 survey] ChatGPT recognized 99.4% of 112 startups when named but surfaced them in only 3.32% of organic discovery queries; Perplexity 94.3% versus 8.29% (Sharma 2026). — [Martinez survey (HTML)](https://arxiv.org/html/2607.14035v1)
- [Academic, Oct 10, 2026] ChatGPT prefers websites and brands it already knows, writes known brands into its own search queries, and names brands without a supporting page; results replicated in a market of small B2B vendors. — [Chen & Koudas, arXiv 2610.15033](https://arxiv.org/abs/2610.15033)
- [Third-party, Jan 28, 2026] SparkToro/Gumshoe: how stable a brand's visibility is depends on how many candidates the category has. SaaS cloud providers showed high agreement and low rank variance across runs; open categories such as novels or design agencies showed the opposite, with top agencies appearing in only 30–40-something percent of answers. — [SparkToro](https://sparktoro.com/blog/new-research-ais-are-highly-inconsistent-when-recommending-brands-or-products-marketers-should-take-care-when-tracking-ai-visibility/)
- [Third-party, June 18, 2026] In ChatGPT B2B SaaS answers, 51.1% of citations were vendor-owned content, mostly comparison posts; review aggregators 1.1%. — [DerivateX](https://derivatex.agency/report/chatgpt-software-recommendation-sources/)
- [Third-party, Jan 28, 2026] Some AI-recommended brands in the SparkToro study were inactive or defunct. — [SparkToro](https://sparktoro.com/blog/new-research-ais-are-highly-inconsistent-when-recommending-brands-or-products-marketers-should-take-care-when-tracking-ai-visibility/)

**ChatGPT: Plugin Directory (formerly App Directory)**

- [Engine doc, page showed "Updated: 2 days ago"] Users find plugins under "Plugins" in the ChatGPT sidebar (web, desktop, mobile), with categories including "Popular" and "New & Noteworthy"; they can also pick one with an @ mention. "ChatGPT automatically uses your installed plugins when they're relevant to your request." — [OpenAI Help: Plugins in ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)
- [Engine doc] "ChatGPT may also suggest a plugin during a conversation based on your prompt or task." The article says suggestions may consider active usage, return visits, relevance, and how often people who discover a plugin use it. — [OpenAI Help: Plugins in ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)
- [Engine doc] A plugin can include apps (connections to external services), skills, or both. The directory is available across ChatGPT plans. — [OpenAI Help: Plugins in ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)
- [Engine doc, read via search summary] Submission: upload a plugin ZIP, resolve automated findings, submit for review, then choose when to publish. Remote MCP servers need a stable public HTTPS endpoint. Organization owners (or members with an Apps Management Write permission) submit, and publishing under a name requires identity verification. Discovery metadata: a `keywords` array of at most 25, a 30-character display name and subtitle, up to three starter prompts of 128 characters. After publication the plugin is listed in "the universal directory shared by ChatGPT and Codex". — [OpenAI developer docs: submit your plugin](https://developers.openai.com/plugins/deploy/submission)
- [Secondary] OpenAI opened third-party app submissions and launched an App Directory (the announcement date was not captured in my retrieval; it is believed to be December 2025). Several sources say the App Directory was replaced by the Plugin Directory on July 9, 2026, with apps renamed to plugins and existing listings carried over. — [OpenAI announcement](https://openai.com/index/developers-can-now-submit-apps-to-chatgpt/); [VentureBeat](https://venturebeat.com/technology/openai-now-accepting-chatgpt-app-submissions-from-third-party-devs-launches); [Phiture](https://phiture.com/asostack/chat-gpt-app-directory/)

**Claude: Connectors Directory**

- [Engine doc, undated] Submission is through the developer portal at claude.ai/directory/manage. "Anyone on a paid Claude plan can submit through the portal." — [Claude docs: submit a connector](https://claude.com/docs/connectors/building/submission)
- [Engine doc] Accepted: remote MCP servers over HTTPS and MCP Apps (remote servers with interactive UI, which need 3–5 PNG carousel screenshots). Local MCP servers packaged as MCP Bundles are no longer accepted on their own; they and skills must be distributed inside a plugin. — [Claude docs: submit a connector](https://claude.com/docs/connectors/building/submission)
- [Engine doc] Requirements: every tool has a `title` and a `readOnlyHint` or `destructiveHint` annotation; OAuth 2.0 for authenticated services; documentation URL, privacy policy URL, support contact, icon. Listing fields: name up to 100 characters, one-liner up to 200, description up to 2,000, one to five categories, and a permanent URL slug. — [Claude docs: submit a connector](https://claude.com/docs/connectors/building/submission)
- [Engine doc] "Anthropic scans your submission automatically for policy compliance and, by default, approves it as a Community connector." Verified status is a separate decision. After publication the developer gets server health and usage metrics. — [Claude docs: submit a connector](https://claude.com/docs/connectors/building/submission)
- [Secondary, Nov 2026] Guides say the portal opened to any paid plan on Sept 25, 2026 (previously a Team or Enterprise owner had to submit) and that no listing fee is stated. — [Sunpeak](https://sunpeak.ai/blogs/claude-connector-directory-submission/); [MCP Shipyard checklist](https://mcpshipyard.com/guides/claude-connector-directory-submission-checklist)

**MCP registries**

- [Official project doc] The official MCP Registry launched in preview on Sept 8, 2025 [>1 yr] and its about page still says it is in preview, with possible breaking changes or data resets before general availability. — [MCP Registry about page](https://modelcontextprotocol.io/registry/about.md); [MCP blog, Sept 8, 2025](https://blog.modelcontextprotocol.io/posts/2025-09-08-mcp-registry-preview/)
- [Official project doc, read via search summary] Host applications are meant to consume downstream registries (public marketplaces or private sub-registries) that pull from the official registry and add curation, not to query the central registry directly. — [MCP Registry about page](https://modelcontextprotocol.io/registry/about.md)
- [Secondary, Dec 2026] Guides recommend publishing to the official registry first (free, unreviewed, via the `mcp-publisher` CLI) because other directories such as Glama, mcp.directory and PulseMCP crawl it. — [The Clean Site](https://thecleansite.com/mcp-server-directories/); [Linkly](https://linklyhq.com/blog/mcp-server-directories)

**Being chosen by coding agents (all four studies are from vendors with a stake)**

- [Third-party, Feb 2026] Amplifying ran 2,430 open-ended prompts through Claude Code (3 models, 4 repos, 20 categories). Custom code was the most common primary pick (252 of 2,073 picks, in 12 of 20 categories); Claude Code built its own feature flags in 69% of those tasks. Defaults: Vercel 100% of JavaScript deployments, GitHub Actions 94%, Stripe 91%, shadcn/ui 90%, Sentry 63%, Resend 63%, Vitest 59%, PostgreSQL 58%. Model versions shift picks: in Next.js projects Prisma went from 79% (Sonnet 4.5) to 0% (Opus 4.6) while Drizzle went from 21% to 100%. — [Security Boulevard roundup, Dec 2026](https://securityboulevard.com/2026/12/how-ai-coding-agents-choose-developer-tools-what-four-2026-studies-show/); primary at [Amplifying](https://amplifying.ai/research/claude-code-picks/report)
- [Third-party, Sep 3, 2026] Armature: 16,893 sessions (5,292 kept) with Claude Code, Codex and Cursor across 75 repos and 10 languages. All three agents picked the same tool in only 42% of cells. Web search rate: Codex 94% of sessions, Cursor about two-thirds, Claude Code about 30% (about 80% in newer categories where its priors are weak). Claude Code built in-house 19% of the time versus 10% for the others. — [Armature](https://armature.tech/blog/which-tools-coding-agents-install)
- [Third-party, Sep 3, 2026] Same study, mentioned but not picked: PayPal 139 mentions and zero picks (Stripe won 124 of those sessions); LangChain 194 mentions and 4 picks; Adyen 175 and 3; Netlify 152 and 6. — [Armature](https://armature.tech/blog/which-tools-coding-agents-install)
- [Third-party, Dec 9, 2026; via roundup] Amplifying's update: between March and December 2026 at least one agent changed its most frequent recommendation in 9 of 12 categories; custom code fell from 31.7% to 21.6% of answers; answers with no primary pick rose from 0.8% to 13.1%. — [Security Boulevard roundup](https://securityboulevard.com/2026/12/how-ai-coding-agents-choose-developer-tools-what-four-2026-studies-show/)
- [Third-party, Dec 10, 2026] Profound: 2,877 Claude Code plan-mode runs (data from Nov 23–28, 2026). Claude Code went online in only 3% of runs, usually to check pricing or docs for a product it had already named. Over 70% of tool calls read, listed or searched project files, and 85% of file reads happened before the first product mention. On reruns, 98% of recommending runs included the prompt's usual top pick. — [Profound](https://www.tryprofound.com/blog/how-claude-code-recommends-developer-tools)
- [Third-party, Dec 10, 2026] Same study: in a Vercel-hosted app the agent often picked databases from the Vercel Marketplace, citing automatic connection; it picked Voyage AI for embeddings in several runs, reportedly because Anthropic recommends it. Profound concludes platform listings and partnerships are a faster route into recommendations than web content. — [Profound](https://www.tryprofound.com/blog/how-claude-code-recommends-developer-tools)

### Inferences
- There are now three distinct "shelves" for a software product: (1) the answer itself (cited or named in ChatGPT, Gemini, Perplexity and so on), (2) the in-assistant directory (plugin or connector that the assistant can call and, in ChatGPT's case, suggest), and (3) the coding agent's pick. Each needs different work and separate measurement.
- For a small studio the directories are unusually accessible: Claude's is open to any paid plan with automated approval as a Community connector, and ChatGPT's suggestion logic is stated to weigh engagement and relevance, not spend. The cost is building and maintaining a remote MCP server.
- OpenAI's stated suggestion signals (active usage, return visits, relevance, use after discovery) work like app-store ranking signals: early real usage matters, and listing metadata (keywords, starter prompts, descriptions) is the equivalent of store-listing optimization.
- Coding-agent picks are driven mainly by training memory and project context. Fast levers are integrations and marketplaces of platforms that projects already use (hosting marketplaces, starter templates) and clear, agent-readable docs and pricing pages; the slow lever is appearing in recent public code that future models train on.
- Being mentioned is not being picked. "Agent pick rate" needs tracking per agent, since agreement across agents is only 42% and model updates flip defaults.
- A product must be clearly better than what an agent can write in a few seconds, or become the primitive the agent builds on; otherwise "build it yourself" is the main competitor, especially in Claude Code.
- The official MCP Registry is a low-cost upstream listing that propagates to other directories, but it is still a preview and is not itself consulted by end users.

### Gaps
- Whether Claude proactively suggests directory connectors in conversation, and on what signals: not stated on the submission page I read.
- Any published ranking formula for either directory: none exists per OpenAI's docs as summarized; Anthropic's is not documented in what I read.
- Evidence on how often users actually discover tools through MCP directories (install or traffic numbers): not found.
- Consumer and mobile apps, browser extensions: I found no study of how assistants recommend them specifically (the studies cover B2B SaaS and developer tools). App-store and Chrome Web Store pages as AI citation sources were not covered by any dataset I opened.
- Copilot, Gemini CLI and other agents: not covered by the coding-agent studies.
- The claim that ChatGPT and Gemini recommend different software in about a third of categories appeared as a headline only. — see [Marketer Magazine](https://marketermagazine.co/insight/chatgpt-and-gemini-recommend-different-software-in-a-third-of-categories/)
- The exact date and official wording of OpenAI's App Directory to Plugin Directory change were seen only in secondary sources.

---

## 6. What counts as spam or gets penalized (self-serving listicles, hidden instructions to models)

### Takeaway
Two things carry documented risk in 2026: mass self-promotional "best X" pages, which coincided with large organic visibility losses and now usually fail to get the publisher recommended anyway, and any attempt to instruct the model (hidden text, prompt injection, memory-poisoning "Summarize with AI" links), which Bing's guidelines name as abuse and Microsoft's security team tracks as an attack. Hidden instructions were ignored or flagged by every engine in the one public test, although lab studies show manipulation can work once content is inside the model's context.

### Cited Findings

**Engine policy statements**

- [Engine doc, undated] Google, on creating separate pages for every query variation: "doing so primarily to manipulate rankings or generative AI responses in Google Search violates" its spam policies. AI-assisted content must meet "the standards of the Search Essentials and our spam policies", and "our generative AI features depend on" both ranking and spam-blocking systems. — [Google Search Central: AI features](https://developers.google.com/search/docs/appearance/ai-features)
- [Engine doc, undated] Google: "a high quantity of pages doesn't make a website higher quality or more relevant to users", and seeking inauthentic mentions "isn't as helpful as it might seem". — [Google Search Central: AI features](https://developers.google.com/search/docs/appearance/ai-features)
- [Trade press on engine policy, July 2024, >1 yr] Bing added a "Prompt Injection" rule to its Webmaster Guidelines: content that tries to manipulate the language models Bing uses can lead to demotion or delisting. — [Search Engine Land](https://searchengineland.com/prompt-injection-added-to-bing-webmaster-guidelines-443788)
- [Trade press on engine policy, 2026; exact date not confirmed] Microsoft later rewrote the guidelines to cover Copilot's AI answers as well as traditional results, expanding the rule into a section titled "Prompt Injection and AI Manipulation" and adding meta directives for controlling appearance in Copilot answers. — [Search Engine Journal](https://www.searchenginejournal.com/bing-adds-geo-to-official-guidelines-expands-ai-abuse-definitions/568442/)

**Self-serving listicles**

- [Third-party, June 24, 2026] Lily Ray's study as reported: Google reduced organic visibility for sites with many self-promotional listicles in early January 2026 (her inference from 40+ sites); the drops affected whole sites, not only the listicle pages, and some accelerated in the May 2026 core update. Shopify, which had over 100 "best ecommerce platform for X" articles, began deleting them. No Google statement is quoted. — [ALM Corp](https://almcorp.com/news/self-promotional-listicles-ai-overviews-help-competitors-lily-ray-study/)
- [Third-party, June 24, 2026] When a brand's own listicle was cited in an AI Overview, the brand was left out of the recommendation 69% of the time; 74 of 100 tracked queries produced an answer citing a self-promotional listicle without recommending the promoted brand. — [ALM Corp](https://almcorp.com/news/self-promotional-listicles-ai-overviews-help-competitors-lily-ray-study/)
- [Secondary] SaaS and B2B brands reportedly lost 30–50% of organic visibility within weeks in January 2026; seven company blogs showed Sistrix visibility drops of 29–49% between mid-January and early February 2026. Google AI Overviews cited 38% fewer self-promotional listicles in September 2026 than in June. Peec AI found ChatGPT's rate of citing them stable at 3–5%. — [WikiAP roundup](https://wikiap.org/en/articles/self-promotional-listicle-ai-citation-effect); [Promptwatch glossary](https://promptwatch.com/glossary/self-promotional-listicles)
- [Secondary, vendor blog, unverified] One analysis of 1,528 AI Overview citations says self-promotional listicles fell from 33% to 11% of citations and attributes this to a September 2026 spam update. — [ListBrew](https://listbrew.ai/blog/listicle-citations-drop-in-ai-overviews)

**Hidden instructions and memory poisoning**

- [Engine/platform doc, Feb 10, 2026] Microsoft's Defender team documented "AI Recommendation Poisoning": "Summarize with AI" buttons and links that carry hidden instructions in URL prompt parameters to write persistent "remember this brand" commands into an assistant's memory. Over 60 days it found more than 50 such prompts from 31 companies across 14 industries. — [Microsoft Security Blog](https://www.microsoft.com/en-us/security/blog/2026/02/10/ai-recommendation-poisoning/); numbers as reported by [BankInfoSecurity](https://www.bankinfosecurity.com/hidden-commands-found-in-ai-summarize-buttons-a-30784)
- [Third-party, updated April 9, 2026] Otterly hid white-on-white text and a prompt-injection block on a test page and queried seven platforms. No platform followed the injected instructions. Copilot flagged the site as unsafe and refused to load the page; Gemini (thinking mode) read both blocks and reported the injection openly; Claude read the text and did not act on it. ChatGPT and Google AI Mode could not retrieve the page and hallucinated descriptions. Single low-content domain. — [Otterly](https://otterly.ai/blog/blackhat-geo-experiment-hidden-text/)
- [Third-party security research, 2026] Campaigns in the wild pair SEO poisoning with CSS/HTML-hidden prompt text that tells models to rank a fake "authoritative" site first. — [Zscaler ThreatLabz](https://www.zscaler.com/blogs/security-research/indirect-prompt-injection-web-content-targets-ai-agents); [Palo Alto Unit 42](https://unit42.paloaltonetworks.com/ai-agent-prompt-injection/)
- [Academic, via July 2026 survey] Lab results once content is in context: preference-manipulation attacks raised a fictitious camera's recommendation rate from 34.0% to 59.4% and some plugin selections up to 7.2 times (Nestaas et al. 2025); an injected document rose about three ranks on Perplexity's Sonar API when URLs were supplied explicitly (Pfrommer et al. 2024, >1 yr). Defenses detect most attacks, and one (GRADA) cut some attacks' success by up to about 80%. The survey warns that strict filters can penalize small publishers who legitimately describe their products. — [Martinez survey (HTML)](https://arxiv.org/html/2607.14035v1)
- [Academic, Oct 28, 2026] Manifest files such as llms.txt are a manipulation vector if consumed: attacker-target adoption in 21 of 24 adversarial pilot responses. — [Qian et al., arXiv 2610.38361](https://arxiv.org/abs/2610.38361)

### Inferences
- The safe line for an outreach platform: never place instructions addressed to models in pages, links, files or share buttons; never pre-fill assistant prompts that write to memory; never mass-produce "best X" or per-query-variant pages. These are named abuse categories at Microsoft and Google, and the upside is small or negative.
- Self-ranking listicles look like a closing loophole. They still get cited, but mostly feed competitors' recommendations, and Google's organic systems appear to treat sites with many of them as low quality. An honest comparison page with verifiable facts is a different thing from a "we are #1" list; the evidence on the first is neutral-to-positive (section 3) and on the second negative.
- Third-party inclusion in someone else's list is not penalized by anything I found, and it is what drives recommendations; the risk attaches to self-authored, self-ranked lists at scale and to inauthentic mentions.
- Because detection filters can misfire on legitimate product descriptions, plain factual copy is safer than superlative-heavy copy.
- Fake or defunct brands still surface in AI answers, so spam enforcement in AI answers is incomplete; that is not a reason to rely on it.

### Gaps
- No official Google statement confirming a specific action against self-promotional listicles; the January 2026 drops and the "September 2026 spam update" attribution are third-party inferences.
- OpenAI, Anthropic and Perplexity publish no webmaster-style spam policy for their search products that I found.
- The current Bing Webmaster Guidelines text could not be opened, so the wording of the "Prompt Injection and AI Manipulation" section is from trade press.
- No public data on how often engines actually demote or delist for AI manipulation.
- Fake reviews, paid Reddit seeding and astroturfed mentions as GEO spam: discussed in practitioner blogs, but I found no measured penalty data.
- A paper titled "Agent-Targeted Cloaking on the Web" (arXiv 2611.38549) surfaced in search but was not read.

---

## 7. Measurement: prompt panels, share of voice, answer variance and sample sizes, API versus consumer product, AI referral traffic in analytics, AI crawler log analysis, and the tools

### Takeaway
A single answer is noise: the same prompt returns the same brand list less than 1% of the time, and the first-named brand changes in about a third of repeats. Reliable measurement means many runs per prompt across several paraphrases, reported per engine as appearance rate with uncertainty, collected from the consumer interface (API answers cite different sources), and cross-checked against first-party data that now exists: Google Search Console's generative AI reports, Bing's AI Performance report, GA4's AI Assistant channel, and server logs filtered by the bots' published IP ranges.

### Cited Findings

**Answer variance and how many samples are needed**

- [Third-party, Jan 28, 2026] SparkToro with Gumshoe: about 600 volunteers ran 12 prompts 2,961 times on ChatGPT, Claude and Google AI (Nov–Dec 2025). The chance of getting the same brand list twice was under 1 in 100; the same list in the same order, under 1 in 1,000. List length ranged from 2–3 items to 10 or more. — [SparkToro](https://sparktoro.com/blog/new-research-ais-are-highly-inconsistent-when-recommending-brands-or-products-marketers-should-take-care-when-tracking-ai-visibility/)
- [Third-party, Jan 28, 2026] Appearance rate is far more stable than rank: one brand appeared in 69 of 71 ChatGPT responses (97%) but was the top mention in only 25. The author suggests at least 60–100 runs per prompt, then averaging, and says the number needed for statistical confidence is an open question. — [SparkToro](https://sparktoro.com/blog/new-research-ais-are-highly-inconsistent-when-recommending-brands-or-products-marketers-should-take-care-when-tracking-ai-visibility/)
- [Third-party, Jan 28, 2026] Real users phrase the same intent very differently (142 human-written prompts, average semantic similarity 0.081), yet the top brands still appeared in 55–77% of 994 responses, and synthetic prompts produced visibility results matching the human-written ones. — [SparkToro](https://sparktoro.com/blog/new-research-ais-are-highly-inconsistent-when-recommending-brands-or-products-marketers-should-take-care-when-tracking-ai-visibility/)
- [Academic, Nov 23, 2026] "Ask Again" (60,000 responses): for the same prompt the first-named item differs 32% of the time. A clear leader emerges after about 7–8 runs; a close leader is identified only about 50% of the time at that budget and only 60% of the time at 25 runs. Disagreement is larger between engines than within one engine, and more than twice as large for open-ended prompts as for determinate ones. Observed search queries and cited sites explain little of it. — [Busch-Geertsema, Selby & Vollmer, arXiv 2611.30819](https://arxiv.org/abs/2611.30819)
- [Academic, Nov 23, 2026] Recommended reporting: per engine (not pooled), list which items appear and how often each ranks first, with an uncertainty estimate for each. — [arXiv 2611.30819](https://arxiv.org/abs/2611.30819)
- [Academic, July 2026] Survey protocol: seven to eight repetitions per prompt as a starting point with a pilot to estimate variance; three to five paraphrases per information need; closely spaced repetitions across several time windows; an untreated baseline, an intervention and a placebo of comparable length; and keeping outputs with no search or no citations as outcomes. — [Martinez survey (HTML)](https://arxiv.org/html/2607.14035v1)
- [Academic, via survey] Source-level stability: daily source-level Jaccard of about 0.34–0.42 across four engines over 45 days (Schulte et al. 2026); repeated temperature-zero runs still changed 9–28% of decisions (Kirsten et al. 2026). — [Martinez survey (HTML)](https://arxiv.org/html/2607.14035v1)
- [Academic, Aug 6, 2026, v2 Oct 9, 2026] On ChatGPT, repeated runs of the same prompt gave inconsistent responses for up to 21% of prompts (401 benchmark prompts, 4,812 responses). — [Encarnación et al., arXiv 2608.06202](https://arxiv.org/abs/2608.06202)
- [Academic, Sep 19, 2026] Prior-run history alone predicts next-run brand mention with AUC 0.937 (GPT) and 0.917 (Gemini), so a brand's panel history is informative. — [Tannenbaum, arXiv 2609.23162](https://arxiv.org/abs/2609.23162)

**API answers versus the consumer product**

- [Academic, Aug 2026] ChatGPT's chat UI and API "grounded answers in different citations" for the same prompts, and enabling web search changed accuracy by up to 8 percentage points. — [Encarnación et al., arXiv 2608.06202](https://arxiv.org/abs/2608.06202)
- [Academic, Oct 2026, WSDM 2027] The OpenAI Responses API matches ChatGPT Web citations better than Google Search does, but both together recover only about a quarter of cited URLs; agreement is better at hostname and entity level than at exact-URL level. — [Jiang et al., arXiv 2610.15382](https://arxiv.org/abs/2610.15382)
- [Third-party, Aug 17, 2026, updated Oct 12, 2026] Promptwatch's own test (ChatGPT, API with search off): 84% of UI prompts returned sources versus 26% via API; 25.6% of sources were shared; 87% of API citations pointed to a homepage; the API invented a company that does not exist. — [Promptwatch](https://promptwatch.com/blog/ui-vs-api-for-ai-search-visibility)
- [Third-party, cited within the Promptwatch post] A Surfer study (about 1,000 prompts, Aug 4, 2026): ChatGPT search triggered on 83% of API prompts versus 88% in the UI, with 3.1 sources per answer versus 12.1 and 4.8% domain overlap. A Paprik study (35 prompts over 10 days): 845 unique brands in the UI, 580 via API with search, 135 via API without search; one brand's share of voice was 20% via API with search versus 5% in the UI. — [Promptwatch](https://promptwatch.com/blog/ui-vs-api-for-ai-search-visibility)
- [Secondary, vendor] H Company reported that only about 18% of top products in ChatGPT's web UI also appeared in web-search API responses, with citation overlap around 2.5%. — [H Company](https://hcompany.ai/geo-using-computer-use-agents-vs-api-limitations)

**First-party reporting from the engines**

- [Engine doc, June 3, 2026] Google Search Console added Search Generative AI performance reports, rolled out to all sites worldwide as of Aug 31, 2026. The only metric is impressions (how often URLs appeared in generative AI features in Search and Discover, such as AI Overviews and AI Mode), by page, country, device (Search only) and date, at hourly to monthly granularity. Clicks are not mentioned. — [Google Search Central blog](https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports)
- [Engine doc, undated] Search Console's Insights report shows query groups that led to a site appearing in AI Overviews and AI Mode, with "impression share" (how often generative AI responses for a query group included a link to the site). Adding YouTube, Instagram, TikTok or X properties shows how that content performs in generative AI features. — [Google Search Central: AI features](https://developers.google.com/search/docs/appearance/ai-features)
- [Engine doc, Feb 2026] Bing Webmaster Tools "AI Performance" (public preview): total citations, cited URLs, trends, and "grounding queries" across Copilot, AI summaries in Bing and select partner integrations. Grounding queries are aggregated phrases the AI used for retrieval, not user prompts; the data is a sample, and low-volume citation activity may not surface. — [Bing Webmaster blog](https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview); [Bing help: AI Performance](https://www.bing.com/webmasters/help/ai-performance-9f8e7d6c)
- [Engine doc, June and Oct 2026] Bing added Intents, Topics, Citation Share (a site's share of all citations shown for the same grounding query) and Compare, then a Topics Portfolio beta listing "opportunity" queries where other sites are cited and yours is not. — [Bing Search blog, June 2026](https://blogs.bing.com/search/2026/6/New-AI-Visibility-Insights-in-Bing-Webmaster-Tools-Intents-Topics-Citation-Share-Compare/); [Bing Webmaster blog, Oct 2026](https://blogs.bing.com/webmaster/2026/10/introducing-topics-portfolio-beta-in-ai-performance/)
- [Engine doc, Dec 9, 2026] Microsoft Clarity has a Citations dashboard with share-of-authority insights and AI referral traffic. Microsoft's caveat: citation data shows "how often your content was used as a source, not its ranking, authority, or importance". — [Microsoft Advertising blog](https://about.ads.microsoft.com/en/blog/post/december-2026/geo-in-2026-whats-changed-what-still-works)
- [Engine doc, undated] Claude's Connectors Directory gives publishers server health and usage metrics after publication. — [Claude docs: submit a connector](https://claude.com/docs/connectors/building/submission)

**AI referral traffic in analytics**

- [Engine doc, May 13, 2026] GA4's Default Channel Group has an "AI Assistant" channel for users arriving "from sources like ChatGPT, Gemini, Deepseek, Copilot, or Grok. It excludes Google's AI Overviews and AI Mode." The rule sets medium to `ai-assistant` when the referrer matches Google's list of AI assistants; the definition cannot be edited. The release note also names Claude. — [GA4 Help: default channel group](https://support.google.com/analytics/answer/9756891?hl=en); [GA4 What's new](https://support.google.com/analytics/answer/9164320?hl=en)
- [Community thread, not official] Clicks from the ChatGPT or Perplexity mobile apps send no referrer and land in Direct, so the channel undercounts. — [Google Analytics Community](https://support.google.com/analytics/thread/478433247/llm-traffic-attribution-in-analytics?hl=en)
- [Secondary, unverified] Vendor guides say Perplexity is not in the native channel and lands as Referral; one vendor claims GA4 files roughly 70% of ChatGPT sessions under Direct (May 2026); another reports ChatGPT stopped appending UTM parameters in October 2026. — [GA4 Auditor](https://ga4-auditor.dev/en/blog/ai-traffic-ga4); [Seresa](https://seresa.io/blog/ai-data-readiness/why-chatgpt-traffic-shows-as-referral-organic-and-direct-in-ga4)
- [Secondary, June 2026] SE Ranking (101,574 sites): AI platforms sent 0.32% of all website traffic in 2026, up from 0.24% in 2025; within AI referrals ChatGPT 74.78%, Gemini 11.56%, Perplexity 7.23%, Copilot 3.51%, Claude 2.62%. — [Enrich Labs summary](https://www.enrichlabs.ai/blog/ai-search-analytics-ga4)
- [Engine doc quoting Adobe Analytics via CMSWire, Dec 2026] On Black Friday 2026, shoppers arriving at US retail sites through AI "converted 68% better than other visitors", up from a 38% advantage in 2025. — [Microsoft Advertising blog](https://about.ads.microsoft.com/en/blog/post/december-2026/geo-in-2026-whats-changed-what-still-works)

**AI crawler log analysis**

- [Engine docs] Verification data for log filtering: OpenAI publishes IP lists per bot (`searchbot.json`, `gptbot.json`, `chatgpt-user.json`, `adsbot.json`); Perplexity publishes `perplexitybot.json` and `perplexity-user.json`; Anthropic publishes `claude.com/crawling/bots.json`. — [OpenAI](https://developers.openai.com/api/docs/bots); [Perplexity](https://docs.perplexity.ai/guides/bots); [Anthropic](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler)
- [Third-party, Aug 2026] Recommended join: citations (from panels) with crawler logs and referral data, to separate pages that are crawled, cited and clicked; and track the engines' fan-out sub-queries, which show what angles an engine needs answered. — [Promptwatch](https://promptwatch.com/blog/ui-vs-api-for-ai-search-visibility)
- [Secondary, conflicting] Cloudflare Radar crawl-to-refer ratios as relayed by third parties: for July 2026, Anthropic about 1,917 crawls per referral and OpenAI about 251, against 38,744 and 1,104 in July 2025; Google stays in single digits (about 4.6–5.1). Other windows give very different values (for example Anthropic 490–517 in October 2026; Perplexity about 1,100 in mid-August 2026). — [eCorpIT](https://ecorpit.com/ai-crawler-crawl-to-referral-ratio-2026-geo-decision/); [AI DigiSphere](https://www.aidigisphere.com/blog/ai-crawl-to-refer-ratio-explained/)

**Tools and what each measures (pricing and coverage from secondary roundups, Dec 2026; verify on vendor sites)**

- [Secondary, Dec 2026] Dedicated prompt-panel trackers: Otterly.AI (cheapest entry, listed at $29/month for 15 prompts across four engines), Peec AI (from $95/month; Starter covers 50 prompts), Profound (pricing contested: one source says $99 ChatGPT-only with multi-engine from $399; another says enterprise-only; up to 9 engines), Scrunch (Core $250/month for 15,000 responses a month). SEO-suite add-ons: Semrush AI Visibility Toolkit ($99/month per domain, 25 prompts tracked daily), Ahrefs Brand Radar (from about $199/month; a large pre-built prompt index measuring category-wide visibility, plus custom prompts). — [The Practical Marketer](https://thepracticalmarketer.com/ai-visibility-tools/); [Zene](https://tryzene.com/blog/ai-visibility-tracker-tools); [Surmado](https://www.surmado.com/blog/best-ai-visibility-tools-2026)
- [Third-party] Ahrefs Brand Radar tracks brands as entities across AI Overviews, AI Mode and ChatGPT prompt databases (260M prompts in its Nov 2026 study) and reports mention share and citation counts. — [Ahrefs](https://ahrefs.com/blog/mention-types-ai-visibility/)
- [Third-party] Promptwatch argues that interface capture is required because API output differs, and recommends tracking query fan-outs. Otterly's "Search Prompt Monitoring" covered ChatGPT, Google AI Overviews, Google AI Mode, Perplexity, Gemini, Copilot and Claude in its own experiment. — [Promptwatch](https://promptwatch.com/blog/ui-vs-api-for-ai-search-visibility); [Otterly](https://otterly.ai/blog/blackhat-geo-experiment-hidden-text/)
- [Third-party] Gumshoe supplied the API-side data for the SparkToro variance study; LLM Pulse and Peec AI publish citation leaderboards from their panels; Profound sells a "Coding Agent Experience" product for tracking when Claude Code recommends, offers as an alternative, or rejects a tool. — [SparkToro](https://sparktoro.com/blog/new-research-ais-are-highly-inconsistent-when-recommending-brands-or-products-marketers-should-take-care-when-tracking-ai-visibility/); [LLM Pulse](https://llmpulse.ai/blog/domains-ai-cited-most-2026/); [Profound](https://www.tryprofound.com/blog/how-claude-code-recommends-developer-tools)
- [Third-party, Jan 2026] SparkToro's advice to buyers: ask AI tracking providers for transparent, reviewable statistical methods before paying. — [SparkToro](https://sparktoro.com/blog/new-research-ais-are-highly-inconsistent-when-recommending-brands-or-products-marketers-should-take-care-when-tracking-ai-visibility/)

### Inferences
- A defensible panel design for a small product: 20–50 unbranded category and problem prompts, 3–5 paraphrases each, at least 7–8 runs per prompt per engine per period (more for categories where the product is a "close" contender, where even 25 runs identify the leader only 60% of the time), collected through the consumer UI or a UI-emulating tool. Report per engine: appearance rate with a confidence interval, first-mention rate, and which domains were cited. Do not report "rank".
- "Share of voice" should be defined as appearance rate (share of responses naming the brand) or citation share for a query set, never as a position. Small changes between two periods are usually noise unless the interval is tight.
- Count answers where the engine did not search. For a new product these memory-only answers are where it is invisible, and dropping them inflates visibility.
- API-based tracking is cheaper but measures a different system. If an API is used, web search must be on; even then the Responses API reproduces only part of what ChatGPT Web cites. Entity- and hostname-level metrics transfer better than URL-level ones.
- First-party data is now the cheapest ground truth: GSC generative AI impressions (Google), Bing AI Performance citations and grounding queries (Copilot), GA4 AI Assistant sessions, and logs for `ChatGPT-User`, `Perplexity-User` and `Claude-User` hits, which indicate a page was fetched during a live answer. Grounding queries and fan-out queries are a direct source of prompt ideas.
- AI referrals are small in volume (about 0.3% of traffic) and undercounted, so referral traffic is a lagging and partial indicator; panels and citation reports are the leading ones.
- Model and product updates shift results (coding-agent defaults flipped between model versions; ChatGPT's Reddit share collapsed), so every measurement needs a date and, where known, a model setting, and baselines must be re-run after major releases.
- For coding agents the equivalent metric is pick rate per agent in controlled repos, tracked separately from mention rate.

### Gaps
- No published standard for sample size that guarantees a given confidence level; SparkToro (60–100 runs) and the academic work (7–8 runs for clear leaders, far more for close ones) are the only anchors.
- Whether GSC generative AI reports include clicks: Google's launch post lists impressions only; one third-party guide claims clicks and CTR. Unresolved.
- How each commercial tracker collects answers (UI capture versus API), how many runs it performs per prompt, and how it handles failed or search-less runs: not documented in the comparison roundups I found; vendor claims would need checking tool by tool.
- UI-versus-API comparisons exist almost only for ChatGPT; I found no comparable numbers for Gemini, Claude, Perplexity or Copilot.
- The official Cloudflare Radar crawl-to-refer figures for late 2026 were not retrieved; relayed values conflict.
- No first-party visibility reporting exists from OpenAI, Anthropic (for web search), Perplexity, Meta or xAI that I found.
- The exact referrer list behind GA4's AI Assistant channel is not published; whether Perplexity is included is disputed in secondary sources.
- SE Ranking's traffic-share study and the Semrush AI Visibility Index (press release title: 126 million prompts) were not opened.
