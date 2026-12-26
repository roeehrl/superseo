from core import Diagram

def build():
    CW, CH, G, X0 = 248, 104, 88, 88
    xs = [X0 + i * (CW + G) for i in range(6)]
    right = xs[5] + CW
    W = right + 88
    L1 = 200
    y1 = L1 + 92
    strip = y1 - 48
    l1b = y1 + CH + 44
    L2 = l1b + 16
    y2 = L2 + 44
    y3 = y2 + CH + 64
    l2b = y3 + CH + 24
    H = l2b + 48 + 64
    d = Diagram("FlowLearning", "How the platform learns",
                "What an organization’s results teach stays with it. Only a single, anonymous item can go further, and it must win a comparison and pass a person’s review first.",
                "How the system does it", 14, W, H, source="Design 16 Knowledge and learning · sections 7 and 9 to 11 · Design 03 Agents · section 9")
    lw = right + 24 - 64
    d.lane(64, L1, lw, l1b - L1, "Inside one organization · always fully visible to it", "bl")
    d.lane(64, L2, lw, l2b - L2, "Across the platform · nothing here identifies an organization, and mailbox content is never used")

    d.card("results", xs[0], y1, CW, CH, "stored", ["<b>Results</b>", "judged on a 28-day window,", "one change to a page or", "listing at a time"])
    d.card("insight", xs[1], y1, CW, CH, "agent", ["<b>The Analyst writes an insight</b>", "what was noticed, with", "its evidence"])
    d.card("lesson", xs[2], y1, CW, CH, "stored", ["<b>A lesson in the ledger</b>", "proposed by the supervisor. A", "grader with a clean context", "checks it against the evidence"])
    d.card("member", xs[3], y1, CW, CH, "person", ["<b>A member accepts or rejects it</b>", "unless the organization chose", "to apply graded lessons at once"])
    d.card("applied", xs[4], y1, CW, CH, "platform", ["<b>Applied to its own layer</b>", "the organization’s own lessons", "and instructions. It can be", "rolled back"])
    d.card("next", xs[5], y1, CW, CH, "agent", ["<b>The next plans and drafts</b>", "use shared knowledge and the", "organization’s own layer. It can", "pin or veto a shared item"])
    d.edge("results", "insight")
    d.edge("insight", "lesson", color="agent")
    d.edge("lesson", "member")
    d.edge("member", "applied", color="person")
    d.edge("applied", "next")
    d.edge("next", "results", "t", "t", mid=strip, color="agent", label="their results are judged in the next window", lseg=1,
           say="From the next plans and drafts back to Results")

    d.card("web", xs[0], y2, CW, CH, "outside", ["<b>The open web</b>", "read with no sign-in and", "no private data"])
    d.card("research", xs[1], y2, CW, CH, "agent", ["<b>Continuous research</b>", "a scheduled Researcher run for", "each product type, and each", "dated change it must track"])
    d.card("prop", xs[2], y2, CW, CH, "platform", ["<b>Proposed for the platform</b>", "one item to add, edit, merge or", "retire, in the one queue into", "shared knowledge"])
    d.card("eval", xs[3], y2, CW, CH, "platform", ["<b>The evaluation gate</b>", "a change to what agents do", "runs beside the current version,", "and must win"])
    d.card("review", xs[4], y2, CW, CH, "person", ["<b>The admin’s knowledge review</b>", "with the diff, the evidence and", "the comparison in view. Approve", "is offered only after a win"])
    d.card("version", xs[5], y2, CW, CH, "stored", ["<b>A new version is live</b>", "of the item or the playbook. The", "plans it touches are told. Others", "see results only in aggregate"])
    d.card("edit", xs[2], y3, CW, CH, "person", ["<b>An admin’s own edit</b>", "goes through the same queue"])
    d.card("cases", xs[3], y3, CW, CH, "stored", ["<b>Saved cases</b>", "frozen inputs with what is", "expected. Never another", "customer’s run"])
    d.card("no", xs[4], y3, CW, CH, "refused", ["<b>Not accepted</b>", "closed with a reason, which", "goes back to where the", "proposal came from"])
    d.card("back", xs[5], y3, CW, CH, "person", ["<b>The way back</b>", "every item keeps its versions.", "The admin can put the previous", "one live again in one step"])
    d.edge("web", "research")
    d.edge("research", "prop", color="agent")
    d.edge("applied", "prop", "b", "t", mid=l1b + 8, label="a small fixed record with no name in it, once the lesson has held at one more reading", lseg=1,
           say="From Applied to its own layer to Proposed for the platform")
    d.edge("edit", "prop", "t", "b", color="person")
    d.edge("prop", "eval")
    d.edge("cases", "eval", "t", "b")
    d.edge("eval", "review", label="result")
    d.edge("review", "version", color="person", label="approved")
    d.edge("review", "no", "b", "t", color="refused", label="rejected")
    d.edge("version", "next", "t", "b", label="for its product type", lt=0.26, lside="left")
    d.edge("back", "version", "t", "b", color="person", dash=True, label="rollback")
    return d
