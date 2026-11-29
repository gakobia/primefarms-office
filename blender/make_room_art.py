# Original football / Liverpool-fan wall art for the personal room (no club crests or logos).
# Writes blender/art/*.png used by room_scene.py. Run: python make_room_art.py
import math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'art'); os.makedirs(OUT, exist_ok=True)
RED, DRED, WHITE, GOLD, DARK = (200, 16, 46), (140, 10, 30), (250, 248, 244), (246, 235, 97), (25, 25, 28)
FB = 'C:/Windows/Fonts/impact.ttf'
FS = 'C:/Windows/Fonts/bahnschrift.ttf'

def font(path, size):
    return ImageFont.truetype(path, size)

def center(d, y, text, f, fill):
    w = d.textlength(text, font=f); d.text(((d.im.size[0] - w) / 2, y), text, font=f, fill=fill)

def ball(d, cx, cy, r, line=WHITE, w=10):
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=line, width=w)
    pts = [(cx + r * 0.42 * math.cos(math.radians(-90 + 72 * k)), cy + r * 0.42 * math.sin(math.radians(-90 + 72 * k))) for k in range(5)]
    d.polygon(pts, fill=line)
    for (px, py) in pts:
        ex, ey = cx + (px - cx) * 2.25, cy + (py - cy) * 2.25
        d.line([(px, py), (ex, ey)], fill=line, width=w)

# poster 1: "LIVERPOOL" red, big ball
im = Image.new('RGB', (1200, 1800), RED); d = ImageDraw.Draw(im)
for k in range(9):
    d.rectangle([0, 1500 + k * 34, 1200, 1500 + k * 34 + 14], fill=DRED)
ball(d, 600, 640, 330, WHITE, 16)
center(d, 1060, 'LIVERPOOL', font(FB, 210), WHITE)
center(d, 1300, 'ANFIELD  ·  EST. 1892', font(FS, 62), GOLD)
im.save(os.path.join(OUT, 'poster-liverpool.png'))

# poster 2: "ANFIELD" dark with stadium lines
im = Image.new('RGB', (1200, 1800), DARK); d = ImageDraw.Draw(im)
for k in range(14):
    y = 420 + k * 40
    d.arc([100 - k * 8, y - 300, 1100 + k * 8, y + 300], 200, 340, fill=RED if k % 2 == 0 else DRED, width=12)
for x in range(140, 1100, 90):
    d.line([(x, 980), (x, 1040)], fill=GOLD, width=6)
center(d, 1120, 'ANFIELD', font(FB, 230), WHITE)
center(d, 1380, 'THE KOP', font(FS, 90), RED)
im.save(os.path.join(OUT, 'poster-anfield.png'))

# poster 3: red pitch lines, "WE GO AGAIN"
im = Image.new('RGB', (1200, 1800), (32, 92, 52)); d = ImageDraw.Draw(im)
for k in range(10):
    if k % 2: d.rectangle([0, k * 180, 1200, k * 180 + 180], fill=(38, 104, 60))
d.rectangle([120, 160, 1080, 1640], outline=WHITE, width=10)
d.line([(120, 900), (1080, 900)], fill=WHITE, width=10)
d.ellipse([440, 740, 760, 1060], outline=WHITE, width=10)
d.rectangle([340, 160, 860, 420], outline=WHITE, width=10); d.rectangle([340, 1380, 860, 1640], outline=WHITE, width=10)
d.rounded_rectangle([170, 760, 1030, 1040], 40, fill=RED)
center(d, 790, 'WE GO AGAIN', font(FB, 150), WHITE)
im.save(os.path.join(OUT, 'poster-pitch.png'))

# scarf (long strip): red / white bands
im = Image.new('RGB', (2400, 300), RED); d = ImageDraw.Draw(im)
for x in (0, 2160):
    for k in range(4):
        d.rectangle([x + k * 60, 0, x + k * 60 + 30, 300], fill=WHITE)
center(d, 70, 'L I V E R P O O L', font(FB, 150), WHITE)
im.save(os.path.join(OUT, 'scarf.png'))

# poster 4: "GERRARD 8" - typographic tribute (no photos, no crests)
im = Image.new('RGB', (1200, 1800), RED); d = ImageDraw.Draw(im)
for k in range(0, 1800, 60):
    d.line([(0, k), (1200, k + 300)], fill=(186, 12, 40), width=18)
center(d, 170, '8', font(FB, 980), WHITE)
d.rectangle([110, 1240, 1090, 1252], fill=GOLD)
center(d, 1290, 'GERRARD', font(FB, 250), WHITE)
center(d, 1590, 'CAPTAIN  ·  1998 - 2015', font(FS, 58), GOLD)
im.save(os.path.join(OUT, 'poster-gerrard.png'))

# vinyl sleeves (simple original covers)
cols = [((24, 24, 28), RED), ((242, 236, 224), (30, 69, 62)), ((30, 69, 62), GOLD), ((200, 16, 46), WHITE), ((52, 72, 110), (246, 235, 97))]
for i, (bg, fg) in enumerate(cols):
    im = Image.new('RGB', (400, 400), bg); d = ImageDraw.Draw(im)
    if i % 2: d.ellipse([60, 60, 340, 340], outline=fg, width=18)
    else: d.rectangle([0, 250, 400, 290], fill=fg)
    im.save(os.path.join(OUT, 'sleeve-%d.png' % i))

# football texture (equirectangular): white with black pentagon patches at the 12 icosahedron vertices
W, H = 1024, 512
phi = (1 + 5 ** 0.5) / 2
verts = np.array([[-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0], [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
                  [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1]], float)
verts /= np.linalg.norm(verts, axis=1)[:, None]
u = (np.arange(W) + 0.5) / W * 2 * np.pi; v = (np.arange(H) + 0.5) / H * np.pi
uu, vv = np.meshgrid(u, v)
dirs = np.stack([np.sin(vv) * np.cos(uu), np.sin(vv) * np.sin(uu), np.cos(vv)], -1)
dots = dirs @ verts.T
best = dots.max(-1)
img = np.full((H, W, 3), 245, np.uint8)
img[best > math.cos(0.36)] = (20, 20, 22)
seam = np.sort(dots, -1); edge = (seam[..., -1] - seam[..., -2]) < 0.015
img[edge & (best <= math.cos(0.36))] = (150, 150, 150)
Image.fromarray(img).save(os.path.join(OUT, 'football.png'))
print('art ok')
