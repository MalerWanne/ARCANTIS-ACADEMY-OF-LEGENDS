"""Helper for grid-overlay.mjs: draws a 2:1 iso diamond grid over a prop image.
Usage: python3 -I grid-overlay.py <in.png> <out.png> [tilesAcross]
Object = pixels that differ from the corner background colour. The 64x32 tile
is scaled so the object's bounding box is `tilesAcross` tiles wide (default 4);
the grid is anchored at the bottom centre of the bounding box (the footprint).
Lines at exactly 2:1 (26.565 deg) are cyan; a magenta-free reference of the
object's own bbox is drawn in yellow."""
import sys
from PIL import Image, ImageDraw

src, dst = sys.argv[1], sys.argv[2]
across = float(sys.argv[3]) if len(sys.argv) > 3 else 4.0
im = Image.open(src).convert("RGB")
w, h = im.size
bg = im.getpixel((2, 2))
px = im.load()
xs, ys = [], []
for y in range(0, h, 2):
    for x in range(0, w, 2):
        p = px[x, y]
        if sum(abs(p[i] - bg[i]) for i in range(3)) > 90:
            xs.append(x); ys.append(y)
if not xs:
    sys.exit("no object found")
x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
tw = (x1 - x0) / across          # tile width in px
th = tw / 2                       # 2:1
ax, ay = (x0 + x1) / 2, y1        # anchor: bottom centre
ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
d = ImageDraw.Draw(ov)
col = (0, 255, 255, 200)
n = int((w + h) / th) + 4
for k in range(-n, n + 1):
    # lines of slope +1/2 and -1/2 through anchor offset by k half-tiles
    off = k * th
    d.line([(0, ay + off - ax * 0.5), (w, ay + off + (w - ax) * 0.5)], fill=col, width=1)
    d.line([(0, ay + off + ax * 0.5), (w, ay + off - (w - ax) * 0.5)], fill=col, width=1)
d.rectangle([x0, y0, x1, y1], outline=(255, 255, 0, 230), width=2)
out = Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")
out.save(dst)
print(f"{src}: bbox {x0},{y0}-{x1},{y1}  tile {tw:.1f}x{th:.1f}px -> {dst}")
