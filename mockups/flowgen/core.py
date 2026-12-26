"""Diagram model for the flow artboards.

A diagram is data: cards on computed coordinates, edges that name the sides they
leave and enter, labels and lanes. render() writes the fragment with every number
derived from the rules in kit/DIAGRAMS.md, and check() refuses a layout that breaks
them (an arrow through a card, a label on a line, anything inside the 64px margin).
"""
import re

MARGIN = 64
KINDS = {
    "platform": ("#FFFFFF", "1px solid #B4BEB5", "The platform"),
    "agent": ("#E2E8FB", "1px solid #1F47C7", "An agent acts"),
    "person": ("#F5E1EE", "1px solid #A51F78", "A person acts"),
    "outside": ("#F8FAF7", "1px dashed #586869", "The outside world"),
    "stored": ("#F2E8C6", "1px solid #B4BEB5", "Stored"),
    "refused": ("#FAE3E0", "1px solid #B0221A", "Stopped or refused"),
}
KIND_ORDER = ["platform", "agent", "person", "outside", "stored", "refused"]
COLORS = {"ink": "#38494B", "person": "#A51F78", "agent": "#1F47C7", "refused": "#B0221A"}
CHAR = 7.0          # estimated px per character at 14px, used only for warnings


def even(n):
    n = int(round(n))
    return n + (n % 2)


def plain(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s)).strip()


def esc(s):
    return s.replace("&", "&amp;").replace('"', "'")


class Card:
    def __init__(self, cid, x, y, w, h, kind, lines, name=None, diamond=False, small=False, left=False):
        self.id, self.x, self.y, self.w, self.h = cid, int(x), int(y), int(w), int(h)
        self.kind, self.lines, self.diamond, self.small, self.left = kind, lines, diamond, small, left
        self.name = name or plain(lines[0])

    @property
    def cx(self): return self.x + self.w // 2
    @property
    def cy(self): return self.y + self.h // 2
    @property
    def r(self): return self.x + self.w
    @property
    def b(self): return self.y + self.h

    def port(self, side, f=0.5):
        if self.diamond:
            f = 0.5
        if side == "l": return (self.x, self.y + int(round(self.h * f)))
        if side == "r": return (self.r, self.y + int(round(self.h * f)))
        if side == "t": return (self.x + int(round(self.w * f)), self.y)
        if side == "b": return (self.x + int(round(self.w * f)), self.b)
        raise ValueError(side)

    def rect(self): return (self.x, self.y, self.r, self.b)

    def fy(self, y): return (y - self.y) / self.h      # the place along a side for an absolute y
    def fx(self, x): return (x - self.x) / self.w


class Diagram:
    def __init__(self, name, title, sub, row, order, w, h, source="", sheet=0):
        self.name, self.title, self.sub, self.row, self.order = name, title, sub, row, order
        self.w, self.h, self.source, self.sheet = int(w), int(h), source, sheet
        self.sheets = 12        # how many diagrams there are; gen.py sets it from its list
        self.cards, self.edges, self.labels, self.lanes, self.rules = {}, [], [], [], []
        self.problems, self.legend_extra = [], []
        self.boxes, self.raws = [], []
        self.top = 208          # first y available to the drawing, under the header

    # ------------------------------------------------------------ building
    def card(self, cid, x, y, w, h, kind, lines, name=None, left=False):
        """left: the text is set from the left edge, for a card that lists numbered lines."""
        if isinstance(lines, str):
            lines = [lines]
        need = len(lines) * 20 + 18
        if h < need:
            self.problems.append(f"card {cid}: {len(lines)} lines need {need}px, has {h}")
        for v in (x, y, w, h):
            if int(v) != v:
                self.problems.append(f"card {cid}: not whole px")
        if w % 2 or h % 2:
            self.problems.append(f"card {cid}: odd size {w}x{h}")
        self.cards[cid] = Card(cid, x, y, w, h, kind, lines, name, left=left)
        return self.cards[cid]

    def diamond(self, cid, cx, cy, w, h, lines, name=None):
        if isinstance(lines, str):
            lines = [lines]
        c = Card(cid, cx - w // 2, cy - h // 2, w, h, "decision", lines, name, diamond=True)
        self.cards[cid] = c
        return c

    def box(self, x, y, w, h, fill="#FFFFFF", border="1px solid #B4BEB5", radius=3):
        """A small mark with no text: one answer in a sample, one cell of a grid."""
        self.boxes.append((int(x), int(y), int(w), int(h), fill, border, radius))

    def raw(self, x, y, w, h, html_inner, cls):
        """One placed piece of the kit (a sounding), written whole."""
        self.raws.append((int(x), int(y), int(w), int(h), html_inner, cls))

    def lane(self, x, y, w, h, name, label_at="tl"):
        self.lanes.append((int(x), int(y), int(w), int(h), name, label_at))

    def rule(self, x, y, w):
        self.rules.append((int(x), int(y), int(w)))

    def label(self, text, x, y, w, kind="arrow", align="center", lines=1):
        """kind: arrow (13px), note (13px, left), eyebrow, lane."""
        self.labels.append({"text": text, "x": int(x), "y": int(y), "w": even(w), "kind": kind,
                            "align": align, "lines": lines})

    def edge(self, a, b, sa="r", sb="l", fa=0.5, fb=0.5, mid=None, pts=None, color="ink", dash=False,
             head=True, label=None, lseg=None, lside=None, lt=0.5, lw=None, say=None, lshift=0, lanchor="mid"):
        """a, b: card ids. sa, sb: side left and entered (l r t b). fa, fb: place along that side.
        mid: the x or y of the middle run of a three-segment path. pts: explicit waypoints between
        the two ports. label: text put beside segment lseg (default the longest)."""
        A, B = self.cards[a], self.cards[b]
        p, q = A.port(sa, fa), B.port(sb, fb)
        if pts is None:
            pts = self._route(p, q, sa, sb, mid)
        path = [p] + [(int(x), int(y)) for x, y in pts] + [q]
        path = [pt for i, pt in enumerate(path) if i == 0 or pt != path[i - 1]]
        for (x0, y0), (x1, y1) in zip(path, path[1:]):
            if x0 != x1 and y0 != y1:
                self.problems.append(f"edge {a}->{b}: segment {(x0, y0)}-{(x1, y1)} is not straight")
        e = {"a": a, "b": b, "path": path, "color": color, "dash": dash, "head": head,
             "say": say or (f"From {A.name} to {B.name}" + (f", {plain(label)}" if label else "")),
             "sa": sa, "sb": sb, "fa": fa, "fb": fb}
        self.edges.append(e)
        if label:
            segs = list(zip(path, path[1:]))
            if lseg is None:
                lseg = max(range(len(segs)), key=lambda i: abs(segs[i][0][0] - segs[i][1][0]) + abs(segs[i][0][1] - segs[i][1][1]))
            (x0, y0), (x1, y1) = segs[lseg]
            w = even(lw or (len(plain(label)) * (8.2 if "mono" in label else 6.6) + 8))
            if y0 == y1:
                if lanchor == "end":            # 8px before the end the arrow points at
                    left = x1 - 8 - w if x1 > x0 else x1 + 8
                elif lanchor == "start":
                    left = x0 + 8 if x1 > x0 else x0 - 8 - w
                else:
                    left = round(x0 + (x1 - x0) * lt - w / 2)
                top = y0 - 28 if (lside or "above") == "above" else y0 + 12
                self.label(label, left + lshift, top, w)
            else:
                cy = y0 + (y1 - y0) * lt + lshift
                left = x0 + 12 if (lside or "right") == "right" else x0 - 12 - w
                self.label(label, left, round(cy - 8), w, align="left" if (lside or "right") == "right" else "right")
        return e

    def line(self, pts, color="ink", dash=False, say=None):
        """A plain polyline with no head, for the trunk of a one-to-many."""
        path = [(int(x), int(y)) for x, y in pts]
        self.edges.append({"a": None, "b": None, "path": path, "color": color, "dash": dash, "head": False,
                           "say": say, "sa": None, "sb": None})

    def arrow_from(self, pts, b, sb="l", fb=0.5, color="ink", dash=False, say=None):
        """An arrow that starts at a free point (the end of a trunk) and enters card b."""
        B = self.cards[b]
        q = B.port(sb, fb)
        path = [(int(x), int(y)) for x, y in pts] + [q]
        self.edges.append({"a": None, "b": b, "path": path, "color": color, "dash": dash, "head": True,
                           "say": say or f"Into {B.name}", "sa": None, "sb": sb})

    def _route(self, p, q, sa, sb, mid):
        hz = lambda s: s in "lr"
        if hz(sa) and hz(sb):
            if p[1] == q[1] and sa != sb:
                return []
            if sa == sb:                       # a U turn: out, along, back in
                return [(mid, p[1]), (mid, q[1])]
            m = mid if mid is not None else (p[0] + q[0]) // 2
            return [(m, p[1]), (m, q[1])]
        if not hz(sa) and not hz(sb):
            if p[0] == q[0] and sa != sb:
                return []
            if sa == sb:
                return [(p[0], mid), (q[0], mid)]
            m = mid if mid is not None else (p[1] + q[1]) // 2
            return [(p[0], m), (q[0], m)]
        if hz(sa):
            return [(q[0], p[1])]
        return [(p[0], q[1])]

    # ------------------------------------------------------------ checking
    def check(self):
        P = self.problems
        W, H = self.w, self.h
        lab = []
        for l in self.labels:
            lh = (16 if l["kind"] in ("arrow", "note", "eyebrow", "lane") else 20) * l["lines"]
            lab.append((l["x"], l["y"], l["x"] + l["w"], l["y"] + lh, l))
        def inside(x0, y0, x1, y1, what):
            if x0 < MARGIN or y0 < MARGIN or x1 > W - MARGIN or y1 > H - MARGIN:
                P.append(f"{what} is inside the {MARGIN}px margin: {(x0, y0, x1, y1)}")
        for c in self.cards.values():
            inside(*c.rect(), f"card {c.id}")
        for x0, y0, x1, y1, l in lab:
            inside(x0, y0, x1, y1, f"label '{plain(l['text'])}'")
        for x, y, w, h, name, _ in self.lanes:
            inside(x, y, x + w, y + h, f"lane {name}")
        for x, y, w, h, *_ in self.boxes + self.raws:
            inside(x, y, x + w, y + h, "a mark")
        cs = list(self.cards.values())
        for i, a in enumerate(cs):
            for b in cs[i + 1:]:
                if a.x < b.r and b.x < a.r and a.y < b.b and b.y < a.b:
                    P.append(f"cards {a.id} and {b.id} overlap")
        segs = []
        for e in self.edges:
            for (x0, y0), (x1, y1) in zip(e["path"], e["path"][1:]):
                inside(min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1), f"edge {e['a']}->{e['b']}")
                segs.append((min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1), e))
        for sx0, sy0, sx1, sy1, e in segs:
            for c in cs:
                if sx0 < c.r and sx1 > c.x and sy0 < c.b and sy1 > c.y:
                    P.append(f"edge {e['a']}->{e['b']} crosses card {c.id}")
            for x0, y0, x1, y1, l in lab:
                if l["kind"] == "title":
                    continue
                if sx0 < x1 + 8 and sx1 > x0 - 8 and sy0 < y1 + 8 and sy1 > y0 - 8:
                    P.append(f"edge {e['a']}->{e['b']} is nearer than 8px to label '{plain(l['text'])}'")
        for x0, y0, x1, y1, l in lab:
            for c in cs:
                if x0 < c.r + 8 and x1 > c.x - 8 and y0 < c.b + 8 and y1 > c.y - 8:
                    P.append(f"label '{plain(l['text'])}' is nearer than 8px to card {c.id}")
        for i, a in enumerate(lab):
            for b in lab[i + 1:]:
                if a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]:
                    P.append(f"labels '{plain(a[4]['text'])}' and '{plain(b[4]['text'])}' overlap")
        # crossings and shared runs between different edges
        cross = 0
        for i, a in enumerate(segs):
            for b in segs[i + 1:]:
                if a[4] is b[4]:
                    continue
                ah, bh = a[1] == a[3], b[1] == b[3]
                if ah != bh:
                    h_, v_ = (a, b) if ah else (b, a)
                    if h_[0] < v_[0] < h_[2] and v_[1] < h_[1] < v_[3]:
                        cross += 1
                        P.append(f"note: edge {h_[4]['a']}->{h_[4]['b']} crosses edge {v_[4]['a']}->{v_[4]['b']} at {(v_[0], h_[1])}")
                elif ah and a[1] == b[1] and a[0] < b[2] and b[0] < a[2]:
                    P.append(f"edges {a[4]['a']}->{a[4]['b']} and {b[4]['a']}->{b[4]['b']} share a horizontal run at y={a[1]}")
                elif not ah and a[0] == b[0] and a[1] < b[3] and b[1] < a[3]:
                    P.append(f"edges {a[4]['a']}->{a[4]['b']} and {b[4]['a']}->{b[4]['b']} share a vertical run at x={a[0]}")
        # text that probably does not fit
        for c in cs:
            room = (c.w - 26) if not c.diamond else c.w * 0.56
            for ln in c.lines:
                if len(plain(ln)) * CHAR > room:
                    P.append(f"note: card {c.id}: '{plain(ln)}' may be too long ({len(plain(ln))} chars, room {room:.0f}px)")
        return P

    # ------------------------------------------------------------ writing
    def _seg(self, p, q, head, color, dash, say, n_id):
        (x0, y0), (x1, y1) = p, q
        col = COLORS[color]
        h = 4 if head else 0
        t = 1 if head else 0
        if y0 == y1:
            if x1 > x0:
                left, n = x0, x1 - x0 - t
                d = f"M 0 4 L {n - h} 4"
            else:
                left = x1 + t
                n = x0 - left
                d = f"M {n} 4 L {h} 4"
            top, w, hh = y0 - 4, n, 8
        else:
            if y1 > y0:
                top, n = y0, y1 - y0 - t
                d = f"M 4 0 L 4 {n - h}"
            else:
                top = y1 + t
                n = y0 - top
                d = f"M 4 {n} L 4 {h}"
            left, w, hh = x0 - 4, 8, n
        if n < (10 if head else 2):
            self.problems.append(f"segment {p}-{q} is too short ({n}px)")
        acc = f'role="img" aria-label="{esc(say)}"' if say else 'aria-hidden="true"'
        dash_s = "; stroke-dasharray: 6 6" if dash else ""
        style = (f"position: absolute; left: {left}px; top: {top}px; width: {w}px; height: {hh}px; overflow: visible; "
                 f"fill: none; stroke: {col}; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round{dash_s}")
        if head:
            mid = f"dc-arrow-head-filled-{n_id}"
            inner = (f'<defs><marker id="{mid}" orient="auto" markerWidth="5" markerHeight="5" refX="2" refY="2" overflow="visible">'
                     f'<path d="M0 0 L4 2 L0 4 Z" fill="{col}" stroke="none" style="stroke: none; fill: {col}; fill: context-stroke"/></marker></defs>'
                     f'<path d="{d}" marker-end="url(#{mid})"></path>')
        else:
            inner = f'<path d="{d}"></path>'
        return (f'<svg {acc} width="{w}" height="{hh}" viewBox="0 0 {w} {hh}" preserveAspectRatio="none" style="{style}">{inner}</svg>')

    def _card(self, c):
        body = "<br>".join(c.lines)
        if c.diamond:
            st = (f"position: absolute; left: {c.x}px; top: {c.y}px; width: {c.w}px; height: {c.h}px; box-sizing: border-box; "
                  "padding: 8px 12px; display: flex; align-items: center; justify-content: center; text-align: center; "
                  "background: #0C1A1D; color: #FFFFFF; clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); "
                  "font-size: 14px; line-height: 20px")
        elif c.small:
            bg, bd, _ = KINDS[c.kind] if c.kind in KINDS else ("#0C1A1D", "1px solid #0C1A1D", "")
            fg = "; color: #FFFFFF" if c.kind == "decision" else ""
            st = (f"position: absolute; left: {c.x}px; top: {c.y}px; width: {c.w}px; height: {c.h}px; box-sizing: border-box; "
                  "padding: 4px 10px; display: flex; align-items: center; justify-content: center; text-align: center; "
                  f"background: {bg}; border: {bd}; border-radius: 6px; font-size: 13px; line-height: 16px{fg}")
        else:
            bg, bd, _ = KINDS[c.kind]
            al = "justify-content: flex-start; text-align: left" if c.left else "justify-content: center; text-align: center"
            st = (f"position: absolute; left: {c.x}px; top: {c.y}px; width: {c.w}px; height: {c.h}px; box-sizing: border-box; "
                  f"padding: 8px 12px; display: flex; align-items: center; {al}; "
                  f"background: {bg}; border: {bd}; border-radius: 6px; font-size: 14px; line-height: 20px")
        return f'<div style="{st}"><span>{body}</span></div>'

    def _legend(self):
        used = [k for k in KIND_ORDER if any(c.kind == k for c in self.cards.values())]
        items = [(k, KINDS[k][2]) for k in used]
        if any(c.diamond for c in self.cards.values()):
            items.append(("decision", "A decision"))
        out, x = [], self.w - MARGIN
        for k, text in reversed(items):
            w = even(len(text) * 7.0 + 26)
            x -= w
            c = Card("legend-" + k, x, 68, w, 32, k, [text], small=True)
            out.append(c)
            x -= 8
        return list(reversed(out)), x

    def render(self):
        W, H = self.w, self.h
        o = []
        o.append(f"<!--\nname: {self.name}\ntitle: {self.title}\npage: flows\nrow: {self.row}\norder: {self.order}\nshell: raw\nw: {W}\nh: {H}\n-->")
        o.append(f'<div class="sx" style="position: relative; width: {W}px; height: {H}px; background: var(--paper)">')
        for x, y, w, h, name, _ in self.lanes:
            o.append(f'<div style="position: absolute; left: {x}px; top: {y}px; width: {w}px; height: {h}px; background: #E8EDE7; border-radius: 10px"></div>')
        o.append(f'<div class="ruler" style="position: absolute; left: 64px; top: 160px; width: {W - 128}px"></div>')
        for x, y, w in self.rules:
            o.append(f'<div style="position: absolute; left: {x}px; top: {y}px; width: {w}px; height: 1px; background: #B4BEB5"></div>')
        n = 0
        for e in self.edges:
            segs = list(zip(e["path"], e["path"][1:]))
            for i, (p, q) in enumerate(segs):
                last = i == len(segs) - 1
                head = e["head"] and last
                if head:
                    n += 1
                o.append(self._seg(p, q, head, e["color"], e["dash"], e["say"] if last else None, n))
        legend, lx = self._legend()
        for c in self.cards.values():
            o.append(self._card(c))
        for c in legend:
            o.append(self._card(c))
        for x, y, w, h, fill, border, radius in self.boxes:
            o.append(f'<div style="position: absolute; left: {x}px; top: {y}px; width: {w}px; height: {h}px; box-sizing: border-box; background: {fill}; border: {border}; border-radius: {radius}px"></div>')
        for x, y, w, h, inner, cls in self.raws:
            o.append(f'<div class="{cls}" style="position: absolute; left: {x}px; top: {y}px; width: {w}px; height: {h}px">{inner}</div>')
        o.append(f'<div style="position: absolute; left: 64px; top: 64px; font-family: var(--fd); font-size: 32px; line-height: 40px; font-weight: 600; letter-spacing: -0.02em; white-space: nowrap">{self.title}</div>')
        o.append(f'<div style="position: absolute; left: 64px; top: 112px; width: {lx - 64 - 32}px; font-size: 16px; line-height: 24px; color: #38494B">{self.sub}</div>')
        for x, y, w, h, name, at in self.lanes:
            if not name:
                continue
            if at == "tl":
                st = f"left: {x + 16}px; top: {y + 12}px"
            elif at == "bl":
                st = f"left: {x + 16}px; top: {y + h - 28}px"
            elif at == "tr":
                tw = even(len(plain(name)) * 7.7 + 8)
                st = f"left: {x + w - 16 - tw}px; top: {y + 12}px; width: {tw}px; text-align: right"
            o.append(f'<div class="eyebrow" style="position: absolute; {st}; white-space: nowrap">{name}</div>')
        for l in self.labels:
            if l["kind"] == "arrow":
                st = f"font-size: 13px; line-height: 16px; color: #38494B; text-align: {l['align']}"
                cls = ""
            elif l["kind"] == "note":
                st = f"font-size: 13px; line-height: 16px; color: #38494B; text-align: {l['align']}"
                cls = ""
            else:
                st = f"text-align: {l['align']}"
                cls = ' class="eyebrow"'
            o.append(f'<div{cls} style="position: absolute; left: {l["x"]}px; top: {l["y"]}px; width: {l["w"]}px; {st}">{l["text"]}</div>')
        if self.source:
            o.append(f'<div class="eyebrow" style="position: absolute; left: 64px; top: {H - 80}px; white-space: nowrap">{self.source}</div>')
            o.append(f'<div class="eyebrow" style="position: absolute; left: {W - 64 - 200}px; top: {H - 80}px; width: 200px; text-align: right">Workflows · {self.sheet:02d} of {self.sheets:02d}</div>')
        o.append("</div>")
        return "\n".join(o) + "\n"
