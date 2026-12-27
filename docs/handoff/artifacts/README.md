# Published pages of the project, saved for whoever continues

Saved 2026-12-27.

| Folder | What it is | Where it comes from |
|---|---|---|
| `platform-design/` | The design canvas "SuperSEO platform design": 109 boards on 11 pages (`canvas.json` lays them out, one `<Name>.dc.html` per board, `support.js`). It is the build folder as it was last sent to the canvas | Generated from `mockups/` by `cd mockups && python3 build.py --shots`, which writes `mockups/project/` (ignored by git). This folder is a copy of that one |
| (not copied) | The pitch deck "SuperSEO pitch", 41 slides | Its files are already in the repository: `pitch/deck/project/` (`deck.json`, `deck.css`, `slides/`), pictures in `pitch/deck/img/` |

Both pages live in the owner's account at the tool that hosts them and are private to him. They could not be read back
from that service at the time of the handoff (the account of the session that wrote this could not open them), so
these are the local sources that were published, not a download. If a board here and its source in
`mockups/screens/` differ, the source and the design chapters win.

The three narrated films are not in git (415 MB): they are in `pitch/out/` on the owner's Mac and can be rendered again
from `pitch/` with `node engine/render.mjs <film> --workers 8`.
