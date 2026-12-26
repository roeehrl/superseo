from core import Diagram

M = '<span class="mono">{}</span>'

def build():
    CW, CH, TH = 248, 104, 124
    xc = 64                      # callers
    xa = xc + 232 + 120          # api, admin api, Redis
    xw = xa + CW + 384           # worker
    xb = xw + CW + 88            # browser broker
    xo = xb + CW + 24 + 72       # outside column, and the runner
    OW = 232
    gm = (xa + CW + xw) // 2     # the middle of the gap between api and worker
    W = xo + OW + 24 + 64
    ys = 232                     # the runner's connection runs along here
    y0 = ys + 56                 # R2 and the runner
    BT = y0 + CH + 32            # the platform host band
    y1 = BT + 32
    y2 = y1 + TH + 64
    y3 = y2 + CH + 64
    BB = y3 + CH + 44
    H = BB + 48 + 64
    d = Diagram("FlowArchitecture", "The system",
                "Two apps, two API services, one worker and a browser. Everything that acts, a person, a coding agent or a platform agent, goes through the same routes.",
                "How the system does it", 15, W, H, source="Design 00 Overview · sections 2, 3 and 6 · Design 25 Running it · the services")
    d.top = ys
    d.lane(xa - 24, BT, xb + CW + 24 - (xa - 24), BB - BT, "The platform host · one server, one Compose stack, behind one HTTPS edge", "bl")
    d.lane(xo - 24, y0 - 44, OW + 48, CH + 68, "The customer’s machine")

    d.card("app", xc, y1 + 10, 232, CH, "person", ["<b>app</b>", "the main app, for organizations:", "web, iOS and Android"])
    d.card("agent", xc, y2, 232, CH, "agent", ["<b>A coding agent</b>", "or an assistant: an MCP client", "that a person approved"])
    d.card("admin", xc, y3, 232, CH, "person", ["<b>admin</b>", "the platform team’s app: web,", "on a private address"])
    d.card("api", xa, y1, CW, TH, "platform", ["<b>api</b>", "the main routes, each through", "the one pipeline. The main MCP", "server at " + M.format("/mcp") + ", the event hub,", "OAuth for agents"])
    d.card("redis", gm - CW // 2, y2, CW, CH, "stored", ["<b>Redis</b>", "cache, and the fan-out of the", "event hub. Nothing lives only here"])
    d.card("aapi", xa, y3, CW, CH, "platform", ["<b>admin api</b>", "the admin routes, and the admin", "MCP server at " + M.format("/mcp") + ". The same", "code, on the admin host only"])
    d.card("pg", gm - CW // 2, y3, CW, CH, "stored", ["<b>PostgreSQL</b>", "every row belongs to one", "organization. The events and", "the job queue live here too"])
    d.card("r2", gm - 116, y0, 232, CH, "stored", ["<b>R2 file storage</b>", "screenshots, exports, cloud", "recordings, raw responses"])
    d.card("worker", xw, y1, CW, TH, "platform", ["<b>worker</b>", "agent runs, the collectors,", "mail, notifications, exports.", "An agent’s tool call is a route", "call as that agent"])
    d.card("broker", xb, y1, CW, TH, "platform", ["<b>browser broker</b>", "cloud browser sessions: the open", "web, and signed-in work when the", "runner is off. It speaks the", "runner’s protocol"])
    d.card("web", xo, y1 + 10, OW, CH, "outside", ["<b>Websites</b>", "read, and written to where", "the rulebook allows"])
    d.card("runner", xo, y0, OW, CH, "platform", ["<b>runner</b>", "the same broker and browser.", "It dials out, and opens no port"])
    d.card("llm", xo, y3, OW, CH, "outside", ["<b>Model providers</b>", "Anthropic and Gemini, behind", "one interface. Each task has", "its own route to a model"])
    d.card("prov", xo, y2, OW, CH, "outside", ["<b>Provider APIs</b>", "Google, GitHub, the stores, X", "and others, each behind the", "one connector interface"])

    m = xc + 232 + 60
    d.edge("app", "api", color="person")
    d.edge("agent", "api", "r", "l", fa=1/3, fb=0.85, mid=m, color="agent", label="main server", lseg=2, lanchor="end")
    d.edge("agent", "aapi", "r", "l", fa=2/3, fb=0.15, mid=m, color="agent", label="admin server", lseg=2, lanchor="end", lside="below")
    d.edge("admin", "aapi", color="person")
    d.edge("worker", "api", "l", "r", fa=1/3, fb=1/3, label="in-process route calls")
    d.edge("api", "redis", "r", "t", fa=2/3, fb=1/3)
    d.edge("worker", "redis", "l", "t", fa=2/3, fb=2/3)
    d.edge("api", "pg", "b", "t", fb=1/3, mid=y2 + CH + 32)
    d.edge("aapi", "pg")
    d.edge("worker", "pg", "b", "r", fa=0.2, fb=0.3)
    d.edge("api", "r2", "t", "l")
    d.edge("worker", "r2", "t", "r")
    B = d.cards["broker"]
    d.line([(B.cx, y1), (B.cx, ys)], say="From the browser broker, joining the runner’s connection to api")
    d.label("the broker dials in the same way", B.cx - 12 - 216, y0 + 44, 216, align="right")
    d.edge("broker", "web")
    d.edge("runner", "web", "b", "t", fa=0.75, fb=0.75)
    d.edge("runner", "api", "t", "t", fa=0.75, fb=0.25, mid=ys, label="one outbound connection, signed with the runner’s own key", lseg=1,
           say="From the runner to api, one outbound connection")
    d.edge("worker", "prov", "b", "l", fa=0.8)
    d.edge("worker", "llm", "b", "l", fa=0.5)
    return d
