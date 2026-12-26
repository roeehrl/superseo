# The pitch: one brief for the deck and the three films

Everything in `pitch/` pitches SuperSEO to its owner, who has read the mockups but wants the
platform explained from zero, as if they did not know it. They are very technical and want to
know how things work, not only what they do.

Four pieces, one story:

| Piece | File | Length | What it is |
|---|---|---|---|
| The deck | a Slides artifact | about 34 slides | Setup, then a product, a campaign and daily use, with real mockups |
| The pitch film | `videos/pitch.json` | about 4.5 minutes | What it is, how it works, why it can run alone |
| Setting up SuperSEO | `videos/setup.json` | about 6 minutes | From sign-in to a platform that runs alone |
| Using SuperSEO | `videos/using-a.json`, `videos/using-b.json` | about 13 minutes | A day, a week, a product, a campaign, the numbers, the agents |

## 1. What is true, and how to stay true

SuperSEO is a **design**. Nothing is built. The repository holds the design chapters
(`docs/design/00` to `28`) and the mockups (`mockups/`). The screens are mockups filled with
**sample data**: a made-up week at a small software company, Codonic, on Tuesday 12 January
2027, with three products (MrFix, Pad, hopsesh). The people (Dana Reyes, Omar Haddad, Lin Wei,
Sam Okafor) are invented. `mockups/kit/WORLD.md` is the law for every sample fact.

Rules. They are not negotiable.

1. **Say only what a screen shows or a chapter says.** Before you write a sentence, find it:
   on the screen (`python3 mockups/tools/screen_text.py <Name>`) or in a chapter
   (`docs/design/`). If you cannot find it, do not say it.
2. **Every number you say or show is on the screen that is in view**, and you say it is
   sample data wherever a viewer could take it for a result. Never say the platform "has"
   achieved anything. Sample numbers are examples of how a result is shown.
3. **Never say or imply it is built, live, tested or used.** Describe the design in the
   present tense ("the platform holds the draft"), after the opening has said that this is a
   design. Each film and the deck say so near the start and again at the end.
4. **Do not promise outcomes** (rankings, traffic, sales). The design itself refuses to: it
   shows samples with ranges, and counts.
5. **Where the design says "Proposed", do not present it as settled detail that was tested.**
   You may describe it as how it is designed.
6. No legal claims, and no talk of law at all.
7. No other product's name as a comparison. Do not mention InAction, NimerPay or NimerPAM.
   Hetzner, Postgres and the other parts of the stack may be named: they are in chapter 00.
8. Do not name the owner. Speak to "you".
9. The word "runway" is never used. Screens say "Runs alone until" and "First stop".

## 2. The story in one paragraph

Getting a product found is six different jobs: web search, what AI assistants answer, app
stores, the repository, communities, and email. SuperSEO runs one loop for each product:
understand, plan, campaigns, a daily queue, follow through, measure, revise. Agents do the
work. A person approves what leaves in their name: one item at a time, or once for a scope
(a standing approval). Inside what was approved the platform works for days with nobody
there, stops itself when something goes wrong, and reaches the person when it needs them.
Everything a button does, a coding agent can do through the MCP connector, except a short
list of things only a person does. The person is a captain, not a crew member.

## 3. How it works: the facts to explain (each with its home)

- **Seven rules** (`00-overview.md` §1): routes are the only way in; agents stage and a person
  approves the item or its scope; read through the cheapest honest door (API, then plain
  fetching, then the browser); everything is recorded and the level decides what is shown;
  the database enforces tenancy; secrets are write-only; numbers carry their source.
- **Services** (`00` §3, `FlowArchitecture`): `api` (routes, `/mcp`, event hub), `admin api`,
  `worker` (agent runs, collectors, mail, notifier, timers), `browser broker`, `runner` on the
  customer's machine, PostgreSQL with row-level security, Redis, R2, model providers behind
  one interface (Anthropic and Gemini first).
- **The loop** (`07-blueprint.md` §3, `FlowLoop`): seven stages. Understand and Plan at
  registration and at each 28-day reading; Campaigns, Daily queue and Follow through every
  day; Measure and Revise on 28-day windows.
- **The agents** (`22-agent-specs.md`, screen `Agents`): the Orchestrator, one supervisor per
  product, and the specialists: Learner, Researcher, Auditor, Planner, Listener, Drafter,
  Reviewer, Outreach, Sorter, Analyst, Operator.
- **The eight checks on every draft, in order** (`23-guardrail-catalog.md` §2, screen
  `Draft`): text tier, fact sheet, never say, mechanical rules, rulebook, pacing, near
  duplicate, Reviewer.
- **The release rule** (`23` §12): nothing leaves in a person's name unless a person approved
  that exact item, or a standing approval whose scope it is inside. An approval is bound to
  the exact text and list (a fingerprint). A change asks again.
- **Standing approvals** (`28-running-alone.md` §2, screens `StandingApprovals`,
  `StandingApprovalDetail`, `FlowRunsAlone`): one product, one kind of text, one place, one
  account, caps, a budget, an end date (28 days by default, 90 at most). Inside it an item
  leaves by itself only when all eight checks pass, a second reader (a model from the other
  provider, with a clean context) agrees, and the caps and budget have room. Eight trips
  pause it. Only a person resumes it. Agents can never give, renew or resume one.
- **Decisions that do not wait for ever** (`28` §4): an undoable decision is taken after a
  wait (24 hours by default) and listed under "Decided without you" with Undo. Facts are
  never confirmed by default.
- **By-hand sites** (`28` §3): Reddit, Hacker News, X replies and Product Hunt stay by hand,
  as optional work that blocks nothing.
- **Routes of a post** (`04-connections-and-browser.md` §4, `13`): API, Browser, By hand,
  Pull request. **Text tiers**: Brief only, Assisted draft, Draft ok. Both come from the
  rulebook, never from an agent.
- **The browser** (`04` §7, `FlowBrowser`): signed-in sessions on a runner on your own
  machine and in the cloud; a vault with write-only secrets; sign-in codes typed by the
  broker (`28` §5); hand-offs to a person for SMS codes and CAPTCHAs.
- **Runs alone until** (`28` §6): each product has a date, and the organization shows its
  first stop and the date from which every product has something stopped.
- **Notices** (`28` §8, `05-apps.md` §6, `FlowNotice`, screens `Notifications`, `EmailStop`,
  `EmailNeedsYou`, `EmailDigest`): three strengths, `stop`, `needs_you`, `fyi`; in the app, by
  push, by email; nudges; a backup person; nothing is approved from an email.
- **Measurement** (`15-measurement.md`, `07` §7): 28-day windows; every value with source,
  date and raw response; AI answers and ranks as samples with a range (8 runs of each prompt
  on each engine); small numbers as counts.
- **MCP and parity** (`01-operations-and-mcp.md`, `20-operation-catalog.md`, screens
  `Operations`, `AgentLogins`, `OAuthApprove`, `AgentShowing`, `ShowTheCall`): 482 operations
  in the main app, 452 of them callable by a coding agent, 30 named exceptions; three call
  tools split by effect (`superseo_read`, `superseo_write`, `superseo_act`) plus workflow
  tools; an agent shows its work in the page.
- **What it never does** (`07` §8): the full table.
- **Hosting for the internal phase** (`00` §6): one Hetzner server with Docker Compose, a
  runner on the owner's Mac mini, R2 for files, `superseo.codonic.dev`.
- **The build order** (`06-phases.md`): phases 0 to 5 and beyond.

## 4. The voice

- Plain and exact. Short sentences. Second person. No hype words (no "revolutionary",
  "seamless", "powerful", "game-changing", "supercharge", "unlock").
- Say how a thing works, then why it is built that way. A technical viewer wants the
  mechanism: what is stored, who may call it, what stops it.
- Use the design's own words, as the screens spell them: standing approval, Runs alone until,
  First stop, went out by itself, decided without you, by hand, hand-off, fact sheet,
  never-say list, text tier, route, rulebook, venue, placement, second reader.
- Narration is written to be spoken. Write numbers and dates as a voice should read them:
  "Monday the first of February", "thirty-eight cents", "22 percent", "482 operations".
  No slashes, arrows, brackets or code in narration. Put code and names on the screen.
- Do not read the screen aloud. Say what it means and how it works while the camera shows it.

## 5. How a film is written

A film is `videos/<id>.json`: a list of **beats**. One beat is one to three sentences of
narration and one thing to look at. The camera moves when the beat changes, so cut a beat
where the eye should move.

```json
{
 "title": "Setting up",
 "file": "superseo-setup",
 "beats": [
  {"id": "s01", "chapter": "", "hold": 4,
   "v": {"kind": "title", "bare": true, "eyebrow": "A film from the design",
         "title": "Setting up <em>SuperSEO</em>", "sub": "From sign-in to a platform that runs alone."}},
  {"id": "s02", "chapter": "Register", "caption": "Paste what exists. The <i>Learner</i> proposes the rest",
   "say": "Registering a product starts with what already exists.",
   "v": {"kind": "screen", "screen": "Onboard1Register", "focus": "top"}},
  {"id": "s03", "chapter": "Register", "caption": "...", "say": "...",
   "v": {"kind": "screen", "screen": "Onboard1Register",
         "focus": {"text": "What exists", "closest": ".card"},
         "marks": [{"text": "Paste a link, or several at once", "up": 1}]}}
 ]
}
```

Every beat: `id` (unique, a letter and a number), `chapter` (shown in the bar), `caption` (one
line under the picture, at most 70 characters, a statement, not the narration again; `<em>`
turns one or two words magenta, the colour of "a person is needed"; `<i>` turns them blue, the
colour of an agent), `say` (the narration, 8 to 40 words; leave it out for a silent card and
give `hold` in seconds), and `v`, the picture:

| `v.kind` | Fields | Use |
|---|---|---|
| `screen` | `screen` (a mockup's name), `focus` (where the camera looks), `marks` (parts to light, the rest dims), `pan` (true: travel down a tall focus during the beat) | A real mockup. Flow diagrams are mockups too (`FlowLoop`, ...) |
| `title` | `eyebrow`, `title`, `sub`, `bare` (hide the bar), `size: "mid"` | The opening, a chapter card, the close |
| `cards` | `key`, `eyebrow`, `title`, `cols`, `cards: [{k, t, d, c}]`, `show` (how many are visible), `hot` (which one is lit; a number or a list) | A list that builds: the checks, the rules. Beats that share a `key` are one picture: repeat only `kind`, `key`, `show`, `hot` |
| `code` | `key`, `eyebrow`, `title`, `code: [lines]` (spans `k s c m w i` colour a line), `notes: [{k, t}]`, `show`, `notes_show` | A call or a record, line by line |
| `phones` | `key`, `eyebrow`, `title`, `phones: [{screen, label}]`, `show`, `hot`, `notes: [html]`, `notes_show` | Phone screens side by side |

A target (`focus`, or one of `marks`) is one of: `"top"`; `"full"`; `{"text": "words on the
screen", "nth": 0, "closest": ".card", "up": 0, "pad": 10}` (the smallest element holding
that text, then its nearest `.card`, or `up` parents); `{"sel": ".kpis", "nth": 0}`;
`{"rect": [x, y, w, h]}` in the mockup's own pixels; or a list of targets (the box around
them). `within` narrows a match to inside the card that holds another text.

Consecutive beats on the same screen are one shot: the camera glides between them. A new
screen cross-fades. Keep three to six beats on a screen that deserves it, and one on a screen
that only needs a glance.

Tools, run from `pitch/`:

```
python3 ../mockups/tools/screen_text.py <Name>          a screen as text
node engine/locate.mjs <Name> --cards                   the blocks of a screen, with their boxes
node engine/locate.mjs <Name> '{"text":"..."}'          where one target lands
node engine/render.mjs <id> --check                     every target of a film, and problems
node engine/render.mjs <id> --draft --stills b:s07,b:s12   stills of beats, to look at (out/stills/<id>/)
```

A focus should be at least about 500 wide and no taller than about 650 at the camera's
widest, or the camera cannot show it whole: use `pan` for a tall part, or split it into two
beats. A mark that is the whole focus is pointless: mark a part inside a wider focus.
Look at your stills. A beat whose picture does not show what the sentence is about is wrong.

## 6. Pronunciation

`videos/pronounce.json` replaces words before they are sent to the voice (SuperSEO, MrFix,
hopsesh). Add a `tts` field to a beat to give the voice a different spelling than `say`.
