#!/usr/bin/env python3
"""Print a screen fragment as compact, readable text.

Usage:  python3 tools/screen_text.py <Name> [<Name> ...]
        python3 tools/screen_text.py --group daily
        python3 tools/screen_text.py --list

Headings become "## ...", card titles "### ...", links show their target as
[text -> Target], buttons as [button: text], table rows as "a | b | c".
Icons, styles and drawings are dropped. Use it to read what a screen shows
without reading its markup.
"""
import html
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent / "screens"


def header(src):
    meta = {}
    m = re.match(r"\s*<!--(.*?)-->", src, flags=re.S)
    if m:
        for ln in m.group(1).splitlines():
            if ":" in ln:
                k, v = ln.split(":", 1)
                meta[k.strip()] = v.strip()
    return meta


def text_of(src):
    s = re.sub(r"<!--.*?-->", "", src, flags=re.S)
    s = re.sub(r"<svg\b.*?</svg>", lambda m: aria(m.group(0)), s, flags=re.S)
    s = re.sub(r"\[\[ic:[^\]]*\]\]|\[\[logo\]\]", "", s)
    s = re.sub(r"<style\b.*?</style>", "", s, flags=re.S)
    # structure markers
    s = re.sub(r"<h1[^>]*>(.*?)</h1>", r"\n\n# \1\n", s, flags=re.S)
    s = re.sub(r"<h2[^>]*>(.*?)</h2>", r"\n\n## \1\n", s, flags=re.S)
    s = re.sub(r"<h3[^>]*>(.*?)</h3>", r"\n\n### \1\n", s, flags=re.S)
    s = re.sub(r'<a\b[^>]*href="([A-Za-z0-9_]+)\.dc\.html[^"]*"[^>]*>(.*?)</a>',
               lambda m: f"[{strip(m.group(2))} -> {m.group(1)}]", s, flags=re.S)
    s = re.sub(r"<button\b[^>]*>(.*?)</button>",
               lambda m: f"[button: {strip(m.group(1))}]" if strip(m.group(1)) else "", s, flags=re.S)
    s = re.sub(r'<input\b[^>]*?(?:value="([^"]*)")?[^>]*>',
               lambda m: f"[input: {m.group(1) or ''}]", s)
    s = re.sub(r"<textarea\b[^>]*>(.*?)</textarea>",
               lambda m: f"[textarea: {strip(m.group(1))}]", s, flags=re.S)
    s = re.sub(r"</t[hd]>", " | ", s)
    s = re.sub(r"<tr\b[^>]*>", "\n", s)
    s = re.sub(r"<(?:div|section|aside|header|footer|li|p|dt|dd|label|table|ul|ol|dl|nav|main)\b[^>]*>", "\n", s)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s)
    lines = []
    for ln in s.split("\n"):
        ln = re.sub(r"[ \t\u00a0]+", " ", ln).strip(" |")
        ln = ln.strip()
        if ln:
            lines.append(ln)
    out, prev = [], None
    for ln in lines:
        if ln != prev:
            out.append(ln)
        prev = ln
    return "\n".join(out)


def aria(svg):
    m = re.search(r'aria-label="([^"]+)"', svg)
    return f"\n[drawing: {m.group(1)}]\n" if m else ""


def strip(t):
    t = re.sub(r"\[\[ic:[^\]]*\]\]", "", t)
    t = re.sub(r"<[^>]+>", " ", t)
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def show(path):
    src = path.read_text()
    meta = header(src)
    print("=" * 78)
    print(f"SCREEN {path.stem}   (group {path.parent.name})")
    for k in ("title", "page", "row", "shell", "nav", "product", "tab", "crumbs", "w", "h"):
        if k in meta:
            print(f"  {k}: {meta[k]}")
    print("-" * 78)
    print(text_of(src))
    print()


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return
    if argv[0] == "--list":
        for d in sorted(ROOT.iterdir()):
            if d.is_dir():
                print(d.name + ": " + " ".join(sorted(p.stem for p in d.glob("*.html"))))
        return
    if argv[0] == "--group":
        for g in argv[1:]:
            for p in sorted((ROOT / g).glob("*.html")):
                show(p)
        return
    for name in argv:
        hits = list(ROOT.glob(f"*/{name}.html"))
        if not hits:
            print(f"no screen named {name}", file=sys.stderr)
            continue
        show(hits[0])


if __name__ == "__main__":
    main(sys.argv[1:])
