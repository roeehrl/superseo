from core import Diagram

STEP = '<span class="eyebrow">{}</span>'

def build():
    CW, CH, G = 240, 104, 144
    X0 = 88
    xs = [X0 + i * (CW + G) for i in range(5)]
    right = xs[-1] + CW
    W = right + 88
    LA = 200
    ya = LA + 44
    lab = ya + CH + 24
    LR = lab + 16
    yr = LR + 44
    lrb = yr + CH + 24
    LP = lrb + 16
    yp = LP + 44
    lpb = yp + CH + 24
    H = lpb + 48 + 64
    d = Diagram("FlowOnboarding", "Registering a product",
                "Five steps for the person. Agents read and propose, the person confirms, and only then does the first daily queue appear. The last step offers starter standing approvals.",
                "How the work moves", 2, W, H, source="Design 07 Blueprint · section 3 · Design 03 Agents · sections 2 and 3 · Design 05 Apps · Design 28 Running alone · section 7")
    lw = right + 24 - 64
    d.lane(64, LA, lw, lab - LA, "The platform’s agents")
    d.lane(64, LR, lw, lrb - LR, "What is proposed and kept")
    d.lane(64, LP, lw, lpb - LP, "The person")

    d.card("reg", xs[0], yp, CW, CH, "person", [STEP.format("Step 1 · Register"), "<b>Pastes what exists</b>", "the site, the repository, the", "store pages and the product type"], name="Register")
    d.card("learn", xs[1], ya, CW, CH, "agent", [STEP.format("Step 2 · Learn"), "<b>The Learner reads</b>", "the links and the code. Each file", "read goes in the access log"], name="The Learner reads")
    d.card("prof", xs[1], yr, CW, CH, "stored", ["<b>A proposed profile</b>", "what it is, who it is for, its type,", "each fact with where it was read,", "and the questions still open"])
    d.card("conf", xs[1], yp, CW, CH, "person", [STEP.format("Step 3 · Confirm"), "<b>Confirms the profile</b>", "answers the questions, checks", "the facts and the never-say list"], name="Confirm the profile")
    d.card("planner", xs[2], ya, CW, CH, "agent", [STEP.format("Step 4 · Plan"), "<b>The Planner proposes</b>", "from the type’s playbook, once", "the audits and research are in"], name="The Planner proposes")
    d.card("plan", xs[2], yr, CW, CH, "stored", ["<b>The first plan</b>", "items by surface, each with its", "reason, its gate, its lead time", "and what it asks of the person"])
    d.card("acc", xs[2], yp, CW, CH, "person", ["<b>Accepts or disputes</b>", "each item, one by one"])
    d.card("needs", xs[3], yr, CW, CH, "stored", ["<b>Campaigns, and their needs</b>", "accepted items grouped by", "audience, and the connections", "their tasks need"])
    d.card("conn", xs[3], yp, CW, CH, "person", [STEP.format("Step 5 · Connect"), "<b>Confirms and connects</b>", "each audience and its places.", "No agent can connect for them"], name="Connect")
    d.card("alone", xs[4], yp, CW, CH, "person", [STEP.format("Step 5 · How much alone"), "<b>Chooses how much runs alone</b>", "starter standing approvals are", "offered, each with 3 examples"], name="Chooses how much runs alone")
    d.card("sup", xs[4], ya, CW, CH, "agent", ["<b>The supervisor builds</b>", "<b>the first daily queue</b>", "the Drafter prepares each task"], name="The supervisor builds the first daily queue")
    d.card("queue", xs[4], yr, CW, CH, "stored", ["<b>Today’s tasks</b>", "each with its draft or brief.", "A task that needs a missing", "connection waits"])

    g = lambda i, off=G // 2: xs[i] + CW + off          # an x inside the gap after column i
    d.edge("reg", "learn", "r", "l", mid=g(0), color="person", label="starts the run", lseg=2, lanchor="end", say="From Register to the Learner, which starts the learning run")
    d.edge("learn", "prof", "b", "t", color="agent")
    d.edge("prof", "conf", "b", "t")
    d.edge("conf", "planner", "r", "l", mid=g(1), color="person", label="confirmed", lseg=2, lanchor="end")
    d.edge("planner", "plan", "b", "t", color="agent")
    d.edge("plan", "acc", "b", "t")
    d.edge("acc", "planner", "r", "r", fa=1/3, mid=g(2, 48), color="person", dash=True, label="disputed, in a chat", lseg=2, lanchor="end", say="From Accepts or disputes back to the Planner, when an item is disputed")
    d.edge("acc", "needs", "r", "l", fa=2/3, mid=g(2, 96), color="person", label="accepted", lseg=2, lanchor="end")
    d.edge("needs", "conn", "b", "t")
    d.edge("conn", "sup", "r", "l", fa=1/3, mid=g(3), color="person", label="confirmed", lseg=2, lanchor="end")
    d.edge("conn", "alone", "r", "l", fa=2/3, fb=2/3, color="person", say="From Connect to Chooses how much runs alone, the end of step 5")
    d.edge("alone", "queue", "t", "b", color="person", label="what may leave by itself", lside="left",
           say="From Chooses how much runs alone to Today’s tasks, which may then leave by themselves inside a standing approval")
    d.edge("sup", "queue", "b", "t", color="agent")
    return d
