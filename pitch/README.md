# The pitch

The deck and the three films that pitch SuperSEO from its design. Everything here is made
from the real mockups in `../mockups/` and says only what the design says: nothing is built.

| Path | What it is |
|---|---|
| `BIBLE.md` | The brief: the truth rules, the story, the voice, and how a film is written |
| `videos/pitch.py` | The pitch film, as a script that writes `videos/pitch.json` |
| `videos/setup.json` | "Setting up SuperSEO" |
| `videos/using-a.json`, `videos/using-b.json` | "Using SuperSEO", parts one and two |
| `videos/pronounce.json` | Spellings the voice reads differently from the screen |
| `deck/` | The pitch deck's sources: `project/` (the slides, as kept in the Slides artifact), `img/` (the pictures cut from the mockups) and `tools/` |
| `engine/shots.py` | Sharp screenshots of every mockup, into `shots2x/` |
| `engine/locate.mjs` | Finds where a part of a mockup is, from its text |
| `engine/film.html` | The stage: frames a mockup, moves the camera, lights a part |
| `engine/render.mjs` | Renders a film: frames from headless Chrome, sound, subtitles |
| `audio/<film>/` | One narration clip for each beat |
| `out/` | The finished films, small enough to send; `out/master/` holds a larger copy where one was made (not kept in git) |

To render a film again, from this folder:

```
python3 engine/shots.py                 # once, after the mockups were built
node engine/render.mjs pitch --check    # every target on the mockups resolves
node engine/render.mjs pitch            # writes out/superseo-pitch.mp4 and .srt
```

It needs Node 22 or later, Google Chrome and ffmpeg. `--draft` uses the Mac's own voice for
any beat with no narration clip, for timing only.
