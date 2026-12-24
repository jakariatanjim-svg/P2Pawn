#!/usr/bin/env python3
"""Build the launcher icons, one living variant per season.

The knight stays the same in every icon. What changes is what it wears and
what is behind it: a straw hat under the summer sun, an umbrella in the
monsoon, kash flowers in autumn, paddy sheaves in late autumn, a bobble hat
in the snow, and a flower crown in spring. The base icon has no prop.

Design rules (from app-icon-design skill research): the mark fills most of
the canvas and reads at 29px, props share the knight's dark outline and one
light direction (from above), every part is a bold filled shape, and small
detail that dies at launcher size is left out.

Geometry is computed from landmarks on the knight (fractions of its box),
so a refinement is a number change. Needs Pillow. The knight comes from the
Tatiana piece (CC BY-NC-SA 4.0 by sadsnake1; the credit also stays in the
adaptive icon files). Run from the repo root:

    python3 scripts/make-season-icons.py
"""
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MASTER = 1024
DENSITIES = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
KNIGHT_H = 630
INK = (34, 32, 30, 255)
# Props that belong behind the knight (plants; the umbrella shaft separately).
BEHIND_KNIGHT = {'autumn', 'late_autumn'}


def over(base, layer, blur=0):
    if blur:
        layer = layer.filter(ImageFilter.GaussianBlur(blur))
    base.alpha_composite(layer)
    return base


def gradient(top, bottom):
    rows = []
    for y in range(MASTER):
        t = y / (MASTER - 1)
        rows.append(tuple(round(top[i] + (bottom[i] - top[i]) * t) for i in range(3)) + (255,))
    img = Image.new('RGBA', (1, MASTER))
    img.putdata(rows)
    return img.resize((MASTER, MASTER))


def load_knight():
    path = os.path.join(ROOT, 'app/src/main/res/drawable-xxxhdpi/ic_knight_tatiana.png')
    img = Image.open(path).convert('RGBA')
    return img.crop(img.getbbox())


KNIGHT = load_knight()


def knight_box():
    w = round(KNIGHT.width * KNIGHT_H / KNIGHT.height)
    return (MASTER - w) // 2, (MASTER - KNIGHT_H) // 2, w, KNIGHT_H


BOX = knight_box()


def pt(fx, fy):
    """Point on the knight: fraction across/down its bounding box."""
    x, y, w, h = BOX
    return (x + fx * w, y + fy * h)


# Crest landmarks as fractions of the knight box (measured from the piece):
# front of crest, ear notch, ear tip, back of crest, neck slope.
CREST = [(0.258, 0.143), (0.340, 0.120), (0.440, 0.027), (0.579, 0.120), (0.711, 0.198)]


def draw_knight(canvas):
    x, y, w, h = BOX
    knight = KNIGHT.resize((w, h), Image.LANCZOS)
    shadow = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
    alpha = knight.split()[3].point(lambda a: int(a * 0.42))
    black = Image.new('RGBA', knight.size, (10, 18, 12, 255))
    black.putalpha(alpha)
    shadow.alpha_composite(black, (x, y + 30))
    over(canvas, shadow, blur=18)
    canvas.alpha_composite(knight, (x, y))
    return x, y, w, h


def ground_shadow(canvas):
    layer = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([232, 800, 792, 878], fill=(10, 16, 10, 105))
    over(canvas, layer, blur=12)


def rotate(layer, angle, center):
    return layer.rotate(angle, resample=Image.BICUBIC, center=center)


def bezier(p0, p1, p2, n=16):
    pts = []
    for i in range(n + 1):
        t = i / n
        pts.append(((1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
                    (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]))
    return pts


def winter_hat():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    red = (196, 48, 52, 255)
    dark_red = (158, 36, 40, 170)
    cream = (246, 240, 223, 255)
    # Dome over the ears, ribbed knit, cream brim, pompom on the upper edge.
    d.pieslice([328, 206, 678, 406], 180, 360, fill=red, outline=INK, width=12)
    for fx in (0.33, 0.43, 0.53, 0.63):
        x = pt(fx, 0)[0]
        top = 306 - 100 * math.sqrt(max(0.0, 1 - ((x - 503) / 175) ** 2))
        d.line([(x, top + 16), (x, 332)], fill=dark_red, width=7)
    band = [pt(0.22, 0.17), pt(0.47, 0.15), pt(0.74, 0.23)]
    d.line(band, fill=INK, width=62, joint='curve')
    d.line(band, fill=cream, width=46, joint='curve')
    for cx, cy in (band[0], band[-1]):
        d.ellipse([cx - 31, cy - 31, cx + 31, cy + 31], fill=INK)
        d.ellipse([cx - 23, cy - 23, cx + 23, cy + 23], fill=cream)
    px, py = pt(0.70, 0.09)
    d.ellipse([px - 40, py - 40, px + 40, py + 40], fill=cream, outline=INK, width=12)
    return layer


def straw_hat():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    straw = (232, 196, 110, 255)
    darker = (216, 174, 81, 255)
    # Thick lens-shaped brim with a slight lift at the tips, domed crown, ribbon.
    left, right = pt(-0.01, 0.17), pt(0.90, 0.21)
    upper = bezier(left, pt(0.45, 0.13), right)
    lower = bezier(right, pt(0.45, 0.30), left)
    d.polygon(upper + lower, fill=straw, outline=INK, width=11)
    d.pieslice([362, 188, 638, 352], 180, 360, fill=darker, outline=INK, width=12)
    ribbon = [pt(0.30, 0.17), pt(0.45, 0.21), pt(0.63, 0.19)]
    d.line(ribbon, fill=INK, width=42, joint='curve')
    d.line(ribbon, fill=(172, 82, 47, 255), width=31, joint='curve')
    return rotate(layer, -4, pt(0.45, 0.21))


def umbrella():
    # The canopy, drawn in front of the knight so it stays easy to read.
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    red = (202, 54, 51, 255)
    shade = (178, 40, 43, 255)
    # Panelled canopy: alternate panels in a deeper red, one dark outline.
    d.pieslice([232, 190, 792, 470], 180, 360, fill=red)
    for i in range(6):
        if i % 2:
            d.pieslice([232, 190, 792, 470], 180 + i * 30, 180 + (i + 1) * 30, fill=shade)
    d.pieslice([232, 190, 792, 470], 180, 360, outline=INK, width=12)
    for cx in range(272, 760, 80):
        d.ellipse([cx - 40, 302, cx + 40, 358], fill=red)
    for point in [(282, 338), (402, 350), (512, 354), (622, 350), (742, 338)]:
        d.line([(512, 218), point], fill=(140, 30, 32, 160), width=7)
    for cx in range(272, 760, 80):
        d.arc([cx - 40, 302, cx + 40, 358], 0, 180, fill=INK, width=10)
    d.arc([300, 215, 560, 365], 180, 270, fill=(255, 255, 255, 110), width=16)
    d.line([(512, 182), (512, 232)], fill=INK, width=10)
    return layer


def umbrella_shaft():
    # Drawn behind the knight: the shaft disappears behind the neck and
    # only the hooked handle shows beside it.
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.line([(512, 315), (808, 490)], fill=INK, width=14)
    d.arc([738, 420, 876, 558], 180, 410, fill=INK, width=14)
    return layer


def flower(x, y, r, petal, center=(225, 140, 35, 255)):
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for k in range(5):
        a = math.radians(k * 72 - 90)
        cx, cy = x + r * 0.72 * math.cos(a), y + r * 0.72 * math.sin(a)
        d.ellipse([cx - r * 0.55, cy - r * 0.55, cx + r * 0.55, cy + r * 0.55], fill=petal)
    d.ellipse([x - r * 0.42, y - r * 0.42, x + r * 0.42, y + r * 0.42], fill=center)
    return layer


def flower_crown():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    curve = bezier(pt(0.21, 0.21), pt(0.35, -0.02), pt(0.70, 0.19), n=24)
    # Leaves tucked under the flowers.
    for t in (0.14, 0.38, 0.62, 0.86):
        leaf = Image.new('RGBA', layer.size, (0, 0, 0, 0))
        ld = ImageDraw.Draw(leaf)
        x, y = curve[round(t * 24)]
        ld.ellipse([x - 20, y + 6, x + 20, y + 28], fill=(96, 140, 84, 255), outline=INK, width=6)
        over(layer, rotate(leaf, -24 if t < 0.5 else 24, (x, y + 16)))
    petals = [(242, 139, 180, 255), (255, 209, 102, 255), (250, 246, 238, 255)]
    radii = [26, 29, 31, 31, 31, 29, 26]
    for i, r in enumerate(radii):
        x, y = curve[round(i / 6 * 24)]
        over(layer, flower(x, y, r, petals[i % 3]))
    return layer


def plume(layer, x, y, height, lean):
    d = ImageDraw.Draw(layer)
    tip = (x + lean, y - height)
    base_head = (x + lean * 0.52, y - height * 0.48)
    mid = ((tip[0] + base_head[0]) / 2, (tip[1] + base_head[1]) / 2)
    stem = (110, 145, 100, 255)
    d.line([(x, y), tip], fill=stem, width=7)
    # Feathery side branches along the upper stem.
    for s, side in [(0.58, -1), (0.70, 1), (0.82, -1), (0.92, 1)]:
        bx = x + (tip[0] - x) * s
        by = y + (tip[1] - y) * s
        ex, ey = bx + side * 30, by - 52
        d.line([(bx, by), (ex, ey)], fill=(214, 228, 196, 255), width=5)
        d.ellipse([ex - 11, ey - 24, ex + 11, ey + 10], fill=(250, 248, 240, 250))
    w = 19
    d.polygon([tip, (mid[0] + w, mid[1]), (base_head[0] + w * 0.35, base_head[1]),
               (base_head[0] - w * 0.35, base_head[1]), (mid[0] - w, mid[1])],
              fill=(250, 248, 240, 245))
    for dx in (-10, 0, 10):
        d.line([(base_head[0] + dx // 2, base_head[1] + 16),
                (tip[0] + dx, tip[1] + 34)], fill=(255, 255, 255, 220), width=3)


def kash():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    for x, y, h, lean in [(128, 972, 410, -55), (176, 982, 465, -25), (224, 972, 360, 0),
                          (268, 986, 300, 25), (752, 986, 330, 15), (800, 982, 455, 35),
                          (848, 972, 500, 60), (896, 986, 390, 85)]:
        plume(layer, x, y, h, lean)
    return layer


def sheaf(bind_x, tops):
    # A tied bundle: stems fan from the tops down to a bound waist.
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    gold = (234, 188, 77, 255)
    grain_edge = (146, 108, 44, 255)
    stem = (160, 124, 52, 255)
    bind = (bind_x, 868)
    for tx, ty in tops:
        d.line([(tx, ty), bind], fill=stem, width=7)
        for k in range(6):
            t = k / 5
            gx = tx + (bind[0] - tx) * 0.16 * t + (16 if k % 2 else -16)
            gy = ty + 84 * t
            d.ellipse([gx - 16, gy - 38, gx + 16, gy + 38], fill=gold, outline=grain_edge, width=5)
    for dx in (-16, 0, 16):
        d.line([bind, (bind_x + dx, 988)], fill=stem, width=7)
    d.polygon([(bind_x - 27, 852), (bind_x + 27, 852), (bind_x + 23, 886), (bind_x - 23, 886)],
              fill=(150, 84, 40, 255), outline=INK, width=8)
    return layer


def paddy():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    over(layer, sheaf(205, [(110, 690), (160, 645), (215, 685), (262, 735)]))
    over(layer, sheaf(826, [(758, 725), (808, 660), (856, 680), (906, 715), (950, 765)]))
    return layer


def scene_base():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([205, 170, 819, 784], fill=(249, 240, 211, 26))
    return layer


def scene_summer():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([700, 70, 980, 350], fill=(255, 183, 65, 52))
    d.ellipse([750, 120, 930, 300], fill=(255, 179, 65, 255))
    return layer


def scene_monsoon():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    rng = random.Random(11)
    for _ in range(34):
        x = rng.randrange(-40, MASTER)
        y = rng.randrange(0, MASTER - 140)
        d.line([(x, y), (x - 20, y + 78)], fill=(190, 230, 255, 105), width=7)
    d.ellipse([182, 896, 842, 972], fill=(140, 205, 225, 66))
    return layer


def scene_autumn():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cloud = (255, 255, 255, 145)
    for cx, cy, r in [(150, 150, 95), (250, 115, 65), (875, 135, 90), (805, 105, 55)]:
        d.ellipse([cx - r, cy - r // 2, cx + r, cy + r // 2], fill=cloud)
    return layer


def scene_late_autumn():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([64, 84, 264, 284], fill=(249, 240, 211, 120))
    for y in (612, 736, 848):
        d.rectangle([0, y, MASTER, y + 26], fill=(255, 255, 255, 28))
    return layer


def scene_winter():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    rng = random.Random(23)
    for _ in range(70):
        x = rng.randrange(0, MASTER)
        y = rng.randrange(0, MASTER - 120)
        r = rng.randrange(4, 12)
        a = rng.randrange(90, 205)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, a))
    d.ellipse([-120, 790, 560, 980], fill=(246, 240, 223, 235))
    d.ellipse([470, 815, 1160, 990], fill=(246, 240, 223, 220))
    return layer


def scene_spring():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    rng = random.Random(31)
    petals = [(242, 139, 180, 200), (255, 209, 102, 200), (250, 246, 238, 190)]
    for i in range(12):
        x = rng.randrange(40, MASTER - 40)
        y = rng.randrange(40, MASTER - 170)
        petal = Image.new('RGBA', layer.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(petal)
        d.ellipse([x - 22, y - 12, x + 22, y + 12], fill=petals[i % 3])
        over(layer, rotate(petal, rng.randrange(0, 360), (x, y)))
    return layer


# name -> (gradient top, gradient bottom, scene, prop)
SEASONS = {
    '': ((147, 173, 109), (111, 143, 82), scene_base, None),
    'summer': ((107, 58, 36), (191, 126, 85), scene_summer, straw_hat),
    'monsoon': ((15, 43, 54), (93, 141, 139), scene_monsoon, umbrella),
    'autumn': ((44, 79, 124), (115, 151, 193), scene_autumn, kash),
    'late_autumn': ((84, 64, 28), (167, 135, 74), scene_late_autumn, paddy),
    'winter': ((51, 80, 107), (122, 150, 171), scene_winter, winter_hat),
    'spring': ((62, 42, 54), (122, 156, 91), scene_spring, flower_crown),
}


def render(name, top, bottom, scene, prop):
    canvas = gradient(top, bottom)
    over(canvas, scene())
    if name == 'monsoon':
        over(canvas, umbrella_shaft())
    elif prop and name in BEHIND_KNIGHT:
        over(canvas, prop())
    ground_shadow(canvas)
    draw_knight(canvas)
    if prop and name not in BEHIND_KNIGHT - {'monsoon'}:
        over(canvas, prop())
    return canvas


def save_icon(name, image):
    suffix = '' if not name else '_' + name
    # Legacy launcher sizes, one PNG per density.
    for density, size in DENSITIES.items():
        path = os.path.join(ROOT, 'app/src/main/res/mipmap-' + density)
        os.makedirs(path, exist_ok=True)
        image.resize((size, size), Image.LANCZOS).save(
            os.path.join(path, 'ic_launcher' + suffix + '.png'))
    # Adaptive foreground: a single 432px image (108dp at xxxhdpi), scaled
    # down by the system for lower densities, like the original knight.
    path = os.path.join(ROOT, 'app/src/main/res/drawable-xxxhdpi')
    os.makedirs(path, exist_ok=True)
    image.resize((432, 432), Image.LANCZOS).save(
        os.path.join(path, 'ic_launcher' + suffix + '_fg.png'))


def write_adaptive():
    folder = os.path.join(ROOT, 'app/src/main/res/mipmap-anydpi-v26')
    for name in SEASONS:
        suffix = '' if not name else '_' + name
        bg = 'icon_background' if not name else 'icon_' + name
        xml = (
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<!-- The Tatiana knight by sadsnake1, CC BY-NC-SA 4.0 (see web/static/pieces). -->\n'
            '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
            '    <background android:drawable="@color/' + bg + '" />\n'
            '    <foreground android:drawable="@drawable/ic_launcher' + suffix + '_fg" />\n'
            '    <monochrome android:drawable="@drawable/ic_knight_tatiana_mono" />\n'
            '</adaptive-icon>\n'
        )
        with open(os.path.join(folder, 'ic_launcher' + suffix + '.xml'), 'w') as f:
            f.write(xml)


def main():
    for name, (top, bottom, scene, prop) in SEASONS.items():
        save_icon(name, render(name, top, bottom, scene, prop))
        print('icon' + ('' if not name else ' ' + name))
    write_adaptive()


if __name__ == '__main__':
    main()
