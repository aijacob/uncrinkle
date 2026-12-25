"""Draws the wordmark: folded like paper on the left, flat by the end. Needs fonttools and brotli."""
import math, sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
f = instantiateVariableFont(TTFont('web/fonts/atkinson-next.woff2'), {'wght': 780})
gs, cmap = f.getGlyphSet(), f.getBestCmap()
polys, x = [], 0
def lerp(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
for ch in 'uncrinkle':
    g = gs[cmap[ord(ch)]]; pen = DecomposingRecordingPen(gs); g.draw(pen); cur = None; pts = []
    for op, a in pen.value:
        if op == 'moveTo': pts = [a[0]]; cur = a[0]
        elif op == 'lineTo':
            n = max(1, int(math.dist(cur, a[0]) / 12)); pts += [lerp(cur, a[0], i / n) for i in range(1, n + 1)]; cur = a[0]
        elif op == 'qCurveTo':
            ctrl = list(a[:-1]); end = a[-1]; segs = []
            for i, c in enumerate(ctrl): segs.append((c, end if i == len(ctrl) - 1 else lerp(c, ctrl[i + 1], .5)))
            for c, e in segs:
                pts += [lerp(lerp(cur, c, t / 10), lerp(c, e, t / 10), t / 10) for t in range(1, 11)]; cur = e
        elif op == 'curveTo':
            p0, p1, p2, p3 = cur, *a
            for t in range(1, 13):
                t /= 12; u = 1 - t; pts.append(tuple(u**3 * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t**3 * p3[k] for k in (0, 1)))
            cur = p3
        elif op == 'closePath': polys.append([(px + x, py) for px, py in pts])
    x += g.width - 6
W, folds = x, [0, 330, 760, 1130, 1620, 2060, 2600, 3100, 5000]
def fold(px, py):
    k = max(0, 1 - px / (W * .74)) ** 1.15
    i = max(j for j, v in enumerate(folds) if v <= max(px, 0)); t = (max(px, 0) - folds[i]) / (folds[i + 1] - folds[i])
    lift = (t if i % 2 == 0 else 1 - t) * 190 - 60
    return px + 26 * k * (1 if i % 2 else -1) * (py / 700), py + lift * k * (1 + .25 * (py - 300) / 700)
d = ''
for p in polys: d += 'M' + 'L'.join(f'{a:.0f} {-b:.0f}' for a, b in (fold(*q) for q in p)) + 'Z'
box = f'-20 -840 {W + 30:.0f} 960'
def svg(fill): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}" role="img" aria-label="uncrinkle"><path fill="{fill}" d="{d}"/></svg>\n'
# This green reads on white and on near black, so every site can show the same file
open('assets/logo.svg', 'w').write(svg('#2f8f78')); open('web/logo.svg', 'w').write(svg('currentColor'))
