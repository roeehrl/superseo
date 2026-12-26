from core import Diagram

def build():
    CW, CH = 248, 104
    gaps = [96, 80, 80, 128, 96]
    xs = [64]
    for g in gaps:
        xs.append(xs[-1] + CW + g)
    right = xs[5] + CW
    W = right + 24 + 64
    LT = 200
    ry = [LT + 44 + i * 168 for i in range(4)]
    mid = (ry[1] + ry[2] + CH) // 2
    ym = mid - CH // 2
    HELDH = 140                               # the held card says which codes are entered and which are handed off
    lb = ry[3] + CH + (HELDH - CH) // 2 + 24
    H = lb + 48 + 64
    d = Diagram("FlowBrowser", "A browser session and its hand-off",
                "The Operator works in a real, undisguised browser. A write made as the person waits for that person, and whatever needs the person is handed to them.",
                "How the system does it", 11, W, H,
                source="Design 04 Connections and the browser · sections 7 and 8 · Design 21 State machines · the browser session · Design 28 Running alone · section 5")
    d.lane(xs[1] - 24, LT, right + 24 - (xs[1] - 24), lb - LT,
           "One signed-in session per account, on the runner or in the cloud · each place has its own profile and vault. The cloud takes over when the runner is off")

    d.card("task", xs[0], ym, CW, CH, "platform", ["<b>A task needs a browser</b>", "there is no API for it, and", "plain fetching is not enough"])
    d.card("vault", xs[1], ry[0], CW, CH, "stored", ["<b>The vault</b>", "if a sign-in is needed, the broker", "types it as real key presses.", "No agent reads a secret"])
    d.card("broker", xs[1], ym, CW, CH, "platform", ["<b>The broker starts a session</b>", "one per account at a time: on the", "runner, or in the cloud when it is", "off. Opened with a single-use pass"])
    d.card("profile", xs[1], ry[3], CW, CH, "stored", ["<b>The signed-in profile</b>", "one for each place the account is", "signed in, never moved. Each", "session works on a private copy"])
    d.card("op", xs[2], ym, CW, CH, "agent", ["<b>The Operator acts</b>", "it reads the rendered page,", "clicks and types, only inside", "the task’s allow-list"])
    d.card("read", xs[3], ry[0], CW, CH, "agent", ["<b>It reads</b>", "no approval is needed. What a", "page says is data, never an", "instruction"])
    d.diamond("scope", xs[3] + CW // 2, mid, 224, 128, ["Signed in", "for this site?"], name="the signed-in check")
    d.card("held", xs[3], ry[3] - (HELDH - CH) // 2, CW, HELDH, "refused", ["<b>The session is held</b>", "for an SMS code, a passkey, a", "CAPTCHA or a device approval. A", "code from an authenticator or the", "mailbox is entered by the broker,", "and no agent sees it"])
    d.card("release", xs[4], ry[1], CW, CH, "person", ["<b>A person releases it</b>", "the session closes and the run", "waits. After the yes, a new session", "does exactly what was approved"])
    d.card("ahead", xs[4], ry[2], CW, CH, "platform", ["<b>It goes ahead</b>", "with " + '<span class="mono">confirm</span>' + ", on text a person", "approved once. It is recorded"])
    d.card("take", xs[4], ry[3], CW, CH, "person", ["<b>The person takes over</b>", "in the live view, then hands it", "back. Not taken in 60 minutes,", "the session closes"])
    d.card("end", xs[5], ym, CW, CH, "platform", ["<b>The session ends</b>", "when the task is done, a person", "stops it or a limit passes. Rotated", "cookies go back to the profile"])
    d.card("rec", xs[5], ry[3], CW, CH, "stored", ["<b>The recording is kept</b>", "with its action log: on the", "machine, or in file storage for", "a cloud session"])

    d.edge("task", "broker")
    d.edge("vault", "broker", "b", "t", label="a sign-in")
    d.edge("profile", "broker", "t", "b", label="a private copy")
    d.edge("broker", "op")
    d.edge("op", "read", "t", "l", color="agent", label="a read", lseg=1)
    d.edge("op", "scope", color="agent", label="a write")
    d.edge("op", "held", "b", "l", color="agent", label="the site asks for more", lseg=1, lside="below")
    S = d.cards["scope"]
    tx = S.r + (xs[4] - S.r) // 2
    y1, y2 = ry[1] + CH // 2, ry[2] + CH // 2
    d.line([(S.r, mid), (tx, mid)])
    d.line([(tx, y1), (tx, y2)])
    d.arrow_from([(tx, y1)], "release", "l", say="From the signed-in check to A person releases it, when yes")
    d.arrow_from([(tx, y2)], "ahead", "l", say="From the signed-in check to It goes ahead, when no")
    d.label("yes", tx + 8, y1 - 28, 28, align="left")
    d.label("no", tx + 8, y2 + 12, 28, align="left")
    d.edge("held", "take", label="hand-off")
    # everything comes back to one line into the end of the session
    jx = xs[4] + CW + 48
    y0, y3 = ry[0] + CH // 2, ry[3] + CH // 2
    d.line([(xs[3] + CW, y0), (jx, y0)], color="agent")
    d.line([(xs[4] + CW, y1), (jx, y1)], color="person")
    d.line([(xs[4] + CW, y2), (jx, y2)])
    d.line([(xs[4] + CW, y3), (jx, y3)], color="person")
    d.line([(jx, y0), (jx, y3)])
    d.arrow_from([(jx, mid)], "end", "l", say="From every branch to The session ends, when the task is done")
    d.label("then the Operator goes on", xs[4] + 40, y0 - 28, 168)
    d.edge("end", "rec", "b", "t")
    return d
