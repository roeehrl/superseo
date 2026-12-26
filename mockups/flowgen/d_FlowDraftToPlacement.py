from core import Diagram

def build():
    X0 = 88
    # row C columns set the width
    aw, dw, rw, pw, cw, g = 240, 200, 264, 168, 224, 56
    x_dia = X0
    x_app = x_dia + dw + 128
    x_rt = x_app + aw + 72
    x_pl = x_rt + rw + g
    x_rec = x_pl + pw + g
    x_lis = x_rec + cw + g
    x_num = x_lis + cw + g
    right = x_num + cw
    span = right - X0
    W = right + 88

    # row A
    LA = 200
    AW, AH = 256, 104
    ag = (span - 5 * AW) // 4
    ax = [X0 + i * (AW + ag) for i in range(5)]
    ax[4] = right - AW
    y_pl = LA + 44
    y_li = y_pl + 84 + 64
    amid = (y_pl + y_li + 84) // 2
    ya = amid - AH // 2
    lab = y_li + 84 + 44
    yf = lab + 40                 # the forward run to check 1
    ybus = yf + 52                # flags come back along here
    LB = ybus + 28
    kw, kh, kg = 190, 84, 64
    yk = LB + 32
    lbb = yk + kh + 44
    yw = lbb + 40                 # the run from check 8 to the approval
    LC = yw + 40
    RH = 104
    AH2, HH = 124, 140                          # the approval says two ways, By hand says it is optional
    yr = [LC + 36 + i * (RH + 64) for i in range(3)]
    cmid = yr[1] + RH // 2
    amid2 = (yr[0] + yr[1] + RH) // 2           # between the API and Browser rows
    yloop = yr[2] + HH + 48
    lcb = yloop + 56
    H = lcb + 48 + 64

    d = Diagram("FlowDraftToPlacement", "From a task to a live placement",
                "Eight checks run on every version. Then the place’s route decides: the platform posts it once a person’s yes covers it, for that item or by a standing approval, or the person posts it by hand. A change to a repository or a site goes by a fourth route, a pull request.",
                "How the work moves", 3, W, H,
                source="Design 03 Agents · sections 5 and 6 · Design 04 · section 4 · Design 21 State machines · Design 23 Guardrail catalog · Design 28 Running alone · sections 2 and 3")
    lw = right + 24 - 64
    d.lane(64, LA, lw, lab - LA, "Prepare", "bl")
    d.lane(64, LB, lw, lbb - LB, "Eight checks on every version · 1 to 7 always run, the Reviewer reads it only if none fails · each result is stored", "bl")
    d.lane(64, LC, lw, lcb - LC, "Release, then follow through", "bl")

    # ---- row A
    d.card("planner", ax[0], y_pl, AW, 84, "stored", ["<b>A plan item</b>", "accepted by the person, and due"], name="A plan item")
    d.card("listener", ax[0], y_li, AW, 84, "agent", ["<b>The Listener</b>", "finds a conversation where the", "product fits, and scores it"])
    d.card("sup", ax[1], ya, AW, AH, "agent", ["<b>The supervisor records it</b>", "the one agent that changes the", "queue. A member can add one too"])
    d.card("task", ax[2], ya, AW, AH, "stored", ["<b>A task is queued</b>", "its kind, place, route, text tier", "and due date"])
    d.card("drafter", ax[3], ya, AW, AH, "agent", ["<b>The Drafter writes</b>", "a draft. For a brief-only place,", "a brief: facts, structure, timing"])
    d.card("reads", ax[4], ya, AW, AH, "stored", ["<b>What it may read</b>", "the fact sheet, the rulebook", "and the knowledge"])
    m = ax[0] + AW + ag // 2
    d.edge("planner", "sup", "r", "l", fb=1/3, mid=m)
    d.edge("listener", "sup", "r", "l", fb=2/3, mid=m, color="agent")
    d.edge("sup", "task", color="agent")
    d.edge("task", "drafter")
    d.edge("reads", "drafter", "l", "r")

    # ---- row B: the checks
    checks = [("Text tier", "draft ok, assisted", "draft, or brief only"), ("Fact sheet", "every claim is on the", "sheet of true facts"),
              ("Never say", "the never-say list and", "trademark rules"), ("Mechanical rules", "published rules that", "carry penalties"),
              ("Rulebook", "the place’s own rules,", "cap and disclosure"), ("Pacing", "limits per account", "and community"),
              ("Near duplicate", "no text close to one", "used elsewhere"), ("Reviewer", "a separate agent with", "a clean context")]
    kx = [X0 + i * (kw + kg) for i in range(8)]
    for i, (n, a, b) in enumerate(checks):
        d.card(f"k{i+1}", kx[i], yk, kw, kh, "agent" if i == 7 else "platform", [f"<b>{i+1} · {n}</b>", a, b], name=f"check {i+1}, {n}")
    for i in range(1, 8):
        d.edge(f"k{i}", f"k{i+1}")
    D = d.cards["drafter"]
    xf = D.port("b", 1/3)[0]
    xb = D.port("b", 2/3)[0]
    k1 = d.cards["k1"]
    d.edge("drafter", "k1", "b", "t", fa=1/3, fb=1/3, mid=yf, color="agent", label="each version goes through the checks", lseg=1, lt=0.5,
           say="From the Drafter to check 1, each version")
    sx = [d.cards[f"k{i}"].port("t", 2/3)[0] for i in range(1, 9)]
    for i in range(1, 9):
        d.line([(sx[i-1], yk), (sx[i-1], ybus)], color="refused", say=f"A flag from check {i}")
    d.line([(sx[0], ybus), (sx[7], ybus)], color="refused")
    d.arrow_from([(xb, ybus)], "drafter", "b", fb=2/3, color="refused", say="From any check back to the Drafter, when it flags")
    d.label("a flag goes back with what the check found. After two rounds, the person sees the draft with its flag", sx[1] + 16, ybus - 28, 680, align="left")

    # ---- row C
    d.card("app", x_app, amid2 - AH2 // 2, aw, AH2, "person", ["<b>A person’s yes, two ways</b>", "for this exact text, place,", "account and route. Or a standing", "approval the item is inside.", "An edit is checked again"], name="A person’s yes")
    d.diamond("route", x_dia + dw // 2, amid2, dw, 128, ["The place’s", "route"], name="the route decision")
    d.card("api", x_rt, yr[0], rw, RH, "platform", ["<b>API</b>", "the platform posts through the", "official API: LinkedIn, Bluesky,", "Mastodon, YouTube, GitHub, X posts"])
    d.card("browser", x_rt, yr[1], rw, RH, "agent", ["<b>Browser</b>", "the Operator submits it in a", "session, within guardrails:", "directories, forms with no sign-in"])
    d.card("hand", x_rt, yr[2], rw, HH, "person", ["<b>By hand, and optional</b>", "the person posts it and reports", "the address: Reddit, Hacker News,", "X replies. One reminder after a day,", "and it blocks nothing. An admin may", "switch a site to Browser"], name="By hand")
    d.card("place", x_pl, yr[0], pw, yr[2] + HH - yr[0], "outside", ["<b>The place</b>", "a network,", "a community,", "a directory"])
    d.card("rec", x_rec, cmid - 52, cw, 104, "stored", ["<b>Placement recorded</b>", "the address, the route, who", "posted it, and its tagged link"])
    d.card("live", x_lis, cmid - 52, cw, 104, "agent", ["<b>The Listener checks</b>", "that it is live, and reads", "the replies"])
    d.card("num", x_num, cmid - 52, cw, 104, "platform", ["<b>Numbers are collected</b>", "by scheduled jobs, each value", "with its source and date"])
    k8 = d.cards["k8"]
    d.edge("k8", "route", "b", "t", mid=yw, label="all eight pass", lseg=1, lt=0.5)
    d.edge("route", "app", label="API, or Browser")
    ma = x_app + aw + 36
    d.edge("app", "api", "r", "l", fa=1/3, mid=ma, color="person")
    d.edge("app", "browser", "r", "l", fa=2/3, mid=ma, color="person")
    d.edge("route", "hand", "b", "l", label="By hand: no approval exists, since the person posts it", lseg=1)
    P = d.cards["place"]
    for cid, col in (("api", "ink"), ("browser", "agent"), ("hand", "person")):
        d.edge(cid, "place", "r", "l", fb=P.fy(d.cards[cid].cy), color=col)
    d.edge("place", "rec", fa=P.fy(cmid))
    d.edge("rec", "live")
    d.edge("live", "num")
    d.edge("live", "hand", "b", "b", mid=yloop, dash=True, label="not found at that address: a task asks the person to check it", lseg=1,
           say="From the Listener back to By hand, when the post is not seen live")
    return d
