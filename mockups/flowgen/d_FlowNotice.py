from core import Diagram

M = '<span class="mono">{}</span>'

def build():
    CW, CH, X0 = 240, 104, 88
    gaps = [112, 72, 72, 72, 72, 104, 72]
    xs = [X0]
    for g in gaps:
        xs.append(xs[-1] + CW + g)
    right = xs[7] + CW
    W = right + 88
    WH = 84                                   # who is reached
    LS = 200                                  # stop
    ys = LS + 44
    yw = ys + CH + 56
    lsb = yw + WH + 24
    LN = lsb + 16                             # needs_you
    yn = LN + 44
    lnb = yn + CH + 24
    LF = lnb + 16                             # fyi
    DGH = 124
    yf = LF + 44 + (DGH - CH) // 2
    lfb = LF + 44 + DGH + 24
    H = lfb + 48 + 64
    d = Diagram("FlowNotice", "Reaching the person: notices and nudges",
                "One notifier sends notices in the app, by push and by email. How loud and how often depends on the urgency: a stop nudges until someone acts, a request asks once more, and the rest waits for the digest.",
                "How the work moves", 6, W, H,
                source="Design 28 Running alone · section 8")
    lx = xs[1] - 24
    lw = xs[5] + CW + 24 - lx
    d.lane(lx, LS, lw, lsb - LS, "Stop · the nudge ladder, and who it reaches")
    d.lane(lx, LN, lw, lnb - LN, "Needs you · a person’s yes is asked")
    d.lane(lx, LF, lw, lfb - LF, "For your information · never a push")

    # ---- the event and the notifier
    d.card("ev", xs[0], yn - CH - 64, CW, CH, "stored", ["<b>An event</b>", "on the event hub: something", "stopped, asks for a yes, or", "went out by itself"])
    d.card("nt", xs[0], yn, CW, CH, "platform", ["<b>The notifier</b>", "one for the app, push and email.", "The event’s rule gives urgency,", "channels, times and who is told"])
    d.edge("ev", "nt", "b", "t")

    # ---- stop
    d.card("stop", xs[1], ys, CW, CH, "refused", ["<b>" + M.format("stop") + "</b>", "work has stopped, or will within", "24 hours: a trip, a hand-off, a", "paused mailbox, a lost sign-in"], name="stop")
    d.card("s0", xs[2], ys, CW, CH, "platform", ["<b>At once</b>", "in the app, a push and an email.", "Never held by quiet hours"], name="At once, for a stop")
    d.card("s1", xs[3], ys, CW, CH, "platform", ["<b>After 1 hour</b>", "a nudge, if nobody has acted"])
    d.card("s4", xs[4], ys, CW, CH, "platform", ["<b>After 4 hours</b>", "a second nudge. Now the backup", "person is reached too"])
    d.card("sd", xs[5], ys, CW, CH, "platform", ["<b>Then once a day</b>", "until someone acts. After 24", "hours every owner is reached"])
    d.card("w1", xs[2], yw, 2 * CW + gaps[2], WH, "person", ["<b>The person it belongs to</b>", "the owner of the account or mailbox, the person who was asked,", "or otherwise whoever may approve"])
    d.card("w2", xs[4], yw, CW, WH, "person", ["<b>The backup person</b>", "one for the organization,", "set by an admin"])
    d.card("w3", xs[5], yw, CW, WH, "person", ["<b>Every owner</b>", "of the organization"])
    d.edge("stop", "s0")
    d.edge("s0", "s1")
    d.edge("s1", "s4")
    d.edge("s4", "sd")
    W1 = d.cards["w1"]
    d.edge("s0", "w1", "b", "t", fb=W1.fx(d.cards["s0"].cx), say="From At once to The person it belongs to")
    d.edge("s1", "w1", "b", "t", fb=W1.fx(d.cards["s1"].cx), say="From After 1 hour to The person it belongs to")
    d.edge("s4", "w2", "b", "t")
    d.edge("sd", "w3", "b", "t")

    # ---- needs_you
    d.card("need", xs[1], yn, CW, CH, "person", ["<b>" + M.format("needs_you") + "</b>", "a yes is asked: a request, a", "question, a reply, a standing", "approval to give or to renew"], name="needs_you")
    d.card("n0", xs[2], yn, CW, CH, "platform", ["<b>At once</b>", "in the app, and a push outside", "the person’s quiet hours"], name="At once, for a request")
    d.card("nq", xs[3], yn, CW, CH, "platform", ["<b>Quiet hours</b>", "hold a push until they end.", "They never hold a " + M.format("stop")])
    d.card("ne", xs[4], yn, CW, CH, "platform", ["<b>Email</b>", "at once if it expires, or is", "decided, within 48 hours.", "If not, it waits for the digest"])
    d.card("nn", xs[5], yn, CW, CH, "platform", ["<b>One nudge</b>", "24 hours before it expires, or", "is decided without the person"])
    d.edge("need", "n0")
    d.edge("n0", "nq")
    d.edge("nq", "ne")
    d.edge("ne", "nn")

    # ---- fyi
    d.card("fyi", xs[1], yf, CW, CH, "platform", ["<b>" + M.format("fyi") + "</b>", "something went out by itself,", "was decided without the person,", "or a result came in"], name="fyi")
    d.card("f0", xs[2], yf, CW, CH, "platform", ["<b>In the app</b>", "the bell, and the row on Today.", "Never a push"])
    d.card("dg", xs[4], LF + 44, CW, DGH, "platform", ["<b>The digest</b>", "one email on the person’s own", "schedule: what needs them,", "what went out, what was decided", "and “Runs alone until &lt;date&gt;”"], name="The digest")
    d.edge("fyi", "f0")
    d.edge("f0", "dg")
    d.edge("ne", "dg", "b", "t", label="if not", say="From Email to The digest, when nothing expires within 48 hours")

    # ---- the three urgencies leave the notifier
    N = d.cards["nt"]
    tx = N.r + (lx - N.r) // 2
    for cid in ("stop", "need", "fyi"):
        d.arrow_from([(tx, d.cards[cid].cy)], cid, "l", say=f"From The notifier to {d.cards[cid].name}, by the event’s urgency")
    d.line([(N.r, N.cy), (tx, N.cy)])
    d.line([(tx, d.cards["stop"].cy), (tx, d.cards["fyi"].cy)])

    # ---- the page, and what a person does there
    pt, pb = ys, LF + 44 + DGH
    P = d.card("page", xs[6], pt, CW, pb - pt, "platform", ["<b>The platform’s own page</b>", "the email’s one button and the", "push open it, under the", "person’s own sign-in"])
    for cid in ("sd", "nn", "dg"):
        d.edge(cid, "page", "r", "l", fb=P.fy(d.cards[cid].cy))
    n4 = 4
    step = (pb - pt - n4 * CH) // (n4 - 1)
    ry = [pt + i * (CH + step) for i in range(n4)]
    ry[-1] = pb - CH
    d.card("act", xs[7], ry[0], CW, CH, "person", ["<b>Someone acts</b>", "the nudges stop at that moment,", "for everyone, and the notice", "says who did"])
    d.card("leave", xs[7], ry[1], CW, CH, "person", ["<b>“Leave it until &lt;date&gt;”</b>", "anyone who may act can say so.", "The nudges stop until that date,", "and every screen says who left it"], name="Leave it until a date")
    d.card("never", xs[7], ry[2], CW, CH, "refused", ["<b>Never from an email</b>", "nothing is approved inside an", "email, or by a link alone"])
    d.card("rec", xs[7], ry[3], CW, CH, "stored", ["<b>Every notice is recorded</b>", "the channel, when it was sent", "and opened, and who acted on it"])
    d.edge("page", "act", "r", "l", fa=P.fy(d.cards["act"].cy), color="person")
    d.edge("page", "leave", "r", "l", fa=P.fy(d.cards["leave"].cy), color="person")
    d.edge("page", "never", "r", "l", fa=P.fy(d.cards["never"].cy), color="refused", dash=True, head=False, say="Never from an email, about The platform’s own page")
    d.edge("page", "rec", "r", "l", fa=P.fy(d.cards["rec"].cy))
    return d
