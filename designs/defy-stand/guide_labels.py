from PIL import Image, ImageDraw, ImageFont
from math import atan2, cos, sin
F = lambda s, b=True: ImageFont.truetype('C:/Windows/Fonts/'+('arialbd.ttf' if b else 'arial.ttf'), s)
W, HT = 900, 700; INK = (20, 60, 50); RED = (214, 40, 40)
def panel(src, crop, n, title, sub, arrows=(), tags=()):
    im = Image.open(f'out/guide/{src}.png').convert('RGB').crop(crop); k = W/im.width; assert abs(im.height*k-HT) < 6, im.height*k
    im = im.resize((W, HT), Image.LANCZOS); d = ImageDraw.Draw(im); at = lambda p: ((p[0]-crop[0])*k, (p[1]-crop[1])*k)
    for a, b in arrows:
        a, b = at(a), at(b); t = atan2(b[1]-a[1], b[0]-a[0]); d.line([a, (b[0]-18*cos(t), b[1]-18*sin(t))], fill=RED, width=12); d.polygon([b]+[(b[0]-38*cos(t+q), b[1]-38*sin(t+q)) for q in (.5, -.5)], fill=RED)
    for p, s in tags: d.text(at(p), s, font=F(30), fill=RED, stroke_width=4, stroke_fill='white')
    out = Image.new('RGB', (W, HT+130), 'white'); out.paste(im, (0, 130)); d = ImageDraw.Draw(out); d.ellipse((18, 22, 88, 92), fill=INK); d.text((53, 57), str(n), font=F(44), fill='white', anchor='mm')
    d.text((108, 16), title, font=F(38), fill=INK); d.text((108, 68), sub, font=F(30, False), fill=(60, 60, 60)); assert max(d.textlength(title, F(38)), d.textlength(sub, F(30, False))) < W-120, title
    return out
def sheet(name, head, ps):
    out = Image.new('RGB', (W+40, 100+len(ps)*(HT+150)), 'white'); ImageDraw.Draw(out).text((24, 24), head, font=F(46), fill=INK)
    for i, p in enumerate(ps): out.paste(p, (20, 100+i*(HT+150)))
    out.save(f'out/guide/{name}.png')
B = (290, 150, 810, 554)
sheet('no-screws', 'Now, without screws', [
    panel('4', (290, 130, 830, 550), 1, 'Tall side toward the middle', 'Grippy mat on the stand, keyboard on top', [((345, 215), (345, 285))], [((640, 300), 'keyboard'), ((720, 455), 'mat')]),
    panel('3', (290, 190, 810, 594), 2, 'Set it down and test it', 'If it slides when you push, do not type on it', [], [((300, 560), 'tall side: middle of desk')])])
sheet('with-screws', 'Later, with 4 screws', [
    panel('1', (150, 140, 900, 720), 1, 'Turn it over, screw on 2 stud pairs', 'Screw heads on the wide side. Tighten gently', [], [((580, 280), 'M3x8'), ((580, 345), 'stud pair')]),
    panel('2b', (130, 20, 1000, 697), 2, 'Drop the studs into the round openings', 'Then slide about 12 mm toward the low side', [((470, 392), (690, 420))], [((480, 430), 'slide this way')]),
    panel('3', (290, 190, 810, 594), 3, 'It clicks and stays', 'To remove: slide back up, then lift')])
sheet('trackpad', 'How the trackpad fits', [
    panel('s1', (0, 0, 1000, 778), 1, 'Screw the shelf to the right stand', 'From the back, 2 screws, through the round holes', [((770, 672), (690, 606)), ((910, 540), (836, 482))], [((700, 690), 'M3x8'), ((230, 480), 'stand'), ((650, 205), 'shelf')]),
    panel('s2', (110, 40, 960, 701), 2, 'Lay the trackpad on the shelf', 'Near edge first, behind the small lip', [((690, 270), (610, 335))], [((330, 75), 'trackpad')]),
    panel('s3', (60, 110, 760, 654), 3, 'It sits just behind the number row', 'Seen from your chair, right half', [], [((380, 180), 'trackpad'), ((560, 370), 'keyboard'), ((90, 610), 'right board: still to print')])])
