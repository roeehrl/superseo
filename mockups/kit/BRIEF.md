# Brief for everyone building screens

## What this is

SuperSEO is a planned platform that gets an organization's products discovered: in search, in
the answers AI assistants give, in app stores, on GitHub, in communities, and through email
outreach. AI agents do the work (learn the product, audit, plan, listen, draft, measure).
A person approves everything that goes out in their name. A coding agent can do everything the
page can, through an MCP connector, and shows its work in the page.

Nothing is built yet. We are making high-fidelity mockups of every screen so the owner can
inspect and approve the whole product. The mockups are the deliverable. They must be beautiful,
professional, exact and complete.

## Read first, in this order

1. `mockups/kit/KIT.md`: how to write a screen, the pieces, the hard rules.
2. `mockups/kit/WORLD.md`: the sample organization, products, people, numbers and vocabulary.
3. The two finished screens and how they render:
   `mockups/screens/daily/Main.html` with `mockups/kit/examples/Main.png`, and
   `mockups/screens/surfaces/ProductAIAnswers.html` with `mockups/kit/examples/ProductAIAnswers.png`.
4. Your own spec: `mockups/kit/briefs/<your group>.md`.
5. From the design, only the parts your screens need:
   - `docs/design/05-apps.md`: what every screen shows.
   - `docs/design/01-operations-and-mcp.md`: operations, the three strengths of release, the
     MCP tools, the agent bar and marks (section 11).
   - `docs/design/03-agents.md`: the agents, runs, the checks on a draft, the release rule,
     models and routes.
   - `docs/design/04-connections-and-browser.md`: connections, the route of a post for each
     network, collectors, email rules, the browser and the runner.
   - `docs/design/02-data-model.md`: the records behind the screens.
   - `docs/guidelines/mcp-server-guidelines.md`, Part II: how an agent shows its work in the page.
   - For what truly matters on a surface (search, AI answers, stores, open source,
     communities, email): `reports/SuperSEO discovery and outreach research.md` and the files
     in `research_notes/`. Use them so the screens show the right things, with the right
     words, for that surface.

All paths are under `/Users/tnt/git/superseo`.

## How to work

- Write one screen. Build it: `cd /Users/tnt/git/superseo/mockups && python3 build.py --only <Name> --shots --full`.
  Read `shots/<Name>.png`. Fix what is wrong or weak: overlaps, cut text, cramped or empty
  areas, a table that scrolls sideways at 1440, weak hierarchy, anything that looks unfinished.
  Build again until it is right. Then the next screen.
- Be the designer. The spec says what each screen must show. How it is laid out, what leads,
  what the title says, which details make it feel real: that is yours. Add what a real product
  would need on that screen. Leave out nothing the spec lists.
- Use the header values from your spec exactly (name, page, row, order, shell, nav, product,
  tab), so the screens land in the right place and the links between screens work.
- Link to other screens with `<a href="Name.dc.html">` wherever a person would click through.
  All screen names are listed at the end of this file.
- Stay inside `mockups/screens/<your group>/`. Do not edit the kit, the build script, other
  groups' files, or the design documents. Do not commit, push or publish anything.
- Do not write a comment or text anywhere that says who or what made these files.
- Do not add legal, compliance or terms screens or disclaimers. That is handled elsewhere.

## When you finish

Build your whole folder once: `python3 build.py --only <your group> --shots`. Then report, in
under 250 words: each screen with its height; what you added beyond the spec; anything you
could not do; anything in the kit you had to work around with inline styles and would want as a
kit piece; any spec point you think is wrong. Report only what is true: if a screen has a
known flaw, say so.

## All screens

| Group | Names |
|---|---|
| daily | Main, Approvals, ApprovalDetail, Draft, Brief, Inbox, Calendar, Chats, WeeklyReview, StandingApprovals, StandingApprovalDetail |
| notices | EmailStop, EmailNeedsYou, EmailDigest |
| start | SignIn, Onboard1Register, Onboard2Learning, Onboard3Profile, Onboard4Plan, Onboard5Connect, Products |
| product | ProductOverview, ProductProfile, ProductPlan, Campaign, ProductAssets, ProductNumbers |
| surfaces | ProductSearch, ProductAIAnswers, AnswerPrompt, AnswerSources, AgentReadiness, ProductStores, ProductOpenSource, ProductCommunities |
| reach | Opportunities, Placements, Leads, LeadDetail, Sequences, SequenceDetail, Mailboxes |
| measure | Numbers, NumberLineage, Insights, Revision, Knowledge, Lessons |
| agents | Agents, Runs, RunDetail, Instructions, Control, Diagrams, Rulebook, VenueDetail |
| setup | Connections, Accounts, BrowserSession, Settings, Data, Notifications |
| agentnative | AgentLogins, OAuthApprove, Operations, AccessLog, CommandPalette, AgentShowing, ShowTheCall |
| admin | AdminOperations, AdminCustomers, AdminAbuse, AdminSupport, AdminRecords, AdminRunners, AdminConnectors |
| adminai | AdminAI, AdminRoutes, AdminEvaluations, AdminInstructions, AdminKnowledge, AdminRulebook |
| phone | PhoneToday, PhoneApproval, PhoneHandoff, PhonePostByHand, PhoneInbox, PhoneReply, PhoneStatus, PhoneNotifications |
| flows | FlowLoop, FlowOnboarding, FlowDraftToPlacement, FlowRelease, FlowRunsAlone, FlowNotice, FlowOutreach, FlowBrowser, FlowAgentSignIn, FlowSampling, FlowLearning, FlowArchitecture |
