# Drawing a workflow diagram for the canvas

A diagram on the canvas is built from separate placed elements, so that a person can later
select, move and retype any one box. It is never one big `<svg>`. These rules are exact:
follow them to the pixel.

## The host

The artboard's root element is the host. Use shell `raw`, and give the header `w` and `h`:

```html
<!--
name: FlowRelease
title: How a release happens
page: flows
row: How the work moves
order: 4
shell: raw
w: 1840
h: 1080
-->
<div class="sx" style="position: relative; width: 1840px; height: 1080px; background: var(--paper)">
  ... every element, each with inline position: absolute; left; top in whole px ...
</div>
```

Keep every element at least 64px inside the root's edges. Write every element out as literal
markup. File order is paint order: background bands first, then every arrow, then cards, then
labels.

## The elements

**Card.** One `<div>` with inline `width`, `height`, `box-sizing: border-box`, and its label
inside as text and inline tags only (`<b>`, `<span>`, `<br>`), never child `<div>`s. The card is
a flex box, so a label that contains a tag goes in ONE `<span>`. An icon goes before that span,
with `gap: 8px` on the card. Even numbers for sizes. Size a card for its longest label when
wrapped: at 14px text allow about 8px a character and 20px a line, plus padding. If the
diagram does not fit, make the artboard bigger, never the text smaller.

```html
<div style="position: absolute; left: 424px; top: 136px; width: 220px; height: 76px; box-sizing: border-box; padding: 8px 12px; display: flex; align-items: center; justify-content: center; text-align: center; background: #FFFFFF; border: 1px solid #B4BEB5; border-radius: 6px; font-size: 14px; line-height: 20px"><span><b>Approve</b><br>The person, in the app</span></div>
```

Card kinds, by who acts (use these colours, so every diagram reads the same way):

| Kind | Background | Border |
|---|---|---|
| The platform or a plain step | `#FFFFFF` | `1px solid #B4BEB5` |
| An agent acts | `#E2E8FB` | `1px solid #1F47C7` |
| A person acts | `#F5E1EE` | `1px solid #A51F78` |
| The outside world (a network, a store, an engine) | `#F8FAF7` | `1px dashed #586869` |
| Stored (a record, a table) | `#F2E8C6` | `1px solid #B4BEB5` |
| Stopped or refused | `#FAE3E0` | `1px solid #B0221A` |

A decision is a card about twice as wide and as tall as its label, with
`clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%)` and a fill (`#0C1A1D`, white text), no
border. Its four points are the middles of its edges.

**Arrow.** One small `<svg>` for each STRAIGHT segment. Copy this exactly, every attribute:

```html
<svg role="img" aria-label="From Draft to Approve" width="159" height="8" viewBox="0 0 159 8" preserveAspectRatio="none" style="position: absolute; left: 264px; top: 156px; width: 159px; height: 8px; overflow: visible; fill: none; stroke: #38494B; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round"><defs><marker id="dc-arrow-head-filled-1" orient="auto" markerWidth="5" markerHeight="5" refX="2" refY="2" overflow="visible"><path d="M0 0 L4 2 L0 4 Z" fill="#38494B" stroke="none" style="stroke: none; fill: #38494B; fill: context-stroke"/></marker></defs><path d="M 0 4 L 155 4" marker-end="url(#dc-arrow-head-filled-1)"></path></svg>
```

- Every arrow has its own `<defs>` and a marker `id` no other marker in the file has:
  `dc-arrow-head-filled-1`, `-2`, `-3`...
- The marker path's `fill` attribute and the first `fill` in its `style` carry the arrow's
  colour. Default `#38494B`. Use `#A51F78` for a path a person takes, `#1F47C7` for an agent's,
  `#B0221A` for a refusal. A dashed arrow adds `stroke-dasharray: 6 6` to the svg's style.
- `role="img"` and an `aria-label` that names the two cards it joins, in this diagram's own
  words ("From Checks to Approve, when all pass").
- A plain line (no head) is the same svg without `<defs>` and without `marker-end`.

The numbers. An arrow leaves the middle of one card's edge and its tip stops 1px short of the
middle of the other's. Take (x, y) as the segment's LEFT end (TOP end if vertical), n as its
length, and h = 4 where it ends in a head, 0 where it does not:

- horizontal: `left: x; top: y - 4`, `width="n" height="8"`, path `M 0 4 L n-h 4` pointing
  right, or `M n 4 L h 4` pointing left
- vertical: `left: x - 4; top: y`, `width="8" height="n"`, path `M 4 0 L 4 n-h` pointing down,
  or `M 4 n L 4 h` pointing up

The 1px comes off the tip's end. The `width`/`height` attributes, the `viewBox` and the
style's `width`/`height` always carry the same two numbers.

**Bent arrow.** A chain of straight segments, each starting exactly where the last ended. The
head is on the last one only. Name the segment with the head; the others get
`aria-hidden="true"` in place of `role` and `aria-label`. Keep bends few. Segments are
horizontal or vertical, run through gaps, never across a card.

**One to many.** A line out of the parent to the middle of the gap, a line across, then an
arrow into each child.

**Two arrows between the same two cards** (there and back) sit a third and two thirds along
the facing edges.

**A loop back** with no gap to run through goes round the outside: out of a free edge, along a
clear strip 48px beyond the cards, into a free edge of the earlier card.

**Label on an arrow** ("yes", "refused"): its own small `<div>`,
`font-size: 13px; line-height: 16px; color: #38494B`, at least 8px clear of every line and
card. Above a horizontal line at y its `top` is y - 28, below it y + 12. Beside a vertical line
at x its `left` is x + 12. Give it a `width` just over its text (about 8px a character) and
`text-align: center`.

**Lane or band.** An empty `<div>` written first (background `#E8EDE7`, radius 10px), its name
as a separate label in its corner (use `class="eyebrow"`), clear of every line and card.

**Title.** One more placed element at left 64, top 64: a `<div>` with
`font-family: var(--fd); font-size: 32px; line-height: 40px; font-weight: 600`. Under it, one
line saying what the diagram shows (`font-size: 16px; color: #38494B`). And a legend of the
card kinds used, as small cards in a row at the bottom or the top right.

## Layout

Settle every card's `left`, `top`, `width` and `height` on a grid before writing: cards in a
row share a centre y, cards in a column share a centre x, gaps of 64px or more (96 or more
where a line runs along one, a label's width + 16 where a label sits in one). Whole px.
Each arrow gets an edge of its own where possible.

## Do it with a generator

Do the arithmetic in code, not by hand. Write a small Python script in
`mockups/flowgen/` that takes a diagram as data (cards on a grid, edges with the sides they
leave and enter, labels, lanes) and writes the fragment to `mockups/screens/flows/<Name>.html`
with every number computed by the formulas above. Then build and look at each diagram:
`python3 build.py --only <Name> --shots --full`. Check in the screenshot that every arrow
touches its two cards, no arrow crosses a card or another label, no text is cut, and nothing
is closer than 64px to the edge.
