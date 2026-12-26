from core import Diagram

V = '<span style="font-family: var(--fv); font-style: italic; font-size: 15px">{}</span>'

def build():
    CW, CH, G, X0 = 216, 124, 64, 88
    xs = [X0 + i * (CW + G) for i in range(8)]
    right = xs[7] + CW
    W = right + 88
    L1 = 200
    y1 = L1 + 100
    strip = y1 - 52
    l1b = y1 + CH + 24
    L2 = l1b + 24
    ye = L2 + 44
    EH = 104
    l2b = ye + EH + 84
    H = l2b + 48 + 64
    d = Diagram("FlowSampling", "Sampling AI answers",
                "An AI engine gives a different answer each time, so one answer is noise. The platform asks many times and reports a share with its range, never a rank.",
                "How the system does it", 13, W, H,
                source="Design 10 AI answers · sections 4, 5 and 7 · Research notes · AI answers, section 7")
    lw = right + 24 - 64
    d.lane(64, L1, lw, l1b - L1, "A round every week · four rounds make a 28-day window")
    d.lane(64, L2, lw, l2b - L2, "A worked example · MrFix, 15 December 2026 to 11 January 2027")

    main = [
        ("set", "stored", ["<b>The prompt set</b>", "real questions, from search", "queries and people’s own", "words. Each need is asked", "in 3 to 5 wordings"]),
        ("rel", "person", ["<b>A person releases it</b>", "once, bound to the exact", "prompts, the engines, the", "runs and the end date"]),
        ("ask", "platform", ["<b>The collector asks</b>", "each week, every prompt", "twice on each engine. Four", "rounds: 28 days, 8 runs.", "A plain job, with no model"]),
        ("eng", "outside", ["<b>The engines</b>", "ChatGPT, Perplexity, Gemini", "and Claude, as people use", "them. Google AI Overviews,", "on the results page"]),
        ("read", "platform", ["<b>Each answer is read</b>", "Is the product named?", "Is it named first?", "Which sources are cited?", "By a reader with no tools"]),
        ("samp", "stored", ["<b>Samples</b>", "one for each answer, with", "its engine, setting and date"]),
        ("share", "platform", ["<b>The share, with its range</b>", "answers that name the", "product, over all answers,", "with a 90% interval"]),
        ("an", "agent", ["<b>The Analyst reads it</b>", "and writes down the gaps.", "The supervisor proposes", "plan items, and a person", "accepts or disputes them"]),
    ]
    for i, (cid, kind, lines) in enumerate(main):
        d.card(cid, xs[i], y1, CW, CH, kind, lines)
    ids = [m[0] for m in main]
    for a, b in zip(ids, ids[1:]):
        d.edge(a, b, color="person" if a == "rel" else "ink")
    d.edge("an", "ask", "t", "t", mid=strip, color="agent", dash=True, label="accepted items become tasks, and the share is read again after one window and after two", lseg=1,
           say="From the Analyst back to the collector, for the next window")

    ex = [
        ("e_q", 0, "stored", [V.format("“best software to check"), V.format("architectural drawings"), V.format("before submission”")], "the example prompt"),
        ("e_set", 1, "stored", ["<b>56 prompts</b>", "14 needs, each asked", "in 4 wordings"], None),
        ("e_ask", 2, "platform", ["<b>8 runs on 4 assistants</b>", "32 answers for this prompt,", "1,792 in the window"], None),
        ("e_samp", 5, "stored", ["<b>1,792 samples</b>", "each kept with its raw", "answer"], None),
        ("e_share", 6, "platform", ["<b>Named in 22%</b>", "of answers, range 15 to 30"], None),
        ("e_an", 7, "agent", ["<b>Proposed</b>", "a listing on the review", "directory that 38% of", "the answers cite"], None),
    ]
    for cid, i, kind, lines, name in ex:
        d.card(cid, xs[i], ye, CW, EH, kind, lines, name=name)

    # the 32 answers to one prompt: a filled square names the product
    engines = [("ChatGPT", [0, 0, 1, 0, 0, 0, 1, 0]), ("Perplexity", [1, 0, 0, 1, 0, 1, 0, 0]),
               ("Gemini", [0, 0, 0, 0, 1, 0, 0, 0]), ("Claude", [0, 1, 0, 0, 0, 0, 0, 0])]
    gx = xs[3] + (xs[4] + CW - xs[3] - 376) // 2
    for r, (name, hits) in enumerate(engines):
        y = ye + r * 28
        d.label(name, gx, y + 2, 80, kind="note", align="right")
        for k, hit in enumerate(hits):
            d.box(gx + 96 + k * 28, y, 20, 20, "#0C1A1D" if hit else "#FFFFFF", "1px solid #0C1A1D" if hit else "1px solid #B4BEB5")
        d.label(f"{sum(hits)} of 8", gx + 96 + 8 * 28 + 4, y + 2, 48, kind="note", align="left")
    d.label("one prompt, 32 answers: the 7 filled squares name MrFix", gx, ye + EH + 16, 376, kind="note")
    d.raw(xs[6], ye + EH + 16, CW, 16,
          '<div class="snd-track"><span class="snd-range" style="left: 15%; width: 15%"></span><span class="snd-dot" style="left: 22%"></span></div><span class="snd-v">22% <small>15–30</small></span>',
          "snd")
    return d
