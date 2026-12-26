# Group `product`: one product, end to end

Folder `mockups/screens/product/`. Page `product`, row `One product, end to end`, shell `app`.
(`Products`, order 1, is built by another group.)

| name | title | order | nav | product | tab | crumbs |
|---|---|---|---|---|---|---|
| ProductOverview | Product overview | 2 | mrfix | mrfix | overview | Codonic / MrFix |
| ProductProfile | Profile and facts | 3 | mrfix | mrfix | profile | Codonic / MrFix / Profile and facts |
| ProductPlan | Plan | 4 | mrfix | mrfix | plan | Codonic / MrFix / Plan |
| Campaign | Campaign | 5 | mrfix | mrfix | campaigns | Codonic / MrFix / Campaigns / Small studios |
| ProductAssets | Assets | 6 | pad | pad | assets | Codonic / Pad / Assets |
| ProductNumbers | Product numbers | 7 | pad | pad | numbers | Codonic / Pad / Numbers |

## ProductOverview
The signature screen of the product. Its hero is the **exposure rose**: a compass rose drawn as
one `<svg class="plot">`, with six bearings for the six ways MrFix is found: Search, AI
answers, Communities, Email outreach, Directories and reviews, Its own site. Each bearing has
a spoke whose length is this window's reading, the last window as a dashed outline, and a
label with the real value and its source. Draw it finely: concentric hairline rings, tick
marks, small mono labels, magenta for this window. It should look like an instrument, not a
radar chart from a dashboard kit. Beside it, a title that says what the rose shows ("MrFix is
found mostly through search. AI answers are catching up."). Then: what changed in this window,
the plan's progress, the two campaigns, this week's tasks, the open questions, what the
supervisor is doing and what it cost, and the funnel for a business platform (impressions,
visits, demo requests, customers) with a source on every value.

## ProductProfile
What the agents know about MrFix and may say. The profile. The **fact sheet** as a table
(claim, where it comes from, who confirmed it, when, how many drafts use it), with one new
fact waiting for confirmation. The **never-say** list and the trademark rules. The three
audiences. The sources (site, documents) with when each was last read. The Learner's open
questions. The notes agents saved from chats, which the person can edit. Say that the fact
sheet and the never-say list cannot be switched off.

## ProductPlan
The plan, where every item carries a decision record the person can dispute. Items grouped by
surface, with their state (proposed, accepted, running, done, disputed). One item open, showing
its record: what, why (with the evidence), what else was considered, the gate, the lead time,
the mechanism it relies on and how we will know it worked, the effort for the person. Accept,
Dispute (opens a chat), Revise. A strip that shows gates and lead times over the coming weeks.

## Campaign
"Small studios: QA before submission". The audience. The venues, each with its route, text
tier and pacing. The tasks as a table (state, due, route, who does it). The schedule over four
weeks. The results so far (placements that are live, clicks, conversations), with sources. Two
revisions the Analyst proposes, to accept or reject (link to `Revision`).

## ProductAssets
Pad's assets. Screenshots for each store size, the preview video, the icon, the feature
graphic, the press kit: each as a `.placeholder` box with the right proportions and a label.
The state of each (current, needs an update, missing). Where each is used. The rule that every
image and video shows demo data only. The capture plan: the Operator records them from a
scripted demo.

## ProductNumbers
Pad's numbers. The funnel for a store app: impressions, page views, installs, first use, and
kept after 7 days. Show honest gaps: a step that is not connected says so. Every value with
its source and date. A split by store. A table by keyword. A table by campaign link tag. The
state of the collectors (Apple's figures expire after 35 days, so they are collected every
day). A mark on the chart where the listing experiment started.
