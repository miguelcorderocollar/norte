#!/usr/bin/env python3
"""Writes the five Norte logo SVGs next to this file.

Run: python3 design/brand/build-logo.py        (needs fonttools and brotli)

The mark is one path: a disc with a four-point sparkle cut out of it. The sparkle's north
ray is long enough to break the rim. The wordmark is "norte" in Overpass 900, converted
to outlines so the files need no font.
"""
import math, os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, "..", "prototypes", "fonts", "overpass.woff2")

LIGHT_BRAND, DARK_BRAND = "#0B6A8C", "#66C7E8"
LIGHT_INK, DARK_INK = "#14191C", "#EDF2F4"

# ---- mark geometry, in a 100 x 100 box ----
CX, CY, R = 50, 50, 46          # disc
SX, SY = 50, 56                 # sparkle centre, a little below the disc centre
N, E, S = 70, 30, 28            # ray lengths: north breaks the rim, east/west and south stay inside
P, Q = 4, 5                     # how pinched the waist is

def quad(a, c, b, t):
    return tuple((1 - t) ** 2 * a[i] + 2 * (1 - t) * t * c[i] + t * t * b[i] for i in (0, 1))

def mark_path():
    top, east, south, west = (SX, SY - N), (SX + E, SY), (SX, SY + S), (SX - E, SY)
    c_ne, c_se, c_sw = (SX + P, SY - Q), (SX + P, SY + Q), (SX - P, SY + Q)
    # where the north-east edge of the sparkle crosses the rim (bisection)
    lo, hi = 0.0, 1.0
    for _ in range(60):
        mid = (lo + hi) / 2
        x, y = quad(top, c_ne, east, mid)
        if math.hypot(x - CX, y - CY) > R: lo = mid
        else: hi = mid
    t = hi
    rx, ry = quad(top, c_ne, east, t)
    k = tuple(c_ne[i] + (east[i] - c_ne[i]) * t for i in (0, 1))   # control point of the part inside the disc
    lx, kx = 2 * SX - rx, 2 * SX - k[0]
    f = lambda v: f"{v:.2f}".rstrip("0").rstrip(".")
    return (f"M{f(rx)} {f(ry)}Q{f(k[0])} {f(k[1])} {east[0]} {east[1]}"
            f"Q{c_se[0]} {c_se[1]} {south[0]} {south[1]}Q{c_sw[0]} {c_sw[1]} {west[0]} {west[1]}"
            f"Q{f(kx)} {f(k[1])} {f(lx)} {f(ry)}A{R} {R} 0 1 0 {f(rx)} {f(ry)}Z")

MARK = mark_path()

# ---- wordmark outlines ----
def wordmark(size=100.0, tracking=-0.04):
    font = instantiateVariableFont(TTFont(FONT), {"wght": 900})
    gs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font["head"].unitsPerEm
    k = size / upm
    x, parts = 0.0, []
    for ch in "norte":
        g = cmap[ord(ch)]
        pen = SVGPathPen(gs, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
        gs[g].draw(TransformPen(pen, (k, 0, 0, -k, x, 0)))
        parts.append(pen.getCommands())
        x += gs[g].width * k + (tracking + (0.02 if ch == "r" else 0)) * size
    return "".join(parts), x - tracking * size, font["OS/2"].sxHeight * k

def svg(w, h, body, title):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:g} {h:g}" role="img" aria-label="{title}">'
            f"<title>{title}</title>{body}</svg>\n")

def write(name, text):
    with open(os.path.join(HERE, name), "w") as fh: fh.write(text)
    print(name, len(text), "bytes")

for mode, brand, ink in (("light", LIGHT_BRAND, LIGHT_INK), ("dark", DARK_BRAND, DARK_INK)):
    write(f"mark-{mode}.svg", svg(100, 100, f'<path fill="{brand}" d="{MARK}"/>', "Norte"))
    d, width, xh = wordmark()
    gap, base = 22, 50 + xh / 2 + 4      # baseline: x-height centred on the mark, nudged for the t
    total = 100 + gap + width
    write(f"logo-{mode}.svg", svg(round(total + 0.5), 100,
          f'<path fill="{brand}" d="{MARK}"/><path fill="{ink}" transform="translate({100 + gap} {base:.1f})" d="{d}"/>', "Norte"))

# Maskable source: full-bleed tile, the mark inside the middle 60% (20% safe zone on every side).
write("mark-maskable-source.svg", svg(512, 512,
      f'<rect width="512" height="512" fill="#101416"/><path fill="{DARK_BRAND}" transform="translate(102.4 102.4) scale(3.072)" d="{MARK}"/>', "Norte"))
print("MARK =", MARK)
