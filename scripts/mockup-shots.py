#!/usr/bin/env python3
"""Writes a mockup as one plain page, for the comparison of scripts/screen-shot.sh.

  python3 scripts/mockup-shots.py <folder> <Name>...

The page is what mockups/build.py makes of the screen, without the canvas around it. Nothing is written in
mockups/. The answer on standard output is JSON: for each name its file, its width, and its height, which is null
where the page has the height of what is in it. A name that ends in Night is the screen in the night theme.
"""
import importlib.util, json, sys
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent


def load():
    spec = importlib.util.spec_from_file_location("mockup_build", ROOT / "mockups" / "build.py")
    build = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(build)
    return build


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    build = load()
    files = {path.stem: path for path in build.SCREENS.glob("*/*.html")}
    names = set(files) | {name + "Night" for name in build.NIGHT}
    css = build.kit_css()
    made = {}
    for name in sys.argv[2:]:
        night = name.endswith("Night") and name not in files
        path = files.get(name[: -len("Night")] if night else name)
        if path is None:
            raise SystemExit(f"There is no mockup {name}")
        meta, body = build.read_fragment(path)
        if night:
            meta["theme"] = "night"
        phone = meta["shell"] == "phone"
        markup = build.shell(meta, build.expand(body), names)
        page = (
            '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + name + "</title>"
            '<link rel="stylesheet" href="/fonts/fonts.css"><style>body{margin:0}\n' + css + "</style></head><body>"
            + markup + "</body></html>"
        )
        file = out / f"{name}.html"
        file.write_text(page)
        made[name] = {
            "file": str(file),
            "width": int(meta.get("w", 390 if phone else 1440)),
            "height": int(meta["h"]) if meta.get("h") else (844 if phone else None),
        }
    print(json.dumps(made))


main()
