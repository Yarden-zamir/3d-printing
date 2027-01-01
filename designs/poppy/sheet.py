"""Labelled comparison sheets.  uv run --no-project --python 3.13 --with pillow designs/poppy/sheet.py"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
P = Path(__file__).resolve().parent / 'out' / 'pictures'; font = lambda s: ImageFont.truetype('segoeuib.ttf', s)
N = [('bloom', 'Bloom · poppy petals'), ('night', 'Night · stars, crescent tail, asleep'), ('veil', 'Veil · ribbons, long forked tail'), ('fern', 'Fern · curled fronds, leaf tail'), ('coral', 'Coral · branches with beads'), ('flame', 'Flame · soft tongues of fire')]
def sheet(out, rows, width, bg=(245, 241, 235)):
    done = []
    for row in rows:
        w = (width - 16 * (len(row) + 1)) // len(row); done.append([(im.resize((w, round(im.height * w / im.width)), Image.LANCZOS), t) for im, t in row])
    H = sum(max(i.height for i, _ in r) + 66 for r in done) + 16; s = Image.new('RGB', (width, H), bg); y = 16
    for r in done:
        x = 16
        for im, t in r:
            s.paste(im, (x, y + 48)); ImageDraw.Draw(s).text((x + 4, y), t, fill=(40, 34, 36), font=font(30)); x += im.width + 16
        y += max(i.height for i, _ in r) + 66
    s.save(P / out)
im = lambda v, n: Image.open(P / f'{v}-{n}.png')
two = lambda v: [[(im(v, n), t) for n, t in N[i:i + 2]] for i in (0, 2, 4)]
if __name__ == '__main__':
    sheet('1-overview.png', two('hero'), 2200); sheet('2-faces.png', two('face'), 2000); sheet('3-front.png', two('front'), 2000)
    sheet('4-side.png', [[(im('side', n), t)] for n, t in N], 1700)
    sheet('5-hands.png', [[(im('hand', n), t) for n, t in N[i:i + 3]] for i in (0, 3)], 2100)
