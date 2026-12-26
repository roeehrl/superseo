#!/usr/bin/env python3
"""The pitch film. Run it to write pitch.json."""
import json, pathlib

B = []
def beat(id, chapter, caption, say, v, **kw):
    b = {"id": id, "chapter": chapter}
    if caption: b["caption"] = caption
    if say: b["say"] = say
    b.update(kw); b["v"] = v
    B.append(b)
def scr(screen, focus="top", marks=None, **kw):
    v = {"kind": "screen", "screen": screen, "focus": focus}
    if marks: v["marks"] = marks
    v.update(kw); return v
T = lambda s, **k: dict({"text": s}, **k)
card = lambda s, **k: dict({"text": s, "closest": ".card"}, **k)

# ------------------------------------------------------------------ opening
beat("p01", "", None,
     "This is SuperSEO. It gets a company's products found: in web search, in the answers of AI assistants, in the app stores, on GitHub, in communities, and by email.",
     {"kind": "title", "bare": True, "eyebrow": "A pitch, from the design",
      "title": "Your products get <em>found</em>.",
      "sub": "Search, AI answers, app stores, open source, communities and email outreach. Agents do the work, inside what you approved."},
     tail=0.6)
beat("p02", "", None,
     "What you are about to see is a design. Every screen is a mockup, filled with sample data from a made-up week at a small software company. Nothing here is built yet.",
     {"kind": "title", "bare": True, "size": "mid", "eyebrow": "Before anything else",
      "title": "This is a <em>design</em>.",
      "sub": "Every screen is a mockup with sample data: a made-up week at a small software company. Nothing is built yet."},
     tail=0.7)

SIX = [
 {"k": "Search", "t": "A person typed a need", "d": "and reached the product's own page."},
 {"k": "AI answers", "t": "An assistant names it", "d": "when asked a question that does not name it."},
 {"k": "Stores", "t": "The listing was seen", "d": "by a person searching or browsing the store, who installed."},
 {"k": "Open source", "t": "A developer found the repository", "d": "could run the project, and came back."},
 {"k": "Communities", "t": "The maker's own words were read", "d": "in a conversation where the product fits."},
 {"k": "Email outreach", "t": "A chosen person replied", "d": "No opens are counted: there is no tracking pixel."},
]
beat("p03", "The problem", "Getting found is six jobs, and found means something else in each",
     "Getting found is six different jobs, and found means something different in each. In search, a person typed a need and reached your page. In AI answers, an assistant named you without being asked about you.",
     {"kind": "cards", "key": "six", "eyebrow": "What found means", "title": "Six surfaces, six different jobs", "cols": 3, "cards": SIX, "show": 6, "hot": [0, 1]})
beat("p04", "The problem", "Getting found is six jobs, and found means something else in each",
     "In a store, someone saw the listing and installed. On GitHub, a developer could run the project and came back. In a community, someone read the maker's own words. And in outreach, a chosen person replied.",
     {"kind": "cards", "key": "six", "show": 6, "hot": [2, 3, 4, 5]})

# ------------------------------------------------------------------ the loop
beat("p05", "The loop", "One loop for every product, turned by its <i>supervisor</i>",
     "SuperSEO runs one loop for every product, turned by an agent called that product's supervisor.",
     scr("FlowLoop", "full"))
beat("p06", "The loop", "Understand, plan, campaigns",
     "It learns the product from its links and its repository. It plans from a playbook for that type of product. And it groups the work into campaigns, one per audience.",
     scr("FlowLoop", {"rect": [60, 180, 1190, 610]}))
beat("p07", "The loop", "A daily queue, follow-through, and 28-day windows",
     "Every day it works a queue and follows through on what went out. On twenty-eight day windows it measures, and proposes revisions back into the plan.",
     scr("FlowLoop", {"rect": [1100, 180, 1150, 610]}))
beat("p08", "The loop", "A person has the last word in <em>six of the seven</em> stages",
     "Blue is an agent acting. Magenta is a person. A person has the last word in six of the seven stages, and a decision that can be undone does not wait for ever.",
     scr("FlowLoop", "full", marks=[{"rect": [60, 640, 2180, 130]}]))

# ------------------------------------------------------------------ how it is built
beat("p09", "How it is built", "Routes are the only way in",
     "Underneath is one rule: routes are the only way in. The app, a coding agent through the MCP connector, and the platform's own agents all call the same API routes, each as an identified caller.",
     scr("FlowArchitecture", "full"))
beat("p10", "How it is built", "One pipeline: roles, limits and the audit log are written once",
     "So roles, limits and the audit log are written once, in one pipeline. An agent's tool call is a route call as that agent. And in Postgres, every row belongs to one organization.",
     scr("FlowArchitecture", {"rect": [40, 420, 1300, 520]}, marks=[T("the main routes, each through", up=1), T("every row belongs to one", up=1)]))
beat("p11", "How it is built", "One <i>supervisor</i> per product, with specialists under it",
     "One supervisor per product runs the loop, with specialists under it: a learner, a planner, a listener, a drafter, a reviewer, an analyst. Every run records its steps, its time and its cost.",
     scr("Agents", {"rect": [259, 326, 1167, 700]}))
beat("p12", "How it is built", "No agent can approve anything",
     "And no agent can approve anything. What an agent prepares leaves under your yes.",
     scr("Agents", [{"sel": ".pagehead"}, {"sel": ".kpis"}], marks=[{"sel": ".pagehead"}]))

# ------------------------------------------------------------------ the release rule
beat("p13", "The release rule", "Eight checks on every draft, in a fixed order",
     "Every draft passes eight checks, in a fixed order, before it can leave. The text tier, the fact sheet, the never-say list, mechanical rules, the place's own rulebook, pacing, near duplicates, and a reviewer model.",
     scr("Draft", {"rect": [259, 281, 1167, 655]}, marks=[card("The eight checks, in order")]))
beat("p14", "The release rule", "Nothing goes out that is not on the <em>fact sheet</em>",
     "Here, check two stopped on one phrase: cuts review time in half. That claim is not on the product's fact sheet, so it cannot go out, whoever wrote it.",
     scr("Draft", card("The post"), marks=[T("The fact sheet check stopped on", up=3)]))
beat("p15", "The release rule", "Your yes is bound to the exact text and the exact list",
     "Then a person says yes. The request shows exactly what would go out, and the yes is bound to that text and that list by a fingerprint. If either changes, it asks again.",
     scr("Approvals", [{"sel": ".pagehead"}, card("Email sequence to 38 more Nordic architecture studios")], marks=[card("Email sequence to 38 more Nordic architecture studios")]))

# ------------------------------------------------------------------ running alone
beat("p16", "Running alone", "A <em>standing approval</em>: a scope, approved once",
     "Approving every single item would turn you into a babysitter. So you can approve a scope once: one product, one kind of text, one account, with caps, a budget and an end date.",
     scr("StandingApprovalDetail", [{"sel": ".pagehead"}, card("In one sentence")], marks=[card("In one sentence")]))
beat("p17", "Running alone", "Inside it, a text leaves by itself. Outside it, it waits for you",
     "Inside the scope, a text that passes all eight checks, and a second reader from the other model provider, goes out by itself. Anything outside it still waits for your yes.",
     scr("StandingApprovalDetail", card("Who qualifies"), marks=[T("Inside it", nth=1, up=2), T("Outside it: still a yes each time", up=2)]))
beat("p18", "Running alone", "The release step is code. No agent can give an approval",
     "The release step is plain code, not a model's judgment. It checks six things: the scope, the eight checks, the second reader, the caps and the budget, breakpoints, and who wrote the text.",
     scr("FlowRunsAlone", {"rect": [70, 450, 1760, 560]}, marks=[T("The release step checks six things, by code", up=1)]))
beat("p19", "Running alone", "It stops itself. Only a <em>person</em> resumes it",
     "And it stops itself. A removed post, a complaint, a failing mailbox: eight such trips pause a standing approval. Only a person can resume it.",
     scr("FlowRunsAlone", {"rect": [1560, 190, 1000, 640]}, marks=[T("One of eight trips", up=1), T("Only a person resumes it", up=1)]))
beat("p20", "Running alone", "The home screen leads with one line: until when it runs alone",
     "So the home screen leads with one line: until when the platform runs alone. In this sample, Monday the first of February, with a first stop this Thursday.",
     scr("Main", [{"sel": ".pagehead"}, card("Runs alone until")], marks=[{"sel": ".pagehead"}]))
beat("p21", "Running alone", "Each product has its own date, and a <em>first stop</em>",
     "Each product has its own date. The magenta dot is the first stop: the first thing that will wait for a person, unless you approve it before then.",
     scr("Main", card("Runs alone until")))
beat("p22", "Running alone", "What went out by itself, and what was decided without you",
     "Below it: what went out by itself, twenty items since Monday the fourth in this sample. And what was decided without you after a day with no answer, each with an undo.",
     scr("Main", [card("Went out by itself"), card("Decided without you")], marks=[card("Went out by itself"), card("Decided without you")]))
beat("p23", "Running alone", "Nine things are yours, and none of them stops the rest",
     "Then your queue. Nine things are yours here, and none of them stops the rest.",
     scr("Main", {"rect": [259, 1012, 1167, 560]}))

# ------------------------------------------------------------------ using it
beat("p24", "Using it", "Setup: paste what exists",
     "Setting up a product takes five steps. You paste what exists: a site, a repository, a store listing, a package page.",
     scr("Onboard1Register", {"rect": [118, 80, 1204, 640]}, marks=[card("What exists")]))
beat("p25", "Using it", "The <i>Learner</i> reads it and proposes a profile",
     "An agent called the Learner reads it, and proposes what the product is. Here it read forty-one pages and files in six minutes.",
     scr("Onboard3Profile", {"rect": [118, 80, 1204, 650]}, marks=[card("Read by the Learner")]))
beat("p26", "Using it", "You confirm the facts. Agents may claim only what is on the sheet",
     "Every fact it found carries where it was read. You confirm them, and from then on agents may only claim what is on that sheet.",
     scr("Onboard3Profile", card("Facts found")))
beat("p27", "Using it", "The first plan says what it asks of you",
     "Then the first plan. In this sample, fifteen items on four surfaces, and it says what it asks of you: about forty minutes a week.",
     scr("Onboard4Plan", {"rect": [118, 80, 1204, 560]}, marks=[card("What the plan asks of you")]))
beat("p28", "Using it", "A product's page: one bearing for each way it is found",
     "Each product gets a page that shows how it is found. One bearing for each way people arrive, this window against the one before.",
     scr("ProductOverview", card("Exposure rose")))
beat("p29", "Using it", "AI answers: a sample with a range, never a rank",
     "AI answers are measured as a sample with a range, never as a rank. Each prompt is run eight times on each engine, because the same prompt gives a different answer each time.",
     scr("ProductAIAnswers", {"sel": ".card.contours"}))
beat("p30", "Using it", "One sitting a week, about fifteen minutes",
     "Your one fixed sitting is a weekly review of about fifteen minutes. Read what left, undo what you would have decided differently, and let it run again.",
     scr("WeeklyReview", [{"sel": ".pagehead"}, card("The sitting, in order")]))
beat("p31", "Using it", "When it needs you, it reaches you, and it <em>nudges</em>",
     "And when it needs you, it reaches you: in the app, by push and by email, at three strengths. A stop repeats until someone acts, and after four hours it also goes to a backup person.",
     scr("EmailStop", {"rect": [0, 0, 1080, 493]}))

# ------------------------------------------------------------------ agent native
beat("p32", "Agent native", "Everything a button does, an <i>agent</i> can do",
     "Everything a button does, an agent can do. The catalog in this design has 482 operations, and a coding agent can call 452 of them through the MCP connector.",
     scr("Operations", {"rect": [259, 79, 1167, 658]}, marks=[{"sel": ".pagehead"}, card("Parity")]))
beat("p33", "Agent native", "Thirty named exceptions: what only a person does",
     "The other thirty are named exceptions, things only a person does: giving an approval, connecting an account, entering a secret.",
     scr("Operations", {"rect": [259, 79, 1167, 658]}, marks=[card("The named exceptions")]))
beat("p34", "Agent native", "A coding agent shows its work in the page",
     "And when your coding agent works, it shows its work in the page. Here it replaced the flagged claim with a confirmed fact, saved a new version, and left the request for approval to you.",
     scr("AgentShowing", {"rect": [0, 0, 1440, 650]}, marks=[{"sel": ".agentbar"}, {"sel": ".pagehead"}]))

# ------------------------------------------------------------------ never
NEVER = [
 {"k": "Never", "c": "p", "t": "Sends in your name without your yes", "d": "That exact item, or a standing approval it is inside."},
 {"k": "Never", "c": "p", "t": "Takes an approval from an agent", "d": "Not from a prompt inside a coding agent, and not from a script."},
 {"k": "Never", "c": "p", "t": "Invents a claim", "d": "No testimonial, rating, download count, customer or quote."},
 {"k": "Never", "t": "Reads back a secret", "d": "No one reads back a key, a password or a cookie."},
 {"k": "Never", "t": "Shows one rank as a fact", "d": "Samples with a range are the only stored form."},
 {"k": "Never", "t": "Writes text addressed to AI models", "d": "Not in a page, a link, a file or a button."},
]
beat("p35", "What it never does", "Rules that cannot be switched off",
     "Some things it never does. It never sends in your name without your yes. It never takes an approval from an agent. It never invents a claim, a rating or a quote.",
     {"kind": "cards", "key": "never", "eyebrow": "By design", "title": "What it never does", "cols": 3, "cards": NEVER, "show": 6, "hot": [0, 1, 2]})
beat("p36", "What it never does", "Rules that cannot be switched off",
     "It never reads back a secret. It never shows one rank as a fact. And it never writes text addressed to AI models.",
     {"kind": "cards", "key": "never", "show": 6, "hot": [3, 4, 5]})

# ------------------------------------------------------------------ close
beat("p37", "", None,
     "The design goal fits in one sentence. You are a captain, not a crew member. You set the course about once a week. The platform works for days, stops itself when something is wrong, and reaches you when it needs you.",
     {"kind": "title", "bare": True, "eyebrow": "The goal",
      "title": "A <em>captain</em>, not a crew member.",
      "sub": "You set the course about once a week. The platform works for days, stops itself when something is wrong, and reaches you when it needs you."},
     tail=0.7)
beat("p38", "", None,
     "That is SuperSEO, as designed. Nothing is built yet. The deck walks through setup, a product, a campaign and a day. Two more films cover setting up, and using it in depth.",
     {"kind": "title", "bare": True, "size": "mid", "eyebrow": "As designed",
      "title": "Nothing is built yet.",
      "sub": "The deck walks through setup, a product, a campaign and a day. Two more films cover setting up, and using it in depth."},
     tail=1.6)

out = {"title": "The pitch", "file": "superseo-pitch", "beats": B}
pathlib.Path(__file__).with_name("pitch.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
print(len(B), "beats")
