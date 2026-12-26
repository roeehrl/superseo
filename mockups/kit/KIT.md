# The mockup kit: how to write a screen

The look is called **Chartroom**: a navigator's chart table. Cool chart paper, hairline
linework, chart magenta for whatever needs a person, deep-water blue for whatever an agent is
doing. It was made for SuperSEO and borrows from no other product. Do not import the look of
any other app.

Read this file, `WORLD.md`, and the two finished screens before writing anything:
`screens/daily/Main.html` and `screens/surfaces/ProductAIAnswers.html`. Match their quality,
density and tone.

## 1. How it works

A screen is one file, `screens/<group>/<Name>.html`: a header comment, then markup. The build
wraps it in the app shell (side menu, top bar, product header), inlines the kit, measures the
height and writes `project/<Name>.dc.html`.

```
python3 build.py --only <Name> --shots --full    # build one screen, full-size screenshot
python3 build.py --only <group> --shots          # build your whole folder, half-size screenshots
```

Screenshots land in `shots/<Name>.png`. Look at every screen at full size at least once and fix
what you see. The build refuses markup that would break on the canvas and says why.

Do not edit `kit/kit.css`, `build.py`, another group's screens, or anything in `project/`.
If the kit lacks something, use an inline `style` on your element, with the kit's variables
(`var(--ink)`, `var(--line)`, ...). Never run `build.py` without `--only`.

## 2. The header

```html
<!--
name: Approvals            file name without extension, unique, letters and digits only
title: Approvals           shown above the artboard
page: daily                which canvas page (given in your brief)
row: The daily loop        which row of that page (given in your brief)
order: 2                   position in the row
shell: app                 app | admin | bare | phone | sheet | raw
nav: approvals             which side menu item is lit (ids are in build.py: APP_NAV, ADMIN_NAV)
crumbs: Codonic / Approvals
mode: power                only for power-user screens: lights "Power" in the top bar
product: mrfix             mrfix | pad | hopsesh: adds the product header and its tabs
tab: plan                  overview profile plan campaigns search answers stores oss communities assets numbers
agentbar: is showing you the draft it just saved     adds the blue bar of a connected coding agent
-->
<div class="content">
  ...
</div>
```

Shells:

- `app`: the main app. Your markup is one `<div class="content">`. Width 1440. The content
  area is about 1147px wide. In a `.split`, the main column is about 810px beside a normal
  aside and about 730px beside `aside wide`.
- `admin`: the admin app. Same structure, night theme, its own menu.
- `bare`: no menu: sign-in, onboarding, the approval page a coding agent opens. Your markup is
  one `<div class="barebody">`, with `.narrow` (560) or `.medium` (880) boxes inside.
- `phone`: fixed 390 x 844. Your markup is `<header class="ph-head">` then
  `<div class="ph-body">`. Add `phtab: today|approvals|inbox|status` for the tab bar. No fake
  status bar, no device frame. Nothing may overflow 844px: the build warns if it does.
- `raw`: your markup is the whole artboard root and must carry `class="sx"`. For diagrams.

## 3. Hard rules (the build checks most of them)

- Plain static markup only. No `<script>`, no event attributes, no `<iframe>`, no comments in
  the body, no double curly braces anywhere.
- Close every element. Quote every attribute. No attribute without a value.
- No emoji. Icons are `[[ic:name]]` (add `s12`, `s14`, `s20`, `s24` for size:
  `[[ic:check s14]]`). The names are the keys of `I` in `build.py`. The mark is `[[logo]]`.
- Write characters themselves: `·`, `→`, `–`, `’`, `“ ”`, `×`, `⌘`. Only `&amp;` `&lt;` `&gt;`
  as entities.
- Real elements: `<button type="button">`, `<a href>`, `<input>` with a `<label>`. Icon-only
  buttons get `aria-label`. Never a clickable `<div>`.
- Link screens to each other with `<a href="Name.dc.html">`. The names of all screens are in
  your brief. A link to a screen that does not exist yet is fine.
- Lay groups out with flex or grid and `gap`. No fixed pixel widths on the page. Wide tables go
  in `<div class="scrollx">`. Nothing may make the page wider than its frame: the build warns.
- Text must be readable: use `--ink`, `--ink-2`, `--ink-3` on the paper colours. Do not invent
  lighter greys.
- One hero per screen at most. No gradients, no drop shadows on cards, no coloured left
  borders, no decorative illustration. The decoration is the linework.

### Tables

A data table is a real `<table class="t">` (add `dense` for tight rows):

```html
<div class="scrollx">
  <table class="t" style="min-width: 640px">
    <thead><tr>
      <th scope="col" style="width: 40%">Venue</th><th scope="col" style="width: 30%">Route</th><th scope="col" style="width: 30%">Clicks</th>
    </tr></thead>
    <tbody>
      <tr><th scope="row"><span class="strong">Hacker News</span></th><td><span class="route hand">By hand</span></td><td class="num">31</td></tr>
    </tbody>
  </table>
</div>
```

One header row. Every row has the same number of cells. Widths in `%` on the header cells
only. The first cell of a row is `<th scope="row">`. No `colspan`, no `rowspan`: a group of
rows gets its own table under its own heading. Numbers get `class="num"`. Put flex layouts
inside a cell in a `<div class="cell">` (one line) or `<div class="cell2">` (two lines), never
on the cell. A highlighted row is `<tr class="sel">`. Lists of things that are not records
(a queue, a feed) are `.list` with `.li`, not tables.

### Charts

A chart's plot is one inline `<svg class="plot" viewBox="..." role="img" aria-label="...">`.
Classes: `grid`, `axis`, `ln` (+ `brand`, `sea`, `ok`, `mute`, `dash`), `area` (+ `brand`,
`buff`), `pt` (+ `brand`, `fill`), `bar` (+ `brand`, `sea`, `mute`), `<text>` for axis labels.
Give it a legend in markup (`.legend`), and say what it shows in the `aria-label`. Small trend:
`<svg class="spark" viewBox="0 0 72 22">` with one `<path>` and one `<circle>`.

Anything that is a sample (an AI answer share, a rank reading) is drawn as a **sounding**:
a dot with its range. Never a bare number, never a gauge.

```html
<div class="snd"><div class="snd-track"><span class="snd-range" style="left: 15%; width: 15%"></span><span class="snd-dot" style="left: 22%"></span></div><span class="snd-v">22% <small>15–30</small></span></div>
```

`snd mute` for others, `snd sea` for an agent's figure.

## 4. The pieces

Type: `h1` (page title, one per screen, write it as a sentence that says something, not a
label), `h2`, `h3` (card titles), `.eyebrow` (small caps mono label), `.display` (big numbers),
`.mono`, `.small`, `.xs`, `.lg`, `.dim`, `.faint`, `.strong`, `.trunc`, `.pretty`,
`.c-brand .c-sea .c-ok .c-wait .c-danger`, `.link`.

**Outside voices.** Anything the outside world wrote (an AI engine's answer, a forum post,
a reply to an email, a search query, a review) is set in `.voice` (`sm`, `lg`): serif italic.
What the platform says is upright sans. Inside a voice, `<b>` marks our product and
`<span class="them">` marks another. Longer outside text sits in
`<div class="untrusted"><div class="cap">[[ic:quote s12]]From the thread</div>...</div>`.

Layout: `.row` (+ `top`, `base`, `stretch`, `wrap`, `spread`, `end`), `.col`, `.grow`,
`.g4 … .g32`, `.mt4 … .mt32`, `.cols` (auto grid of equal cards: `c160 c200 c240 c340 c420`
set the minimum card width), `.split` with `.primary` and `.aside` (`wide`, `narrow`),
`.stack`, `.hr`, `.scrollx`.

Page head:

```html
<div class="pagehead">
  <div><div class="eyebrow">Tuesday 12 January 2027</div><h1 class="mt4">Four things wait for your yes.</h1><p class="sub">One line that says what this screen is for.</p></div>
  <div class="actions"><button type="button" class="btn">Secondary</button><button type="button" class="btn primary">Main action</button></div>
</div>
```

Surfaces: `.card` with `.card-h` (title row), `.card-b` (`tight`, `flush`), `.card-f`
(footer). `.panel` (soft fill), `.well` (outlined, chart paper), `.contours` on one hero card.
`.sechead` with `.idx` and `.rule` for a numbered section. `.kpis` holding `.kpi` cells (see
`Main.html`).

Controls: `.btn` (+ `primary` magenta, the one main action on a screen; `ink` black; `sea`
blue, for agent actions; `ghost`; `danger`; `sm`, `lg`, `icon`, `block`), `.field` with
`<label>` and `.input` / `.select` / `.textarea` and `.hint`, `.seg` (segmented choice: the
chosen child has `on`), `.switch` (`on`), `.check` (`on`), `.radio` (`on`), `.kbd`.

State:

| Piece | Use |
|---|---|
| `.chip` + `ok` `wait` `danger` `sea` `brand` `line` `plain` | A status. `brand` = needs a person. `sea` = an agent's |
| `.tag` + `buff` `shallow` `ink` | A category or a code. Text tiers: `tag ink` Brief only, `tag buff` Assisted draft, `tag shallow` Draft ok |
| `.route` + `browser` `hand` `pr` | How a post leaves. Plain = API (solid line), `browser` dashed, `hand` dotted magenta, `pr` double |
| `.dot` + `ok` `wait` `danger` `sea` `brand` `ring` | A small status light |
| `.badge` | A count |
| `.src` | The source and date of a number. Every figure has one nearby |
| `.delta` + `up` `down` `flat` | A change |
| `.pdot` / `.prodmark` + `mrfix` `pad` `hopsesh` | A product's colour |
| `.av` (`lg`) | A person, initials |
| `.ag` (`lg`, `live`) | An agent, two letters. `live` when it is working now |

Lists and records: `.list` with `.li` (`top`, `sel`) holding `.body` with `.title` and `.meta`;
`.dl` (`<dt>`, `<dd>` pairs); `.tl` timeline (`<li class="brand|sea|ok|wait|danger">` with
`.when`); `.way` (a step ladder: `<li class="done|now">`); `.tree` with `.n` rows (a run's
steps, with `.lead`, `.gantt`, `.dur`); `.org` with `.agentcard` (who works for whom);
`.hbar` (label, track, value); `.prog` (`ok brand sea wait`).

Text blocks: `.code` (`dark`; spans `k s c a w` colour it), `.prose`, `.ins`, `.del`,
`.flagged` (a phrase a check stopped on), `.note` (+ `sea wait danger ok brand`), `.untrusted`,
`.empty`, `.placeholder` (a striped box that stands in for a screenshot or a video).

Overlays: `.agentbar` (use the `agentbar:` header instead), `.mark-outline` on an element an
agent is pointing at, with a `.mark-note` near it and `.mark-step` numbers; `.scrim` with
`.modal` (the screen's own root needs `position: relative`); `.pop`; `.drawer`.

Phone: `.ph-head`, `.ph-body`, buttons are 44px tall there.

## 5. What good looks like here

- **The screen says something.** The title is a sentence with the answer in it ("MrFix is
  named in 22% of answers"), then the evidence, then what to do. A person should know what to
  do in five seconds.
- **Every number has a source and a date.** A sampled number has a range.
- **Agents are visible but never in charge.** Show who did the work (`.ag`), how long, what it
  cost, and a way to see the trace ("Show work"). Show what waits for a person in magenta.
- **The release rule is on the surface.** Where something goes out, show the route chip, the
  text tier, the checks that passed, and who must approve.
- **Dense, calm, exact.** Real labels, real states, realistic rows. No lorem ipsum, no
  marketing copy, no exclamation marks. Sentences are short and plain.
- **Complete.** Show the working state with realistic content. Where a screen has an
  important empty, waiting, refused or failed state, show it inside the screen (one row or one
  card in that state) instead of hiding it.
- Screens are tall. 1,400 to 2,400px is normal. Fill the width: use `.split`, `.cols` and
  tables so there are no large empty areas.
