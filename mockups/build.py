#!/usr/bin/env python3
"""Build the SuperSEO mockups.

  screens/<group>/<Name>.html   one screen each: a header comment, then markup
  kit/kit.css                   the design kit, inlined into every artboard
  project/                      output: <Name>.dc.html artboards and canvas.json
  shots/                        output: screenshots for checking

Usage:
  python3 build.py                 build everything, measure, write canvas.json
  python3 build.py --shots         also take screenshots (half size by default)
  python3 build.py --only daily    only screens whose group folder or name matches
  python3 build.py --only Main --shots --full   full-size screenshots
"""
import argparse, hashlib, html.parser, json, os, re, subprocess, sys, tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SCREENS, OUT, SHOTS, CACHE = ROOT / "screens", ROOT / "project", ROOT / "shots", ROOT / ".cache"
KIT = ROOT / "kit" / "kit.css"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
CANVAS_TITLE = "SuperSEO platform design"
FONTS = ("https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800"
         "&amp;family=IBM+Plex+Mono:wght@400;500;600"
         "&amp;family=IBM+Plex+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400"
         "&amp;family=Newsreader:ital,opsz,wght@0,6..72,400;1,6..72,400;1,6..72,500&amp;display=swap")

PAGES = [
    ("daily", "Daily work"), ("product", "Product"), ("surfaces", "Discovery surfaces"),
    ("reach", "Reach and outreach"), ("measure", "Numbers and learning"),
    ("agents", "Agents and control"), ("setup", "Setup and access"), ("admin", "Admin app"),
    ("phone", "Phone"), ("flows", "Workflows"), ("language", "Design language"),
]

# ---------------------------------------------------------------- icons
# 24 x 24, stroke only. Use in a screen as [[ic:name]] or [[ic:name s14]].
I = {
 "home": '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
 "approve": '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
 "inbox": '<path d="M3 13h4.5l1.5 3h6l1.5-3H21"/><path d="M5.5 5h13L21 13v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5z"/>',
 "calendar": '<rect x="4" y="5.5" width="16" height="14.5" rx="1.5"/><path d="M4 10h16M8 3v4M16 3v4"/>',
 "chat": '<path d="M4 5h16v11H10l-5 4v-4H4z"/>',
 "box": '<path d="m3 8 9-5 9 5v8l-9 5-9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
 "search": '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
 "spark": '<path d="m11 3 1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z"/><path d="m18.5 15 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
 "store": '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
 "branch": '<circle cx="6" cy="5.5" r="2"/><circle cx="6" cy="18.5" r="2"/><circle cx="18" cy="7.5" r="2"/><path d="M6 7.5v9M18 9.5c0 4-12 2-12 7"/>',
 "people": '<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5a6 6 0 0 1 12 0"/><path d="M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.2a6 6 0 0 1 3 5.3"/>',
 "radar": '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12 18.4 5.6"/><circle cx="12" cy="12" r="1"/>',
 "send": '<path d="M21 3 10 14"/><path d="m21 3-6.5 18-4.5-7-7-4.5z"/>',
 "pin": '<path d="M12 21s7-6.3 7-11.2a7 7 0 1 0-14 0C5 14.7 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.5"/>',
 "idcard": '<rect x="3" y="5" width="18" height="14" rx="1.5"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16a3 3 0 0 1 6 0M14 10h4M14 14h4"/>',
 "chart": '<path d="M4 4v16h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
 "bulb": '<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-4 10.5c.8.8 1.2 1.6 1.2 2.5h5.6c0-.9.4-1.7 1.2-2.5A6 6 0 0 0 12 3z"/>',
 "bot": '<rect x="5" y="8.5" width="14" height="11" rx="2"/><path d="M12 8.5V5M9.5 13.5v1M14.5 13.5v1M2.5 13v3M21.5 13v3"/><circle cx="12" cy="4" r="1"/>',
 "pulse": '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
 "book": '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
 "library": '<path d="M12 6.5C10 5 7.5 4.5 4 4.5v13c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2v-13c-3.5 0-6 .5-8 2z"/><path d="M12 6.5v13"/>',
 "plug": '<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5"/>',
 "screen": '<rect x="3" y="4.5" width="18" height="12.5" rx="1.5"/><path d="M8 21h8M12 17v4"/>',
 "sliders": '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>',
 "bell": '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2.5h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
 "down": '<path d="m6 9 6 6 6-6"/>', "up": '<path d="m6 15 6-6 6 6"/>',
 "right": '<path d="m9 6 6 6-6 6"/>', "left": '<path d="m15 6-6 6 6 6"/>',
 "plus": '<path d="M12 5v14M5 12h14"/>', "x": '<path d="m6 6 12 12M18 6 6 18"/>',
 "check": '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
 "arrow": '<path d="M5 12h14M13 6l6 6-6 6"/>', "arrowup": '<path d="M12 19V5M6 11l6-6 6 6"/>',
 "arrowdown": '<path d="M12 5v14M6 13l6 6 6-6"/>',
 "open": '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
 "clock": '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 "shield": '<path d="m12 3 8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/>',
 "shieldok": '<path d="m12 3 8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
 "lock": '<rect x="5.5" y="11" width="13" height="9" rx="1.5"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
 "key": '<circle cx="8" cy="15.5" r="4"/><path d="m11 12.5 9-9M16 7.5l3 3M13.5 10l2 2"/>',
 "eye": '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
 "pause": '<path d="M9 5v14M15 5v14"/>', "play": '<path d="m7 5 12 7-12 7z"/>',
 "stop": '<rect x="6" y="6" width="12" height="12" rx="1"/>',
 "user": '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
 "userok": '<circle cx="10" cy="8" r="3.5"/><path d="M3 20a7 7 0 0 1 12.5-4.3M16 18l2 2 4-4"/>',
 "mail": '<rect x="3" y="5.5" width="18" height="13" rx="1.5"/><path d="m3 7 9 6 9-6"/>',
 "phone": '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 17.5h2"/>',
 "globe": '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 3 2.6 15 0 18M12 3c-2.6 3-2.6 15 0 18"/>',
 "link": '<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
 "doc": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>',
 "edit": '<path d="m4 20 1-4L16 5l3 3L8 19zM14 7l3 3"/>',
 "copy": '<rect x="9" y="9" width="11" height="11" rx="1.5"/><path d="M5 15H4V4h11v1"/>',
 "filter": '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
 "more": '<circle cx="5.5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18.5" cy="12" r="1"/>',
 "terminal": '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="m7 10 3 2-3 2M12 15h5"/>',
 "code": '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
 "star": '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17l-5.4 2.8 1.1-6.1L3.2 9.4l6.1-.8z"/>',
 "flag": '<path d="M5 21V4h12l-2 4 2 4H5"/>',
 "zap": '<path d="M13 3 5 13h6l-1 8 8-10h-6z"/>',
 "layers": '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12.5 9 5 9-5M3 17l9 5 9-5"/>',
 "compass": '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
 "sounding": '<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="1"/>',
 "download": '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', "upload": '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
 "refresh": '<path d="M20 5v5h-5M4 19v-5h5"/><path d="M18.5 10A7 7 0 0 0 6 8l-2 2M5.5 14A7 7 0 0 0 18 16l2-2"/>',
 "alert": '<path d="m12 4 9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
 "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
 "help": '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8M12 17h.01"/>',
 "image": '<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="m4 16 5-5 4 4 3-3 4 4"/><circle cx="9" cy="9" r="1.5"/>',
 "video": '<rect x="3.5" y="6" width="12" height="12" rx="1.5"/><path d="m15.5 10 5-3v10l-5-3z"/>',
 "cpu": '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
 "data": '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
 "server": '<rect x="4" y="4" width="16" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="16" height="6.5" rx="1.5"/><path d="M8 7.2h.01M8 16.8h.01"/>',
 "building": '<path d="M5 21V4h9v17M14 9h5v12M8 8h3M8 12h3M8 16h3M3 21h18"/>',
 "wallet": '<path d="M4 6h14v3"/><path d="M4 6v12h16V9H4"/><path d="M16 13.5h.01"/>',
 "pr": '<circle cx="6" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/><path d="M6 8v8M18 16V9a3 3 0 0 0-3-3h-3M14 4l-2 2 2 2"/>',
 "megaphone": '<path d="M4 10v4h3l8 4V6l-8 4z"/><path d="M18 9a4 4 0 0 1 0 6M7 14v4"/>',
 "list": '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
 "grid": '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
 "map": '<path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
 "diagram": '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
 "tag": '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1"/>',
 "trend": '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
 "gauge": '<path d="M4 18a9 9 0 1 1 16 0"/><path d="m12 14 4-5"/>',
 "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19"/>',
 "moon": '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
 "at": '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a2.5 2.5 0 0 0 5 0v-1a9 9 0 1 0-3.5 7.1"/>',
 "flask": '<path d="M9 3h6M10 3v6l-5 9.5A1.5 1.5 0 0 0 6.4 21h11.2a1.5 1.5 0 0 0 1.4-2.5L14 9V3M7.5 15h9"/>',
 "scale": '<path d="M12 4v16M7 20h10M5 7h14"/><path d="m5 7-2.5 6a2.7 2.7 0 0 0 5 0zM19 7l-2.5 6a2.7 2.7 0 0 0 5 0z"/>',
 "route": '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7"/>',
 "cursor": '<path d="m5 3 14 7-6 2-2 6z"/>',
 "hand": '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5v-6a1.5 1.5 0 0 1 3 0V11M14 6.5a1.5 1.5 0 0 1 3 0V12M17 9a1.5 1.5 0 0 1 3 0v6a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-5-2.7L4.3 13.5a1.5 1.5 0 0 1 2.5-1.7L8 13.5"/>',
 "history": '<path d="M4 5v5h5"/><path d="M4.5 13.5A8 8 0 1 0 6 7.5L4 10"/><path d="M12 8v4.5l3 1.5"/>',
 "fork": '<circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="12" cy="19" r="2"/><path d="M6 7v2a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V7M12 12v5"/>',
 "quote": '<path d="M5 17c0-5.5 1.5-8.5 5-10M13 17c0-5.5 1.5-8.5 5-10"/>',
 "target": '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
 "trash": '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
 "menu": '<path d="M4 7h16M4 12h16M4 17h16"/>',
 "expand": '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
 "drag": '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
 "wand": '<path d="m5 19 10-10M13.5 7.5l3 3"/><path d="M18 3v3M16.5 4.5h3M20 12v2M19 13h2M9 3v2M8 4h2"/>',
}

def icon(name, extra=""):
    if name not in I:
        raise SystemExit(f"unknown icon [[ic:{name}]]")
    body = re.sub(r"<(\w+)([^>]*?)/>", r"<\1\2></\1>", I[name])
    cls = ("ic " + extra).strip()
    return f'<svg class="{cls}" viewBox="0 0 24 24" aria-hidden="true">{body}</svg>'

LOGO = ('<svg class="logo" viewBox="0 0 26 26" aria-hidden="true">'
        '<circle cx="13" cy="13" r="11.25" fill="none" stroke="currentColor" stroke-width="1.5"></circle>'
        '<path d="M13 1.75v3.5M13 20.75v3.5M1.75 13h3.5M20.75 13h3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"></path>'
        '<path d="M13 13 18.6 7.4" fill="none" style="stroke: var(--brand)" stroke-width="2" stroke-linecap="round"></path>'
        '<circle cx="18.6" cy="7.4" r="2.8" style="fill: var(--brand)"></circle>'
        '<circle cx="13" cy="13" r="1.6" fill="currentColor"></circle></svg>')

# ---------------------------------------------------------------- navigation
APP_NAV = [
 ("Work", [("today", "Today", "home", "Main", None), ("approvals", "Approvals", "approve", "Approvals", ("4", True)),
           ("inbox", "Inbox", "inbox", "Inbox", ("7", False)), ("calendar", "Calendar", "calendar", "Calendar", None),
           ("chats", "Chats", "chat", "Chats", None), ("review", "Weekly review", "compass", "WeeklyReview", None)]),
 ("Products", [("mrfix", "MrFix", "@mrfix", "ProductOverview", None), ("pad", "Pad", "@pad", "ProductStores", None),
               ("hopsesh", "hopsesh", "@hopsesh", "ProductOpenSource", None), ("products", "All products", "box", "Products", None)]),
 ("Reach", [("opportunities", "Opportunities", "radar", "Opportunities", ("12", False)), ("placements", "Placements", "pin", "Placements", None),
            ("leads", "Leads", "idcard", "Leads", None), ("sequences", "Sequences", "send", "Sequences", None),
            ("rulebook", "Rulebook", "book", "Rulebook", None)]),
 ("Measure", [("numbers", "Numbers", "chart", "Numbers", None), ("insights", "Insights", "bulb", "Insights", ("3", False))]),
 # The Agents group is shown in Power mode only (design 05 section 2). In Simple mode the
 # way in is the "agents working" control in the top bar.
 ("Agents", [("agents", "Agents", "bot", "Agents", None), ("runs", "Runs", "pulse", "Runs", None),
             ("knowledge", "Knowledge", "library", "Knowledge", None)], "power"),
 ("Setup", [("connections", "Connections", "plug", "Connections", None), ("accounts", "Accounts and browser", "screen", "Accounts", None),
            ("settings", "Settings", "sliders", "Settings", None)]),
]
ADMIN_NAV = [
 ("Platform", [("operations", "Operations", "pulse", "AdminOperations", None), ("customers", "Customers", "building", "AdminCustomers", None),
               ("abuse", "Abuse", "shield", "AdminAbuse", ("1", True)), ("support", "Support", "eye", "AdminSupport", None)]),
 ("Intelligence", [("ai", "AI", "cpu", "AdminAI", None), ("instructions", "Instructions and playbooks", "layers", "AdminInstructions", None),
                   ("knowledge", "Knowledge review", "library", "AdminKnowledge", ("9", False)), ("rulebook", "Rulebook", "book", "AdminRulebook", None)]),
 ("Plumbing", [("connectors", "Connectors", "plug", "AdminConnectors", None), ("runners", "Runners", "server", "AdminRunners", None),
               ("records", "Records", "history", "AdminRecords", None)]),
]
PRODUCTS = {
 "mrfix": ("MrFix", "M", "Business platform", "Plan reviews for architecture and engineering studios",
           ["overview", "profile", "plan", "campaigns", "search", "answers", "communities", "assets", "numbers"]),
 "pad": ("Pad", "P", "Store app", "Turns an iPad or Android tablet into a pressure-sensitive pen tablet for a Mac or PC",
         ["overview", "profile", "plan", "campaigns", "stores", "search", "answers", "communities", "assets", "numbers"]),
 "hopsesh": ("hopsesh", "h", "Open source", "Continue a coding-agent session on another machine or in another agent",
             ["overview", "profile", "plan", "campaigns", "oss", "search", "answers", "communities", "assets", "numbers"]),
}
TABS = {"overview": ("Overview", "ProductOverview"), "profile": ("Profile and facts", "ProductProfile"), "plan": ("Plan", "ProductPlan"),
        "campaigns": ("Campaigns", "Campaign"), "search": ("Search", "ProductSearch"), "answers": ("AI answers", "ProductAIAnswers"),
        "stores": ("Stores", "ProductStores"), "oss": ("Open source", "ProductOpenSource"), "communities": ("Communities", "ProductCommunities"),
        "assets": ("Assets", "ProductAssets"), "numbers": ("Numbers", "ProductNumbers")}
NIGHT = ["Main", "ProductAIAnswers", "Draft", "Agents"]   # also built in the night theme
PHONE_TABS = [("today", "Today", "home", "PhoneToday"), ("approvals", "Approvals", "approve", "PhoneApproval"),
              ("inbox", "Inbox", "inbox", "PhoneInbox"), ("status", "Status", "pulse", "PhoneStatus")]

# ---------------------------------------------------------------- fragments
META_RE = re.compile(r"\A\s*<!--(.*?)-->", re.S)

def read_fragment(path):
    text = path.read_text()
    m = META_RE.match(text)
    if not m:
        raise SystemExit(f"{path}: must start with a <!-- key: value --> header")
    meta = {}
    for line in m.group(1).strip().splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    body = text[m.end():].strip()
    meta.setdefault("name", path.stem)
    meta.setdefault("title", meta["name"])
    meta.setdefault("shell", "app")
    meta.setdefault("page", "daily")
    meta.setdefault("row", "Screens")
    meta["group"] = path.parent.name
    meta["path"] = path
    return meta, body

def href(name, names):
    return f"{name}.dc.html" if name in names else "#"

def nav_html(nav, active, names, power=True):
    out = []
    for group in nav:
        label, items = group[0], group[1]
        if len(group) > 2 and group[2] == "power" and not power:
            continue
        out.append(f'<div class="navgroup"><div class="navlabel">{label}</div>')
        for nid, text, ic, target, count in items:
            mark = f'<span class="pdot {ic[1:]}"></span>' if ic.startswith("@") else icon(ic)
            cnt = ""
            if count:
                cnt = f'<span class="count{" hot" if count[1] else ""}">{count[0]}</span>'
            on = " on" if nid == active else ""
            cur = ' aria-current="page"' if on else ""
            out.append(f'<a class="nav{on}" href="{href(target, names)}"{cur}>{mark}<span class="trunc">{text}</span>{cnt}</a>')
        out.append("</div>")
    return "".join(out)

def crumbs_html(text):
    parts = [p.strip() for p in text.split("/") if p.strip()]
    bits = []
    for i, p in enumerate(parts):
        bits.append(f"<b>{p}</b>" if i == len(parts) - 1 else f"<span>{p}</span>")
    return '<span class="sep">/</span>'.join(bits)

def topbar(meta, admin=False):
    power = meta.get("mode", "simple") == "power"
    crumbs = crumbs_html(meta.get("crumbs", meta["title"]))
    mode = "" if admin else (
        '<div class="seg" role="group" aria-label="Mode">'
        f'<button type="button" class="{"" if power else "on"}">Simple</button>'
        f'<button type="button" class="{"on" if power else ""}">Power</button></div>')
    who = ("PA" if admin else "DR")
    live = ("" if admin else '<a class="btn" href="Agents.dc.html"><span class="dot sea"></span>3 agents working</a>')
    return ('<header class="topbar"><div class="crumbs">' + crumbs + '</div><div class="grow"></div>'
            '<button type="button" class="omni">' + icon("search", "s14") + '<span class="grow trunc" style="text-align:left">Search, or run any operation</span><span class="kbd">⌘K</span></button>'
            + mode + live +
            '<button type="button" class="btn icon ghost" aria-label="Notifications">' + icon("bell") + '</button>'
            f'<span class="av" title="Signed in">{who}</span></header><div class="ruler"></div>')

def agentbar(text):
    return ('<div class="agentbar"><span class="pulse"></span><b>Dana\'s coding agent</b><span>' + text + '</span>'
            '<span class="grow"></span><span class="mono xs">showing: checkpoints</span>'
            '<button type="button" class="btn">Stop showing</button><button type="button" class="btn">Disconnect</button></div>')

def product_head(meta, names):
    key = meta["product"]
    name, letter, ptype, line, tabs = PRODUCTS[key]
    active = meta.get("tab", "overview")
    t = []
    for tid in tabs:
        label, target = TABS[tid]
        on = " on" if tid == active else ""
        t.append(f'<a class="tab{on}" href="{href(target, names)}">{label}</a>')
    return ('<div class="prodhead"><div class="prodmark ' + key + '">' + letter + '</div>'
            '<div class="col g2 grow"><div class="row g8 wrap"><h1 style="font-size: 22px; line-height: 28px">' + name + '</h1>'
            '<span class="tag buff">' + ptype + '</span><span class="chip ok">Plan running</span></div>'
            '<div class="small dim">' + line + '</div></div>'
            '<div class="row g8 wrap"><a class="btn" href="' + href("Chats", names) + '">' + icon("chat", "s14") + 'Ask the supervisor</a>'
            '<button type="button" class="btn ink">' + icon("plus", "s14") + 'New campaign</button></div></div>'
            '<nav class="tabs" aria-label="Product sections">' + "".join(t) + '</nav>')

def shell(meta, body, names):
    kind = meta["shell"]
    night = " theme-night" if meta.get("theme") == "night" else ""
    if kind == "raw":
        return body
    if kind == "sheet":
        return f'<div class="sx sheet{night}">{body}</div>'
    if kind == "bare":
        head = ('<header class="barehead"><a class="row g8" href="' + href("Main", names) + '">' + LOGO +
                '<span class="wordmark">Super<b>SEO</b></span></a><div class="grow"></div>' + meta.get("barehead", "") + '</header>')
        return f'<div class="sx bare{night}">{head}{body}</div>'
    if kind == "phone":
        tabs = ""
        if meta.get("phtab"):
            tabs = '<nav class="ph-tabs" aria-label="Sections">' + "".join(
                f'<a class="{"on" if tid == meta["phtab"] else ""}" href="{href(target, names)}">{icon(ic, "s20")}<span>{label}</span></a>'
                for tid, label, ic, target in PHONE_TABS) + "</nav>"
        return f'<div class="sx phone{night}">{body}{tabs}</div>'
    admin = kind == "admin"
    nav = nav_html(ADMIN_NAV if admin else APP_NAV, meta.get("nav", ""), names,
                   power=admin or meta.get("mode", "simple") == "power")
    home = href("AdminOperations" if admin else "Main", names)
    brand = ('<a class="brandbar" href="' + home + '">' + LOGO + '<span class="wordmark">Super<b>SEO</b></span>' +
             ('<span class="tag ink">ADMIN</span>' if admin else "") + '</a>')
    if admin:
        org = '<div class="orgsw"><span class="orgmark">P</span><span class="col g0 grow"><span class="strong small trunc">Platform</span><span class="xs faint">admin.superseo.codonic.dev</span></span></div>'
        foot = '<div class="sidefoot"><span class="sample">Sample data for design review</span></div>'
    else:
        org = ('<button type="button" class="orgsw"><span class="orgmark">C</span><span class="col g0 grow" style="text-align:left"><span class="strong small trunc">Codonic</span>'
               '<span class="xs faint">3 products</span></span>' + icon("down", "s14") + '</button>')
        foot = ('<div class="sidefoot"><div class="row g8"><span class="av">DR</span><span class="col g0 grow"><span class="small strong trunc">Dana Reyes</span>'
                '<span class="xs faint">Owner</span></span></div><span class="sample">Sample data for design review</span></div>')
    side = f'<nav class="side" aria-label="Main">{brand}{org}{nav}{foot}</nav>'
    bar = agentbar(meta["agentbar"]) if meta.get("agentbar") else ""
    ph = product_head(meta, names) if meta.get("product") else ""
    cls = "sx app" + (" admin theme-night" if admin else night)
    return f'<div class="{cls}">{bar}{side}<div class="main">{topbar(meta, admin)}{ph}{body}</div></div>'

# ---------------------------------------------------------------- lint
VOID = {"br", "img", "input", "hr", "meta", "link", "col", "source", "wbr"}
SVG_SELF = {"path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "stop", "use"}
EMOJI = re.compile("[\U0001F000-\U0001FAFF\u2600-\u26FF\u2700-\u27BF\u2B50\u2B06\u2705\u274C]")

class Lint(html.parser.HTMLParser):
    def __init__(self, name):
        super().__init__(convert_charrefs=False)
        self.name, self.stack, self.errors = name, [], []
    def handle_starttag(self, tag, attrs):
        for k, v in attrs:
            if v is None:
                self.errors.append(f"attribute without a value: <{tag} {k}>")
            if k.startswith("on"):
                self.errors.append(f"event attribute on <{tag}>")
            if k in ("colspan", "rowspan"):
                self.errors.append("colspan/rowspan is not allowed in tables")
        if tag in ("iframe", "object", "embed", "script"):
            self.errors.append(f"<{tag}> is not allowed")
        if tag not in VOID:
            self.stack.append((tag, self.getpos()[0]))
    def handle_startendtag(self, tag, attrs):
        if tag not in VOID and tag not in SVG_SELF:
            self.errors.append(f"self-closed <{tag}/> (close it with </{tag}>)")
    def handle_endtag(self, tag):
        if tag in VOID:
            return
        if not self.stack or self.stack[-1][0] != tag:
            want = self.stack[-1] if self.stack else ("nothing", 0)
            self.errors.append(f"line {self.getpos()[0]}: </{tag}> closes <{want[0]}> opened on line {want[1]}")
            for i in range(len(self.stack) - 1, -1, -1):
                if self.stack[i][0] == tag:
                    del self.stack[i:]
                    break
        else:
            self.stack.pop()
    def handle_entityref(self, name):
        if name not in ("amp", "lt", "gt", "quot"):
            self.errors.append(f"entity &{name}; (write the character itself)")

def lint(name, body):
    p = Lint(name)
    p.feed(body)
    p.close()
    errs = p.errors[:]
    for tag, line in p.stack:
        errs.append(f"<{tag}> opened on line {line} is never closed")
    if "{{" in body or "}}" in body:
        errs.append("double braces are template holes on the canvas: remove them")
    if EMOJI.search(body):
        errs.append("emoji found: use [[ic:name]] icons")
    if re.search(r"<\w+[^>]*\s\w+=[^\"'\s>][^>]*>", re.sub(r'"[^"]*"', '""', body)):
        errs.append("an attribute value is not quoted")
    if "<!--" in body:
        errs.append("HTML comment in the body: remove it")
    return errs

# ---------------------------------------------------------------- build
def kit_css():
    css = KIT.read_text()
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = "\n".join(l.rstrip() for l in css.splitlines() if l.strip())
    return css.replace("}}", "}\n}").replace("{{", "{\n{")

def expand(body):
    def rep(m):
        parts = m.group(1).split()
        return icon(parts[0], " ".join(parts[1:]))
    body = re.sub(r"\[\[ic:([^\]]+)\]\]", rep, body)
    body = body.replace("[[logo]]", LOGO)
    body = re.sub(r"<(path|circle|rect|line|polyline|polygon|ellipse|stop|use)\b([^>]*?)\s*/>", r"<\1\2></\1>", body)
    return body

def artboard(meta, markup, css, w, h):
    title = meta["title"].replace("&", "&amp;").replace("<", "&lt;")
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="{FONTS}">
<style>
body{{margin:0}}
{css}
</style>
</helmet>
{markup}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{h}}}}}'>
class Component extends DCLogic {{
renderVals() {{
return {{}};
}}
}}
</script>
</body>
</html>
"""

def chrome(args, timeout=120, tries=4):
    """Run headless Chrome. A busy machine makes it time out, so try again before giving up."""
    last = None
    for n in range(tries):
        with tempfile.TemporaryDirectory() as ud:
            cmd = [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
                   "--no-default-browser-check", f"--user-data-dir={ud}", *args]
            try:
                return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
            except subprocess.TimeoutExpired as e:
                last = e
                time.sleep(2 + 3 * n)
    raise last

def measure(file, w):
    for n in range(3):
        r = chrome([f"--window-size={w},900", "--virtual-time-budget=9000", "--dump-dom", file.as_uri()])
        mh = re.search(r'data-h="(\d+)"', r.stdout)
        mw = re.search(r'data-sw="(\d+)"', r.stdout)
        if mh:
            return int(mh.group(1)), int(mw.group(1)) if mw else w
        time.sleep(2)
    raise SystemExit(f"could not measure {file.name}: {r.stderr[-400:]}")

def shot(file, w, h, out, scale):
    chrome([f"--window-size={w},{h}", f"--force-device-scale-factor={scale}", "--virtual-time-budget=9000",
            f"--screenshot={out}", file.as_uri()])

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", default=[])
    ap.add_argument("--shots", action="store_true")
    ap.add_argument("--full", action="store_true", help="full-size screenshots (default is half size)")
    ap.add_argument("--no-measure", action="store_true")
    args = ap.parse_args()
    for d in (OUT, SHOTS, CACHE):
        d.mkdir(exist_ok=True)
    (OUT / "support.js").write_text((ROOT / "support.local.js").read_text())
    css = kit_css()
    frags = []
    for p in sorted(SCREENS.glob("*/*.html")):
        mine = not args.only or p.stem in args.only or p.parent.name in args.only
        try:
            frags.append(read_fragment(p))
        except (SystemExit, OSError, UnicodeDecodeError):
            if mine:
                raise
    for base in NIGHT:
        for m, b in list(frags):
            if m["name"] == base:
                n = dict(m, name=base + "Night", title=m["title"] + ", night", page="language",
                         row="The night theme", theme="night", order=str(900 + NIGHT.index(base)))
                n["group"] = "night"
                frags.append((n, b))
    names = {m["name"] for m, _ in frags}
    if len(names) != len(frags):
        seen, dup = set(), set()
        for m, _ in frags:
            (dup if m["name"] in seen else seen).add(m["name"])
        raise SystemExit(f"duplicate screen names: {sorted(dup)}")
    page_ids = {p for p, _ in PAGES}
    todo, failed = [], False
    for meta, body in frags:
        if meta["page"] not in page_ids:
            raise SystemExit(f'{meta["path"]}: unknown page "{meta["page"]}"')
        pick = not args.only or meta["name"] in args.only or meta["group"] in args.only
        errs = lint(meta["name"], body) if pick else []
        if errs:
            failed = True
            print(f'\n{meta["path"].relative_to(ROOT)}:')
            for e in errs:
                print("  - " + e)
        todo.append((meta, body, pick))
    if failed:
        raise SystemExit("\nfix the problems above and build again")

    def build_one(item):
        meta, body, pick = item
        kind = meta["shell"]
        w = int(meta.get("w", 390 if kind == "phone" else 1440))
        fixed = int(meta["h"]) if meta.get("h") else (844 if kind == "phone" else None)
        markup = shell(meta, expand(body), names)
        key = hashlib.sha1((markup + css + str(w)).encode()).hexdigest()
        cfile = CACHE / (meta["name"] + ".json")
        cached = json.loads(cfile.read_text()) if cfile.exists() else {}
        out = OUT / (meta["name"] + ".dc.html")
        note = ""
        if cached.get("key") == key and out.exists() and not (pick and args.shots):
            h = cached["h"]
        else:
            out.write_text(artboard(meta, markup, css, w, fixed or 900))
            if args.no_measure and cached.get("h"):
                h = cached["h"]
            else:
                mh, sw = measure(out, w)
                h = fixed or (-(-mh // 4) * 4)
                if fixed and mh > fixed + 1:
                    note += f"  content is {mh}px tall, taller than its {fixed}px frame"
                # headless Chrome will not make a window narrower than 500px, so a
                # 390px phone frame always measures 500 wide: skip the check below that
                if sw > w + 1 and w >= 500:
                    note += f"  content is {sw}px wide, wider than its {w}px frame"
            out.write_text(artboard(meta, markup, css, w, h))
            cfile.write_text(json.dumps({"key": key, "h": h}))
            if pick and args.shots:
                shot(out, w, h, SHOTS / (meta["name"] + ".png"), 1 if args.full else 0.5)
        meta["w"], meta["h_px"] = w, h
        if pick:
            print(f'{meta["name"]:28s} {w} x {h}{note}')
        return meta

    if args.only:
        todo = [t for t in todo if t[2]]
        if not todo:
            raise SystemExit("nothing matches --only " + " ".join(args.only))
    with ThreadPoolExecutor(max_workers=3 if args.only else 4) as ex:
        metas = list(ex.map(build_one, todo))
    if args.only:
        print("\n(--only: canvas.json not rewritten)")
        return

    # ------------------------------------------------------------ canvas.json
    boards, order, notes = {}, [], {}
    def okey(m):
        return (float(m.get("order", 500)), m["name"])
    for pid, pname in PAGES:
        on_page = [m for m in metas if m["page"] == pid]
        rows = []
        for m in sorted(on_page, key=okey):
            if m["row"] not in rows:
                rows.append(m["row"])
        y = 0
        for ri, row in enumerate(rows):
            ms = sorted([m for m in on_page if m["row"] == row], key=okey)
            x = 0
            for m in ms:
                f = m["name"] + ".dc.html"
                b = {"x": x, "y": y, "w": m["w"], "h": m["h_px"], "title": m["title"], "page": pid}
                if m["shell"] in ("app", "admin", "bare"):
                    b["expand"] = "fill"
                if m["shell"] in ("app", "admin", "bare", "phone"):
                    b["is_interactive"] = True
                boards[f] = b
                order.append(f)
                x += m["w"] + 80
            notes[f"t-{pid}-{ri}"] = {"x": 0, "y": y - 300, "text": row, "kind": "title1", "maxW": max(x - 80, 800), "page": pid}
            y += max(m["h_px"] for m in ms) + 120 + 320
    if "Main.dc.html" in order:
        order.remove("Main.dc.html")
        order.insert(0, "Main.dc.html")
    used = {b["page"] for b in boards.values()}
    canvas = {"v": 3, "createdOnFiles": {"v": 1, "at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
              "title": CANVAS_TITLE, "launch": {"view": "canvas"},
              "pages": [{"id": p, "name": n} for p, n in PAGES if p in used],
              "boards": boards, "order": order, "notes": notes, "designSystems": []}
    old = OUT / "canvas.json"
    if old.exists():
        try:
            canvas["createdOnFiles"] = json.loads(old.read_text())["createdOnFiles"]
        except Exception:
            pass
    old.write_text(json.dumps(canvas, indent=1))
    dead = {}
    for m, body, _ in todo:
        for t in set(re.findall(r'href="([A-Za-z0-9_]+)\.dc\.html', body)):
            if t not in names:
                dead.setdefault(t, []).append(m["name"])
    if dead:
        print("\nlinks to screens that do not exist:")
        for t, src in sorted(dead.items()):
            print(f"  {t}  <-  {', '.join(sorted(set(src)))}")
    print(f"\n{len(boards)} artboards on {len(used)} pages -> {OUT.relative_to(ROOT)}/canvas.json")

if __name__ == "__main__":
    main()
