# Mockups

High-fidelity mockups of every SuperSEO screen and workflow, written as plain HTML fragments
and built into artboards for a design canvas.

| Path | What |
|---|---|
| `kit/kit.css` | The design kit, "Chartroom": tokens for day and night, and every component |
| `kit/KIT.md` | How to write a screen, the pieces, the rules |
| `kit/WORLD.md` | The sample organization, products, people and numbers every screen shares |
| `kit/DIAGRAMS.md` | How a workflow diagram is drawn |
| `kit/briefs/` | What each screen must show, by area |
| `screens/<area>/<Name>.html` | One screen each: a header comment, then markup |
| `flowgen/` | The generator for the workflow diagrams |
| `tools/screen_text.py` | Prints a screen as plain text, for reading and checking: `python3 tools/screen_text.py Main` |
| `build.py` | Wraps each screen in the app shell, inlines the kit, measures it, writes `project/` |

```
python3 build.py                      # build everything and write project/canvas.json
python3 build.py --shots              # also take screenshots into shots/
python3 build.py --only Main --shots --full
```

`project/`, `shots/`, `.cache/` and `.publish/` are generated and not kept in git. Screenshots need Google
Chrome. To change the look everywhere, change `kit/kit.css` and build again.

All data in the screens is sample data for design review.
