from core import Diagram

def build():
    CW, GAP, N = 216, 56, 8
    X0 = 88
    xs = [X0 + i * (CW + GAP) for i in range(N)]
    right = xs[-1] + CW
    W = right + 88
    L1 = 200                      # lane 1 top
    y1 = L1 + 92                  # stage cards
    strip = y1 - 48               # the way back runs here
    SH = 84
    l1b = y1 + SH + 24
    L2 = l1b + 16
    y2 = L2 + 44
    H2 = 120
    l2b = y2 + H2 + 24
    L3 = l2b + 16
    y3 = L3 + 44
    H3 = 84
    l3b = y3 + H3 + 24
    H = l3b + 48 + 64
    d = Diagram("FlowLoop", "The loop: from a product to its results and back",
                "Each product has one supervisor. It turns this loop for days without a person, starts a subagent for each separable job, and records the result. A person has the last word in six of the seven stages.",
                "How the work moves", 1, W, H, source="Design 07 Blueprint · section 3 · Design 03 Agents · sections 2, 3 and 6 · Design 28 Running alone · sections 2 and 4")
    lw = right + 24 - 64
    d.lane(64, L1, lw, l1b - L1, "The loop · one per product, turned by its supervisor")
    d.lane(64, L2, lw, l2b - L2, "What each stage produces")
    d.lane(64, L3, lw, l3b - L3, "Where a person decides")
    d.label("With no answer in 24 hours, a<br>decision that can be undone is<br>taken as recommended. What<br>cannot be undone keeps waiting", xs[0], y3 + 10, CW, kind="note", align="left", lines=4)

    E = '<span class="eyebrow">{}</span>'
    d.card("reg", xs[0], y1, CW, SH, "person", [E.format("Once"), "<b>Register the product</b>", "its links and repository"], name="Register the product")
    stages = [("und", "Understand", "Learner, Researcher, Auditor"), ("plan", "Plan", "Planner"), ("camp", "Campaigns", "Supervisor"),
              ("queue", "Daily queue", "Listener, Drafter, Reviewer"), ("follow", "Follow through", "Sender, Listener, Sorter"),
              ("meas", "Measure", "Collectors, then Analyst"), ("rev", "Revise", "Analyst, then supervisor")]
    when = ["each reading", "each reading", "every day", "every day", "every day", "28-day windows", "28-day windows"]
    for i, (cid, name, who) in enumerate(stages):
        d.card(cid, xs[i + 1], y1, CW, SH, "agent", [E.format(f"{i + 1} · {when[i]}"), f"<b>{name}</b>", who], name=name)
    outs = {
        "und": ["<b>Product profile</b>", "and its type, with open", "questions sent to the", "person in a chat thread"],
        "plan": ["<b>Plan items</b>", "each with a decision", "record the person can", "dispute"],
        "camp": ["<b>Campaigns</b>", "one per audience: places,", "tasks and a schedule that", "respects gates and lead", "times"],
        "queue": ["<b>Today’s tasks</b>", "each with its draft or", "brief, the place’s rules", "and where to post"],
        "follow": ["<b>What went out</b>", "reminders for what did", "not, a check that each", "post is live, replies"],
        "meas": ["<b>Insights</b>", "from the collectors, at", "28-day windows, counting", "mechanisms first when", "numbers are small"],
        "rev": ["<b>Proposed revisions</b>", "changes to a campaign,", "waiting for a yes or a no"],
    }
    for i, (cid, name, who) in enumerate(stages):
        d.card("o_" + cid, xs[i + 1], y2, CW, H2, "stored", outs[cid], name=outs[cid][0])
        d.edge(cid, "o_" + cid, "b", "t", color="agent", say=f"From {name} to what it produces")
    people = {
        "und": ["<b>Answers the questions</b>", "and confirms the profile", "and the facts"],
        "plan": ["<b>Accepts or disputes</b>", "each plan item, and sets", "the weekly effort"],
        "camp": ["<b>Confirms each audience</b>", "and its places. Connects", "what the plan needs"],
        "queue": ["<b>Approves the text</b>", "exactly as it goes out, or", "gives a standing approval"],
        "follow": ["<b>Posts what goes by hand</b>", "and says so. Releases the", "drafted replies"],
        "rev": ["<b>Accepts or rejects</b>", "each revision. Pins or", "vetoes a tactic"],
    }
    for i, (cid, name, who) in enumerate(stages):
        if cid in people:
            d.card("p_" + cid, xs[i + 1], y3, CW, H3, "person", people[cid])
            d.edge("o_" + cid, "p_" + cid, "b", "t", say=f"From what {name} produces to the person who decides")
    d.edge("reg", "und", color="person")
    ids = [s[0] for s in stages]
    for a, b in zip(ids, ids[1:]):
        d.edge(a, b, color="agent")
    d.edge("rev", "plan", "t", "t", mid=strip, color="agent", label="back to Plan, at each 28-day reading. The supervisor applies an accepted revision to its campaign",
           lseg=1, say="From Revise back to Plan")
    return d
