"""Same-scale phone comparison, no per-animal auto framing or colour correction."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

P = Path(__file__).resolve().parent / "out" / "pictures" / "petal"
rows = ["front", "three", "whole", "dim"]
names = {"E": "Original", "F": "Mochi", "G": "Poppy"}
parts = {(k, r): Image.open(P / f"{k}-{r}.png").convert("RGB") for k in names for r in rows}
w = parts["E", "front"].width
gap = 12
title = 176
night = 115
cream = "#fffaf4"
ink = "#282427"
berry = "#ac2830"
width = 3 * w + gap * 4
height = title + night + sum(parts["E", r].height + gap for r in rows)
im = Image.new("RGB", (width, height), cream)
draw = ImageDraw.Draw(im)
font = lambda s: ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", s)
for i, (k, word) in enumerate(names.items()):
    x = gap + i * (gap + w)
    mid = x + w / 2
    f = font(86)
    length = draw.textlength(word, font=f)
    off = mid - (length + 148) / 2
    draw.ellipse((off, 34, off + 115, 149), fill=berry)
    draw.text((off + 57, 84), k, fill=cream, font=font(78), anchor="mm")
    draw.text((off + 148, 82), word, fill=ink, font=f, anchor="lm")
    y = title
    for r in rows:
        if r == "dim":
            y += night
        p = parts[k, r]
        assert p.size == parts["E", r].size
        im.paste(p, (x, y))
        y += p.height + gap
y = height - gap - p.height
draw.rectangle((0, y - night - gap, width, y), fill=ink)
draw.text((width / 2, y - night * 0.58), "Dim, flat light", anchor="mm", fill=cream, font=font(68))
im.save(P / "compare-phone.png")
