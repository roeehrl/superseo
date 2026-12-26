from core import Diagram

M = '<span class="mono">{}</span>'

def build():
    CW, CH, G, X0 = 240, 104, 72, 88
    P = CW + G
    xs = [X0 + i * P for i in range(8)]
    right = xs[7] + CW
    W = right + 88
    L1 = 200                      # the standing approval
    y1 = L1 + 92
    strip = y1 - 48               # the way back to active runs here
    l1b = y1 + CH + 24
    L2 = l1b + 16                 # one item
    yc = L2 + 44                  # the conditions, above the decision
    CCW, CCH = 496, 160
    DH = 136
    yd = yc + CCH + 48
    cy = yd + DH // 2
    ya = cy - CH // 2
    yb = yd + DH + 56             # under the decision: the request, and the notices
    l2b = yb + CH + 24
    H = l2b + 48 + 64
    d = Diagram("FlowRunsAlone", "Running alone: a standing approval, and how it stops",
                "A person approves a scope once. Inside it, a text that passes every check and the second reader leaves with nobody there. The standing approval pauses itself when something goes wrong, and it always ends.",
                "How the work moves", 5, W, H,
                source="Design 28 Running alone · sections 1, 2 and 8 · decision D59")
    lw = right + 24 - 64
    d.lane(64, L1, lw, l1b - L1, "The standing approval · given once by a person, resumed only by a person")
    d.lane(64, L2, lw, l2b - L2, "One item, with nobody there · the release step is code, and no agent can give an approval")

    # ---- the standing approval
    d.card("prop", xs[0], y1, CW, CH, "agent", ["<b>One is proposed</b>", "by a member, or the supervisor", "once a person has approved the", "same kind of item several times"])
    d.card("give", xs[1], y1, CW, CH, "person", ["<b>A person gives it</b>", "on the approval page, seeing its", "scope, its caps and three real", "example drafts. No agent can"])
    d.card("sa", xs[2], y1, CW, CH, "stored", ["<b>The standing approval</b>", "one product, one place and", "account, one kind of text, its", "caps, its budget and an end date"])
    d.card("end", xs[3], y1, CW, CH, "refused", ["<b>It always ends</b>", "after 28 days by default, 90 at", "most. The person is told 3 days", "before. Only a person renews it"])
    d.card("resume", xs[5], y1, CW, CH, "person", ["<b>Only a person resumes it</b>", "whoever may approve. Any caller", "may pause it, end it or make it", "stricter. No agent can resume it"])
    d.card("stopn", xs[6], y1, CW, CH, "platform", ["<b>A " + M.format("stop") + " notice</b>", "in the app, a push and an email,", "at once and through quiet hours.", "It nudges until someone acts"], name="A stop notice")
    d.card("pause", xs[7], y1, CW, CH, "refused", ["<b>The standing approval</b>", "<b>pauses itself</b>", "nothing more leaves under it.", "What comes next waits for a yes"], name="The standing approval pauses itself")
    d.edge("prop", "give", color="agent")
    d.edge("give", "sa", color="person")
    d.edge("sa", "end")
    d.edge("pause", "stopn", "l", "r")
    d.edge("stopn", "resume", "l", "r")
    d.edge("resume", "sa", "t", "t", mid=strip, color="person", label="resumed: it is active again", lseg=1,
           say="From Only a person resumes it back to The standing approval, which is active again")

    # ---- one item
    D = d.diamond("q", xs[4] + CW // 2, cy, CW, DH, ["Inside an active", "standing approval?"], name="the release step’s question")
    d.card("cond", D.cx - CCW // 2, yc, CCW, CCH, "platform", ["<b>The release step checks six things, by code</b>",
           "1 · A standing approval is active, and the item is inside its scope",
           "2 · All eight checks passed, and none was overridden",
           "3 · The second reader agreed",
           "4 · Its caps and its budget have room. A full cap waits for tomorrow",
           "5 · No breakpoint matches, and no pause is on",
           "6 · A platform writing agent or a member wrote the text"], name="The six conditions", left=True)
    d.card("task", xs[0], ya, CW, CH, "stored", ["<b>A task is due</b>", "a reply, a weekly note, a first", "email: with its place, account,", "route and text tier"])
    d.card("write", xs[1], ya, CW, CH, "agent", ["<b>The writing agent writes</b>", "the Drafter or the Outreach", "agent, under the platform’s own", "brief and from the fact sheet"])
    d.card("checks", xs[2], ya, CW, CH, "platform", ["<b>Eight checks</b>", "on every version, in order. All", "eight must pass, and none may", "have been overridden"])
    d.card("second", xs[3], ya, CW, CH, "agent", ["<b>The second reader</b>", "a model from the other provider", "than the writer’s, with a clean", "context. Not a ninth check"])
    d.card("row", xs[5], ya, CW, CH, "stored", ["<b>An approval row is written</b>", M.format("kind = standing") + ", the item’s", "own fingerprint, and nobody", "in " + M.format("decided_by")])
    d.card("leave", xs[6], ya, CW, CH, "platform", ["<b>It leaves by itself</b>", "the sender checks the hash, as", "for every release. Nobody had", "to be there"])
    d.card("after", xs[7], ya, CW, CH, "outside", ["<b>What happened after</b>", "the place and its moderators,", "the account, the people who", "answered, the mailbox, the facts"])
    TRH = 124
    d.card("trips", xs[7], yc + (CCH - TRH) // 2, CW, TRH, "platform", ["<b>One of eight trips</b>",
           M.format("removed") + " · " + M.format("account_warning"), M.format("complaint") + " · " + M.format("mail_health"),
           M.format("sent_back") + " · " + M.format("fact_changed"), M.format("rule_changed") + " · " + M.format("budget")])
    d.card("ask", xs[4], yb, CW, CH, "person", ["<b>An ordinary request</b>", "to a person, and it says why.", "The standing approval goes on", "for the next item"])
    d.card("needn", xs[5], yb, CW, CH, "platform", ["<b>A " + M.format("needs_you") + " notice</b>", "in the app at once, a push", "outside quiet hours, one nudge", "before it expires"], name="A needs_you notice")
    d.card("never", xs[2], yb, 2 * CW + G, CH, "refused", ["<b>Never under a standing approval</b>",
           "a billing change, deleting data, the start of a listing experiment,",
           "an answer to a complaint or a hostile message, the first use of a",
           "new account, what a breakpoint catches, text from a coding agent"])
    d.card("fyi", xs[6], yb, CW, CH, "platform", ["<b>A " + M.format("fyi") + " notice</b>", "in the app and in the digest.", "Never a push"], name="A fyi notice")

    d.edge("task", "write")
    d.edge("write", "checks", color="agent")
    d.edge("checks", "second")
    d.edge("second", "q", color="agent")
    d.edge("sa", "cond", "b", "l", label="what the release step holds it against", lseg=1,
           say="From The standing approval to The six conditions, which the item is held against")
    d.edge("cond", "q", "b", "t", dash=True, head=False, say="The six conditions, about the release step’s question")
    d.edge("q", "row", label="yes")
    d.edge("row", "leave")
    d.edge("leave", "after")
    d.edge("leave", "fyi", "b", "t")
    d.edge("q", "ask", "b", "t", label="no")
    d.edge("ask", "needn")
    d.edge("never", "ask", "r", "l", color="refused", dash=True, head=False, say="Never under a standing approval, about An ordinary request")
    d.edge("after", "trips", "t", "b", color="refused")
    d.edge("trips", "pause", "t", "b", color="refused")
    return d
