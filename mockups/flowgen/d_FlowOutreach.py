from core import Diagram

def build():
    CW, CH, X0 = 256, 104, 88
    G1 = 96
    x1 = [X0 + i * (CW + G1) for i in range(6)]
    right = x1[5] + CW
    W = right + 88
    FAN = 224                                  # the gap the Sorter fans out through
    x2 = [X0, X0 + (CW + 64), X0 + 2 * (CW + 64), X0 + 3 * (CW + 64)]
    x2.append(x2[3] + CW + FAN)
    x2.append(right - CW)
    L1 = 200
    RELH = 140                                 # the release card says two ways
    y1 = L1 + 44 + (RELH - CH) // 2
    l1b = L1 + 44 + RELH + 24
    yw = l1b + 40
    L2 = yw + 40
    RH = 84
    ry = [L2 + 44 + i * (RH + 48) for i in range(5)]
    mid = ry[2] + RH // 2
    ym = mid - CH // 2
    yloop = ry[4] + RH + 48
    l2b = yloop + 40
    H = l2b + 48 + 64
    d = Diagram("FlowOutreach", "Email outreach",
                "A sequence is released once by a person, with its caps and dates. A reply stops it for that person, and the reply’s kind decides what happens next.",
                "How the work moves", 7, W, H,
                source="Design 14 Outreach · sections 4, 6 and 8 · Design 04 Connections and the browser · section 6 · Design 28 Running alone · section 2")
    lw = right + 24 - 64
    d.lane(64, L1, lw, l1b - L1, "Prepare, and release once")
    d.lane(64, L2, lw, l2b - L2, "Send, listen and sort", "tr")

    d.card("find", x1[0], y1, CW, CH, "agent", ["<b>Outreach finds leads</b>", "from public information,", "and qualifies each one"])
    d.card("list", x1[1], y1, CW, CH, "person", ["<b>The person reviews the list</b>", "reads who qualified, and why,", "and removes anyone"])
    d.card("draft", x1[2], y1, CW, CH, "agent", ["<b>Outreach drafts the sequence</b>", "one to three plain messages, with", "one line written for each person"])
    d.card("checks", x1[3], y1, CW, CH, "platform", ["<b>The checks run</b>", "the fact sheet, the never-say list,", "the rules and the Reviewer. Then", "the mailbox: SPF, DKIM, DMARC"])
    d.card("rel", x1[4], L1 + 44, CW, RELH, "person", ["<b>A person releases it once</b>", "every text and every person, with", "the caps and dates: here 3 steps,", "9 days, at most 12 a day. Or gives", "a standing approval, for new", "people who match an audience rule"])
    d.card("auth", x1[5], y1, CW, CH, "platform", ["<b>Before each send</b>", "the message is built again, and", "refused unless its hash is part", "of what was approved"])
    d.edge("find", "list", color="agent")
    d.edge("list", "draft", color="person")
    d.edge("draft", "checks", color="agent")
    d.edge("checks", "rel")
    d.edge("rel", "auth", color="person")

    d.card("send", x2[0], ym, CW, CH, "platform", ["<b>It sends within the caps</b>", "through the Gmail API, on a slow", "ramp. An opt-out in every", "message, no tracking pixel"])
    d.card("lead", x2[1], ym, CW, CH, "outside", ["<b>The lead</b>", "reads it, and may answer"])
    d.card("stop", x2[2], ym, CW, CH, "platform", ["<b>A reply stops the sequence</b>", "for that person, by rule, before", "anything reads it. The thread is", "attached to the lead"])
    d.card("sort", x2[3], ym, CW, CH, "agent", ["<b>The Sorter classifies it</b>", "it reads that one thread and can", "write nothing. A rule sorts bounces", "and automatic replies"])
    d.edge("auth", "send", "b", "t", mid=yw, label="sending starts on the first date", lseg=1)
    d.edge("send", "lead")
    d.edge("lead", "stop")
    d.edge("stop", "sort")

    d.card("ans", x2[4], ry[0], CW, RH, "agent", ["<b>Outreach writes an answer</b>", "from the fact sheet, as a draft"])
    d.card("appr", x2[5], ry[0], CW, RH, "person", ["<b>A person approves it</b>", "the exact text, then it is sent"])
    d.card("note", x2[4], ry[1], CW, RH, "stored", ["<b>Snoozed, or closed</b>", "later: snoozed. Declined: closed", "for this campaign"])
    d.card("held", x2[4], ry[2], CW, RH, "stored", ["<b>Held</b>", "until the return date, or 7 days.", "Then the sequence goes on"])
    d.card("dnc", x2[4], ry[3], CW, RH, "stored", ["<b>Do-not-contact list</b>", "applied at once, and to", "every campaign"])
    d.card("count", x2[4], ry[4], CW, RH, "stored", ["<b>Counted for the mailbox</b>", "a hard bounce. Its address also", "joins the do-not-contact list"])
    d.card("pause", x2[5], ry[4], CW, RH, "refused", ["<b>The mailbox pauses itself</b>", "at 2 hard bounces in a day, or", "2 complaints in 30 days"])
    S = d.cards["sort"]
    tx = S.r + FAN // 2
    d.line([(S.r, S.cy), (tx, S.cy)], color="agent")
    d.line([(tx, ry[0] + RH // 2), (tx, ry[4] + RH // 2)], color="agent")
    for cid, row, name in (("ans", 0, "Interested"), ("note", 1, "Not now"), ("held", 2, "Out of office"), ("dnc", 3, "Unsubscribe"), ("count", 4, "Bounce")):
        y = ry[row] + RH // 2
        d.arrow_from([(tx, y)], cid, "l", color="agent", say=f"From the Sorter to {d.cards[cid].name}, when the reply is {name}")
        w = int(len(name) * 6.6 + 8) // 2 * 2
        d.label(name, tx + 8, y - 28, w, align="left")
    d.edge("ans", "appr", color="agent")
    d.edge("dnc", "count", "b", "t", label="a complaint is counted too")
    d.edge("count", "pause", color="refused")
    d.edge("pause", "send", "b", "b", mid=yloop, color="refused", dash=True, label="sending stops, the person is told, and only a person starts it again", lseg=1,
           say="From The mailbox pauses itself back to sending, which stops")
    return d
