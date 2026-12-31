"""Compose the requested four PNGs from the final plate renders."""

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

D = Path(__file__).resolve().parent / "out" / "poppy"
P = D / "pictures"
frames = P / "frames"


def image(k):
    return Image.open(frames / (k + ".png")).convert("RGB")


def font(size, bold=False):
    return ImageFont.truetype("C:/Windows/Fonts/segoeui" + ("b" if bold else "") + ".ttf", size)


cream = "#fffaf4"
ink = "#282427"
berry = "#af2632"
fern = "#07665b"
front, three = image("front"), image("three")
W = front.width
face = Image.new("RGB", (W, front.height + three.height + 10), cream)
face.paste(front)
face.paste(three, (0, front.height + 10))
face.save(P / "poppy.png")


def arrows(im, paths):
    draw = ImageDraw.Draw(im)
    for start, end in paths:
        f = np.array(start, dtype=float)
        t = np.array(end, dtype=float)
        v = t - f
        v /= np.linalg.norm(v)
        u = np.array([-v[1], v[0]])
        for s, color in ((1.38, cream), (1.0, fern)):
            r = im.width * s / 700
            end = t + v * (s - 1) * 21 * im.width / 700
            tip = end - 24 * v * r
            draw.line([tuple(f), tuple(tip + v * r * 4)], width=int(9 * r), fill=color)
            draw.ellipse([tuple(f - 4.5 * r), tuple(f + 4.5 * r)], fill=color)
            draw.polygon([tuple(end), tuple(tip + 16 * u * r), tuple(tip - 16 * u * r)], fill=color)


text = [
    ("Seat the face", "Belly up. Lower the red block,\nthen slide it toward the nose."),
    ("Fit both black combs", "Flat backs into the grooves. Seat\neach base, then press the tips."),
    ("Slide in the gills", "Black side toward the nose.\nFollow the slot until both sides seat."),
    ("Press on all four paws", "Turn over. Match the notches to\nthe wrists and press straight down."),
]
paths = json.loads((frames / "arrows.json").read_text())
w = 1000
h = 770
gap = 32
header = 164
cap = 289
guide = Image.new("RGB", (2 * w + 3 * gap, header + 2 * (h + cap) + 2 * gap), cream)
d = ImageDraw.Draw(guide)
d.text((gap + 12, header * 0.43), "Poppy", font=font(91, True), anchor="lm", fill=berry)
d.text(
    (guide.width - gap - 12, header * 0.46),
    "Assembly   /   No glue",
    font=font(56, True),
    anchor="rm",
    fill=ink,
)
for i, (name, desc) in enumerate(text):
    k = str(i + 1)
    im = image(k)
    arrows(im, paths[k])
    x = gap + (i % 2) * (gap + w)
    y = header + (i // 2) * (h + cap + gap)
    guide.paste(im.resize((w, h), Image.Resampling.LANCZOS), (x, y))
    cx = x + 55
    cy = y + h + 77
    d.ellipse((cx - 48, cy - 48, cx + 48, cy + 48), fill=berry)
    d.text((cx, cy - 6), k, font=font(62, True), anchor="mm", fill=cream)
    d.text((x + 132, cy - 6), name, font=font(67, True), anchor="lm", fill=ink)
    d.multiline_text((x + 7, cy + 54), desc, font=font(52), spacing=6, fill=ink)
guide.save(P / "assembly.png")

stats = json.loads((D / "slices" / "verified.json").read_text())
for color, title, parts in [
    ("black", "Black PETG", "1 linked body  +  2 black combs"),
    ("red", "Red TPU", "1 gill plate  +  1 face  +  4 paws"),
]:
    plate = image(color)
    s = stats[color]
    w = plate.width
    d = ImageDraw.Draw(plate, "RGBA")
    for t in range(0, 257, 16):
        a = round(t * w / 256)
        k = 26 if t % 64 == 0 else 14
        for line in ((0, a, k, a), (w, a, w - k, a), (a, 0, a, k), (a, w, a, w - k)):
            d.line(line, fill=(43, 35, 28, 120), width=3)
    d.rectangle((0, 0, w - 1, w - 1), outline=(53, 42, 32, 165), width=4)
    d.text((w / 2, w * 0.071), parts, font=font(60, True), fill=ink, anchor="mm")
    d.text(
        (w / 2, w * 0.924),
        f"{s['layers']} layers    /    {s['bed_C']}°C bed    /    {s['nozzle_C']}°C nozzle",
        font=font(52, True),
        fill=ink,
        anchor="mm",
    )
    d.text((w / 2, w - 38), "FRONT", font=font(32, True), fill=ink, anchor="mm")
    margin = 46
    page = Image.new("RGB", (w + 2 * margin, w + margin + 230), cream)
    d = ImageDraw.Draw(page)
    d.text((margin, 78), title, font=font(91, True), fill=ink if color == "black" else berry, anchor="lm")
    d.text((margin, 168), "Poppy   /   256 × 256 mm   /   Textured PEI", font=font(46), fill=ink, anchor="lm")
    d.text((w + margin, 78), f"{s['grams']:.2f} g", font=font(80, True), fill=ink, anchor="rm")
    d.text((w + margin, 168), s["time"], font=font(46), fill=ink, anchor="rm")
    page.paste(plate, (margin, 230))
    page.save(P / f"plate-{color}.png")
