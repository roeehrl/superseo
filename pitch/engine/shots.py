#!/usr/bin/env python3
"""Sharp screenshots of the built mockups, for the deck and the videos.

Reads mockups/project/canvas.json for each board's size and asks headless Chrome for a
screenshot at twice the size (three times for the phone screens).
Usage: python3 engine/shots.py [Name ...]
"""
import json, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PROJ = ROOT / "mockups" / "project"
OUT = ROOT / "pitch" / "shots2x"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

def shot(item):
    name, b = item
    w, h = int(b["w"]), int(b["h"])
    scale = 3 if w < 500 else 2
    out = OUT / (name + ".png")
    src = PROJ / (name + ".dc.html")
    for n in range(4):
        with tempfile.TemporaryDirectory() as ud:
            cmd = [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
                   "--no-default-browser-check", f"--user-data-dir={ud}", f"--window-size={w},{h}",
                   f"--force-device-scale-factor={scale}", "--virtual-time-budget=9000",
                   f"--screenshot={out}", src.as_uri()]
            try:
                subprocess.run(cmd, capture_output=True, text=True, timeout=180)
                if out.exists() and out.stat().st_size > 2000:
                    return f"{name:28s} {w} x {h}  x{scale}"
            except subprocess.TimeoutExpired:
                pass
        time.sleep(2 + 3 * n)
    return f"{name:28s} FAILED"

def main():
    OUT.mkdir(exist_ok=True)
    boards = json.loads((PROJ / "canvas.json").read_text())["boards"]
    items = [(k.replace(".dc.html", ""), v) for k, v in boards.items()]
    if len(sys.argv) > 1:
        items = [i for i in items if i[0] in sys.argv[1:]]
    (OUT / "sizes.json").write_text(json.dumps(
        {n: {"w": int(b["w"]), "h": int(b["h"]), "scale": 3 if int(b["w"]) < 500 else 2,
             "title": b.get("title", n)} for n, b in
         ((k.replace(".dc.html", ""), v) for k, v in boards.items())}, indent=1))
    with ThreadPoolExecutor(max_workers=6) as ex:
        for line in ex.map(shot, items):
            print(line, flush=True)

if __name__ == "__main__":
    main()
