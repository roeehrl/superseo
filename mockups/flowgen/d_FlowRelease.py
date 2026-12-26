from core import Diagram

M = '<span class="mono">{}</span>'

def build():
    CW, CH, G, X0 = 256, 104, 80, 88
    P = CW + G
    xs = [X0 + i * P for i in range(6)]
    right = xs[5] + CW
    W = right + 88
    LA = 200
    ya, yb, yc = LA + 44, LA + 44 + 168, LA + 44 + 336
    lab = yc + CH + 24
    LC = lab + 16
    y0 = LC + 44                  # the second way to a yes: a standing approval
    y0c = y0 + 64
    y1 = y0 + 128 + 64
    y2 = y1 + CH + 64
    lcb = y2 + CH + 24
    H = lcb + 48 + 64
    d = Diagram("FlowRelease", "How a release happens",
                "The page, the platform’s agents and a person’s coding agent call the same routes. The operation’s release decides whether a call runs, needs a yes, or waits for a person.",
                "How the work moves", 4, W, H, source="Design 01 Operations and the MCP servers · sections 1, 3 and 4 · Design 21 State machines · the approval request · Design 28 Running alone · section 2")
    lw = right + 24 - 64
    d.lane(64, LA, lw, lab - LA, "Three kinds of caller, one pipeline")
    d.lane(64, LC, lw, lcb - LC, "Release " + "person" + " · what goes out in a person’s name, a billing change, deleting the organization’s data · for every caller alike", "tr")

    d.card("page", xs[0], ya, CW, CH, "person", ["<b>The page</b>", "a person, in the app or on the", "phone, with their own session"])
    d.card("pagent", xs[0], yb, CW, CH, "agent", ["<b>A platform agent</b>", "orchestrator, supervisor or", "subagent, called by the worker"])
    d.card("cagent", xs[0], yc, CW, CH, "agent", ["<b>A coding agent</b>", "an MCP client the person", "approved, at the lower of its", "level and the person’s role"])
    d.card("route", xs[1], yb, CW, CH, "platform", ["<b>One route, one pipeline</b>", "identify the caller, set the", "database session, check the role"])
    d.card("norole", xs[1], yc, CW, CH, "refused", ["<b>Refused</b>", "the role or level is too low, or", "agents never do this operation.", "It says why, and what to do next"], name="Refused by the role check")
    cy = yb + CH // 2
    d.diamond("rel", xs[2] + CW // 2, cy, 224, 128, ["The operation’s", "release"], name="the release decision")
    d.card("run0", xs[3], ya, CW, CH, "platform", ["<b>Runs</b>", M.format("READ") + " and ordinary " + M.format("WRITE")], name="Runs at once")
    d.diamond("conf", xs[3] + CW // 2, cy, 224, 128, [M.format("confirm: true"), "sent"], name="the confirm check")
    d.card("run1", xs[4], yb, CW, CH, "platform", ["<b>Runs</b>", M.format("DANGER") + " that stays inside the", "platform: deleting a product,", "pausing all agents"], name="Runs when confirmed")
    d.card("noconf", xs[3], yc, CW, CH, "refused", ["<b>Nothing runs</b>", "the answer is " + M.format("needs_confirm") + ",", "with what would happen", "and what it would cost"])
    d.card("tail", xs[5], ya, CW, CH, "platform", ["<b>Every call ends the same way</b>", "the answer is filtered by level,", "the audit row names the caller,", "the event is published"], name="the end of the pipeline")

    m = xs[0] + CW + G // 2
    d.edge("page", "route", "r", "l", fb=0.25, mid=m, color="person")
    d.edge("pagent", "route", "r", "l", color="agent")
    d.edge("cagent", "route", "r", "l", fb=0.75, mid=m, color="agent")
    d.edge("route", "norole", "b", "t", color="refused")
    d.edge("route", "rel")
    d.edge("rel", "run0", "t", "l", label=M.format("none"), lseg=1)
    d.edge("rel", "conf", "r", "l", label=M.format("confirm"))
    d.edge("conf", "run1", "r", "l", label="yes")
    d.edge("conf", "noconf", "b", "t", color="refused", label="no")
    d.edge("run0", "tail")
    d.edge("run1", "tail", "r", "b")

    d.card("req", xs[0], y1, CW, CH, "stored", ["<b>Stored as a request</b>", "the exact payload and its hash:", "place or recipient, account,", "route and final text"])
    d.card("pend", xs[1], y1, CW, CH, "platform", ["<b>The caller is answered</b>", M.format("pending_approval"), "with its id and a link"])
    d.card("appr", xs[2], y1, CW, CH, "person", ["<b>The person approves</b>", "in the app, from a notification", "or on the approval page, under", "their own signed-in session"])
    d.card("work", xs[3], y1, CW, CH, "platform", ["<b>The work runs</b>", "the sender checks the hash of", "what it is about to send"])
    d.card("event", xs[4], y1, CW, CH, "stored", ["<b>An event is written</b>", "in the same transaction,", "numbered per organization"])
    d.card("wait", xs[5], y1, CW, CH, "agent", ["<b>" + M.format("superseo_wait") + " returns</b>", "the state and the result.", "The open page updates too"], name="superseo_wait returns")
    d.card("exp", xs[0], y2, CW, CH, "refused", ["<b>Closed with nothing sent</b>", "sent back with a note, withdrawn,", "or expired: 7 days by default"])
    d.card("never", xs[2], y2, CW, CH, "refused", ["<b>Never an agent</b>", "an agent can bring the person", "to the request. Only a person", "gives a yes, of either kind"])
    d.card("hash", xs[3], y2, CW, CH, "refused", ["<b>Refused, and nothing is sent</b>", "if the hash differs. A changed", "draft needs a new approval"], name="Refused by the sender")
    d.diamond("inside", xs[2] + CW // 2, y0c, 224, 128, ["Inside an active", "standing approval?"], name="the standing approval check")
    d.card("under", xs[3], y0c - CH // 2, CW, CH, "platform", ["<b>It runs under that approval</b>", "an approval row is written by code.", "A coding agent is answered", M.format("released") + ", " + M.format("released_under")])
    d.edge("rel", "inside", "b", "t", label=M.format("person"), lt=0.42,
           say="From the release decision to the standing approval check, when the release is person")
    d.edge("inside", "req", "l", "t", label="no: not run yet, the call is stored and waits for a yes to this item", lseg=0,
           say="From the standing approval check to Stored as a request, when the item is inside none")
    d.edge("inside", "under", "r", "l", label="yes")
    d.edge("under", "work", "b", "t")
    d.edge("req", "pend")
    d.edge("pend", "appr")
    d.edge("appr", "work", color="person")
    d.edge("work", "event")
    d.edge("event", "wait")
    d.edge("req", "exp", "b", "t", color="refused")
    d.edge("never", "appr", "t", "b", color="refused", dash=True, head=False, say="Never an agent, about The person approves")
    d.edge("work", "hash", "b", "t", color="refused")
    return d
