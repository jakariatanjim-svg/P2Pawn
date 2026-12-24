#!/usr/bin/env python3
"""Build the launcher icons, one living variant per season.

The knight stays the same in every icon. What changes is what it wears and
what is behind it: a straw hat under the summer sun, an umbrella in the
monsoon, kash flowers in autumn, paddy sheaves in late autumn, a bobble hat
in the snow, and a flower crown in spring. The base icon has no prop.

Needs Pillow. The knight comes from the Tatiana piece (CC BY-NC-SA 4.0 by
sadsnake1; the credit also stays in the adaptive icon files). Run from the
repo root:

    python3 scripts/make-season-icons.py
"""
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MASTER = 1024
DENSITIES = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
KNIGHT_H = 600
# Props that belong behind the knight (plants, umbrella held behind the neck).
BEHIND_KNIGHT = {'monsoon', 'autumn', 'late_autumn'}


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


def draw_knight(canvas):
    x, y, w, h = knight_box()
    knight = KNIGHT.resize((w, h), Image.LANCZOS)
    shadow = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
    alpha = knight.split()[3].point(lambda a: int(a * 0.42))
    black = Image.new('RGBA', knight.size, (10, 18, 12, 255))
    black.putalpha(alpha)
    shadow.alpha_composite(black, (x, y + 30))
    over(canvas, shadow, blur=18)
    canvas.alpha_composite(knight, (x, y))
    return x, y, w, h


def rotate(layer, angle, center):
    return layer.rotate(angle, resample=Image.BICUBIC, center=center)


def winter_hat():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    red = (196, 48, 52, 255)
    cream = (246, 240, 223, 255)
    # Snug dome sitting over the ears, with the pompom on its upper edge.
    d.pieslice([322, 210, 654, 410], 180, 360, fill=red)
    for point in [(385, 335), (488, 345), (592, 330)]:
        d.line([(488, 232), point], fill=(150, 34, 38, 130), width=6)
    d.line([(365, 325), (495, 310), (635, 355)], fill=cream, width=56, joint='curve')
    d.ellipse([337, 297, 393, 353], fill=cream)
    d.ellipse([607, 327, 663, 383], fill=cream)
    d.ellipse([572, 210, 652, 290], fill=cream)
    return layer


def straw_hat():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    straw = (232, 196, 110, 255)
    darker = (214, 172, 79, 255)
    # Wide brim centred on the head, low crown, rusty ribbon at its base.
    d.ellipse([252, 282, 728, 380], fill=straw)
    d.ellipse([362, 195, 618, 338], fill=darker)
    d.line([(388, 304), (442, 328), (490, 336), (538, 328), (592, 304)],
           fill=(172, 82, 47, 255), width=30, joint='curve')
    return rotate(layer, -6, (490, 331))


def umbrella():
    # The canopy, drawn in front of the knight so it stays easy to read.
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    red = (202, 54, 51, 255)
    dark = (38, 36, 36, 255)
    d.pieslice([232, 180, 792, 480], 180, 360, fill=red)
    for cx in range(272, 760, 76):
        d.ellipse([cx - 38, 302, cx + 38, 356], fill=red)
    for point in [(282, 332), (402, 344), (512, 348), (622, 344), (742, 332)]:
        d.line([(512, 208), point], fill=(150, 34, 34, 150), width=6)
    d.line([(512, 162), (512, 218)], fill=dark, width=9)
    return layer


def umbrella_shaft():
    # Drawn behind the knight: the shaft disappears behind the neck and
    # only the hooked handle shows beside it.
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    dark = (38, 36, 36, 255)
    d.line([(512, 300), (782, 468)], fill=dark, width=11)
    d.arc([738, 426, 840, 528], 180, 410, fill=dark, width=11)
    return layer


def flower(x, y, r, petal, center=(247, 183, 49, 255)):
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
    p0, p1, p2 = (350, 340), (430, 210), (615, 325)
    petals = [(242, 139, 180, 255), (255, 209, 102, 255), (250, 246, 238, 255)]
    for i in range(7):
        t = i / 6
        x = (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0]
        y = (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]
        over(layer, flower(x, y, 27, petals[i % 3]))
    return layer


def plume(layer, x, y, height, lean):
    d = ImageDraw.Draw(layer)
    tip = (x + lean, y - height)
    base_head = (x + lean * 0.52, y - height * 0.48)
    mid = ((tip[0] + base_head[0]) / 2, (tip[1] + base_head[1]) / 2)
    w = 21
    d.line([(x, y), tip], fill=(122, 150, 105, 255), width=6)
    for dx in (-17, 0, 17):
        d.polygon([(tip[0] + dx * 0.4, tip[1]), (mid[0] + dx + w, mid[1]),
                   (base_head[0] + dx + w * 0.35, base_head[1]),
                   (base_head[0] + dx - w * 0.35, base_head[1]), (mid[0] + dx - w, mid[1])],
                  fill=(250, 248, 240, 238))
    for dx in (-10, 0, 10):
        d.line([(base_head[0] + dx // 2, base_head[1] + 16),
                (tip[0] + dx, tip[1] + 34)], fill=(255, 255, 255, 210), width=3)


def kash():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    for x, y, h, lean in [(128, 972, 410, -55), (176, 982, 465, -25), (224, 972, 360, 0),
                          (268, 986, 300, 25), (752, 986, 330, 15), (800, 982, 455, 35),
                          (848, 972, 500, 60), (896, 986, 390, 85)]:
        plume(layer, x, y, h, lean)
    return layer


def sheaf(origin_x, base_y, tops):
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    gold = (234, 188, 77, 255)
    stem = (160, 124, 52, 255)
    for tx, ty in tops:
        d.line([(origin_x, base_y), (tx, ty)], fill=stem, width=7)
        for k in range(6):
            t = k / 5
            gx = tx + (tx - origin_x) * 0.10 * t + (15 if k % 2 else -15)
            gy = ty + 66 * t
            d.ellipse([gx - 13, gy - 32, gx + 13, gy + 32], fill=gold)
    return layer


def paddy():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    over(layer, sheaf(170, 980, [(118, 730), (165, 690), (214, 724), (258, 770)]))
    over(layer, sheaf(852, 980, [(770, 760), (812, 700), (858, 716), (904, 750), (946, 796)]))
    return layer


def scene_base():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([212, 200, 812, 800], fill=(249, 240, 211, 30))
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
    for _ in range(38):
        x = rng.randrange(-40, MASTER)
        y = rng.randrange(0, MASTER - 140)
        d.line([(x, y), (x - 20, y + 78)], fill=(190, 230, 255, 100), width=6)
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
        d.rectangle([0, y, MASTER, y + 26], fill=(255, 255, 255, 30))
    return layer


def scene_winter():
    layer = Image.new('RGBA', (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    rng = random.Random(23)
    for _ in range(90):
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
    petals = [(242, 139, 180, 210), (255, 209, 102, 210), (250, 246, 238, 200)]
    for i in range(18):
        x = rng.randrange(30, MASTER - 30)
        y = rng.randrange(30, MASTER - 160)
        petal = Image.new('RGBA', layer.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(petal)
        d.ellipse([x - 17, y - 9, x + 17, y + 9], fill=petals[i % 3])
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
