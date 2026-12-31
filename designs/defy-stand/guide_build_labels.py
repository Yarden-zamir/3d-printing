import json
from PIL import Image, ImageDraw, ImageFont
from math import atan2, cos, sin
F = lambda s, b=True: ImageFont.truetype('C:/Windows/Fonts/'+('arialbd.ttf' if b else 'arial.ttf'), s)
W = 1000; INK = (20, 60, 50); RED = (214, 40, 40)
def panel(src, crop, n, title, subs, arrows=(), tags=(), rings=()):
    im = Image.open(f'out/guide/{src}.png').convert('RGB'); crop = crop or (0, 0, *im.size); im = im.crop(crop); k = W/im.width; h = round(im.height*k); im = im.resize((W, h), Image.LANCZOS); d = ImageDraw.Draw(im)
    m = json.load(open(f'out/guide/{src}.json')); at = lambda p: (((m[p] if isinstance(p, str) else p)[0]-crop[0])*k, ((m[p] if isinstance(p, str) else p)[1]-crop[1])*k)
    for a, b in arrows:
        a, b = at(a), at(b); t = atan2(b[1]-a[1], b[0]-a[0]); d.line([a, (b[0]-16*cos(t), b[1]-16*sin(t))], fill=RED, width=8); d.polygon([b]+[(b[0]-30*cos(t+q), b[1]-30*sin(t+q)) for q in (.45, -.45)], fill=RED)
    for p, r in rings: x, y = at(p); d.ellipse((x-r, y-r, x+r, y+r), outline=RED, width=5)
    for p, s in tags: d.text(at(p), s, font=F(30), fill=RED, stroke_width=4, stroke_fill='white')
    top = 80+36*len(subs); out = Image.new('RGB', (W, h+top), 'white'); out.paste(im, (0, top)); d = ImageDraw.Draw(out); d.ellipse((10, 12, 74, 76), fill=INK); d.text((42, 44), str(n), font=F(40), fill='white', anchor='mm')
    d.text((92, 16), title, font=F(38), fill=INK)
    for i, s in enumerate(subs): d.text((92, 66+36*i), s, font=F(29, False), fill=(60, 60, 60))
    assert max([d.textlength(title, F(38))]+[d.textlength(s, F(29, False)) for s in subs]) < W-95, title
    return out
def sheet(name, head, ps):
    out = Image.new('RGB', (W+40, 90+sum(p.height+30 for p in ps)), 'white'); ImageDraw.Draw(out).text((20, 20), head, font=F(46), fill=INK); y = 90
    for p in ps: out.paste(p, (20, y)); y += p.height+30
    out.save(f'out/guide/{name}.png'); print(name, out.size)
sheet('build-1', 'Part 1: the base', [
    panel('bj', (100, 130, 1050, 640), 1, 'Lay the right board on the left board', ['Pegs of the left board point up. Do not force them.'], [('a1', 'b1'), ('a2', 'b2')], [((165, 545), 'left board'), ((800, 440), 'right board')]),
    panel('bt', (110, 130, 990, 620), 2, 'Set the width: 3rd hole from the end', ['The middle pegs go in hole 3 of the right board.', 'The two pegs near the left stand stay free.'], [((500, 480), 'h3'), ((500, 480), 'q3')], [((475, 482), 'hole 3'), ((255, 450), 'free')], [('h3', 17), ('q3', 17), ('free', 17), ('k1', 17)]),
    panel('bp', (0, 180, 1100, 620), 3, 'Push both stands into the boards', ['Tall sides toward the middle. Front peg: single hole.', 'Back peg: 3rd of the 4 holes, counted from the outside.'], [], [], [('palmL', 17), ('palmR', 17), ('arcL', 17), ('arcR', 17)]),
    panel('bu', (0, 170, 1100, 700), 4, 'From below: 6 screws, then 12 feet', ['Red = M3x8 screw. Yellow = rubber foot.', 'All screws in first, just snug. Then stick on the feet.'], [], [((30, 640), 'red: screw   yellow: foot'), ((560, 580), 'shelf (step 5)')])])
sheet('build-2', 'Part 2: trackpad and keyboard', [
    panel('s1', (0, 60, 1000, 778), 5, 'Screw the shelf to the right stand', ['2 screws from the back, through the round holes.'], [((770, 672), (690, 606)), ((910, 540), (836, 482))], [((700, 690), 'M3x8'), ((230, 480), 'stand'), ((650, 205), 'shelf')]),
    panel('1', (150, 150, 900, 640), 6, 'Screw 2 stud pairs under each half', ['4 screws per half. Wide side and screw heads face you.', 'Turn by hand. Stop if it gets hard before it is snug.'], [], [((580, 280), 'M3x8'), ((580, 345), 'stud pair')]),
    panel('2b', (130, 60, 1000, 640), 7, 'Drop the studs in, then slide', ['Into the round openings, then about 12 mm', 'toward the low outer side, until it clicks.'], [((470, 392), (690, 420))], [((480, 430), 'slide this way')]),
    panel('bz', None, 8, 'Lay the trackpad on the shelf. Done!', ['Near edge first, behind the small lip.'])])
