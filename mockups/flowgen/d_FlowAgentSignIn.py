from core import Diagram

M = '<span class="mono">{}</span>'

def build():
    CW, CH, G, GUT = 248, 104, 88, 184
    X0 = 64 + 24 + GUT
    xs = [X0 + i * (CW + G) for i in range(6)]
    right = xs[5] + CW
    W = right + 88
    LA = 200
    ya = LA + 24
    lab = ya + CH + 24
    LS = lab + 24
    ys = LS + 24
    lsb = ys + CH + 24
    LP = lsb + 24
    yp = LP + 24
    lpb = yp + CH + 24
    H = lpb + 48 + 64
    d = Diagram("FlowAgentSignIn", "A coding agent connects and shows its work",
                "The agent signs in as one person in one organization. After that it works through the same routes as the page, and shows its work in that person’s open tab.",
                "How the system does it", 12, W, H,
                source="Design 01 Operations and the MCP servers · sections 5 to 8 and 11 · MCP server guidelines · parts I and II")
    lw = right + 24 - 64
    d.lane(64, LA, lw, lab - LA, "The coding agent<br>an MCP client")
    d.lane(64, LS, lw, lsb - LS, "SuperSEO<br>the main API,<br>its MCP server")
    d.lane(64, LP, lw, lpb - LP, "The person<br>in their own browser")

    d.card("add", xs[0], ya, CW, CH, "agent", ["<b>The server is added</b>", "to the coding agent, as one", "address: " + M.format("/mcp") + " on the API host"])
    d.card("refuse", xs[0], ys, CW, CH, "platform", ["<b>The first call is refused</b>", "and the client is sent to sign in:", "OAuth 2.1, authorization code", "with PKCE"])
    d.card("page", xs[1], ys, CW, CH, "platform", ["<b>The approval page</b>", "in the person’s own session. It", "shows the client’s name, the", "organization and the levels"])
    d.card("approve", xs[1], yp, CW, CH, "person", ["<b>The person approves</b>", "one organization and one level:", "Read only, Operate or Administer,", "never above their own role"])
    d.card("token", xs[2], ys, CW, CH, "stored", ["<b>A token is issued</b>", "bound to this server and to that", "organization. It lasts 15 minutes", "and renews. Only its hash is kept"])
    d.card("calls", xs[3], ya, CW, CH, "agent", ["<b>The catalog, then calls</b>", M.format("superseo_operations") + ", then", M.format("superseo_read") + ", " + M.format("_write"), "and " + M.format("_act")])
    d.card("routes", xs[3], ys, CW, CH, "platform", ["<b>The same routes run</b>", "as that person, at the lower of", "the agent’s level and the", "person’s role today"])
    d.card("show", xs[4], ya, CW, CH, "agent", ["<b>It shows its work</b>", "each answer carries " + M.format("show") + " hints.", "It calls " + M.format("superseo_gui_show") + ",", "then " + M.format("superseo_gui_mark")])
    d.card("hub", xs[4], ys, CW, CH, "platform", ["<b>The hub passes it on</b>", "to that person’s own open tab,", "over the stream the page", "already holds"])
    d.card("tab", xs[4], yp, CW, CH, "person", ["<b>The person’s open page</b>", "pairs with the agent, unprompted.", "A bar names the agent, and", "marks point at the work"])
    d.card("stop", xs[5], yp, CW, CH, "person", ["<b>Stop, or Disconnect</b>", "Stop pauses the showing in that", "tab, and the work goes on.", "Disconnect ends the pairing"])
    d.card("notshown", xs[5], ys, CW, CH, "refused", ["<b>Not shown</b>", "the answer to the next show. The", "same while the person types, has", "a dialog open or unsaved edits"])
    d.card("carry", xs[5], ya, CW, CH, "agent", ["<b>It carries on</b>", "the work never waits for a page.", "It gives the link in its reply"])

    g = lambda i: xs[i] + CW + G // 2
    d.edge("add", "refuse", "b", "t", color="agent")
    d.edge("refuse", "page")
    d.edge("page", "approve", "b", "t")
    d.edge("approve", "token", "r", "l", mid=g(1), color="person", label="approves", lseg=2, lanchor="end")
    d.edge("token", "calls", "t", "l", label="the token", lseg=1)
    d.edge("calls", "routes", "b", "t", color="agent")
    d.edge("routes", "show", "r", "l", mid=g(3), label="answers", lseg=2, lanchor="end")
    d.edge("show", "hub", "b", "t", color="agent")
    d.edge("hub", "tab", "b", "t")
    d.edge("tab", "stop", color="person")
    d.edge("stop", "notshown", "t", "b", color="person")
    d.edge("notshown", "carry", "t", "b", color="refused")
    return d
